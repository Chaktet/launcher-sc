# Opt-in Windows installer test

Only for a disposable GitHub-hosted Windows runner. Never install on a workstation. The script needs no token and reads no user configuration. The candidate and all baselines must be public.

1. From the signed source commit create a separate test branch. Use `test/win-1222-install` for 1.22.2, replacing 1222 with the candidate version stripped of periods. Use the checked-in `tools/win-install.ps1`.
2. Create `tools/win-install-candidate.json` from the independently verified signed payload report. Include only `kind` ("signed"), `version` ("1.22.2"), `source` ("github" or "downloads"), `sha256` (signed setup EXE), `installerBytes` (exact EXE length), `entries` (number of installed files in the report), and `verified` (object mapping each relative Windows path to its expected SHA-256). Use the installer length, never the unpacked report's `bytes`. Include SC Launcher.exe and resources\\app.asar. Never derive expected hashes from the runner's installation.
3. Use only the versioned SC-Launcher-setup-1.22.2.exe for this example. Source "github" uses Chaktet/launcher-sc releases/download/v1.22.2. Source "downloads" uses the root of descargas.servidorcobblemon.es. No fixed URL or 1.0.0 compatibility alias is accepted. Downloads are limited to the pinned lengths, 256 MiB maximum each, with a 180 s deadline per file. Only GitHub's release-assets host is allowed for a GitHub redirect. Every execution checks file length, hash and Windows Authenticode status.
4. Add this temporary call before the final exit of `tools/pruebas.js` on that test branch. Change the version once. Keep the existing imports of spawnSync and path. Leave the workflows unchanged.

```js
const candidate = '1.22.2'
const env = process.env
if(!mal && process.platform === 'win32' && env.GITHUB_ACTIONS === 'true' &&
    env.RUNNER_ENVIRONMENT === 'github-hosted' && env.GITHUB_REPOSITORY === 'Chaktet/launcher-sc' &&
    env.GITHUB_EVENT_NAME === 'push' && env.GITHUB_REF === 'refs/heads/test/win-' + candidate.replaceAll('.', '') + '-install'){
    const result = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-File',
        path.join(__dirname, 'win-install.ps1'), '-RunInstallerTest', '-Candidate', candidate],
    {stdio: 'inherit', timeout: 900000})
    if(result.status !== 0) mal++
}
```

5. Check the branch diff, run the normal project checks, then push only this temporary branch for the existing Windows CI job. Never merge the invocation or manifest. Check that `BASELINES` lists the frozen version and the latest published version. Require `PASS clean` and one explicit upgrade PASS per listed version. A green job without them does not establish installation success.

The test installs the candidate cleanly and tries every version registered in `$checks` and `$expectedBytes`. The 1.22.1 test used 1.17.24, 1.21.6 and 1.22.0. Each upgrade starts from shortcuts redirected to an actual stale copy with a quoted argument. It checks the primary process path, --updated flag, three seconds of process survival, installed file hashes, shortcut targets, arguments, working folders, icons, stale copy and synthetic data markers. It does not test account login, gameplay or the in-app update discovery and download path.


Before every release, include the currently published build as an upgrade baseline.
When it differs from these fixtures, add its independently verified installer length
to `$expectedBytes` and its SHA-256 to `$checks` on the temporary test branch. The test derives its upgrade cases from those fixtures before adding the candidate. The permanent Windows download must also
be tested. The [1.22.1 installer run](https://github.com/Chaktet/launcher-sc/actions/runs/52684438484)
contains the four explicit results for that release.

## Public updater verification

Run `node tools/prueba-actualizacion.js --public` before and after promotion.
It downloads the two fixed aliases directly, rejects redirects, and compares each
complete file against the original 1.17.24 size and SHA-256. The ordinary suite tests
the response checks offline. Check Authenticode separately.

Use a new disposable hosted Windows runner for each starting version. The signed
release must be live for this test. The only installer started by the test is the
baseline. Let the application discover, download and install the update by itself.

The following test commits contain the exact scripts used for 1.22.1. Inspect
`tools/win-loop.ps1`, `tools/loop-hashes.json` and the test-only change to
`tools/pruebas.js` on each commit. Recreate the test branch from the new release
commit, update the pinned versions, URLs, hashes, lengths, expected payload and
branch name together. Keep this invocation off the release branches.

| Starting version | Test commit | Hosted run |
| --- | --- | --- |
| 1.17.24 from the frozen link | [ce1da29](https://github.com/Chaktet/launcher-sc/commit/ce1da29ddcf42728bcf27e5a6689d80892885c90) | [52682571432](https://github.com/Chaktet/launcher-sc/actions/runs/52682571432) |
| 1.21.6 | [44d0be1](https://github.com/Chaktet/launcher-sc/commit/44d0be1484737611d9b2db6dacce960dc218be6b) | [52682988868](https://github.com/Chaktet/launcher-sc/actions/runs/52682988868) |
| 1.22.0 | [27080a6](https://github.com/Chaktet/launcher-sc/commit/27080a6d701ff7257e6e6d541b77228cc7c706dd) | [52682972342](https://github.com/Chaktet/launcher-sc/actions/runs/52682972342) |

Check the original PID exits, the update has the intended digest and valid Windows
signature, and the replacement process stays alive past the update countdown.
Confirm the executable path and version, every expected installed hash, the absence
of a pending update marker and the repaired Start and desktop shortcuts. Keep a
stale copy present. Close the app normally, then reopen from Start. Require a fresh
no-update result and a stable PID on both launches. Stop promotion or investigate
a rollback if any result is missing. Do not point the fixed downloads at a new EXE
as a workaround. Test game launch separately on windowed low-memory and fullscreen
settings. A successful installer test ends at the launcher.
