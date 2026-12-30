# Only the baseline is installed by this test. The app owns discovery, download and replacement.
$ErrorActionPreference = 'Stop'
if ($env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:RUNNER_OS -cne 'Windows' -or
    $env:GITHUB_REPOSITORY -cne 'Chaktet/launcher-sc' -or $env:GITHUB_EVENT_NAME -cne 'push' -or
    $env:GITHUB_REF -cne 'refs/heads/test/win-1222-loop1221' -or $env:GITHUB_ACTIONS -cne 'true') {
    throw 'Hosted Windows loop test only'
}
$base = '1.22.1'
$target = '1.22.2'
$baseHash = 'b0759c68c0e2622900d8e8d1a57673967e2e7debc1dfd68e3a09511c599a3aa4'
$baseBytes = 109846360
$targetHash = '40f7efbd54ce34572e42cb9ade36210529b657bb0d3edd20e46b7d21a84b79d5'
$work = (New-Item -ItemType Directory -Path (Join-Path $env:RUNNER_TEMP 'loop-test')).FullName
$profileDir = Join-Path $env:APPDATA 'SC Launcher'
$log = Join-Path $profileDir 'logs\launcher.log'
$marker = Join-Path $profileDir 'sc-actualizando.json'
$shell = New-Object -ComObject WScript.Shell
$links = 'Programs','DesktopDirectory' | ForEach-Object {
    Join-Path ([Environment]::GetFolderPath($_, 'Create')) 'SC Launcher.lnk'
}
function Test-Signed($file, $digest) {
    if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $digest) { throw 'SHA256 mismatch' }
    $sig = Get-AuthenticodeSignature -LiteralPath $file
    if ($sig.Status -ne 'Valid') { throw "Authenticode failed: $($sig.Status)" }
}
function Test-Version($file, $expected) {
    $version = (Get-Item -LiteralPath $file).VersionInfo.ProductVersion
    if ($version -ne $expected -and $version -ne "$expected.0") { throw "Unexpected version: $version" }
}
function Read-Link($file) {
    if (!(Test-Path -LiteralPath $file)) { throw 'Shortcut absent' }
    return $shell.CreateShortcut($file)
}
function Get-Primary {
    Get-CimInstance Win32_Process -Filter "Name='SC Launcher.exe'" | Where-Object { $_.CommandLine -notmatch '--type=' }
}
function Get-Trace {
    if (Test-Path -LiteralPath $log) { return [string](Get-Content -LiteralPath $log -Raw) }
    return ''
}
function Test-Trace($trace) {
    if ($trace -match 'Fallo de actualizaci.n \[([A-Za-z0-9_-]+)\]') { throw "Updater error code: $($Matches[1])" }
    if ($trace -match 'Failed to initialize the launcher|Failed to load an older version|Application cannot run') { throw 'Startup error before update check' }
}
function Wait-Until($label, $seconds, $condition) {
    $deadline = [DateTime]::UtcNow.AddSeconds($seconds)
    do {
        if (& $condition) {
            Write-Host "PASS $label"
            return
        }
        Start-Sleep -Milliseconds 750
    } while ([DateTime]::UtcNow -lt $deadline)
    throw "Timeout: $label"
}
function Test-CurrentSession($offset, $updated) {
    Wait-Until 'fresh no-update response' 90 {
        $trace = (Get-Trace).Substring($offset)
        Test-Trace $trace
        if ($trace -match 'New update available|ready to be installed') { throw 'Repeated offer' }
        return $trace -match 'Checking for update[\s\S]+No new update found' -and !(Test-Path -LiteralPath $marker)
    }
    $primary = @(Get-Primary)
    if ($primary.Count -ne 1 -or $primary[0].ExecutablePath -ne $exe) { throw 'Wrong launch path or process count' }
    $flag = $primary[0].CommandLine -match '--updated'
    if ($updated -ne $flag) { throw 'Unexpected relaunch arguments' }
    Test-Version $exe $target
    Start-Sleep -Seconds 13
    $latest = @(Get-Primary)
    $trace = (Get-Trace).Substring($offset)
    Test-Trace $trace
    if ($latest.Count -ne 1 -or $latest[0].ProcessId -ne $primary[0].ProcessId -or
        $trace -match 'New update available|ready to be installed' -or (Test-Path -LiteralPath $marker)) { throw 'Relaunch loop' }
    Write-Host "PASS $target process path, stable pid beyond countdown, updated=$flag, no repeated offer, marker absent"
    $p = Get-Process -Id $primary[0].ProcessId
    if ($p.Path -ne $exe) { throw 'Unexpected process path' }
    # The second launch uses a hidden shell link. CloseMainWindow requires a visible
    # top-level window. Only clean up the verified test PID after the final assertions.
    if (!$updated -and $p.MainWindowHandle -eq 0) {
        Write-Host 'CLEANUP hidden Start menu process without a visible window'
        Stop-Process -InputObject $p -Force
    } elseif (!$p.CloseMainWindow()) {
        throw 'Application refused to close'
    }
    if (!$p.WaitForExit(15000)) { throw 'Application close timeout' }
}
$stable = Invoke-RestMethod -Uri 'https://api.github.com/repos/Chaktet/launcher-sc/releases/latest' -TimeoutSec 25
if ($stable.tag_name -ne "v$target") { throw "Unexpected GitHub latest: $($stable.tag_name)" }
Write-Host "PASS public GitHub latest v$target"
if ((Test-Path -LiteralPath $profileDir) -or (Test-Path -LiteralPath $links[0]) -or (Test-Path -LiteralPath $links[1])) { throw 'Not a clean VM' }
$setup = Join-Path $work 'baseline.exe'
$url = "https://github.com/Chaktet/launcher-sc/releases/download/v$base/SC-Launcher-setup-$base.exe"
curl.exe --disable --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --retry 2 --max-time 180 --max-filesize $baseBytes --output $setup $url
if ($LASTEXITCODE -or (Get-Item -LiteralPath $setup).Length -ne $baseBytes) { throw 'Bad baseline download' }
Test-Signed $setup $baseHash
$installer = Start-Process -FilePath $setup -ArgumentList '/S' -PassThru -WindowStyle Hidden
if (!$installer.WaitForExit(150000) -or $installer.ExitCode -ne 0) { throw 'Baseline setup failed' }
$exe = (Read-Link $links[0]).TargetPath
$folder = Split-Path $exe
if ((Split-Path $exe -Leaf) -ne 'SC Launcher.exe' -or !(($folder + '\').StartsWith("$env:LOCALAPPDATA\Programs\", [StringComparison]::OrdinalIgnoreCase))) { throw 'Unexpected install location' }
Test-Version $exe $base
Write-Host "PASS installed public baseline $base, SHA256 and Authenticode verified"
$config = Get-Content -Raw -LiteralPath (Join-Path $folder 'resources\app-update.yml')
if ($config -notmatch '(?m)^updaterCacheDirName:\s*([a-zA-Z0-9_-]+)\s*$') { throw 'Unknown cache name' }
$cacheName = $Matches[1]
$pending = Join-Path $env:LOCALAPPDATA "$cacheName\pending"
$oldFolder = Join-Path $work 'stale'
Copy-Item -LiteralPath $folder -Destination $oldFolder -Recurse
$oldExe = Join-Path $oldFolder 'SC Launcher.exe'
Test-Version $oldExe $base
foreach ($file in $links) {
    $link = Read-Link $file
    $link.TargetPath = $oldExe
    $link.WorkingDirectory = $oldFolder
    $link.IconLocation = "$oldExe,0"
    $link.Save()
    if ((Read-Link $file).TargetPath -ne $oldExe) { throw 'Invalid stale fixture' }
}
$initial = Start-Process -FilePath $exe -WorkingDirectory $folder -PassThru -WindowStyle Hidden
Wait-Until 'automatic discovery on baseline' 150 {
    $trace = Get-Trace
    Test-Trace $trace
    if ($trace -match 'No new update found') { throw 'No update seen by baseline' }
    return $trace -match 'New update available'
}
Wait-Until 'automatic download of 1.22.2' 180 {
    $trace = Get-Trace
    Test-Trace $trace
    return $trace -match 'Update 1\.22\.2 ready to be installed'
}
$downloads = @(Get-ChildItem -LiteralPath $pending -Filter '*.exe' -File)
if ($downloads.Count -ne 1) { throw 'Unexpected updater cache' }
Test-Signed $downloads[0].FullName $targetHash
Write-Host 'PASS updater download SHA256 and Authenticode verified'
$offset = (Get-Trace).Length
Wait-Until 'automatic update and original process exit' 100 { $initial.HasExited }
Test-CurrentSession $offset $true
$manifest = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'loop-hashes.json') -Raw | ConvertFrom-Json -AsHashtable
foreach ($key in $manifest.Keys) {
    if ((Get-FileHash -LiteralPath (Join-Path $folder $key) -Algorithm SHA256).Hash -ne $manifest[$key]) { throw "Payload mismatch $key" }
}
foreach ($file in $links) {
    if ((Read-Link $file).TargetPath -ne $exe) { throw 'Shortcut still points to stale app' }
}
Test-Version $oldExe $base
Write-Host "PASS $($manifest.Count) installed hashes, repaired Start and Desktop shortcuts, stale copy still present"
$offset = (Get-Trace).Length
Start-Process -FilePath $links[0] -WindowStyle Hidden
Test-CurrentSession $offset $false
Write-Host "PASS Start menu reopened $target after a real automatic upgrade from $base"
