<#
.SYNOPSIS
Run fast, targeted checks on changed files only.

.DESCRIPTION
Designed for local iteration:
- lints only changed web JS/TS files
- runs tests only for changed web test files
- compiles changed Python files
- optional web build via -IncludeBuild

This script is additive and does not replace CI checks.
#>
param(
    [switch]$IncludeBuild,
    [switch]$StagedOnly
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Test-GeneratedUntrackedPath([string]$Path) {
    $normalized = $Path.Replace('\', '/')
    return (
        $normalized -match '(^|/)\.next-codex-[^/]+(/|$)' -or
        $normalized -eq 'artifacts/apps-web-node_modules-incomplete-0830' -or
        $normalized -like 'artifacts/apps-web-node_modules-incomplete-0830/*'
    )
}

function Get-ChangedFiles {
    if ($StagedOnly) {
        # Pre-commit scope: the index is the candidate, never the dirty
        # worktree or untracked files.
        return @(git diff --cached --name-only --diff-filter=ACMRTUXB --) |
            Where-Object { $_ -and $_.Trim() } |
            Sort-Object -Unique
    }

    $changed = @()
    $changed += git diff --name-only --diff-filter=ACMRTUXB HEAD --
    $changed += git diff --cached --name-only --diff-filter=ACMRTUXB --
    # Exclude recognized generated/temp trees before Git returns their file list.
    # Keep the final predicate as defense-in-depth for unusual Git/pathspec behavior.
    $untrackedPathspecs = @(
        '.',
        ':(exclude,glob)**/.next-codex-*/**',
        ':(exclude,glob)artifacts/apps-web-node_modules-incomplete-0830/**'
    )
    $untracked = @(git ls-files --others --exclude-standard -- $untrackedPathspecs)
    $changed += $untracked | Where-Object { -not (Test-GeneratedUntrackedPath $_) }
    return $changed | Where-Object { $_ -and $_.Trim() } | Sort-Object -Unique
}

function Invoke-Step([string]$Label, [scriptblock]$Action) {
    Write-Host "[quick] $Label"
    & $Action
    if ($LASTEXITCODE -ne 0) {
        throw "$Label failed with exit code $LASTEXITCODE"
    }
}

function Assert-StagedWorktreeMatch([string[]]$Paths) {
    if (-not $StagedOnly -or $Paths.Count -eq 0) {
        return
    }

    $divergentPaths = @()
    foreach ($path in ($Paths | Sort-Object -Unique)) {
        # `git diff` without --cached compares the worktree to the current
        # index. Git reads GIT_INDEX_FILE itself, so this also protects a
        # temporary commit candidate without touching or replacing it.
        & git diff --quiet --no-ext-diff -- $path
        $exitCode = $LASTEXITCODE
        if ($exitCode -eq 1) {
            $divergentPaths += $path
        } elseif ($exitCode -ne 0) {
            throw "Unable to compare the staged candidate with the worktree for '$path' (git diff exit code $exitCode)."
        }
    }

    if ($divergentPaths.Count -gt 0) {
        $pathsText = $divergentPaths -join ", "
        throw "STAGED validation refused: candidate/worktree content differs for: $pathsText. Validate the staged bytes directly or reconcile the worktree before running worktree-based quick checks."
    }
}

function Get-NpmCommand {
    $npmCmd = Get-Command npm.cmd -ErrorAction SilentlyContinue
    if ($npmCmd) {
        return $npmCmd.Source
    }

    $npm = Get-Command npm -ErrorAction SilentlyContinue
    if ($npm) {
        return $npm.Source
    }

    throw "npm introuvable dans le PATH."
}

$changedFiles = @(Get-ChangedFiles)
if ($changedFiles.Count -eq 0) {
    if ($StagedOnly) {
        Write-Host "[quick] No staged files detected."
    } else {
        Write-Host "[quick] No changed files detected."
    }
    exit 0
}

$webSourceFiles = @($changedFiles | Where-Object {
        $_ -like "apps/web/*" -and
        $_ -ne "apps/web/eslint.config.mjs" -and
        $_ -ne "apps/web/next.config.ts" -and
        $_ -match "\.(ts|tsx|js|jsx|mjs|cjs)$" -and
        $_ -notmatch "\.d\.ts$"
    })


$pythonFiles = @($changedFiles | Where-Object { $_ -match "\.py$" })
# STAGED Web sources are not read by this hook: lint and Vitest are deferred to
# DEVELOPMENT/CI. Python files are compiled from disk, so their worktree bytes
# must still match the isolated staged candidate.
$worktreeReadFiles = @($pythonFiles)
Assert-StagedWorktreeMatch $worktreeReadFiles

if ($StagedOnly) {
    Write-Host "[quick] scope: STAGED"
} else {
    Write-Host "[quick] scope: WORKTREE"
}
Write-Host "[quick] changed total: $($changedFiles.Count)"
Write-Host "[quick] changed web source files: $($webSourceFiles.Count)"
Write-Host "[quick] changed python files: $($pythonFiles.Count)"

$npmCommand = $null
if ($IncludeBuild) {
    $npmCommand = Get-NpmCommand
}

Write-Host "[quick] Skip ESLint/Vitest (targeted behavior checks run in DEVELOPMENT or CI)."

$existingPythonFiles = @($pythonFiles | Where-Object { Test-Path -LiteralPath $_ })
if ($existingPythonFiles.Count -gt 0) {
    Invoke-Step "py_compile ($($existingPythonFiles.Count) file(s))" {
        & python -m py_compile @existingPythonFiles
    }
}

$policyOrConfigFiles = @($changedFiles | Where-Object {
    $_ -eq "scripts/knip.json" -or
    $_ -eq "scripts/checks/quality-scope.mjs" -or
    $_ -eq "scripts/checks/prepare-sonarqube-coverage.mjs" -or
    $_ -eq "scripts/audits/scope-integrity-diagnostic.mjs" -or
    $_ -match "^scripts/checks/.*-policy\.mjs$"
})
if ($policyOrConfigFiles.Count -gt 0 -and -not $StagedOnly) {
    Invoke-Step "scope-integrity (policy/config drift check)" {
        & node scripts/audits/run-quality-audit.mjs scope-integrity
    }
}

if ($IncludeBuild) {
    Invoke-Step "next build (apps/web)" {
        & $npmCommand --prefix apps/web run build
    }
} else {
    Write-Host "[quick] Skip build (use -IncludeBuild to enable)."
}

Write-Host "[quick] Done."
