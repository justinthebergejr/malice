# Contributing to Malice

Start with the [desktop setup](development/desktop.md). For interface changes, read
the [interface guide](ui-direction.md) and [design system](design-system.md).

## Branches and review

1. Check the working tree and preserve local edits. Start each independent change on a descriptive branch from the latest accepted `main`.
2. Keep the implementation, relevant tests and documentation together. Submit separate pull requests for unrelated work.
3. Run the [local checks](development/desktop.md#verify-a-change) and verify both platform CI jobs.
4. Open a pull request against `main`. Describe the change, test results, remaining gaps and manual checks. If publishing is blocked, share the branch name, compare link and blocker.
5. Wait for approval from the user or reviewing agent before merging. Start subsequent work from the accepted result.

## Platform checks

Windows and macOS have equal priority. Record hands-on results for each platform,
including any steps that still need testing. Browser preview covers layout. Use the
desktop app for native playback, window controls and integrations.

For installers and publication, follow the [release checklist](development/releasing.md).
