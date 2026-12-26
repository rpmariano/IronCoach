import React from 'react';
import { render, screen, act, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { useAppStore } from '../../store';
import { ToastProvider } from '../shared/ToastProvider';
import { setDesignV2 } from '../../utils/designV2';
import { VOICE_TEXT } from '../../utils/raceDayVoice';
import Home from './Home';

/* O Início v2 no dia da prova (3.ª crítica, 2026-11-30). O relógio parado em dezembro (Lisboa = UTC). */

const DIA = '2026-12-31';
const SILVESTRE = { id: 'sil', name: 'São Silvestre', date: DIA, start_time: '09:00:00', distance_km: 10, race_type: 'estrada', race_priority: 'a', target_time: '50:00', target_time_seconds: 3000, status: 'agendada' };
const PLANO_18 = {
  coachPlans: [{ id: 'p1', status: 'aceite', period_start: '2026-12-28', period_end: '2027-01-03' }],
  coachPlanItems: [
    { id: 'i-prova', plan_id: 'p1', planned_date: DIA, kind: 'corrida', training_type: 'prova', target_distance_km: 10, status: 'pendente' },
    { id: 'i-18', plan_id: 'p1', planned_date: DIA, kind: 'corrida', training_type: 'longo', target_distance_km: 18, status: 'pendente' },
  ],
};

const renderHome = () => render(<ToastProvider><Home /></ToastProvider>);

// O Home carrega o HomeV2 em lazy: sem o módulo já em cache, o primeiro teste do ficheiro esperava
// pela importação dentro do findBy (1 s) e falhava com a máquina carregada (2026-12-07).
beforeAll(async () => { await import('./HomeV2'); }, 30000);

beforeEach(() => {
  window.localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${DIA}T22:35:00Z`));
  useAppStore.setState({
    // Os treinos lidos (sliceRead): sem isto, dataPending desligado e nada carregado é o caso «presos».
    loadedSlices: { training: true },
    session: { user: { id: 'u1' } },
    profile: { id: 'u1', display_name: 'Rui', calorie_goal: 2400, protein_goal: 160, experience_level: 'medio' },
    meals: [], waterLogs: [], runs: [], gymSessions: [], bodyAssessments: [], shoes: [], insightStates: {}, dailyCheckins: [],
    dailySummary: null, dailySummaryLoading: false, coachGoalProposals: [],
    raceEvents: [SILVESTRE], coachPlans: [], coachPlanItems: [],
    impressionShown: new Set(), impressionDismissed: new Set(),
    setActiveTab: vi.fn(() => true), setEditingRaceId: vi.fn(), setOpenCreationMode: vi.fn(), setCoachIntent: vi.fn(),
    loadDailySummary: vi.fn().mockResolvedValue(null),
  });
  act(() => setDesignV2(true));
});
afterEach(() => {
  vi.useRealTimers();
  act(() => setDesignV2(false));
});

describe('Início v2 no dia da prova, às 22:35', () => {
  it('a Carol diz a fala única: o registo, sem «Já cortaste a meta?» nem «Hoje, o que conta é a prova.»', async () => {
    renderHome();
    const carol = await screen.findByTestId('home-v2-carol');
    expect(carol).toHaveTextContent(VOICE_TEXT.porRegistar);
    expect(screen.getByTestId('home-v2').textContent).not.toMatch(/Já cortaste a meta|Parte com calma|Hoje, o que conta é a prova/);
  });

  it('um treino de 18 km no plano no dia da prova: o aviso por baixo do herói e da ação (9.ª crítica, P2)', async () => {
    useAppStore.setState(PLANO_18);
    renderHome();
    const aviso = await screen.findByTestId('home-v2-plan-conflict');
    expect(aviso).toHaveTextContent('O plano precisa de um ajuste');
    expect(aviso).toHaveTextContent(/18 km/);
    expect(screen.getByTestId('home-v2-hero').previousElementSibling.tagName).toBe('H1');
    expect(screen.getByTestId('home-v2-action').compareDocumentPosition(aviso) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('Início v2 no dia da prova, só a prova (distill)', () => {
  it('o herói, a fala da Carol e uma só ação âmbar, «Registar a prova»; sem «Hoje», semana, nutrição, arranque nem check-in', async () => {
    useAppStore.setState({ dailyCheckins: [] });
    renderHome();
    await screen.findByTestId('home-v2-carol');
    expect(screen.getByTestId('home-v2-hero')).toHaveTextContent('São Silvestre, às 9:00');
    const acoes = screen.getAllByTestId('home-v2-action');
    expect(acoes).toHaveLength(1);
    expect(acoes[0]).toHaveTextContent('Registar a prova');
    expect(acoes[0]).toHaveClass('is-race');
    // A ação da Carol não se repete por baixo da frase.
    expect(screen.queryAllByTestId('carol-card-action')).toHaveLength(0);
    for (const id of ['home-v2-today', 'home-v2-week', 'home-v2-nutrition-empty', 'home-v2-grid', 'home-v2-checkin', 'home-v2-race-extras']) {
      expect(screen.queryByTestId(id)).toBeNull();
    }
    expect(screen.queryByText('Como acordaste hoje?')).toBeNull();
    expect(screen.queryByText(/O que falta para começar/)).toBeNull();
  });

  it('«Registar a prova» abre o registo da prova de hoje', async () => {
    const openRaceRun = vi.fn();
    useAppStore.setState({ openRaceRun });
    renderHome();
    (await screen.findByTestId('home-v2-action')).click();
    expect(openRaceRun).toHaveBeenCalledWith('sil');
  });

  it('a prova passada por registar fica numa linha secundária, sem âmbar', async () => {
    useAppStore.setState({ raceEvents: [SILVESTRE, { id: 'trail', name: 'Trail dos Moinhos', date: '2026-12-28', status: 'agendada', distance_km: 15 }] });
    renderHome();
    const linha = await screen.findByTestId('home-v2-pending-race');
    expect(linha).toHaveTextContent('Falta registar: Trail dos Moinhos');
    expect(linha.querySelector('.v2-dot').getAttribute('style')).not.toMatch(/--race/);
    expect(linha.querySelector('button')).not.toHaveClass('is-race');
    expect(screen.getByTestId('home-v2-carol').compareDocumentPosition(linha) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('o conflito do plano continua no ecrã', async () => {
    useAppStore.setState(PLANO_18);
    renderHome();
    expect(await screen.findByTestId('home-v2-plan-conflict')).toBeInTheDocument();
  });
});

describe('Início v2 na véspera', () => {
  it('fala da prova de amanhã: o herói «Amanhã» e a Carol com a véspera', async () => {
    vi.setSystemTime(new Date('2026-12-30T15:00:00Z'));
    renderHome();
    const carol = await screen.findByTestId('home-v2-carol');
    expect(screen.getByTestId('home-v2-hero')).toHaveTextContent('Amanhã');
    expect(carol).toHaveTextContent(/Amanhã é dia de prova: São Silvestre/);
  });

  /* 5.ª crítica, P1: na véspera havia dois «Abrir a prova», o da Carol e o do herói. Fica um só. */
  it('um só «Abrir a prova»: o herói tocável, sem botão no fundo nem o da Carol (6.ª crítica, P1)', async () => {
    vi.setSystemTime(new Date('2026-12-30T15:00:00Z'));
    renderHome();
    const carol = await screen.findByTestId('home-v2-carol');
    expect(screen.getAllByRole('button', { name: /Abrir a prova$/ })).toHaveLength(1);
    expect(screen.getByTestId('home-v2-open-race')).toHaveAccessibleName(/São Silvestre.*Abrir a prova$/);
    expect(screen.queryByTestId('home-v2-action')).toBeNull();
    expect(within(carol).queryByRole('button', { name: /Abrir a prova/ })).toBeNull();
    screen.getByTestId('home-v2-open-race').click();
    expect(useAppStore.getState().setEditingRaceId).toHaveBeenCalledWith('sil');
  });

  it('com um treino por fazer: a ligação do herói, sem o da Carol', async () => {
    vi.setSystemTime(new Date('2026-12-30T15:00:00Z'));
    useAppStore.setState({
      coachPlans: [{ id: 'p1', status: 'aceite', period_start: '2026-12-28', period_end: '2027-01-03' }],
      coachPlanItems: [{ id: 'i-solto', plan_id: 'p1', planned_date: '2026-12-30', kind: 'corrida', training_type: 'continuo', target_distance_km: 4, status: 'pendente' }],
    });
    renderHome();
    const carol = await screen.findByTestId('home-v2-carol');
    expect(screen.getAllByRole('button', { name: /Abrir a prova$/ })).toHaveLength(1);
    expect(screen.getByTestId('home-v2-open-race')).toBeInTheDocument();
    expect(within(carol).queryByRole('button', { name: /Abrir a prova/ })).toBeNull();
    // A ação do dia logo a seguir ao herói (e ao conflito do plano, 8.ª crítica, P2), não no fundo.
    const acao = screen.getByTestId('home-v2-action');
    expect(acao).toHaveTextContent('Registar a corrida de hoje');
    const conflito = screen.getByTestId('home-v2-hero').nextElementSibling;
    expect(conflito).toHaveAttribute('data-testid', 'home-v2-plan-conflict');
    expect(conflito.nextElementSibling).toBe(acao);
  });
});

describe('Início v2 no dia da prova: a segurança (revisão de b2a904c3)', () => {
  const CHECKIN_DOR = { id: 'c1', date: DIA, sleep: 3, energy: 3, stress: 2, pain: 8, pain_location: 'Joelho' };

  it('com dor acima do limiar no check-in, o aviso sobe ao topo e o check-in feito fica à vista', async () => {
    useAppStore.setState({ dailyCheckins: [CHECKIN_DOR], ...PLANO_18 });
    renderHome();
    const dor = await screen.findByTestId('home-v2-pain-alert');
    expect(dor).toHaveTextContent('A dor que marcaste hoje');
    expect(dor).toHaveTextContent(/Uma dor de 8 \(joelho\)/);
    // A segurança por cima do herói; o plano por baixo (9.ª crítica, P2).
    const conflito = screen.getByTestId('home-v2-plan-conflict');
    expect(dor.compareDocumentPosition(conflito) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(dor.compareDocumentPosition(screen.getByTestId('home-v2-hero')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId('home-v2-hero').compareDocumentPosition(conflito) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // O check-in já feito continua, com a resposta dela; a pergunta não.
    expect(screen.getByTestId('home-v2-checkin')).toBeInTheDocument();
    expect(screen.getByTestId('checkin-card-done')).toBeInTheDocument();
    expect(screen.getByTestId('checkin-reply')).toHaveAttribute('data-tone', 'warn');
    expect(screen.queryByText('Como acordaste hoje?')).toBeNull();
  });

  it('um assunto dela: o da dor fica por cima do herói, o dos objetivos desce', async () => {
    const comMotivo = (coach_intervention_reason) => useAppStore.setState((s) => ({ profile: { ...s.profile, coach_intervention_status: 'needed', coach_intervention_reason } }));
    const antesDoHeroi = () => !!(screen.getByTestId('home-v2-topics-alert').compareDocumentPosition(screen.getByTestId('home-v2-hero')) & Node.DOCUMENT_POSITION_FOLLOWING);
    comMotivo('Dor 7/10 (joelho) na última corrida.');
    const { unmount } = renderHome();
    await screen.findByTestId('home-v2-carol');
    expect(antesDoHeroi()).toBe(true);
    unmount();
    comMotivo('Registo com valores por confirmar.');
    renderHome();
    await screen.findByTestId('home-v2-carol');
    expect(antesDoHeroi()).toBe(false);
  });

  it('dor baixa: sem aviso no topo; o check-in feito fica', async () => {
    useAppStore.setState({ dailyCheckins: [{ ...CHECKIN_DOR, pain: 2 }] });
    renderHome();
    await screen.findByTestId('home-v2-carol');
    expect(screen.queryByTestId('home-v2-pain-alert')).toBeNull();
    expect(screen.getByTestId('checkin-card-done')).toBeInTheDocument();
  });

  it('sem check-in feito: nem a pergunta nem o cartão', async () => {
    renderHome();
    await screen.findByTestId('home-v2-carol');
    expect(screen.queryByTestId('home-v2-checkin')).toBeNull();
    expect(screen.queryByText('Como acordaste hoje?')).toBeNull();
  });
});

describe('Início v2 na semana da prova (4.ª crítica, P2)', () => {
  it('às 22:35, a de hoje por registar e outra amanhã: o herói é a de amanhã, a Carol a véspera, e a de hoje numa linha discreta', async () => {
    const AMANHA = { id: 'noturna', name: 'Corrida Noturna', date: '2027-01-01', start_time: '21:00:00', distance_km: 10, race_type: 'estrada', race_priority: 'b', status: 'agendada' };
    useAppStore.setState({ raceEvents: [SILVESTRE, AMANHA] });
    renderHome();
    const carol = await screen.findByTestId('home-v2-carol');
    expect(screen.getByTestId('home-v2-hero')).toHaveTextContent('Amanhã');
    expect(screen.getByTestId('home-v2-hero')).toHaveTextContent('Corrida Noturna');
    expect(carol).toHaveTextContent(/Amanhã é dia de prova: Corrida Noturna/);
    const pend = screen.getByTestId('home-v2-pending-race');
    expect(pend).toHaveTextContent('Falta registar: São Silvestre');
    expect(pend.querySelector('button')).not.toHaveClass('is-race');
  });
});

describe('Início v2 na semana da prova · o «Hoje» depois da prova', () => {
  it('passada à véspera da de amanhã, o «Hoje» diz que a prova de hoje já passou (não «o que conta é a prova»)', async () => {
    const AMANHA = { id: 'noturna', name: 'Corrida Noturna', date: '2027-01-01', start_time: '21:00:00', distance_km: 10, race_type: 'estrada', race_priority: 'b', status: 'agendada' };
    // Só o item da prova no plano de hoje: o «Hoje» é o da prova.
    useAppStore.setState({ raceEvents: [SILVESTRE, AMANHA], coachPlans: PLANO_18.coachPlans, coachPlanItems: [PLANO_18.coachPlanItems[0]] });
    renderHome();
    await screen.findByTestId('home-v2-carol');
    const hoje = screen.getByTestId('home-v2-today');
    expect(hoje).toHaveTextContent('Prova: São Silvestre');
    expect(hoje).toHaveTextContent('A prova de hoje já passou.');
    expect(hoje).not.toHaveTextContent(/o que conta é a prova/);
  });
});

/* 21.ª crítica, n.º 33: registada, a prova de hoje dizia só «A prova de hoje já passou.», como se estivesse esquecida.
   Agora diz o resultado, e o toque abre-a. */
describe('Início v2 · a prova de hoje registada (21.ª crítica, n.º 33)', () => {
  const AMANHA = { id: 'noturna', name: 'Corrida Noturna', date: '2027-01-01', start_time: '21:00:00', distance_km: 10, race_type: 'estrada', race_priority: 'b', status: 'agendada' };
  const CORRIDA = { id: 'run-sil', race_id: 'sil', kind: 'competicao', date: DIA, distance_km: 10, duration_seconds: 2832, created_at: `${DIA}T11:00:00Z` };
  it('com o resultado: «Prova registada: 47:12.», e o toque abre a prova', async () => {
    useAppStore.setState({ raceEvents: [{ ...SILVESTRE, status: 'concluida' }, AMANHA], runs: [CORRIDA], coachPlans: PLANO_18.coachPlans, coachPlanItems: [PLANO_18.coachPlanItems[0]] });
    renderHome();
    await screen.findByTestId('home-v2-carol');
    const hoje = screen.getByTestId('home-v2-today');
    expect(hoje).toHaveTextContent('Prova registada: 47:12.');
    expect(hoje).not.toHaveTextContent('A prova de hoje já passou.');
    screen.getByRole('button', { name: 'Prova registada: 47:12.' }).click();
    expect(useAppStore.getState().setEditingRaceId).toHaveBeenCalledWith('sil');
  });
  it('o contrário: por registar, sem resultado', async () => {
    useAppStore.setState({ raceEvents: [SILVESTRE, AMANHA], coachPlans: PLANO_18.coachPlans, coachPlanItems: [PLANO_18.coachPlanItems[0]] });
    renderHome();
    await screen.findByTestId('home-v2-carol');
    expect(screen.getByTestId('home-v2-today')).not.toHaveTextContent('Prova registada');
  });
});

