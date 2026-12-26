import { describe, it, expect, vi, beforeEach } from 'vitest';

/* 21.ª crítica, n.º 2: uma fatia do carregamento inicial que falhava contava como chegada, e a conta parecia nova
   (isFirstDay): o Início abria o «primeiro dia» a quem tinha meses de registos. Agora as falhas ficam em
   failedSlices, o primeiro dia não aparece com elas, e retryFailedSlices repete só essas. Rede falsa do
   loadedSlices.test.js, com a contagem dos pedidos por tabela. */
const net = { plan: {}, pedidos: {} };
function builder(table) {
  net.pedidos[table] = (net.pedidos[table] || 0) + 1;
  const b = {};
  for (const m of ['select', 'eq', 'order', 'gte', 'lte', 'in', 'neq', 'limit', 'range']) b[m] = () => b;
  const cfg = net.plan[table] || {};
  const result = () => new Promise((resolve) => {
    const r = { data: cfg.data ?? (table === 'profiles' ? { id: 'u1' } : []), error: cfg.error ?? null };
    if (cfg.delay) setTimeout(() => resolve(r), cfg.delay); else resolve(r);
  });
  b.single = result;
  b.maybeSingle = result;
  b.then = (res, rej) => result().then(res, rej);
  return b;
}
vi.mock('../lib/supabase', () => ({
  supabase: { from: (t) => builder(t) },
  invokeEdgeFunctionWithTimeout: vi.fn(),
}));

const { useAppStore } = await import('./index');
const { isFirstDay } = await import('../utils/firstDay');

const PROVA = { id: 'race-1', date: '2027-03-01', status: 'agendada' };
let conta = 0;
const entrar = () => {
  conta += 1;
  const id = `fs${conta}`;
  useAppStore.setState({ session: { user: { id } } });
  return id;
};

describe('failedSlices', () => {
  beforeEach(() => { net.plan = {}; net.pedidos = {}; });

  it('a fatia que falha fica em failedSlices (e continua a contar como chegada para os gráficos)', async () => {
    net.plan.race_events = { error: { message: 'sem rede' } };
    await useAppStore.getState().loadInitialData(entrar());
    const s = useAppStore.getState();
    expect(s.failedSlices).toEqual({ raceEvents: true });
    expect(s.loadedSlices.raceEvents).toBe(true);
  });

  it('o contrário: sem falhas, failedSlices vazio', async () => {
    await useAppStore.getState().loadInitialData(entrar());
    expect(useAppStore.getState().failedSlices).toEqual({});
  });

  it('retryFailedSlices pede só a que falhou; chegada, sai de failedSlices e escreve a lista', async () => {
    net.plan.race_events = { error: { message: 'sem rede' } };
    await useAppStore.getState().loadInitialData(entrar());
    net.plan.race_events = { data: [PROVA] };
    net.pedidos = {};
    await useAppStore.getState().retryFailedSlices();
    expect(net.pedidos).toEqual({ race_events: 1 });
    expect(useAppStore.getState().failedSlices).toEqual({});
    expect(useAppStore.getState().raceEvents).toEqual([PROVA]);
  });

  it('a repetição que volta a falhar continua em failedSlices, e o que lá estava fica', async () => {
    net.plan.race_events = { error: { message: 'sem rede' } };
    await useAppStore.getState().loadInitialData(entrar());
    net.pedidos = {};
    await useAppStore.getState().retryFailedSlices();
    expect(net.pedidos).toEqual({ race_events: 1 });
    expect(useAppStore.getState().failedSlices).toEqual({ raceEvents: true });
  });

  it('sem falhas, retryFailedSlices não pede nada', async () => {
    await useAppStore.getState().loadInitialData(entrar());
    net.pedidos = {};
    await useAppStore.getState().retryFailedSlices();
    expect(net.pedidos).toEqual({});
  });
});

describe('isFirstDay com falhas', () => {
  it('com uma fatia falhada e as listas vazias, não é o primeiro dia', () => {
    expect(isFirstDay({ failed: true })).toBe(false);
  });
  it('o contrário: sem falhas e sem nada, é o primeiro dia', () => {
    expect(isFirstDay({ failed: false })).toBe(true);
  });
});
