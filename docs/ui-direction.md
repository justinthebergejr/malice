# Interface guide

Use the [design system](design-system.md) for colors, spacing, typography and motion.
The [original brief](archive/original-ui-brief.md) records earlier design decisions.

## Layout

- Keep navigation on the left, the active page in the center and Now Playing on the right. The M logo expands or collapses the sidebar.
- Keep the local-time greeting on Home. Use short labels and real library data. Put operational detail in Diagnostics.
- Size Settings to the available workspace. Allow controls to wrap before they collide with labels.
- Keep the player mounted while switching pages. On narrow desktop windows, use the existing rail and overlay behavior. Touch layouts use the compact player and full sheet.

## Playback and appearance

[AppShell](../src/views/AppShell.tsx) supplies shared theme variables. The listener chooses
Dark, Light or System independently of the accent source. Only Cover Art Inspired samples
artwork. Keep sampling outside the audio and visualizer loops.

Theater, fullscreen and the player share playback state. During an animated return,
keep the destination visible and the title-bar menus above windowed theater.
See [Now Playing](../src/views/NowPlaying.tsx) and [the playback architecture](development/architecture.md).

## Review a layout change

- Test 90%, 100%, 110% and 125% with both sidebar sizes. Check the gap beside the player, the left edge of the controls, Settings labels and color swatches.
- Try a pale cover, a dark cover, a colorful cover and a track without artwork in both appearance modes.
- Open lyrics, switch to theater, open the account menu and return to the player. Check focus, contrast and reduced motion.
- Record Windows and macOS results separately in the pull request.
