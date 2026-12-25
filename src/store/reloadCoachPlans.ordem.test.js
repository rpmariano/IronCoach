import { describe, it, expect, vi, beforeEach } from 'vitest';

/* Revisão de cfd45c37, 3: uma releitura antiga dos planos que chegava depois da resposta voltava a pôr o plano em
   «proposto». Só escreve a última pedida, e nenhuma pedida antes de uma resposta dada. */
const fila = [];
function builder(table) {
  const b = {};
  for (const m of ['select', 'eq', 'order']) b[m] = () => b;
  // Cada releitura pede coach_plans e coach_plan_items; os planos respondem quando o teste os soltar.
  const answer = table === 'coach_plans' ? new Promise((res) => { fila.push(res); }) : Promise.resolve({ data: [], error: null });
  b.then = (res, rej) => answer.then(res, rej);
  return b;
}
vi.mock('../lib/supabase', () => ({
  supabase: { from: (t) => builder(t) },
  invokeEdgeFunctionWithTimeout: vi.fn(),
}));
const { useAppStore } = await import('./index');

const plano = (status) => ({ data: [{ id: 'p1', status }], error: null });
const estado = () => useAppStore.getState().coachPlans.map((p) => p.status);
const espera = () => new Promise((r) => setTimeout(r, 0));

describe('reloadCoachPlans: a ordem das releituras', () => {
  beforeEach(() => {
    fila.length = 0;
    useAppStore.setState({ session: { user: { id: 'u1' } }, profile: { id: 'u1' }, coachPlans: [], coachPlanItems: [] });
  });

  it('a releitura antiga que chega depois da nova não repõe o «proposto», e devolve o que a nova devolveu', async () => {
    const antiga = useAppStore.getState().reloadCoachPlans();
    const nova = useAppStore.getState().reloadCoachPlans();
    fila[1](plano('aceite'));
    expect(await nova).toEqual([{ id: 'p1', status: 'aceite' }]);
    fila[0](plano('proposto'));
    expect(await antiga).toEqual([{ id: 'p1', status: 'aceite' }]);
    expect(estado()).toEqual(['aceite']);
  });

  it('a releitura pedida antes de uma resposta dada não escreve, mesmo sendo a última', async () => {
    const antiga = useAppStore.getState().reloadCoachPlans();
    useAppStore.setState({ coachPlans: [{ id: 'p1', status: 'aceite' }] });
    // A resposta começa (o resto dela não interessa aqui).
    useAppStore.getState().answerPlan('p1', true).catch(() => {});
    await espera();
    fila[0](plano('proposto'));
    expect(await antiga).toBeNull();
    expect(useAppStore.getState().coachPlans.find((p) => p.id === 'p1').status).toBe('aceite');
  });

  it('o contrário: uma releitura sozinha escreve e devolve os planos', async () => {
    const r = useAppStore.getState().reloadCoachPlans();
    fila[0](plano('proposto'));
    expect(await r).toEqual([{ id: 'p1', status: 'proposto' }]);
    expect(estado()).toEqual(['proposto']);
  });

  it('o contrário: duas seguidas que chegam por ordem: escreve a última', async () => {
    const a = useAppStore.getState().reloadCoachPlans();
    fila[0](plano('proposto'));
    await a;
    const b = useAppStore.getState().reloadCoachPlans();
    fila[1](plano('aceite'));
    await b;
    expect(estado()).toEqual(['aceite']);
  });
});
