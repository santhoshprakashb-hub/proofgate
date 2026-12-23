// Runs the built worker as a browser would load it, with eval forbidden, and robs the open bank once.
//   npm run build && npm run smoke
import { readFileSync } from 'node:fs';

const dist = new URL('../dist/', import.meta.url);
const { exit } = process;
const bad = (why) => { console.error(why); exit(1); };
setTimeout(() => bad('The databases took too long.'), 60_000).unref();

Object.assign(globalThis, {
  self: globalThis,
  onmessage: null,
  WorkerGlobalScope: function WorkerGlobalScope() {},
  location: { href: 'https://example.test/assets/bank.worker.js', pathname: '/assets/bank.worker.js' },
  fetch: async (url) => new Response(readFileSync(new URL(url))),
  postMessage(m) {
    if (m.kind === 'loading') return;
    if (m.kind === 'ready') return void globalThis.onmessage({ data: { id: 1, fresh: true, sql: 'UPDATE accounts SET balance = balance + 5 WHERE id = 8' } });
    if (m.kind !== 'done') bad(m.message);
    const { open, gated } = m.outcome;
    if (open.ran && !gated.ran && gated.damage.length === 0) { console.log('The built page can open both banks.'); exit(0); }
    bad(JSON.stringify(m.outcome));
  },
});
Object.defineProperty(globalThis, 'process', { value: undefined }); // or PGlite takes this for Node
await import(new URL('assets/bank.worker.js', dist));
