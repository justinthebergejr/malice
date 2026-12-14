# Desktop development

Install Node.js 22 or newer, stable Rust and the [platform prerequisites](../../README.md#building-from-source).
Run these commands from the checkout you intend to test.

```sh
git status --short --branch
npm ci
npm run tauri dev
```

The first command shows the active branch and local changes. If the app looks older than
the code, compare the path printed by Tauri with `git rev-parse --show-toplevel`.
A launcher in a different directory may be building a second checkout.

## Choose a runtime

| Command | What it runs |
| --- | --- |
| `npm run tauri dev` | Desktop app with the native backend and live reload |
| `npm run dev` | Frontend preview with the resolver bundle |
| `npm run tauri build` | Desktop build and installers in `src-tauri/target/release/bundle/` |

Use the [web guide](../web.md) for the browser client backed by the Rust server.

## Verify a change

```sh
npm run build
npm run lint
npm test
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

The frontend build also generates the resolver that the desktop build embeds.
Media-server tests need permission to bind a loopback port. Record skipped or blocked
tests with the platform and reason. See [contributing](../contributing.md) for review expectations.
