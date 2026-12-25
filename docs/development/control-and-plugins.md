# Control API and plugins

Both are in Settings → Integrations, desktop app only, and off until switched on.

## Control API

`http://127.0.0.1:47821`, this computer only. Every request needs the key from Settings:
`Authorization: Bearer <key>`. Requests from web pages are refused. **New key** ends
access for every program using the old one.

| Request | Does |
|---|---|
| `GET /v1/player` | `playing`, `title`, `artist`, `album`, `positionSec`, `durationSec`, `volume` |
| `POST /v1/play`, `pause`, `play-pause`, `next`, `previous` | the player's buttons |
| `POST /v1/seek?value=90` | seconds from the start |
| `POST /v1/volume?value=0.5` | 0 to 1 |

## Plugins

One JavaScript file with a header. A plugin starts switched off; turning it on shows what it
may do. Changing the file switches it off again.

```js
// @name Quiet evenings
// @permissions read control
malice.on('track', (player) => {
  if (new Date().getHours() >= 22) malice.volume(0.3);
});
```

| Permission | Allows |
|---|---|
| `read` | `malice.on('track', fn)` for each new song, `malice.on('state', fn)` for every change |
| `control` | `play()`, `pause()`, `next()`, `previous()`, `seek(seconds)`, `volume(0…1)` |
| `notify` | `notify(text)`, a short message in the app |

There are no files, network, timers or page access. Each event has 0.5 s and 16 MB of
memory, and a plugin may take 20 actions in 10 s; one that breaks a limit is stopped.
