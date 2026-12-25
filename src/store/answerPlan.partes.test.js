import { describe, it, expect, vi, beforeEach } from 'vitest';

/* A folha guarda o resultado da procura das partes. Se outra parte chegar à base entre a procura e o toque, «Aceitar
   plano» gravava só a que ele via. Aqui: o store a sério e uma base em memória, que conta as escritas nos planos. */
const base = vi.hoisted(() => ({ tabelas: {}, escritas: 0, falhar: null, leituras: [] }));
function consulta(tabela) {
  const linhas = () => (base.tabelas[tabela] ||= []);
  const q = { op: 'select', filtros: [], um: false, ordem: null, max: Infinity, cols: '' };
  const correr = () => {
    if (q.op === 'select') base.leituras.push(tabela); else base.escritas += 1;
    if (base.falhar?.(tabela, q)) return { data: null, error: { message: 'sem rede' } };
    const hit = linhas().filter((r) => q.filtros.every((f) => f(r)));
    if (q.op === 'update') hit.forEach((r) => Object.assign(r, q.dados));
    if (q.op === 'delete') base.tabelas[tabela] = linhas().filter((r) => !hit.includes(r));
    if (q.op === 'insert') linhas().push(...[q.dados].flat());
    let data = hit.map((r) => ({ ...r, ...(q.cols.includes('coach_plan_items(') ? { coach_plan_items: base.tabelas.coach_plan_items.filter((i) => i.plan_id === r.id) } : null) }));
    if (q.ordem) data.sort((a, b) => String(a[q.ordem[0]]).localeCompare(String(b[q.ordem[0]])) * (q.ordem[1] ? 1 : -1));
    data = data.slice(0, q.max);
    return { data: q.um ? data[0] ?? null : data, error: null };
  };
  const f = (fn) => { q.filtros.push(fn); return c; };
  const c = {
    select: (cols = '') => { q.cols = String(cols); return c; },
    update: (d) => { q.op = 'update'; q.dados = d; return c; }, insert: (d) => { q.op = 'insert'; q.dados = d; return c; },
    upsert: (d) => { q.op = 'insert'; q.dados = d; return c; }, delete: () => { q.op = 'delete'; return c; },
    eq: (k, v) => f((r) => r[k] === v), neq: (k, v) => f((r) => r[k] !== v),
    gt: (k, v) => f((r) => r[k] > v), gte: (k, v) => f((r) => r[k] >= v), lt: (k, v) => f((r) => r[k] < v), lte: (k, v) => f((r) => r[k] <= v),
    in: (k, v) => f((r) => v.includes(r[k])), is: (k, v) => f((r) => (r[k] ?? null) === v),
    not: (k, op, v) => f((r) => (op === 'in' ? !v.replace(/[()]/g, '').split(',').includes(r[k]) : (r[k] ?? null) !== v)),
    or: () => c, range: () => c,
    order: (k, o) => { q.ordem = [k, o?.ascending !== false]; return c; }, limit: (n) => { q.max = n; return c; },
    single: () => { q.um = true; return c; }, maybeSingle: () => { q.um = true; return c; },
    then: (a, b) => Promise.resolve().then(correr).then(a, b),
  };
  return c;
}
vi.mock('../lib/supabase', () => ({
  supabase: { from: (t) => consulta(t), rpc: vi.fn().mockResolvedValue({ data: null, error: null }), auth: { getSession: vi.fn().mockResolvedValue({ data: { session: null } }) } },
  invokeEdgeFunctionWithTimeout: vi.fn(), logAppEvent: vi.fn(),
}));
const { useAppStore } = await import('./index');
const { rebuildPlanChain, planPartsOf } = await import('../utils/planContinuation');

const PROVA = '2027-02-07';
const mais = (iso, n) => new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10);
const inicio = (n) => mais('2026-12-25', 7 * (n - 1));
let t;
const agora = () => { t += 1000; return new Date(Date.UTC(2026, 11, 24, 20, 48) + t).toISOString(); };
const parte = (n, { kind = 'corrida', ...over } = {}) => {
  const id = `p${n}`;
  base.tabelas.coach_plans.push({ id, user_id: 'u1', status: 'proposto', race_id: 'r1', supersedes_plan_id: null, accepted_at: null, summary: `Semana ${n}`, period_start: inicio(n), period_end: mais(inicio(n), 6), created_at: agora(), ...over });
  base.tabelas.coach_plan_items.push({ id: `${id}-1`, user_id: 'u1', plan_id: id, planned_date: mais(inicio(n), 1), kind, status: 'pendente', training_type: kind === 'corrida' ? 'continuo' : null, meal_suggestion: kind === 'refeicao' ? 'Sopa' : null });
};
const promete = (n, of = 2) => ({ from: inicio(n), to: mais(inicio(n), 6), part: n, of, until: mais(inicio(of), 6) });
const dela = (plan_continuation = null) => base.tabelas.coach_messages.push({ id: `m${t}`, user_id: 'u1', role: 'model', content: 'Aqui tens.', created_at: agora(), plan_continuation });
const dele = (content) => base.tabelas.coach_messages.push({ id: `m${t}`, user_id: 'u1', role: 'user', content, created_at: agora(), plan_continuation: null });
const estado = () => Object.fromEntries(base.tabelas.coach_plans.filter((p) => p.id !== 'bloco').map((p) => [p.id, p.status]));
const responder = (id, accept, partes) => useAppStore.getState().answerPlan(id, accept, partes && { partes });
const nadaGravado = async (id, accept, partes, reason = 'partes') => {
  const antes = structuredClone(base.tabelas);
  expect(await responder(id, accept, partes)).toEqual({ ok: false, reason });
  expect([base.escritas, base.tabelas]).toEqual([0, antes]);
};

describe('answerPlan — só responde ao plano que o ecrã mostrou inteiro', () => {
  beforeEach(() => {
    t = 0;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    Object.assign(base, { escritas: 0, falhar: null, leituras: [] });
    base.tabelas = {
      coach_messages: [], profiles: [], race_events: [{ id: 'r1', user_id: 'u1', date: PROVA }],
      coach_plans: [{ id: 'bloco', user_id: 'u1', status: 'aceite', race_id: 'r1', period_start: '2026-11-30', period_end: PROVA, accepted_at: '2026-11-29T10:00:00Z', created_at: '2026-11-29T10:00:00Z', summary: 'Bloco' }],
      coach_plan_items: [],
    };
    useAppStore.setState({ session: { user: { id: 'u1' } }, profile: { id: 'u1' }, planAnswering: {}, loadDailySummary: vi.fn().mockResolvedValue(null) });
  });

  it.each([true, false])('a parte 2 chega entre a procura e o toque (com a mensagem: %s): aceitar não grava nada, e com as duas segue', async (comMensagem) => {
    dele('Quero 14 dias'); parte(1); dela(promete(2)); parte(2);
    if (comMensagem) dela();
    await nadaGravado('p1', true, ['p1']);
    for (const id of ['p1', 'p2']) expect(await responder(id, true, ['p1', 'p2'])).toMatchObject({ ok: true, reason: 'aceite' });
    expect(estado()).toEqual({});
  });

  it.each([['a primeira, sem ver a segunda', 'p1', ['p1']], ['a segunda, sem ver a primeira', 'p2', ['p2']], ['uma lista antiga', 'p1', ['p1', 'velha']]])('recusar nunca fica travado, e recusa as que houver: %s', async (_nome, id, partes) => {
    dele('Quero 14 dias'); parte(1); dela(promete(2)); parte(2); dela();
    expect(await responder(id, false, partes)).toEqual({ ok: true, reason: 'recusada' });
    expect(estado()).toEqual({ p1: 'recusado', p2: 'recusado' });
    // O ecrã segue a lista dele: a seguinte já está recusada.
    expect(await responder('p2', false, ['p1', 'p2'])).toMatchObject({ ok: true, already: true });
  });

  it('duas partes 2 ao mesmo tempo: conta a mais recente, venham por que ordem vierem, e recusar leva as duas', async () => {
    dele('Quero 14 dias'); parte(1); dela(promete(2)); parte(2);
    parte(2, { id: 'p2b' }); base.tabelas.coach_plan_items.at(-1).plan_id = 'p2b'; dela();
    const inicioDe = structuredClone(base.tabelas);
    for (const vira of [false, true]) {
      base.tabelas = structuredClone(inicioDe); base.escritas = 0;
      if (vira) base.tabelas.coach_plans.reverse();
      await nadaGravado('p1', true, ['p1', 'p2']);
      for (const id of ['p1', 'p2b']) expect(await responder(id, true, ['p1', 'p2b'])).toMatchObject({ ok: true });
      base.tabelas = structuredClone(inicioDe);
      expect(await responder('p1', false, ['p1', 'p2b'])).toMatchObject({ ok: true });
      expect(estado()).toEqual({ p1: 'recusado', p2: 'recusado', p2b: 'recusado' });
    }
  });

  it('o ecrã e o store dão sempre a mesma conta, em 3000 bases ao acaso', () => {
    let sem = 7;
    const rnd = (n) => { sem = (sem * 1103515245 + 12345) % 2147483648; return Math.floor((sem / 2147483648) * n); };
    for (let v = 0; v < 3000; v += 1) {
      base.tabelas.coach_plans = []; base.tabelas.coach_plan_items = []; base.tabelas.coach_messages = [];
      for (let k = 1 + rnd(5); k > 0; k -= 1) {
        const w = 1 + rnd(4);
        parte(w, { id: `a${k}`, race_id: rnd(6) ? 'r1' : null }); base.tabelas.coach_plan_items.at(-1).plan_id = `a${k}`;
        if (rnd(2)) dela(promete(w + 1, 2 + rnd(3)));
      }
      const { coach_plans: planos, coach_plan_items: itens, coach_messages: ditas } = base.tabelas;
      const vira = [...planos].reverse();
      const cadeia = rebuildPlanChain(planos, ditas, itens);
      for (const { id } of planos) {
        const conta = planPartsOf(id, vira, ditas, itens);
        const naCadeia = cadeia?.parts.some((x) => x.planId === id);
        expect([conta.ids, conta.promised]).toEqual(naCadeia ? [cadeia.parts.map((x) => x.planId), !!cadeia.continuation] : [[id], false]);
        expect(conta.sameChain).toContain(id);
      }
    }
  });

  it('só a promessa chegou: aceitar não grava; recusar a primeira parte é uma resposta normal', async () => {
    dele('Quero 14 dias'); parte(1); dela(promete(2));
    await nadaGravado('p1', true, ['p1']);
    expect(await responder('p1', false, ['p1'])).toEqual({ ok: true, reason: 'recusada' });
  });

  it('aberta na parte 2 com a 1 por rever, ou com uma lista que não é a dela: aceitar não grava nada', async () => {
    dele('Quero 14 dias'); parte(1); dela(promete(2)); parte(2); dela();
    await nadaGravado('p2', true, ['p2']);
    await nadaGravado('p1', true, ['p2', 'p1']);
    await nadaGravado('p1', true, ['p1', 'p2', 'p3']);
    await nadaGravado('p1', true, ['p2']);
  });

  it('uma parte refeita entretanto (a 2 recusada e outra no lugar dela): a lista antiga não serve', async () => {
    dele('Quero 14 dias'); parte(1); dela(promete(2)); parte(2, { status: 'recusado' }); dela(); dele('Troca um dia');
    parte(2, { id: 'p2b' }); base.tabelas.coach_plan_items.at(-1).plan_id = 'p2b'; dela();
    await nadaGravado('p1', true, ['p1', 'p2']);
    for (const id of ['p1', 'p2b']) expect(await responder(id, true, ['p1', 'p2b'])).toMatchObject({ ok: true });
  });

  it('a meio da resposta, uma parte nova já não a para: parar é que deixava metade', async () => {
    dele('Quero 14 dias'); parte(1); dela(promete(2)); parte(2); dela();
    expect(await responder('p1', true, ['p1', 'p2'])).toMatchObject({ ok: true });
    parte(3); dela();
    expect(await responder('p2', true, ['p1', 'p2'])).toMatchObject({ ok: true });
    expect(estado()).toEqual({ p3: 'proposto' });
  });

  it.each([true, false])('uma cadeia antiga de 5 partes, com a 6.ª prometida para lá do teto (aceitar: %s)', async (accept) => {
    const todas = [1, 2, 3, 4, 5];
    dele('Quero até à prova');
    todas.forEach((n) => { parte(n); dela(promete(n + 1, 6)); });
    const ids = todas.map((n) => `p${n}`);
    if (accept) await nadaGravado('p1', true, ids.slice(0, 4));
    for (const id of ids) expect(await responder(id, accept, ids)).toMatchObject({ ok: true });
  });

  it.each([true, false])('sem conseguir ler os planos ou as mensagens, não grava e diz «falhou» (aceitar: %s)', async (accept) => {
    dele('Quero 14 dias'); parte(1); dela(promete(2)); parte(2); dela();
    base.falhar = (tabela) => tabela === 'coach_messages';
    await nadaGravado('p1', accept, ['p1', 'p2'], 'falhou');
    base.falhar = (tabela, q) => tabela === 'coach_plans' && q.op === 'select' && q.cols.includes('race_id, period_start, period_end, created_at');
    await nadaGravado('p1', accept, ['p1', 'p2'], 'falhou');
  });

  it('45 planos mais novos já respondidos não escondem a proposta', async () => {
    parte(1); dela();
    for (let k = 0; k < 45; k += 1) parte(1, { id: `v${k}`, status: 'recusado' });
    expect(await responder('p1', true, ['p1'])).toMatchObject({ ok: true });
  });

  it.each([true, false])('uma proposta única normal segue, com uma só leitura dos planos e das mensagens (aceitar: %s)', async (accept) => {
    dele('Quero esta semana'); parte(1); dela();
    expect(await responder('p1', accept, ['p1'])).toMatchObject({ ok: true });
    expect(base.leituras.filter((x) => x === 'coach_messages')).toHaveLength(1);
  });

  it.each([true, false])('um plano só de refeições não muda nada, venha a lista que vier (aceitar: %s)', async (accept) => {
    parte(1); dela(promete(2)); parte(2, { kind: 'refeicao', race_id: null });
    expect(await responder('p2', accept, ['p2'])).toMatchObject({ ok: true });
    expect(base.leituras).not.toContain('coach_messages');
  });

  it('sem partes fica como hoje: aceita ou recusa a proposta pedida', async () => {
    dele('Quero 14 dias'); parte(1); dela(promete(2)); parte(2); dela();
    expect(await responder('p1', true)).toMatchObject({ ok: true });
    expect(await useAppStore.getState().respondToPlan('p2', false)).toBe(true);
    expect(estado()).toEqual({ p2: 'recusado' });
  });

  it('um aceite que ficou a meio acaba-se, mesmo com outra parte por mostrar', async () => {
    dele('Quero 14 dias'); parte(1, { accepted_at: '2026-12-24T21:00:00Z' }); dela(promete(2));
    expect(await responder('p1', true, ['p1'])).toMatchObject({ ok: true });
  });
});
