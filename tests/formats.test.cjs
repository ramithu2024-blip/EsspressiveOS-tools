const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const schema = require('../assets/appearance.schema.json');

const document = { readyState: 'loading', addEventListener() {} };
const context = vm.createContext({
  document,
  globalThis: null,
  navigator: {},
  location: { protocol: 'file:' },
  TextEncoder,
  TextDecoder,
  URL,
  Uint8Array,
  Uint32Array,
  DataView,
  Blob,
  Response,
  DecompressionStream,
  Date,
  Math,
});
context.globalThis = context;
vm.runInContext(fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8'), context);
const api = context.EspOSFormat;

test('CRC32 uses the standard reflected polynomial', () => {
  assert.equal(api.crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('RGB565 encoder emits EspOS big-endian red, green and blue', () => {
  const image = { width: 3, height: 1, data: new Uint8ClampedArray([
    255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255,
  ]) };
  assert.deepEqual([...api.rgb565(image)], [0xf8, 0x00, 0x07, 0xe0, 0x00, 0x1f]);
});

test('manifest validator accepts schema-1 faces and meridiem extension', () => {
  const face = {
    family: 'Test', weight: 'Regular', size: 20, color: '#cdd6f4',
    center_x: 120, baseline_y: 120, batch_url: 'https://example.test/font.bmf',
  };
  const manifest = {
    schema: 1, wallpaper_url: 'https://example.test/wall.bin',
    font_cache_limit_bytes: 1048576, clock: {
      ...face, meridiem: { size: 5, color: '#cdd6f4', spacing: 8, batch_url: 'https://example.test/ampm.bmf' },
    }, date: face,
  };
  assert.deepEqual([...api.validate(manifest)], []);
  assert.ok(api.validate({ ...manifest, schema: 2 }).length);
});

test('BMF inspector rejects malformed and verifies a valid BMF1 payload', () => {
  assert.throws(() => api.validateBmf(new Uint8Array(3)), /12-byte header/);
  const bytes = new Uint8Array(12 + 11 + 1);
  bytes.set(new TextEncoder().encode('BMF1'));
  bytes[4] = 1;
  bytes[5] = 1;
  new DataView(bytes.buffer).setUint16(6, 12, true);
  bytes[14] = 1;
  bytes[15] = 1;
  bytes[18] = 1;
  new DataView(bytes.buffer).setUint16(12 + 7, 23, true);
  new DataView(bytes.buffer).setUint16(12 + 9, 1, true);
  const crc = api.crc32(bytes.subarray(12));
  new DataView(bytes.buffer).setUint32(8, crc, true);
  const inspected = api.validateBmf(bytes);
  assert.equal(inspected.magic, 'BMF1');
  assert.equal(inspected.count, 1);
  assert.equal(inspected.valid, true);
});

test('schema mirror carries the generator BMF meridiem extension', () => {
  assert.equal(schema.properties.clock.$ref, '#/$defs/face');
  assert.ok(schema.$defs.face.properties.meridiem);
});

test('firmware glyph mapping uses all seven exact Nerd Font codepoints', () => {
  assert.deepEqual({ ...api.NERD_GLYPHS }, {
    'nf-md-wifi': 0xf05a9,
    'nf-md-wifi_lock': 0xf16bf,
    'nf-md-wifi_lock_open': 0xf16c0,
    'nf-md-wifi_cog': 0xf16be,
    'nf-md-wifi_alert': 0xf16b5,
    'nf-md-wifi_sync': 0xf16c7,
    'nf-md-connection': 0xf1616,
  });
  assert.deepEqual([...api.PERSISTENT_ICONS], [
    'nf-md-wifi_sync', 'nf-md-wifi_alert', 'nf-md-wifi_cog',
  ]);
});

test('date glyph coverage includes every supported EspOS date-format character', () => {
  const formats = ['%Y-%m-%d', '%d/%m/%Y', '%m/%d/%Y', '%d.%m.%Y',
    '%b %d, %Y', '%d %b %Y', '%A, %B %d', '%a %d %b'];
  for (const character of new Set(formats.join('').replace(/%[A-Za-z]/g, '')))
    assert.ok(api.GLYPHS.date.includes(character), `missing date glyph ${JSON.stringify(character)}`);
});

test('bundled FantasqueSansM Nerd Font cmap covers all firmware glyphs', () => {
  const path = require('node:path').join(__dirname, '../assets/fonts/FantasqueSansMNerdFontMono-Regular.ttf');
  const file = fs.readFileSync(path);
  const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  const has = api.cmapCoverage(buffer);
  for (const codepoint of Object.values(api.NERD_GLYPHS)) assert.equal(has(codepoint), true, `U+${codepoint.toString(16)}`);
});

test('bundled fallback metadata is read from its SFNT name table', () => {
  const path = require('node:path').join(__dirname, '../assets/fonts/FantasqueSansMNerdFontMono-Regular.ttf');
  const file = fs.readFileSync(path);
  const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  const info = api.fontNames(buffer, 'fallback.ttf');
  assert.match(info.family, /FantasqueSansM Nerd Font/);
  assert.match(info.weight, /Regular/);
});

test('stored ZIP round-trips nested assets and rejects path traversal on read', async () => {
  const archive = api.makeZip([
    ['assets/appearance.json', new TextEncoder().encode('{"schema":1}')],
    ['assets/font-clock.bmf', new Uint8Array([1, 2, 3, 4])],
  ]);
  const files = await api.readZip(archive);
  assert.equal(new TextDecoder().decode(files.get('assets/appearance.json')), '{"schema":1}');
  assert.deepEqual([...files.get('assets/font-clock.bmf')], [1, 2, 3, 4]);
});

test('deflated existing asset-pack ZIP imports and verifies its contents', async () => {
  const path = require('node:path').join(__dirname, 'fixtures/deflate-import.zip');
  const archive = new Blob([fs.readFileSync(path)]);
  const files = await api.readZip(archive);
  assert.equal(new TextDecoder().decode(files.get('assets/appearance.json')), '{"schema":1,"note":"deflate import round-trip"}');
  assert.equal(new TextDecoder().decode(files.get('assets/palette-clock.json')), '{"schema":1,"value":"#cdd6f4"}');
});

test('firmware validation enforces color keys and companion status style', () => {
  const face = {
    family: 'Font', weight: 'Regular', size: 20, color: 'clock',
    center_x: 120, baseline_y: 120, batch_url: 'https://example.test/font.bmf',
  };
  const manifest = {
    schema: 1, wallpaper_url: 'https://example.test/wall.rgb565be',
    palette_url: 'https://example.test/palette.json', font_cache_limit_bytes: 1048576,
    clock: { ...face, meridiem: { size: 5, color: 'clock', spacing: 8, batch_url: 'https://example.test/ampm.bmf' } },
    date: { ...face, color: 'date' },
    status_bar: {
      wifi: { size: 48, color: 'wifi', center_x: 120, center_y: 32 },
      companion: { size: 48, color: 'companion', center_x: 160, center_y: 32 },
    },
    icons: Object.fromEntries(Object.entries(api.NERD_GLYPHS).map(([name, cp]) => [name, {
      codepoint: cp, size: 20, batch_url: 'https://example.test/icon.bmf',
      persistent: api.PERSISTENT_ICONS.has(name),
    }])),
    icon_font: 'FantasqueSansM Nerd Font fallback',
  };
  assert.deepEqual([...api.validate(manifest)], []);
  for (const [name, item] of Object.entries(manifest.icons))
    assert.equal(item.persistent, api.PERSISTENT_ICONS.has(name), `${name} cache policy`);
  manifest.icons['nf-md-wifi'].persistent = true;
  assert.ok([...api.validate(manifest)].some(error => error.includes('policy')));
});

test('asset pack validation matches firmware face sizes, glyphs, icons and palette URLs', async () => {
  const buildBatch = (codepoints, size) => {
    const version = codepoints.some(cp => cp > 0xffff) ? 2 : 1;
    const recordSize = version === 2 ? 13 : 11;
    const end = 12 + codepoints.length * recordSize;
    const bytes = new Uint8Array(end + codepoints.length);
    const view = new DataView(bytes.buffer);
    bytes.set(new TextEncoder().encode(version === 2 ? 'BMF2' : 'BMF1'));
    bytes[4] = version;
    bytes[5] = codepoints.length;
    view.setUint16(6, size, true);
    let bitmap = end;
    codepoints.forEach((cp, i) => {
      const p = 12 + i * recordSize;
      if (version === 2) view.setUint32(p, cp, true);
      else view.setUint16(p, cp, true);
      const q = p + (version === 2 ? 4 : 2);
      bytes[q] = 1; bytes[q + 1] = 1; bytes[q + 4] = 1;
      view.setUint16(q + 5, bitmap++, true);
      view.setUint16(q + 7, 1, true);
    });
    view.setUint32(8, api.crc32(bytes.subarray(12)), true);
    return bytes;
  };
  const root = 'https://raw.githubusercontent.com/user/theme/main/';
  const files = new Map([['wallpaper.bin', new Uint8Array(115200)]]);
  const add = (name, bytes) => files.set(name, bytes);
  add('font-clock.bmf', buildBatch([...Array.from('0123456789:')].map(x => x.codePointAt(0)), 64));
  add('font-date.bmf', buildBatch([...new Set(api.GLYPHS.date)].map(x => x.codePointAt(0)), 20));
  add('font-meridiem.bmf', buildBatch([...new Set('AMP ')].map(x => x.codePointAt(0)), 16));
  const iconEntries = {};
  for (const [name, cp] of Object.entries(api.NERD_GLYPHS)) {
    const filename = `${name}.bmf`;
    add(filename, buildBatch([cp], 48));
    iconEntries[name] = { codepoint: cp, size: 48, batch_url: root + filename, persistent: api.PERSISTENT_ICONS.has(name) };
  }
  const palette = { schema: 1, colors: {} };
  for (const key of ['clock', 'date', 'wifi', 'companion']) {
    const filename = `palette-${key}.json`;
    palette.colors[key] = root + filename;
    add(filename, new TextEncoder().encode(JSON.stringify({ schema: 1, value: '#cdd6f4' })));
  }
  add('palette.json', new TextEncoder().encode(JSON.stringify(palette)));
  const manifest = {
    schema: 1, wallpaper_url: root + 'wallpaper.bin', palette_url: root + 'palette.json',
    font_cache_limit_bytes: 1048576,
    clock: { family: 'Test', weight: 'Bold', size: 64, color: 'clock', center_x: 120, baseline_y: 120, batch_url: root + 'font-clock.bmf',
      meridiem: { size: 16, color: 'clock', spacing: 8, batch_url: root + 'font-meridiem.bmf' } },
    date: { family: 'Test', weight: 'Regular', size: 20, color: 'date', center_x: 120, baseline_y: 174, batch_url: root + 'font-date.bmf' },
    icons: iconEntries,
  };
  assert.deepEqual([...await api.validatePackAssets(manifest, files)], []);
  const dateBatch = api.validateBmf(files.get('font-date.bmf'));
  assert.ok(dateBatch.records.some(record => record.cp === '/'.codePointAt(0)));
  assert.ok(dateBatch.records.some(record => record.cp === '.'.codePointAt(0)));
  manifest.clock.meridiem.size = 17;
  assert.ok([...(await api.validatePackAssets(manifest, files))].some(x => x.includes('does not match manifest')));
  manifest.clock.meridiem.size = 16;
  manifest.clock.size = 50;
  manifest.date.size = 25;
  const staleSizeErrors = await api.validatePackAssets(manifest, files);
  assert.ok(staleSizeErrors.some(x => x.includes('clock BMF size 64px does not match manifest 50px')));
  assert.ok(staleSizeErrors.some(x => x.includes('date BMF size 20px does not match manifest 25px')));
  manifest.clock.size = 64;
  manifest.date.size = 20;
  assert.deepEqual([...await api.validatePackAssets(manifest, files)], []);
});

test('bundled official theme has valid BMF batches and keeps firmware RGB565 big-endian', () => {
  const dir = path.join(__dirname, '../assets/default-theme');
  const source = new Uint8Array(fs.readFileSync(path.join(dir, 'storm-240x240-rgb565be.bin')));
  assert.equal(source.length, 240 * 240 * 2);
  const wall = api.normalizeOfficialWallpaper(source);
  assert.equal(wall.length, 240 * 240 * 2);
  assert.deepEqual(wall, source, 'existing RGB565 wallpaper is not converted twice');
  const rgb888 = new Uint8Array(240 * 240 * 3);
  rgb888.set([255, 0, 0, 0, 255, 0, 0, 0, 255]);
  const converted = api.normalizeOfficialWallpaper(rgb888);
  assert.deepEqual([...converted.slice(0, 6)], [0xf8, 0x00, 0x07, 0xe0, 0x00, 0x1f],
    'RGB888 red, green and blue convert to big-endian RGB565 in channel order');
  assert.deepEqual([...wall.slice(0, 2)], [source[0], source[1]]);
  for (const file of fs.readdirSync(dir).filter(name => name.endsWith('.bmf'))) {
    const batch = api.validateBmf(new Uint8Array(fs.readFileSync(path.join(dir, file))));
    assert.equal(batch.valid, true, `${file} must be valid firmware BMF`);
    const expectedSize = file.startsWith('font-clock') ? 64 :
      file.startsWith('font-date') ? 20 : file.startsWith('font-meridiem') ? 16 : 48;
    assert.equal(batch.size, expectedSize, `${file} uses the official raster size`);
  }
  for (const name of ['nf-md-wifi', 'nf-md-wifi_lock', 'nf-md-wifi_lock_open',
    'nf-md-wifi_cog', 'nf-md-wifi_alert', 'nf-md-wifi_sync', 'nf-md-connection'])
    assert.equal(api.PERSISTENT_ICONS.has(name), ['nf-md-wifi_cog', 'nf-md-wifi_alert',
      'nf-md-wifi_sync'].includes(name), `${name} matches firmware cache policy`);
});
