# Visual Timer

An installable, offline-capable visual countdown timer (PWA). A colored disk shows
the time remaining and shrinks as time passes.

- Drag the dial to set a time, or tap the digital time to open an
  minutes / seconds wheel picker (scroll, tap, arrow keys, or type digits)
- Start / Pause / Resume / Reset
- Customizable timer color (presets plus a custom color picker)
- Light/dark theme follows the system by default, with a manual override
- Timers run up to 60 minutes; dial range of 5m, 15m, 30m or 60m, and a picked
  time grows the range to fit
- Counter-clockwise (classic) or clockwise countdown
- Chime (Web Audio, so no audio files), vibration, optional notification
- Keeps the screen awake while running (Screen Wake Lock API, where supported)
- Settings and the running timer are saved in `localStorage`, so a reload or
  relaunch picks up where you left off
- Keyboard: Space to start/pause, R to reset; arrow keys, PageUp/PageDown,
  Home/End on the focused dial

No server, no build step, no dependencies.

## Run locally

```bash
python3 -m http.server 8080 --directory public
```

Then open http://localhost:8080. Service workers need `localhost` or HTTPS.

## Deploy to Netlify

`netlify.toml` already points Netlify at the `public/` folder. Either:

- **Git:** push this folder to GitHub/GitLab, then "Add new site → Import an existing
  project" in Netlify. No build command is needed.
- **Drag and drop:** drop the `public/` folder onto https://app.netlify.com/drop.
- **CLI:** `npx netlify-cli deploy --prod`

## Updating

When you change any file in `public/`, bump `VERSION` in `public/sw.js` so
installed copies download the new files. Icons can be regenerated with
`python3 scripts/make_icons.py`.

## Limitation: background alarms

Browsers throttle or freeze pages that are in the background, and no web API lets
a PWA schedule an alarm while closed. The timer itself stays accurate because it
counts down to a stored end time, but the chime or notification may be late or
missing if the app is in the background, especially on iOS. Keep it on screen for
a reliable alarm; the "keep screen awake" option helps.
