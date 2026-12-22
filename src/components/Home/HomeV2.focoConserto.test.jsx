import React from 'react';
import { render, screen, act, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';

// O HomeV2 é lazy no Home: pré-carregado, o primeiro findBy não espera pela importação.
beforeAll(async () => { await import('./HomeV2'); }, 30000);
import { useAppStore } from '../../store';
import { todayISO, addDaysISO } from '../../lib/utils';
import { ToastProvider } from '../shared/ToastProvider';
import { setDesignV2 } from '../../utils/designV2';
import Home from './Home';

/* O aviso grave fica visível (7.ª crítica, P1):
   · o treino no dia da prova tira-se com um toque, «Tirar a rodagem do dia da prova» (decisão do
     Rui), sem mandar para o chat;
   · um aviso grave que não sobe ao topo (a carga) ocupa o lugar da linha da Carol, com a ação dele. */

// Os avisos são os do useCarolNotices de verdade, menos quando o teste os troca (`trocar`).
let trocar = null;
vi.mock('../BI/useCarolNotices', async () => {
  const real = await vi.importActual('../BI/useCarolNotices');
  return { default: () => { const n = real.default(); return trocar ? trocar(n) : n; } };
});

const today = todayISO();
const tomorrow = addDaysISO(today, 1);

const baseState = {
  profile: { id: 'user-1', display_name: 'Rui', calorie_goal: 2400, protein_goal: 160 },
  meals: [{ id: 'm1', date: today }],
  waterLogs: [], runs: [], gymSessions: [], bodyAssessments: [], shoes: [], insightStates: {},
  dailySummary: null, dailySummaryLoading: false, dailySummaryNotice: null, dailyCheckins: [],
  raceEvents: [], coachPlans: [], coachPlanItems: [], coachGoalProposals: [],
  impressionShown: new Set(), impressionDismissed: new Set(),
};

beforeEach(() => {
  trocar = null;
  window.localStorage.clear();
  useAppStore.setState({
    ...baseState,
    setActiveTab: vi.fn(() => true), setEditingRaceId: vi.fn(), setOpenCreationMode: vi.fn(),
    setCoachIntent: vi.fn(), loadDailySummary: vi.fn().mockResolvedValue(null), logImpression: vi.fn(),
  });
});
afterEach(() => act(() => setDesignV2(false)));

async function renderHome() {
  act(() => setDesignV2(true));
  render(<ToastProvider><Home /></ToastProvider>);
  await screen.findByTestId('home-v2', {}, { timeout: 15000 });
}

const PROVA = { id: 'r1', date: tomorrow, name: 'Corrida do Tejo', status: 'agendada', distance_km: 10 };
const PLANO = { id: 'p1', status: 'aceite', period_start: today, period_end: addDaysISO(today, 7) };
const ITEM_PROVA = { id: 'ip', plan_id: 'p1', planned_date: tomorrow, kind: 'corrida', training_type: 'prova', status: 'pendente' };
const RODAGEM = { id: 'i18', plan_id: 'p1', planned_date: tomorrow, kind: 'corrida', training_type: 'longo', target_distance_km: 18, status: 'pendente' };

/* 4.ª revisão da 19.ª: o conserto que falha tarde só foca o botão se o foco se perdeu. */
describe('o conserto do plano que falha tarde', () => {
  it('quem entretanto escreve noutro campo não perde o foco', async () => {
    let falhar;
    useAppStore.setState({ raceEvents: [PROVA], coachPlans: [PLANO], coachPlanItems: [ITEM_PROVA, RODAGEM], cancelPlanItem: vi.fn(() => new Promise((r) => { falhar = () => r(false); })) });
    await renderHome();
    const campo = document.createElement('textarea'); document.body.appendChild(campo);
    fireEvent.click(screen.getByRole('button', { name: 'Tirar a rodagem do dia da prova' }));
    campo.focus();
    await act(async () => { falhar(); });
    await screen.findByText('Não consegui mudar o plano. Tenta outra vez.');
    await act(() => new Promise((r) => setTimeout(r, 100)));
    const ativo = document.activeElement; campo.remove();
    expect(ativo).toBe(campo);
  });
});
