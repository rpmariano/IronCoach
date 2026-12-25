import { describe, it, expect, vi, beforeEach } from 'vitest';

/* respondToPlan — aceitar uma proposta que se sobrepõe a um plano ativo
   (specs/plano-vinculado-a-prova.md §4.6). Foi aqui que a mudança de objetivo
   falhou duas vezes: primeiro nunca acontecia (tudo se fundia), depois
   acontecia mas deixava o bloco antigo vinculado e aceitava mesmo com o fecho
   falhado. O Supabase falso regista cada escrita para os testes verem a ordem
   e o conteúdo, e responde às leituras a partir de `db`. */

const db = { plans: {}, active: [], items: [] };
const writes = [];
const deletes = [];
let failOn = null;
let readFailOn = null;

function builder(table) {
  const q = { table, op: 'select', data: null, filters: [] };
  const run = () => {
    if (q.op === 'select' && readFailOn && readFailOn(table, q.filters)) return { data: null, error: { message: 'leitura falhou' } };
    if (q.op === 'delete') {
      deletes.push({ table, filters: q.filters });
      return { data: null, error: null };
    }
    if (q.op === 'update') {
      writes.push({ table, data: q.data, filters: q.filters });
      const failed = failOn && failOn(table, q.data);
      return { data: null, error: failed ? { message: 'falhou' } : null };
    }
    // Itens: filtra por igualdade e pelo gte da data, como o PostgREST faria.
    if (table === 'coach_plan_items') {
      const rows = db.items.filter((i) => q.filters.every(([c, v, op]) => {
        if (op === 'gte') return i[c] >= v;
        if (op === 'lte') return i[c] <= v;
        if (op === 'neq') return i[c] !== v;
        if (op === 'in') return v.includes(i[c]);
        return i[c] === v;
      }));
      return { data: rows, error: null };
    }
    const byId = q.filters.find(([c, , op]) => c === 'id' && !op);
    if (byId) return { data: db.plans[byId[1]] ?? null, error: null };
    return { data: db.active, error: null };
  };
  const chain = {
    select: () => chain,
    update: (data) => { q.op = 'update'; q.data = data; return chain; },
    delete: () => { q.op = 'delete'; return chain; },
    eq: (c, v) => { q.filters.push([c, v]); return chain; },
    neq: (c, v) => { q.filters.push([c, v, 'neq']); return chain; },
    gte: (c, v) => { q.filters.push([c, v, 'gte']); return chain; },
    in: (c, v) => { q.filters.push([c, v, 'in']); return chain; },
    lte: (c, v) => { q.filters.push([c, v, 'lte']); return chain; },
    order: () => chain,
    limit: () => chain,
    is: (c, v) => { q.filters.push([c, v, 'is']); return chain; },
    single: () => Promise.resolve(run()),
    maybeSingle: () => Promise.resolve(run()),
    then: (resolve, reject) => Promise.resolve(run()).then(resolve, reject),
  };
  return chain;
}

vi.mock('../lib/supabase', () => ({
  supabase: { from: (t) => builder(t) },
  invokeEdgeFunctionWithTimeout: vi.fn(),
}));

const { useAppStore } = await import('./index');

const treino = [{ kind: 'corrida' }];
// As propostas estão por responder; os outros são planos aceites.
const PROPOSTAS = ['p-novo', 'p-parte', 'p-parte2', 'p-livre'];
const plano = (over) => ({ status: PROPOSTAS.includes(over.id) ? 'proposto' : 'aceite', period_start: '2026-09-01', period_end: '2026-10-04', summary: null, supersedes_plan_id: null, race_id: null, coach_plan_items: treino, ...over });

beforeEach(() => {
  writes.length = 0;
  deletes.length = 0;
  failOn = null;
  readFailOn = null;
  db.plans = {};
  db.active = [];
  db.items = [];
  useAppStore.setState({
    session: { user: { id: 'u1' } },
    profile: { id: 'u1' },
    reloadCoachPlans: vi.fn().mockResolvedValue([]),
    loadDailySummary: vi.fn().mockResolvedValue(null),
  });
});

// Sem a marca de «aceite começado», que se grava na própria proposta antes de tudo o resto.
const eMarca = (w) => w.table === 'coach_plans' && Object.keys(w.data).join() === 'accepted_at' && w.filters.some(([c, v]) => c === 'status' && v === 'proposto');
describe('respondToPlan — as partes de um plano', () => {
  it('sem conseguir ler se falta uma semana, não grava nada', async () => {
    db.plans['p-livre'] = plano({ id: 'p-livre' });
    readFailOn = (table) => table === 'coach_messages';
    expect(await useAppStore.getState().respondToPlan('p-livre', true)).toBe(false);
    expect([writes, deletes]).toEqual([[], []]);
  });
});

const updatesTo = (table) => writes.filter((w) => w.table === table && !eMarca(w));

describe('respondToPlan — objetivo novo abre um bloco de raiz', () => {
  beforeEach(() => {
    // O plano ativo prepara a prova distante; a proposta muda o objetivo para
    // a intermédia — a segunda saída do conflito de principais.
    db.plans['p-antigo'] = plano({ id: 'p-antigo', race_id: 'r-longe' });
    db.plans['p-novo'] = plano({ id: 'p-novo', period_start: '2026-09-18', period_end: '2026-09-27', race_id: 'r-perto', supersedes_plan_id: 'p-antigo' });
  });

  it('fecha o bloco antigo na véspera E desvincula-o, cancela o resto, e aceita o novo', async () => {
    expect(await useAppStore.getState().respondToPlan('p-novo', true)).toBe(true);
    const planos = updatesTo('coach_plans');
    // B-B: com o race_id lá, o trigger da data da prova voltava a esticá-lo.
    expect(planos[0]).toMatchObject({ data: { period_end: '2026-09-17', race_id: null }, filters: [['id', 'p-antigo']] });
    expect(updatesTo('coach_plan_items')[0]).toMatchObject({
      data: { status: 'cancelado' },
      filters: [['plan_id', 'p-antigo'], ['status', 'pendente'], ['planned_date', '2026-09-18', 'gte']],
    });
    expect(planos.at(-1)).toMatchObject({ data: { status: 'aceite' }, filters: [['id', 'p-novo']] });
  });

  it('se o fecho falhar, NÃO aceita o novo — senão ficavam dois planos ativos', async () => {
    failOn = (table, data) => table === 'coach_plans' && 'period_end' in data;
    expect(await useAppStore.getState().respondToPlan('p-novo', true)).toBe(false);
    expect(writes.some((w) => w.data?.status === 'aceite')).toBe(false);
    expect(updatesTo('coach_plan_items')).toHaveLength(0);
  });

  it('se o cancelamento falhar, também não aceita', async () => {
    failOn = (table) => table === 'coach_plan_items';
    expect(await useAppStore.getState().respondToPlan('p-novo', true)).toBe(false);
    expect(writes.some((w) => w.data?.status === 'aceite')).toBe(false);
  });
});

describe('respondToPlan — o mesmo objetivo é um ajuste', () => {
  it('funde no original, mantém-lhe o vínculo, e limpa os avisos a que o ajuste responde', async () => {
    db.plans['p-antigo'] = plano({ id: 'p-antigo', race_id: 'r1' });
    db.plans['p-novo'] = plano({ id: 'p-novo', period_start: '2026-09-18', race_id: 'r1', supersedes_plan_id: 'p-antigo' });
    expect(await useAppStore.getState().respondToPlan('p-novo', true)).toBe(true);
    const doOriginal = updatesTo('coach_plans').find((w) => w.filters.some(([c, v]) => c === 'id' && v === 'p-antigo'));
    // M-2: race_lost_at também se limpa, não só trimmed_at.
    expect(doOriginal.data).toMatchObject({ trimmed_at: null, race_lost_at: null });
    expect('race_id' in doOriginal.data).toBe(false);
    // Aceitar o ajuste conta como a aceitação do plano: as faltas contam-se a partir daqui.
    // E só no fim, com tudo feito (revisão da 10.ª crítica).
    const aceite = writes.at(-1);
    expect(aceite).toMatchObject({ table: 'coach_plans', filters: [['id', 'p-antigo']] });
    expect(Math.abs(Date.now() - Date.parse(aceite.data.accepted_at))).toBeLessThan(60000);
    expect(writes.some((w) => w.data?.status === 'aceite')).toBe(false);
  });
});

describe('respondToPlan — um ajuste que falha a meio não conta como aceite', () => {
  it('se mover os treinos falhar, a data da aceitação do plano fica a que era', async () => {
    db.plans['p-antigo'] = plano({ id: 'p-antigo', race_id: 'r1' });
    db.plans['p-novo'] = plano({ id: 'p-novo', period_start: '2026-09-18', race_id: 'r1', supersedes_plan_id: 'p-antigo' });
    failOn = (table, data) => table === 'coach_plan_items' && 'plan_id' in data;
    expect(await useAppStore.getState().respondToPlan('p-novo', true)).toBe(false);
    expect(updatesTo('coach_plans').some((w) => 'accepted_at' in (w.data || {}))).toBe(false);
  });
});

describe('respondToPlan — a fusão (caso A) não apaga os treinos já feitos', () => {
  it('apaga só os itens do original que não estão concluídos, no período da proposta', async () => {
    db.plans['p-antigo'] = plano({ id: 'p-antigo', race_id: 'r1' });
    db.plans['p-novo'] = plano({ id: 'p-novo', period_start: '2026-10-26', period_end: '2026-11-01', race_id: 'r1', supersedes_plan_id: 'p-antigo', coach_plan_items: [{ kind: 'corrida', planned_date: '2026-10-28' }, { kind: 'corrida', planned_date: '2026-11-01' }] });
    db.items = ['pendente', 'concluido'].map((status) => ({ id: `o-${status}`, plan_id: 'p-antigo', planned_date: '2026-10-27', status, kind: 'corrida' }));
    expect(await useAppStore.getState().respondToPlan('p-novo', true)).toBe(true);
    const apagados = deletes.filter((d) => d.table === 'coach_plan_items');
    expect(apagados).toHaveLength(1);
    // Um concluído dentro do período (ex.: o treino de hoje, já feito) fica.
    expect(apagados[0].filters).toEqual(expect.arrayContaining([
      ['plan_id', 'p-antigo'], ['status', 'concluido', 'neq'], ['id', ['o-pendente'], 'in'],
      ['planned_date', '2026-10-26', 'gte'], ['planned_date', '2026-11-01', 'lte'],
    ]));
  });
});

describe('respondToPlan — o plano vinculado a uma prova acaba no dia dela', () => {
  const periodEnds = () => updatesTo('coach_plans').filter((w) => w.data && 'period_end' in w.data).map((w) => [w.filters.find(([c]) => c === 'id')[1], w.data.period_end]);

  it('uma parte de 7 dias de uma prova a 8 semanas, aceite como bloco novo: period_end = dia da prova', async () => {
    db.plans['p-parte'] = plano({ id: 'p-parte', period_start: '2026-10-26', period_end: '2026-11-01', race_id: 'r-prova' });
    db.plans['r-prova'] = { id: 'r-prova', date: '2026-12-20' };
    expect(await useAppStore.getState().respondToPlan('p-parte', true)).toBe(true);
    expect(periodEnds()).toEqual([['p-parte', '2026-12-20']]);
    // Só o período: nenhum item criado ou apagado.
    expect(updatesTo('coach_plan_items')).toHaveLength(0);
    expect(deletes).toHaveLength(0);
  });

  it('fundida no bloco ativo da mesma prova: estica o bloco original, não a proposta', async () => {
    db.plans['p-antigo'] = plano({ id: 'p-antigo', period_start: '2026-10-19', period_end: '2026-10-25', race_id: 'r-prova' });
    db.plans['p-parte'] = plano({ id: 'p-parte', period_start: '2026-10-26', period_end: '2026-11-01', race_id: 'r-prova', supersedes_plan_id: 'p-antigo' });
    db.plans['r-prova'] = { id: 'r-prova', date: '2026-12-20' };
    expect(await useAppStore.getState().respondToPlan('p-parte', true)).toBe(true);
    expect(periodEnds()).toEqual([['p-antigo', '2026-12-20']]);
  });

  it('já chega ao dia da prova (ou passa dele): não mexe', async () => {
    db.plans['p-parte'] = plano({ id: 'p-parte', period_start: '2026-10-26', period_end: '2026-12-20', race_id: 'r-prova' });
    db.plans['r-prova'] = { id: 'r-prova', date: '2026-12-20' };
    expect(await useAppStore.getState().respondToPlan('p-parte', true)).toBe(true);
    expect(periodEnds()).toEqual([['p-parte', '2026-12-20']]);
  });

  it('sem prova (race_id null): nada a esticar', async () => {
    db.plans['p-livre'] = plano({ id: 'p-livre', period_start: '2026-10-26', period_end: '2026-11-01', race_id: null });
    expect(await useAppStore.getState().respondToPlan('p-livre', true)).toBe(true);
    expect(periodEnds()).toEqual([['p-livre', '2026-11-01']]);
  });

  it('o fim grava-se com o próprio aceite: se falhar, não fica aceite sem ele', async () => {
    db.plans['p-parte'] = plano({ id: 'p-parte', period_start: '2026-10-26', period_end: '2026-11-01', race_id: 'r-prova' });
    db.plans['r-prova'] = { id: 'r-prova', date: '2026-12-20' };
    failOn = (table, data) => table === 'coach_plans' && !!data && 'period_end' in data;
    expect(await useAppStore.getState().respondToPlan('p-parte', true)).toBe(false);
    expect(updatesTo('coach_plans').filter((w) => w.data.status === 'aceite').every((w) => w.data.period_end === '2026-12-20')).toBe(true);
  });
});

describe('respondToPlan — a fusão só substitui até onde a proposta chega', () => {
  const dia = (n) => `2026-11-${String(n).padStart(2, '0')}`;
  const apagadosDe = () => deletes.filter((d) => d.table === 'coach_plan_items');
  const limite = (d) => d.filters.find(([c, , op]) => c === 'planned_date' && op === 'lte')?.[1];

  it('proposta de 1 semana com race_id (period_end = dia da prova): o delete pára no último dia dos itens, e as semanas 2-5 ficam', async () => {
    db.plans['p-antigo'] = plano({ id: 'p-antigo', period_start: '2026-11-02', period_end: '2026-12-06', race_id: 'r1' });
    // O bloco ativo tem 5 semanas de itens; a proposta só repõe a semana 1 e o item da prova.
    db.items = [2, 5, 9, 12, 16, 19, 23, 26, 30].map((n, i) => ({ id: `o${i}`, plan_id: 'p-antigo', planned_date: dia(n), status: 'pendente', kind: 'corrida' }));
    db.plans['p-novo'] = plano({
      id: 'p-novo', period_start: '2026-11-02', period_end: '2026-12-06', race_id: 'r1', supersedes_plan_id: 'p-antigo',
      coach_plan_items: [{ kind: 'corrida', planned_date: dia(2) }, { kind: 'corrida', planned_date: dia(5) }, { kind: 'corrida', planned_date: dia(8) }],
    });
    expect(await useAppStore.getState().respondToPlan('p-novo', true)).toBe(true);
    expect(apagadosDe()).toHaveLength(1);
    expect(limite(apagadosDe()[0])).toBe(dia(8));
    // As semanas 2-5 (dias 9 em diante) ficam fora do intervalo apagado.
    const apagaria = db.items.filter((i) => i.planned_date >= dia(2) && i.planned_date <= limite(apagadosDe()[0]));
    expect(apagaria.map((i) => i.planned_date)).toEqual([dia(2), dia(5)]);
  });

  it('o item da prova troca o do dia dela, e não alarga o que se apaga', async () => {
    db.plans['p-antigo'] = plano({ id: 'p-antigo', period_start: '2026-11-02', period_end: '2026-11-30', race_id: 'r1' });
    db.items = [
      { id: 'o1', plan_id: 'p-antigo', planned_date: dia(23), status: 'pendente', kind: 'corrida' },
      { id: 'o2', plan_id: 'p-antigo', planned_date: dia(25), status: 'pendente', kind: 'corrida' },
      { id: 'o3', plan_id: 'p-antigo', planned_date: dia(30), status: 'pendente', kind: 'corrida', training_type: 'prova' },
    ];
    db.plans['p-novo'] = plano({
      id: 'p-novo', period_start: '2026-11-23', period_end: '2026-11-30', race_id: 'r1', supersedes_plan_id: 'p-antigo',
      coach_plan_items: [{ kind: 'corrida', planned_date: dia(24) }, { kind: 'corrida', training_type: 'prova', planned_date: dia(30) }],
    });
    expect(await useAppStore.getState().respondToPlan('p-novo', true)).toBe(true);
    expect(apagadosDe()[0].filters.find(([c, , op]) => c === 'id' && op === 'in')?.[1]).toEqual(['o1', 'o3']);
  });

  it('proposta sem itens datados: não se apaga nada', async () => {
    db.plans['p-antigo'] = plano({ id: 'p-antigo', race_id: 'r1' });
    db.plans['p-novo'] = plano({ id: 'p-novo', period_start: '2026-10-26', period_end: '2026-11-01', race_id: 'r1', supersedes_plan_id: 'p-antigo' });
    expect(await useAppStore.getState().respondToPlan('p-novo', true)).toBe(true);
    expect(apagadosDe()).toHaveLength(0);
  });

  it('o concluído que fica e um item novo no mesmo dia e tipo: cancela-se o novo (pelo dia em que foi feito)', async () => {
    db.plans['p-antigo'] = plano({ id: 'p-antigo', period_start: '2026-11-02', period_end: '2026-12-06', race_id: 'r1' });
    db.items = [
      { id: 'f1', plan_id: 'p-antigo', planned_date: dia(3), actual_date: dia(4), status: 'concluido', kind: 'corrida' },
      { id: 'f2', plan_id: 'p-antigo', planned_date: dia(20), status: 'concluido', kind: 'corrida' },
    ];
    db.plans['p-novo'] = plano({
      id: 'p-novo', period_start: '2026-11-02', period_end: '2026-12-06', race_id: 'r1', supersedes_plan_id: 'p-antigo',
      coach_plan_items: [{ kind: 'corrida', planned_date: dia(4) }, { kind: 'corrida', planned_date: dia(6) }],
    });
    expect(await useAppStore.getState().respondToPlan('p-novo', true)).toBe(true);
    const cancelados = updatesTo('coach_plan_items').filter((w) => w.data?.status === 'cancelado');
    // Só o do dia 4 (feito nesse dia); o f2 (dia 20) está fora do que a proposta cobre.
    expect(cancelados).toHaveLength(1);
    expect(cancelados[0].filters).toEqual(expect.arrayContaining([['plan_id', 'p-novo'], ['status', 'pendente'], ['planned_date', dia(4)], ['kind', 'corrida']]));
  });
});

describe('respondToPlan — cadeia de partes: um supersedes que já não está aceite não serve', () => {
  it('a parte 2 traz o supersedes de um plano que a parte 1 fechou: funde na parte 1 (já aceite), e fica um só bloco', async () => {
    // O plano que a parte 1 fechou (já não está aceite) e a parte 1, aceite e esticada até à prova.
    db.plans['p-fechado'] = plano({ id: 'p-fechado', status: 'recusado', period_start: '2026-10-01', period_end: '2026-10-25', race_id: 'r1' });
    const parte1 = plano({ id: 'p-parte1', period_start: '2026-10-26', period_end: '2026-12-20', race_id: 'r1' });
    db.plans['p-parte1'] = parte1;
    db.active = [{ ...parte1, coach_plan_items: [{ kind: 'corrida' }] }];
    db.plans['p-parte2'] = plano({
      id: 'p-parte2', status: 'proposto', period_start: '2026-11-02', period_end: '2026-11-08', race_id: 'r1', supersedes_plan_id: 'p-fechado',
      coach_plan_items: [{ kind: 'corrida', planned_date: '2026-11-03' }],
    });
    expect(await useAppStore.getState().respondToPlan('p-parte2', true)).toBe(true);
    // Nunca se aceita a parte 2 como bloco à parte: funde-se na parte 1.
    expect(writes.some((w) => w.data?.status === 'aceite')).toBe(false);
    expect(updatesTo('coach_plans').some((w) => w.filters.some(([c, v]) => c === 'id' && v === 'p-parte1'))).toBe(true);
    // Os itens da parte 2 passam para a parte 1 e o contentor da proposta apaga-se.
    expect(updatesTo('coach_plan_items').some((w) => w.data?.plan_id === 'p-parte1')).toBe(true);
    expect(deletes.some((d) => d.table === 'coach_plans' && d.filters.some(([c, v]) => c === 'id' && v === 'p-parte2'))).toBe(true);
  });
});

describe('respondToPlan — um erro a ler o supersedes não se confunde com «já não está aceite»', () => {
  it('devolve false, não procura sobreposição nem aceita nada', async () => {
    db.plans['p-antigo'] = plano({ id: 'p-antigo', race_id: 'r1' });
    db.plans['p-novo'] = plano({ id: 'p-novo', status: 'proposto', race_id: 'r1', supersedes_plan_id: 'p-antigo' });
    failOn = null;
    readFailOn = (table, filters) => table === 'coach_plans' && filters.some(([c, v]) => c === 'id' && v === 'p-antigo');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await useAppStore.getState().respondToPlan('p-novo', true)).toBe(false);
    expect(writes).toHaveLength(0);
  });
});

describe('respondToPlan — uma falha a meio da fusão (caso A) não conta como aceite', () => {
  const montar = () => {
    db.plans['p-antigo'] = plano({ id: 'p-antigo', race_id: 'r1' });
    db.plans['p-novo'] = plano({
      id: 'p-novo', status: 'proposto', period_start: '2026-10-26', period_end: '2026-11-01', race_id: 'r1', supersedes_plan_id: 'p-antigo',
      coach_plan_items: [{ kind: 'corrida', planned_date: '2026-10-28' }],
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  };

  it('falha ao atualizar os limites do plano original: devolve false', async () => {
    montar();
    failOn = (table, data) => table === 'coach_plans' && data && 'period_start' in data;
    expect(await useAppStore.getState().respondToPlan('p-novo', true)).toBe(false);
  });

  it('falha ao mover os itens da proposta: devolve false (a proposta continua pendente)', async () => {
    montar();
    failOn = (table, data) => table === 'coach_plan_items' && data && data.plan_id === 'p-antigo';
    expect(await useAppStore.getState().respondToPlan('p-novo', true)).toBe(false);
    expect(deletes.some((d) => d.table === 'coach_plans')).toBe(false);
  });
});

describe('respondToPlan — sem supersedes, o plano de treino sobreposto é que conta', () => {
  it('um plano só de refeições que venha primeiro na lista não rouba a proposta', async () => {
    db.active = [
      { id: 'p-refeicoes', period_start: '2026-09-01', period_end: '2026-10-04', coach_plan_items: [{ kind: 'descanso' }] },
      { id: 'p-treino', period_start: '2026-09-01', period_end: '2026-10-04', coach_plan_items: treino },
    ];
    db.plans['p-treino'] = plano({ id: 'p-treino', race_id: 'r-longe' });
    db.plans['p-novo'] = plano({ id: 'p-novo', period_start: '2026-09-18', period_end: '2026-09-27', race_id: 'r-perto' });
    expect(await useAppStore.getState().respondToPlan('p-novo', true)).toBe(true);
    // Fechou o de treino (o que tem objetivo), não o de refeições.
    expect(updatesTo('coach_plans')[0].filters).toEqual([['id', 'p-treino']]);
  });
});

describe('respondToPlan — o plano sobreposto é o do mesmo tipo da proposta', () => {
  it('uma proposta só de descanso não se funde no plano de treino', async () => {
    db.active = [
      { id: 'p-treino', period_start: '2026-09-01', period_end: '2026-10-04', coach_plan_items: treino },
      { id: 'p-refeicoes', period_start: '2026-09-01', period_end: '2026-10-04', coach_plan_items: [{ kind: 'descanso' }] },
    ];
    db.plans['p-refeicoes'] = plano({ id: 'p-refeicoes', coach_plan_items: [{ kind: 'descanso' }] });
    db.plans['p-novo'] = plano({ id: 'p-novo', period_start: '2026-09-18', period_end: '2026-09-24', coach_plan_items: [{ kind: 'descanso' }] });
    expect(await useAppStore.getState().respondToPlan('p-novo', true)).toBe(true);
    const tocados = new Set(writes.flatMap((w) => w.filters.filter(([c]) => c === 'id' || c === 'plan_id').map(([, v]) => v)));
    expect(tocados.has('p-treino')).toBe(false);
  });
});

/* O treino já feito não desaparece com o bloco antigo. No ramo `reject`
   (o bloco antigo começa no mesmo dia que o novo) ele ia a "recusado" inteiro;
   no `close` ficava num bloco que acaba antes dele. Em ambos, o plano deixava
   de mostrar que o dia foi cumprido. */
describe('respondToPlan — os treinos já feitos passam para o bloco novo', () => {
  const concluidoHoje = { id: 'feito', plan_id: 'p-antigo', planned_date: '2026-09-18', kind: 'corrida', status: 'concluido' };
  const antigoENovo = (antigo = {}) => {
    db.plans['p-antigo'] = plano({ id: 'p-antigo', race_id: 'r-longe', ...antigo });
    db.plans['p-novo'] = plano({ id: 'p-novo', period_start: '2026-09-18', period_end: '2026-09-27', race_id: 'r-perto', supersedes_plan_id: 'p-antigo' });
  };

  it('no reject, o concluído passa para o plano novo antes de o antigo ser recusado', async () => {
    antigoENovo({ period_start: '2026-09-18' });
    db.items = [concluidoHoje];
    expect(await useAppStore.getState().respondToPlan('p-novo', true)).toBe(true);
    const mover = writes.find((w) => w.data?.plan_id === 'p-novo');
    expect(mover.filters).toEqual([['id', ['feito'], 'in']]);
    const recusa = writes.findIndex((w) => w.data?.status === 'recusado');
    expect(recusa).toBeGreaterThan(-1);
    expect(writes.indexOf(mover)).toBeLessThan(recusa);
  });

  it('no close, também — e só os a partir do primeiro dia do novo', async () => {
    antigoENovo();
    db.items = [concluidoHoje, { id: 'antes', plan_id: 'p-antigo', planned_date: '2026-09-10', kind: 'corrida', status: 'concluido' }];
    expect(await useAppStore.getState().respondToPlan('p-novo', true)).toBe(true);
    // O de dia 10 fica no bloco antigo, que continua a cobrir esse dia.
    expect(writes.find((w) => w.data?.plan_id === 'p-novo').filters).toEqual([['id', ['feito'], 'in']]);
  });

  it('um treino pendente do MESMO tipo no mesmo dia, no plano novo, cancela-se — já está feito', async () => {
    antigoENovo();
    db.items = [concluidoHoje];
    expect(await useAppStore.getState().respondToPlan('p-novo', true)).toBe(true);
    const redundante = writes.find((w) => w.data?.status === 'cancelado' && w.filters.some(([c, v]) => c === 'plan_id' && v === 'p-novo'));
    expect(redundante.filters).toEqual([['plan_id', 'p-novo'], ['status', 'pendente'], ['planned_date', '2026-09-18'], ['kind', 'corrida']]);
  });

  it('sem treinos feitos a mover, nada se mexe nos itens do plano novo', async () => {
    antigoENovo();
    expect(await useAppStore.getState().respondToPlan('p-novo', true)).toBe(true);
    expect(writes.some((w) => w.filters.some(([c, v]) => c === 'plan_id' && v === 'p-novo'))).toBe(false);
    expect(writes.some((w) => w.data?.plan_id === 'p-novo')).toBe(false);
  });

  it('se a mudança falhar, não fecha o antigo nem aceita o novo', async () => {
    antigoENovo();
    db.items = [concluidoHoje];
    failOn = (table, data) => table === 'coach_plan_items' && 'plan_id' in data;
    expect(await useAppStore.getState().respondToPlan('p-novo', true)).toBe(false);
    expect(updatesTo('coach_plans')).toEqual([]);
  });
});

/* Revisão pré-master de 2026-09-18: o que ficava mal depois de um aceite
   falhado a meio, e o dia que conta para o treino redundante. */
describe('respondToPlan — recusar e o dia em que o treino foi feito', () => {
  it('recusar uma proposta devolve os treinos feitos ao bloco de onde vieram, antes de a recusar', async () => {
    db.plans['p-novo'] = plano({ id: 'p-novo', supersedes_plan_id: 'p-antigo' });
    expect(await useAppStore.getState().respondToPlan('p-novo', false)).toBe(true);
    const devolve = writes.findIndex((w) => w.table === 'coach_plan_items' && w.data?.plan_id === 'p-antigo');
    expect(devolve).toBeGreaterThan(-1);
    expect(writes[devolve].filters).toEqual([['plan_id', 'p-novo'], ['status', 'concluido']]);
    const recusa = writes.findIndex((w) => w.table === 'coach_plans' && w.data?.status === 'recusado');
    expect(devolve).toBeLessThan(recusa);
  });

  it('recusar uma proposta sem plano de origem não mexe nos itens', async () => {
    db.plans['p-novo'] = plano({ id: 'p-novo' });
    expect(await useAppStore.getState().respondToPlan('p-novo', false)).toBe(true);
    expect(writes.some((w) => w.table === 'coach_plan_items')).toBe(false);
  });

  it('se a devolução falhar, a proposta não é recusada', async () => {
    db.plans['p-novo'] = plano({ id: 'p-novo', supersedes_plan_id: 'p-antigo' });
    failOn = (table, data) => table === 'coach_plan_items' && 'plan_id' in data;
    expect(await useAppStore.getState().respondToPlan('p-novo', false)).toBe(false);
    expect(writes.some((w) => w.data?.status === 'recusado')).toBe(false);
  });

  it('o treino feito noutro dia cancela o redundante do dia em que foi feito', async () => {
    db.plans['p-antigo'] = plano({ id: 'p-antigo', race_id: 'r-longe' });
    db.plans['p-novo'] = plano({ id: 'p-novo', period_start: '2026-09-18', period_end: '2026-09-27', race_id: 'r-perto', supersedes_plan_id: 'p-antigo' });
    // Planeado para dia 19, feito no dia 18.
    db.items = [{ id: 'cedo', plan_id: 'p-antigo', planned_date: '2026-09-19', actual_date: '2026-09-18', kind: 'corrida', status: 'concluido' }];
    expect(await useAppStore.getState().respondToPlan('p-novo', true)).toBe(true);
    const redundante = writes.find((w) => w.data?.status === 'cancelado' && w.filters.some(([c, v]) => c === 'plan_id' && v === 'p-novo'));
    expect(redundante.filters).toContainEqual(['planned_date', '2026-09-18']);
  });
});

