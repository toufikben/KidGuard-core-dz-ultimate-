param(
  [string]$Out = "ui.txt",
  [switch]$Clickable
)

# Dump the current UI hierarchy from the connected device and write a
# UTF-8 decoded, human-readable listing (Arabic renders correctly).
$ErrorActionPreference = "Stop"
$remote = "/sdcard/kg_ui.xml"
$local = Join-Path $env:TEMP "kg_ui.xml"

$ErrorActionPreference = "Continue"
& adb shell uiautomator dump $remote 2>&1 | Out-Null
& adb pull $remote $local 2>&1 | Out-Null
$ErrorActionPreference = "Stop"

$raw = [System.IO.File]::ReadAllText($local, [System.Text.Encoding]::UTF8)
$lines = New-Object System.Collections.Generic.List[string]

foreach ($m in [regex]::Matches($raw, '<node [^>]*>')) {
  $n = $m.Value
  $text = ""
  if ($n -match 'text="([^"]*)"') { $text = $matches[1] }
  $desc = ""
  if ($n -match 'content-desc="([^"]*)"') { $desc = $matches[1] }
  $bounds = ""
  if ($n -match 'bounds="([^"]+)"') { $bounds = $matches[1] }
  $cls = ""
  if ($n -match 'class="([^"]+)"') { $cls = $matches[1].Split('.')[-1] }
  $clickable = $n -match 'clickable="true"'
  $checked = $n -match 'checked="true"'
  $scrollable = $n -match 'scrollable="true"'
  $enabled = $n -match 'enabled="false"' -eq $false

  if ($bounds -eq "[0,0][0,0]") { continue }
  if ($text -eq "" -and $desc -eq "" -and $cls -ne "EditText") { continue }
  if ($Clickable -and -not $clickable) { continue }

  $flags = @()
  if ($clickable) { $flags += "C" }
  if ($checked) { $flags += "ON" }
  if ($scrollable) { $flags += "S" }
  if (-not $enabled) { $flags += "DIS" }
  $flag = ($flags -join ",")

  $label = if ($text -ne "") { $text } else { "" }
  $lines.Add(("{0,-8} {1,-12} {2} | {3}" -f $flag, $cls, $label, $bounds))
  if ($desc -ne "" -and $desc -ne $text) {
    $lines.Add(("{0,-8} {1,-12} desc: {2} | {3}" -f $flag, $cls, $desc, $bounds))
  }
}

$lines | Set-Content -Path $Out -Encoding UTF8
Write-Output "wrote $Out ($($lines.Count) lines)"
