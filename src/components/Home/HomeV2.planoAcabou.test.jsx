import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';

// O HomeV2 é lazy no Home: pré-carregado, o primeiro findBy não espera pela importação (2026-12-07).
beforeAll(async () => { await import('./HomeV2'); }, 30000);
import { useAppStore } from '../../store';
import { ToastProvider } from '../shared/ToastProvider';
import { setDesignV2 } from '../../utils/designV2';
import Home from './Home';
import { computeAcceptedWindow, hasCurrentAcceptedPlan, planTrainingEnd, planRaceAhead } from './WeeklyPlanCard';
import { noPlanCopy } from './DayPlanCard';
import { markProactiveSent } from '../../utils/coachProactive';

// A chave «a caminho» pela abertura da app (utils/planGap.js), controlada pelo teste.
const aCaminho = vi.hoisted(() => new Set());
vi.mock('../../utils/planGap', async (importOriginal) => ({
  ...(await importOriginal()),
  isPlanGapInFlight: (key) => aCaminho.has(key),
}));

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

  it('um plano que acaba hoje ainda conta; um que acabou ontem já não (com o treino feito)', () => {
    const [p] = PLANO_ATE_A_PROVA.coachPlans;
    const comHoje = [{ id: 'h', plan_id: 'p1', planned_date: HOJE, kind: 'corrida', training_type: 'continuo', status: 'concluido' }];
    expect(hasCurrentAcceptedPlan([p], comHoje, HOJE)).toBe(true);
    expect(hasCurrentAcceptedPlan([p], comHoje, '2026-12-08')).toBe(false);
  });

  it('itens cancelados não contam como treino', () => {
    const [p] = PLANO_ATE_A_PROVA.coachPlans;
    const items = [...PLANO_ATE_A_PROVA.coachPlanItems, { id: 'c', plan_id: 'p1', planned_date: '2026-12-10', kind: 'corrida', training_type: 'continuo', status: 'cancelado' }];
    expect(planTrainingEnd(p, items)).toBe('2026-12-06');
    expect(hasCurrentAcceptedPlan([p], items, HOJE)).toBe(false);
  });

  /* Revisão do bloco B (WeeklyPlanCard:93): um plano só de refeições caía no period_end e contava como plano
     de treino em curso; o «Hoje» não dizia «Sem plano acordado». */
  it('um plano só de refeições não é um plano de treino em curso', () => {
    const refeicoes = { id: 'pr', status: 'aceite', period_start: HOJE, period_end: '2026-12-13' };
    const itens = [{ id: 'm1', plan_id: 'pr', planned_date: HOJE, kind: 'descanso', categories: ['so-refeicoes'], meal_suggestion: 'Arroz', status: 'pendente' }];
    expect(planTrainingEnd(refeicoes, itens)).toBe('');
    expect(hasCurrentAcceptedPlan([refeicoes], itens, HOJE)).toBe(false);
    // As refeições continuam na janela do plano (a semana e O plano mostram-nas).
    expect(computeAcceptedWindow([refeicoes], itens, HOJE)).toEqual({ start: HOJE, days: 7 });
    // Sem itens nenhuns, como antes: vale o period_end.
    expect(hasCurrentAcceptedPlan([refeicoes], [], HOJE)).toBe(true);
  });

  it('os itens só de refeição não contam para o fim do plano', () => {
    const [p] = PLANO_ATE_A_PROVA.coachPlans;
    const refeicoes = [{ id: 'm', plan_id: 'p1', planned_date: '2026-12-20', kind: 'descanso', categories: ['so-refeicoes'], meal_suggestion: 'Arroz', status: 'pendente' }];
    expect(planTrainingEnd(p, [...PLANO_ATE_A_PROVA.coachPlanItems, ...refeicoes])).toBe('2026-12-06');
    expect(hasCurrentAcceptedPlan([p], [...PLANO_ATE_A_PROVA.coachPlanItems, ...refeicoes], HOJE)).toBe(false);
    // Um descanso planeado (sem ser só refeições) conta.
    const descanso = [{ id: 'd', plan_id: 'p1', planned_date: '2026-12-08', kind: 'descanso', status: 'pendente' }];
    expect(hasCurrentAcceptedPlan([p], [...PLANO_ATE_A_PROVA.coachPlanItems, ...descanso], HOJE)).toBe(true);
  });

  it('os descansos «pendente» da semana passada não seguram o plano (o caso do Rui)', () => {
    const descansos = ['2026-11-30', '2026-12-02', '2026-12-04', '2026-12-05', '2026-12-06'].map((d, n) => (
      { id: `d${n}`, plan_id: 'p1', planned_date: d, kind: 'descanso', status: 'pendente' }
    ));
    expect(hasCurrentAcceptedPlan(PLANO_ATE_A_PROVA.coachPlans, [...PLANO_ATE_A_PROVA.coachPlanItems, ...descansos], HOJE)).toBe(false);
  });

  it('um treino atrasado de ontem ou anteontem ainda segura o plano; de há 3 dias já não', () => {
    const atrasado = (d) => [...PLANO_ATE_A_PROVA.coachPlanItems, { id: 'a', plan_id: 'p1', planned_date: d, kind: 'ginasio', status: 'pendente' }];
    expect(hasCurrentAcceptedPlan(PLANO_ATE_A_PROVA.coachPlans, atrasado('2026-12-06'), HOJE)).toBe(true);
    expect(hasCurrentAcceptedPlan(PLANO_ATE_A_PROVA.coachPlans, atrasado('2026-12-05'), HOJE)).toBe(true);
    expect(hasCurrentAcceptedPlan(PLANO_ATE_A_PROVA.coachPlans, atrasado('2026-12-04'), HOJE)).toBe(false);
  });

  it('planRaceAhead: a prova do plano antes da próxima; sem ela (ou já passada), a próxima', () => {
    const plano = [{ ...PLANO_ATE_A_PROVA.coachPlans[0], race_id: 'r1' }];
    const antes = { id: 'r0', name: 'São Silvestre', date: '2026-12-31', status: 'agendada' };
    expect(planRaceAhead(plano, [antes, MEIA], HOJE, antes)).toBe(MEIA);
    expect(planRaceAhead(PLANO_ATE_A_PROVA.coachPlans, [antes, MEIA], HOJE, antes)).toBe(antes);
    expect(planRaceAhead(plano, [antes, { ...MEIA, date: '2026-12-01' }], HOJE, antes)).toBe(antes);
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

describe('Início v2 — um plano só de refeições (revisão do bloco B, WeeklyPlanCard:93)', () => {
  it('o «Hoje» não o trata como plano de treino', async () => {
    act(() => setDesignV2(true));
    useAppStore.setState({
      coachPlans: [{ id: 'pr', status: 'aceite', period_start: HOJE, period_end: '2026-12-13' }],
      coachPlanItems: [{ id: 'm1', plan_id: 'pr', planned_date: HOJE, kind: 'descanso', categories: ['so-refeicoes'], meal_suggestion: 'Arroz de pato', status: 'pendente' }],
    });
    render(<ToastProvider><Home /></ToastProvider>);
    await screen.findByTestId('home-v2', {}, { timeout: 15000 });
    expect(screen.getByTestId('home-v2-no-plan-cta')).toBeInTheDocument();
  });

  /* Revisão da navegação, 2: a quem só aceitou planos de refeições, o «Hoje» dizia «O último plano acabou»
     (nunca teve plano de treino), e a linha «O plano» saía do Início (o ecrã mostra as refeições). */
  it('não diz «O último plano acabou», e a linha «O plano» fica', async () => {
    act(() => setDesignV2(true));
    useAppStore.setState({
      coachPlans: [{ id: 'pr', status: 'aceite', period_start: HOJE, period_end: '2026-12-13' }],
      coachPlanItems: [{ id: 'm1', plan_id: 'pr', planned_date: HOJE, kind: 'descanso', categories: ['so-refeicoes'], meal_suggestion: 'Arroz de pato', status: 'pendente' }],
    });
    render(<ToastProvider><Home /></ToastProvider>);
    await screen.findByTestId('home-v2', {}, { timeout: 15000 });
    expect(screen.queryByText('O último plano acabou')).toBeNull();
    expect(screen.getByTestId('home-v2-plano')).toHaveTextContent('O plano');
    // Sem treinos, o subtítulo não os promete: «Refeições sugeridas», como n'O plano.
    expect(screen.getByTestId('home-v2-plano').querySelector('.v2-row-s')).toHaveTextContent('Refeições sugeridas');
  });

  it('o caminho contrário: com um plano de treino que acabou, diz «O último plano acabou»', async () => {
    act(() => setDesignV2(true));
    useAppStore.setState({
      coachPlans: [{ id: 'pv', status: 'aceite', period_start: '2026-11-23', period_end: '2026-11-29' }],
      coachPlanItems: [{ id: 't1', plan_id: 'pv', planned_date: '2026-11-25', kind: 'corrida', training_type: 'continuo', status: 'concluido' }],
      // Uma corrida já registada: sem registos, o Início é o do primeiro dia.
      runs: [{ id: 'run-1', date: '2026-11-25', distance_km: 8, duration_seconds: 2880, kind: 'treino' }],
    });
    render(<ToastProvider><Home /></ToastProvider>);
    await screen.findByTestId('home-v2', {}, { timeout: 15000 });
    expect(screen.getByText('O último plano acabou')).toBeInTheDocument();
    expect(screen.queryByTestId('home-v2-plano')).toBeNull();
  });
});

describe('Início v2 — o plano acabou antes da prova', () => {
  it('o botão pede a oferta da semana seguinte pelo caminho da notificação (plan_resume:gap)', async () => {
    act(() => setDesignV2(true));
    const setProactiveKeyRequested = vi.fn();
    useAppStore.setState({ ...PLANO_ATE_A_PROVA, raceEvents: [MEIA], setProactiveKeyRequested });
    render(<ToastProvider><Home /></ToastProvider>);
    await screen.findByTestId('home-v2', {}, { timeout: 15000 });
    fireEvent.click(screen.getByTestId('home-v2-no-plan-cta'));
    expect(setProactiveKeyRequested).toHaveBeenCalledWith('plan_resume:gap:r1:2026-12-06');
    expect(setCoachIntent).not.toHaveBeenCalled();
    expect(setActiveTab).toHaveBeenCalledWith('coach');
  });

  it('com a abertura ainda a pedir a mesma oferta, o botão só abre a Carol (não a pede outra vez)', async () => {
    act(() => setDesignV2(true));
    const setProactiveKeyRequested = vi.fn();
    aCaminho.add('plan_resume:gap:r1:2026-12-06');
    try {
      useAppStore.setState({ ...PLANO_ATE_A_PROVA, raceEvents: [MEIA], setProactiveKeyRequested });
      render(<ToastProvider><Home /></ToastProvider>);
      await screen.findByTestId('home-v2', {}, { timeout: 15000 });
      fireEvent.click(screen.getByTestId('home-v2-no-plan-cta'));
      expect(setProactiveKeyRequested).not.toHaveBeenCalled();
      expect(setCoachIntent).not.toHaveBeenCalled();
      expect(setActiveTab).toHaveBeenCalledWith('coach');
    } finally {
      aCaminho.clear();
    }
  });

  it('mostra «O plano acabou antes da prova»; com a oferta já dita e respondida, o botão abre a Carol com adapt_plan', async () => {
    act(() => setDesignV2(true));
    markProactiveSent('user-1', { trigger: 'plan_resume', key: 'plan_resume:gap:r1:2026-12-06' });
    useAppStore.setState({ ...PLANO_ATE_A_PROVA, raceEvents: [MEIA], coachSuggestions: [] });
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

  it('com outra prova antes, diz a prova do plano', async () => {
    act(() => setDesignV2(true));
    const silvestre = { id: 'r0', name: 'São Silvestre', date: '2026-12-31', status: 'agendada', distance_km: 10 };
    useAppStore.setState({
      coachPlans: [{ ...PLANO_ATE_A_PROVA.coachPlans[0], race_id: 'r1' }],
      coachPlanItems: PLANO_ATE_A_PROVA.coachPlanItems,
      raceEvents: [silvestre, MEIA],
    });
    render(<ToastProvider><Home /></ToastProvider>);
    await screen.findByTestId('home-v2', {}, { timeout: 15000 });
    expect(screen.getByTestId('home-v2-today')).toHaveTextContent('Faltam 62 dias para a prova: Meia Maratona do Porto.');
  });
});
