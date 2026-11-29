Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
$hookShellPid = 0
if ($env:CMM_GIT_HOOK_SHELL_PID -match "^[1-9][0-9]*$") { $hookShellPid = [int]$env:CMM_GIT_HOOK_SHELL_PID }
$processId = if ($hookShellPid -gt 0) { $hookShellPid } else { $PID }
$gitPidOutput = @(& node scripts/ci/git-hook-owner.mjs "--pid=$processId" 2>&1)
if ($LASTEXITCODE -ne 0) { throw "Could not inspect the Git hook process tree: $($gitPidOutput -join ' ')" }
$gitPid = [int](($gitPidOutput | Select-Object -Last 1).ToString().Trim())
if ($gitPid -le 0) { throw "Cannot resolve the Git process that owns the post-commit hook." }
node scripts/ci/publication-finalization-lock.mjs release "--owner-pid=$gitPid"
if ($LASTEXITCODE -ne 0) { throw "Failed to release the Git commit finalization lock." }
