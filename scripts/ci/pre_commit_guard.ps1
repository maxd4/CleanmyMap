param()

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..\..")
Push-Location $RepoRoot

try {
    $GitIndexFile = $env:GIT_INDEX_FILE
    $finalizationGitPid = 0
    $finalizationLockAcquired = $false
    $finalizationLockNested = $false
    $commitGuardSucceeded = $false

    try {
        $hookShellPid = 0
        if ($env:CMM_GIT_HOOK_SHELL_PID -match "^[1-9][0-9]*$") { $hookShellPid = [int]$env:CMM_GIT_HOOK_SHELL_PID }
        $processId = if ($hookShellPid -gt 0) { $hookShellPid } else { $PID }
        $gitPidOutput = @(& node scripts/ci/git-hook-owner.mjs "--pid=$processId" 2>&1)
        if ($LASTEXITCODE -ne 0) { throw "Could not inspect the Git hook process tree: $($gitPidOutput -join ' ')" }
        $finalizationGitPid = [int](($gitPidOutput | Select-Object -Last 1).ToString().Trim())
    } catch {
        # Direct validation commands do not belong to a Git commit phase.
    }

    if ($finalizationGitPid -le 0 -and $env:CMM_GIT_HOOK_STAGE -eq "pre-commit") {
        throw "Cannot resolve the Git process required to serialize this commit's final validation."
    }
    if ($finalizationGitPid -le 0 -and -not [string]::IsNullOrWhiteSpace($env:GIT_PREFIX)) {
        throw "Cannot resolve the Git process required to serialize this commit's final validation."
    }

    if ($finalizationGitPid -gt 0) {
        $candidateSha = (& git rev-parse --verify 'HEAD^{commit}').Trim()
        $lockOutput = @(& node scripts/ci/publication-finalization-lock.mjs acquire "--owner-pid=$finalizationGitPid" "--candidate-sha=$candidateSha" 2>&1)
        if ($LASTEXITCODE -ne 0) { throw "Could not serialize finalization for Git commit: $($lockOutput -join ' ')" }
        $lockRecord = ($lockOutput | Select-Object -Last 1) | ConvertFrom-Json
        $finalizationLockAcquired = $true
        $finalizationLockNested = [bool]$lockRecord.nested
    }

    function Invoke-GuardStep {
        param(
            [Parameter(Mandatory = $true)]
            [string]$Label,
            [Parameter(Mandatory = $true)]
            [scriptblock]$Command
        )

        Write-Host ""
        Write-Host "==> $Label"
        & $Command

        if ($LASTEXITCODE -ne 0) {
            throw "$Label failed with exit code $LASTEXITCODE"
        }
    }

    Write-Host "Pre-commit guardrail"
    Write-Host "Repository: $RepoRoot"

    $stagedFiles = @(git diff --cached --name-only --diff-filter=ACMRTUXB -- |
        Where-Object { $_ -and $_.Trim() } |
        ForEach-Object { $_.Replace('\', '/') })

    $hasQuickFiles = @($stagedFiles | Where-Object {
            ($_ -like "apps/web/*" -and
            $_ -ne "apps/web/eslint.config.mjs" -and
            $_ -ne "apps/web/next.config.ts" -and
            $_ -match "\.(ts|tsx|js|jsx|mjs|cjs)$" -and
            $_ -notmatch "\.d\.ts$") -or
            $_ -match "\.py$"
        }).Count -gt 0

    $hasTypographyFiles = @($stagedFiles | Where-Object {
            $_ -match "^apps/web/src/.*\.(tsx|jsx|css|scss|html)$"
        }).Count -gt 0

    $hasSupabaseFiles = @($stagedFiles | Where-Object {
            $_ -like "apps/web/supabase/*"
        }).Count -gt 0

    $hasSqlFiles = @($stagedFiles | Where-Object {
            $_ -match "\.sql$" -or $_ -like "apps/web/supabase/*"
        }).Count -gt 0

    Invoke-GuardStep "staged canonical workspace sentinels" { node scripts/checks/check-canonical-workspaces.mjs --staged }

    if ($hasQuickFiles) {
        $powerShellExe = (Get-Process -Id $PID).Path
        if (-not $powerShellExe) {
            $pwshCmd = Get-Command pwsh -ErrorAction SilentlyContinue
            $powerShellExe = if ($pwshCmd) { $pwshCmd.Source } else { "powershell" }
        }
        Invoke-GuardStep "staged-surface quick checks" { & $powerShellExe -NoProfile -ExecutionPolicy Bypass -File scripts/checks/check_changed_quick.ps1 -StagedOnly }
    } else {
        Write-Host "[skip] staged-surface quick checks: no staged web JS/TS or Python files"
    }

    # Behavioral and V8 validation runs after the attributed commit,
    # against the immutable final publication candidate; it does not block
    # local commits when that evidence is missing or insufficient. The
    # publisher and pre-push remain the enforcement gates.

    if ($hasTypographyFiles) {
        Invoke-GuardStep "staged readable typography" { node scripts/checks/check-readable-typography.mjs --staged }
    } else {
        Write-Host "[skip] staged readable typography: no staged web UI/style files"
    }

    Invoke-GuardStep "staged secret audit" { node scripts/checks/secret-audit.mjs --staged-only }

    if ($hasSupabaseFiles) {
        Invoke-GuardStep "staged Supabase migration history" { node scripts/audits/audit-supabase-migration-trees.mjs --staged }
    } else {
        Write-Host "[skip] staged Supabase migration history: no staged Supabase files"
    }

    if ($hasSqlFiles) {
        Invoke-GuardStep "staged SQL syntax" { node scripts/ci/validate-sql-syntax.mjs --staged }
    } else {
        Write-Host "[skip] staged SQL syntax: no staged SQL or Supabase files"
    }

    Invoke-GuardStep "staged diff check" {
        $stagedDiffPaths = @(& git diff --cached --name-only --diff-filter=ACDMRTUXB --)
        if ($LASTEXITCODE -ne 0) { return }
        $regularDiffPaths = @($stagedDiffPaths | Where-Object { -not $_.EndsWith(".patch", [StringComparison]::OrdinalIgnoreCase) })
        if ($regularDiffPaths.Count -gt 0) {
            & git diff --cached --check -- @regularDiffPaths
            if ($LASTEXITCODE -ne 0) { return }
        }
        node scripts/ci/check-patch-whitespace.mjs --staged
    }

    Write-Host ""
    Write-Host "Pre-commit guardrail passed."
    $commitGuardSucceeded = $true
} finally {
    if ($finalizationLockAcquired -and -not $finalizationLockNested -and -not ($commitGuardSucceeded -and $finalizationGitPid -gt 0)) {
        & node scripts/ci/publication-finalization-lock.mjs release "--owner-pid=$finalizationGitPid"
        if ($LASTEXITCODE -ne 0) { Write-Warning "Could not release failed pre-commit finalization lock; stale-owner recovery will verify it." }
    }
    if ($GitIndexFile) {
        $env:GIT_INDEX_FILE = $GitIndexFile
    }
    Pop-Location
}
