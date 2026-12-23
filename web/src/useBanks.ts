import { onBeforeUnmount, ref, shallowRef } from 'vue';
import type { Outcome } from './bank.ts';
import type { Ask, Say } from './bank.worker.ts';

const PATIENCE = 15_000;

/** Talks to the worker that holds both databases, and starts it again if a query never ends. */
export function useBanks() {
  const share = ref(0);
  const state = ref<'loading' | 'ready' | 'busy' | 'failed'>('loading');
  const problem = ref('');
  const outcome = shallowRef<Outcome>();
  let worker: Worker;
  let asked = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const start = () => {
    state.value = 'loading';
    share.value = 0;
    worker = new Worker(new URL('./bank.worker.ts', import.meta.url), { type: 'module' });
    worker.onerror = () => { if (state.value === 'loading') { state.value = 'failed'; problem.value = 'This browser would not start the databases.'; } };
    worker.onmessage = ({ data }: MessageEvent<Say>) => {
      if (data.kind === 'loading') share.value = Math.max(share.value, data.share);
      else if (data.kind === 'ready') state.value = 'ready';
      else if (data.kind === 'failed') { state.value = 'failed'; problem.value = data.message; }
      else if (data.id === asked) {
        clearTimeout(timer);
        state.value = 'ready';
        if (data.kind === 'done') outcome.value = data.outcome;
        else problem.value = data.message;
      }
    };
  };
  start();
  onBeforeUnmount(() => worker.terminate());

  const run = (sql: string, fresh: boolean) => {
    if (state.value !== 'ready') return;
    state.value = 'busy';
    problem.value = '';
    worker.postMessage({ id: ++asked, sql, fresh } satisfies Ask);
    timer = setTimeout(() => {
      worker.terminate();
      problem.value = 'That kept the open bank busy for too long, so both banks were opened again.';
      start();
    }, PATIENCE);
  };
  return { share, state, problem, outcome, run };
}
