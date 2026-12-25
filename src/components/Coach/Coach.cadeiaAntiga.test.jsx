import React from 'react';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

/* Uma cadeia de 9 partes até à prova, deixada a meio antes do teto de duas semanas (pedido do Rui, 2026-12-25).
   Aceitar a parte à vista acaba o plano com todas as que há, sem pedir semanas para lá do teto. */
vi.mock('../../lib/supabase', () => ({
  supabase: { from: vi.fn(), rpc: vi.fn(), auth: { getSession: vi.fn() } },
  invokeEdgeFunctionWithTimeout: vi.fn(),
}));
const { supabase, invokeEdgeFunctionWithTimeout } = await import('../../lib/supabase');
const { useAppStore } = await import('../../store');
const { default: Coach } = await import('./Coach');
const { ToastProvider } = await import('../shared/ToastProvider');

Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {});

const mais = (iso, n) => new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10);
const inicio = (n) => mais('2026-10-26', 7 * (n - 1));
const PLANO = (n) => ({ id: `p${n}`, status: 'proposto', race_id: 'r1', period_start: inicio(n), period_end: mais(inicio(n), 6), summary: `Semana ${n}` });
// A mensagem da parte n promete a n + 1, até à prova.
const MENSAGEM = (n) => ({
  id: `m${n}`, role: 'model', content: `Aqui tens a semana ${n}.`, created_at: new Date().toISOString(),
  plan_continuation: { from: inicio(n + 1), to: mais(inicio(n + 1), 6), part: n + 1, of: 9, until: '2026-12-24' },
});
const ate = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1));
const pedidos = () => invokeEdgeFunctionWithTimeout.mock.calls.map((c) => JSON.parse(c[1].body)).filter((b) => b.plan_continuation).map((b) => b.plan_continuation);
const ACEITAR = /^Aceitar (plano|e ver próximos \d dias)$/;

let pendentes;
let respondToPlan;
const preparar = (n) => {
  pendentes = ate(n, PLANO);
  respondToPlan = vi.fn().mockResolvedValue(true);
  useAppStore.setState({
    profile: { id: 'user-1', display_name: 'P' }, session: { user: { id: 'user-1' } },
    coachMessages: ate(n, MENSAGEM), coachLoading: false, coachSuggestions: [], coachGoalProposals: [],
    coachPlans: pendentes, coachPlanItems: ate(9, (k) => ({ id: `i${k}`, plan_id: `p${k}`, kind: 'corrida', planned_date: inicio(k) })),
    runs: [], meals: [], gymSessions: [], bodyAssessments: [], raceEvents: [], shoes: [], insightStates: {},
    reloadCoachPlans: vi.fn().mockImplementation(() => { useAppStore.setState({ coachPlans: pendentes }); return Promise.resolve(pendentes); }),
    reloadCoachGoalProposals: vi.fn().mockResolvedValue([]),
    respondToPlan, answerPlan: (id, ok) => respondToPlan(id, ok).then(() => ({ ok: true, reason: ok ? 'aceite' : 'recusada' })), planAnswering: {},
  });
};
/* Aceita o que a folha mostrar até a decisão ficar gravada (a folha pode abrir na primeira parte ou na última). */
const aceitarAteAoFim = async () => {
  const vistas = [];
  fireEvent.click(await screen.findByRole('button', { name: /Proposta de plano por rever/ }));
  for (let i = 0; i < 12 && !respondToPlan.mock.calls.length; i += 1) {
    const botao = await screen.findByRole('button', { name: ACEITAR });
    vistas.push(screen.getByTestId('plan-part-note').textContent.match(/Parte \d+ de \d+/)[0]);
    await act(async () => { fireEvent.click(botao); });
    // A folha ignora toques logo a seguir a trocar de parte.
    await act(async () => { await new Promise((r) => { setTimeout(r, 750); }); });
  }
  return vistas;
};

describe('Coach — uma cadeia antiga a meio acaba na parte à vista', () => {
  beforeEach(() => {
    window.localStorage.clear();
    supabase.from.mockReset();
    invokeEdgeFunctionWithTimeout.mockReset();
    // O servidor novo: uma continuação é sempre a última (não vem plan_continuation).
    invokeEdgeFunctionWithTimeout.mockImplementation((_n, { body }) => {
      const c = JSON.parse(body).plan_continuation;
      if (c) pendentes = [...pendentes, PLANO(c.part)];
      return Promise.resolve({ data: { model_message: { id: `r${c?.part ?? 0}`, content: 'Aqui tens.' }, suggestions: [], ...(c ? { plan_proposed: true } : null) }, error: null });
    });
  });

  it('na parte 1: pede a segunda, que é a última, e aplica as duas', async () => {
    preparar(1);
    render(<ToastProvider><Coach /></ToastProvider>);
    expect(await aceitarAteAoFim()).toEqual(['Parte 1 de 2', 'Parte 2 de 2']);
    expect(pedidos()).toEqual([{ from: '2026-11-02', to: '2026-11-08', part: 2, of: 2, until: '2026-11-08' }]);
    await waitFor(() => expect(respondToPlan.mock.calls).toEqual([['p1', true], ['p2', true]]));
  }, 20000);

  it.each([2, 5])('na parte %i: não pede mais nenhuma e aplica todas por ordem', async (n) => {
    preparar(n);
    render(<ToastProvider><Coach /></ToastProvider>);
    expect((await aceitarAteAoFim()).at(-1)).toBe(`Parte ${n} de ${n}`);
    expect(pedidos()).toEqual([]);
    await waitFor(() => expect(respondToPlan.mock.calls).toEqual(ate(n, (k) => [`p${k}`, true])));
  }, 20000);
});
