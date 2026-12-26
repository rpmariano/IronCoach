import { todayISO } from '../lib/utils';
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

const { useAppStore, sliceKnown, sliceRead } = await import('./index');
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

  /* Revisão de c4295d30: voltar à app sem rede falhava a releitura, e o Início e O plano escondiam o que já estava
     lido. A marca «já lida nesta conta» fica; «não se sabe» é «nunca lida». */
  it('lida, e a releitura falha: a fatia continua sabida (readSlices), com a lista de antes', async () => {
    const id = entrar();
    net.plan.race_events = { data: [PROVA] };
    await useAppStore.getState().loadInitialData(id);
    expect(useAppStore.getState().readSlices.raceEvents).toBe(true);
    net.plan.race_events = { error: { message: 'sem rede' } };
    await useAppStore.getState().loadInitialData(id);
    const s = useAppStore.getState();
    expect(s.failedSlices.raceEvents).toBe(true);
    expect(s.raceEvents).toEqual([PROVA]);
    expect(sliceKnown(s, ['races'])).toBe(true);
    expect(sliceRead(s, ['races'])).toBe(true);
  });
  it('o contrário: nunca lida e falhada, não se sabe; e sair da conta limpa as marcas', async () => {
    net.plan.race_events = { error: { message: 'sem rede' } };
    await useAppStore.getState().loadInitialData(entrar());
    const s = useAppStore.getState();
    expect(s.readSlices.raceEvents).toBeUndefined();
    expect(sliceKnown(s, ['races'])).toBe(false);
    expect(sliceKnown(s, ['runs'])).toBe(true);
    useAppStore.getState().setSession(null);
    expect(useAppStore.getState().readSlices).toEqual({});
  });
  it('sliceDays guarda o dia da última leitura boa; uma releitura falhada noutro dia não o muda, e sair da conta limpa-o', async () => {
    const id = entrar();
    await useAppStore.getState().loadInitialData(id);
    expect(useAppStore.getState().sliceDays.raceEvents).toBe(todayISO());
    useAppStore.setState({ sliceDays: { raceEvents: '2026-01-01', meals: '2026-01-01' } });
    net.plan.race_events = { error: { message: 'sem rede' } };
    await useAppStore.getState().loadInitialData(id);
    expect(useAppStore.getState().sliceDays.raceEvents).toBe('2026-01-01');
    expect(useAppStore.getState().sliceDays.meals).toBe(todayISO());
    useAppStore.getState().setSession(null);
    expect(useAppStore.getState().sliceDays).toEqual({});
  });
  it('sliceRead é estrito: presa fora do prazo, com o dataPending desligado, não conta', () => {
    const s = { dataPending: false, loadedSlices: { training: true }, failedSlices: {}, readSlices: {} };
    expect(sliceKnown(s, ['meals'])).toBe(true);
    expect(sliceRead(s, ['meals'])).toBe(false);
    expect(sliceRead(s, ['runs'])).toBe(true);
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

  /* Revisão de 3d4bf6bc: a repetição desligava o dataPending com outras fatias ainda presas (e o fim do carregamento
     verdadeiro deixava de valer). */
  it('repetir com outra fatia presa não desliga o dataPending; desliga-o o fim do carregamento', async () => {
    vi.useFakeTimers();
    try {
      net.plan.race_events = { error: { message: 'sem rede' } };
      net.plan.coach_plan_items = { delay: 30000 };
      const carga = useAppStore.getState().loadInitialData(entrar());
      await vi.advanceTimersByTimeAsync(10001);
      await carga;
      expect(useAppStore.getState().dataPending).toBe(true);
      net.plan.race_events = { data: [PROVA] };
      await useAppStore.getState().retryFailedSlices();
      expect(useAppStore.getState().failedSlices).toEqual({});
      expect(useAppStore.getState().dataPending).toBe(true);
      await vi.advanceTimersByTimeAsync(20000);
      expect(useAppStore.getState().dataPending).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  // Revisão de 3d4bf6bc: duas repetições partilhavam o número, e a primeira, atrasada, repunha dados velhos.
  it('a primeira repetição, atrasada, não escreve por cima da segunda', async () => {
    vi.useFakeTimers();
    try {
      net.plan.race_events = { error: { message: 'sem rede' } };
      await useAppStore.getState().loadInitialData(entrar());
      const VELHA = { ...PROVA, id: 'velha' };
      const NOVA = { ...PROVA, id: 'nova' };
      net.plan.race_events = { data: [VELHA], delay: 15000 };
      const p1 = useAppStore.getState().retryFailedSlices();
      await vi.advanceTimersByTimeAsync(10001);
      await p1;
      net.plan.race_events = { data: [NOVA] };
      await useAppStore.getState().retryFailedSlices();
      expect(useAppStore.getState().raceEvents.map((r) => r.id)).toEqual(['nova']);
      await vi.advanceTimersByTimeAsync(6000);
      expect(useAppStore.getState().raceEvents.map((r) => r.id)).toEqual(['nova']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('voltar à app com uma repetição a meio relê tudo, em vez de se juntar a ela', async () => {
    vi.useFakeTimers();
    try {
      net.plan.race_events = { error: { message: 'sem rede' } };
      const id = entrar();
      await useAppStore.getState().loadInitialData(id);
      net.plan.race_events = { data: [PROVA], delay: 5000 };
      const p1 = useAppStore.getState().retryFailedSlices();
      net.pedidos = {};
      const p2 = useAppStore.getState().loadInitialData(id, { join: true });
      expect(p2).not.toBe(p1);
      expect(net.pedidos.profiles).toBe(1);
      await vi.advanceTimersByTimeAsync(6000);
      await Promise.all([p1, p2]);
    } finally {
      vi.useRealTimers();
    }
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
