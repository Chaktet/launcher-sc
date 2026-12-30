# Disposable hosted runner only. Do not run this installer test on developer devices.
$ErrorActionPreference = 'Stop'
if ($env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:RUNNER_OS -cne 'Windows' -or
    $env:GITHUB_REPOSITORY -cne 'Chaktet/launcher-sc' -or $env:GITHUB_EVENT_NAME -cne 'push' -or
    $env:GITHUB_REF -cne 'refs/heads/test/win-1221-install' -or $env:GITHUB_ACTIONS -cne 'true') {
    throw 'Not the hosted installer test'
}
$checks = @{
    '1.22.1'  = 'b0759c68c0e2622900d8e8d1a57673967e2e7debc1dfd68e3a09511c599a3aa4'
    '1.21.6'  = '93cbc1d861932bb952129cfa352f8aa77063226a6f42c9c793263644c3bf79d5'
    '1.22.0'  = '69b78eac3b444c41ceefbead6b68e093309f2d0b64c4655f166d3179766f24e3'
    '1.17.24' = 'fcf96ab1b4fd9f2b587238410a1d994b6006dc2c94f8b5d898348761afba05b6'
}
$work = (New-Item -ItemType Directory -Path (Join-Path $env:RUNNER_TEMP 'windows-install-check')).FullName
$shell = New-Object -ComObject WScript.Shell
$links = 'Programs','DesktopDirectory' | ForEach-Object {
    Join-Path ([Environment]::GetFolderPath($_, 'Create')) 'SC Launcher.lnk'
}
function Get-Setup($version) {
    $file = Join-Path $work "SC-Launcher-setup-$version.exe"
    $url = if ($version -eq '1.22.1') {
        'https://descargas.servidorcobblemon.es/SC-Launcher-setup.exe'
    } else {
        "https://github.com/Chaktet/launcher-sc/releases/download/v$version/SC-Launcher-setup-$version.exe"
    }
    if (!(Test-Path -LiteralPath $file)) {
        curl.exe --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --retry 2 --max-time 180 --output $file $url
        if ($LASTEXITCODE) { throw "Download $version failed" }
    }
    if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $checks[$version]) { throw "Installer hash mismatch $version" }
    $sig = Get-AuthenticodeSignature -LiteralPath $file
    if ($sig.Status -ne 'Valid') { throw "Signature $version $($sig.Status): $($sig.StatusMessage)" }
    Write-Host "INSTALL $version SHA256 verified, Authenticode valid"
    return $file
}
function Install-Version($version, $options) {
    $file = Get-Setup $version
    $job = Start-Process -FilePath $file -ArgumentList $options -PassThru -WindowStyle Hidden
    if (!$job.WaitForExit(150000)) { throw "Installer $version timeout" }
    if ($job.ExitCode -ne 0) { throw "Installer $version exit $($job.ExitCode)" }
    Write-Host "INSTALL $version $options exit 0"
}
function Read-Link($file) {
    if (!(Test-Path -LiteralPath $file)) { throw "Missing link in $(Split-Path (Split-Path $file) -Leaf)" }
    return $shell.CreateShortcut($file)
}
function Test-Version($exe, $expected) {
    $actual = (Get-Item -LiteralPath $exe).VersionInfo.ProductVersion
    if ($actual -ne $expected -and $actual -ne "$expected.0") { throw "Version mismatch $actual vs $expected" }
}
function Test-Launch($updated) {
    $deadline = [DateTime]::UtcNow.AddSeconds(18)
    do {
        $main = @(Get-CimInstance Win32_Process -Filter "Name='SC Launcher.exe'" | Where-Object { $_.CommandLine -notmatch '--type=' })
        if ($main.Count) { break }
        Start-Sleep -Milliseconds 500
    } while ([DateTime]::UtcNow -lt $deadline)
    if ($main.Count -ne 1) { throw "Unexpected primary process count $($main.Count)" }
    $current = $main[0].ExecutablePath -eq $installed
    $flag = $main[0].CommandLine -match '--updated'
    Write-Host "LAUNCH correct-path=$current updated-flag=$flag"
    if (!$current -or ($updated -ne $flag)) { throw 'Unexpected relaunch' }
    Start-Sleep -Seconds 3
    $mainProcess = Get-Process -Id $main[0].ProcessId
    if ($mainProcess.Path -ne $installed) { throw 'Main process changed' }
    Stop-Process -InputObject $mainProcess -Force
    $mainProcess.WaitForExit(5000) | Out-Null
    Start-Sleep -Seconds 2
}
function Test-Install($updated) {
    Test-Version $installed '1.22.1'
    Test-Launch $updated
    $manifest = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'win-install-hashes.json') -Raw | ConvertFrom-Json -AsHashtable
    foreach ($key in $manifest.Keys) {
        if ((Get-FileHash -LiteralPath (Join-Path $folder $key) -Algorithm SHA256).Hash -ne $manifest[$key]) { throw "Payload mismatch $key" }
    }
    foreach ($file in $links) {
        $link = Read-Link $file
        $target = $link.TargetPath -eq $installed
        $arguments = $link.Arguments -ceq $(if ($updated) { $custom } else { '' })
        $wd = !$updated -or ($link.WorkingDirectory -eq $folder)
        $icon = !$updated -or (($link.IconLocation -split ',')[0] -eq $installed)
        Write-Host "LINK $(Split-Path (Split-Path $file) -Leaf) target=$target arguments=$arguments cwd=$wd icon=$icon"
        if (!$target -or !$arguments -or !$wd -or !$icon) { throw 'Shortcut mismatch' }
    }
    Write-Host "PAYLOAD $($manifest.Count) hashes verified"
}
if ((Test-Path -LiteralPath $links[0]) -or (Test-Path -LiteralPath $links[1])) { throw 'Not a clean VM' }
Write-Host "HOST explorer=$([bool](Get-Process explorer -ErrorAction SilentlyContinue))"
Install-Version '1.22.1' '/S --force-run'
$installed = (Read-Link $links[0]).TargetPath
$folder = Split-Path $installed
if ((Split-Path $installed -Leaf) -ne 'SC Launcher.exe' -or !(($folder + '\').StartsWith("$env:LOCALAPPDATA\Programs\", [StringComparison]::OrdinalIgnoreCase))) { throw 'Unexpected install location' }
Test-Install $false
Write-Host 'PASS clean'
$custom = '--qa-custom "two words"'
$markers = @('SC Launcher\preserve.txt','.helioslauncher\instances\fixture\saves\Example\level.dat','.helioslauncher\common\fixture.dat') | ForEach-Object {
    $dest = Join-Path $env:APPDATA $_
    New-Item -ItemType Directory -Path (Split-Path $dest) -Force | Out-Null
    Set-Content -LiteralPath $dest -Value 'retained'
    $dest
}
foreach ($base in '1.21.6','1.22.0','1.17.24') {
    Install-Version $base '/S'
    Test-Version $installed $base
    $staleFolder = Join-Path $work "stale-$base"
    Copy-Item -LiteralPath $folder -Destination $staleFolder -Recurse
    $stale = Join-Path $staleFolder 'SC Launcher.exe'
    Test-Version $stale $base
    foreach ($file in $links) {
        $link = Read-Link $file
        $link.TargetPath = $stale
        $link.WorkingDirectory = $staleFolder
        $link.Arguments = $custom
        $link.IconLocation = "$stale,0"
        $link.Save()
        if ((Read-Link $file).TargetPath -ne $stale -or (Read-Link $file).Arguments -cne $custom) { throw 'Invalid fixture' }
    }
    Install-Version '1.22.1' '/S --updated --force-run'
    Test-Install $true
    Test-Version $stale $base
    foreach ($marker in $markers) {
        if ((Get-Content -LiteralPath $marker) -cne 'retained') { throw 'Data changed' }
    }
    Write-Host "PASS $base to 1.22.1, stale copy retained, data preserved"
}
