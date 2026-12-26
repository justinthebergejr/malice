# Desktop releases

## Prepare the release

1. Check the [review requirements](../contributing.md) and verify the commit you intend to release.
2. Set the same version in [package.json](../../package.json), [tauri.conf.json](../../src-tauri/tauri.conf.json) and [Cargo.toml](../../src-tauri/Cargo.toml). Update the corresponding lockfiles.
3. Update the [release notes](../../.github/release-notes.md) and run the [desktop checks](desktop.md#verify-a-change).
4. Check the [build workflow](../../.github/workflows/build.yml) and record the Windows and macOS results.

## Signing

There are two kinds, and they do different jobs.

### Update key (required)

Installed apps accept an update only if it was signed with this key. The public half is in
[tauri.conf.json](../../src-tauri/tauri.conf.json); the private half is on the maintainer's
Mac at `~/.tauri/malice-updater.key` and in the `TAURI_SIGNING_PRIVATE_KEY` secret:

```bash
gh secret set TAURI_SIGNING_PRIVATE_KEY < ~/.tauri/malice-updater.key
```

Keep a copy somewhere safe, such as a password manager. If it is lost, installed apps can
never update themselves again; if it leaks, someone could sign a fake update.

### macOS (Apple Developer Program, paid)

Removes the "app is damaged" message. An "Apple Development" certificate doesn't work; it has
to be "Developer ID Application".

1. Join at <https://developer.apple.com/programs/>.
2. Xcode → Settings → Accounts → your team → Manage Certificates → + → Developer ID Application.
3. Keychain Access → My Certificates → right-click it → Export, as a `.p12` with a password.
4. Make an app-specific password at <https://account.apple.com>.
5. Add the secrets. Each command without a file asks for the value:

```bash
base64 -i ~/Desktop/certificate.p12 | gh secret set APPLE_CERTIFICATE
gh secret set APPLE_CERTIFICATE_PASSWORD
gh secret set APPLE_SIGNING_IDENTITY   # Developer ID Application: Name (TEAMID)
gh secret set APPLE_ID
gh secret set APPLE_PASSWORD           # the app-specific password
gh secret set APPLE_TEAM_ID
```

6. Test it. This signs and notarizes the Mac app without publishing anything:

```bash
gh workflow run release.yml -f signing_test=true
```

### Windows (Azure Artifact Signing, paid)

Shows a verified publisher. SmartScreen can still warn until the app has some reputation.
Individuals must be in the US or Canada.

1. In the Azure portal, create an Artifact Signing account and complete identity validation.
2. Create a Public Trust certificate profile.
3. Create an app registration with a client secret, and give it the
   "Artifact Signing Certificate Profile Signer" role on the account.
4. Add the settings; the Windows build signs once `AZURE_SIGNING_ACCOUNT` exists:

```bash
gh variable set AZURE_SIGNING_ENDPOINT   # such as https://eus.codesigning.azure.net
gh variable set AZURE_SIGNING_ACCOUNT
gh variable set AZURE_SIGNING_PROFILE
gh secret set AZURE_CLIENT_ID
gh secret set AZURE_CLIENT_SECRET
gh secret set AZURE_TENANT_ID
```

After the first signed release, remove the "Not code-signed yet" note from the
[release notes](../../.github/release-notes.md) and the install steps in the README.

## Publish and verify

Push a tag in the form `vX.Y.Z` on the reviewed commit. The version after `v` must
match the Tauri version. The [release workflow](../../.github/workflows/release.yml)
creates or reuses a draft and uploads builds for Apple Silicon, Windows x64 and Windows ARM64.

Check that all three build jobs and the publish job succeeded. Open the release and
verify the tag, notes and downloadable installers. If a build fails, inspect that job
and rerun the workflow for the same tag after resolving the failure.
