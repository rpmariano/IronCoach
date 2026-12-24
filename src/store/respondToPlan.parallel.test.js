import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';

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
  return { coach_plans: db.plans, coach_plan_items: db.items, race_events: db.races }[table] || [];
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
    order: () => chain,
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
  Object.assign(db, { races: [], auth: 'u1', log: [], sent: [], fail: null, throwOn: null, late: null });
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

  it('treino sobre refeições dos dois lados: as de antes passam para ele, as de depois ficam no plano delas', async () => {
    CENARIOS['treino sobre refeições dos dois lados'].monta();
    expect(await responde('treino sobre refeições dos dois lados')).toEqual([true]);
    expect(aceites()).toEqual([['M', '2026-12-24', '2026-12-24', null], ['T', '2026-12-14', '2026-12-20', 'r1']]);
    expect(de('m0').plan_id).toBe('T');
    expect(de('m6').plan_id).toBe('M');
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
    const semOrdem = () => { const e = estado(); return { planos: [...e.planos].sort((x, y) => x.id.localeCompare(y.id)), itens: structuredClone(e.itens).sort((x, y) => x.id.localeCompare(y.id)) }; };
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
    expect(await ate(a.motivo(true))).toEqual([{ ok: false, reason: 'recusada' }]);
    expect(await ate(a.motivo(false))).toEqual([{ ok: true, reason: 'recusada' }]);
  });

  it('a contrária que esperou ouve o que ficou', async () => {
    montar();
    const a = await aparelho();
    expect(await ate(a.motivo(true), a.motivo(false))).toEqual([{ ok: true, reason: 'aceite' }, { ok: false, reason: 'aceite', already: true }]);
  });

  it('dois toques seguidos partilham o mesmo aceite: nenhum diz que já estava', async () => {
    montar();
    const a = await aparelho();
    expect(await ate(a.motivo(true), a.motivo(true))).toEqual([{ ok: true, reason: 'aceite' }, { ok: true, reason: 'aceite' }]);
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
    expect(await ate(a.motivo(true))).toEqual([{ ok: false, reason: 'recusada' }]);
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

  it('o aceite do bloco novo perdeu a resposta: repetir ainda estica até à prova', async () => {
    sozinha();
    db.races = [{ id: 'r1', user_id: 'u1', date: '2027-02-10' }];
    const a = await aparelho();
    db.fail = (c) => (c.data?.status === 'aceite' ? 'depois' : null);
    expect(await ate(a.responde(true))).toEqual([false]);
    expect(novo().period_end).toBe('2026-12-20');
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
    const antes = db.sent.length;
    const [r] = await ate(a.motivo(true));
    expect(r).toEqual({ ok: true, reason: 'aceite', already: true });
    // Foi perguntar o que ficou, em vez de esticar até à prova um plano que já não existe.
    expect(db.sent.slice(antes).some((c) => c.table === 'race_events')).toBe(false);
  });
});
