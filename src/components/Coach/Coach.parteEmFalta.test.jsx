import React from 'react';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

/* O caso de 2026-12-24, com o store a sério e uma base em memória: ele pede o plano, aceita as partes uma a uma e,
   pelo meio, sai do Coach e volta. O servidor de então recusava a parte 1 ao propor a 2; o de agora não. */
const base = vi.hoisted(() => ({ tabelas: {}, t: 0, id: 0 }));
const agora = () => { base.t += 1000; return new Date(Date.UTC(2026, 11, 24, 20, 48) + base.t).toISOString(); };

function consulta(tabela) {
  const linhas = () => (base.tabelas[tabela] ||= []);
  const q = { op: 'select', filtros: [], um: false, ordem: null, max: Infinity, itens: false };
  const correr = () => {
    const hit = linhas().filter((r) => q.filtros.every((f) => f(r)));
    if (q.op === 'update') hit.forEach((r) => Object.assign(r, q.dados));
    if (q.op === 'delete') base.tabelas[tabela] = linhas().filter((r) => !hit.includes(r));
    if (q.op === 'insert') { linhas().push(...[q.dados].flat()); }
    let data = hit.map((r) => ({ ...r, ...(q.itens ? { coach_plan_items: (base.tabelas.coach_plan_items || []).filter((i) => i.plan_id === r.id) } : null) }));
    if (q.ordem) data.sort((a, b) => String(a[q.ordem[0]]).localeCompare(String(b[q.ordem[0]])) * (q.ordem[1] ? 1 : -1));
    data = data.slice(0, q.max);
    return { data: q.um ? data[0] ?? null : data, error: null };
  };
  const f = (fn) => { q.filtros.push(fn); return c; };
  const c = {
    select: (cols = '') => { q.itens = String(cols).includes('coach_plan_items('); return c; },
    update: (d) => { q.op = 'update'; q.dados = d; return c; },
    insert: (d) => { q.op = 'insert'; q.dados = d; return c; },
    upsert: () => c,
    delete: () => { q.op = 'delete'; return c; },
    eq: (k, v) => f((r) => r[k] === v), neq: (k, v) => f((r) => r[k] !== v),
    gt: (k, v) => f((r) => r[k] > v), gte: (k, v) => f((r) => r[k] >= v),
    lt: (k, v) => f((r) => r[k] < v), lte: (k, v) => f((r) => r[k] <= v),
    in: (k, v) => f((r) => v.includes(r[k])), is: (k, v) => f((r) => (r[k] ?? null) === v),
    not: (k, op, v) => f((r) => (op === 'in' ? !v.replace(/[()]/g, '').split(',').includes(r[k]) : (r[k] ?? null) !== v)),
    or: () => c, range: () => c,
    order: (k, o) => { q.ordem = [k, o?.ascending !== false]; return c; },
    limit: (n) => { q.max = n; return c; },
    single: () => { q.um = true; return c; }, maybeSingle: () => { q.um = true; return c; },
    then: (a, b) => Promise.resolve().then(correr).then(a, b),
  };
  return c;
}
vi.mock('../../lib/supabase', () => ({
  supabase: { from: (t) => consulta(t), rpc: vi.fn().mockResolvedValue({ data: null, error: null }), auth: { getSession: vi.fn().mockResolvedValue({ data: { session: null } }) } },
  invokeEdgeFunctionWithTimeout: vi.fn(),
  logAppEvent: vi.fn(),
}));
const { invokeEdgeFunctionWithTimeout } = await import('../../lib/supabase');
const { useAppStore } = await import('../../store');
const { default: Coach } = await import('./Coach');
const { ToastProvider } = await import('../shared/ToastProvider');
Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {});

const PROVA = '2027-02-07';
const PARTES = 2;
const mais = (iso, n) => new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10);
const inicio = (n) => mais('2026-12-25', 7 * (n - 1));
const planos = () => base.tabelas.coach_plans;
const ditas = () => base.tabelas.coach_messages.filter((m) => m.role === 'user').map((m) => m.content);
const treinosAceites = () => base.tabelas.coach_plan_items.filter((i) => planos().some((p) => p.id === i.plan_id && p.status === 'aceite')).map((i) => i.planned_date).sort();

let recusaAParte1;
function servidor(_nome, { body }) {
  const { message, plan_continuation: pedida } = JSON.parse(body);
  if (!message && !pedida) return Promise.resolve({ data: { skipped: 'targets_ok' }, error: null });
  if (message) base.tabelas.coach_messages.push({ id: `m${base.id += 1}`, user_id: 'u1', role: 'user', content: message, created_at: agora() });
  // Uma troca escrita a meio: a segunda semana refeita, sem mexer na que ele já aceitou.
  const troca = !!message && /trocar um dia/i.test(message);
  const n = pedida ? pedida.part : troca ? 2 : /quero treino/i.test(message) ? 1 : 0;
  let promessa = null;
  if (n) {
    if (n === 1 || recusaAParte1) planos().filter((p) => p.status === 'proposto' && (n === 1 || p.period_end === PROVA)).forEach((p) => { p.status = 'recusado'; });
    if (troca) planos().filter((p) => p.status === 'proposto' && p.period_end >= inicio(2)).forEach((p) => { p.status = 'recusado'; });
    const id = troca ? 'p2b' : `p${n}`;
    // O servidor de então gravava a parte 1 com o período até à prova.
    planos().push({ id, user_id: 'u1', status: 'proposto', race_id: 'r1', supersedes_plan_id: null, accepted_at: null, summary: `Semana ${n}`, period_start: inicio(n), period_end: n === 1 && recusaAParte1 ? PROVA : mais(inicio(n), 6), created_at: agora() });
    base.tabelas.coach_plan_items.push(...[1, 3].map((d) => ({ id: `${id}-${d}`, user_id: 'u1', plan_id: id, planned_date: mais(inicio(n), d), kind: 'corrida', status: 'pendente', training_type: 'continuo' })));
    if (n < PARTES) promessa = { from: inicio(n + 1), to: mais(inicio(n + 1), 6), part: n + 1, of: PARTES, until: mais(inicio(PARTES), 6) };
  }
  const row = { id: `m${base.id += 1}`, user_id: 'u1', role: 'model', content: 'Aqui tens.', created_at: agora(), plan_continuation: promessa };
  base.tabelas.coach_messages.push(row);
  return Promise.resolve({ data: { model_message: row, suggestions: [], plan_proposed: n > 0, ...(promessa ? { plan_continuation: promessa } : null) }, error: null });
}
const abrir = () => render(<ToastProvider><Coach /></ToastProvider>);
const carregar = () => useAppStore.setState({ coachMessages: structuredClone(base.tabelas.coach_messages), coachPlans: structuredClone(planos()), coachPlanItems: structuredClone(base.tabelas.coach_plan_items) });
const espera = (ms) => act(async () => { await new Promise((r) => { setTimeout(r, ms); }); });
const aceitar = async () => {
  const b = await screen.findByRole('button', { name: /^Aceitar (plano|e ver próximos \d dias)$/ }, { timeout: 5000 });
  await act(async () => { fireEvent.click(b); });
  await espera(750);
};
/** O pedido e as partes todas; `sair`: fecha o Coach depois de chegar a última, e volta. */
async function percurso({ sair }) {
  const ecra = abrir();
  fireEvent.change(screen.getByPlaceholderText('Escreve a tua pergunta...'), { target: { value: 'Quero treino no dia 26 e 27' } });
  fireEvent.keyDown(screen.getByPlaceholderText('Escreve a tua pergunta...'), { key: 'Enter' });
  if (!base.tabelas.coach_messages.length) await act(async () => { fireEvent.click(screen.getByRole('button', { name: /enviar/i })); });
  for (let n = 1; n < PARTES; n += 1) await aceitar();
  await screen.findByRole('button', { name: 'Aceitar plano' }, { timeout: 5000 });
  if (sair) {
    ecra.unmount();
    carregar();
    abrir();
    fireEvent.click(await screen.findByRole('button', { name: /Proposta de plano por rever/ }));
    await espera(750);
    for (let n = 0; n < PARTES && !screen.queryByRole('button', { name: 'Aceitar plano' }); n += 1) await aceitar();
  }
  await aceitar();
}

describe('Coach — a primeira semana nunca se perde sem se dizer', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    Object.assign(base, { t: 0, id: 0 });
    base.tabelas = {
      coach_messages: [], race_events: [{ id: 'r1', user_id: 'u1', name: 'Meia', date: PROVA, status: 'agendada' }],
      coach_plans: [{ id: 'bloco', user_id: 'u1', status: 'aceite', race_id: 'r1', period_start: '2026-11-30', period_end: PROVA, accepted_at: '2026-11-29T10:00:00Z', created_at: '2026-11-29T10:00:00Z', summary: 'Bloco' }],
      coach_plan_items: [{ id: 'antes', user_id: 'u1', plan_id: 'bloco', planned_date: '2026-12-20', kind: 'corrida', status: 'concluido' }],
    };
    invokeEdgeFunctionWithTimeout.mockReset();
    invokeEdgeFunctionWithTimeout.mockImplementation(servidor);
    useAppStore.setState({
      profile: { id: 'u1', display_name: 'P' }, session: { user: { id: 'u1' } }, coachLoading: false, coachSuggestions: [], coachGoalProposals: [],
      runs: [], meals: [], gymSessions: [], bodyAssessments: [], raceEvents: base.tabelas.race_events, shoes: [], insightStates: {}, planAnswering: {},
      loadDailySummary: vi.fn().mockResolvedValue(null),
    });
    carregar();
  });

  it.each([false, true])('com a cadeia inteira, aceita as semanas todas (sair e voltar: %s)', async (sair) => {
    recusaAParte1 = false;
    await percurso({ sair });
    await waitFor(() => expect(ditas()).toContain('Aceitei o plano.'));
    expect(treinosAceites()).toEqual(['2026-12-20', ...Array.from({ length: PARTES }, (_, i) => [mais(inicio(i + 1), 1), mais(inicio(i + 1), 3)]).flat()]);
    expect(planos().map((p) => [p.id, p.status])).toEqual([['bloco', 'aceite']]);
  }, 30000);

  it.each([false, true])('com a parte 1 recusada no servidor, não grava nada e não diz «Aceitei o plano.» (sair e voltar: %s)', async (sair) => {
    recusaAParte1 = true;
    await percurso({ sair });
    expect(await screen.findByText(/Não consegui guardar a tua decisão|já não está ativa/)).toBeInTheDocument();
    expect(treinosAceites()).toEqual(['2026-12-20']);
    expect(planos().filter((p) => p.id !== 'bloco').map((p) => [p.id, p.status])).toEqual([['p1', 'recusado'], ...Array.from({ length: PARTES - 1 }, (_, i) => [`p${i + 2}`, 'proposto'])]);
    expect(ditas()).not.toContain('Aceitei o plano.');
  }, 30000);

  it.each([false, true])('aceita a 1, vê a 2 e escreve a pedir uma troca: ficam as duas semanas (sair e voltar: %s)', async (sair) => {
    recusaAParte1 = false;
    const ecra = abrir();
    const escrever = async (texto) => {
      const antes = base.tabelas.coach_messages.length;
      fireEvent.change(screen.getByPlaceholderText('Escreve a tua pergunta...'), { target: { value: texto } });
      fireEvent.keyDown(screen.getByPlaceholderText('Escreve a tua pergunta...'), { key: 'Enter' });
      if (base.tabelas.coach_messages.length === antes) await act(async () => { fireEvent.click(screen.getByRole('button', { name: /enviar/i })); });
      await espera(750);
    };
    await escrever('Quero treino no dia 26 e 27');
    await aceitar();
    await screen.findByRole('button', { name: 'Aceitar plano' }, { timeout: 5000 });
    await escrever('Dá para trocar um dia desta semana?');
    if (sair) {
      ecra.unmount();
      carregar();
      abrir();
      await espera(300);
    }
    for (let n = 0; n < 4 && planos().some((p) => p.status === 'proposto'); n += 1) {
      const porRever = screen.queryByRole('button', { name: /Proposta de plano por rever/ });
      if (!screen.queryByRole('button', { name: /^Aceitar/ }) && porRever) { fireEvent.click(porRever); await espera(750); }
      await aceitar();
    }
    expect(treinosAceites()).toEqual(['2026-12-20', '2026-12-26', '2026-12-28', '2027-01-02', '2027-01-04']);
    expect(ditas()).toContain('Aceitei o plano.');
  }, 30000);

  it('aceitar a semana da prova, de amanhã à véspera, junta-a ao bloco e o dia da prova fica', async () => {
    base.tabelas.coach_plan_items.push({ id: 'prova', user_id: 'u1', plan_id: 'bloco', planned_date: PROVA, kind: 'corrida', training_type: 'prova', status: 'pendente' });
    planos().push({ id: 'sp', user_id: 'u1', status: 'proposto', race_id: 'r1', supersedes_plan_id: null, accepted_at: null, summary: 'Semana da prova', period_start: '2027-02-05', period_end: '2027-02-06', created_at: agora() });
    base.tabelas.coach_plan_items.push({ id: 'sp-1', user_id: 'u1', plan_id: 'sp', planned_date: '2027-02-06', kind: 'corrida', training_type: 'ativacao', status: 'pendente' });
    carregar();
    await act(async () => { await useAppStore.getState().respondToPlan('sp', true); });
    expect(treinosAceites()).toEqual(['2026-12-20', '2027-02-06', PROVA]);
    expect(planos().filter((p) => p.status === 'aceite').map((p) => [p.id, p.period_end])).toEqual([['bloco', PROVA]]);
  });

  // Uma proposta já gravada pelo servidor de antes: os treinos que muda, mais o item da prova.
  it.each([
    ['1 e 3/1, com 5 e 7/1 marcados', ['2027-01-01', '2027-01-03'], ['2026-12-25', '2027-01-01', '2027-01-03', '2027-01-05', '2027-01-07', PROVA], []],
    ['25 e 27/12', ['2026-12-25', '2026-12-27'], ['2026-12-25', '2026-12-27', '2027-01-05', '2027-01-07', PROVA], []],
    ['com uma secundária a 6/1', ['2026-12-25', '2026-12-31'], ['2026-12-25', '2026-12-31', '2027-01-04', '2027-01-06', '2027-01-07', PROVA], ['2027-01-06']],
  ])('mudar só alguns dias não apaga os que vêm depois, e a prova fica uma vez: %s', async (_nome, muda, ficam, outras) => {
    const item = (plan_id, d, training_type) => ({ id: `${plan_id}-${d}`, user_id: 'u1', plan_id, planned_date: d, kind: 'corrida', training_type, status: 'pendente' });
    const provas = [...outras, PROVA];
    const velhos = ficam.filter((d) => !provas.includes(d) && !(muda.includes(d) && d !== muda[0]));
    base.tabelas.coach_plan_items.push(...velhos.map((d) => item('bloco', d, 'continuo')), ...provas.map((d) => item('bloco', d, 'prova')));
    planos().push({ id: 'nova', user_id: 'u1', status: 'proposto', race_id: 'r1', supersedes_plan_id: null, accepted_at: null, summary: 'Muda', period_start: muda[0], period_end: PROVA, created_at: agora() });
    base.tabelas.coach_plan_items.push(...muda.map((d) => item('nova', d, 'continuo')), ...provas.map((d) => item('nova', d, 'prova')));
    carregar();
    await act(async () => { await useAppStore.getState().respondToPlan('nova', true); });
    expect(treinosAceites()).toEqual(['2026-12-20', ...ficam]);
    expect(base.tabelas.coach_plan_items.filter((i) => i.plan_id === 'bloco' && i.id.startsWith('nova-')).length).toBe(muda.length + provas.length);
  });
});
