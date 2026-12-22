// Windows tar cannot store Unix execute bits. Restore them in-place for the
// Linux release archive so ./install.sh, ./start.sh and ./node work right away.
// Usage: node scripts/fix-linux-archive-modes.mjs <archive.tar.gz>
import fs from 'node:fs';
import zlib from 'node:zlib';

const file = process.argv[2];
if (!file) throw new Error('archive path is required');
const tar = zlib.gunzipSync(fs.readFileSync(file));
let offset = 0;
let changed = 0;
const executable = /(^|\/)(node|start\.sh|install\.sh|our-table-launcher\.sh)$/;
while (offset + 512 <= tar.length) {
  const header = tar.subarray(offset, offset + 512);
  if (header.every((byte) => byte === 0)) break;
  const nameBytes = header.subarray(0, 100);
  const nameEnd = nameBytes.indexOf(0);
  const name = nameBytes.subarray(0, nameEnd < 0 ? 100 : nameEnd).toString('utf8');
  const sizeField = header.subarray(124, 136).toString('ascii').replace(/\0/g, '').trim();
  const size = parseInt(sizeField || '0', 8);
  if (executable.test(name)) {
    header.write('0000755\0', 100, 8, 'ascii');
    header.fill(0x20, 148, 156);
    let checksum = 0;
    for (const byte of header) checksum += byte;
    header.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');
    changed += 1;
  }
  offset += 512 + Math.ceil(size / 512) * 512;
}
if (!changed) throw new Error('no executable entries found in archive');
fs.writeFileSync(file, zlib.gzipSync(tar, { level: 9 }));
console.log(`Restored executable mode on ${changed} entries in ${file}`);
