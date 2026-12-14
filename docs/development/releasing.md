# Desktop releases

## Prepare the release

1. Check the [review requirements](../contributing.md) and verify the commit you intend to release.
2. Set the same version in [package.json](../../package.json), [tauri.conf.json](../../src-tauri/tauri.conf.json) and [Cargo.toml](../../src-tauri/Cargo.toml). Update the corresponding lockfiles.
3. Update the [release notes](../../.github/release-notes.md) and run the [desktop checks](desktop.md#verify-a-change).
4. Check the [build workflow](../../.github/workflows/build.yml) and record the Windows and macOS results.

## Publish and verify

Push a tag in the form `vX.Y.Z` on the reviewed commit. The version after `v` must
match the Tauri version. The [release workflow](../../.github/workflows/release.yml)
creates or reuses a draft and uploads builds for Apple Silicon, Windows x64 and Windows ARM64.

Check that all three build jobs and the publish job succeeded. Open the release and
verify the tag, notes and downloadable installers. If a build fails, inspect that job
and rerun the workflow for the same tag after resolving the failure.
