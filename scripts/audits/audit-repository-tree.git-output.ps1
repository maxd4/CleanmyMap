function Invoke-GitLines {
    param(
        [Parameter(Mandatory)][string]$Repository,
        [Parameter(Mandatory)][string[]]$Arguments,
        [Parameter(Mandatory)][AllowEmptyCollection()][System.Collections.Generic.List[object]]$Errors
    )
    try {
        $output = & git -c core.quotepath=false -C $Repository @Arguments 2>$null
        if ($LASTEXITCODE -ne 0) { throw "git $($Arguments -join ' ') exited with code $LASTEXITCODE" }
        return @($output)
    }
    catch {
        $Errors.Add([pscustomobject]@{ path = $Repository; operation = "git $($Arguments -join ' ')"; error = $_.Exception.Message })
        return @()
    }
}

function Add-GitLinesToSet {
    param(
        [Parameter(Mandatory)][AllowEmptyCollection()][System.Collections.Generic.HashSet[string]]$Set,
        [Parameter(Mandatory)][AllowEmptyCollection()][object[]]$Lines
    )
    foreach ($line in $Lines) {
        if ($null -eq $line) { continue }
        $text = Normalize-GitRelativePath -Path $line.ToString()
        if ($text.Length -gt 0) { [void]$Set.Add($text) }
    }
}

function Normalize-GitRelativePath {
    param(
        [Parameter(Mandatory)][AllowEmptyString()][string]$Path
    )
    $normalized = (($Path -replace "\\", "/").Trim())
    return $normalized.Normalize([System.Text.NormalizationForm]::FormC)
}

function Get-FileGitStatus {
    param(
        [Parameter(Mandatory)][string]$RelativePath,
        [Parameter(Mandatory)][AllowEmptyCollection()][System.Collections.Generic.HashSet[string]]$Tracked,
        [Parameter(Mandatory)][AllowEmptyCollection()][System.Collections.Generic.HashSet[string]]$Untracked,
        [Parameter(Mandatory)][AllowEmptyCollection()][System.Collections.Generic.HashSet[string]]$Ignored
    )
    $normalizedRelativePath = Normalize-GitRelativePath -Path $RelativePath
    if ($Tracked.Contains($normalizedRelativePath)) { return "tracked" }
    if ($Ignored.Contains($normalizedRelativePath)) { return "ignored" }
    if ($Untracked.Contains($normalizedRelativePath)) { return "untracked" }
    return "other"
}

function Write-TreeDirectory {
    param(
        [Parameter(Mandatory)][System.IO.StreamWriter]$Writer,
        [Parameter(Mandatory)][hashtable]$DirectoryNodes,
        [Parameter(Mandatory)][string]$DirectoryPath,
        [Parameter(Mandatory)][AllowEmptyString()][string]$Prefix
    )

    $node = $DirectoryNodes[$DirectoryPath]
    $dirChildren = @($node.DirectDirs | Sort-Object { ($_ -split "/")[-1] })
    $fileChildren = @($node.DirectFiles | Sort-Object Name)
    $children = [System.Collections.Generic.List[object]]::new()
    foreach ($dirPath in $dirChildren) { $children.Add([pscustomobject]@{ Kind = "dir"; Value = $dirPath }) }
    foreach ($file in $fileChildren) { $children.Add([pscustomobject]@{ Kind = "file"; Value = $file }) }

    for ($i = 0; $i -lt $children.Count; $i++) {
        $last = ($i -eq $children.Count - 1)
        $connector = if ($last) { "└── " } else { "├── " }
        $nextPrefix = $Prefix + $(if ($last) { "    " } else { "│   " })
        $child = $children[$i]

        if ($child.Kind -eq "dir") {
            $childNode = $DirectoryNodes[$child.Value]
            $name = (($child.Value -split "/")[-1]) + "/"
            $suffix = "[{0} | {1} files | {2} dirs]" -f (Format-ByteSize ([long]$childNode.RecursiveSizeBytes)), $childNode.RecursiveFileCount, $childNode.RecursiveDirCount
            if ($childNode.IsReparsePoint) { $suffix += " [reparse-point, non traverse]" }
            $Writer.WriteLine("$Prefix$connector$name $suffix")
            if (-not $childNode.IsReparsePoint) {
                Write-TreeDirectory -Writer $Writer -DirectoryNodes $DirectoryNodes -DirectoryPath $child.Value -Prefix $nextPrefix
            }
        }
        else {
            $file = $child.Value
            $Writer.WriteLine(("$Prefix$connector$($file.Name) [{0} | {1}]" -f (Format-ByteSize ([long]$file.SizeBytes)), $file.GitStatus))
        }
    }
}

function Invoke-EndToEndSelfTest {
    param([Parameter(Mandatory)][string]$ScriptPath)

    # Regression guard: mandatory HashSet parameters must accept empty sets.
    $bindingProbe = [System.Collections.Generic.HashSet[string]]::new(
        [System.StringComparer]::OrdinalIgnoreCase
    )
    Add-GitLinesToSet -Set $bindingProbe -Lines @()
    $probeStatus = Get-FileGitStatus `
        -RelativePath "__binding_probe__" `
        -Tracked $bindingProbe `
        -Untracked $bindingProbe `
        -Ignored $bindingProbe
    if ($probeStatus -ne "other") {
        throw "self-test: empty HashSet parameter binding regression"
    }

    # Regression guard: Git may expose NFC while the filesystem-relative path
    # queried by the inventory is NFD (or the reverse). Both must classify the
    # same path identically.
    $unicodeProbe = [System.Collections.Generic.HashSet[string]]::new(
        [System.StringComparer]::OrdinalIgnoreCase
    )
    $nfcPath = "src/caf$([char]0x00E9).txt"
    $nfdPath = "src/cafe$([char]0x0301).txt"
    Add-GitLinesToSet -Set $unicodeProbe -Lines @("  $nfcPath  ")
    $unicodeStatus = Get-FileGitStatus `
        -RelativePath " $nfdPath " `
        -Tracked $unicodeProbe `
        -Untracked ([System.Collections.Generic.HashSet[string]]::new()) `
        -Ignored ([System.Collections.Generic.HashSet[string]]::new())
    if ($unicodeStatus -ne "tracked") {
        throw "self-test: NFC/NFD Git path normalization regression"
    }

    # Regression guard: the root tree renderer intentionally starts with Prefix="".
    $probeDir = [ordered]@{
        RelativePath = "probe"
        FullPath = ""
        Root = "probe"
        Depth = 1
        IsReparsePoint = $false
        DirectFiles = [System.Collections.Generic.List[object]]::new()
        DirectDirs = [System.Collections.Generic.List[string]]::new()
        RecursiveSizeBytes = [long]0
        RecursiveFileCount = [long]0
        RecursiveDirCount = [long]0
    }
    $probeNodes = @{ "probe" = $probeDir }
    $probeMarkdown = Join-Path ([System.IO.Path]::GetTempPath()) ("repo-tree-prefix-probe-{0}.txt" -f [guid]::NewGuid().ToString("N"))
    $probeWriter = [System.IO.StreamWriter]::new(
        $probeMarkdown,
        $false,
        [System.Text.UTF8Encoding]::new($false)
    )
    try {
        Write-TreeDirectory `
            -Writer $probeWriter `
            -DirectoryNodes $probeNodes `
            -DirectoryPath "probe" `
            -Prefix ""
    }
    finally {
        $probeWriter.Dispose()
        Remove-Item -LiteralPath $probeMarkdown -Force -ErrorAction SilentlyContinue
    }

    $sandbox = Join-Path ([System.IO.Path]::GetTempPath()) ("repository-inventory-selftest-" + [guid]::NewGuid().ToString("N"))
    $testRepo = Join-Path $sandbox "repo"
    $testOutput = Join-Path $testRepo "artifacts/repository-inventory"

    try {
        [System.IO.Directory]::CreateDirectory($testRepo) | Out-Null
        [System.IO.Directory]::CreateDirectory((Join-Path $testRepo "src/nested")) | Out-Null
        [System.IO.Directory]::CreateDirectory((Join-Path $testRepo ".venv")) | Out-Null
        [System.IO.Directory]::CreateDirectory((Join-Path $testRepo "node_modules/pkg")) | Out-Null
        [System.IO.Directory]::CreateDirectory((Join-Path $testRepo "src/.next/cache")) | Out-Null
        [System.IO.Directory]::CreateDirectory((Join-Path $testRepo "artifacts/old-run")) | Out-Null
        [System.IO.Directory]::CreateDirectory((Join-Path $testRepo "artifacts/local-output")) | Out-Null

        [System.IO.File]::WriteAllText((Join-Path $testRepo ".gitignore"), ".venv/`nnode_modules/`n.next/`nartifacts/`nignored.txt`n")
        [System.IO.File]::WriteAllText((Join-Path $testRepo "tracked.txt"), "tracked`n")
        [System.IO.File]::WriteAllText((Join-Path $testRepo "ignored.txt"), "ignored`n")
        [System.IO.File]::WriteAllText((Join-Path $testRepo "untracked.txt"), "untracked`n")
        [System.IO.File]::WriteAllText((Join-Path $testRepo "src/nested/sample.txt"), "nested`n")
        [System.IO.File]::WriteAllBytes((Join-Path $testRepo "oversized-candidate.bin"), [byte[]]::new(64))
        [System.IO.File]::WriteAllText((Join-Path $testRepo ".venv/pyvenv.cfg"), "home = selftest`n")
        [System.IO.File]::WriteAllText((Join-Path $testRepo ".venv/dummy.bin"), "excluded`n")
        [System.IO.File]::WriteAllText((Join-Path $testRepo "node_modules/pkg/index.js"), "generated vendor`n")
        [System.IO.File]::WriteAllText((Join-Path $testRepo "src/.next/cache/chunk.bin"), "generated next cache`n")
        [System.IO.File]::WriteAllText((Join-Path $testRepo "artifacts/old-run/report.txt"), "old artifact`n")
        [System.IO.File]::WriteAllText((Join-Path $testRepo "artifacts/local-output/generated.txt"), "local output`n")

        & git -C $testRepo init -q
        if ($LASTEXITCODE -ne 0) { throw "self-test: git init failed" }
        & git -C $testRepo config user.email "repository-inventory-selftest@example.invalid"
        & git -C $testRepo config user.name "Repository Inventory Self Test"
        & git -C $testRepo add -f -- .gitignore tracked.txt artifacts/old-run/report.txt
        if ($LASTEXITCODE -ne 0) { throw "self-test: git add failed" }
        & git -C $testRepo commit -q -m "self-test baseline"
        if ($LASTEXITCODE -ne 0) { throw "self-test: git commit failed" }

        $hostPath = (Get-Process -Id $PID).Path
        if (-not $hostPath) { throw "self-test: PowerShell host path unavailable" }

        & $hostPath -NoLogo -NoProfile -ExecutionPolicy Bypass -File $ScriptPath `
            -RepoRoot $testRepo `
            -OutputRoot $testOutput `
            -MaxFileBytes 32 `
            -SkipSelfTest
        $childExitCode = $LASTEXITCODE
        if ($childExitCode -ne 0) {
            throw "self-test: child inventory exited with code $childExitCode"
        }

        $runDir = Get-ChildItem -LiteralPath $testOutput -Directory |
            Sort-Object LastWriteTimeUtc -Descending |
            Select-Object -First 1
        if ($null -eq $runDir) { throw "self-test: no output directory produced" }

        foreach ($required in @(
            "README.md",
            "ROOT_FILES.md",
            "STRUCTURAL_CANDIDATES.md",
            "inventory.csv",
            "inventory.json",
            "root-summary.csv",
            "structural-candidates.csv",
            "excluded-trees.csv",
            "oversized-files.csv"
        )) {
            if (-not (Test-Path -LiteralPath (Join-Path $runDir.FullName $required) -PathType Leaf)) {
                throw "self-test: missing output $required"
            }
        }
        if (-not (Test-Path -LiteralPath (Join-Path $runDir.FullName "roots/src.md") -PathType Leaf)) {
            throw "self-test: missing roots/src.md"
        }

        $inventory = @(Import-Csv -LiteralPath (Join-Path $runDir.FullName "inventory.csv"))
        $expectedStatuses = @{
            "tracked.txt" = "tracked"
            "artifacts/old-run/report.txt" = "tracked"
            "ignored.txt" = "ignored"
            "untracked.txt" = "untracked"
        }
        foreach ($item in $expectedStatuses.GetEnumerator()) {
            $row = $inventory | Where-Object { $_.path -eq $item.Key -and $_.type -eq "file" } | Select-Object -First 1
            if ($null -eq $row) { throw "self-test: missing inventory row $($item.Key)" }
            if ($row.git_status -ne $item.Value) {
                throw "self-test: $($item.Key) expected $($item.Value), got $($row.git_status)"
            }
        }

        if ($inventory | Where-Object { $_.path -eq ".git" -or $_.path -like ".git/*" }) {
            throw "self-test: .git unexpectedly present in detailed inventory"
        }
        if ($inventory | Where-Object { $_.path -eq ".venv" -or $_.path -like ".venv/*" }) {
            throw "self-test: virtualenv unexpectedly present in detailed inventory"
        }
        foreach ($excludedPath in @("node_modules", "src/.next")) {
            if ($inventory | Where-Object { $_.path -eq $excludedPath -or $_.path -like "$excludedPath/*" }) {
                throw "self-test: $excludedPath unexpectedly present in detailed inventory"
            }
        }

        if (-not ($inventory | Where-Object { $_.path -eq "artifacts" -and $_.type -eq "directory" })) {
            throw "self-test: versioned artifacts directory missing from detailed inventory"
        }
        if (-not ($inventory | Where-Object { $_.path -eq "artifacts/old-run/report.txt" -and $_.git_status -eq "tracked" })) {
            throw "self-test: versioned artifacts evidence missing from detailed inventory"
        }
        if (-not (Test-Path -LiteralPath $testOutput -PathType Container)) {
            throw "self-test: local output directory was not created"
        }

        $oversizedRows = @(Import-Csv -LiteralPath (Join-Path $runDir.FullName "oversized-files.csv"))
        $oversizedCandidate = $oversizedRows | Where-Object { $_.path -eq "oversized-candidate.bin" } | Select-Object -First 1
        if ($null -eq $oversizedCandidate -or $oversizedCandidate.git_status -ne "untracked" -or [long]$oversizedCandidate.size_bytes -ne 64 -or [long]$oversizedCandidate.limit_bytes -ne 32) {
            throw "self-test: over-budget untracked file did not produce the deterministic expected alert"
        }

        $readmeText = [System.IO.File]::ReadAllText((Join-Path $runDir.FullName "README.md"))
        foreach ($aggregateName in @(".git", ".venv", "node_modules", "src/.next", "artifacts")) {
            if (-not $readmeText.Contains($aggregateName)) {
                throw "self-test: aggregate $aggregateName missing from README"
            }
        }

        Write-Host "Self-test PowerShell/filesystem/Git : OK" -ForegroundColor Green
    }
    finally {
        if (Test-Path -LiteralPath $sandbox) {
            Remove-Item -LiteralPath $sandbox -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
}
