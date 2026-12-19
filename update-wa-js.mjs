// Updates vendor/wppconnect-wa.js to the newest wa-js release (or a version you pass).
// Usage:  node update-wa-js.mjs            (latest)
//         node update-wa-js.mjs 4.8.6      (specific version)
// Needs Node 18+. No dependencies. The tarball is verified against the npm registry's integrity hash.
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { writeFile, readFile, copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = dirname(fileURLToPath(import.meta.url));
const want = process.argv[2] || 'latest';
const get = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url} -> HTTP ${r.status}`); return r; };

function untar(buf) {
  const files = new Map(); let off = 0;
  while (off + 512 <= buf.length) {
    const h = buf.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break;
    const str = (s, e) => h.subarray(s, e).toString('utf8').replace(/\0.*$/s, '');
    const name = (str(345, 500) ? str(345, 500) + '/' : '') + str(0, 100);
    const size = parseInt(str(124, 136).trim() || '0', 8);
    const type = String.fromCharCode(h[156] || 48);
    off += 512;
    if (type === '0' || type === '\0') files.set(name, buf.subarray(off, off + size));
    off += Math.ceil(size / 512) * 512;
  }
  return files;
}

try {
  const meta = await (await get(`https://registry.npmjs.org/@wppconnect/wa-js/${want}`)).json();
  console.log(`Downloading @wppconnect/wa-js ${meta.version} ...`);
  const tgz = Buffer.from(await (await get(meta.dist.tarball)).arrayBuffer());
  if (meta.dist.integrity && meta.dist.integrity.startsWith('sha512-')) {
    const got = 'sha512-' + createHash('sha512').update(tgz).digest('base64');
    if (got !== meta.dist.integrity) throw new Error('Integrity check failed. Download was corrupted or tampered with.');
  } else if (meta.dist.shasum && createHash('sha1').update(tgz).digest('hex') !== meta.dist.shasum) {
    throw new Error('Checksum mismatch.');
  }
  const files = untar(gunzipSync(tgz));
  const js = files.get('package/dist/wppconnect-wa.js');
  if (!js) throw new Error('wppconnect-wa.js was not found in the package.');
  const target = join(root, 'vendor', 'wppconnect-wa.js');
  let oldVer = '?';
  try { oldVer = (/wa-js v([0-9][^ *]*)/.exec((await readFile(target, 'utf8')).slice(0, 400)) || [])[1] || '?'; await copyFile(target, target + '.bak'); } catch {}
  await writeFile(target, js);
  const lic = files.get('package/dist/wppconnect-wa.js.LICENSE.txt');
  if (lic) await writeFile(join(root, 'vendor', 'wppconnect-wa.js.LICENSE.txt'), lic);
  console.log(`Updated wa-js ${oldVer} -> ${meta.version} (previous copy saved as vendor/wppconnect-wa.js.bak).`);
  console.log('\nNext:\n 1. Open chrome://extensions (or edge://extensions) and press Reload on this extension.\n 2. Reload the WhatsApp Web tab.\n 3. Open the panel, go to Settings > Compatibility and press Run check.');
} catch (e) {
  console.error('\nUpdate failed: ' + e.message);
  process.exitCode = 1;
}
