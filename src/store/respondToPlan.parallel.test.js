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
  return { responde: (accept, id = 'novo') => useAppStore.getState().respondToPlan(id, accept), store: useAppStore };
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
/** Aceite uma vez, e bem: os 4 novos à vista, os velhos do intervalo fora, o feito e o passado intactos. */
function esperaAceite() {
  const vistos = porFazer();
  expect(vistos).toEqual(expect.arrayContaining(NOVOS));
  expect(vistos).not.toContain('a1');
  expect(vistos).not.toContain('a2');
  expect(db.items.find((i) => i.id === 'a-feito')).toMatchObject({ status: 'concluido' });
  expect(db.items.some((i) => i.id === 'a-antes')).toBe(true);
  expect(db.plans.some((p) => p.status === 'proposto')).toBe(false);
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
    for (let atraso = 0; atraso <= MS * 16; atraso += MS / 2) {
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
