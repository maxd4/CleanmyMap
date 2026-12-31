    function Invoke-VercelBuildGuard {
        param(
            [Parameter(Mandatory = $true)]
            [string]$CandidateRef
        )

        Write-Host ""
        Write-Host "==> vercel build ($CandidateRef) [DYNAMIC_CANDIDATE]"

        $buildStartedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        $previousErrorActionPreference = $ErrorActionPreference
        try {
            $ErrorActionPreference = "Continue"
            $dynamicArguments = @(
                "scripts/ci/run-dynamic-candidate-check.mjs",
                "--ref=$CandidateRef",
                "--command=npx",
                "--dependency-mode=isolated",
                "--",
                "vercel",
                "build",
                "--yes"
            )
            $vercelOutput = @(& node @dynamicArguments 2>&1)
            $vercelExitCode = $LASTEXITCODE
        } finally {
            $ErrorActionPreference = $previousErrorActionPreference
        }
        $vercelOutput | ForEach-Object { Write-Host $_ }

        if ($vercelExitCode -eq 0) {
            return
        }

        $vercelText = ($vercelOutput | ForEach-Object { [string]$_ }) -join [Environment]::NewLine
        if ($vercelText -notmatch "Unable to find lambda for route: /actions/map") {
            throw "vercel build failed with exit code $vercelExitCode"
        }

        Invoke-GuardStep "vercel static lambda fallback evidence" {
            node scripts/ci/verify-vercel-static-lambda-fallback.mjs --route /actions/map --build-started-at $buildStartedAt
        }
        Write-Warning "Accepted the verified local Vercel CLI false-negative for static /actions/map; the real vercel build check ran and all other failures remain blocking."
    }

    function Invoke-StaticCandidateChecks {
        # STATIC_CANDIDATE: the runner materializes the exact Git tree named by --ref
        # before loading checker code or its relative imports. These
        # checks must not be repeated against the worktree.
        param(
            [Parameter(Mandatory = $true)]
            [string[]]$CandidateRefs,
            [Parameter(Mandatory = $true)]
            [bool]$DocumentationRelevant,
            [Parameter(Mandatory = $true)]
            [bool]$SupabaseRelevant,
            [Parameter(Mandatory = $true)]
            [bool]$WebRelevant
        )

        foreach ($candidateRef in @($CandidateRefs | Sort-Object -Unique)) {
            Write-Host ""
            Write-Host "==> static candidate checks ($candidateRef)"
            $staticChecks = @(
                "scripts/checks/check-env-contract.mjs",
                "scripts/checks/check-root-file-hygiene.mjs",
                "scripts/checks/check-canonical-workspaces.mjs",
                "scripts/checks/check-gitnexus-hygiene.mjs",
                "scripts/checks/check-documentation-governance.mjs",
                "scripts/checks/check-agent-governance.mjs",
                "scripts/checks/check-agent-skills.mjs",
                "scripts/checks/check-stack-doc-drift.mjs",
                "scripts/checks/check-github-actions-security.mjs",
                "scripts/checks/check-9c-public-facades.mjs"
            )
            if ($DocumentationRelevant) {
                $staticChecks += "scripts/checks/check-doc-visuals.mjs"
            }
            if ($SupabaseRelevant) {
                $staticChecks += "scripts/audits/audit-supabase-migration-trees.mjs"
            }
            if ($WebRelevant) {
                $staticChecks += "scripts/checks/check-lockfile-policy.mjs"
                $staticChecks += "scripts/audits/audit-vercel-ci.mjs"
            }

            $script:StaticRunnerInvocations += 1
            $runnerArguments = @("--ref=$candidateRef")
            foreach ($script in $staticChecks) {
                $runnerArguments += "--script=$script"
            }
            $runnerArguments += "--"
            $runnerArguments += "--ref=$candidateRef"

            Invoke-GuardStep "static candidate checks ($candidateRef)" {
                node scripts/ci/run-static-candidate-check.mjs @runnerArguments
            }

            if ($WebRelevant) {
                $script:StaticRunnerInvocations += 1
                Invoke-GuardStep "top-heavy files policy ($candidateRef)" { node scripts/ci/run-static-candidate-check.mjs "--ref=$candidateRef" --script=scripts/checks/check-top-heavy-files.mjs -- --enforce "--ref=$candidateRef" }
            }
        }
    }

    function Invoke-CriticalStaticCandidateChecks {
        # Block only on security/configuration checks directly touched by this
        # candidate. Complementary repository audits run in CI.
        param(
            [Parameter(Mandatory = $true)]
            [string]$CandidateRef,
            [Parameter(Mandatory = $true)]
            [string[]]$CandidateRanges,
            [Parameter(Mandatory = $true)]
            [string[]]$ChangedFiles
        )

        $criticalChecks = @()
        $selectorArguments = @()
        foreach ($range in $CandidateRanges) { $selectorArguments += "--range=$range" }
        foreach ($file in $ChangedFiles) { $selectorArguments += "--file=$file" }
        $selectionOutput = @(& node scripts/ci/select-env-contract-candidate.mjs @selectorArguments 2>&1)
        if ($LASTEXITCODE -ne 0) {
            throw "Could not select the targeted environment contract check: $($selectionOutput -join ' ')"
        }
        $selection = ($selectionOutput -join [Environment]::NewLine) | ConvertFrom-Json
        if ($selection.run -or @($ChangedFiles | Where-Object { $_ -match '(^|/)\.env(?:\.|$)|(^|/)vercel\.json$' }).Count -gt 0) {
            $criticalChecks += "scripts/checks/check-env-contract.mjs"
        }
        if (@($ChangedFiles | Where-Object { $_ -like ".github/workflows/*" }).Count -gt 0) {
            $criticalChecks += "scripts/checks/check-github-actions-security.mjs"
        }
        if (@($ChangedFiles | Where-Object { $_ -match '(^|/)(package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$' }).Count -gt 0) {
            $criticalChecks += "scripts/checks/check-lockfile-policy.mjs"
        }
        if (@($ChangedFiles | Where-Object { $_ -match '^apps/web/src/app/api/.*route\.ts$' }).Count -gt 0) {
            $criticalChecks += "scripts/checks/check-api-route-registries.mjs"
        }
        if ($criticalChecks.Count -eq 0) {
            Write-SkippedGuardStep "candidate configuration and API route checks ($CandidateRef)" "no environment, workflow, dependency configuration, or API route changed"
            return
        }

        $script:StaticRunnerInvocations += 1
        $runnerArguments = @("--ref=$CandidateRef")
        foreach ($script in $criticalChecks) {
            $runnerArguments += "--script=$script"
        }
        $runnerArguments += "--"
        $runnerArguments += "--ref=$CandidateRef"

        Invoke-GuardStep "critical static checks ($CandidateRef)" {
            node scripts/ci/run-static-candidate-check.mjs @runnerArguments
        }
    }

    function Invoke-DynamicCandidateCommand {
        param(
            [Parameter(Mandatory = $true)]
            [string]$CandidateRef,
            [Parameter(Mandatory = $true)]
            [string]$Label,
            [Parameter(Mandatory = $true)]
            [string]$Command,
            [Parameter(Mandatory = $true)]
            [ValidateSet("reuse", "isolated")]
            [string]$DependencyMode,
            [Parameter(Mandatory = $false)]
            [AllowEmptyCollection()]
            [string[]]$CommandArguments = @()
        )

        Write-Host ""
        Write-Host "==> $Label ($CandidateRef) [DYNAMIC_CANDIDATE]"
        $runnerArguments = @(
            "scripts/ci/run-dynamic-candidate-check.mjs",
            "--ref=$CandidateRef",
            "--command=$Command",
            "--dependency-mode=$DependencyMode",
            "--"
        ) + $CommandArguments
        Invoke-GuardStep "$Label ($CandidateRef)" { & node @runnerArguments }
    }

    function Invoke-CoveragePublicationGuard {
        param(
            [Parameter(Mandatory = $true)]
            [string]$CandidateRef,
            [Parameter(Mandatory = $false)]
            [string]$BaseRef
        )

        $coverageArguments = @(
            "scripts/ci/coverage-publication.mjs",
            "--candidate-ref=$CandidateRef"
        )
        if (-not [string]::IsNullOrWhiteSpace($BaseRef)) {
            $coverageArguments += "--base-ref=$BaseRef"
        }
        Invoke-GuardStep "coverage publication proof ($CandidateRef)" { & node @coverageArguments }
    }

    function Invoke-DuplicationPublicationGuard {
        param(
            [Parameter(Mandatory = $true)]
            [string]$CandidateRef,
            [Parameter(Mandatory = $false)]
            [string]$BaseRef,
            [Parameter(Mandatory = $true)]
            [AllowEmptyCollection()]
            [string[]]$ChangedFiles
        )

        if (@($ChangedFiles | Where-Object { Test-DuplicationRelevantPath -Path $_ }).Count -eq 0) {
            Write-SkippedGuardStep "duplication publication proof ($CandidateRef)" "no duplication-relevant files in this candidate"
            return
        }

        $duplicationRoot = Join-Path $RepoRoot "artifacts/duplication-publication"
        $previousDuplicationRoot = $env:CMM_DUPLICATION_PUBLICATION_ROOT
        $env:CMM_DUPLICATION_PUBLICATION_ROOT = $duplicationRoot
        try {
            $arguments = @(
                "scripts/ci/run-static-candidate-check.mjs",
                "--ref=$CandidateRef",
                "--script=scripts/ci/duplication-publication.mjs",
                "--",
                "--candidate-ref=$CandidateRef"
            )
            if (-not [string]::IsNullOrWhiteSpace($BaseRef)) { $arguments += "--base-ref=$BaseRef" }
            foreach ($file in @($ChangedFiles | Sort-Object -Unique)) { $arguments += "--changed-file=$file" }
            Invoke-GuardStep "duplication publication proof ($CandidateRef)" { & node @arguments }
        } finally {
            if ($null -eq $previousDuplicationRoot) { Remove-Item Env:CMM_DUPLICATION_PUBLICATION_ROOT -ErrorAction SilentlyContinue }
            else { $env:CMM_DUPLICATION_PUBLICATION_ROOT = $previousDuplicationRoot }
        }
    }

    function Invoke-DynamicCoverageCommand {
        param(
            [Parameter(Mandatory = $true)]
            [string]$CandidateRef,
            [Parameter(Mandatory = $false)]
            [string]$BaseRef = "",
            [Parameter(Mandatory = $true)]
            [string]$Label,
            [Parameter(Mandatory = $true)]
            [string[]]$CommandArguments,
            [Parameter(Mandatory = $false)]
            [string]$Command = "npm",
            [Parameter(Mandatory = $false)]
            [ValidateSet("reuse", "isolated")]
            [string]$DependencyMode = "reuse"
        )

        $previousCoverageRoot = $env:CMM_COVERAGE_PUBLICATION_ROOT
        $previousCoverageBase = $env:CMM_COVERAGE_BASE_SHA
        $env:CMM_COVERAGE_PUBLICATION_ROOT = Join-Path $RepoRoot "artifacts/coverage-publication"
        $env:CMM_COVERAGE_BASE_SHA = $BaseRef
        try {
            Invoke-DynamicCandidateCommand -CandidateRef $CandidateRef -Label $Label -Command $Command -DependencyMode $DependencyMode -CommandArguments $CommandArguments
        } finally {
            if ($null -eq $previousCoverageRoot) { Remove-Item Env:CMM_COVERAGE_PUBLICATION_ROOT -ErrorAction SilentlyContinue }
            else { $env:CMM_COVERAGE_PUBLICATION_ROOT = $previousCoverageRoot }
            if ($null -eq $previousCoverageBase) { Remove-Item Env:CMM_COVERAGE_BASE_SHA -ErrorAction SilentlyContinue }
            else { $env:CMM_COVERAGE_BASE_SHA = $previousCoverageBase }
        }
    }

    function Get-CandidateWebCoverageFiles {
        param(
            [Parameter(Mandatory = $true)]
            [string]$CandidateRef,
            [Parameter(Mandatory = $true)]
            [string]$BaseRef
        )

        $output = @(& node scripts/ci/coverage-publication.mjs "--candidate-ref=$CandidateRef" "--base-ref=$BaseRef" --print-web-runtime-files 2>&1)
        if ($LASTEXITCODE -ne 0) { throw "Cannot derive Web coverage scope for PUSH_CANDIDATE ${CandidateRef}: $($output -join ' ')" }
        $json = [string]($output | Select-Object -Last 1)
        try { return @($json | ConvertFrom-Json) }
        catch { throw "Coverage scope did not return a deterministic JSON file list for ${CandidateRef}: $json" }
    }

    function Invoke-DynamicDuplicationCommand {
        param(
            [Parameter(Mandatory = $true)]
            [string]$CandidateRef,
            [Parameter(Mandatory = $true)]
            [string]$Label
        )

        $previousDuplicationRoot = $env:CMM_DUPLICATION_PUBLICATION_ROOT
        $env:CMM_DUPLICATION_PUBLICATION_ROOT = Join-Path $RepoRoot "artifacts/duplication-publication"
        try {
            Invoke-DynamicCandidateCommand -CandidateRef $CandidateRef -Label $Label -Command "npm" -DependencyMode "reuse" -CommandArguments @("run", "quality:duplication")
        } finally {
            if ($null -eq $previousDuplicationRoot) { Remove-Item Env:CMM_DUPLICATION_PUBLICATION_ROOT -ErrorAction SilentlyContinue }
            else { $env:CMM_DUPLICATION_PUBLICATION_ROOT = $previousDuplicationRoot }
        }
    }

    $vercelProjectFiles = @(
        @(
            ".vercel/project.json",
            "apps/web/.vercel/project.json"
        ) | Where-Object { Test-Path -LiteralPath $_ }
    )

    Write-Host "Pre-push guardrail"
    Write-Host "Repository: $RepoRoot"

    $manualFallback = [string]::IsNullOrWhiteSpace($RemoteName) -and [string]::IsNullOrWhiteSpace($RemoteUrl)
