import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { it, expect, vi, describe } from 'vitest';

/* Revisão de 0500edbb, 14 (já em master; o mesmo mal que o Rui teve): parte 1 pendente, «Aceitar e ver próximos 7 dias», o
   pedido dá timeout, a resposta chega por sondagem e a Carol não gravou a parte 2. A folha reabria a parte 1 com «Parte 2
   de 2 … ao aceitar, o plano todo fica guardado», e «Aceitar plano» gravava só a semana 1. Agora, num turno de
   continuação sem proposta nova fora da cadeia, a folha não abre e a cadeia fica; a parte 1 fica por rever, como quando a
   resposta vem direta. Abri-la depois mostra «Parte 1 de 2» e volta a pedir a seguinte. */
vi.mock('../../lib/supabase', () => ({
  supabase: { from: vi.fn(), rpc: vi.fn(), auth: { getSession: vi.fn() } },
  invokeEdgeFunctionWithTimeout: vi.fn(),
}));
const { supabase, invokeEdgeFunctionWithTimeout } = await import('../../lib/supabase');
const { useAppStore } = await import('../../store');
const { default: Coach } = await import('./Coach');
const { ToastProvider } = await import('../shared/ToastProvider');
Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {});

const CONT = { from: '2026-12-07', to: '2026-12-13', part: 2, of: 2, until: '2026-12-13' };
const P1 = { id: 'p1', status: 'proposto', race_id: null, period_start: '2026-11-30', period_end: '2026-12-06', summary: 'Semana 1', created_at: '2026-11-29T10:00:00Z' };
const P2 = { id: 'p2', status: 'proposto', race_id: null, period_start: '2026-12-07', period_end: '2026-12-13', summary: 'Semana 2', created_at: '2026-11-29T10:05:00Z' };
const I1 = [{ id: 'i1', plan_id: 'p1', kind: 'corrida', planned_date: '2026-12-01', status: 'pendente' }];
const I2 = [{ id: 'i2', plan_id: 'p2', kind: 'corrida', planned_date: '2026-12-08', status: 'pendente' }];
const nota = () => screen.queryByTestId('plan-part-note')?.textContent ?? null;
const pedidosDeParte = () => invokeEdgeFunctionWithTimeout.mock.calls.filter((c) => /"plan_continuation"/.test(String(c[1]?.body))).length;
const passa = async (ms) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };

/* `modo`: 'sondagem' (o pedido dá timeout e a sondagem acha a resposta), 'tardia' (a sondagem desiste, com o lock livre,
   e a leitura tardia acha-a) ou 'direta' (a resposta vem no pedido, sem plan_proposed). `parte2`: a Carol gravou a parte 2. */
/* `semNaMensagem` (revisão de cfd45c37, 2): a mensagem do store sem o plan_continuation (a que a Carol prometeu fica só
   na base). Sem ela, a parte 1 reabria com «Aceitar plano», e o 1.º toque dava «Não consegui guardar a tua decisão…».
   'falha': o turno da continuação falha (um erro do servidor). */
const montar = (modo, parte2, semNaMensagem = false) => {
  const st = { pronta: false, aceites: [] };
  invokeEdgeFunctionWithTimeout.mockReset();
  invokeEdgeFunctionWithTimeout.mockImplementation((_f, o) => Promise.resolve(/"plan_continuation"/.test(String(o?.body))
    ? (modo === 'direta' ? { data: { model_message: { id: 'm9', content: 'Esta parte não saiu.' }, suggestions: [] }, error: null }
      : modo === 'falha' ? { data: null, error: 'erro do servidor', serverText: 'Não consegui agora.' }
        : { data: null, error: 'timeout', isTimeout: true })
    : { data: { skipped: true, reason: 'quiet_hours' }, error: null }));
  const q = (table) => {
    const b = {}; let cont = false;
    for (const m of ['select', 'eq', 'gt', 'order', 'limit', 'neq', 'in', 'is', 'retry', 'abortSignal']) b[m] = () => b;
    b.not = () => { cont = true; return b; };
    // Na sondagem o turno da Carol continua em curso; na tardia o lock aparece livre e a sondagem desiste.
    b.single = () => Promise.resolve({ data: { coach_chat_busy_since: modo === 'tardia' ? null : new Date().toISOString(), id: 'user-1' }, error: null });
    b.maybeSingle = b.single;
    b.then = (r, j) => Promise.resolve({ error: null, data: table !== 'coach_messages' ? [] : cont ? [{ id: 'm1', role: 'model', plan_continuation: CONT }]
      : st.pronta ? [{ id: 'm9', role: 'model', content: 'Esta parte não saiu.', created_at: new Date().toISOString(), plan_continuation: null }] : [] }).then(r, j);
    return b;
  };
  supabase.from.mockReset(); supabase.from.mockImplementation(q);
  window.localStorage.clear();
  const reloadCoachPlans = vi.fn(async () => {
    const planos = st.pronta && parte2 ? [P1, P2] : [P1];
    useAppStore.setState({ coachPlans: planos, coachPlanItems: st.pronta && parte2 ? [...I1, ...I2] : I1 });
    return planos;
  });
  useAppStore.setState({
    profile: { id: 'user-1', display_name: 'P' }, session: { user: { id: 'user-1' } },
    coachMessages: [{ id: 'm1', role: 'assistant', content: 'Semana 1.', ...(semNaMensagem ? null : { plan_continuation: CONT }) }], coachLoading: false, coachSuggestions: [], coachPlans: [P1], coachPlanItems: I1, coachGoalProposals: [],
    runs: [], meals: [], gymSessions: [], bodyAssessments: [], raceEvents: [], shoes: [], insightStates: {}, planAnswering: {},
    reloadCoachPlans, reloadCoachGoalProposals: vi.fn().mockResolvedValue([]),
    respondToPlan: vi.fn((id, a) => { st.aceites.push(id); return Promise.resolve(true); }),
    answerPlan: vi.fn((id, a) => { st.aceites.push(id); return Promise.resolve({ ok: true, reason: a ? 'aceite' : 'recusada' }); }),
  });
  return st;
};
const correr = async (modo, parte2, semNaMensagem = false) => {
  const st = montar(modo, parte2, semNaMensagem);
  render(<ToastProvider><Coach /></ToastProvider>);
  await passa(500);
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Proposta de plano por rever/ })); });
  await passa(500);
  expect(nota()).toMatch(/^Parte 1 de 2/);
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Aceitar e ver próximos 7 dias' })); });
  if (modo === 'tardia') { await passa(9000); st.pronta = true; await passa(16000); } else { await passa(5000); st.pronta = true; await passa(12000); }
  return st;
};

describe('continuação do plano: a resposta chega e a Carol não gravou a parte seguinte', () => {
  it.each([
    ['sondagem', false], ['tardia', false], ['direta', false],
    ['sondagem', true], ['tardia', true], ['direta', true], ['falha', true],
  ])('%s (a mensagem do store sem plan_continuation: %s): a folha não reabre a parte 1 como a última, e nada fica gravado', async (modo, semNaMensagem) => {
    vi.useFakeTimers();
    try {
      const st = await correr(modo, false, semNaMensagem);
      if (modo !== 'falha') expect(useAppStore.getState().coachMessages.some((m) => m.content === 'Esta parte não saiu.')).toBe(true);
      expect(nota()).toBeNull();
      expect(screen.queryByRole('button', { name: 'Aceitar plano' })).toBeNull();
      expect(st.aceites).toEqual([]);
      // A parte 1 fica por rever: abri-la mostra «Parte 1 de 2», e aceitar volta a pedir a seguinte.
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Proposta de plano por rever/ })); });
      await passa(500);
      expect(nota()).toMatch(/^Parte 1 de 2/);
      expect(screen.queryByRole('button', { name: 'Aceitar plano' })).toBeNull();
      const antes = pedidosDeParte();
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Aceitar e ver próximos 7 dias' })); });
      await passa(1000);
      expect(pedidosDeParte()).toBe(antes + 1);
      expect(st.aceites).toEqual([]);
    } finally { vi.useRealTimers(); }
  }, 30000);

  // O contrário: com a parte 2 gravada, a folha abre nela (como hoje), e «Aceitar plano» grava as duas.
  it.each(['sondagem', 'tardia'])('%s, com a parte 2 gravada: abre «Parte 2 de 2», e aceitar grava as duas', async (modo) => {
    vi.useFakeTimers();
    try {
      const st = await correr(modo, true);
      expect(nota()).toMatch(/^Parte 2 de 2/);
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Aceitar plano' })); });
      await passa(1000);
      expect(new Set(st.aceites)).toEqual(new Set(['p1', 'p2']));
    } finally { vi.useRealTimers(); }
  }, 30000);
});
