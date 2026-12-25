import { describe, it, expect, vi, beforeEach } from 'vitest';

/* Revisão de cfd45c37, 3: uma releitura antiga dos planos que chegava depois da resposta voltava a pôr o plano em
   «proposto». Revisão de 04d2c65d: guarda-se a última que ESCREVEU; uma pedida antes dela não escreve e devolve o que
   ela trouxe, sem esperar por nenhuma posterior. Uma pedida antes de uma resposta confirmada também não escreve; a
   marca põe-se só nas releituras da própria resposta, depois da escrita. */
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

const pede = (o) => useAppStore.getState().reloadCoachPlans(o);

describe('reloadCoachPlans: a ordem das releituras', () => {
  beforeEach(() => {
    fila.length = 0;
    useAppStore.setState({ session: { user: { id: 'u1' } }, profile: { id: 'u1' }, coachPlans: [], coachPlanItems: [] });
  });

  it('a releitura antiga que chega depois da nova (que já escreveu) não repõe o «proposto», e devolve o que a nova trouxe', async () => {
    const antiga = pede();
    const nova = pede();
    fila[1](plano('aceite'));
    expect(await nova).toEqual([{ id: 'p1', status: 'aceite' }]);
    fila[0](plano('proposto'));
    expect(await antiga).toEqual([{ id: 'p1', status: 'aceite' }]);
    expect(estado()).toEqual(['aceite']);
  });

  it('a última releitura falha: a anterior, que chegou bem, escreve e devolve logo', async () => {
    const antiga = pede();
    const nova = pede();
    fila[0](plano('aceite'));
    expect(await antiga).toEqual([{ id: 'p1', status: 'aceite' }]);
    expect(estado()).toEqual(['aceite']);
    fila[1]({ data: null, error: { message: 'sem rede' } });
    expect(await nova).toBeNull();
    expect(estado()).toEqual(['aceite']);
  });

  it('a última releitura fica pendurada: a anterior escreve e devolve logo, sem esperar por ela', async () => {
    const antiga = pede();
    pede();
    fila[0](plano('aceite'));
    const r = await Promise.race([antiga, new Promise((res) => setTimeout(() => res('à espera'), 200))]);
    expect(r).toEqual([{ id: 'p1', status: 'aceite' }]);
    expect(estado()).toEqual(['aceite']);
  });

  it('a releitura pedida antes de uma resposta confirmada não escreve; a da resposta escreve', async () => {
    const antiga = pede();
    const daResposta = pede({ depoisDaResposta: true });
    fila[0](plano('proposto'));
    expect(await antiga).toBeNull();
    expect(estado()).toEqual([]);
    fila[1](plano('aceite'));
    expect(await daResposta).toEqual([{ id: 'p1', status: 'aceite' }]);
    expect(estado()).toEqual(['aceite']);
  });

  it('a resposta falha: a releitura pedida antes dela continua a escrever', async () => {
    const antiga = pede();
    // A escrita da resposta falha (este supabase não sabe fazê-la): a resposta não fica confirmada.
    await useAppStore.getState().answerPlan('p1', true).catch(() => null);
    fila[0](plano('aceite'));
    expect(await antiga).toEqual([{ id: 'p1', status: 'aceite' }]);
    expect(estado()).toEqual(['aceite']);
  });

  it('dois answerPlan iguais (a falhar): a releitura pedida antes continua a escrever', async () => {
    const antiga = pede();
    await Promise.all([
      useAppStore.getState().answerPlan('p1', true).catch(() => null),
      useAppStore.getState().answerPlan('p1', true).catch(() => null),
    ]);
    fila[0](plano('aceite'));
    expect(await antiga).toEqual([{ id: 'p1', status: 'aceite' }]);
  });

  it('o contrário: uma releitura sozinha escreve e devolve os planos', async () => {
    const r = pede();
    fila[0](plano('proposto'));
    expect(await r).toEqual([{ id: 'p1', status: 'proposto' }]);
    expect(estado()).toEqual(['proposto']);
  });

  it('o contrário: duas seguidas que chegam por ordem: escreve a última', async () => {
    const a = pede();
    fila[0](plano('proposto'));
    await a;
    const b = pede();
    fila[1](plano('aceite'));
    await b;
    expect(estado()).toEqual(['aceite']);
  });
});
