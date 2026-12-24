import React from 'react';
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { MEAL_ONLY_CATEGORY } from '@formulas/mealSuggestions.ts';
import { useAppStore } from '../../store';
import { ToastProvider } from '../shared/ToastProvider';
import { setDesignV2 } from '../../utils/designV2';
import { mealIntoDay } from '../../utils/planMeals';
import Home from './Home';
import PlanoScreen from './PlanoScreen';
import Calendar from '../Calendar/Calendar';

/* Um dia com treino que recebeu as refeições de uma proposta só de refeições (2026-12-24) continua a
   ser um dia de treino nos três ecrãs: nunca «Descanso» nem «Sem treino planeado». */

const DIA = '2026-12-16';
const TREINO = { id: 't1', plan_id: 'p1', planned_date: DIA, kind: 'corrida', training_type: 'longo', target_distance_km: 16, status: 'pendente', created_at: '2026-12-01', meal_suggestion: null, meal_macros: null };
const REFEICAO = { id: 'm1', plan_id: 'p1', planned_date: DIA, kind: 'descanso', status: 'pendente', categories: [MEAL_ONLY_CATEGORY], created_at: '2026-12-15', meal_suggestion: 'Jantar: caldeirada', meal_macros: { items: [{ tipo: 'jantar', texto: 'caldeirada' }], kcal: null } };
const juntos = { ...TREINO, ...mealIntoDay([TREINO], DIA, REFEICAO).meal };

const ECRAS = { Início: Home, 'O plano': () => <PlanoScreen onClose={() => {}} />, Calendário: Calendar };
const mostra = async (nome, items) => {
  useAppStore.setState({ coachPlanItems: items });
  const Ecra = ECRAS[nome];
  render(<ToastProvider><Ecra /></ToastProvider>);
  if (nome === 'Início') await screen.findByTestId('home-v2');
  return document.body.textContent;
};

beforeAll(async () => { await import('./HomeV2'); }, 30000);
beforeEach(() => {
  window.localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${DIA}T10:00:00Z`));
  useAppStore.setState({
    session: { user: { id: 'u1' } }, profile: { id: 'u1', display_name: 'Rui', calorie_goal: 2400, protein_goal: 160 },
    meals: [], waterLogs: [], runs: [], gymSessions: [], bodyAssessments: [], shoes: [], insightStates: {}, dailyCheckins: [],
    dailySummary: null, dailySummaryLoading: false, coachGoalProposals: [], raceEvents: [], pendingCalendarDate: null, calendarView: null,
    coachPlans: [{ id: 'p1', status: 'aceite', period_start: '2026-12-14', period_end: '2026-12-20' }],
    impressionShown: new Set(), impressionDismissed: new Set(),
    setActiveTab: vi.fn(() => true), setCoachIntent: vi.fn(), loadDailySummary: vi.fn().mockResolvedValue(null),
  });
  act(() => setDesignV2(true));
});
afterEach(() => { cleanup(); vi.useRealTimers(); act(() => setDesignV2(false)); });

describe('um dia com treino e refeições', () => {
  it.each(Object.keys(ECRAS))('%s: o treino está lá, e nada diz que o dia é de descanso', async (nome) => {
    const texto = await mostra(nome, [juntos]);
    expect(texto).toMatch(/16\s?km/);
    expect(texto).not.toMatch(/descanso|folga|sem treino planeado/i);
  });

  it.each(['Início', 'O plano'])('%s: as refeições do dia aparecem', async (nome) => {
    await mostra(nome, [juntos]);
    if (!/caldeirada/.test(document.body.textContent)) screen.queryAllByRole('button', { name: /refeiç|sugestão da carol/i }).forEach((b) => fireEvent.click(b));
    expect(document.body.textContent).toMatch(/caldeirada/);
  });
});
