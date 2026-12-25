# Sync and listen together

Neither needs a Malice server.

## Sync

Settings → Integrations → Sync, desktop app only. Pick a folder your devices already share
(iCloud Drive, Dropbox, Syncthing) and use the same passphrase on each. A lost passphrase
can't be recovered; turn sync off and set it up again in an empty folder.

- Each device writes one file, `malice-<id>.sync`, and reads the others' at start, every five
  minutes, and when the window is hidden or shown.
- Carried: play history, smart playlists, pinned playlists, and settings that suit every
  device. Not carried: accounts, shortcuts, downloads, headphone corrections, and the switches
  for translation, crash reports and the control API.
- The newest change to each value wins (`src/core/sync/document.ts`). Plays are combined, and
  clearing history clears it everywhere.
- Turning sync off leaves the files in the folder for the other devices.

## Listen together

The player's "…" menu → Listen together. The host sends an invite code, the guest sends back
a reply code, and the apps connect directly with WebRTC. One invite per guest, up to 8.

- Only the song and the position are sent. Everyone streams with their own app, so local files
  and Jellyfin songs play for the host alone.
- Guests follow songs, play, pause and seeks, and are moved back when more than 0.8 s off.
  A guest can pause on their own until the host's next change.
- Positions aren't corrected while playback speeds differ or the host watches a music video.
- Some networks (strict company or mobile ones) block direct connections. There is no relay.
