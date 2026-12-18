import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function jpegSize(bytes) {
  assert.equal(bytes[0], 0xff);
  assert.equal(bytes[1], 0xd8);
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) { i += 1; continue; }
    const marker = bytes[i + 1];
    if (marker === 0xff) { i += 1; continue; }
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    const length = (bytes[i + 2] << 8) | bytes[i + 3];
    assert.ok(length >= 2, 'valid JPEG segment length');
    if ([0xc0, 0xc1, 0xc2, 0xc3].includes(marker)) {
      return { height: (bytes[i + 5] << 8) | bytes[i + 6], width: (bytes[i + 7] << 8) | bytes[i + 8] };
    }
    if (marker === 0xda) break;
    i += 2 + length;
  }
  return undefined;
}

test('the plugin icon export is a valid 512×512 JPEG under DSH 256 KiB limit', () => {
  const root = new URL('../', import.meta.url);
  const manifest = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
  const target = manifest.exports['./icon'];
  assert.equal(target, './assets/icon.jpg');
  assert.equal(target.includes('..'), false, 'icon stays inside the package');
  assert.ok(manifest.files.includes('assets/icon.jpg'), 'icon is in the packaged files');
  const bytes = readFileSync(new URL(target, root));
  assert.ok(bytes.length > 1000);
  assert.ok(bytes.length <= 256 * 1024, `icon is ${bytes.length} bytes`);
  assert.deepEqual(jpegSize(bytes), { width: 512, height: 512 });
});
