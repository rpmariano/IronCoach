import React from 'react';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';

// O HomeV2 é lazy no Home: pré-carregado, o primeiro findBy não espera pela importação (2026-12-07).
beforeAll(async () => { await import('./HomeV2'); }, 30000);
import { useAppStore } from '../../store';
import { ToastProvider } from '../shared/ToastProvider';
import { setDesignV2 } from '../../utils/designV2';
import Home from './Home';
import { weekTitle, dayTitle, weekDayKind } from './HomeV2';

/* A faixa «Esta semana» do Início (2026-12-07): desliza entre semanas, os dias são botões e o dia
   escolhido aparece no lugar do «Hoje». Relógio congelado: segunda, 7 de dezembro de 2026. */

const PLANO = {
  coachPlans: [{ id: 'p1', status: 'aceite', period_start: '2026-11-30', period_end: '2026-12-13' }],
  coachPlanItems: [
    { id: 'i1', plan_id: 'p1', planned_date: '2026-12-01', kind: 'corrida', training_type: 'continuo', target_distance_km: 8, status: 'concluido' },
    { id: 'i2', plan_id: 'p1', planned_date: '2026-12-03', kind: 'ginasio', training_type: 'forca', status: 'pendente' },
    { id: 'i3', plan_id: 'p1', planned_date: '2026-12-07', kind: 'corrida', training_type: 'continuo', target_distance_km: 6, status: 'pendente' },
    { id: 'i4', plan_id: 'p1', planned_date: '2026-12-09', kind: 'corrida', training_type: 'longo', target_distance_km: 14, status: 'pendente' },
  ],
};
const CORRIDA = { id: 'r1', date: '2026-12-01', distance_km: 8.2, duration_seconds: 2700, run_type: 'continuo' };

const baseState = {
  profile: { id: 'user-1', display_name: 'Rui', calorie_goal: 2400, protein_goal: 160 },
  meals: [], waterLogs: [], runs: [], gymSessions: [], bodyAssessments: [], shoes: [], insightStates: {}, dailyCheckins: [],
  dailySummary: null, dailySummaryLoading: false,
  raceEvents: [], coachPlans: [], coachPlanItems: [], coachGoalProposals: [],
  impressionShown: new Set(), impressionDismissed: new Set(),
};

let setActiveTab; let setPendingCalendarDate;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 7, 10, 0));
  window.localStorage.clear();
  setActiveTab = vi.fn(() => true); setPendingCalendarDate = vi.fn();
  useAppStore.setState({
    ...baseState, ...PLANO, runs: [CORRIDA],
    setActiveTab, setPendingCalendarDate, setCoachIntent: vi.fn(), setEditingRaceId: vi.fn(), setOpenCreationMode: vi.fn(),
    loadDailySummary: vi.fn().mockResolvedValue(null),
  });
});
afterEach(() => {
  act(() => setDesignV2(false));
  vi.useRealTimers();
});

async function renderHome() {
  act(() => setDesignV2(true));
  render(<ToastProvider><Home /></ToastProvider>);
  await screen.findByTestId('home-v2', {}, { timeout: 15000 });
}
const dias = () => screen.getAllByTestId('home-v2-week-day');

describe('títulos', () => {
  it('weekTitle', () => {
    expect(weekTitle(0, '2026-12-07')).toBe('Esta semana');
    expect(weekTitle(-1, '2026-11-30')).toBe('Semana passada');
    expect(weekTitle(1, '2026-12-14')).toBe('Próxima semana');
    expect(weekTitle(-2, '2026-11-23')).toBe('23 a 29 nov');
    expect(weekTitle(3, '2026-12-28')).toBe('28 dez a 3 jan');
  });
  it('dayTitle', () => {
    expect(dayTitle('2026-12-07', '2026-12-07')).toBe('Hoje');
    expect(dayTitle('2026-12-06', '2026-12-07')).toBe('Ontem');
    expect(dayTitle('2026-12-08', '2026-12-07')).toBe('Amanhã');
    expect(dayTitle('2026-12-09', '2026-12-07')).toBe('qua, 9 dez');
  });
  it('weekDayKind conta o que foi registado sem plano', () => {
    expect(weekDayKind([], false, { runs: [CORRIDA], gym: [] })).toBe('corrida');
    expect(weekDayKind([], false, { runs: [], gym: [{ id: 'g' }] })).toBe('ginasio');
    expect(weekDayKind([], false, null)).toBe('livre');
  });
});

describe('Início v2 — a faixa da semana', () => {
  it('hoje vem escolhido, e sem o «Voltar a hoje»', async () => {
    await renderHome();
    expect(screen.getByTestId('home-v2-week-title')).toHaveTextContent('Esta semana');
    expect(dias()[0]).toHaveAttribute('aria-pressed', 'true');
    expect(dias()[0]).toHaveAccessibleName(/segunda, hoje: corrida/i);
    expect(screen.getByTestId('home-v2-day-title')).toHaveTextContent('Hoje');
    expect(screen.queryByTestId('home-v2-back-today')).toBeNull();
  });

  it('as setas mudam de semana; o resumo do dia vem do plano e dos registos', async () => {
    await renderHome();
    fireEvent.click(screen.getByTestId('home-v2-week-prev'));
    expect(screen.getByTestId('home-v2-week-title')).toHaveTextContent('Semana passada');
    // Terça, 1 dez: corrida feita; quinta, 3 dez: ginásio.
    expect(dias()[1]).toHaveAccessibleName(/terça: corrida, feito/i);
    expect(dias()[3]).toHaveAccessibleName(/quinta: ginásio/i);
    expect(screen.getByTestId('home-v2-back-today')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('home-v2-week-next'));
    fireEvent.click(screen.getByTestId('home-v2-week-next'));
    expect(screen.getByTestId('home-v2-week-title')).toHaveTextContent('Próxima semana');
    fireEvent.click(screen.getByTestId('home-v2-week-next'));
    expect(screen.getByTestId('home-v2-week-title')).toHaveTextContent('21 a 27 dez');
  });

  it('deslizar para a direita vai à semana anterior; um deslize vertical não muda nada', async () => {
    await renderHome();
    const faixa = screen.getByTestId('home-v2-week');
    fireEvent.pointerDown(faixa, { clientX: 300, clientY: 10 });
    fireEvent.pointerUp(faixa, { clientX: 300, clientY: 200 });
    expect(screen.getByTestId('home-v2-week-title')).toHaveTextContent('Esta semana');
    fireEvent.pointerDown(faixa, { clientX: 100, clientY: 10 });
    fireEvent.pointerUp(screen.getByTestId('home-v2-week'), { clientX: 220, clientY: 20 });
    expect(screen.getByTestId('home-v2-week-title')).toHaveTextContent('Semana passada');
    const nova = screen.getByTestId('home-v2-week');
    fireEvent.pointerDown(nova, { clientX: 220, clientY: 10 });
    fireEvent.pointerUp(nova, { clientX: 100, clientY: 20 });
    expect(screen.getByTestId('home-v2-week-title')).toHaveTextContent('Esta semana');
  });

  it('escolher um dia passado mostra o plano com o estado e o que foi registado, sem as ações de hoje', async () => {
    await renderHome();
    fireEvent.click(screen.getByTestId('home-v2-week-prev'));
    fireEvent.click(dias()[1]);
    expect(dias()[1]).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('home-v2-day-title')).toHaveTextContent('ter, 1 dez');
    expect(screen.getByTestId('home-v2-day-state')).toHaveTextContent('Feito');
    expect(within(screen.getByTestId('home-v2-day-records')).getByText(/8[,.]2/)).toBeInTheDocument();
    expect(screen.queryByTestId('home-v2-today')).toBeNull();
    // Quinta: o ginásio ficou por fazer.
    fireEvent.click(dias()[3]);
    expect(screen.getByTestId('home-v2-day-state')).toHaveTextContent('Falhado');
    fireEvent.click(screen.getByTestId('home-v2-day-calendar'));
    expect(setPendingCalendarDate).toHaveBeenCalledWith('2026-12-03');
    expect(setActiveTab).toHaveBeenCalledWith('calendario');
  });

  it('uma caminhada não conta como «corrida, feito»', async () => {
    useAppStore.setState({ coachPlans: [], coachPlanItems: [], runs: [{ id: 'w1', date: '2026-12-08', kind: 'treino', training_type: 'caminhada', distance_km: 4, duration_seconds: 2700 }] });
    await renderHome();
    expect(dias()[1]).toHaveAccessibleName(/terça: livre/i);
    expect(dias()[1]).not.toHaveAccessibleName(/feito/);
  });

  it('uma prova noutra semana, sem item no plano, é dia de prova na faixa e no dia escolhido', async () => {
    useAppStore.setState({ raceEvents: [{ id: 'rx', name: 'São Silvestre', date: '2026-12-31', status: 'agendada', distance_km: 10 }] });
    await renderHome();
    fireEvent.click(screen.getByTestId('home-v2-week-next'));
    fireEvent.click(screen.getByTestId('home-v2-week-next'));
    fireEvent.click(screen.getByTestId('home-v2-week-next'));
    expect(screen.getByTestId('home-v2-week-title')).toHaveTextContent('28 dez a 3 jan');
    expect(dias()[3]).toHaveAccessibleName(/quinta: prova/i);
    fireEvent.click(dias()[3]);
    expect(screen.getByTestId('home-v2-day-race')).toHaveTextContent('Dia de prova: São Silvestre');
  });

  it('num dia passado, a análise da Carol que pede conversa tem «Falar com a Carol» e «Dispensar», sem Editar nem Eliminar', async () => {
    useAppStore.setState({ runs: [{ ...CORRIDA, coach_notes: 'Ritmo alto para um contínuo. Queres adaptar o plano?' }] });
    await renderHome();
    fireEvent.click(screen.getByTestId('home-v2-week-prev'));
    fireEvent.click(dias()[1]);
    const recs = screen.getByTestId('home-v2-day-records');
    expect(within(recs).getByTestId('carol-intervention-talk-r1')).toBeInTheDocument();
    expect(within(recs).getByTestId('carol-intervention-dismiss-r1')).toBeInTheDocument();
    expect(within(recs).queryByRole('button', { name: /^Eliminar/ })).toBeNull();
    expect(within(recs).queryByRole('button', { name: /^Editar/ })).toBeNull();
  });

  it('amanhã: «Amanhã» e «Por fazer»; «Voltar a hoje» repõe tudo', async () => {
    await renderHome();
    fireEvent.click(dias()[2]);
    expect(screen.getByTestId('home-v2-day-title')).toHaveTextContent('qua, 9 dez');
    expect(screen.getByTestId('home-v2-day-state')).toHaveTextContent('Por fazer');
    fireEvent.click(dias()[1]);
    expect(screen.getByTestId('home-v2-day-title')).toHaveTextContent('Amanhã');
    fireEvent.click(screen.getByTestId('home-v2-week-next'));
    fireEvent.click(screen.getByTestId('home-v2-back-today'));
    expect(screen.getByTestId('home-v2-week-title')).toHaveTextContent('Esta semana');
    expect(screen.getByTestId('home-v2-day-title')).toHaveTextContent('Hoje');
    expect(dias()[0]).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('home-v2-today')).toBeInTheDocument();
    expect(screen.queryByTestId('home-v2-back-today')).toBeNull();
  });
});
