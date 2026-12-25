import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { mergeSingleMeal } from '@formulas/mealSuggestions.ts';
import { mealsForDay } from '../utils/homeModels';
import { withoutKept } from '../utils/planMeals';
import { idFrom } from './planMealsFlow';

/* respondToPlan — a mesma proposta respondida mais do que uma vez. Em produção,
   aceitar, fechar a folha a meio e aceitar outra vez apagava os treinos novos: o
   primeiro pedido passava-os para o plano, e o segundo, que já tinha lido a
   proposta, apagava-os ao limpar o intervalo.

   Aqui a base simulada guarda estado e cada pedido demora 500 ms: chega à base
   aos 250 e responde aos 500. «Dois aparelhos» são duas cópias do store (cada uma
   com a sua trava) sobre a mesma base. */

const MS = 500;
const db = { plans: [], items: [], races: [], auth: 'u1', log: [], sent: [], fail: null, throwOn: null, late: null };

function rowsOf(table) {
  return { coach_plans: db.plans, coach_plan_items: db.items, race_events: db.races, coach_messages: db.messages }[table] || [];
}

function builder(table) {
  const q = { op: 'select', data: null, filters: [], returning: false, embed: false, one: null };
  const matches = (r) => (!r.user_id || r.user_id === db.auth) && q.filters.every((f) => f(r));
  const apply = () => {
    const call = { table, op: q.op, data: q.data };
    if (db.throwOn?.(call)) throw new Error('rede');
    const failed = db.fail?.(call);
    if (failed === 'antes') return { data: null, error: { message: 'falhou' } };
    const all = rowsOf(table);
    const hit = all.filter(matches);
    if (q.op !== 'select') db.log.push({ ...call, n: hit.length });
    if (q.op === 'upsert') {
      const novas = [q.data].flat().filter((r) => !all.some((x) => x.id === r.id));
      if (table === 'coach_plan_items' && novas.some((r) => !db.plans.some((p) => p.id === r.plan_id))) return { data: null, error: { code: '23503', message: 'plan_id' } };
      all.push(...structuredClone(novas));
    }
    if (q.op === 'update') hit.forEach((r) => Object.assign(r, q.data));
    if (q.op === 'delete') {
      const gone = new Set(hit);
      all.splice(0, all.length, ...all.filter((r) => !gone.has(r)));
      // on delete cascade
      if (table === 'coach_plans') db.items = db.items.filter((i) => ![...gone].some((p) => p.id === i.plan_id));
    }
    // A resposta perdeu-se, mas a base gravou.
    if (failed === 'depois') return { data: null, error: { message: 'sem resposta' } };
    if (q.op !== 'select' && !q.returning) return { data: null, error: null };
    let data = hit.map((r) => ({ ...r, ...(q.embed ? { coach_plan_items: db.items.filter((i) => i.plan_id === r.id && i.user_id === db.auth).map((i) => ({ ...i })) } : {}) }));
    if (q.one) {
      if (q.one === 'single' && data.length !== 1) return { data: null, error: { code: 'PGRST116', message: 'no rows' } };
      data = data[0] ?? null;
    }
    return { data, error: null };
  };
  const send = () => new Promise((resolve, reject) => {
    const call = { table, op: q.op, data: q.data };
    db.sent.push(call);
    setTimeout(() => {
      let res;
      try { res = apply(); } catch (e) { setTimeout(() => reject(e), MS / 2); return; }
      setTimeout(() => resolve(res), MS / 2);
    }, MS / 2 + (db.late?.(call) || 0));
  });
  const where = (f) => { q.filters.push(f); return chain; };
  const chain = {
    select: (cols = '') => { q.embed = String(cols).includes('coach_plan_items('); if (q.op !== 'select') q.returning = true; return chain; },
    update: (data) => { q.op = 'update'; q.data = data; return chain; },
    delete: () => { q.op = 'delete'; return chain; },
    upsert: (data, opts) => { if (!opts?.ignoreDuplicates) throw new Error('upsert'); q.op = 'upsert'; q.data = data; return chain; },
    order: () => chain, range: () => chain, limit: () => chain,
    eq: (c, v) => where((r) => r[c] === v),
    neq: (c, v) => where((r) => r[c] !== v),
    gte: (c, v) => where((r) => r[c] >= v),
    lte: (c, v) => where((r) => r[c] <= v),
    gt: (c, v) => where((r) => r[c] > v),
    lt: (c, v) => where((r) => r[c] < v),
    is: (c, v) => where((r) => (r[c] ?? null) === v),
    in: (c, v) => where((r) => v.includes(r[c])),
    not: (c, op, v) => { if (op !== 'in') throw new Error(op); const out = v.replace(/[()]/g, '').split(','); return where((r) => !out.includes(r[c])); },
    single: () => { q.one = 'single'; return send(); },
    maybeSingle: () => { q.one = 'maybe'; return send(); },
    then: (resolve, reject) => send().then(resolve, reject),
  };
  return chain;
}

vi.mock('../lib/supabase', () => ({
  supabase: { from: (t) => builder(t), auth: { getSession: async () => ({ data: { session: null } }) } },
  invokeEdgeFunctionWithTimeout: vi.fn(),
  logAppEvent: vi.fn(),
}));

/** Um aparelho: uma cópia do store, com a sua trava, e o que já tinha carregado. */
async function aparelho() {
  vi.resetModules();
  const { useAppStore } = await import('./index');
  useAppStore.setState({
    session: { user: { id: 'u1' } }, profile: { id: 'u1' },
    coachPlans: structuredClone(db.plans), coachPlanItems: structuredClone(db.items),
    loadDailySummary: vi.fn().mockResolvedValue(null),
  });
  return { responde: (accept, id = 'novo') => useAppStore.getState().respondToPlan(id, accept), motivo: (accept, id = 'novo') => useAppStore.getState().answerPlan(id, accept), store: useAppStore };
}

const treino = (id, plan_id, planned_date, over = {}) => ({ id, plan_id, user_id: 'u1', planned_date, actual_date: null, kind: 'corrida', status: 'pendente', ...over });
const plano = (id, over) => ({ id, user_id: 'u1', status: 'aceite', period_start: '2026-12-01', period_end: '2027-01-31', summary: null, supersedes_plan_id: null, race_id: 'r1', accepted_at: '2026-12-01T00:00:00Z', ...over });
const NOVOS = ['n1', 'n2', 'n3', 'n4'];

/** Um bloco ativo com treinos antes, dentro e depois do que a proposta cobre. */
function montar({ antigo = {}, novo = {} } = {}) {
  db.plans = [
    plano('antigo', antigo),
    plano('novo', { status: 'proposto', accepted_at: null, period_start: '2026-12-14', period_end: '2026-12-20', supersedes_plan_id: 'antigo', ...novo }),
  ];
  db.items = [
    treino('a-antes', 'antigo', '2026-12-08'),
    treino('a-feito', 'antigo', '2026-12-14', { status: 'concluido', actual_date: '2026-12-14', kind: 'ginasio' }),
    treino('a1', 'antigo', '2026-12-15'), treino('a2', 'antigo', '2026-12-17'),
    treino('a-depois', 'antigo', '2027-01-10'),
    treino('n1', 'novo', '2026-12-14'), treino('n2', 'novo', '2026-12-15'), treino('n3', 'novo', '2026-12-17'), treino('n4', 'novo', '2026-12-20'),
  ];
}
const CASOS = {
  'ajuste (Caso A)': () => montar(),
  'bloco novo': () => montar({ novo: { race_id: 'r2' } }),
  'bloco novo que deixa de ter prova': () => montar({ novo: { race_id: null } }),
  'bloco novo, com o antigo a começar no mesmo dia': () => montar({ antigo: { period_start: '2026-12-14' }, novo: { race_id: 'r2' } }),
};

/** Os treinos por fazer que o atleta vê: num plano aceite, dentro do período. */
const porFazer = () => db.items.filter((i) => i.status === 'pendente' && db.plans.some((p) => p.id === i.plan_id && p.status === 'aceite' && p.period_start <= i.planned_date && p.period_end >= i.planned_date)).map((i) => i.id).sort();
const estado = () => ({ planos: db.plans.map((p) => ({ ...p, accepted_at: !!p.accepted_at })), itens: db.items });
/** Limpar a marca das refeições guardadas é o último passo, já com a proposta aceite: se falhar, fica, e não muda nada. */
const semMarca = (itens) => itens.map((i) => (i.meal_macros?.kept ? { ...i, meal_macros: withoutKept(i.meal_macros) } : i));
/** Dois planos aceites nos mesmos dias: o Início, o resumo e as análises leem só um deles. */
const sobrepostos = () => {
  const ps = db.plans.filter((p) => p.status === 'aceite');
  return ps.some((p, i) => ps.slice(i + 1).some((o) => p.period_start <= o.period_end && p.period_end >= o.period_start));
};
/** Aceite uma vez, e bem: os 4 novos à vista, os velhos do intervalo fora, o feito e o passado intactos. */
function esperaAceite() {
  const vistos = porFazer();
  expect(vistos).toEqual(expect.arrayContaining(NOVOS));
  expect(vistos).not.toContain('a1');
  expect(vistos).not.toContain('a2');
  expect(db.items.find((i) => i.id === 'a-feito')).toMatchObject({ status: 'concluido' });
  expect(db.items.some((i) => i.id === 'a-antes')).toBe(true);
  expect(db.plans.some((p) => p.status === 'proposto')).toBe(false);
  expect(sobrepostos()).toBe(false);
}
/** Corre até ao fim: devolve o que cada promessa deu (ou o erro). */
async function ate(...ps) {
  const all = Promise.allSettled(ps);
  await vi.advanceTimersByTimeAsync(MS * 80);
  return (await all).map((r) => (r.status === 'fulfilled' ? r.value : r.reason));
}
const avanca = (ms) => vi.advanceTimersByTimeAsync(ms);

// O primeiro import do store é lento: fica fora do tempo dos testes.
beforeAll(() => import('./index'), 120000);
beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(db, { messages: [], races: [], auth: 'u1', log: [], sent: [], fail: null, throwOn: null, late: null });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe.each(Object.entries(CASOS))('aceitar duas vezes no mesmo aparelho — %s', (_n, monta) => {
  let sozinho;
  beforeEach(async () => {
    monta();
    const a = await aparelho();
    expect(await ate(a.responde(true))).toEqual([true]);
    esperaAceite();
    sozinho = { log: db.log.map(({ table, op, n }) => ({ table, op, n })), fim: estado() };
    monta();
    db.log = [];
  });

  it.each([['ao mesmo tempo', 0], ['depois de o primeiro ter lido a proposta', MS * 1.5], ['a meio das escritas', MS * 5.5]])('o segundo %s não escreve nada, e acaba com o mesmo resultado', async (_q, atraso) => {
    const a = await aparelho();
    const p1 = a.responde(true);
    await avanca(atraso);
    const p2 = a.responde(true);
    expect(await ate(p1, p2)).toEqual([true, true]);
    esperaAceite();
    // As escritas são as de um aceite só.
    expect(db.log.map(({ table, op, n }) => ({ table, op, n }))).toEqual(sozinho.log);
    expect(estado()).toEqual(sozinho.fim);
  });

  it('o segundo depois de o primeiro acabar, com a folha ainda aberta: não escreve nada e não é uma falha', async () => {
    const a = await aparelho();
    await ate(a.responde(true));
    expect(await ate(a.responde(true))).toEqual([true]);
    expect(estado()).toEqual(sozinho.fim);
    expect(await ate(a.responde(false))).toEqual([false]);
    expect(estado()).toEqual(sozinho.fim);
  });

  it('em dois aparelhos, comece o segundo quando começar, ficam os treinos todos', async () => {
    for (let atraso = 0; atraso <= MS * 18; atraso += MS / 4) {
      monta();
      const a = await aparelho();
      const b = await aparelho();
      const p1 = a.responde(true);
      await avanca(atraso + 1);
      const p2 = b.responde(true);
      const r = await ate(p1, p2);
      try {
        esperaAceite();
        expect(r).toEqual([true, true]);
        expect(b.store.getState().coachPlans.some((p) => p.status === 'proposto')).toBe(false);
      } catch (e) { e.message = `segundo aos ${atraso} ms: ${e.message}`; throw e; }
    }
  });
});

describe('uma escrita que chega atrasada, depois de o outro aparelho já ter acabado', () => {
  /** Só a primeira escrita que `alvo` reconhece demora 8 s a chegar à base. */
  const atrasa = (alvo) => { let ja = false; db.late = (c) => { if (ja || !alvo(c)) return 0; ja = true; return 8000; }; };

  it('o apagar do ajuste não leva os treinos novos', async () => {
    montar();
    const a = await aparelho();
    const b = await aparelho();
    atrasa((c) => c.table === 'coach_plan_items' && c.op === 'delete');
    const p1 = a.responde(true);
    await avanca(MS * 7);
    expect(await ate(p1, b.responde(true))).toEqual([true, true]);
    esperaAceite();
  });

  it('o cancelar do bloco antigo também não, quando o outro os juntou nele', async () => {
    montar({ novo: { race_id: null } });
    const a = await aparelho();
    const b = await aparelho();
    atrasa((c) => c.table === 'coach_plan_items' && c.data?.status === 'cancelado');
    db.items = db.items.filter((i) => i.id !== 'a-feito'); // sem treino feito, o único cancelar é o do bloco
    const p1 = a.responde(true);
    await avanca(MS * 7);
    expect(await ate(p1, b.responde(true))).toEqual([true, true]);
    expect(porFazer()).toEqual(expect.arrayContaining(NOVOS));
  });
});

describe('aceitar e recusar ao mesmo tempo', () => {
  it.each(Object.entries(CASOS))('recusar a meio de aceitar espera, e não desfaz o aceite — %s', async (_n, monta) => {
    monta();
    const a = await aparelho();
    const p1 = a.responde(true);
    await avanca(MS * 3.5);
    const p2 = a.responde(false);
    // A recusa não ficou: é o que se diz a quem a pediu.
    expect(await ate(p1, p2)).toEqual([true, false]);
    esperaAceite();
  });

  it.each(Object.entries(CASOS))('recusar noutro aparelho, em qualquer instante: ou fica o plano antigo ou ficam os treinos novos, nunca nenhum — %s', async (_n, monta) => {
    for (let atraso = 0; atraso <= MS * 14; atraso += MS / 2) {
      monta();
      const a = await aparelho();
      const b = await aparelho();
      const p1 = a.responde(true);
      await avanca(atraso + 1);
      const [aceitou] = await ate(p1, b.responde(false));
      const vistos = porFazer();
      try {
        if (aceitou) expect(vistos).toEqual(expect.arrayContaining(NOVOS));
        else expect(vistos).toEqual(expect.arrayContaining(['a1', 'a2']));
      } catch (e) { e.message = `recusa aos ${atraso} ms: ${e.message}`; throw e; }
    }
  });

  it('aceitar a meio de recusar espera, e o plano fica como estava', async () => {
    montar();
    const antes = db.items.map((i) => i.id);
    const a = await aparelho();
    const p1 = a.responde(false);
    await avanca(MS * 0.5);
    const p2 = a.responde(true);
    expect(await ate(p1, p2)).toEqual([true, false]);
    expect(db.plans.map((p) => [p.id, p.status])).toEqual([['antigo', 'aceite'], ['novo', 'recusado']]);
    expect(db.items.map((i) => i.id)).toEqual(antes);
    expect(porFazer()).toEqual(['a-antes', 'a-depois', 'a1', 'a2']);
  });

  it('se a primeira resposta falhar, a contrária segue', async () => {
    montar();
    const a = await aparelho();
    db.fail = ({ op }) => (op === 'update' ? 'antes' : null);
    const p1 = a.responde(true);
    await avanca(MS * 0.5);
    const p2 = a.responde(false);
    p1.then(() => { db.fail = null; });
    expect(await ate(p1, p2)).toEqual([false, true]);
    expect(db.plans.find((p) => p.id === 'novo').status).toBe('recusado');
    expect(porFazer()).toEqual(['a-antes', 'a-depois', 'a1', 'a2']);
  });
});

describe('a proposta já respondida noutro aparelho', () => {
  it.each(Object.entries(CASOS))('já aceite: aceitar outra vez não mexe em nada, e a app relê o plano — %s', async (_n, monta) => {
    monta();
    const b = await aparelho();
    const a = await aparelho();
    await ate(a.responde(true));
    // Entretanto o atleta fez um dos treinos novos, e a Carol juntou outro.
    Object.assign(db.items.find((i) => i.id === 'n1'), { status: 'concluido', actual_date: '2026-12-14' });
    db.items.push(treino('extra', db.items.find((i) => i.id === 'n2').plan_id, '2026-12-16'));
    const antes = structuredClone(estado());
    expect(await ate(b.responde(true))).toEqual([true]);
    expect(estado()).toEqual(antes);
    expect(b.store.getState().coachPlanItems.some((i) => i.id === 'extra')).toBe(true);
    // Recusar também já não a desfaz.
    expect(await ate(b.responde(false))).toEqual([false]);
    expect(estado()).toEqual(antes);
  });

  it('já recusada: aceitar não a ressuscita', async () => {
    montar();
    const b = await aparelho();
    db.plans.find((p) => p.id === 'novo').status = 'recusado';
    const antes = structuredClone(estado());
    expect(await ate(b.responde(true))).toEqual([false]);
    expect(estado()).toEqual(antes);
    expect(b.store.getState().coachPlans.find((p) => p.id === 'novo').status).toBe('recusado');
  });

  it('recusada depois de o aceite começar, antes de apagar: não apaga nem muda nada', async () => {
    montar();
    const a = await aparelho();
    const p1 = a.responde(true);
    await avanca(MS * 1.1);
    db.plans.find((p) => p.id === 'novo').status = 'recusado';
    const antes = structuredClone(estado());
    expect(await ate(p1)).toEqual([false]);
    expect(estado()).toEqual(antes);
    expect(db.log).toEqual([]);
  });
});

describe('um pedido que falha a meio e se repete', () => {
  it.each(Object.entries(CASOS))('falhe em que escrita falhar, com ou sem a base ter gravado, à segunda acaba bem — %s', async (_n, monta) => {
    monta();
    await ate((await aparelho()).responde(true));
    const escritas = db.log.length;
    expect(escritas).toBeGreaterThan(3);
    for (const modo of ['antes', 'depois', 'exceção']) {
      for (let k = 0; k < escritas; k += 1) {
        monta();
        const a = await aparelho();
        let n = -1;
        const kEsima = ({ op }) => { if (op === 'select') return false; n += 1; return n === k; };
        db.fail = modo === 'exceção' ? null : (c) => (kEsima(c) ? modo : null);
        db.throwOn = modo === 'exceção' ? kEsima : null;
        const [r1] = await ate(a.responde(true));
        db.fail = null; db.throwOn = null;
        try {
          // Só pode dizer que sim se ficou mesmo aceite.
          if (r1 === true) esperaAceite();
          expect(await ate(a.responde(true))).toEqual([true]);
          esperaAceite();
        } catch (e) { e.message = `escrita ${k}, ${modo}: ${e.message}`; throw e; }
      }
    }
  });

  it('uma leitura que falha não conta como aceite, e não escreve nada', async () => {
    for (let k = 0; k < 4; k += 1) {
      montar({ novo: { supersedes_plan_id: k % 2 ? null : 'antigo' } });
      db.log = [];
      const a = await aparelho();
      let n = -1;
      db.fail = ({ op }) => { if (op !== 'select') return null; n += 1; return n === k ? 'antes' : null; };
      const [r] = await ate(a.responde(true));
      db.fail = null;
      expect(r, `leitura ${k}`).toBe(false);
      expect(db.log, `leitura ${k}`).toEqual([]);
      expect(await ate(a.responde(true))).toEqual([true]);
      esperaAceite();
    }
  });

  it('com exceção, os dois pedidos sabem dela e a trava sai', async () => {
    montar();
    const a = await aparelho();
    db.throwOn = ({ op }) => op === 'update';
    const [e1, e2] = await ate(a.responde(true), a.responde(true));
    expect(e1).toBeInstanceOf(Error);
    expect(e2).toBe(e1);
    db.throwOn = null;
    expect(await ate(a.responde(true))).toEqual([true]);
    esperaAceite();
  });

  it('um pedido que nunca responde não prende a proposta para sempre', async () => {
    montar();
    const a = await aparelho();
    const antes = a.store.getState().loadDailySummary;
    const presa = new Promise(() => {});
    a.store.setState({ reloadCoachPlans: () => presa });
    a.responde(true);
    await avanca(MS * 80);
    a.store.setState({ reloadCoachPlans: vi.fn().mockResolvedValue([]), loadDailySummary: antes });
    await avanca(60000);
    expect(await ate(a.responde(true))).toEqual([true]);
    esperaAceite();
  });
});

describe('planAnswering: o que está a correr, para o ecrã', () => {
  const vejo = (a) => a.store.getState().planAnswering;

  it('põe-se com o toque e tira-se com a resposta, já com o plano relido; o segundo toque não lhe mexe', async () => {
    montar();
    const a = await aparelho();
    expect(vejo(a)).toEqual({});
    const mudou = [];
    a.store.subscribe((s, antes) => { if (s.planAnswering !== antes.planAnswering) mudou.push([s.planAnswering, s.coachPlans.some((p) => p.status === 'proposto')]); });
    const p1 = a.motivo(true);
    expect(vejo(a)).toEqual({ novo: true });
    await avanca(MS * 3);
    const p2 = a.motivo(true);
    await ate(p1, p2);
    expect(mudou).toEqual([[{ novo: true }, true], [{}, false]]);
  });

  it('recusar é false, e a contrária que espera toma o lugar quando chega a vez dela', async () => {
    montar();
    const a = await aparelho();
    db.fail = ({ op }) => (op === 'update' ? 'antes' : null);
    const mudou = [];
    a.store.subscribe((s, antes) => { if (s.planAnswering !== antes.planAnswering) mudou.push(s.planAnswering); });
    const p1 = a.motivo(true);
    p1.then(() => { db.fail = null; });
    await ate(p1, a.motivo(false));
    expect(mudou).toEqual([{ novo: true }, {}, { novo: false }, {}]);
  });

  it('duas propostas ao mesmo tempo, uma que falha com exceção: cada uma tira só a sua', async () => {
    montar();
    db.plans.push(plano('outra', { status: 'proposto', accepted_at: null, race_id: null, period_start: '2027-03-01', period_end: '2027-03-07' }));
    db.items.push(treino('o1', 'outra', '2027-03-02'));
    const a = await aparelho();
    db.throwOn = ({ op }) => op === 'update';
    const p1 = a.motivo(true);
    const p2 = a.motivo(false, 'outra');
    expect(vejo(a)).toEqual({ novo: true, outra: false });
    p1.catch(() => { db.throwOn = null; expect(vejo(a)).toEqual({ outra: false }); });
    const [e1, r2] = await ate(p1, p2);
    expect(e1).toBeInstanceOf(Error);
    expect(r2).toEqual({ ok: true, reason: 'recusada' });
    expect(vejo(a)).toEqual({});
  });

  it('sair da conta limpa-o e solta a proposta; o pedido antigo não escreve mais nada, mesmo que ela volte a entrar', async () => {
    montar();
    const a = await aparelho();
    const p1 = a.motivo(true);
    await avanca(MS * 4.1);
    a.store.getState().setSession(null);
    expect(vejo(a)).toEqual({});
    const escritas = db.log.length;
    a.store.setState({ session: { user: { id: 'u1' } }, profile: { id: 'u1' } });
    expect((await ate(p1))[0].ok).toBe(false);
    expect(db.log.length - escritas).toBeLessThanOrEqual(1); // a que já ia a caminho
    expect(await ate(a.motivo(true))).toEqual([{ ok: true, reason: 'aceite' }]);
    esperaAceite();
    expect(vejo(a)).toEqual({});
  });
});

describe('outra conta entra sem a primeira ter saído', () => {
  it('ao carregar os dados dela, o que corria acaba, e o que ela começou fica', async () => {
    montar();
    const a = await aparelho();
    a.store.getState().loadInitialData('u1').catch(() => {});
    a.store.setState({ session: { user: { id: 'u1' } }, profile: { id: 'u1' } });
    const p1 = a.motivo(true);
    await avanca(MS);
    db.auth = 'u2';
    db.plans.push(plano('de-b', { user_id: 'u2', status: 'proposto', race_id: null }));
    a.store.setState({ session: { user: { id: 'u2' } }, profile: { id: 'u2' } });
    a.motivo(false, 'de-b');
    expect(a.store.getState().planAnswering).toEqual({ novo: true, 'de-b': false });
    a.store.getState().loadInitialData('u2').catch(() => {});
    expect(a.store.getState().planAnswering).toEqual({ 'de-b': false });
    expect(await p1).toMatchObject({ ok: false });
  });
});

describe('um pedido que nunca responde (o limite dos 60 s)', () => {
  const DEPOIS = 90000;
  it.each(Object.entries(CASOS))('em que pedido prender, a resposta chega aos 60 s, a trava sai, e o atrasado não estraga nada — %s', async (_n, monta) => {
    monta();
    const conta = await aparelho();
    await ate(conta.responde(true));
    const pedidos = db.sent.length;
    const motivos = new Set();
    for (let k = 0; k < pedidos; k += 1) {
      monta();
      const a = await aparelho();
      // O pedido k só chega à base aos 90 s: muito depois do limite.
      let n = -1;
      db.late = () => { n += 1; return n === k ? DEPOIS : 0; };
      let r = null;
      a.motivo(true).then((x) => { r = x; });
      const repetido = a.motivo(true);
      const marcaAntes = () => !!db.plans.find((p) => p.id === 'novo' && p.status === 'proposto')?.accepted_at;
      await avanca(59900);
      expect(r, `pedido ${k}, antes do limite`).toBeNull();
      expect(a.store.getState().planAnswering).toEqual({ novo: true });
      const marcada = marcaAntes();
      await avanca(200);
      motivos.add(r.reason);
      try {
        if (r.ok) esperaAceite();
        else expect(r).toEqual({ ok: false, reason: marcada ? 'a_meio' : 'falhou' });
        expect(await repetido).toEqual({ ...r, shared: true });
        expect(a.store.getState().planAnswering).toEqual({});
        db.late = null;
        // Metade das vezes repete antes de o atrasado chegar, metade depois.
        if (k % 2) await avanca(DEPOIS);
        expect((await ate(a.motivo(true)))[0].ok).toBe(true);
        if (!(k % 2)) await avanca(DEPOIS);
        esperaAceite();
        expect(a.store.getState().planAnswering).toEqual({});
      } catch (e) { e.message = `pedido ${k}: ${e.message}`; throw e; }
    }
    expect([...motivos].sort()).toEqual(['a_meio', 'aceite', 'falhou']);
  }, 60000);

  it('depois do limite, o pedido preso não continua sozinho: a proposta fica como se disse', async () => {
    montar();
    const a = await aparelho();
    let ja = false;
    db.late = (c) => { if (ja || c.op !== 'select') return 0; ja = true; return DEPOIS; };
    const p = a.motivo(true);
    await avanca(61000);
    expect(await p).toEqual({ ok: false, reason: 'falhou' });
    await avanca(DEPOIS * 2);
    expect(db.log).toEqual([]);
    expect(await ate(a.motivo(false))).toEqual([{ ok: true, reason: 'recusada' }]);
  });

  it('uma recusa presa também acaba, e outra proposta que esperava por ela segue', async () => {
    montar();
    db.plans.push(plano('outra', { status: 'proposto', accepted_at: null, race_id: null, period_start: '2027-03-01', period_end: '2027-03-07' }));
    db.items.push(treino('o1', 'outra', '2027-03-02'));
    const a = await aparelho();
    let ja = false;
    db.late = () => { if (ja) return 0; ja = true; return DEPOIS; };
    const p1 = a.motivo(false);
    const p2 = a.motivo(true, 'outra');
    await avanca(60100);
    expect(await p1).toEqual({ ok: false, reason: 'falhou' });
    expect(a.store.getState().planAnswering).toEqual({ outra: true });
    expect(await ate(p2)).toEqual([{ ok: true, reason: 'aceite' }]);
  });

  it('com o telemóvel bloqueado os temporizadores param: o toque seguinte acaba o que já passou do limite', async () => {
    montar();
    const a = await aparelho();
    db.late = () => DEPOIS * 10;
    const p1 = a.motivo(true);
    vi.setSystemTime(Date.now() + 120000); // o relógio andou, os temporizadores não
    db.late = null;
    const p2 = a.motivo(true);
    expect(await p1).toEqual({ ok: false, reason: 'falhou' });
    // O que acabou não leva a trava do que começou no mesmo instante.
    await avanca(MS);
    expect(a.store.getState().planAnswering).toEqual({ novo: true });
    expect(await ate(p2)).toEqual([{ ok: true, reason: 'aceite' }]);
  });
});

describe('troca de conta a meio', () => {
  it('não apaga nada depois da troca, e a trava sai: de volta à conta, aceita-se bem', async () => {
    for (let atraso = 0; atraso <= MS * 14; atraso += MS / 2) {
      montar();
      db.auth = 'u1';
      const a = await aparelho();
      const p1 = a.responde(true);
      await avanca(atraso + 1);
      const antesDaTroca = db.log.length;
      const pedidos = db.sent.length;
      const jaAceite = !db.plans.some((p) => p.status === 'proposto');
      db.auth = 'u2';
      a.store.setState({ session: { user: { id: 'u2' } }, profile: { id: 'u2' }, coachPlans: [], coachPlanItems: [] });
      const [r] = await ate(p1);
      const depois = db.log.slice(antesDaTroca);
      try {
        if (!jaAceite) expect(r).toBe(false);
        expect(db.sent.slice(pedidos).filter((c) => c.table === 'coach_plan_items' && c.op === 'delete')).toEqual([]);
        // Com a sessão de outra conta, a base não deixa tocar nos treinos de A.
        expect(depois.every((w) => w.n === 0)).toBe(true);
        expect(a.store.getState().coachPlans).toEqual([]);
        // B responde às suas sem esperar por A.
        db.plans.push(plano('de-b', { user_id: 'u2', status: 'proposto', race_id: null }));
        db.items.push(treino('b1', 'de-b', '2026-12-14', { user_id: 'u2' }));
        expect(await ate(a.responde(true, 'de-b'))).toEqual([true]);
        db.auth = 'u1';
        db.plans = db.plans.filter((p) => p.user_id === 'u1');
        a.store.setState({ session: { user: { id: 'u1' } }, profile: { id: 'u1' }, coachPlans: structuredClone(db.plans), coachPlanItems: structuredClone(db.items) });
        if (db.plans.some((p) => p.status === 'proposto')) expect(await ate(a.responde(true))).toEqual([true]);
        esperaAceite();
      } catch (e) { e.message = `troca aos ${atraso} ms: ${e.message}`; throw e; }
    }
  });
});

/* Refeições e treino (2026-12-24): aceitar uma proposta só de refeições apagava os treinos do
   plano, e aceitar um treino por cima de refeições apagava-as e perdia a prova. */
describe('refeições e treino no mesmo plano', () => {
  const dia = (texto) => ({ meal_suggestion: `Almoço: ${texto}\nJantar: ${texto}`, meal_macros: { items: [{ tipo: 'almoco', texto }, { tipo: 'jantar', texto }], kcal: 2000, protein_g: 120, carbs_g: 200, fat_g: 60 } });
  const soJantar = (texto) => ({ meal_suggestion: `Jantar: ${texto}`, meal_macros: { items: [{ tipo: 'jantar', texto }], kcal: null, protein_g: null, carbs_g: null, fat_g: null } });
  const semRefeicao = { meal_suggestion: null, meal_macros: null };
  const velho = '2026-12-10T00:00:00Z';
  const refeicao = (id, plan, d, comida) => treino(id, plan, d, { kind: 'descanso', categories: ['so-refeicoes'], created_at: '2026-12-12T00:00:00Z', ...comida });
  const itemT = (id, d, over) => treino(id, 'T', d, { categories: null, created_at: velho, ...semRefeicao, ...over });
  const planoT = (over) => plano('T', { period_start: '2026-12-14', period_end: '2026-12-20', summary: 'treino', ...over });
  const planoM = (over) => plano('M', { period_start: '2026-12-14', period_end: '2026-12-18', race_id: null, summary: 'Sugestões alimentares do Coach', ...over });
  const POR_RESPONDER = { status: 'proposto', accepted_at: null };
  const treinos = () => [
    itemT('t1', '2026-12-14', dia('arroz')),
    itemT('t2', '2026-12-15', { kind: 'ginasio', categories: ['pernas'], status: 'concluido', actual_date: '2026-12-15' }),
    itemT('t3', '2026-12-16'),
    itemT('t-folga', '2026-12-17', { kind: 'descanso' }),
    itemT('t4', '2026-12-20', dia('massa')),
  ];
  const refeicoes = () => [
    refeicao('m1', 'M', '2026-12-14', soJantar('peixe')),
    refeicao('m2', 'M', '2026-12-15', dia('ovos')),
    refeicao('m3', 'M', '2026-12-16', dia('frango')),
    refeicao('m4', 'M', '2026-12-17', dia('sopa')),
    refeicao('m5', 'M', '2026-12-18', dia('atum')),
  ];
  const poe = (plans, items) => { db.plans = plans; db.items = items; };
  const de = (id) => db.items.find((i) => i.id === id);
  const jantar = (id) => de(id)?.meal_macros?.items.find((m) => m.tipo === 'jantar')?.texto;
  const aceites = () => db.plans.filter((p) => p.status === 'aceite').map((p) => [p.id, p.period_start, p.period_end, p.race_id]);
  /** O que um treino é, sem as refeições. */
  const soTreino = (items) => items.filter((i) => i.id.startsWith('t')).map(({ meal_suggestion: _s, meal_macros: _m, ...i }) => i);

  const CENARIOS = {
    'refeições sobre treino': { id: 'M', monta: () => poe([planoT(), planoM(POR_RESPONDER)], [...treinos(), ...refeicoes()]) },
    'refeições sobre treino, com dias depois da prova': {
      id: 'M', monta: () => poe([planoT(), planoM({ ...POR_RESPONDER, period_end: '2026-12-22' })], [...treinos(), ...refeicoes(), refeicao('m6', 'M', '2026-12-22', dia('bife'))]),
    },
    'refeições sobre treino sem prova, com dias dos dois lados': {
      id: 'M', monta: () => poe([planoT({ race_id: null }), planoM({ ...POR_RESPONDER, period_start: '2026-12-13', period_end: '2026-12-22' })],
        [...treinos(), ...refeicoes(), refeicao('m0', 'M', '2026-12-13', dia('pão')), refeicao('m6', 'M', '2026-12-22', dia('bife'))]),
    },
    'refeições sobre refeições': {
      id: 'N', monta: () => poe([planoM(), planoM({ id: 'N', ...POR_RESPONDER, period_start: '2026-12-16', period_end: '2026-12-19' })],
        [...refeicoes(), refeicao('n1', 'N', '2026-12-16', soJantar('caldo')), refeicao('n2', 'N', '2026-12-19', dia('polvo'))]),
    },
    'treino sobre refeições': { id: 'T', monta: () => poe([planoM(), planoT(POR_RESPONDER)], [...refeicoes(), ...treinos()]) },
    'treino sobre refeições dos dois lados': {
      id: 'T', monta: () => poe([planoM({ period_start: '2026-12-12', period_end: '2026-12-24' }), planoT(POR_RESPONDER)],
        [refeicao('m0', 'M', '2026-12-12', dia('pão')), ...refeicoes(), refeicao('m6', 'M', '2026-12-24', dia('bife')), ...treinos()]),
    },
    'ajuste do treino que chega às refeições': {
      id: 'A', monta: () => poe([planoT({ period_end: '2026-12-16' }), planoM({ period_start: '2026-12-17' }), plano('A', { ...POR_RESPONDER, period_start: '2026-12-16', period_end: '2026-12-20', supersedes_plan_id: 'T' })],
        [...treinos().slice(0, 3), ...refeicoes().slice(3), treino('ta', 'A', '2026-12-16', semRefeicao), treino('tb', 'A', '2026-12-18', semRefeicao)]),
    },
    'bloco novo por cima de treino e de refeições': {
      id: 'B', monta: () => poe([planoT({ period_end: '2026-12-16' }), planoM({ period_start: '2026-12-17' }), plano('B', { ...POR_RESPONDER, race_id: 'r2', period_start: '2026-12-16', period_end: '2026-12-20', supersedes_plan_id: 'T' })],
        [...treinos().slice(0, 3), ...refeicoes().slice(3), treino('tb', 'B', '2026-12-18', semRefeicao)]),
    },
  };
  const responde = async (cenario, accept = true) => ate((await aparelho()).responde(accept, CENARIOS[cenario].id));

  it('refeições sobre treino: nenhum treino muda, as refeições entram nos dias dele, e fica um só plano', async () => {
    CENARIOS['refeições sobre treino'].monta();
    const antes = structuredClone(soTreino(db.items));
    expect(await responde('refeições sobre treino')).toEqual([true]);
    expect(soTreino(db.items)).toEqual(antes);
    expect(aceites()).toEqual([['T', '2026-12-14', '2026-12-20', 'r1']]);
    expect(db.plans).toHaveLength(1);
    expect(db.plans[0].summary).toBe('treino');
    // Um jantar só troca o jantar: o almoço desse dia fica.
    expect(de('t1').meal_macros.items).toEqual([{ tipo: 'almoco', texto: 'arroz' }, { tipo: 'jantar', texto: 'peixe' }]);
    expect(de('t1').meal_suggestion).toBe('Almoço: arroz\nJantar: peixe');
    // Um dia inteiro troca o dia; um treino feito e um descanso marcado também o recebem.
    expect(['t2', 't3', 't-folga', 't4'].map(jantar)).toEqual(['ovos', 'frango', 'sopa', 'massa']);
    // Um dia que o plano não tinha: o item da refeição passa para lá.
    expect(de('m5')).toMatchObject({ plan_id: 'T', kind: 'descanso', categories: ['so-refeicoes'] });
    // Nenhum dia fica com um treino e um item «sem treino» ao lado.
    expect(db.items.map((i) => i.planned_date).length).toBe(new Set(db.items.map((i) => i.planned_date)).size);
  });

  it('o fim ligado à prova não mexe: as refeições depois dela ficam num plano a seguir', async () => {
    CENARIOS['refeições sobre treino, com dias depois da prova'].monta();
    expect(await responde('refeições sobre treino, com dias depois da prova')).toEqual([true]);
    expect(aceites()).toEqual([['T', '2026-12-14', '2026-12-20', 'r1'], ['M', '2026-12-22', '2026-12-22', null]]);
    expect(db.items.filter((i) => i.plan_id === 'M').map((i) => i.id)).toEqual(['m6']);
  });

  it('sem prova, o plano estica só até aos dias precisos', async () => {
    CENARIOS['refeições sobre treino sem prova, com dias dos dois lados'].monta();
    expect(await responde('refeições sobre treino sem prova, com dias dos dois lados')).toEqual([true]);
    expect(aceites()).toEqual([['T', '2026-12-13', '2026-12-22', null]]);
  });

  it('refeições sobre refeições: só mudam os dias que a proposta traz', async () => {
    CENARIOS['refeições sobre refeições'].monta();
    expect(await responde('refeições sobre refeições')).toEqual([true]);
    expect(aceites()).toEqual([['M', '2026-12-14', '2026-12-19', null]]);
    expect(de('m3').meal_macros.items).toEqual([{ tipo: 'almoco', texto: 'frango' }, { tipo: 'jantar', texto: 'caldo' }]);
    expect(['m1', 'm2', 'm4', 'm5', 'n2'].map(jantar)).toEqual(['peixe', 'ovos', 'sopa', 'atum', 'polvo']);
  });

  it('treino sobre refeições: entra com a prova e os limites dele, e as refeições ficam onde ele não traz nenhuma', async () => {
    CENARIOS['treino sobre refeições'].monta();
    const antes = structuredClone(soTreino(db.items));
    expect(await responde('treino sobre refeições')).toEqual([true]);
    expect(soTreino(db.items)).toEqual(antes);
    expect(aceites()).toEqual([['T', '2026-12-14', '2026-12-20', 'r1']]);
    expect(['t1', 't2', 't3', 't-folga', 'm5', 't4'].map(jantar)).toEqual(['arroz', 'ovos', 'frango', 'sopa', 'atum', 'massa']);
    expect(de('m5').plan_id).toBe('T');
  });

  it('treino sobre refeições dos dois lados: as de antes ficam no plano delas, as de depois noutro, e o treino não recua', async () => {
    CENARIOS['treino sobre refeições dos dois lados'].monta();
    expect(await responde('treino sobre refeições dos dois lados')).toEqual([true]);
    const depois = idFrom('M', 'T');
    expect(aceites()).toEqual([['M', '2026-12-12', '2026-12-12', null], ['T', '2026-12-14', '2026-12-20', 'r1'], [depois, '2026-12-24', '2026-12-24', null]]);
    expect(de('m0').plan_id).toBe('M');
    expect(de('m6').plan_id).toBe(depois);
    expect(db.plans.at(-1).summary).toBe('Sugestões alimentares do Coach');
  });

  it.each(['ajuste do treino que chega às refeições', 'bloco novo por cima de treino e de refeições'])('%s: as refeições entram, e não ficam dois planos no mesmo dia', async (nome) => {
    CENARIOS[nome].monta();
    expect(await responde(nome)).toEqual([true]);
    expect(sobrepostos()).toBe(false);
    expect(db.plans.some((p) => p.id === 'M')).toBe(false);
    expect(jantar('tb')).toBe('atum');
    expect(jantar('m4')).toBe('sopa');
  });

  it('com o plano a esticar até à prova, as refeições até lá entram nele', async () => {
    db.races = [{ id: 'r1', user_id: 'u1', date: '2026-12-26' }];
    CENARIOS['treino sobre refeições dos dois lados'].monta();
    expect(await responde('treino sobre refeições dos dois lados')).toEqual([true]);
    expect(aceites()).toEqual([['M', '2026-12-12', '2026-12-12', null], ['T', '2026-12-14', '2026-12-26', 'r1']]);
    expect(de('m6').plan_id).toBe('T');
  });

  it('só faltou apagar a proposta, já vazia: repetir acaba-a, e o plano de treino não fica com o resumo das refeições', async () => {
    poe([planoT(), planoM(POR_RESPONDER)], [itemT('t4', '2026-12-20'), refeicao('m1', 'M', '2026-12-14', dia('peixe')), refeicao('m5', 'M', '2026-12-18', dia('atum'))]);
    const a = await aparelho();
    db.fail = (c) => (c.op === 'delete' && c.table === 'coach_plans' ? 'antes' : null);
    expect(await ate(a.motivo(true, 'M'))).toEqual([{ ok: false, reason: 'a_meio' }]);
    db.fail = null;
    expect(await ate(a.motivo(true, 'M'))).toEqual([{ ok: true, reason: 'aceite' }]);
    expect(db.plans.map((p) => [p.id, p.summary])).toEqual([['T', 'treino']]);
  });

  it('um ajuste que falhou depois de juntar refeições não apaga, à segunda, treinos para lá dos dias dele', async () => {
    poe([planoT(), planoM({ period_start: '2026-12-19', period_end: '2026-12-19' }), plano('A', { ...POR_RESPONDER, period_start: '2026-12-14', period_end: '2026-12-20', supersedes_plan_id: 'T' })],
      [itemT('t1', '2026-12-14'), itemT('t3', '2026-12-17'), itemT('t4', '2026-12-20'), refeicao('m1', 'M', '2026-12-19', dia('atum')), treino('ta', 'A', '2026-12-14', semRefeicao)]);
    const a = await aparelho();
    db.fail = (c) => (c.data?.plan_id === 'T' ? 'antes' : null);
    expect(await ate(a.motivo(true, 'A'))).toEqual([{ ok: false, reason: 'a_meio' }]);
    db.fail = null;
    expect(await ate(a.motivo(true, 'A'))).toEqual([{ ok: true, reason: 'aceite' }]);
    expect(porFazer()).toEqual(['m1', 't3', 't4', 'ta']);
  });

  it('um pedido atrasado não encolhe um plano que entretanto esticou mais', async () => {
    CENARIOS['refeições sobre treino sem prova, com dias dos dois lados'].monta();
    db.late = (c) => {
      if (c.data?.period_start) db.plans[0].period_start = '2026-12-01';
      if (c.data?.period_end) db.plans[0].period_end = '2026-12-31';
      return 0;
    };
    expect(await responde('refeições sobre treino sem prova, com dias dos dois lados')).toEqual([true]);
    expect(aceites()).toEqual([['T', '2026-12-01', '2026-12-31', null]]);
  });

  it('as duas propostas ao mesmo tempo no mesmo aparelho, por qualquer ordem: um só plano, com tudo', async () => {
    for (const ordem of [['T', 'M'], ['M', 'T']]) {
      poe([planoT(POR_RESPONDER), planoM(POR_RESPONDER)], [...treinos(), ...refeicoes()]);
      const a = await aparelho();
      expect(await ate(...ordem.map((id) => a.responde(true, id)))).toEqual([true, true]);
      expect(aceites()).toEqual([['T', '2026-12-14', '2026-12-20', 'r1']]);
      expect(soTreino(db.items).map((i) => i.id)).toEqual(['t1', 't2', 't3', 't-folga', 't4']);
      expect(['t2', 't3', 't-folga', 'm5'].map(jantar)).toEqual(['ovos', 'frango', 'sopa', 'atum']);
    }
  });

  describe.each(Object.keys(CENARIOS))('%s', (nome) => {
    let fim; let escritas; let feitosAntes;
    const semOrdem = () => { const e = estado(); return { planos: [...e.planos].sort((x, y) => x.id.localeCompare(y.id)), itens: semMarca(structuredClone(e.itens)).sort((x, y) => x.id.localeCompare(y.id)) }; };
    beforeEach(async () => {
      CENARIOS[nome].monta(); db.log = [];
      expect(await responde(nome)).toEqual([true]);
      expect(sobrepostos()).toBe(false);
      fim = semOrdem(); escritas = db.log.length;
      feitosAntes = db.items.filter((i) => i.status === 'concluido').map((i) => i.id);
    });

    it('falhe onde falhar, repetir acaba igual; recusar a meio não segue, nem com a página recarregada', async () => {
      for (const modo of ['antes', 'depois', 'exceção']) {
        for (let k = 0; k < escritas; k += 1) {
          CENARIOS[nome].monta();
          const antes = semOrdem();
          let n = -1;
          const kEsima = ({ op }) => { if (op === 'select') return false; n += 1; return n === k; };
          db.fail = modo === 'exceção' ? null : (c) => (kEsima(c) ? modo : null);
          db.throwOn = modo === 'exceção' ? kEsima : null;
          const a = await aparelho();
          const [r1] = await ate(a.responde(true, CENARIOS[nome].id));
          db.fail = null; db.throwOn = null;
          try {
            const mexido = JSON.stringify(semOrdem().itens) !== JSON.stringify(antes.itens);
            // Recarregou a página. Se a base já tinha apagado a proposta, só a folha aberta a pode repetir.
            const b = db.plans.some((p) => p.id === CENARIOS[nome].id) ? await aparelho() : a;
            if (r1 !== true && mexido && db.plans.some((p) => p.id === CENARIOS[nome].id && p.status === 'proposto')) {
              const aMeio = semOrdem();
              expect(await ate(b.motivo(false, CENARIOS[nome].id))).toEqual([{ ok: false, reason: 'a_meio' }]);
              expect(semOrdem()).toEqual(aMeio);
            }
            expect(await ate(b.responde(true, CENARIOS[nome].id))).toEqual([true]);
            expect(semOrdem()).toEqual(fim);
          } catch (e) { e.message = `escrita ${k}, ${modo}: ${e.message}`; throw e; }
        }
      }
    });

    it('em dois aparelhos, comece o segundo quando começar, acaba igual', async () => {
      for (let atraso = 0; atraso <= MS * (escritas + 12); atraso += MS / 2) {
        CENARIOS[nome].monta();
        const [a, b] = [await aparelho(), await aparelho()];
        const p1 = a.responde(true, CENARIOS[nome].id);
        await avanca(atraso + 1);
        const r = await ate(p1, b.responde(true, CENARIOS[nome].id));
        try {
          expect(r).toEqual([true, true]);
          expect(semOrdem()).toEqual(fim);
        } catch (e) { e.message = `segundo aos ${atraso} ms: ${e.message}`; throw e; }
      }
      expect(feitosAntes).toEqual(expect.arrayContaining(db.items.filter((i) => i.status === 'concluido').map((i) => i.id)));
    });
  });
});

describe('o motivo da resposta (answerPlan)', () => {
  const muda = (over) => Object.assign(db.plans.find((p) => p.id === 'novo'), over);

  it('aceite, recusada e já respondida: diz o que ficou, e `ok` se foi o que se pediu', async () => {
    montar();
    let a = await aparelho();
    expect(await ate(a.motivo(true))).toEqual([{ ok: true, reason: 'aceite' }]);
    // Já estava aceite: a mesma resposta, com a marca que o distingue de um aceite feito agora.
    expect(await ate(a.motivo(true))).toEqual([{ ok: true, reason: 'aceite', already: true }]);
    expect(await ate(a.motivo(false))).toEqual([{ ok: false, reason: 'aceite', already: true }]);
    montar();
    a = await aparelho();
    expect(await ate(a.motivo(false))).toEqual([{ ok: true, reason: 'recusada' }]);
    expect(await ate(a.motivo(true))).toEqual([{ ok: false, reason: 'recusada', already: true }]);
    expect(await ate(a.motivo(false))).toEqual([{ ok: true, reason: 'recusada', already: true }]);
  });

  it('recusar o que já estava recusado noutro aparelho: leva a marca, também se chegar a meio', async () => {
    montar();
    const [a, b] = [await aparelho(), await aparelho()];
    expect(await ate(b.motivo(false))).toEqual([{ ok: true, reason: 'recusada' }]);
    expect(await ate(a.motivo(false))).toEqual([{ ok: true, reason: 'recusada', already: true }]);
    // Os dois leem-na por responder: só um a recusa.
    montar();
    const juntos = await ate(a.motivo(false), b.motivo(false));
    expect(juntos.every((r) => r.ok && r.reason === 'recusada')).toBe(true);
    expect(juntos.filter((r) => !r.already)).toHaveLength(1);
  });

  it('gravou e a resposta perdeu-se: a repetição não leva a marca, e a seguinte sim', async () => {
    for (const [accept, ultima, reason] of [[false, (c) => c.data?.status === 'recusado', 'recusada'], [true, (c) => c.op === 'delete' && c.table === 'coach_plans', 'aceite']]) {
      montar();
      const [a, b] = [await aparelho(), await aparelho()];
      db.fail = (c) => (ultima(c) ? 'depois' : null);
      expect((await ate(a.motivo(accept)))[0].ok).toBe(false);
      db.fail = null;
      expect(await ate(b.motivo(accept))).toEqual([{ ok: true, reason, already: true }]);
      // A contrária não a gasta. De dois toques seguidos, só um a diz.
      expect(await ate(a.motivo(!accept))).toEqual([{ ok: false, reason, already: true }]);
      expect(await ate(a.motivo(accept), a.motivo(accept))).toEqual([{ ok: true, reason }, { ok: true, reason, shared: true }]);
      expect(await ate(a.motivo(accept))).toEqual([{ ok: true, reason, already: true }]);
    }
  });

  it('a última escrita só chega depois dos 60 s: a repetição não leva a marca', async () => {
    montar();
    const a = await aparelho();
    db.late = (c) => (c.data?.status === 'recusado' ? 90000 : 0);
    const p = a.motivo(false);
    await avanca(61000);
    expect(await p).toEqual({ ok: false, reason: 'falhou' });
    await avanca(60000);
    db.late = null;
    expect(await ate(a.motivo(false))).toEqual([{ ok: true, reason: 'recusada' }]);
  });

  it('um pedido que rebenta também conta como perdido; outra conta não herda nada', async () => {
    for (const troca of [false, true]) {
      montar();
      const [a, b] = [await aparelho(), await aparelho()];
      db.throwOn = (c) => c.data?.status === 'recusado';
      expect((await ate(a.motivo(false)))[0]).toBeInstanceOf(Error);
      db.throwOn = null;
      await ate(b.motivo(false));
      if (troca) {
        a.store.getState().setSession(null);
        a.store.setState({ session: { user: { id: 'u1' } }, profile: { id: 'u1' } });
      }
      expect(await ate(a.motivo(false))).toEqual([{ ok: true, reason: 'recusada', ...(troca ? { already: true } : {}) }]);
    }
  });

  it('falhou antes de enviar a resposta: se outro aparelho responder, a marca vem na mesma', async () => {
    for (const [accept, op, reason] of [[false, 'select', 'recusada'], [true, 'select', 'aceite'], [true, 'update', 'aceite']]) for (const como of ['fail', 'throwOn']) {
      montar();
      const [a, b] = [await aparelho(), await aparelho()];
      db[como] = (c) => (c.op === op ? 'antes' : null);
      const [r] = await ate(a.motivo(accept));
      expect(r instanceof Error || !r.ok).toBe(true);
      db[como] = null;
      expect(await ate(b.motivo(accept))).toEqual([{ ok: true, reason }]);
      expect(await ate(a.motivo(accept)), `${accept} ${op} ${como}`).toEqual([{ ok: true, reason, already: true }]);
    }
  });

  it('cada maneira de aceitar: se só a última escrita se perder, a repetição não leva a marca', async () => {
    const porResponder = { status: 'proposto', accepted_at: null };
    const bloco = () => plano('N', { ...porResponder, period_start: '2026-12-15', period_end: '2026-12-17', race_id: null });
    const ref = (...dias) => [plano('M', { ...porResponder, period_start: dias[0], period_end: dias.at(-1), race_id: null, summary: 'Sugestões alimentares do Coach' }),
      dias.map((d) => ({ ...treino(`m${d}`, 'M', d), kind: 'descanso', categories: ['so-refeicoes'], meal_suggestion: 'Jantar: sopa', meal_macros: null }))];
    const [dentro, refDentro] = ref('2026-12-12');
    const [fora, refFora] = ref('2026-12-20', '2026-12-23');
    const prova = [{ id: 'r1', user_id: 'u1', date: '2026-12-22' }];
    const A = plano('A', { period_start: '2026-12-10', period_end: '2026-12-22' });
    const casos = {
      'sem nada por baixo': ['N', [bloco()], [treino('n1', 'N', '2026-12-15')]],
      'bloco novo': ['N', [A, bloco()], [treino('a1', 'A', '2026-12-10'), treino('n1', 'N', '2026-12-15')]],
      'refeições num plano': ['M', [A, dentro], [treino('a1', 'A', '2026-12-10'), ...refDentro]],
      'refeições até depois da prova': ['M', [A, fora], [treino('a1', 'A', '2026-12-10'), ...refFora]],
    };
    for (const [nome, [id, plans, items]] of Object.entries(casos)) {
      const poe = () => { db.plans = structuredClone(plans); db.items = structuredClone(items); db.races = structuredClone(prova); };
      const ultima = (c) => c.table === 'coach_plans' && (c.op === 'delete' || c.data?.status === 'aceite');
      poe();
      const a = await aparelho();
      db.fail = (c) => (ultima(c) ? 'depois' : null);
      expect((await ate(a.motivo(true, id)))[0].ok, nome).toBe(false);
      db.fail = null;
      expect(await ate(a.motivo(true, id)), nome).toEqual([{ ok: true, reason: 'aceite' }]);
      expect(await ate(a.motivo(true, id)), nome).toEqual([{ ok: true, reason: 'aceite', already: true }]);
    }
    // Outro aparelho juntou as refeições e falhou só a apagar a proposta: quem a apaga é que a aceita.
    [db.plans, db.items, db.races] = structuredClone([[A, dentro], [treino('a1', 'A', '2026-12-10'), ...refDentro], prova]);
    const [x, y] = [await aparelho(), await aparelho()];
    for (const [aparelhoDele, modo] of [[x, 'antes'], [y, 'depois']]) {
      db.fail = (c) => (c.op === 'delete' && c.table === 'coach_plans' ? modo : null);
      expect((await ate(aparelhoDele.motivo(true, 'M')))[0].ok, modo).toBe(false);
    }
    db.fail = null;
    expect(await ate(y.motivo(true, 'M'))).toEqual([{ ok: true, reason: 'aceite' }]);
  });

  it('a contrária que esperou ouve o que ficou', async () => {
    montar();
    const a = await aparelho();
    expect(await ate(a.motivo(true), a.motivo(false))).toEqual([{ ok: true, reason: 'aceite' }, { ok: false, reason: 'aceite', already: true, shared: true }]);
    montar();
    expect(await ate(a.motivo(false), a.motivo(true))).toEqual([{ ok: true, reason: 'recusada' }, { ok: false, reason: 'recusada', already: true, shared: true }]);
  });

  it('dois toques seguidos partilham o mesmo aceite: só o segundo sabe que a resposta é de outro pedido', async () => {
    montar();
    const a = await aparelho();
    expect(await ate(a.motivo(true), a.motivo(true), a.motivo(true))).toEqual([{ ok: true, reason: 'aceite' }, { ok: true, reason: 'aceite', shared: true }, { ok: true, reason: 'aceite', shared: true }]);
    montar();
    expect(await ate(a.motivo(false), a.motivo(false))).toEqual([{ ok: true, reason: 'recusada' }, { ok: true, reason: 'recusada', shared: true }]);
  });

  it('a contrária que esperou por uma que falhou responde por si: não é partilhada', async () => {
    montar();
    const a = await aparelho();
    db.fail = ({ op }) => (op === 'update' ? 'antes' : null);
    const p1 = a.motivo(true);
    p1.then(() => { db.fail = null; });
    expect(await ate(p1, a.motivo(false))).toEqual([{ ok: false, reason: 'falhou' }, { ok: true, reason: 'recusada' }]);
  });

  it('falhou sem mexer em nada: a proposta continua à espera, e recusar segue', async () => {
    montar();
    const a = await aparelho();
    db.fail = ({ op }) => (op === 'select' ? null : 'antes');
    expect(await ate(a.motivo(true))).toEqual([{ ok: false, reason: 'falhou' }]);
    expect(await ate(a.motivo(false))).toEqual([{ ok: false, reason: 'falhou' }]);
    db.fail = null;
    expect(await ate(a.motivo(false))).toEqual([{ ok: true, reason: 'recusada' }]);
  });

  it('aceite noutro aparelho e ajustada depois: é aceite, não uma falha', async () => {
    montar();
    const [a, b] = [await aparelho(), await aparelho()];
    await ate(b.responde(true));
    db.items = db.items.filter((i) => !NOVOS.includes(i.id));
    expect(await ate(a.motivo(true))).toEqual([{ ok: true, reason: 'aceite', already: true }]);
  });

  it('trocada por outra proposta da Carol: já não está ativa', async () => {
    montar();
    const a = await aparelho();
    muda({ status: 'recusado' });
    expect(await ate(a.motivo(true))).toEqual([{ ok: false, reason: 'recusada', already: true }]);
  });
});

describe('recusar depois de um aceite que falhou a meio', () => {
  it.each(Object.entries(CASOS))('falhe onde falhar, o atleta nunca fica sem os treinos velhos e sem os novos — %s', async (_n, monta) => {
    monta(); db.log = [];
    await ate((await aparelho()).responde(true));
    const escritas = db.log.length;
    let parou = 0;
    for (const modo of ['antes', 'depois']) for (const espera of [false, true]) for (let k = 0; k < escritas; k += 1) {
      monta();
      const a = await aparelho();
      let n = -1;
      db.fail = ({ op }) => { if (op === 'select') return null; n += 1; return n === k ? modo : null; };
      let r1; let recusa; let antesDaRecusa;
      if (espera) {
        // A recusa que esperava pelo aceite.
        const p1 = a.motivo(true).then((r) => { antesDaRecusa = db.log.length; return r; });
        [r1, recusa] = await ate(p1, a.motivo(false));
      } else {
        [r1] = await ate(a.motivo(true));
        antesDaRecusa = db.log.length;
        // Recarregou a página, ou abriu noutro aparelho.
        if (!db.plans.some((p) => p.id === 'novo')) continue; // já não há proposta para recusar
        [recusa] = await ate((await aparelho()).motivo(false));
      }
      db.fail = null;
      try {
        if (recusa.reason === 'a_meio') {
          parou += 1;
          expect(db.plans.find((p) => p.id === 'novo').status).toBe('proposto');
          // A recusa não escreveu nada: o treino feito que já tinha mudado de plano fica onde está.
          expect(db.log.length).toBe(antesDaRecusa);
          expect(await ate((await aparelho()).motivo(true))).toEqual([{ ok: true, reason: 'aceite' }]);
          esperaAceite();
        } else if (recusa.ok) {
          expect(porFazer()).toEqual(expect.arrayContaining(['a1', 'a2']));
        } else {
          expect(recusa.reason).toBe('aceite');
          esperaAceite();
        }
        if (!r1.ok) expect(['falhou', 'a_meio']).toContain(r1.reason);
      } catch (e) { e.message = `escrita ${k}, ${modo}, ${espera ? 'à espera' : 'recarregada'}: ${e.message}`; throw e; }
    }
    expect(parou).toBeGreaterThan(0);
  });

  it('o aceite começou entre a leitura e a escrita da recusa: a recusa não passa', async () => {
    montar();
    const a = await aparelho();
    const p = a.motivo(false);
    await avanca(MS * 1.1);
    db.plans.find((x) => x.id === 'novo').accepted_at = '2026-12-14T09:00:00Z';
    expect(await ate(p)).toEqual([{ ok: false, reason: 'a_meio' }]);
    expect(db.plans.find((x) => x.id === 'novo').status).toBe('proposto');
  });
});

describe('sem plano por baixo, planos cobertos, partes e provas', () => {
  const sozinha = (over) => {
    db.plans = [plano('novo', { status: 'proposto', accepted_at: null, period_start: '2026-12-14', period_end: '2026-12-20', ...over })];
    db.items = NOVOS.map((id, i) => treino(id, 'novo', `2026-12-1${4 + i}`));
  };
  const novo = () => db.plans.find((p) => p.id === 'novo');

  it('sem plano nenhum por baixo: aceita, e em dois aparelhos também', async () => {
    for (let atraso = 0; atraso <= MS * 10; atraso += MS / 2) {
      sozinha();
      const [a, b] = [await aparelho(), await aparelho()];
      const p1 = a.motivo(true);
      await avanca(atraso + 1);
      const respostas = await ate(p1, b.motivo(true));
      respostas.forEach((r) => expect(r, `${atraso}`).toMatchObject({ ok: true, reason: 'aceite' }));
      // Um dos dois aceitou-a mesmo; ao outro, quando já a encontrou aceite, diz-se isso.
      expect(respostas.some((r) => !r.already), `${atraso}`).toBe(true);
      expect(db.plans.map((p) => [p.id, p.status])).toEqual([['novo', 'aceite']]);
      expect(porFazer()).toEqual(NOVOS);
    }
  });

  it('sem plano por baixo, recusada noutro aparelho a meio: o aceite não a ressuscita', async () => {
    let recusadas = 0;
    for (let atraso = 0; atraso <= MS * 6; atraso += MS / 4) {
      sozinha();
      const a = await aparelho();
      const p1 = a.motivo(true);
      await avanca(atraso + 1);
      const foi = novo().status === 'proposto';
      if (foi) { novo().status = 'recusado'; recusadas += 1; }
      const [r] = await ate(p1);
      expect(novo().status, `${atraso}`).toBe(foi ? 'recusado' : 'aceite');
      expect(r.reason, `${atraso}`).toBe(foi ? 'recusada' : 'aceite');
    }
    expect(recusadas).toBeGreaterThan(3);
  });

  it('dois treinos já aceites sem prova por cima da proposta com prova: nenhum plano aceite fica sobreposto', async () => {
    sozinha();
    db.plans.push(plano('x', { race_id: null, period_start: '2026-12-13', period_end: '2026-12-15' }), plano('y', { race_id: null, period_start: '2026-12-17', period_end: '2026-12-18' }));
    db.items.push(treino('x1', 'x', '2026-12-15'), treino('y1', 'y', '2026-12-17'));
    expect(await ate((await aparelho()).responde(true))).toEqual([true]);
    expect(porFazer()).toEqual(expect.arrayContaining(NOVOS));
  });

  it('um plano coberto que aparece a meio: se recusá-lo falhar, com erro ou com exceção, a proposta não fica aceite', async () => {
    for (const modo of ['antes', 'exceção']) {
      sozinha();
      const a = await aparelho();
      let leituras = 0;
      const recusaX = (c) => c.data?.status === 'recusado';
      db.fail = (c) => {
        // Outro aparelho aceita um plano entre as duas leituras.
        if (c.op === 'select' && c.table === 'coach_plans' && (leituras += 1) === 3) { db.plans.push(plano('x', { race_id: null, period_start: '2026-12-15', period_end: '2026-12-16' })); db.items.push(treino('x1', 'x', '2026-12-15')); }
        return modo === 'antes' && recusaX(c) ? 'antes' : null;
      };
      db.throwOn = modo === 'exceção' ? recusaX : null;
      const [r] = await ate(a.motivo(true));
      if (modo === 'antes') expect(r).toEqual({ ok: false, reason: 'a_meio' });
      else expect(r).toBeInstanceOf(Error);
      expect(db.plans.map((p) => [p.id, p.status])).toEqual([['novo', 'proposto'], ['x', 'aceite']]);
      db.fail = null; db.throwOn = null;
      expect(await ate(a.motivo(true))).toEqual([{ ok: true, reason: 'aceite' }]);
      expect(sobrepostos()).toBe(false);
      expect(porFazer()).toEqual(expect.arrayContaining(NOVOS));
    }
  });

  it('um plano em partes, com a segunda a seguir: um só bloco, com os treinos das duas, mesmo com uma falha pelo meio', async () => {
    const monta = () => {
      montar({ novo: { race_id: 'r2' } });
      db.races = [{ id: 'r2', user_id: 'u1', date: '2027-01-20' }];
      db.plans.push(plano('parte2', { status: 'proposto', accepted_at: null, race_id: 'r2', period_start: '2026-12-21', period_end: '2027-01-20' }));
      db.items.push(treino('p1', 'parte2', '2026-12-22'), treino('p2', 'parte2', '2027-01-20'));
    };
    const espera = () => {
      expect(db.plans.filter((p) => p.status === 'aceite').map((p) => [p.id, p.period_start, p.period_end])).toEqual([['antigo', '2026-12-01', '2026-12-13'], ['novo', '2026-12-14', '2027-01-20']]);
      expect(porFazer()).toEqual(['a-antes', ...NOVOS, 'p1', 'p2']);
    };
    monta(); db.log = [];
    let a = await aparelho();
    expect(await ate(a.responde(true), a.responde(true, 'parte2'))).toEqual([true, true]);
    espera();
    const escritas = db.log.length;
    for (let k = 0; k < escritas; k += 1) {
      monta();
      a = await aparelho();
      let n = -1;
      db.fail = ({ op }) => { if (op === 'select') return null; n += 1; return n === k ? 'antes' : null; };
      // A Coach pára na primeira que falha.
      const [ok] = await ate(a.responde(true));
      if (ok) await ate(a.responde(true, 'parte2'));
      db.fail = null;
      try {
        for (const id of ['novo', 'parte2']) {
          if (db.plans.some((p) => p.id === id && p.status === 'proposto')) expect(await ate(a.responde(true, id))).toEqual([true]);
        }
        expect(porFazer()).toEqual(['a-antes', ...NOVOS, 'p1', 'p2']);
        expect(sobrepostos()).toBe(false);
      } catch (e) { e.message = `escrita ${k}: ${e.message}`; throw e; }
    }
  });

  it.each(Object.entries(CASOS))('com a data da prova na base, falhe o que falhar, repetir estica o plano até ela — %s', async (_n, monta) => {
    const provas = () => { db.races = [{ id: 'r1', user_id: 'u1', date: '2027-02-10' }, { id: 'r2', user_id: 'u1', date: '2027-01-20' }]; };
    provas(); monta(); db.log = [];
    await ate((await aparelho()).responde(true));
    const fim = structuredClone(estado());
    const escritas = db.log.length;
    for (let k = 0; k < escritas; k += 1) {
      monta();
      let n = -1;
      db.fail = ({ op }) => { if (op === 'select') return null; n += 1; return n === k ? 'depois' : null; };
      const a = await aparelho();
      await ate(a.responde(true));
      db.fail = null;
      expect(await ate(a.responde(true)), `escrita ${k}`).toEqual([true]);
      expect(estado().planos, `escrita ${k}`).toEqual(fim.planos);
    }
  });

  it('o aceite do bloco novo perdeu a resposta: já chega até à prova', async () => {
    sozinha();
    db.races = [{ id: 'r1', user_id: 'u1', date: '2027-02-10' }];
    const a = await aparelho();
    db.fail = (c) => (c.data?.status === 'aceite' ? 'depois' : null);
    expect(await ate(a.responde(true))).toEqual([false]);
    expect(novo().period_end).toBe('2027-02-10');
    db.fail = null;
    expect(await ate(a.responde(true))).toEqual([true]);
    expect(novo().period_end).toBe('2027-02-10');
  });

  it('bloco novo: se a proposta desaparecer mesmo antes do aceite, não diz que aceitou sem reler', async () => {
    CASOS['bloco novo']();
    const a = await aparelho();
    db.late = (c) => {
      if (c.data?.status === 'aceite') db.plans.find((p) => p.id === 'novo').id = 'outro';
      return 0;
    };
    const reler = vi.spyOn(a.store.getState(), 'reloadCoachPlans');
    a.store.setState({ reloadCoachPlans: reler });
    const [r] = await ate(a.motivo(true));
    // Foi perguntar o que ficou.
    expect(r).toEqual({ ok: true, reason: 'aceite', already: true });
  });
});

/* Aceitar uma coisa nunca apaga outra que ele já tinha aceite, a não ser a que ela substitui: um
   treino substitui os treinos desses dias, e uma refeição a do mesmo tipo no mesmo dia. */
describe('nada do que já estava aceite se perde', () => {
  const NOMES = { 'pequeno-almoco': 'Pequeno-almoço', almoco: 'Almoço', jantar: 'Jantar', ceia: 'Ceia' };
  const TIPOS = Object.keys(NOMES);
  const come = (texto, tipos, { kcal = null, soTexto = false } = {}) => ({
    meal_suggestion: tipos.map((t) => `${NOMES[t]}: ${texto}`).join('\n'),
    meal_macros: soTexto ? null : { items: tipos.map((tipo) => ({ tipo, texto })), kcal, protein_g: null, carbs_g: null, fat_g: null },
  });
  const item = (id, p, d, over) => treino(id, p, d, { categories: null, meal_suggestion: null, meal_macros: null, created_at: '2026-12-10T00:00:00Z', ...over });
  const refeicao = (id, p, d, comida) => item(id, p, d, { kind: 'descanso', categories: ['so-refeicoes'], ...comida });
  const RESUMO = 'Sugestões alimentares do Coach';
  const POR_RESPONDER = { status: 'proposto', accepted_at: null };
  const mais = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  const doDia = (d) => db.items.filter((i) => i.planned_date === d && db.plans.some((p) => p.id === i.plan_id && p.status === 'aceite' && p.period_start <= d && p.period_end >= d));
  /** O que há para ler num dia: { tipo: texto }, com o texto livre em `livre`. */
  const leio = (items) => {
    const m = mealsForDay(items);
    return Object.fromEntries([...(m?.meals || []).map((x) => [x.tipo || 'livre', x.texto]), ...(m?.textoLivre ? [['livre', m.textoLivre]] : [])]);
  };
  const vejo = (d) => leio(doDia(d));
  const poe = (plans, items, races = []) => { db.plans = plans; db.items = items; db.races = races; };
  const T = (over) => plano('T', { period_start: '2026-12-14', period_end: '2026-12-20', race_id: null, ...over });
  const M = (over) => plano('M', { ...POR_RESPONDER, period_start: '2026-12-15', period_end: '2026-12-16', race_id: null, summary: RESUMO, ...over });
  const responde = async (id, accept = true) => ate((await aparelho()).motivo(accept, id));

  it.each([
    ['almoço e jantar com totais', come('novo', ['almoco', 'jantar'], { kcal: 2000 }), { 'pequeno-almoco': 'velho', almoco: 'novo', jantar: 'novo', ceia: 'velho' }],
    ['só texto', come('novo', ['jantar'], { soTexto: true }), { 'pequeno-almoco': 'velho', almoco: 'velho', jantar: 'novo', ceia: 'velho' }],
    ['um texto sem nomes', { meal_suggestion: 'Come leve o dia todo', meal_macros: null }, { 'pequeno-almoco': 'velho', almoco: 'velho', jantar: 'velho', ceia: 'velho', livre: 'Come leve o dia todo' }, 2400],
  ])('refeições novas num dia que já as tinha — %s', async (_n, nova, esperado, kcal = null) => {
    poe([T(), M()], [item('t1', 'T', '2026-12-15', come('velho', TIPOS, { kcal: 2400 })), refeicao('m1', 'M', '2026-12-15', nova), refeicao('m2', 'M', '2026-12-16', nova)]);
    expect(await responde('M')).toEqual([{ ok: true, reason: 'aceite' }]);
    expect(vejo('2026-12-15')).toEqual(esperado);
    // Os totais eram do dia antigo, ou só do que é novo: nenhum serve para a mistura. O texto livre não muda as refeições.
    expect(mealsForDay(doDia('2026-12-15')).kcal).toBe(kcal);
  });

  it('refeições primeiro ou ajuste do treino primeiro: o dia fica igual', async () => {
    const fins = [];
    for (const ordem of [['M', 'X'], ['X', 'M']]) {
      poe([T(), M({ period_end: '2026-12-17' }), plano('X', { ...POR_RESPONDER, period_start: '2026-12-15', period_end: '2026-12-18', race_id: null, supersedes_plan_id: 'T' })],
        [item('t1', 'T', '2026-12-15'), item('t2', 'T', '2026-12-16'), item('x1', 'X', '2026-12-15'), item('x2', 'X', '2026-12-18', come('do ajuste', ['almoco'])),
          refeicao('m1', 'M', '2026-12-15', come('sopa', ['jantar'])), refeicao('m2', 'M', '2026-12-16', come('peixe', ['jantar'])), refeicao('m3', 'M', '2026-12-17', come('massa', ['jantar']))]);
      for (const id of ordem) expect(await responde(id)).toEqual([{ ok: true, reason: 'aceite' }]);
      expect(porFazer().filter((id) => /^[tx]/.test(id))).toEqual(['x1', 'x2']);
      fins.push(['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'].map(vejo));
    }
    expect(fins[0]).toEqual([{ jantar: 'sopa' }, { jantar: 'peixe' }, { jantar: 'massa' }, { almoco: 'do ajuste' }]);
    expect(fins[1]).toEqual(fins[0]);
  });

  it('bloco novo: as refeições dos treinos antigos entram nele, e as de depois da prova dele ficam num plano só delas', async () => {
    poe([T({ race_id: 'r1' }), plano('X', { ...POR_RESPONDER, period_start: '2026-12-15', period_end: '2026-12-16', race_id: 'r2' })],
      [item('t1', 'T', '2026-12-15', come('sopa', ['almoco', 'jantar'])), item('t2', 'T', '2026-12-16', come('peixe', ['jantar'])), item('t3', 'T', '2026-12-17', come('arroz', ['jantar'])), item('t4', 'T', '2026-12-20', come('massa', ['jantar'])),
        item('x1', 'X', '2026-12-15', come('nova', ['jantar']))], [{ id: 'r2', user_id: 'u1', date: '2026-12-17' }]);
    expect(await responde('X')).toEqual([{ ok: true, reason: 'aceite' }]);
    expect(['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-20'].map(vejo)).toEqual([{ almoco: 'sopa', jantar: 'nova' }, { jantar: 'peixe' }, { jantar: 'arroz' }, { jantar: 'massa' }]);
    expect(porFazer().filter((id) => /^[tx]/.test(id))).toEqual(['x1']);
    expect(db.plans.map((p) => [p.id, p.status, p.period_start, p.period_end])).toEqual([
      ['T', 'aceite', '2026-12-14', '2026-12-14'], ['X', 'aceite', '2026-12-15', '2026-12-17'], [idFrom('T', 'X'), 'aceite', '2026-12-20', '2026-12-20'],
    ]);
  });

  // A Carol grava uma refeição num dia de um plano aceite (runSaveMealSuggestions): no primeiro item que
  // o dia tenha, ou num item só dela.
  const carolGrava = (d, texto) => {
    const p = db.plans.find((x) => x.status === 'aceite' && x.period_start <= d && x.period_end >= d);
    if (!p) return false;
    const i = db.items.find((x) => x.plan_id === p.id && x.planned_date === d);
    if (!i) db.items.push(refeicao(`carol-${d}`, p.id, d, { ...mergeSingleMeal(null, 'jantar', texto), created_at: '2026-12-14T12:00:00Z' }));
    else Object.assign(i, mergeSingleMeal(i, 'jantar', texto));
    return true;
  };
  const SEM_NOMES = { meal_suggestion: 'Come leve o dia todo', meal_macros: null };
  it.each([
    ['ajuste', 'r1', {}], ['bloco novo', 'r2', {}],
    ['ajuste, com o almoço e o jantar dele num dos dias', 'r1', { x1: come('do treino', ['almoco']), x2: come('do treino', ['jantar']) }],
    ['bloco novo, com o almoço e o jantar dele num dos dias', 'r2', { x1: come('do treino', ['almoco']), x2: come('do treino', ['jantar']) }],
    ['ajuste, com as antigas só em texto', 'r1', { t1: come('velho', ['almoco', 'jantar'], { soTexto: true }), t3: SEM_NOMES }],
    ['ajuste, com refeição num dia em que ele não traz nada', 'r1', { t2: come('velho', ['almoco', 'jantar']) }],
    ['treino por cima de um plano só de refeições', null, { x1: come('do treino', ['almoco']) }],
  ])('uma refeição gravada a meio de um aceite não se perde quando ele o acaba — %s', async (_n, race, over) => {
    let gravadas = 0;
    const soRefeicoes = !race;
    for (const d of ['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18']) for (const modo of ['antes', 'depois']) for (let k = 0; k < 14; k += 1) {
      const antigo = (id, dia, comida) => (soRefeicoes ? refeicao(id, 'T', dia, comida || come('velho', ['ceia'])) : item(id, 'T', dia, comida));
      poe([T({ race_id: soRefeicoes ? null : 'r1', ...(soRefeicoes ? { summary: RESUMO } : {}) }), plano('X', { ...POR_RESPONDER, period_start: '2026-12-15', period_end: '2026-12-18', race_id: race })],
        [antigo('t1', '2026-12-15', over.t1 || come('velho', ['almoco', 'jantar'])), antigo('t2', '2026-12-16', over.t2), antigo('t3', '2026-12-18', over.t3 || come('velho', ['jantar'])), antigo('t4', '2026-12-20'),
          item('x1', 'X', '2026-12-15', over.x1), item('x2', 'X', '2026-12-18', over.x2)],
        [{ id: 'r1', user_id: 'u1', date: '2026-12-20' }, { id: 'r2', user_id: 'u1', date: '2026-12-18' }]);
      let i = -1;
      db.fail = ({ op }) => { if (op === 'select') return null; i += 1; return i === k ? modo : null; };
      const [r] = await responde('X');
      db.fail = null;
      if (r.reason !== 'a_meio' || !db.plans.some((p) => p.id === 'X' && p.status === 'proposto') || !carolGrava(d, 'da Carol')) continue;
      gravadas += 1;
      expect(await responde('X')).toEqual([{ ok: true, reason: 'aceite' }]);
      const onde = `${d}, escrita ${k}, ${modo}`;
      // Só o jantar que o próprio treino traz lhe passa à frente, e só até entrar no plano aceite.
      if (d === '2026-12-18' && over.x2) expect(['da Carol', 'do treino'], onde).toContain(vejo(d).jantar);
      else expect(vejo(d).jantar, onde).toBe('da Carol');
      if (over.x1) expect(vejo('2026-12-15').almoco, onde).toBe('do treino');
      if (over.x2 && d !== '2026-12-18') expect(vejo('2026-12-18').jantar, onde).toBe('do treino');
    }
    expect(gravadas).toBeGreaterThan(8);
  });

  it.each([['com um treino vivo no dia', true], ['só com o cancelado', false]])('refeições antigas num treino cancelado, %s: a app lê as novas, e uma falha pelo meio não perde as que ficam', async (_n, vivo) => {
    // k: a escrita que falha; -1, nenhuma.
    for (const modo of ['antes', 'depois']) for (let k = -1; k < 6; k += 1) {
      poe([T(), M()], [...(vivo ? [item('t1', 'T', '2026-12-15')] : []), item('t2', 'T', '2026-12-15', { status: 'cancelado', created_at: '2026-12-11T00:00:00Z', ...come('velho', ['almoco', 'jantar']) }),
        refeicao('m1', 'M', '2026-12-15', come('novo', ['jantar'])), refeicao('m2', 'M', '2026-12-16', come('novo', ['jantar']))]);
      let i = -1;
      db.fail = ({ op }) => { if (op === 'select') return null; i += 1; return i === k ? modo : null; };
      await responde('M');
      db.fail = null;
      if (db.plans.some((p) => p.id === 'M')) expect(await responde('M')).toEqual([{ ok: true, reason: 'aceite' }]);
      expect(vejo('2026-12-15'), `escrita ${k}, ${modo}`).toEqual({ almoco: 'velho', jantar: 'novo' });
      expect(db.items.find((x) => x.id === 't2')).toMatchObject({ meal_suggestion: null, meal_macros: null });
    }
  });

  it('o ajuste traz um jantar só em texto, e o treino feito desse dia tem um em lista: vê-se o novo', async () => {
    poe([T(), plano('X', { ...POR_RESPONDER, period_start: '2026-12-15', period_end: '2026-12-15', race_id: null })],
      [item('t1', 'T', '2026-12-15', { status: 'concluido', actual_date: '2026-12-15', ...come('velho', ['jantar']) }), item('t2', 'T', '2026-12-15', { kind: 'ginasio' }), item('x1', 'X', '2026-12-15', { kind: 'ginasio', created_at: '2026-12-12T00:00:00Z', ...come('novo', ['jantar'], { soTexto: true }) })]);
    expect(await responde('X')).toEqual([{ ok: true, reason: 'aceite' }]);
    expect(vejo('2026-12-15')).toEqual({ jantar: 'novo' });
  });

  it('o plano das refeições de depois nunca fica aceite sem elas, falhe o que falhar', async () => {
    for (let k = 0; k < 8; k += 1) {
      poe([plano('R', { period_start: '2026-12-13', period_end: '2026-12-22', race_id: null, summary: RESUMO }), T(POR_RESPONDER)],
        [refeicao('r1', 'R', '2026-12-13', come('sopa', ['jantar'])), refeicao('r2', 'R', '2026-12-22', come('peixe', ['jantar'])), item('t1', 'T', '2026-12-14')]);
      let i = -1;
      db.fail = ({ op }) => { if (op === 'select') return null; i += 1; return i === k ? 'antes' : null; };
      await responde('T');
      db.fail = null;
      expect(db.plans.filter((p) => p.status === 'aceite' && !db.items.some((x) => x.plan_id === p.id)), `escrita ${k}`).toEqual([]);
    }
  });

  it('outro aparelho acabou o ajuste mesmo antes de se guardar uma refeição: diz que já estava aceite', async () => {
    poe([T(), plano('X', { ...POR_RESPONDER, period_start: '2026-12-15', period_end: '2026-12-17', race_id: null })],
      [item('t1', 'T', '2026-12-16', come('sopa', ['jantar'])), item('x1', 'X', '2026-12-15'), item('x2', 'X', '2026-12-17')]);
    db.late = (c) => {
      if (c.op !== 'upsert') return 0;
      db.plans = db.plans.filter((p) => p.id !== 'X');
      db.items = db.items.filter((i) => i.id !== 't1').map((i) => ({ ...i, plan_id: 'T' }));
      return 0;
    };
    expect(await responde('X')).toEqual([{ ok: true, reason: 'aceite', already: true }]);
    expect(porFazer()).toEqual(['x1', 'x2']);
  });

  it('uma proposta só de refeições nunca recusa um plano com treino que apareceu entretanto', async () => {
    for (let atraso = 0; atraso <= MS * 14; atraso += MS / 4) {
      for (const [primeira, segunda] of [['T', 'M'], ['M', 'T']]) {
        poe([T(POR_RESPONDER), M({ period_start: '2026-12-14', period_end: '2026-12-20' })],
          [item('t1', 'T', '2026-12-15'), item('t2', 'T', '2026-12-18'), refeicao('m1', 'M', '2026-12-14', come('sopa', ['jantar'])), refeicao('m2', 'M', '2026-12-20', come('peixe', ['jantar']))]);
        const [a, b] = [await aparelho(), await aparelho()];
        const p1 = a.responde(true, primeira);
        await avanca(atraso + 1);
        expect(await ate(p1, b.responde(true, segunda)), `${primeira} aos ${atraso}`).toEqual([true, true]);
        expect(porFazer(), `${primeira} aos ${atraso}`).toEqual(expect.arrayContaining(['t1', 't2']));
      }
    }
  });

  it('um bloco novo que falhou logo depois de passar os treinos feitos: à segunda, os repetidos cancelam-se', async () => {
    for (const modo of ['antes', 'depois']) {
      CASOS['bloco novo']();
      db.items.push(treino('n-ginasio', 'novo', '2026-12-14', { kind: 'ginasio' }));
      const a = await aparelho();
      db.fail = (c) => (c.table === 'coach_plan_items' && c.data?.status === 'cancelado' ? modo : null);
      expect(await ate(a.motivo(true))).toEqual([{ ok: false, reason: 'a_meio' }]);
      if (modo === 'antes') expect(db.items.find((i) => i.id === 'n-ginasio').status).toBe('pendente');
      db.fail = null;
      expect(await ate(a.motivo(true))).toEqual([{ ok: true, reason: 'aceite' }]);
      expect(db.items.find((i) => i.id === 'n-ginasio').status).toBe('cancelado');
      esperaAceite();
    }
  });

  it('o id do que se cria é um uuid, sempre o mesmo e nunca repetido', () => {
    const uuid = (n) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
    const ids = new Set();
    for (let i = 0; i < 200; i += 1) for (let j = 0; j < 50; j += 1) ids.add(idFrom(uuid(i), uuid(j)));
    expect(ids.size).toBe(10000);
    expect([...ids].every((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/.test(id))).toBe(true);
    expect(idFrom(uuid(1), uuid(2))).toBe(idFrom(uuid(1), uuid(2)));
  });

  /** Planos aceites, sem se sobreporem, e uma proposta. Só depende da semente. */
  function acaso(semente) {
    let s = semente * 7919 + 13;
    const r = (n) => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor(s / 65536) % n; };
    // Um dia em cada quatro traz um conselho sozinho, uma apresentação antes das refeições, só em texto, ou
    // uma lista com o conselho à parte; e metade das listas vem com a descrição corrida que a Carol escreve.
    const comida = (texto) => {
      const dia = refeicoesDe(texto); const livre = `Livre ${texto.replace('-', '/')}`;
      const corrido = dia.meal_macros && r(2) ? { ...dia, meal_suggestion: `Ao almoço, prosa ${texto}; ao jantar, prosa também.` } : dia;
      return [{ meal_suggestion: livre, meal_macros: null }, { meal_suggestion: `Intro ${livre}\n${dia.meal_suggestion}`, meal_macros: null }, dia.meal_macros ? { meal_suggestion: `${livre}\n${dia.meal_suggestion}`, meal_macros: { ...dia.meal_macros, note: livre } } : dia][r(12)] || corrido;
    };
    const refeicoesDe = (texto) => come(texto, TIPOS.filter((_, i) => i === r(4) || r(2)).concat(TIPOS[2]).filter((t, i, l) => l.indexOf(t) === i), { kcal: r(2) ? 2000 : null, soTexto: r(4) === 0 });
    const plans = []; const items = []; const races = [];
    let d = mais('2026-12-10', r(3));
    for (let k = 0, n = r(4); k < n; k += 1) {
      const fim = mais(d, 1 + r(6)); const refeicoes = r(2) === 0; const id = `A${k}`;
      const prova = !refeicoes && r(2) === 0 ? `r${k}` : null;
      if (prova) races.push({ id: prova, user_id: 'u1', date: fim });
      plans.push(plano(id, { period_start: d, period_end: fim, race_id: prova, summary: refeicoes ? RESUMO : id }));
      for (let x = d, i = 0; x <= fim; x = mais(x, 1), i += 1) {
        if (i > 0 && r(4) === 0) continue;
        const nome = `${id}-${i}`;
        items.push(refeicoes ? refeicao(nome, id, x, comida(nome)) : item(nome, id, x, { kind: r(3) ? 'corrida' : 'ginasio', ...(r(2) ? comida(nome) : {}), ...(r(5) ? {} : { status: 'concluido', actual_date: x }) }));
      }
      d = mais(fim, 1 + r(3));
    }
    const inicio = mais('2026-12-10', r(14)); const fim = mais(inicio, 1 + r(8)); const refeicoes = r(3) === 0;
    const prova = !refeicoes && r(3) === 0 ? 'rP' : null;
    if (prova) races.push({ id: prova, user_id: 'u1', date: mais(fim, r(3)) });
    plans.push(plano('P', { ...POR_RESPONDER, period_start: inicio, period_end: fim, race_id: prova, summary: refeicoes ? RESUMO : 'novo' }));
    for (let x = inicio, i = 0; x <= fim; x = mais(x, 1), i += 1) {
      if (i > 0 && x !== fim && r(2)) continue;
      items.push(refeicoes ? refeicao(`P-${i}`, 'P', x, { ...comida(`P-${i}`), created_at: '2026-12-12T00:00:00Z' }) : item(`P-${i}`, 'P', x, { created_at: '2026-12-12T00:00:00Z', ...(r(3) ? {} : comida(`P-${i}`)) }));
    }
    return { plans, items, races, refeicoes };
  }
  const DIAS = Array.from({ length: 50 }, (_, i) => mais('2026-12-08', i));
  const monta = (c) => poe(structuredClone(c.plans), structuredClone(c.items), structuredClone(c.races));
  const retrato = () => JSON.stringify({ ...estado(), itens: semMarca(db.items).sort((a, b) => a.id.localeCompare(b.id)), planos: [...estado().planos].sort((a, b) => a.id.localeCompare(b.id)) });

  /** O que se perdeu ou ficou mal, por palavras. */
  function falhas(c, antes, outra = null) {
    const out = [];
    const trazidas = (id, d) => leio(c.items.filter((i) => i.plan_id === id && i.planned_date === d));
    if (!outra && db.items.some((i) => i.meal_macros?.kept)) out.push('ficou a marca das refeições guardadas');
    DIAS.forEach((d, i) => {
      const [p, m] = [trazidas('P', d), outra ? trazidas(outra, d) : {}];
      const esperado = { ...antes[i], ...m, ...p };
      const agora = vejo(d);
      // Trazido pelas duas, vale qualquer uma: depende de qual acabou por último.
      for (const k of Object.keys(p)) if (k in m && agora[k] === m[k]) esperado[k] = m[k];
      // Sem lista, o que vem antes da primeira refeição pode ficar ou sair: não se sabe se é um conselho.
      if (!esperado.livre && agora.livre?.startsWith('Intro')) delete agora.livre;
      if (JSON.stringify(Object.entries(agora).sort()) !== JSON.stringify(Object.entries(esperado).sort())) out.push(`${d}: refeições ${JSON.stringify(agora)}, e não ${JSON.stringify(esperado)}`);
      const lido = doDia(d).filter((x) => x.meal_macros?.items?.length && x.meal_macros.note).find((x) => !x.meal_suggestion.startsWith(x.meal_macros.note));
      if (lido) out.push(`${d}: a Carol não lê o conselho`);
      // Os totais só se mostram com as refeições de onde vieram.
      const modelo = mealsForDay(doDia(d));
      if (modelo?.kcal && new Set(modelo.meals.map((m) => m.texto)).size > 1) out.push(`${d}: totais de um dia que já não é esse`);
    });
    const agora = (id) => db.items.find((i) => i.id === id);
    // Feito depois do fim da proposta não acontece: ela acaba sempre de hoje para a frente.
    for (const t of c.items.filter((i) => i.status === 'concluido' && i.planned_date <= c.plans.find((p) => p.id === 'P').period_end)) if (agora(t.id)?.status !== 'concluido' || !doDia(t.planned_date).includes(agora(t.id))) out.push(`treino feito ${t.id} já não se vê`);
    if (c.refeicoes) {
      for (const t of c.items.filter((i) => i.kind !== 'descanso')) if (['plan_id', 'status', 'kind', 'planned_date'].some((k) => agora(t.id)?.[k] !== t[k])) out.push(`treino ${t.id} mudou`);
    } else {
      for (const t of c.items.filter((i) => i.plan_id === 'P')) {
        const feito = c.items.some((i) => i.status === 'concluido' && i.planned_date === t.planned_date && i.kind === t.kind);
        if (!feito && !doDia(t.planned_date).some((i) => i.id === t.id && i.status === 'pendente')) out.push(`treino novo ${t.id} perdido`);
      }
    }
    return out;
  }
  // Um segundo plano com treino por baixo da proposta, ou entre o fim dela e a prova: só o primeiro
  // dá lugar a ela, e os outros ficam sobrepostos (por resolver: specs/planos-seguidos-por-corrigir.md).
  const outroPorBaixo = (c) => {
    const p = c.plans.at(-1); const ate = c.races.find((r) => r.id === p.race_id)?.date || p.period_end;
    const com = (fim) => c.plans.filter((a) => a.id !== 'P' && a.summary !== RESUMO && a.period_start <= fim && a.period_end >= p.period_start).length;
    return !c.refeicoes && com(ate) > Math.min(1, com(p.period_end));
  };

  it('ao acaso: aceitar, falhar em cada escrita e repetir', async () => {
    const mal = []; let n = 0; const tudo = Number(process.env.ACASO) || 160;
    for (let semente = 1; semente <= tudo; semente += 1) {
      const c = acaso(semente);
      if (outroPorBaixo(c)) continue;
      n += 1; monta(c); db.log = [];
      const antes = DIAS.map(vejo);
      const [r] = await responde('P');
      const erros = [...(r?.ok ? [] : [JSON.stringify(r)]), ...(sobrepostos() ? ['planos sobrepostos'] : []), ...falhas(c, antes)];
      if (erros.length) mal.push(`semente ${semente}: ${erros.slice(0, 3).join(' | ')}`);
      if (n > tudo / 8) continue;
      const fim = retrato(); const escritas = db.log.length;
      for (const modo of ['antes', 'depois']) for (let k = 0; k < escritas; k += 1) {
        monta(c); let i = -1;
        const a = await aparelho();
        db.fail = ({ op }) => { if (op === 'select') return null; i += 1; return i === k ? modo : null; };
        await ate(a.motivo(true, 'P'));
        db.fail = null;
        const b = db.plans.some((p) => p.id === 'P') ? await aparelho() : a;
        const [r2] = await ate(b.motivo(true, 'P'));
        if (!r2?.ok || retrato() !== fim) mal.push(`semente ${semente}, escrita ${k} (${modo}): ${JSON.stringify(r2)} ${falhas(c, antes).slice(0, 2).join(' | ')}`);
      }
    }
    expect(mal).toEqual([]);
    expect(n).toBeGreaterThan(tudo / 2);
  }, process.env.ACASO ? 900000 : 120000);

  /* Num só aparelho: uma proposta falha a meio, ele aceita outra de refeições, e volta à primeira. */
  it('ao acaso: outra proposta aceite entre uma falha e a repetição', async () => {
    const mal = []; let n = 0; const tudo = Number(process.env.ACASO) || 160;
    for (let semente = 1; semente <= tudo; semente += 1) {
      const c = acaso(semente);
      if (outroPorBaixo(c)) continue;
      const inicio = mais('2026-12-10', (semente * 7) % 20);
      c.plans.push(plano('M', { ...POR_RESPONDER, period_start: inicio, period_end: mais(inicio, 3), race_id: null, summary: RESUMO }));
      for (let i = 0; i < 4; i += 1) if (i % 3 === 0 || semente % 2) c.items.push(refeicao(`M-${i}`, 'M', mais(inicio, i), { ...come(`M-${i}`, [TIPOS[(semente + i) % 4]]), ...(semente % 5 === 0 ? { meal_macros: null } : {}), created_at: '2026-12-13T00:00:00Z' }));
      monta(c); db.log = [];
      const antes = DIAS.map(vejo);
      await responde('P');
      const escritas = db.log.length;
      const k = semente % escritas; const modo = semente % 3 ? 'antes' : 'depois';
      monta(c); let i = -1;
      db.fail = ({ op }) => { if (op === 'select') return null; i += 1; return i === k ? modo : null; };
      const a = await aparelho();
      await ate(a.motivo(true, 'P'));
      db.fail = null;
      const [m] = await ate(a.motivo(true, 'M'));
      // As refeições podem ter esticado outro plano de treino até à proposta: o ponto 7 outra vez.
      if (outroPorBaixo({ ...c, plans: [...db.plans.filter((p) => p.id !== 'P' && p.status === 'aceite'), c.plans.find((p) => p.id === 'P')] })) continue;
      const [r] = await ate(a.motivo(true, 'P'));
      n += 1;
      const erros = [...(m?.ok && r?.ok ? [] : [JSON.stringify([m, r])]), ...(sobrepostos() ? ['planos sobrepostos'] : []), ...falhas(c, antes, 'M')];
      const doisNoDia = db.items.filter((x) => x.categories?.includes('so-refeicoes') && doDia(x.planned_date).filter((y) => y.categories?.includes('so-refeicoes')).length > 1);
      if (doisNoDia.length) erros.push(`dois itens de refeições a ${doisNoDia[0].planned_date}`);
      if (erros.length) mal.push(`semente ${semente}, escrita ${k} (${modo}): ${erros.slice(0, 3).join(' | ')}`);
    }
    expect(mal).toEqual([]);
    expect(n).toBeGreaterThan(tudo / 2);
  }, process.env.ACASO ? 900000 : 120000);

  it('as refeições de depois do bloco novo, aceites entre uma falha e a repetição, ficam à vista', async () => {
    const M1 = { period_start: '2026-12-19', period_end: '2026-12-21' };
    const cena = () => poe([plano('A', { period_start: '2026-12-10', period_end: '2026-12-22', race_id: 'r1' }), plano('N', { ...POR_RESPONDER, period_start: '2026-12-15', period_end: '2026-12-17', race_id: null }), M(M1)],
      [item('a10', 'A', '2026-12-10'), item('a19', 'A', '2026-12-19', come('sopa', ['jantar'])), item('a21', 'A', '2026-12-21'), item('n15', 'N', '2026-12-15'), item('n17', 'N', '2026-12-17'),
        refeicao('m19', 'M', '2026-12-19', come('fruta', ['ceia'])), refeicao('m21', 'M', '2026-12-21', come('peixe', ['jantar']))]);
    cena(); db.log = []; await responde('N');
    const escritas = db.log.length;
    expect(escritas).toBeGreaterThan(5);
    for (const modo of ['antes', 'depois']) for (let k = 0; k < escritas; k += 1) {
      cena(); let i = -1;
      db.fail = ({ op }) => { if (op === 'select') return null; i += 1; return i === k ? modo : null; };
      await responde('N'); db.fail = null; await responde('M'); await responde('N');
      expect([vejo('2026-12-19'), vejo('2026-12-21'), sobrepostos()], `escrita ${k} (${modo})`).toEqual([{ jantar: 'sopa', ceia: 'fruta' }, { jantar: 'peixe' }, false]);
    }
  });

  it('um ajuste que estica por cima de refeições, interrompido: um jantar aceite pelo meio ganha ao antigo', async () => {
    const cena = () => poe([T({ period_start: '2026-12-14', period_end: '2026-12-16', race_id: null }), M({ status: 'aceite', period_start: '2026-12-18', period_end: '2026-12-22' }),
      plano('X', { ...POR_RESPONDER, period_start: '2026-12-14', period_end: '2026-12-21', race_id: null }), plano('J', { ...POR_RESPONDER, period_start: '2026-12-20', period_end: '2026-12-20', race_id: null, summary: RESUMO })],
    [item('t14', 'T', '2026-12-14'), item('x14', 'X', '2026-12-14'), item('x20', 'X', '2026-12-20'),
      refeicao('m18', 'M', '2026-12-18', come('fruta', ['ceia'])), refeicao('m20', 'M', '2026-12-20', come('velho', ['jantar', 'ceia'])), refeicao('m22', 'M', '2026-12-22', come('peixe', ['jantar'])),
      { ...refeicao('j20', 'J', '2026-12-20', come('novo', ['jantar'])), created_at: '2026-12-13T00:00:00Z' }]);
    cena(); db.log = []; await responde('X');
    const escritas = db.log.length;
    expect(escritas).toBeGreaterThan(5);
    for (const modo of ['antes', 'depois']) for (let k = 0; k < escritas; k += 1) {
      cena(); let i = -1;
      db.fail = ({ op }) => { if (op === 'select') return null; i += 1; return i === k ? modo : null; };
      await responde('X'); db.fail = null; await responde('J'); await responde('X');
      expect([vejo('2026-12-18'), vejo('2026-12-20'), vejo('2026-12-22')], `escrita ${k} (${modo})`).toEqual([{ ceia: 'fruta' }, { jantar: 'novo', ceia: 'velho' }, { jantar: 'peixe' }]);
    }
  });

  it('bloco novo interrompido, com um treino já feito: as refeições em texto aceites pelo meio juntam-se às dele', async () => {
    const cena = () => poe([plano('A', { period_start: '2026-12-10', period_end: '2026-12-22', race_id: 'r1' }), plano('N', { ...POR_RESPONDER, period_start: '2026-12-15', period_end: '2026-12-17', race_id: null }),
      M({ period_start: '2026-12-15', period_end: '2026-12-15' })],
    [item('a10', 'A', '2026-12-10'), item('a15', 'A', '2026-12-15', { status: 'concluido', actual_date: '2026-12-15', ...come('velho', ['almoco', 'jantar', 'ceia']) }), item('n15', 'N', '2026-12-15'), item('n17', 'N', '2026-12-17'),
      refeicao('m15', 'M', '2026-12-15', { meal_suggestion: 'Jantar: novo', meal_macros: null })]);
    cena(); db.log = []; await responde('N');
    const escritas = db.log.length;
    expect(escritas).toBeGreaterThan(3);
    for (const modo of ['antes', 'depois']) for (let k = 0; k < escritas; k += 1) {
      cena(); let i = -1;
      db.fail = ({ op }) => { if (op === 'select') return null; i += 1; return i === k ? modo : null; };
      await responde('N'); db.fail = null; await responde('M'); await responde('N');
      expect([vejo('2026-12-15'), sobrepostos()], `escrita ${k} (${modo})`).toEqual([{ almoco: 'velho', jantar: 'novo', ceia: 'velho' }, false]);
    }
  });

  it('o mesmo, se as refeições esticarem o plano antigo e a repetição já for um ajuste', async () => {
    const cena = () => poe([plano('A', { period_start: '2026-12-10', period_end: '2026-12-22', race_id: 'r1' }), plano('N', { ...POR_RESPONDER, period_start: '2026-12-14', period_end: '2026-12-16', race_id: null }),
      M({ period_start: '2026-12-13', period_end: '2026-12-15' })],
    [item('a14', 'A', '2026-12-14', { status: 'concluido', actual_date: '2026-12-14', ...come('velho', ['jantar']) }), item('a16', 'A', '2026-12-16'), item('n14', 'N', '2026-12-14'), item('n16', 'N', '2026-12-16'),
      ...['13', '14', '15'].map((d) => refeicao(`m${d}`, 'M', `2026-12-${d}`, come('novo', ['almoco', 'ceia'])))]);
    cena(); db.log = []; await responde('N');
    const escritas = db.log.length;
    expect(escritas).toBeGreaterThan(4);
    for (const modo of ['antes', 'depois']) for (let k = 0; k < escritas; k += 1) {
      cena(); let i = -1;
      db.fail = ({ op }) => { if (op === 'select') return null; i += 1; return i === k ? modo : null; };
      await responde('N'); db.fail = null; await responde('M'); await responde('N');
      expect([vejo('2026-12-13'), vejo('2026-12-14'), vejo('2026-12-15'), sobrepostos()], `escrita ${k} (${modo})`)
        .toEqual([{ almoco: 'novo', ceia: 'novo' }, { almoco: 'novo', jantar: 'velho', ceia: 'novo' }, { almoco: 'novo', ceia: 'novo' }, false]);
    }
  });

  it('ajuste sobre dias só com treinos já feitos: as refeições deles juntam-se às novas', async () => {
    poe([T(), plano('X', { ...POR_RESPONDER, period_start: '2026-12-15', period_end: '2026-12-16', race_id: null })],
      [item('t1', 'T', '2026-12-15', { status: 'concluido', actual_date: '2026-12-15', ...come('velho', ['almoco', 'jantar']) }), item('x1', 'X', '2026-12-15', come('novo', ['jantar'])), item('x2', 'X', '2026-12-16')]);
    expect(await responde('X')).toEqual([{ ok: true, reason: 'aceite' }]);
    expect(vejo('2026-12-15')).toEqual({ almoco: 'velho', jantar: 'novo' });
  });

  it('um ajuste a todos os treinos de um plano com um dia só de refeições não apaga o plano', async () => {
    poe([T(), plano('X', { ...POR_RESPONDER, period_start: '2026-12-15', period_end: '2026-12-16', race_id: null })],
      [item('t1', 'T', '2026-12-15'), refeicao('t2', 'T', '2026-12-18', come('sopa', ['jantar'])), item('x1', 'X', '2026-12-15')]);
    expect(await responde('X')).toEqual([{ ok: true, reason: 'aceite' }]);
    expect(db.plans.map((p) => p.id)).toEqual(['T']);
    expect(porFazer()).toEqual(['t2', 'x1']);
    expect(vejo('2026-12-18')).toEqual({ jantar: 'sopa' });
  });

  it('o aceite gravou e a resposta perdeu-se: repetir ainda limpa a marca das refeições guardadas', async () => {
    poe([M({ status: 'aceite' }), plano('N', { ...POR_RESPONDER, period_start: '2026-12-15', period_end: '2026-12-17', race_id: null })],
      [refeicao('m1', 'M', '2026-12-15', come('sopa', ['jantar'])), item('n1', 'N', '2026-12-15', come('novo', ['almoco'])), item('n2', 'N', '2026-12-17')]);
    db.fail = (c) => (c.data?.status === 'aceite' ? 'depois' : null);
    expect((await responde('N'))[0].ok).toBe(false);
    db.fail = null;
    const marcas = () => db.items.filter((i) => i.meal_macros?.kept).length;
    expect(marcas()).toBe(1);
    expect((await responde('N'))[0]).toMatchObject({ ok: true, already: true });
    expect(marcas()).toBe(0);
    expect(vejo('2026-12-15')).toEqual({ almoco: 'novo', jantar: 'sopa' });
  });

  it('a data da prova presa mais de 60 s: não fica nada escrito, e repetir junta as refeições', async () => {
    const cena = () => poe([plano('N', { ...POR_RESPONDER, period_start: '2026-12-15', period_end: '2026-12-17', race_id: 'r2' }), M({ status: 'aceite', period_start: '2026-12-18', period_end: '2026-12-19' })],
      [item('n15', 'N', '2026-12-15'), item('n17', 'N', '2026-12-17'), refeicao('m18', 'M', '2026-12-18', come('peixe', ['jantar'])), refeicao('m19', 'M', '2026-12-19', come('sopa', ['jantar']))], [{ id: 'r2', user_id: 'u1', date: '2026-12-20' }]);
    cena();
    const antes = JSON.stringify(estado());
    db.late = (c) => (c.table === 'race_events' ? 70000 : 0);
    const a = await aparelho();
    const p = a.motivo(true, 'N');
    await avanca(130000);
    expect(await p).toEqual({ ok: false, reason: 'falhou' });
    expect(JSON.stringify(estado())).toBe(antes);
    db.late = null;
    expect(await responde('N')).toEqual([{ ok: true, reason: 'aceite' }]);
    expect([vejo('2026-12-18'), vejo('2026-12-19'), sobrepostos()]).toEqual([{ jantar: 'peixe' }, { jantar: 'sopa' }, false]);
    expect(db.plans.find((x) => x.id === 'N').period_end).toBe('2026-12-20');
  });
});
