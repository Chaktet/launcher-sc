# Opt-in check for a disposable Windows runner. Never run on a personal device.
param([switch]$RunInstallerTest, [string]$Candidate)

$ErrorActionPreference = 'Stop'
if (!$RunInstallerTest -or $Candidate -cnotmatch '^\d{1,5}\.\d{1,5}\.\d{1,5}$' -or
    $Candidate -eq '1.0.0' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or
    $env:RUNNER_OS -cne 'Windows' -or $env:GITHUB_REPOSITORY -cne 'Chaktet/launcher-sc' -or
    $env:GITHUB_EVENT_NAME -cne 'push' -or $env:GITHUB_ACTIONS -cne 'true' -or
    $env:GITHUB_REF -cne "refs/heads/test/win-$($Candidate.Replace('.', ''))-install") {
    throw 'Refusing installer test outside the opted-in hosted Windows test branch'
}

# The expected values come from an independent verification of the signed build.
$spec = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'win-install-candidate.json') -Raw | ConvertFrom-Json -AsHashtable
$manifest = $spec.verified
if ($spec.version -cne $Candidate -or $spec.kind -cne 'signed' -or
    $spec.source -cnotin 'downloads','github' -or $spec.sha256 -notmatch '^[a-f0-9]{64}$' -or
    ([long]$spec.installerBytes -le 0 -or [long]$spec.installerBytes -gt 256MB) -or
    $manifest -isnot [System.Collections.IDictionary] -or $manifest.Count -ne $spec.entries -or
    !$manifest['SC Launcher.exe'] -or !$manifest['resources\app.asar']) {
    throw 'Invalid or incomplete candidate metadata'
}
foreach ($key in $manifest.Keys) {
    if ($key -match '(^[\\/]|:|/|(^|\\)\.{1,2}(\\|$))' -or $manifest[$key] -notmatch '^[a-f0-9]{64}$') {
        throw 'Invalid relative file name or payload digest'
    }
}
$expectedBytes = @{ '1.21.6' = 119931136; '1.22.0' = 109845472; '1.17.24' = 93732760; '1.22.1' = 109846360 }
$checks = @{
    '1.22.1'  = 'b0759c68c0e2622900d8e8d1a57673967e2e7debc1dfd68e3a09511c599a3aa4'
    '1.21.6'  = '93cbc1d861932bb952129cfa352f8aa77063226a6f42c9c793263644c3bf79d5'
    '1.22.0'  = '69b78eac3b444c41ceefbead6b68e093309f2d0b64c4655f166d3179766f24e3'
    '1.17.24' = 'fcf96ab1b4fd9f2b587238410a1d994b6006dc2c94f8b5d898348761afba05b6'
}
# Snapshot the registered baselines before inserting the candidate. Adding a
# release to both maps must automatically add its upgrade case.
$baselines = @($checks.Keys | Sort-Object { [version]$_ })
if (!$checks.ContainsKey('1.17.24') -or $baselines.Count -ne $expectedBytes.Count) {
    throw 'Incomplete installer baselines'
}
foreach ($version in $baselines) {
    if ($version -cnotmatch '^\d{1,5}\.\d{1,5}\.\d{1,5}$' -or
        $checks[$version] -cnotmatch '^[a-f0-9]{64}$' -or
        [long]$expectedBytes[$version] -le 0 -or [long]$expectedBytes[$version] -gt 256MB) {
        throw 'Invalid baseline version, hash or length'
    }
}
Write-Host "BASELINES $($baselines -join ',')"
if ($checks.ContainsKey($Candidate)) { throw 'Candidate must differ from every baseline' }
$checks[$Candidate] = $spec.sha256
$expectedBytes[$Candidate] = [long]$spec.installerBytes
$work = (New-Item -ItemType Directory -Path (Join-Path $env:RUNNER_TEMP 'windows-install-check')).FullName
$shell = New-Object -ComObject WScript.Shell
$links = 'Programs','DesktopDirectory' | ForEach-Object {
    Join-Path ([Environment]::GetFolderPath($_, 'Create')) 'SC Launcher.lnk'
}

# No access tokens, automatic redirects, cookies, or default Windows credentials.
function Save-Installer([uri]$url, $file, [long]$limit) {
    $handler = [Net.Http.HttpClientHandler]::new()
    $handler.AllowAutoRedirect = $false
    $handler.UseCookies = $false
    $client = [Net.Http.HttpClient]::new($handler)
    $deadline = [Threading.CancellationTokenSource]::new(180000)
    try {
        $client.DefaultRequestHeaders.UserAgent.ParseAdd('SC-Installer-Test/1.0')
        for ($hop = 0; $hop -le 3; $hop++) {
            $reply = $client.GetAsync($url, [Net.Http.HttpCompletionOption]::ResponseHeadersRead, $deadline.Token).GetAwaiter().GetResult()
            try {
                if ([int]$reply.StatusCode -in 301,302,303,307,308) {
                    $next = $reply.Headers.Location
                    if ($url.Host -ne 'github.com' -or !$next.IsAbsoluteUri -or $next.Scheme -ne 'https' -or
                        $next.Host -ne 'release-assets.githubusercontent.com' -or !$next.IsDefaultPort -or $next.UserInfo) {
                        throw 'Unexpected redirect'
                    }
                    $url = $next
                    continue
                }
                if ([int]$reply.StatusCode -ne 200) { throw "HTTP $([int]$reply.StatusCode) for versioned installer" }
                if ($null -ne $reply.Content.Headers.ContentLength -and $reply.Content.Headers.ContentLength -ne $limit) {
                    throw 'Unexpected installer content length'
                }
                $stream = $reply.Content.ReadAsStreamAsync().GetAwaiter().GetResult()
                $out = [IO.File]::Open($file, [IO.FileMode]::CreateNew)
                try {
                    $buffer = [byte[]]::new(128KB)
                    while (($count = $stream.ReadAsync($buffer, 0, $buffer.Length, $deadline.Token).GetAwaiter().GetResult()) -gt 0) {
                        if ($out.Length + $count -gt $limit) { throw 'Installer exceeds expected size' }
                        $out.Write($buffer, 0, $count)
                    }
                } finally { $out.Dispose() }
                return
            } finally { $reply.Dispose() }
        }
        throw 'Too many redirects'
    } finally { $client.Dispose(); $deadline.Dispose() }
}
function Get-Setup($version) {
    $name = "SC-Launcher-setup-$version.exe"
    $file = Join-Path $work $name
    $url = if ($version -eq $Candidate -and $spec.source -eq 'downloads') {
        "https://descargas.servidorcobblemon.es/$name"
    } else {
        "https://github.com/Chaktet/launcher-sc/releases/download/v$version/$name"
    }
    if (!(Test-Path -LiteralPath $file)) { Save-Installer $url $file $expectedBytes[$version] }
    if ((Get-Item -LiteralPath $file).Length -ne $expectedBytes[$version]) { throw "Installer size mismatch $version" }
    if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $checks[$version]) { throw "Installer hash mismatch $version" }
    $sig = Get-AuthenticodeSignature -LiteralPath $file
    if ($sig.Status -ne 'Valid' -or !$sig.TimeStamperCertificate) { throw "Signature $version $($sig.Status): $($sig.StatusMessage)" }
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
    Test-Version $installed $Candidate
    Test-Launch $updated
    foreach ($key in $manifest.Keys) {
        $path = [IO.Path]::GetFullPath((Join-Path $folder $key))
        if (!$path.StartsWith(($folder + '\'), [StringComparison]::OrdinalIgnoreCase)) { throw 'Invalid installed file path' }
        if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne $manifest[$key]) { throw "Payload mismatch $key" }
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
Install-Version $Candidate '/S --force-run'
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
foreach ($base in $baselines) {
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
    Install-Version $Candidate '/S --updated --force-run'
    Test-Install $true
    Test-Version $stale $base
    foreach ($marker in $markers) {
        if ((Get-Content -LiteralPath $marker) -cne 'retained') { throw 'Data changed' }
    }
    Write-Host "PASS $base to $Candidate, stale copy retained, data preserved"
}
