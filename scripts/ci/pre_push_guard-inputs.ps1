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
        if ($normalized -match "^(apps/web/src|apps/web/scripts|apps/web/data|apps/mobile|scripts|maintenance/python|apps/web/supabase/tests|e2e)/") {
            return $normalized -match "\.(js|jsx|ts|tsx|mjs|cjs|mts|cts|py|sql)$" -or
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
            "scripts/checks/duplication-sql-tests-baseline.json",
            "scripts/checks/duplication-justifications.json",
            "scripts/ci/duplication-publication.mjs",
            "package.json",
            "package-lock.json",
            "apps/web/package.json",
            "apps/web/package-lock.json"
        ) -contains $normalized
    }
