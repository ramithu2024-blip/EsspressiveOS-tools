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
3. Tune display layout, colours, clock mode and status preview in **Theme
   editor**. Configure a public `owner/repo` and branch in **Asset pack builder**
   so manifest URLs are publishable HTTPS raw-content URLs.
4. Run **Validate pack**. It checks local asset presence, exact wallpaper byte
   length, BMF CRC/metrics/codepoints, configured font sizes, palette resource
   URLs/values, and icon persistence flags against the current firmware parser.
   Export a ZIP and publish its `assets/` files to the configured branch.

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
For a browser integration pass, serve the project root with any local static
HTTP server and open `tests/browser-smoke.html`; it imports the bundled font,
generates all font/icon batches, converts the chart wallpaper, and validates
the resulting pack in the browser.
