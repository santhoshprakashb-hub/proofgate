import { TOTAL } from './packed.ts';
import { TwoBanks, type Outcome } from './bank.ts';

export type Ask = { id: number; sql: string; fresh: boolean };
export type Say = { kind: 'loading'; share: number } | { kind: 'ready' } | { kind: 'failed'; message: string } | { kind: 'done'; id: number; outcome: Outcome } | { kind: 'broke'; id: number; message: string };

const say = (m: Say) => postMessage(m);
let got = 0;

const here: string = import.meta.url; // on its own line, or Vite takes the address below for one of its own files

async function load(name: string): Promise<Uint8Array<ArrayBuffer>> {
  const r = await fetch(new URL(`../postgres/${name}.txt`, here));
  if (!r.ok || !r.body) throw new Error(`${r.status} for ${name}`);
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
  let text = '';
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    text += next.value;
    got += next.value.length;
    say({ kind: 'loading', share: Math.min(0.9, (got / TOTAL) * 0.9) });
  }
  const zipped = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  return new Uint8Array(await new Response(new Blob([zipped]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}

const banks = (async () => {
  const [wasm, initdb, data] = await Promise.all([load('pglite.wasm'), load('initdb.wasm'), load('pglite.data')]);
  const [pgliteWasmModule, initdbWasmModule] = await Promise.all([WebAssembly.compile(wasm), WebAssembly.compile(initdb)]);
  const two = new TwoBanks(() => ({ pgliteWasmModule, initdbWasmModule, fsBundle: new Blob([data]) }));
  await two.ready((n) => say({ kind: 'loading', share: 0.9 + n * 0.04 }));
  say({ kind: 'ready' });
  return two;
})();
banks.catch((e: unknown) => say({ kind: 'failed', message: String((e as Error)?.message ?? e) }));

let last: Promise<unknown> = banks.catch(() => undefined);
onmessage = ({ data }: MessageEvent<Ask>) => {
  last = last.then(async () => {
    try {
      say({ kind: 'done', id: data.id, outcome: await (await banks).run(data.sql, data.fresh) });
    } catch (e) {
      say({ kind: 'broke', id: data.id, message: String((e as Error)?.message ?? e) });
    }
  });
};
