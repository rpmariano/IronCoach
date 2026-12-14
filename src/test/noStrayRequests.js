import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

/* Um teste que acaba com uma espera a meio (a sondagem da resposta da Carol espera 4 s entre leituras)
   deixava-a a correr, e ela escrevia no store do teste seguinte: com a máquina carregada, um teste do
   Coach recebia a bolha de falha do anterior (2026-12-14). Aqui cada teste leva consigo as suas esperas.
   Chama-se no topo do ficheiro, antes dos describe. Devolve os que ficaram a meio, para se verem. */
export function stopStrayRequests() {
  const realSet = globalThis.setTimeout;
  const realClear = globalThis.clearTimeout;
  const pending = new Map();
  globalThis.setTimeout = function trackedSetTimeout(fn, ms, ...args) {
    const id = realSet((...a) => { pending.delete(id); if (typeof fn === 'function') fn(...a); }, ms, ...args);
    pending.set(id, ms);
    return id;
  };
  globalThis.clearTimeout = function trackedClearTimeout(id) { pending.delete(id); return realClear(id); };
  afterEach(async () => {
    cleanup();
    // O que já estava a acabar acaba aqui, ainda com os dados deste teste; o que só continuaria mais tarde, não.
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
    for (const id of pending.keys()) realClear(id);
    pending.clear();
  });
  return pending;
}
