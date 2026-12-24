# Firmware compatibility reference

The tool is independent of the EspOS firmware repository. This note captures
the current format contract used by:

- `tools/build_appearance_assets.py`
- `src/os_appearance.c`
- `src/os_font.c`
- `src/os_wallpaper.c`

The current firmware sources are authoritative if these notes ever disagree.

## Appearance manifest

Root values consumed by the current parser:

- `schema`: integer `1`
- `wallpaper_url`: HTTPS URL (the parser permits it to be omitted, although the
  published asset schema requires it)
- `palette_url`: optional HTTPS URL to a JSON object with `colors.clock`,
  `colors.date`, `colors.wifi`, and `colors.companion` URLs
- `font_cache_limit_bytes`: 49,152 through 1,048,576
- `clock`, `date`: font family, weight, pixel size 1–64, colour, `center_x`,
  `baseline_y`, and HTTPS BMF `batch_url`
- `clock.meridiem`: optional independent batch, size 1–64, colour, spacing
  0–32, and HTTPS URL. If omitted, firmware defaults size to `clock.size / 4`
  (minimum one), inherits the clock colour, and uses spacing 8.
- `status_bar.wifi` and `status_bar.companion`: each has size 1–64, colour and
  x/y coordinates in 0–239. If `status_bar` is absent, firmware defaults styles.
- `icons`: up to 32 named objects with codepoint, size 1–64, HTTPS BMF URL, and
  `persistent`. Persistence must match the seven-name firmware policy.

The schema distributed with EspOS does not currently list `palette_url`,
`status_bar`, or `clock.meridiem`, although the current parser handles them.
The studio's JSON Schema mirror includes these firmware-consumed fields.

Palette JSON example:

```json
{
  "schema": 1,
  "colors": {
    "clock": "https://raw.githubusercontent.com/owner/theme/main/palette-clock.json",
    "date": "https://raw.githubusercontent.com/owner/theme/main/palette-date.json",
    "wifi": "https://raw.githubusercontent.com/owner/theme/main/palette-wifi.json",
    "companion": "https://raw.githubusercontent.com/owner/theme/main/palette-companion.json"
  }
}
```

Each palette colour value file is `{"schema":1,"value":"#RRGGBB"}`.
Face/status colours use the corresponding lowercase palette key, allowing the
firmware to resolve the hosted palette values.

## BMF batches

Every batch has a 12-byte little-endian header: 4-byte `BMF1`/`BMF2` magic,
version, glyph count, raster size, and CRC32 of the bytes after the header.
BMF1 records use 16-bit codepoints (11 bytes); BMF2 records use 32-bit
codepoints (13 bytes). Each record includes dimensions, signed bearings,
advance, bitmap offset, and bitmap length. Coverage is packed two 4-bit alpha
samples per byte.

The firmware rejects magic/version mismatches, zero dimensions, invalid
codepoints, duplicate codepoints, invalid/out-of-range offsets, wrong bitmap
lengths, and CRC mismatches. The pack validator checks the same rules and also
checks that the relevant clock, date, AM/PM and icon codepoints exist and that
the batch size matches the manifest.

The seven Nerd Font codepoints copied from the EspOS generator are:

| Firmware name | Codepoint | Persistent |
| --- | ---: | :---: |
| `nf-md-wifi` | U+F05A9 | no |
| `nf-md-wifi_lock` | U+F16BF | no |
| `nf-md-wifi_lock_open` | U+F16C0 | no |
| `nf-md-wifi_cog` | U+F16BE | yes |
| `nf-md-wifi_alert` | U+F16B5 | yes |
| `nf-md-wifi_sync` | U+F16C7 | yes |
| `nf-md-connection` | U+F1616 | no |

The studio parses SFNT Unicode cmap format 4/12 tables for source coverage.
It prefers an explicit icon font when selected, then uses the bundled
FantasqueSansM Nerd Font for any missing glyphs. If no override is selected,
the official bundled fallback is used when the selected text faces do not
collectively pass the source generator's coverage check.

## RGB565 and physical verification

Wallpaper transfers are exactly 240×240×2 = 115,200 bytes. Each pixel is
`((R >> 3) << 11) | ((G >> 2) << 5) | (B >> 3)`, high byte first. The fixture
`tests/fixtures/rgb565-color-chart-be.bin` contains the exact expected bytes;
`rgb565-color-chart.png` is its unquantized source reference.

To test the *physical* panel without flashing or editing firmware, make the
fixture reachable over HTTPS and use the firmware's temporary serial wallpaper
preview command:

```text
wallpaper https://raw.githubusercontent.com/OWNER/EsspressiveOS-tools/main/tests/fixtures/rgb565-color-chart-be.bin
```

After viewing/capturing the panel, restore the configured pack preview with:

```text
wallpaper default
```

These commands use the firmware's existing serial interface and are temporary
previews. The verification report must distinguish byte-level transfer success
from visually confirmed physical-panel colour accuracy.
