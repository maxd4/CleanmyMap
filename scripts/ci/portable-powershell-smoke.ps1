param(
    [Parameter(Mandatory = $true)]
    [string]$Value
)

$expected = [string][char]0xE9 + "t" + [char]0xE9 + " avec espaces"
if ($Value -cne $expected) {
    throw "PowerShell argument encoding or whitespace was not preserved."
}

[Console]::Out.WriteLine("POWERSHELL_PORTABILITY_OK")
