// Puts PostgreSQL's three files where the page can fetch them.
import { copyFileSync, mkdirSync, statSync, writeFileSync } from 'node:fs';

const from = new URL('../node_modules/@electric-sql/pglite/dist/', import.meta.url);
const to = new URL('./public/postgres/', import.meta.url);
mkdirSync(to, { recursive: true });
let total = 0;
for (const name of ['pglite.wasm', 'initdb.wasm', 'pglite.data']) {
  copyFileSync(new URL(name, from), new URL(name, to));
  total += statSync(new URL(name, from)).size;
}
writeFileSync(new URL('./src/packed.ts', import.meta.url), `// Written by web/pack.ts\nexport const TOTAL = ${total};\n`);
