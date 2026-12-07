$ErrorActionPreference = "Stop"

$Root = $PSScriptRoot
$ReleaseDir = Join-Path $Root "src-tauri\target\release"
$ExePath = Join-Path $ReleaseDir "swiftplay-v2.exe"
$DefaultIco = Join-Path $Root "src-tauri\icons\icon.ico"

if (-not (Test-Path -LiteralPath $ExePath)) {
    throw "No se encontró el ejecutable compilado en: $ExePath"
}

$Dll = Get-ChildItem -Path (Join-Path $ReleaseDir "build") -Filter "WebView2Loader.dll" -Recurse -ErrorAction SilentlyContinue |
    Where-Object { $_.FullName -match "x64" } |
    Select-Object -First 1
if ($Dll) {
    Copy-Item -LiteralPath $Dll.FullName -Destination (Join-Path $ReleaseDir "WebView2Loader.dll") -Force
}

$IconsDir = Join-Path $env:LOCALAPPDATA "SwiftPlay-v2\icons"
New-Item -ItemType Directory -Path $IconsDir -Force | Out-Null

$DeskIco = Get-ChildItem -Path $IconsDir -Filter "swiftplay_desktop_*.ico" -ErrorAction SilentlyContinue | Select-Object -First 1
$TaskIco = Get-ChildItem -Path $IconsDir -Filter "swiftplay_taskbar_*.ico" -ErrorAction SilentlyContinue | Select-Object -First 1
$DeskIconLoc = if ($DeskIco) { "$($DeskIco.FullName),0" } else { "$DefaultIco,0" }
$TaskIconLoc = if ($TaskIco) { "$($TaskIco.FullName),0" } else { "$DefaultIco,0" }

$Ws = New-Object -ComObject WScript.Shell
$DeskLnk = Join-Path ([Environment]::GetFolderPath("Desktop")) "SwiftPlay v2.lnk"
$StartLnk = Join-Path ([Environment]::GetFolderPath("Programs")) "SwiftPlay v2.lnk"

foreach ($Entry in @(
    @{ Path = $DeskLnk; Icon = $DeskIconLoc },
    @{ Path = $StartLnk; Icon = $TaskIconLoc }
)) {
    if (Test-Path -LiteralPath $Entry.Path) {
        Remove-Item -LiteralPath $Entry.Path -Force -ErrorAction SilentlyContinue
    }
    $Sc = $Ws.CreateShortcut($Entry.Path)
    $Sc.TargetPath = $ExePath
    $Sc.WorkingDirectory = $ReleaseDir
    $Sc.IconLocation = $Entry.Icon
    $Sc.WindowStyle = 1
    $Sc.Description = "SwiftPlay v2"
    $Sc.Save()
}

$RunKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"
if (-not (Test-Path $RunKey)) {
    New-Item -Path $RunKey -Force | Out-Null
}
Set-ItemProperty -Path $RunKey -Name "SwiftPlayV2" -Value "`"$ExePath`"" -Type String

Write-Host "Accesos directos e inicio automatico listos: $DeskLnk"
