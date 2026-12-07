import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useAppStore } from '../../store';
import { ToastProvider } from '../shared/ToastProvider';
import { setDesignV2 } from '../../utils/designV2';
import Home from './Home';
import { computeAcceptedWindow, hasCurrentAcceptedPlan, planTrainingEnd } from './WeeklyPlanCard';
import { noPlanCopy } from './DayPlanCard';

/* O plano do Rui (2026-12-07): aceite até à prova (7 de fevereiro), mas os treinos acabavam a
   6 de dezembro. O Início ficava com «plano» sem nada para fazer e sem o pedido da semana
   seguinte. Relógio congelado: hoje é segunda, 7 de dezembro de 2026. */

const HOJE = '2026-12-07';
const PROVA = '2027-02-07';

const PLANO_ATE_A_PROVA = {
  coachPlans: [{ id: 'p1', status: 'aceite', period_start: '2026-11-30', period_end: PROVA }],
  coachPlanItems: [
    { id: 'i1', plan_id: 'p1', planned_date: '2026-12-01', kind: 'corrida', training_type: 'continuo', target_distance_km: 8, status: 'concluido' },
    { id: 'i2', plan_id: 'p1', planned_date: '2026-12-06', kind: 'corrida', training_type: 'longo', target_distance_km: 16, status: 'concluido' },
    { id: 'i3', plan_id: 'p1', planned_date: PROVA, kind: 'corrida', training_type: 'prova', target_distance_km: 21.0975, status: 'pendente' },
  ],
};
const MEIA = { id: 'r1', name: 'Meia Maratona do Porto', date: PROVA, status: 'agendada', distance_km: 21.0975 };

const baseState = {
  profile: { id: 'user-1', display_name: 'Rui', calorie_goal: 2400, protein_goal: 160 },
  meals: [], waterLogs: [], runs: [], gymSessions: [], bodyAssessments: [], shoes: [], insightStates: {}, dailyCheckins: [],
  dailySummary: null, dailySummaryLoading: false,
  raceEvents: [], coachPlans: [], coachPlanItems: [], coachGoalProposals: [],
  impressionShown: new Set(), impressionDismissed: new Set(),
};

let setActiveTab; let setCoachIntent;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 7, 10, 0));
  window.localStorage.clear();
  setActiveTab = vi.fn(() => true); setCoachIntent = vi.fn();
  useAppStore.setState({ ...baseState, setActiveTab, setCoachIntent, setEditingRaceId: vi.fn(), setOpenCreationMode: vi.fn(), loadDailySummary: vi.fn().mockResolvedValue(null) });
});
afterEach(() => {
  act(() => setDesignV2(false));
  vi.useRealTimers();
});

describe('O fim do plano é o do treino, não o da prova', () => {
  it('planTrainingEnd ignora o item da prova', () => {
    const [p] = PLANO_ATE_A_PROVA.coachPlans;
    expect(planTrainingEnd(p, PLANO_ATE_A_PROVA.coachPlanItems)).toBe('2026-12-06');
    // Sem itens fora da prova, vale o period_end.
    expect(planTrainingEnd(p, [PLANO_ATE_A_PROVA.coachPlanItems[2]])).toBe(PROVA);
  });

  it('um plano com os treinos acabados não é um plano em curso (a janela continua até à prova, com os dias «Por planear»)', () => {
    const { coachPlans, coachPlanItems } = PLANO_ATE_A_PROVA;
    expect(hasCurrentAcceptedPlan(coachPlans, coachPlanItems, HOJE)).toBe(false);
    expect(computeAcceptedWindow(coachPlans, coachPlanItems, HOJE)).toEqual({ start: '2026-11-30', days: 70 });
  });

  it('com treino de hoje em diante continua a ser plano', () => {
    const items = [...PLANO_ATE_A_PROVA.coachPlanItems, { id: 'i4', plan_id: 'p1', planned_date: '2026-12-09', kind: 'corrida', training_type: 'continuo', status: 'pendente' }];
    expect(hasCurrentAcceptedPlan(PLANO_ATE_A_PROVA.coachPlans, items, HOJE)).toBe(true);
  });

  it('um plano que acaba hoje ainda conta; um que acabou ontem já não', () => {
    const [p] = PLANO_ATE_A_PROVA.coachPlans;
    const comHoje = [{ id: 'h', plan_id: 'p1', planned_date: HOJE, kind: 'corrida', training_type: 'continuo', status: 'pendente' }];
    expect(hasCurrentAcceptedPlan([p], comHoje, HOJE)).toBe(true);
    expect(hasCurrentAcceptedPlan([p], comHoje, '2026-12-08')).toBe(false);
  });

  it('noPlanCopy: com a prova à frente, diz a prova e pede a semana seguinte', () => {
    expect(noPlanCopy({ hadPlan: true, nextRace: { name: 'Meia Maratona do Porto', days: 62 } })).toMatchObject({
      title: 'O plano acabou antes da prova',
      body: 'Faltam 62 dias para a prova: Meia Maratona do Porto. Combinamos a semana seguinte?',
      cta: 'Combinar a semana seguinte',
    });
    expect(noPlanCopy({ hadPlan: true, nextRace: { name: 'X', days: 1 } }).body).toMatch(/^Falta 1 dia para a prova/);
    expect(noPlanCopy({ hadPlan: true })).toMatchObject({ title: 'O último plano acabou' });
  });
});

describe('Início v2 — o plano acabou antes da prova', () => {
  it('mostra «O plano acabou antes da prova» e o botão abre a Carol com adapt_plan', async () => {
    act(() => setDesignV2(true));
    useAppStore.setState({ ...PLANO_ATE_A_PROVA, raceEvents: [MEIA] });
    render(<ToastProvider><Home /></ToastProvider>);
    await screen.findByTestId('home-v2', {}, { timeout: 15000 });
    const hoje = screen.getByTestId('home-v2-today');
    expect(hoje).toHaveTextContent('O plano acabou antes da prova');
    expect(hoje).toHaveTextContent('Faltam 62 dias para a prova: Meia Maratona do Porto.');
    expect(hoje.textContent).not.toMatch(/—/);
    fireEvent.click(screen.getByTestId('home-v2-no-plan-cta'));
    expect(setCoachIntent).toHaveBeenCalledWith('adapt_plan');
    expect(setActiveTab).toHaveBeenCalledWith('coach');
  });
});
