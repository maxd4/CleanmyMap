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

    . (Join-Path $PSScriptRoot "pre_push_guard-inputs.ps1")
    . (Join-Path $PSScriptRoot "pre_push_guard-checks.ps1")

    function Acquire-PushFinalizationLock {
        if ($manualFallback -or $env:CMM_GIT_HOOK_STAGE -ne "pre-push") { return }
        try {
            $gitPid = 0
            $hookShellPid = 0
            if ($env:CMM_GIT_HOOK_SHELL_PID -match "^[1-9][0-9]*$") { $hookShellPid = [int]$env:CMM_GIT_HOOK_SHELL_PID }
            $processId = if ($hookShellPid -gt 0) { $hookShellPid } else { $PID }
            $gitPidOutput = @(& node scripts/ci/git-hook-owner.mjs "--pid=$processId" 2>&1)
            if ($LASTEXITCODE -ne 0) { throw "Could not inspect the Git hook process tree: $($gitPidOutput -join ' ')" }
            $gitPid = [int](($gitPidOutput | Select-Object -Last 1).ToString().Trim())
        } catch {
            throw "Cannot inspect the Git process required to serialize PUSH_CANDIDATE finalization."
        }
        if ($gitPid -le 0 -and $env:CMM_GIT_HOOK_STAGE -eq "pre-push") { throw "Cannot resolve the Git process required to serialize PUSH_CANDIDATE finalization." }
        if ($gitPid -le 0) { throw "Cannot resolve the Git process required to serialize PUSH_CANDIDATE finalization." }
        $candidateSha = (& git rev-parse --verify 'HEAD^{commit}').Trim()
        $lockOutput = @(& node scripts/ci/publication-finalization-lock.mjs acquire "--owner-pid=$gitPid" "--candidate-sha=$candidateSha" 2>&1)
        if ($LASTEXITCODE -ne 0) { throw "Could not serialize PUSH_CANDIDATE finalization: $($lockOutput -join ' ')" }
        Write-Host "PUSH_FINALIZATION_LOCK: acquired after candidate validation for Git PID $gitPid (held through push completion)."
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
        Acquire-PushFinalizationLock
        return
    }

    if ($manualFallback -and $changedFiles.Count -eq 0) {
        Write-Host "No changed files detected in manual fallback; validating the HEAD candidate tree only."
    }

    foreach ($range in $ranges) {
        Invoke-GuardStep "commit attribution attestation ($range)" {
            node scripts/ci/publish-commit-attribution.mjs "--verify-range=$range"
        }
        Invoke-GuardStep "PUSH_CANDIDATE diff check ($range)" {
            node scripts/ci/check-patch-whitespace.mjs "--range=$range"
        }
    }

    foreach ($candidate in $candidates) {
        if (Test-ZeroSha $candidate.RemoteSha) {
            Write-SkippedGuardStep "published migration history ($($candidate.LocalSha))" "new remote ref has no published base SHA"
            continue
        }
        $candidateFiles = @(Get-ChangedFilesFromRanges -Ranges @($candidate.Range))
        if (@($candidateFiles | Where-Object { $_ -like "apps/web/supabase/migrations/*" }).Count -gt 0) {
            Invoke-GuardStep "published migration history ($($candidate.LocalSha))" {
                node scripts/audits/audit-supabase-migration-trees.mjs "--ref=$($candidate.LocalSha)" "--base-ref=$($candidate.RemoteSha)"
            }
        } else {
            Write-SkippedGuardStep "published migration history ($($candidate.LocalSha))" "no migration changed"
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
            $candidateRanges = @($candidates | Where-Object { $_.LocalSha -eq $candidateRef } | Select-Object -ExpandProperty Range -Unique)
            $candidateFiles = if ($candidateRanges.Count -gt 0) { @(Get-ChangedFilesFromRanges -Ranges $candidateRanges) } else { @($changedFiles) }
            Invoke-CriticalStaticCandidateChecks -CandidateRef $candidateRef -CandidateRanges $candidateRanges -ChangedFiles $candidateFiles
            Invoke-SqlSyntaxGuard -CandidateRef $candidateRef -ChangedFiles $candidateFiles
            Write-SkippedGuardStep "behavioral suites and coverage ($candidateRef)" "run through the changed-surface CI; they do not gate Git publication"
        }

        Write-Host ""
    Write-Host "Pre-push essential guardrail passed. Complementary checks run through CI."
        Acquire-PushFinalizationLock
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
        Acquire-PushFinalizationLock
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
    Acquire-PushFinalizationLock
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
