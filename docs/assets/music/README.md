# Music assets

Put soundtrack files here (`.mp3`, `.ogg`, `.wav`, `.m4a`, `.flac`).

This folder is the **single static asset location**. `tools/sync-music.ps1`
regenerates `playlist.json` in natural filename order. The Pages build preserves
`docs/assets/` while replacing only generated HTML/CSS/JS, so these files are
not duplicated.

Do not move this folder outside `docs/`: GitHub Pages publishes only the
generated `docs/` artifact.
