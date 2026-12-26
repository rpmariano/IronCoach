import React from 'react';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach, onTestFinished } from 'vitest';
import { useAppStore } from '../../store';
import { todayISO, addDaysISO } from '../../lib/utils';
import { ToastProvider } from '../shared/ToastProvider';
import { setDesignV2 } from '../../utils/designV2';
import Home from './Home';
import { dayCell } from './HomeV2';

/* O Início no Design v2 (2026-11-24): o herói, a Carol numa linha, a grelha de dois e uma só ação.
   Desligado (o defeito), o Início é o de sempre. */

const today = todayISO();
const tomorrow = addDaysISO(today, 1);
const inDays = (n) => addDaysISO(today, n);

const baseState = {
  profile: { id: 'user-1', display_name: 'Rui', calorie_goal: 2400, protein_goal: 160 },
  meals: [{ id: 'm1', date: today }],
  waterLogs: [], runs: [], gymSessions: [], bodyAssessments: [], shoes: [], insightStates: {}, dailyCheckins: [],
  dailySummary: null, dailySummaryLoading: false,
  raceEvents: [], coachPlans: [], coachPlanItems: [], coachGoalProposals: [],
  impressionShown: new Set(), impressionDismissed: new Set(),
};
const PLANO = {
  coachPlans: [{ id: 'p1', status: 'aceite', period_start: today, period_end: inDays(7) }],
  coachPlanItems: [
    { id: 'i1', plan_id: 'p1', planned_date: today, kind: 'corrida', training_type: 'continuo', target_distance_km: 8, status: 'pendente' },
    { id: 'i2', plan_id: 'p1', planned_date: tomorrow, kind: 'corrida', training_type: 'longo', target_distance_km: 18, status: 'pendente' },
  ],
};

const renderHome = () => render(<ToastProvider><Home /></ToastProvider>);
// As regras da direção C: sem maiúsculas espaçadas nem travessões nos textos novos.
const semTravessoes = (el) => expect(el.textContent).not.toMatch(/—/);

let setActiveTab; let setEditingRaceId; let setOpenCreationMode;
beforeEach(() => {
  window.localStorage.clear();
  setActiveTab = vi.fn(() => true); setEditingRaceId = vi.fn(); setOpenCreationMode = vi.fn();
  // Os treinos lidos (sliceRead): sem isto, dataPending desligado e nada carregado é o caso «presos».
  useAppStore.setState({ ...baseState, loadedSlices: { training: true }, setActiveTab, setEditingRaceId, setOpenCreationMode, setCoachIntent: vi.fn(), loadDailySummary: vi.fn().mockResolvedValue(null) });
});
afterEach(() => act(() => setDesignV2(false)));

describe('Início — Design v2', () => {
  it('ligado: o herói da próxima prova a âmbar, o objetivo, «Hoje», a semana, a nutrição; a ação é o treino do dia', async () => {
    act(() => setDesignV2(true));
    useAppStore.setState({ ...PLANO, raceEvents: [{ id: 'r1', name: 'Meia do Porto', date: inDays(70), status: 'agendada', distance_km: 21.0975, target_time: '1:45:00', target_time_seconds: 6300 }] });
    renderHome();
    await screen.findByTestId('home-v2');
    expect(screen.queryByTestId('carol-card')).toBeNull();
    const hero = screen.getByTestId('home-v2-hero');
    expect(hero).toHaveTextContent('70 dias');
    expect(hero).toHaveTextContent('para a Meia do Porto, 21,1 km');
    expect(hero).toHaveTextContent('1:45:00');
    expect(hero.querySelector('.v2-hero-n')).toHaveClass('is-race');
    expect(screen.getByTestId('home-v2-today')).toHaveTextContent('Corrida contínua · 8 km');
    expect(screen.getByTestId('home-v2-today-state')).toHaveTextContent('Por fazer');
    expect(screen.getAllByTestId('home-v2-week-day')).toHaveLength(7);
    // Sem nada comido hoje, o zero não é herói: o estado vazio diz o objetivo e o que fazer.
    expect(screen.queryByTestId('home-v2-kcal')).toBeNull();
    expect(screen.getByTestId('home-v2-nutrition-empty')).toHaveTextContent(/Ainda sem refeições hoje\. O objetivo são 2.400 kcal e 160 g de proteína\./);
    // A ação principal é a do dia; a prova abre-se no herói, que é tocável.
    expect(screen.getAllByTestId('home-v2-action')).toHaveLength(1);
    expect(screen.getByTestId('home-v2-action')).toHaveTextContent('Registar a corrida de hoje');
    // As ações da prova são âmbar (4.ª crítica, P1).
    expect(screen.getByTestId('home-v2-open-race')).toHaveClass('v2-hero-btn');
    fireEvent.click(screen.getByTestId('home-v2-open-race'));
    expect(setEditingRaceId).toHaveBeenCalledWith('r1');
    semTravessoes(screen.getByTestId('home-v2'));
  });

  it('ligado, no dia da prova: «Registar a prova» a âmbar', async () => {
    // Ao meio-dia: antes da partida das 9:00 a ação é a do plano da prova (a fala por fases).
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${today}T12:00:00`));
    onTestFinished(() => vi.useRealTimers());
    act(() => setDesignV2(true));
    const openRaceRun = vi.fn();
    useAppStore.setState({ openRaceRun, raceEvents: [{ id: 'r1', name: 'São Silvestre', date: today, start_time: '09:00:00', location: 'Lisboa', status: 'agendada', distance_km: 10, target_time_seconds: 2880, target_time: '48:00' }] });
    renderHome();
    await screen.findByTestId('home-v2');
    expect(screen.getByTestId('home-v2-hero')).toHaveTextContent('São Silvestre, às 9:00');
    const acao = screen.getByTestId('home-v2-action');
    expect(acao).toHaveTextContent('Registar a prova');
    expect(acao).toHaveClass('is-race');
    fireEvent.click(acao);
    expect(openRaceRun).toHaveBeenCalledWith('r1');
  });

  /* 18.ª crítica, P2: «Começar» sugeria cronómetro, e o botão, o «Registar» do cartão e o cartão faziam o
     mesmo. Fica o botão «Registar a corrida de hoje»; o cartão mostra o treino. */
  it('ligado, sem prova: o herói é o treino de hoje; «Registar a corrida de hoje» abre o registo com o item do plano', async () => {
    act(() => setDesignV2(true));
    const setPlanItemPrefill = vi.fn();
    useAppStore.setState({ ...PLANO, setPlanItemPrefill });
    renderHome();
    await screen.findByTestId('home-v2');
    expect(screen.getByTestId('home-v2-hero')).toHaveTextContent('8 km');
    expect(screen.getByTestId('home-v2-action')).toHaveTextContent('Registar a corrida de hoje');
    expect(screen.getByTestId('home-v2-today').tagName).not.toBe('BUTTON');
    fireEvent.click(screen.getByTestId('home-v2-action'));
    expect(setPlanItemPrefill).toHaveBeenCalledWith(expect.objectContaining({ id: 'i1' }));
    expect(useAppStore.getState().openCreationMode).toBe('run');
    useAppStore.setState({ openCreationMode: null });
  });

  it('dia de ginásio: os exercícios do plano em «Hoje» e «Registar o treino de hoje»', async () => {
    act(() => setDesignV2(true));
    const setPlanItemPrefill = vi.fn();
    useAppStore.setState({
      setPlanItemPrefill,
      coachPlans: [{ id: 'p1', status: 'aceite', period_start: today, period_end: inDays(7) }],
      coachPlanItems: [{ id: 'g1', plan_id: 'p1', planned_date: today, kind: 'ginasio', categories: ['Força'], target_duration_min: 45, status: 'pendente',
        prescription: { blocks: [{ type: 'forca', name: 'Agachamento', sets: 3, reps: 10 }, { type: 'forca', name: 'Prancha', sets: 3, seconds: 40 }] } }],
    });
    renderHome();
    await screen.findByTestId('home-v2');
    const ex = screen.getByTestId('home-v2-today-exercises');
    expect(ex).toHaveTextContent('Agachamento3×10');
    expect(ex).toHaveTextContent('Prancha3×40 s');
    expect(screen.getByTestId('home-v2-action')).toHaveTextContent('Registar o treino de hoje');
    fireEvent.click(screen.getByTestId('home-v2-action'));
    expect(setPlanItemPrefill).toHaveBeenCalledWith(expect.objectContaining({ id: 'g1' }));
    expect(useAppStore.getState().openCreationMode).toBe('workout');
    useAppStore.setState({ openCreationMode: null });
  });

  it('dia de descanso com prova marcada: sem botão no fundo, o herói abre a prova', async () => {
    act(() => setDesignV2(true));
    useAppStore.setState({
      coachPlans: [{ id: 'p1', status: 'aceite', period_start: today, period_end: inDays(7) }],
      coachPlanItems: [{ id: 'd1', plan_id: 'p1', planned_date: today, kind: 'descanso', status: 'pendente' }],
      raceEvents: [{ id: 'r1', name: 'Meia do Porto', date: inDays(4), status: 'agendada', distance_km: 21.0975 }],
    });
    renderHome();
    await screen.findByTestId('home-v2');
    expect(screen.getByTestId('home-v2-today')).toHaveTextContent('Descanso');
    expect(screen.queryByTestId('home-v2-action')).toBeNull();
    fireEvent.click(screen.getByTestId('home-v2-open-race'));
    expect(setEditingRaceId).toHaveBeenCalledWith('r1');
  });

  it('dia de descanso sem prova e sem check-in: o cartão do check-in, sem botão repetido', async () => {
    act(() => setDesignV2(true));
    useAppStore.setState({ dailyCheckins: [] });
    renderHome();
    await screen.findByTestId('home-v2');
    expect(screen.queryByTestId('home-v2-action')).toBeNull();
    expect(screen.getByTestId('home-v2-checkin')).toBeInTheDocument();
  });

  it('a semana: os 7 dias de segunda a domingo, com um visto nos feitos e a prova a âmbar', async () => {
    /* O relógio parado numa quarta (2 dez 2026): a prova fica no domingo, e num domingo o Início é só
       a prova (3.ª crítica), sem a semana. Com o relógio real, falhava aos domingos. */
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 2, 12, 0, 0));
    onTestFinished(() => vi.useRealTimers());
    act(() => setDesignV2(true));
    const { mondayOf } = await import('./HomeV2');
    const seg = mondayOf(todayISO());
    useAppStore.setState({
      coachPlans: [{ id: 'p1', status: 'aceite', period_start: seg, period_end: addDaysISO(seg, 13) }],
      coachPlanItems: [{ id: 'x', plan_id: 'p1', planned_date: seg, kind: 'corrida', training_type: 'continuo', target_distance_km: 5, status: 'concluido', actual_date: seg }],
      raceEvents: [{ id: 'r1', name: 'Meia', date: addDaysISO(seg, 6), status: 'agendada', distance_km: 21 }],
    });
    renderHome();
    await screen.findByTestId('home-v2');
    const dias = screen.getAllByTestId('home-v2-week-day');
    expect(dias[0]).toHaveAttribute('aria-label', expect.stringMatching(/^segunda.*: corrida, feito$/));
    expect(dias[6]).toHaveClass('is-race');
    expect(dias[6]).toHaveAttribute('aria-label', expect.stringMatching(/^domingo.*: prova$/));
  });

  // 19.ª crítica, P2: um descanso marcado no futuro dizia «O plano ainda não tem nada para este dia».
  it('um descanso marcado num dia que vem diz «Dia para recuperar»', async () => {
    act(() => setDesignV2(true));
    const amanha = inDays(1);
    useAppStore.setState({
      coachPlans: [{ id: 'p1', status: 'aceite', period_start: today, period_end: inDays(7) }],
      coachPlanItems: [{ id: 'd2', plan_id: 'p1', planned_date: amanha, kind: 'descanso', status: 'pendente' }],
      raceEvents: [],
    });
    renderHome();
    await screen.findByTestId('home-v2');
    const acha = () => screen.getAllByTestId('home-v2-week-day').find((b) => (b.getAttribute('aria-label') || '').includes('descanso'));
    // Ao domingo, amanhã é na semana seguinte.
    if (!acha()) fireEvent.click(screen.getByRole('button', { name: 'Semana seguinte' }));
    fireEvent.click(acha());
    const painel = await screen.findByTestId('home-v2-day-plan');
    expect(painel).toHaveTextContent('Dia para recuperar.');
    expect(painel).not.toHaveTextContent('O plano ainda não tem nada');
  });

  it('a nutrição de hoje: as refeições registadas, e um toque leva a elas', async () => {
    act(() => setDesignV2(true));
    useAppStore.setState({ pendingCalendarDate: null, meals: [{ id: 'm1', date: today, meal_type: 'almoco', meal_items: [{ name: 'Arroz', calories: 400 }] }] });
    renderHome();
    await screen.findByTestId('home-v2');
    expect(screen.getByTestId('home-v2-meals')).toHaveTextContent('Almoço');
    fireEvent.click(screen.getByTestId('home-v2-meals'));
    // 19.ª crítica, P1: leva às refeições registadas (o Calendário de hoje), não à sugestão.
    expect(useAppStore.getState().pendingCalendarDate).toBe(today);
  });

  it('ligado: a Carol numa linha que expande ali mesmo («Ler mais»); sem «Falar com a Carol» (o chat está no menu)', async () => {
    act(() => setDesignV2(true));
    const setActiveTab2 = vi.fn(() => true);
    useAppStore.setState({ setActiveTab: setActiveTab2, dailySummary: { date: today, recap: 'Ontem correste bem. '.repeat(10).trim(), meal_suggestion: 'Almoço com hidratos.' } });
    renderHome();
    await screen.findByTestId('home-v2');
    expect(screen.getByTestId('home-v2-carol')).toHaveTextContent(/^Carol\. Ontem correste bem\./);
    const ler = screen.getByTestId('home-v2-carol-more-toggle');
    expect(ler).toHaveTextContent('Ler mais');
    expect(screen.queryByTestId('home-v2-carol-more')).toBeNull();
    fireEvent.click(ler);
    expect(ler).toHaveAttribute('aria-expanded', 'true');
    expect(ler).toHaveTextContent('Ler menos');
    expect(screen.getByTestId('home-v2-carol-more')).toHaveTextContent('Almoço com hidratos.');
    // Expandir não muda de separador, e o link para o chat saiu (pedido do Rui, 2026-11-25).
    expect(setActiveTab2).not.toHaveBeenCalledWith('coach');
    expect(screen.queryByTestId('home-v2-carol-chat')).toBeNull();
  });
});

describe('Início — Design v2, o que a revisão pediu de volta', () => {
  it('uma prova de há 2 dias por registar NÃO é o herói: fica numa linha por baixo, com a ação', async () => {
    act(() => setDesignV2(true));
    const openRaceRun = vi.fn();
    useAppStore.setState({ openRaceRun, raceEvents: [
      { id: 'p', name: 'Trail dos Moinhos', date: inDays(-2), status: 'agendada', distance_km: 15 },
      { id: 'f', name: 'Corrida do Tejo', date: inDays(20), status: 'agendada', distance_km: 10 },
    ] });
    renderHome();
    await screen.findByTestId('home-v2');
    // O herói é a próxima prova; a que falta registar vai para a linha.
    expect(screen.getByTestId('home-v2-hero')).toHaveTextContent('para a Corrida do Tejo');
    const linha = screen.getByTestId('home-v2-pending-race');
    expect(linha).toHaveTextContent('Falta registar: Trail dos Moinhos');
    fireEvent.click(within(linha).getByRole('button', { name: 'Registar a prova: Trail dos Moinhos' }));
    expect(openRaceRun).toHaveBeenCalledWith('p');
  });

  it('o check-in diário está lá, e as kcal abrem as refeições de hoje', async () => {
    act(() => setDesignV2(true));
    useAppStore.setState({ pendingCalendarDate: null, meals: [{ id: 'm1', date: today, meal_type: 'almoco', meal_items: [{ name: 'Arroz', calories: 400, protein: 8 }] }] });
    renderHome();
    await screen.findByTestId('home-v2');
    expect(screen.getByTestId('home-v2-checkin')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByTestId('home-v2-kcal'));
    expect(useAppStore.getState().pendingCalendarDate).toBe(today);
  });
});

describe('Início — Design v2, o foco (crítica de 2026-11-25)', () => {
  it('dia de prova com outra por registar: o herói, a Carol e o botão são da prova de hoje; a outra numa linha', async () => {
    // Ao meio-dia: a partida das 9:00 já passou (a fase é o registo).
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${today}T12:00:00`));
    onTestFinished(() => vi.useRealTimers());
    act(() => setDesignV2(true));
    const openRaceRun = vi.fn();
    useAppStore.setState({
      openRaceRun,
      raceEvents: [
        { id: 'trail', name: 'Trail dos Moinhos', date: inDays(-2), status: 'agendada', distance_km: 15 },
        { id: 'sil', name: 'São Silvestre', date: today, start_time: '09:00:00', status: 'agendada', distance_km: 10 },
      ],
      dailySummary: { date: today, recap: 'Ontem a rodagem de 5 km saiu bem, com o ritmo certo do princípio ao fim e as pernas frescas para o que aí vem.' },
    });
    renderHome();
    await screen.findByTestId('home-v2');
    expect(screen.getByTestId('home-v2-hero')).toHaveTextContent('São Silvestre, às 9:00');
    const acao = screen.getByTestId('home-v2-action');
    // Uma só ação, âmbar: «Registar a prova» (3.ª crítica, 2026-11-30).
    expect(screen.getAllByTestId('home-v2-action')).toHaveLength(1);
    expect(acao).toHaveTextContent('Registar a prova');
    expect(acao).toHaveClass('is-race');
    fireEvent.click(acao);
    expect(openRaceRun).toHaveBeenCalledWith('sil');
    expect(screen.getByTestId('home-v2-pending-race')).toHaveTextContent('Falta registar: Trail dos Moinhos');
    // A Carol fala da prova de hoje, não do treino de ontem.
    const carol = screen.getByTestId('home-v2-carol');
    expect(carol).not.toHaveTextContent('rodagem de 5 km');
    expect(carol.textContent).toMatch(/prova/i);
  });

  it('na véspera com dor alta: o aviso do servidor aparece primeiro, e a rodagem de hoje não', async () => {
    act(() => setDesignV2(true));
    useAppStore.setState({
      ...PLANO,
      raceEvents: [{ id: 'sil', name: 'São Silvestre', date: tomorrow, start_time: '09:00:00', status: 'agendada', distance_km: 10 }],
      coachPlanItems: [{ id: 'i1', plan_id: 'p1', planned_date: today, kind: 'corrida', training_type: 'continuo', target_distance_km: 5, status: 'pendente' }],
      dailySummary: { date: today, warnings: 'Marcaste dor 8 no joelho no check-in: hoje não corras e fala comigo antes da prova.' },
    });
    renderHome();
    await screen.findByTestId('home-v2');
    const carol = screen.getByTestId('home-v2-carol');
    expect(carol).toHaveTextContent(/^Carol\. Marcaste dor 8 no joelho/);
    expect(carol).not.toHaveTextContent(/corrida contínua de 5 km/i);
  });

  it('na véspera, com treino por fazer e dor 8 no check-in: a frase da dor aparece primeiro', async () => {
    act(() => setDesignV2(true));
    useAppStore.setState({
      ...PLANO,
      raceEvents: [{ id: 'sil', name: 'São Silvestre', date: tomorrow, start_time: '09:00:00', status: 'agendada', distance_km: 10 }],
      coachPlanItems: [{ id: 'i1', plan_id: 'p1', planned_date: today, kind: 'corrida', training_type: 'continuo', target_distance_km: 5, status: 'pendente' }],
      dailyCheckins: [{ date: today, pain: 8, sleep: 4, energy: 4, stress: 2 }],
      dailySummary: null,
    });
    renderHome();
    await screen.findByTestId('home-v2');
    const carol = screen.getByTestId('home-v2-carol');
    // A frase da dor é o primeiro que ela diz (o aviso de segurança, nunca filtrado na véspera).
    expect(carol.querySelector('p').textContent).toMatch(/^Carol\. .*com a dor de que me falaste/);
  });

  it('na véspera: o herói é a prova de amanhã e a Carol fala dela', async () => {
    act(() => setDesignV2(true));
    useAppStore.setState({
      ...PLANO,
      raceEvents: [{ id: 'sil', name: 'São Silvestre', date: tomorrow, start_time: '09:00:00', status: 'agendada', distance_km: 10 }],
      coachPlanItems: [{ id: 'i1', plan_id: 'p1', planned_date: today, kind: 'corrida', training_type: 'continuo', target_distance_km: 5, status: 'pendente' }],
    });
    renderHome();
    await screen.findByTestId('home-v2');
    expect(screen.getByTestId('home-v2-hero')).toHaveTextContent('Amanhã');
    expect(screen.getByTestId('home-v2-hero')).toHaveTextContent('para a São Silvestre');
    const carol = screen.queryByTestId('home-v2-carol');
    if (carol) expect(carol).not.toHaveTextContent(/corrida contínua de 5 km/i);
  });
});

describe('dayCell', () => {
  it('um dia sem nada é «Livre»; um descanso é «Descanso»', () => {
    expect(dayCell([], 'hoje')).toMatchObject({ big: 'Livre', small: 'hoje' });
    expect(dayCell([{ kind: 'descanso', status: 'pendente' }], 'amanhã')).toMatchObject({ big: 'Descanso', small: 'amanhã' });
  });
  it('o ginásio sem km diz os minutos', () => {
    expect(dayCell([{ kind: 'ginasio', categories: ['Força'], target_duration_min: 45, status: 'pendente' }], 'hoje')).toMatchObject({ big: '45 min', small: 'hoje, força' });
  });
});

describe('Início v2: um só h1 (2.ª crítica, 2026-11-28)', () => {
  it('v2: um h1 «Início», visualmente oculto', async () => {
    act(() => setDesignV2(true));
    renderHome();
    await screen.findByTestId('home-v2');
    const h1s = screen.getAllByRole('heading', { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0]).toHaveTextContent('Início');
    expect(h1s[0]).toHaveClass('sr-only');
  });
});

/* 21.ª crítica, n.º 1 e 12: com os planos e as refeições ainda a carregar, o Início dizia «Sem plano acordado» e
   «Ainda sem refeições hoje», com os convites. */
describe('Início — a carregar', () => {
  afterEach(() => useAppStore.setState({ dataPending: false, loadedSlices: {} }));

  it('até as fatias chegarem: «A carregar…» no «Hoje» e na nutrição, sem os vazios nem os convites', async () => {
    act(() => setDesignV2(true));
    useAppStore.setState({ meals: [], dataPending: true, loadedSlices: {} });
    renderHome();
    await screen.findByTestId('home-v2');
    expect(screen.getByTestId('home-v2-today-loading')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByTestId('home-v2-nutrition-loading')).toHaveTextContent('A carregar…');
    expect(screen.queryByTestId('home-v2-no-plan-cta')).toBeNull();
    expect(screen.queryByTestId('home-v2-nutrition-empty')).toBeNull();
  });

  /* Revisão de 77a398b4: com as provas e o histórico de objetivos presos, o Início trocava o «Hoje» e as kcal já
     lidas por «A carregar…». Só quando não há nada para mostrar. */
  it('com os planos e as refeições lidos e as provas e o histórico de objetivos presos: o «Hoje» e as kcal à vista', async () => {
    act(() => setDesignV2(true));
    useAppStore.setState({ ...PLANO, meals: [{ id: 'm1', date: today, meal_type: 'almoco', meal_items: [{ name: 'Arroz', calories: 700, protein: 20 }] }], dataPending: true, loadedSlices: { coachPlans: true, coachPlanItems: true, meals: true, profile: true } });
    renderHome();
    await screen.findByTestId('home-v2');
    expect(screen.queryByTestId('home-v2-today-loading')).toBeNull();
    expect(screen.getByTestId('home-v2-today')).toBeInTheDocument();
    expect(screen.queryByTestId('home-v2-nutrition-loading')).toBeNull();
    expect(screen.getByTestId('home-v2-kcal')).toHaveTextContent('700');
  });

  /* Revisão de 3d4bf6bc: estados falsos com dados por chegar ou falhados. O que não se sabe fica de fora. */
  describe('o que não se sabe fica de fora', () => {
    const TODAS = { training: true, meals: true, bodyAssessments: true, raceEvents: true, coachPlans: true, coachPlanItems: true, profile: true, goalHistory: true };
    const DESCANSO_HOJE = {
      coachPlans: [{ id: 'p1', status: 'aceite', period_start: today, period_end: inDays(7) }],
      coachPlanItems: [
        { id: 'd1', plan_id: 'p1', planned_date: today, kind: 'descanso', status: 'pendente' },
        { id: 'i2', plan_id: 'p1', planned_date: tomorrow, kind: 'corrida', training_type: 'longo', target_distance_km: 18, status: 'pendente' },
      ],
    };
    afterEach(() => act(() => useAppStore.setState({ dataPending: false, failedSlices: {}, loadedSlices: {}, readSlices: {} })));

    it('provas por ler num dia sem treino: espera no «Hoje» e no herói, sem «Descanso», «Livre» nem «recuperar»', async () => {
      act(() => setDesignV2(true));
      const { raceEvents: _r, ...semProvas } = TODAS;
      useAppStore.setState({ ...DESCANSO_HOJE, dataPending: true, loadedSlices: semProvas, failedSlices: {} });
      renderHome();
      await screen.findByTestId('home-v2');
      expect(screen.getByTestId('home-v2-today-loading')).toBeInTheDocument();
      expect(screen.getByTestId('home-v2-hero-loading')).toBeInTheDocument();
      const corpo = screen.getByTestId('home-v2').textContent;
      expect(corpo).not.toMatch(/Hoje é para recuperar|O plano não tem nada para hoje/);
      expect(screen.queryByTestId('home-v2-hero')).toBeNull();
      const diaDeHoje = screen.getAllByTestId('home-v2-week-day').find((b) => /, hoje/.test(b.getAttribute('aria-label')));
      expect(diaDeHoje.getAttribute('aria-label')).not.toMatch(/Descanso|Livre/);
    });

    it('o contrário: com as provas lidas, o descanso diz-se', async () => {
      act(() => setDesignV2(true));
      useAppStore.setState({ ...DESCANSO_HOJE, dataPending: true, loadedSlices: TODAS, failedSlices: {} });
      renderHome();
      await screen.findByTestId('home-v2');
      expect(screen.getByTestId('home-v2-hero')).toHaveTextContent('Descanso');
      expect(screen.getByTestId('home-v2-today')).toHaveTextContent('Hoje é para recuperar.');
    });

    it('treinos falhados: o treino de hoje sem «Por fazer» e sem «Registar a corrida de hoje»', async () => {
      act(() => setDesignV2(true));
      useAppStore.setState({ ...PLANO, dataPending: false, loadedSlices: TODAS, failedSlices: { training: true } });
      renderHome();
      await screen.findByTestId('home-v2');
      expect(screen.getAllByTestId('home-v2-today')[0]).toHaveTextContent('8 km');
      expect(screen.queryByTestId('home-v2-today-state')).toBeNull();
      expect(screen.queryByText('Registar a corrida de hoje')).toBeNull();
    });

    // Revisão de c4295d30: voltar à app sem rede falhava a releitura, e o Início escondia o que já estava lido.
    it('lido nesta conta e a releitura falhou: o Início fica igual (estado, «Registar», objetivo)', async () => {
      act(() => setDesignV2(true));
      useAppStore.setState({ ...PLANO, meals: [{ id: 'm1', date: today, meal_type: 'almoco', meal_items: [{ name: 'Arroz', calories: 700, protein: 20 }] }], dataPending: false, loadedSlices: TODAS, readSlices: TODAS, failedSlices: { ...TODAS } });
      renderHome();
      await screen.findByTestId('home-v2');
      expect(screen.getAllByTestId('home-v2-today-state')[0]).toHaveTextContent('Por fazer');
      expect(screen.getByText('Registar a corrida de hoje')).toBeInTheDocument();
      expect(screen.getByTestId('home-v2-kcal')).toHaveTextContent(/de 2\s?400 kcal/);
    });

    it('itens do plano falhados: sem «O plano não tem nada para hoje»', async () => {
      act(() => setDesignV2(true));
      useAppStore.setState({ coachPlans: PLANO.coachPlans, coachPlanItems: [], dataPending: false, loadedSlices: TODAS, failedSlices: { coachPlanItems: true } });
      renderHome();
      await screen.findByTestId('home-v2');
      expect(screen.getByTestId('home-v2').textContent).not.toMatch(/O plano não tem nada para hoje|Sem treino no plano|Sem plano acordado/);
    });

    /* Revisão de c4295d30. Numa quarta, para ontem (terça) estar na faixa desta semana. */
    describe('ontem e a faixa, com fatias nunca lidas', () => {
      const QUARTA = '2026-12-23';
      const ONTEM = '2026-12-22';
      const PLANO_ONTEM = {
        coachPlans: [{ id: 'p1', status: 'aceite', period_start: '2026-12-21', period_end: '2026-12-27' }],
        coachPlanItems: [{ id: 'o1', plan_id: 'p1', planned_date: ONTEM, kind: 'corrida', training_type: 'continuo', target_distance_km: 8, status: 'pendente' }],
      };
      beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${QUARTA}T10:00:00`) }); });
      afterEach(() => { vi.useRealTimers(); });
      const abrirOntem = () => fireEvent.click(screen.getAllByTestId('home-v2-week-day')[1]);

      it('treinos nunca lidos: ontem sem «Por registar» nem «Registar» (gravava a corrida duas vezes)', async () => {
        act(() => setDesignV2(true));
        useAppStore.setState({ ...PLANO_ONTEM, dataPending: false, loadedSlices: TODAS, failedSlices: { training: true } });
        renderHome();
        await screen.findByTestId('home-v2');
        abrirOntem();
        expect(screen.getByTestId('home-v2-day-item')).toHaveTextContent('8 km');
        expect(screen.queryByTestId('home-v2-day-state')).toBeNull();
        expect(screen.queryByTestId('home-v2-day-register')).toBeNull();
      });
      /* Revisão de 0e5e6a63: presos sem falhar, depois dos 45 s (dataPending desligado), o sliceKnown dava-os como
         conhecidos, e ontem dizia «Por registar» com «Registar» (gravava a dobrar). */
      it('treinos presos depois dos 45 s: ontem sem «Por registar» nem «Registar», e sem «Registar a corrida de hoje»', async () => {
        act(() => setDesignV2(true));
        const semTreinos = Object.fromEntries(Object.entries(TODAS).filter(([k]) => k !== 'training'));
        useAppStore.setState({ ...PLANO_ONTEM, dataPending: false, loadedSlices: semTreinos, failedSlices: {}, readSlices: {} });
        renderHome();
        await screen.findByTestId('home-v2');
        expect(screen.queryByText('Registar a corrida de hoje')).toBeNull();
        for (const b of screen.getAllByTestId('home-v2-week-day')) expect(b.getAttribute('aria-label')).not.toMatch(/Livre|por registar/i);
        abrirOntem();
        expect(screen.getByTestId('home-v2-day-item')).toHaveTextContent('8 km');
        expect(screen.queryByTestId('home-v2-day-state')).toBeNull();
        expect(screen.queryByTestId('home-v2-day-register')).toBeNull();
      });
      /* Revisão de aa1aa603: não saber só vale para a ausência. A corrida acabada de gravar com os treinos falhados
         mostrava só «Corrida · 8 km», e o item já concluído também: a pessoa julgava que não gravou. */
      it('treinos falhados: a corrida de hoje no store e o item de ontem concluído dizem «Feito»', async () => {
        act(() => setDesignV2(true));
        useAppStore.setState({
          coachPlans: PLANO_ONTEM.coachPlans,
          coachPlanItems: [{ ...PLANO_ONTEM.coachPlanItems[0], status: 'concluido' },
            { id: 'h1', plan_id: 'p1', planned_date: QUARTA, kind: 'corrida', training_type: 'continuo', target_distance_km: 8, status: 'pendente' }],
          runs: [{ id: 'r-hoje', user_id: 'user-1', date: QUARTA, distance_km: 8, duration_seconds: 2700 }],
          dataPending: false, loadedSlices: TODAS, failedSlices: { training: true },
        });
        renderHome();
        await screen.findByTestId('home-v2');
        expect(screen.getByTestId('home-v2-today-state')).toHaveTextContent('Feito');
        abrirOntem();
        expect(screen.getByTestId('home-v2-day-state')).toHaveTextContent('Feito');
        expect(screen.queryByTestId('home-v2-day-register')).toBeNull();
      });
      /* Revisão de f6f812d1: com os treinos por ler, um ginásio no store num dia com corrida no plano dava um parcial, e a
         faixa dizia «ginásio» com o ponto de «no plano» por cima de «Corrida · 8 km». O que não é feito volta ao plano. */
      it('treinos falhados: corrida no plano e um ginásio no store, a faixa diz o plano', async () => {
        act(() => setDesignV2(true));
        useAppStore.setState({
          coachPlans: PLANO_ONTEM.coachPlans,
          coachPlanItems: [{ id: 'h1', plan_id: 'p1', planned_date: QUARTA, kind: 'corrida', training_type: 'continuo', target_distance_km: 8, status: 'pendente' }],
          runs: [], gymSessions: [{ id: 'g1', user_id: 'user-1', date: QUARTA }],
          dataPending: false, loadedSlices: TODAS, failedSlices: { training: true },
        });
        renderHome();
        await screen.findByTestId('home-v2');
        const hojeNaFaixa = screen.getAllByTestId('home-v2-week-day')[2].getAttribute('aria-label');
        expect(hojeNaFaixa).toMatch(/corrida/i);
        expect(hojeNaFaixa).not.toMatch(/ginásio/i);
      });
      it('o contrário: com os treinos lidos, ontem diz «Por registar» e oferece «Registar»', async () => {
        act(() => setDesignV2(true));
        useAppStore.setState({ ...PLANO_ONTEM, dataPending: false, loadedSlices: TODAS, failedSlices: {} });
        renderHome();
        await screen.findByTestId('home-v2');
        abrirOntem();
        expect(screen.getByTestId('home-v2-day-state')).toHaveTextContent('Por registar');
        expect(screen.getByTestId('home-v2-day-register')).toBeInTheDocument();
      });
      it('itens nunca lidos: a faixa sem «livre», e um dia sem nada sem «Sem treino no plano»', async () => {
        act(() => setDesignV2(true));
        useAppStore.setState({ coachPlans: PLANO_ONTEM.coachPlans, coachPlanItems: [], dataPending: false, loadedSlices: TODAS, failedSlices: { coachPlanItems: true } });
        renderHome();
        await screen.findByTestId('home-v2');
        for (const b of screen.getAllByTestId('home-v2-week-day')) expect(b.getAttribute('aria-label')).not.toMatch(/Livre/i);
        abrirOntem();
        expect(screen.getByTestId('home-v2-day').textContent).not.toMatch(/Sem treino no plano|Nada registado/);
      });
      it('treinos nunca lidos: a faixa sem «livre», e ontem sem «Nada registado neste dia.»', async () => {
        act(() => setDesignV2(true));
        useAppStore.setState({ coachPlans: PLANO_ONTEM.coachPlans, coachPlanItems: [], dataPending: false, loadedSlices: TODAS, failedSlices: { training: true } });
        renderHome();
        await screen.findByTestId('home-v2');
        for (const b of screen.getAllByTestId('home-v2-week-day')) expect(b.getAttribute('aria-label')).not.toMatch(/Livre/i);
        abrirOntem();
        expect(screen.getByTestId('home-v2-day').textContent).not.toMatch(/Nada registado/);
      });
      it('provas nunca lidas: um descanso que vem sem «Dia para recuperar.»; o contrário, lidas, diz-se', async () => {
        act(() => setDesignV2(true));
        const DESC = { coachPlans: PLANO_ONTEM.coachPlans, coachPlanItems: [{ id: 'q1', plan_id: 'p1', planned_date: '2026-12-24', kind: 'descanso', status: 'pendente' }] };
        useAppStore.setState({ ...DESC, dataPending: false, loadedSlices: TODAS, failedSlices: { raceEvents: true } });
        const { unmount } = renderHome();
        await screen.findByTestId('home-v2');
        fireEvent.click(screen.getAllByTestId('home-v2-week-day')[3]);
        expect(screen.getByTestId('home-v2-day').textContent).not.toMatch(/Dia para recuperar/);
        unmount();
        useAppStore.setState({ failedSlices: {} });
        renderHome();
        await screen.findByTestId('home-v2');
        fireEvent.click(screen.getAllByTestId('home-v2-week-day')[3]);
        expect(screen.getByTestId('home-v2-day')).toHaveTextContent('Dia para recuperar.');
      });
      it('o contrário: tudo lido, um dia sem nada diz «Livre» e «Sem treino no plano»', async () => {
        act(() => setDesignV2(true));
        useAppStore.setState({ coachPlans: PLANO_ONTEM.coachPlans, coachPlanItems: [], dataPending: false, loadedSlices: TODAS, failedSlices: {} });
        renderHome();
        await screen.findByTestId('home-v2');
        expect(screen.getAllByTestId('home-v2-week-day').some((b) => /Livre/i.test(b.getAttribute('aria-label')))).toBe(true);
        abrirOntem();
        expect(screen.getByTestId('home-v2-day')).toHaveTextContent('Sem treino no plano');
      });
    });

    it('«Hoje» sem nada por baixo (itens falhados, sem plano em curso): sem o título', async () => {
      act(() => setDesignV2(true));
      useAppStore.setState({ coachPlans: [], coachPlanItems: [], dataPending: false, loadedSlices: TODAS, failedSlices: { coachPlanItems: true } });
      renderHome();
      await screen.findByTestId('home-v2');
      expect(screen.queryByTestId('home-v2-day-title')).toBeNull();
    });
    it('o contrário: com o «Hoje» à vista, o título fica', async () => {
      act(() => setDesignV2(true));
      useAppStore.setState({ ...PLANO, dataPending: false, loadedSlices: TODAS, failedSlices: {} });
      renderHome();
      await screen.findByTestId('home-v2');
      expect(screen.getByTestId('home-v2-day-title')).toHaveTextContent('Hoje');
    });

    it('perfil falhado: a nutrição sem o objetivo', async () => {
      act(() => setDesignV2(true));
      useAppStore.setState({ profile: null, meals: [{ id: 'm1', date: today, meal_type: 'almoco', meal_items: [{ name: 'Arroz', calories: 700, protein: 20 }] }], dataPending: false, loadedSlices: TODAS, failedSlices: { profile: true } });
      renderHome();
      await screen.findByTestId('home-v2');
      expect(screen.getByTestId('home-v2-kcal')).toHaveTextContent('700');
      expect(screen.getByTestId('home-v2-kcal').textContent).not.toMatch(/de 2\s?000/);
    });
  });

  it('sem plano e com as provas presas: «A carregar…» no «Hoje» (o «sem plano» diz a prova)', async () => {
    act(() => setDesignV2(true));
    useAppStore.setState({ dataPending: true, loadedSlices: { coachPlans: true, coachPlanItems: true, meals: true, profile: true } });
    renderHome();
    await screen.findByTestId('home-v2');
    expect(screen.getByTestId('home-v2-today-loading')).toBeInTheDocument();
    expect(screen.queryByTestId('home-v2-no-plan-cta')).toBeNull();
  });

  it('o contrário: lidas, os vazios de sempre', async () => {
    act(() => setDesignV2(true));
    useAppStore.setState({ meals: [], dataPending: true, loadedSlices: { coachPlans: true, coachPlanItems: true, raceEvents: true, meals: true, profile: true, goalHistory: true } });
    renderHome();
    await screen.findByTestId('home-v2');
    expect(screen.queryByTestId('home-v2-today-loading')).toBeNull();
    expect(screen.getByTestId('home-v2-no-plan-cta')).toBeInTheDocument();
    expect(screen.getByTestId('home-v2-nutrition-empty')).toBeInTheDocument();
  });
});

