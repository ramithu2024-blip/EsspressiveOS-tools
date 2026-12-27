# EsspressiveOS Tools

A local-first, static toolkit for making third-party Esspressive OS appearance
packs. It runs in a browser, needs no backend, account, build step, or runtime
service, and can be hosted on GitHub Pages. A service worker caches the app,
format reference, and licensed icon-font fallback for offline use after the
first successful visit.

## Use

Open `index.html` directly, or publish this repository with GitHub Pages
(the included Actions workflow deploys the root site on every push to `main`).
Source files are never uploaded by the app. Import any custom fonts as local
files; the app does not contact font services.

The website has independent light, dark, and system appearance settings. Theme
colours in the device preview are separate and represent the theme being edited.
The guided flow works with keyboard, mouse, and touch; local progress and
selected appearance are saved in the browser.

### Workflow

1. Convert a source image in **Wallpaper converter**. The browser generates a
   240×240 RGB565 big-endian binary (the EspOS firmware's native order), plus
   the original image and a preview using the exact same crop.
2. In **Font generator**, choose local TTF/OTF files for clock, date, and
   optional AM/PM. The app checks the font's Unicode cmap table, builds the
   firmware's seven Wi-Fi/companion icon batches, and uses the bundled
   FantasqueSansM Nerd Font fallback for missing Nerd Font codepoints. It emits
   BMF1/BMF2 files with the 12-byte header, record layout, packed 4-bit masks,
   and CRC32 payload used by `tools/build_appearance_assets.py` in EspOS.
3. In **Colours & layout**, choose colours and text sizes. Optional positioning,
   clock formatting, and icon sizing controls are tucked away until needed.
4. Name the theme, then choose a public GitHub repository or a compatible HTTPS
   static host in the dedicated **Hosting** step. A compatible host serves the
   extracted pack's `assets/` directory and `hashes.json` over HTTPS and permits
   cross-origin GET requests for browser verification. Hosting is configured
   only in this step, before the deployable pack is created.
5. **Finish & install** creates and validates the pack before downloading it.
   Publish the extracted ZIP contents with `assets/` beside `hashes.json`, run
   the hosted-asset verification, then paste the generated `manifest` command
   into Tether to install.

Import a manifest JSON to edit its settings, or import a pack ZIP to load all
assets, metadata, manifest and palette values. ZIP imports verify CRC and sizes;
encrypted entries, ZIP64 and unsafe archive paths are rejected. DEFLATE and
stored ZIP entries are supported in current browsers.

## Compatibility and limitations

- Manifest format: schema version 1 plus firmware-supported `palette_url`,
  `status_bar`, icon batches and the `clock.meridiem` extension. The checked-in
  EspOS JSON Schema currently omits several fields accepted by
  `src/os_appearance.c`; `assets/appearance.schema.json` documents the
  generator/parser-supported set. `docs/firmware-compatibility.md` records the
  mapping.
- Wallpaper: 240×240 RGB565, two bytes per pixel, big-endian. The inspector can
  view either byte order and export swapped bytes.
- Font batches: BMF1 for BMP codepoints and BMF2 for codepoints above U+FFFF.
  Rasterization uses the browser's Canvas font renderer, which can differ by a
  few edge coverage values from Pillow; format and metrics are inspected locally.
- `assets/fonts/FantasqueSansMNerdFontMono-Regular.ttf` is the official
  FantasqueSansM Nerd Font Mono Regular fallback, distributed under the
  accompanying SIL Open Font License 1.1. Its bytes are bundled only as a
  developer-tool fallback; it is not copied into packs unless glyph batches
  generated from it are selected.
- Boot and branding fields are in optional `theme-settings.json` sidecar
  metadata. Firmware schema 1 does not consume boot-screen settings, so the app
  does not insert them into `appearance.json`.
- The generated ZIP is uncompressed (store method) to keep export fully local
  and dependency-free. It includes SHA-256 records for the exported assets.
- The RGB565 chart in `tests/fixtures/` is intended for a temporary device
  wallpaper preview over HTTPS. Physical proof requires observing the actual
  panel; a successful transfer alone does not prove visual colour accuracy.
- This project is independent of EspOS firmware and Tether. It contains no
  recovery font, factory wallpaper, firmware code, or Tether code.

## Development

The app has no package manager dependencies. Quick syntax check:

```sh
node --check app.js
```

The `tests/` directory has dependency-free format, font cmap, ZIP and firmware
compatibility checks runnable with `node --test tests/formats.test.cjs`.
Browser checks use the deterministic local runner and installed Chromium:

```sh
node tests/run-browser-smoke.mjs wizard-regression.html
node tests/run-browser-smoke.mjs browser-smoke.html
```

The runner starts and cleans up its own ephemeral HTTP server and browser
profile. The full browser smoke test imports the bundled font, generates the
font/icon batches, converts the chart wallpaper, then exports and verifies a
theme pack through the six-step flow.
