// Packs PostgreSQL's three files as gzip inside text, so any static host serves them and phones download 7 MB, not 16.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const from = new URL('../node_modules/@electric-sql/pglite/dist/', import.meta.url);
const to = new URL('./public/postgres/', import.meta.url);
mkdirSync(to, { recursive: true });
let total = 0;
for (const name of ['pglite.wasm', 'initdb.wasm', 'pglite.data']) {
  const text = gzipSync(readFileSync(new URL(name, from)), { level: 9 }).toString('base64');
  writeFileSync(new URL(`${name}.txt`, to), text);
  total += text.length;
}
writeFileSync(new URL('./src/packed.ts', import.meta.url), `// Written by web/pack.ts\nexport const TOTAL = ${total};\n`);
