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
    // Os treinos lidos (sliceRead): sem isto, dataPending desligado e nada carregado é o caso «presos».
    loadedSlices: { training: true },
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

/* 20.ª crítica, P3 2: «Não consegui mudar o plano» ficava à vista ao lado de «Treino tirado do plano.» quando a
   repetição resultava. O erro sai quando a repetição resulta; uma falha nova substitui a antiga. */
describe('o erro do conserto, depois de tentar outra vez', () => {
  const ERRO = 'Não consegui mudar o plano. Tenta outra vez.';
  it('sai quando a repetição resulta', async () => {
    const cancel = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
    useAppStore.setState({ raceEvents: [PROVA], coachPlans: [PLANO], coachPlanItems: [ITEM_PROVA, RODAGEM], cancelPlanItem: cancel });
    await renderHome();
    fireEvent.click(screen.getByRole('button', { name: 'Tirar a rodagem do dia da prova' }));
    await screen.findByText(ERRO);
    fireEvent.click(await screen.findByRole('button', { name: 'Tirar a rodagem do dia da prova' }));
    await screen.findByText('Treino tirado do plano.');
    expect(screen.queryByText(ERRO)).toBeNull();
  });
  it('o contrário: a falha outra vez deixa um só erro', async () => {
    useAppStore.setState({ raceEvents: [PROVA], coachPlans: [PLANO], coachPlanItems: [ITEM_PROVA, RODAGEM], cancelPlanItem: vi.fn().mockResolvedValue(false) });
    await renderHome();
    fireEvent.click(screen.getByRole('button', { name: 'Tirar a rodagem do dia da prova' }));
    await screen.findByText(ERRO);
    fireEvent.click(await screen.findByRole('button', { name: 'Tirar a rodagem do dia da prova' }));
    await waitFor(() => expect(useAppStore.getState().cancelPlanItem).toHaveBeenCalledTimes(2));
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(screen.getAllByText(ERRO)).toHaveLength(1);
  });
});

/* 20.ª crítica, P2: o botão principal do dia, quando é o conserto, ficava fora da procura do foco. Falhado,
   o foco ia ao primeiro conserto da página; depois do «Anular», também, e um Enter mudava outro item. */
describe('o conserto no botão principal do dia', () => {
  const HOJE_FORTE = { id: 'ih', plan_id: 'p1', planned_date: today, kind: 'corrida', training_type: 'intervalos', status: 'pendente' };
  const VESPERA = { raceEvents: [PROVA], coachPlans: [PLANO], coachPlanItems: [HOJE_FORTE, ITEM_PROVA, RODAGEM] };
  const principal = () => document.querySelector('[data-testid="home-v2-action"]');

  it('falhado, o foco volta ao botão principal, e não ao primeiro conserto', async () => {
    useAppStore.setState({ ...VESPERA, easePlanItem: vi.fn().mockResolvedValue(null) });
    await renderHome();
    expect(principal()).toHaveAttribute('data-fix-item', 'ih');
    fireEvent.click(principal());
    await screen.findByText('Não consegui mudar o plano. Tenta outra vez.');
    await waitFor(() => expect(document.activeElement).toBe(principal()));
  });

  it('depois do «Anular», o foco vai ao mesmo item, e não a «Tirar a rodagem do dia da prova»', async () => {
    useAppStore.setState({ ...VESPERA, easePlanItem: vi.fn().mockResolvedValue({ training_type: 'intervalos' }), undoEasePlanItem: vi.fn().mockResolvedValue(true) });
    await renderHome();
    expect(screen.getByRole('button', { name: 'Tirar a rodagem do dia da prova' })).toBeInTheDocument();
    fireEvent.click(principal());
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }));
    await screen.findByText('Anulado.');
    await waitFor(() => expect(document.activeElement).toBe(principal()));
  });
});
