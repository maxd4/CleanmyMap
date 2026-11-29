param(
    [string]$RemoteName,
    [string]$RemoteUrl,
    [switch]$SkipVercel,
    [switch]$Full
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..\..")
Push-Location $RepoRoot

try {
    # All Git reads in this guard validate a PUSH_CANDIDATE and must never
    # refresh or lock the caller's worktree index.
    $env:GIT_OPTIONAL_LOCKS = "0"
    $script:GuardStartedAt = [Diagnostics.Stopwatch]::StartNew()
    $script:GuardStepTimings = @()
    $script:StaticRunnerInvocations = 0

function Invoke-GuardStep {
        param(
            [Parameter(Mandatory = $true)]
            [string]$Label,
            [Parameter(Mandatory = $true)]
            [scriptblock]$Command
        )

        Write-Host ""
        Write-Host "==> $Label"
        $stepStartedAt = [Diagnostics.Stopwatch]::StartNew()
        $stepExitCode = 0
        try {
            & $Command
            $stepExitCode = $LASTEXITCODE
            if ($stepExitCode -ne 0) {
                throw "$Label failed with exit code $stepExitCode"
            }
        } finally {
            $stepStartedAt.Stop()
            $script:GuardStepTimings += [pscustomobject]@{
                Label = $Label
                ExitCode = $stepExitCode
                Seconds = [math]::Round($stepStartedAt.Elapsed.TotalSeconds, 3)
            }
            Write-Host ("GUARD_STEP_SECONDS: {0} = {1}" -f $Label, [math]::Round($stepStartedAt.Elapsed.TotalSeconds, 3))
        }
    }

    function Write-SkippedGuardStep {
        param(
            [Parameter(Mandatory = $true)]
            [string]$Label,
            [Parameter(Mandatory = $true)]
            [string]$Reason
        )

        Write-Host "[skip] ${Label}: $Reason"
    }

    function Invoke-GitText {
        param(
            [Parameter(Mandatory = $true)]
            [string[]]$Arguments
        )

        $output = @(& git @Arguments 2>&1)
        $exitCode = $LASTEXITCODE
        if ($exitCode -ne 0) {
            throw "git $($Arguments -join ' ') failed with exit code $exitCode"
        }

        return @($output | ForEach-Object { ([string]$_).Trim() } | Where-Object { $_ })
    }

    function Test-ZeroSha {
        param(
            [Parameter(Mandatory = $true)]
            [string]$Sha
        )

        return $Sha -match "^0{40}$"
    }

    function Get-RemoteHistoryBase {
        param(
            [Parameter(Mandatory = $true)]
            [string]$Remote
        )

        $candidateRefs = @(
            "refs/remotes/$Remote/HEAD",
            "refs/remotes/$Remote/main",
            "$Remote/main"
        )

        foreach ($candidateRef in $candidateRefs) {
            $output = @(& git rev-parse --verify --quiet "$candidateRef^{commit}" 2>$null)
            if ($LASTEXITCODE -eq 0 -and $output.Count -gt 0 -and ([string]$output[0]).Trim()) {
                return ([string]$output[0]).Trim()
            }
        }

        throw "Cannot determine a safe remote history base for new ref on '$Remote'"
    }

    function Get-PrePushRecords {
        $protocolText = [Console]::In.ReadToEnd()
        $records = @()

        foreach ($line in ($protocolText -split "`r?`n")) {
            $trimmed = $line.Trim()
            if (-not $trimmed) {
                continue
            }

            $parts = $trimmed -split "\s+"
            if ($parts.Count -ne 4) {
                throw "Invalid pre-push protocol line; expected '<local-ref> <local-sha> <remote-ref> <remote-sha>'"
            }

            $records += [pscustomobject]@{
                LocalRef = $parts[0]
                LocalSha = $parts[1]
                RemoteRef = $parts[2]
                RemoteSha = $parts[3]
            }
        }

        if ($records.Count -eq 0) {
            throw "Pre-push protocol was provided without any ref update"
        }

        return $records
    }

    function Get-PushCandidates {
        param(
            [Parameter(Mandatory = $true)]
            [object[]]$Records,
            [Parameter(Mandatory = $true)]
            [string]$Remote
        )

        $candidates = @()
        foreach ($record in $Records) {
            if (Test-ZeroSha $record.LocalSha) {
                Write-Host "[skip] ref delete: $($record.RemoteRef)"
                continue
            }

            & git cat-file -e "$($record.LocalSha)^{commit}" 2>$null
            if ($LASTEXITCODE -ne 0) {
                throw "Local push candidate is not a commit: $($record.LocalSha)"
            }

            if (Test-ZeroSha $record.RemoteSha) {
                $remoteBase = Get-RemoteHistoryBase -Remote $Remote
                $mergeBase = @(Invoke-GitText @("merge-base", $remoteBase, $record.LocalSha))
                if ($mergeBase.Count -eq 0) {
                    throw "Cannot determine a safe range for new ref $($record.LocalRef)"
                }

                $range = "$($mergeBase[0])..$($record.LocalSha)"
                $rangeMode = "new-ref-fallback"
            } else {
                & git merge-base --is-ancestor $record.RemoteSha $record.LocalSha 2>$null
                $ancestorExitCode = $LASTEXITCODE
                if ($ancestorExitCode -eq 1) {
                    throw "PUSH_CANDIDATE non-fast-forward: $($record.RemoteRef) ($($record.RemoteSha) -> $($record.LocalSha))"
                }
                if ($ancestorExitCode -ne 0) {
                    throw "Cannot verify fast-forward push candidate for $($record.RemoteRef)"
                }

                $range = "$($record.RemoteSha)..$($record.LocalSha)"
                $rangeMode = "fast-forward"
            }

            $candidates += [pscustomobject]@{
                LocalRef = $record.LocalRef
                LocalSha = $record.LocalSha
                RemoteRef = $record.RemoteRef
                RemoteSha = $record.RemoteSha
                Range = $range
                RangeMode = $rangeMode
            }
        }

        return $candidates
    }

    function Get-ChangedFilesFromRanges {
        param(
            [Parameter(Mandatory = $true)]
            [string[]]$Ranges
        )

        $changed = @()
        foreach ($range in $Ranges) {
            $changed += @(Invoke-GitText @("diff", "--name-only", "--diff-filter=ACDMRTUXB", $range, "--"))
        }

        return @(
            $changed |
                ForEach-Object { ([string]$_).Replace("\", "/").Trim() } |
                Where-Object { $_ } |
                Sort-Object -Unique
        )
    }

    function Get-ManualFallbackScope {
        $upstream = @(Invoke-GitText @("rev-parse", "--verify", "origin/main^{commit}"))
        if ($upstream.Count -eq 0) {
            throw "Manual fallback cannot resolve origin/main"
        }

        $range = "$($upstream[0])...HEAD"
        return [pscustomobject]@{
            Ranges = @($range)
            Candidates = @([pscustomobject]@{
                    LocalRef = "HEAD"
                    LocalSha = "HEAD"
                    RemoteRef = "origin/main"
                    RemoteSha = $upstream[0]
                    Range = $range
                    RangeMode = "manual-fallback"
                })
            ChangedFiles = @(Get-ChangedFilesFromRanges -Ranges @($range))
        }
    }

    function Get-ValidationPolicy {
        param(
            [Parameter(Mandatory = $true)]
            [AllowEmptyCollection()]
            [string[]]$ChangedFiles,
            [Parameter(Mandatory = $false)]
            [ValidateSet("changed", "full")]
            [string]$Scope = "changed"
        )

        $policyArgs = @("scripts/checks/validation-policy.mjs", "--scope", $Scope)
        if ($Scope -eq "changed") {
            foreach ($file in $ChangedFiles) {
                $policyArgs += @("--changed-file", $file)
            }
        }
        $policyArgs += "--json"

        $policyOutput = @(& node @policyArgs)
        if ($LASTEXITCODE -ne 0) {
            throw "validation-policy failed with exit code $LASTEXITCODE"
        }

        $policyText = ($policyOutput | ForEach-Object { [string]$_ }) -join [Environment]::NewLine
        if (-not $policyText.Trim()) {
            throw "validation-policy returned no plan"
        }

        return $policyText | ConvertFrom-Json
    }

    function Test-ChangedPathPrefix {
        param(
            [Parameter(Mandatory = $true)]
            [AllowEmptyCollection()]
            [string[]]$ChangedFiles,
            [Parameter(Mandatory = $true)]
            [string]$Prefix
        )

        return @($ChangedFiles | Where-Object { $_.StartsWith($Prefix, [System.StringComparison]::OrdinalIgnoreCase) }).Count -gt 0
    }

    function Test-DocumentationChange {
        param(
            [Parameter(Mandatory = $true)]
            [AllowEmptyCollection()]
            [string[]]$ChangedFiles
        )

        return @($ChangedFiles | Where-Object {
            $_.StartsWith("documentation/", [System.StringComparison]::OrdinalIgnoreCase) -or
            $_.EndsWith(".md", [System.StringComparison]::OrdinalIgnoreCase) -or
            $_.EndsWith(".mdx", [System.StringComparison]::OrdinalIgnoreCase)
        }).Count -gt 0
    }

    function Invoke-SqlSyntaxGuard {
        param(
            [Parameter(Mandatory = $true)]
            [string]$CandidateRef,
            [Parameter(Mandatory = $true)]
            [AllowEmptyCollection()]
            [string[]]$ChangedFiles
        )

        $sqlFiles = @($ChangedFiles | Where-Object {
            $_ -match '^(apps/web/supabase/(migrations|tests)/.*\.sql|e2e/.*\.sql)$'
        })
        if ($sqlFiles.Count -eq 0) {
            Write-SkippedGuardStep "SQL syntax ($CandidateRef)" "no changed migration, pgTAP or SQL contract"
            return
        }

        $arguments = @("scripts/ci/validate-sql-syntax.mjs", "--ref=$CandidateRef")
        foreach ($file in @($sqlFiles | Sort-Object -Unique)) { $arguments += "--changed-file=$file" }
        Invoke-GuardStep "SQL syntax ($CandidateRef)" { & node @arguments }
    }

    function Test-DuplicationRelevantPath {
        param(
            [Parameter(Mandatory = $true)]
            [string]$Path
        )

        $normalized = $Path.Replace("\\", "/")
        if ($normalized -match "^(apps/web/src|apps/mobile|scripts)/") {
            return $normalized -match "\.(js|jsx|ts|tsx|mjs|cjs)$" -or
                $normalized -match "/duplication-" -or
                $normalized.EndsWith("/check-duplication.mjs")
        }
        return @(
            "scripts/checks/duplication-policy.mjs",
            "scripts/checks/check-duplication.mjs",
            "scripts/checks/duplication-metrics-baseline.json",
            "scripts/checks/duplication-runtime-baseline.json",
            "scripts/checks/duplication-tests-baseline.json",
            "scripts/checks/duplication-data-baseline.json",
            "scripts/checks/duplication-justifications.json",
            "scripts/ci/duplication-publication.mjs",
            "package.json",
            "package-lock.json",
            "apps/web/package.json",
            "apps/web/package-lock.json"
        ) -contains $normalized
    }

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
                "scripts/checks/check-agent-skill-mirrors.mjs",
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
        # The normal Git push path is intentionally quick. These checks remain
        # blocking, read the exact candidate tree, and do not install or run
        # application dependencies. The explicit -Full path below retains the
        # broader release-oriented candidate validation.
        param(
            [Parameter(Mandatory = $true)]
            [string]$CandidateRef
        )

        $criticalChecks = @(
            "scripts/checks/check-env-contract.mjs",
            "scripts/checks/check-root-file-hygiene.mjs",
            "scripts/checks/check-canonical-workspaces.mjs",
            "scripts/checks/check-github-actions-security.mjs",
            "scripts/checks/check-lockfile-policy.mjs"
        )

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
    if (-not $manualFallback) {
        try {
            $gitPid = 0
            $processes = @(Get-CimInstance Win32_Process -ErrorAction Stop)
            $hookShellPid = 0
            if ($env:CMM_GIT_HOOK_SHELL_PID -match "^[1-9][0-9]*$") { $hookShellPid = [int]$env:CMM_GIT_HOOK_SHELL_PID }
            $processId = if ($hookShellPid -gt 0) { $hookShellPid } else { $PID }
            $parentPid = [int](($processes | Where-Object { $_.ProcessId -eq $processId } | Select-Object -First 1).ParentProcessId)
            while ($parentPid -gt 0) {
                $parentProcess = $processes | Where-Object { $_.ProcessId -eq $parentPid } | Select-Object -First 1
                if (-not $parentProcess) { break }
                if ($parentProcess.Name -match "^git(?:\.exe)?$") { $gitPid = $parentPid; break }
                $parentPid = [int]$parentProcess.ParentProcessId
            }
        } catch {
            throw "Cannot inspect the Git process required to serialize PUSH_CANDIDATE finalization."
        }
        if ($gitPid -le 0 -and $env:CMM_GIT_HOOK_STAGE -eq "pre-push") { throw "Cannot resolve the Git process required to serialize PUSH_CANDIDATE finalization." }
        if ($gitPid -le 0) { throw "Cannot resolve the Git process required to serialize PUSH_CANDIDATE finalization." }
        $candidateSha = (& git rev-parse --verify 'HEAD^{commit}').Trim()
        $lockOutput = @(& node scripts/ci/publication-finalization-lock.mjs acquire "--owner-pid=$gitPid" "--candidate-sha=$candidateSha" 2>&1)
        if ($LASTEXITCODE -ne 0) { throw "Could not serialize PUSH_CANDIDATE finalization: $($lockOutput -join ' ')" }
        Write-Host "PUSH_FINALIZATION_LOCK: acquired for Git PID $gitPid (held through push completion)."
    }
    if ($manualFallback) {
        Write-Host "mode = manual-fallback"
        $scope = Get-ManualFallbackScope
    } elseif ([string]::IsNullOrWhiteSpace($RemoteName) -or [string]::IsNullOrWhiteSpace($RemoteUrl)) {
        throw "Pre-push protocol requires both remote name and remote URL"
    } else {
        Write-Host "mode = push-protocol"
        Write-Host "remote = $RemoteName"
        $records = Get-PrePushRecords
        $candidates = @(Get-PushCandidates -Records $records -Remote $RemoteName)
        $ranges = @($candidates | Select-Object -ExpandProperty Range -Unique)
        $scope = [pscustomobject]@{
            Ranges = $ranges
            Candidates = $candidates
            ChangedFiles = if ($ranges.Count -gt 0) { @(Get-ChangedFilesFromRanges -Ranges $ranges) } else { @() }
        }
    }

    $changedFiles = @($scope.ChangedFiles)
    $candidates = @($scope.Candidates)
    $ranges = @($scope.Ranges)

    if (-not $manualFallback -and $ranges.Count -eq 0) {
        Write-Host "PUSH_CANDIDATE contains ref deletions only; no repository tree validation is required."
        return
    }

    if ($manualFallback -and $changedFiles.Count -eq 0) {
        Write-Host "No changed files detected in manual fallback; validating the HEAD candidate tree only."
    }

    foreach ($range in $ranges) {
        Invoke-GuardStep "PUSH_CANDIDATE diff check ($range)" { & git diff --check $range -- }
    }

    foreach ($candidate in $candidates) {
        if (Test-ZeroSha $candidate.RemoteSha) {
            Write-SkippedGuardStep "published migration history ($($candidate.LocalSha))" "new remote ref has no published base SHA"
            continue
        }
        Invoke-GuardStep "published migration history ($($candidate.LocalSha))" {
            node scripts/audits/audit-supabase-migration-trees.mjs "--ref=$($candidate.LocalSha)" "--base-ref=$($candidate.RemoteSha)"
        }
    }

    $secretArgs = @()
    $secretPairs = @($candidates | ForEach-Object { "$($_.LocalSha)|$($_.Range)" } | Sort-Object -Unique)
    foreach ($pair in $secretPairs) {
        $parts = $pair -split "\|", 2
        $secretArgs += "--candidate-ref=$($parts[0])"
        $secretArgs += "--candidate-range=$($parts[1])"
    }
    Invoke-GuardStep "secret audit" { & node scripts/checks/secret-audit.mjs @secretArgs }

    if (-not $Full) {
        Write-Host ""
        Write-Host "Quick PUSH_CANDIDATE checks"
        foreach ($candidateRef in @($candidates | Select-Object -ExpandProperty LocalSha -Unique)) {
            Invoke-CriticalStaticCandidateChecks -CandidateRef $candidateRef
            $candidateBaseRef = @($candidates | Where-Object { $_.LocalSha -eq $candidateRef -and -not (Test-ZeroSha $_.RemoteSha) } | Select-Object -ExpandProperty RemoteSha -Unique | Select-Object -First 1)
            $candidateRanges = @($candidates | Where-Object { $_.LocalSha -eq $candidateRef } | Select-Object -ExpandProperty Range -Unique)
            $candidateFiles = if ($candidateRanges.Count -gt 0) { @(Get-ChangedFilesFromRanges -Ranges $candidateRanges) } else { @($changedFiles) }
            Invoke-SqlSyntaxGuard -CandidateRef $candidateRef -ChangedFiles $candidateFiles
            $commitRefs = @()
            foreach ($range in $candidateRanges) {
                $commitRefs += @(git rev-list --reverse --topo-order $range)
                if ($LASTEXITCODE -ne 0) { throw "Could not enumerate commits in PUSH_CANDIDATE range $range." }
            }
            foreach ($commitRef in @($commitRefs | Select-Object -Unique)) {
                $parentOutput = @(git rev-list --parents -n 1 $commitRef)
                if ($LASTEXITCODE -ne 0) { throw "Could not inspect commit parents for $commitRef." }
                $parentRefs = @(([string]$parentOutput[0]).Trim() -split "\s+" | Select-Object -Skip 1)
                if ($parentRefs.Count -ne 1) { throw "Coverage publication requires a single-parent commit: $commitRef." }
                $commitBaseRef = [string]$parentRefs[0]
                $commitFiles = @(git diff --name-only "$($commitRef)^" $commitRef -- | ForEach-Object { $_.Replace('\', '/') })
                if ($LASTEXITCODE -ne 0) { throw "Could not enumerate files changed by commit $commitRef." }
                $hasWebRuntimePath = @($commitFiles | Where-Object {
                    $_ -match "^apps/web/src/.*\.(js|jsx|ts|tsx)$" -and $_ -notmatch "\.test\.(js|jsx|ts|tsx)$"
                }).Count -gt 0
                if (-not $hasWebRuntimePath) {
                    Write-Host "[skip] Web coverage ($commitRef): commit has no Web runtime file"
                    continue
                }
                $webCoverageFiles = @(Get-CandidateWebCoverageFiles -CandidateRef $commitRef -BaseRef $commitBaseRef)
                if ($webCoverageFiles.Count -eq 0) {
                    Write-Host "[skip] Web coverage ($commitRef): no instrumentable runtime file"
                    continue
                }
                $reuseArguments = @("scripts/ci/coverage-publication.mjs", "--candidate-ref=$commitRef", "--base-ref=$commitBaseRef", "--check-only")
                $reuseOutput = @(& node @reuseArguments 2>$null)
                if ($LASTEXITCODE -eq 0) {
                    $reuseOutput | ForEach-Object { Write-Host $_ }
                    Write-Host "[reuse] per-commit Web coverage proof is valid for $commitRef"
                } else {
                    Write-Host "[measure] no reusable valid Web coverage proof for $commitRef"
                    $reuseOutput | ForEach-Object { Write-Host $_ }
                    $dependencyMode = if (@($commitFiles | Where-Object { $_ -match '(^|/)(package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?)$' }).Count -gt 0) { "isolated" } else { "reuse" }
                    Invoke-DynamicCoverageCommand -CandidateRef $commitRef -BaseRef $commitBaseRef -Label "targeted Web behavioral tests and V8 coverage" -Command "node" -DependencyMode $dependencyMode -CommandArguments @("scripts/ci/run-targeted-web-coverage.mjs", "--base-ref=$commitBaseRef")
                }
                Invoke-CoveragePublicationGuard -CandidateRef $commitRef -BaseRef $commitBaseRef
            }
        }

        Write-Host ""
        Write-Host "Pre-push quick guardrail passed. Heavy checks remain explicit."
        return
    }

    Write-Host ""
    Write-Host "Full PUSH_CANDIDATE checks (-Full)"
    $candidatePlans = @()
    $candidateRefs = @($candidates | Select-Object -ExpandProperty LocalSha -Unique)
    foreach ($candidateRef in $candidateRefs) {
        $candidateRanges = @(
            $candidates |
                Where-Object { $_.LocalSha -eq $candidateRef } |
                Select-Object -ExpandProperty Range -Unique
        )
        $candidateFiles = @(Get-ChangedFilesFromRanges -Ranges $candidateRanges)
        $candidatePolicy = Get-ValidationPolicy -ChangedFiles $candidateFiles
        $candidateVercelConfigRelevant = $candidateFiles -contains "apps/web/vercel.json"
        $candidatePlans += [pscustomobject]@{
            CandidateRef = $candidateRef
            Ranges = $candidateRanges
            ChangedFiles = $candidateFiles
            Policy = $candidatePolicy
            DocumentationRelevant = Test-DocumentationChange -ChangedFiles $candidateFiles
            SupabaseRelevant = Test-ChangedPathPrefix -ChangedFiles $candidateFiles -Prefix "apps/web/supabase/"
            WebRelevant = [bool]$candidatePolicy.webRelevant -or $candidateVercelConfigRelevant
            WebCoverageRelevant = $false
            BuildRelevant = [bool]$candidatePolicy.buildRelevant -or $candidateVercelConfigRelevant
            MobileCoverageRelevant = @($candidateFiles | Where-Object { $_.StartsWith("apps/mobile/", [System.StringComparison]::OrdinalIgnoreCase) -and -not $_.EndsWith(".md", [System.StringComparison]::OrdinalIgnoreCase) -and -not $_.EndsWith(".mdx", [System.StringComparison]::OrdinalIgnoreCase) }).Count -gt 0
            NodeCoverageRelevant = (@($candidateFiles | Where-Object { ($_.StartsWith("scripts/", [System.StringComparison]::OrdinalIgnoreCase) -or $_.StartsWith("apps/web/scripts/", [System.StringComparison]::OrdinalIgnoreCase)) -and -not $_.EndsWith(".md", [System.StringComparison]::OrdinalIgnoreCase) -and -not $_.EndsWith(".mdx", [System.StringComparison]::OrdinalIgnoreCase) }).Count -gt 0)
            PythonCoverageRelevant = @($candidateFiles | Where-Object { $_ -match "^maintenance/python/(src|scripts)/.*\.py$" }).Count -gt 0
            DuplicationRelevant = @($candidateFiles | Where-Object { Test-DuplicationRelevantPath -Path $_ }).Count -gt 0
        }
    }

    if ($manualFallback -and $changedFiles.Count -eq 0) {
        $fullPolicy = Get-ValidationPolicy -ChangedFiles @() -Scope full
        $candidatePlans = @([pscustomobject]@{
                CandidateRef = "HEAD"
                Ranges = @($ranges[0])
                ChangedFiles = @()
                Policy = $fullPolicy
                DocumentationRelevant = $true
                SupabaseRelevant = $true
                WebRelevant = $true
                WebCoverageRelevant = $true
                BuildRelevant = $true
                MobileCoverageRelevant = $true
                NodeCoverageRelevant = $true
                PythonCoverageRelevant = $true
                DuplicationRelevant = $true
            })
    }

    foreach ($plan in $candidatePlans) {
        $coverageBaseRef = @($plan.Ranges | ForEach-Object { if ($_ -match "^([^\.]+)\.\.\.(.+)$") { $Matches[1] } } | Select-Object -First 1)
        $planHasWebRuntimePath = @($plan.ChangedFiles | Where-Object {
            $_ -match "^apps/web/src/.*\.(js|jsx|ts|tsx)$" -and $_ -notmatch "\.test\.(js|jsx|ts|tsx)$"
        }).Count -gt 0
        if (-not [string]::IsNullOrWhiteSpace([string]$coverageBaseRef) -and $planHasWebRuntimePath) {
            $webCoverageFiles = @(Get-CandidateWebCoverageFiles -CandidateRef $plan.CandidateRef -BaseRef ([string]$coverageBaseRef))
            $plan.WebCoverageRelevant = $webCoverageFiles.Count -gt 0
        }
        Invoke-StaticCandidateChecks -CandidateRefs @($plan.CandidateRef) -DocumentationRelevant ([bool]$plan.DocumentationRelevant) -SupabaseRelevant ([bool]$plan.SupabaseRelevant) -WebRelevant ([bool]$plan.WebRelevant)
        Invoke-SqlSyntaxGuard -CandidateRef $plan.CandidateRef -ChangedFiles $plan.ChangedFiles

        if ([bool]$plan.Policy.scriptsRelevant) {
            Invoke-DynamicCandidateCommand -CandidateRef $plan.CandidateRef -Label "script tests" -Command "npm" -DependencyMode "reuse" -CommandArguments @("run", "test:scripts")
        } else {
            Write-SkippedGuardStep "script tests ($($plan.CandidateRef))" "no scripts changes in this candidate"
        }

        if ([bool]$plan.WebRelevant) {
            # DYNAMIC_CANDIDATE: these gates execute in a materialized candidate
            # tree and remain distinct from STATIC_CANDIDATE checks above.
            Invoke-DynamicCandidateCommand -CandidateRef $plan.CandidateRef -Label "lint" -Command "npm" -DependencyMode "reuse" -CommandArguments @("run", "lint")
            Invoke-DynamicCandidateCommand -CandidateRef $plan.CandidateRef -Label "typecheck" -Command "npm" -DependencyMode "reuse" -CommandArguments @("run", "typecheck")

            $targetedArgs = @(
                "scripts/checks/validation-policy.mjs",
                "--run-vitest",
                "--groups",
                "security,regression"
            )
            foreach ($file in @($plan.Policy.targetedVitestFiles)) {
                $targetedArgs += @("--test-file", [string]$file)
            }
            Invoke-DynamicCandidateCommand -CandidateRef $plan.CandidateRef -Label "Vitest targeted security/regression" -Command "node" -DependencyMode "reuse" -CommandArguments $targetedArgs

            if ([bool]$plan.BuildRelevant) {
                Invoke-DynamicCandidateCommand -CandidateRef $plan.CandidateRef -Label "build" -Command "npm" -DependencyMode "isolated" -CommandArguments @("run", "build")
            } else {
                Write-SkippedGuardStep "build ($($plan.CandidateRef))" "changed web scope does not require a production build"
            }

            if ([bool]$plan.WebCoverageRelevant) {
                Invoke-DynamicCoverageCommand -CandidateRef $plan.CandidateRef -BaseRef ([string]$coverageBaseRef) -Label "Web full suite and global coverage" -CommandArguments @("run", "test:coverage")
            } else {
                Write-SkippedGuardStep "Web coverage ($($plan.CandidateRef))" "no Web instrumented files in this candidate"
            }
        } else {
            Write-SkippedGuardStep "web quality gates ($($plan.CandidateRef))" "no web-relevant changes in this candidate"
        }

        if ([bool]$plan.MobileCoverageRelevant) {
            Invoke-DynamicCoverageCommand -CandidateRef $plan.CandidateRef -Label "Mobile coverage" -CommandArguments @("run", "quality:mobile-coverage")
        } else {
            Write-SkippedGuardStep "Mobile coverage ($($plan.CandidateRef))" "no mobile changes in this candidate"
        }

        if ([bool]$plan.NodeCoverageRelevant) {
            Invoke-DynamicCoverageCommand -CandidateRef $plan.CandidateRef -Label "Node coverage" -CommandArguments @("run", "test:coverage:node")
        } else {
            Write-SkippedGuardStep "Node coverage ($($plan.CandidateRef))" "no script changes in this candidate"
        }

        if ([bool]$plan.PythonCoverageRelevant) {
            Invoke-DynamicCoverageCommand -CandidateRef $plan.CandidateRef -Label "Python coverage" -CommandArguments @("run", "test:coverage:python")
        } else {
            Write-SkippedGuardStep "Python coverage ($($plan.CandidateRef))" "no Python source changes in this candidate"
        }

        if ([bool]$plan.DuplicationRelevant) {
            Invoke-DynamicDuplicationCommand -CandidateRef $plan.CandidateRef -Label "Duplication ratchet"
        } else {
            Write-SkippedGuardStep "Duplication ratchet ($($plan.CandidateRef))" "no duplication-relevant files in this candidate"
        }

        Invoke-CoveragePublicationGuard -CandidateRef $plan.CandidateRef -BaseRef ([string]$coverageBaseRef)
        Invoke-DuplicationPublicationGuard -CandidateRef $plan.CandidateRef -BaseRef ([string]$coverageBaseRef) -ChangedFiles $plan.ChangedFiles
    }

    if ($SkipVercel) {
        Write-Host ""
        Write-Host "Vercel check skipped by flag."
        return
    }

    if ($vercelProjectFiles.Count -eq 0) {
        Write-Host ""
        Write-Host "No Vercel project link detected; skipping vercel build."
    } else {
        Write-Host ""
        Write-Host "Vercel project link detected:"
        $vercelProjectFiles | ForEach-Object { Write-Host "- $_" }
        foreach ($plan in $candidatePlans | Where-Object { [bool]$_.BuildRelevant }) {
            # HOST_ENVIRONMENT + DYNAMIC_CANDIDATE: this optional build depends on
            # the local Vercel project link and executes the candidate tree.
            Invoke-VercelBuildGuard -CandidateRef $plan.CandidateRef
        }
    }

    Write-Host ""
    Write-Host "Pre-push guardrail passed."
} finally {
    if ($null -ne $script:GuardStartedAt) {
        $script:GuardStartedAt.Stop()
        Write-Host ""
        Write-Host ("PREPUSH_TOTAL_SECONDS: {0}" -f [math]::Round($script:GuardStartedAt.Elapsed.TotalSeconds, 3))
        Write-Host ("PREPUSH_STATIC_RUNNER_INVOCATIONS: {0}" -f $script:StaticRunnerInvocations)
        Write-Host ("PREPUSH_GUARD_STEPS: {0}" -f $script:GuardStepTimings.Count)
    }
    Pop-Location
}
