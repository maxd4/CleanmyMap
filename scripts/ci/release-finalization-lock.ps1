Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
$processes = @(Get-CimInstance Win32_Process)
$hookShellPid = 0
if ($env:CMM_GIT_HOOK_SHELL_PID -match "^[1-9][0-9]*$") { $hookShellPid = [int]$env:CMM_GIT_HOOK_SHELL_PID }
$processId = if ($hookShellPid -gt 0) { $hookShellPid } else { $PID }
$parentPid = [int](($processes | Where-Object { $_.ProcessId -eq $processId } | Select-Object -First 1).ParentProcessId)
$gitPid = 0
while ($parentPid -gt 0) {
    $parentProcess = $processes | Where-Object { $_.ProcessId -eq $parentPid } | Select-Object -First 1
    if (-not $parentProcess) { break }
    if ($parentProcess.Name -match "^git(?:\.exe)?$") { $gitPid = $parentPid; break }
    $parentPid = [int]$parentProcess.ParentProcessId
}
if ($gitPid -le 0) { throw "Cannot resolve the Git process that owns the post-commit hook." }
node scripts/ci/publication-finalization-lock.mjs release "--owner-pid=$gitPid"
if ($LASTEXITCODE -ne 0) { throw "Failed to release the Git commit finalization lock." }
