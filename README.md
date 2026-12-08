# Lively Linux

Custom WebGL/HTML5 live wallpaper engine for GNOME.

Repository: https://github.com/samkelly880/lively-linux

```bash
git clone https://github.com/samkelly880/lively-linux.git
```

## Preview app

The repo root is a Vite + React + TypeScript SPA. Wallpaper packs stay plain HTML, CSS, and JavaScript in their own folders.

```bash
npm install
npm run dev          # loopback Vite on 127.0.0.1:5180
npm run dev:site     # same server with public HMR for a TLS reverse proxy
npm run build        # writes dist/ for a future static SPA
npm test
```

`npm run build` produces `dist/`. That folder can later be served as a static SPA; this repo currently uses the Vite dev server for local preview.

After a machine reboot, start the bound site with `local-site start lively`.

The hawk-dev preview cannot paint a GNOME desktop wallpaper. Use the native engine below on a GNOME 46–49 session.

## GNOME engine

A GNOME Shell extension clones mapped GTK4 + WebKitGTK renderer windows onto the desktop background. The engine is Wayland-only on Shell 46–49. An X11 session fails closed at `EnsureRenderer` because spawn uses `Meta.WaylandClient`. This is not gtk-layer-shell.

Packages:

- Debian/Ubuntu: `gjs`, `gir1.2-gtk-4.0`, `gir1.2-webkit-6.0`, `gir1.2-soup-3.0`, GNOME Shell 46–49
- Fedora: `gjs`, `gtk4`, `webkitgtk6.0`, `libsoup3`

Install for the current user (does not enable the extension):

```bash
npm run engine:install
gnome-extensions enable lively-linux@lively-linux
```

Then log out of the Wayland session and log back in. `apply` fails closed until the extension answers `Ping()` — enabling without a logout is not enough.

```bash
lively-linux apply fluid
lively-linux apply shader-demo
lively-linux status
lively-linux stop
```

CLI pack arguments are catalog ids (`fluid`, `web-demo`, `shader-demo`, `video-demo`, `visualizer`), not titles. Nebula is `shader-demo`. HTML `FileName` only, including `video-demo`.

`apply` keeps the last pack and enables an optional systemd user oneshot (`apply --last`). Login restore is primarily the extension `enable()` path. `stop` tears down clones and restores `picture-uri`, `picture-uri-dark`, and `picture-options`.

There is no desktop PulseAudio/PipeWire capture on this card. Spectrum still applies and idles. There are no gallery Apply/Stop buttons. Desktop apply boots schema defaults only; the hawk-dev Properties rail stays preview-only.

Each monitor gets its own WebView (same pack). Fluid is GPU-heavy; N monitors is about N web processes. Desktop Icons NG and Blur My Shell can fight the background clone.

`--debug-window` is a CLI flag that presents a normal window and skips the clone-ack gate. It is not an environment variable and is not passed by systemd.

## Wallpaper packs

Each pack lives in `public/wallpapers/<id>/` and is served at `/wallpapers/<id>/...`.

Required file: `LivelyInfo.json` using Lively field names.

- Required: `Title`, `FileName`
- Optional: `Desc`, `Thumbnail`, `Preview`, `Author`, `License`, `Type`, `Tags`, `Arguments`, `AppVersion`, `IsAbsolutePath`
- Linux extension: `Badge` — `web`, `shader`, or `video`

`Type` may be a Lively string (`web`, `video`) or numeric `WallpaperType`. Gallery badges resolve as:

1. `Badge` if it is `web`, `shader`, or `video`
2. Else string `Type` (`web` / `webaudio` / `url` → web, `video` → video)
3. Else numeric `WallpaperType` (`1`/`2`/`3` → web, `7` → video, `8` gif → video gallery badge; unknown → web). `8` is gif, not Lively's video type.

The iframe loads `/wallpapers/<id>/<FileName>` with `sandbox="allow-scripts"` only (unique origin). The preview injects `/lively-runtime.js` at Vite serve time and into `dist/wallpapers/**/*.html` on `npm run build`. Pack folders on disk stay valid Lively zips: do not add that script tag to `index.html`.

Authors define Lively globals on the wallpaper window. They do not speak `postMessage`.

- `livelyPropertyListener(name, value)` — property updates, including boot defaults
- `livelyMouseMove(x, y)` — Linux helper, CSS pixels from the wallpaper viewport (optional)
- `livelyAudioListener(bands)` — 128 numbers, opt-in only (optional)

`LivelyProperties.json` is optional. A missing file is an empty schema. Invalid JSON or a non-object fails catalog generation (and therefore `npm test` / `npm run build`).

The preview opens a right-hand Properties rail when the selected pack has at least one interactive control (`slider`, `color`, `dropdown`, `checkbox`). Labels render as headings in that rail. Unsupported types (`button`, `textbox`, `folderDropdown`, `fileDropdown`, and unknown types) are omitted from the rail; `folderDropdown` and `textbox` still boot from the schema through `livelyPropertyListener` as they did before.

Changes apply immediately via `livelyPropertyListener`. Last values persist per wallpaper as `lively.properties.<packId>` in `localStorage`. Restore defaults writes the schema defaults, updates the controls, and posts those values to the wallpaper. Colour values are `#RRGGBB` only (no alpha / no `#AARRGGBB`). Dropdown values are item indexes, not the item strings.

Audio is opt-in when `Arguments` contains the exact token `--audio`, or when `Type` is `webaudio` / numeric `2`. Selecting an audio wallpaper shows an Audio input overlay on the preview: use the microphone, share a tab with audio, or skip and the wallpaper idles. Capture runs in the host (the wallpaper iframe stays `sandbox="allow-scripts"` only) and posts 128 Lively bands. Native PulseAudio/PipeWire capture for the GNOME engine is a later card.

Classic scripts only: `type=module` packs are unsupported in this unique-origin iframe.

Drop a new folder with `LivelyInfo.json` plus the entry file (and optional `LivelyProperties.json`), then reload the app (the catalog scanner watches those info and properties files).

A cold load (empty `localStorage`) selects `fluid`. A stored `lively.selectedWallpaper` id still wins when that pack exists.

Packs:

- `fluid` — pointer-stirred WebGL fluid (MIT, Pavel Dobryakov), `Type`/`Badge` web, default selection
- `web-demo` — HTML/CSS orbs that follow the pointer and honour speed / accent properties, `Type`/`Badge` web, `FileName` `index.html`
- `shader-demo` — Nebula, a WebGL deep-space wallpaper with a pointer gravity well (`Type` web, `Badge` shader)
- `video-demo` — CSS/canvas stand-in (`Type`/`Badge` video). A later card will change `FileName` to a real video file.
- `visualizer` — Spectrum, mirrored 2D bars driven by `livelyAudioListener` (`Type` webaudio, `Badge` web), with Sensitivity and Colour properties
