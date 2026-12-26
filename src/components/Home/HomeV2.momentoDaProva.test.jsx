import React from 'react';
import { render, screen, act, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { useAppStore } from '../../store';
import { ToastProvider } from '../shared/ToastProvider';
import { setDesignV2 } from '../../utils/designV2';
import { raceMoment, raceStarted } from '../../utils/raceDayPhase';
import { groupRaces } from '../../utils/raceList';
import { pendingRacesOf } from '../../utils/homeV2Focus';
import Home from './Home';

/* 6.ª crítica, P1: a prova de hoje tinha três estados em três ecrãs. Um só modelo (raceMoment, em
   utils/raceDayPhase.js) para as Provas, o Início e o hub. O relógio parado (Lisboa = UTC em dezembro). */

const DIA = '2026-12-09';
const PROVA = { id: 'hoje', name: 'Meia da Ponte', date: DIA, start_time: '09:00:00', distance_km: 21.1, race_type: 'estrada', race_priority: 'a', target_time: '2:15:04', target_time_seconds: 8104, status: 'agendada' };
const SETE = { id: 'sete', name: 'Corrida de 7 dez', date: '2026-12-07', status: 'agendada', distance_km: 10 };
const SEIS = { id: 'seis', name: 'Trail de 6 dez', date: '2026-12-06', status: 'agendada', distance_km: 15 };
const em = (hhmm) => new Date(`${DIA}T${hhmm}:00Z`);

describe('raceMoment: a régua única', () => {
  it('futura, antes, a correr, por registar, registada', () => {
    expect(raceMoment({ ...PROVA, date: '2026-12-20' }, { agora: em('10:33') })).toBe('futura');
    expect(raceMoment(PROVA, { agora: em('08:00') })).toBe('antes');
    expect(raceMoment(PROVA, { agora: em('10:33') })).toBe('aCorrer');
    expect(raceMoment(PROVA, { agora: em('13:00') })).toBe('porRegistar');
    expect(raceMoment(SETE, { agora: em('08:00') })).toBe('porRegistar');
    expect(raceMoment({ ...PROVA, status: 'concluida' }, { agora: em('08:00') })).toBe('registada');
    expect(raceStarted('aCorrer') && raceStarted('porRegistar')).toBe(true);
    expect(raceStarted('antes') || raceStarted('futura') || raceStarted('registada')).toBe(false);
  });
});

describe('Provas: a de hoje, depois da partida, está nas por registar', () => {
  it('antes da partida é «hoje» nas próximas; às 10:33 passa a «Por registar»', () => {
    const antes = groupRaces({ raceEvents: [PROVA], runs: [], today: DIA, agora: em('08:00') });
    expect(antes.proximas.map((e) => e.race.id)).toEqual(['hoje']);
    expect(antes.porRegistar).toHaveLength(0);
    const depois = groupRaces({ raceEvents: [PROVA], runs: [], today: DIA, agora: em('10:33') });
    expect(depois.proximas).toHaveLength(0);
    expect(depois.porRegistar.map((e) => e.race.id)).toEqual(['hoje']);
  });

  it('sem relógio, a régua de sempre, ao dia', () => {
    expect(groupRaces({ raceEvents: [PROVA], runs: [], today: DIA }).proximas).toHaveLength(1);
  });
});

describe('pendingRacesOf: todas, da mais recente para a mais antiga', () => {
  it('duas por registar', () => {
    expect(pendingRacesOf({ raceEvents: [SEIS, SETE, PROVA], today: DIA }).map((r) => r.id)).toEqual(['sete', 'seis']);
  });
});

const renderHome = () => render(<ToastProvider><Home /></ToastProvider>);
beforeAll(async () => { await import('./HomeV2'); }, 30000);

describe('Início', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(em('10:33'));
    useAppStore.setState({
      // Os treinos lidos (sliceRead): sem isto, dataPending desligado e nada carregado é o caso «presos».
      loadedSlices: { training: true },
      session: { user: { id: 'u1' } },
      profile: { id: 'u1', display_name: 'Rui', calorie_goal: 2400, protein_goal: 160, experience_level: 'medio' },
      meals: [], waterLogs: [], runs: [], gymSessions: [], bodyAssessments: [], shoes: [], insightStates: {}, dailyCheckins: [],
      dailySummary: null, dailySummaryLoading: false, coachGoalProposals: [],
      raceEvents: [], coachPlans: [], coachPlanItems: [],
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

  // Revisão de 6e74f7a2: antes da partida, «Abrir o plano da prova» abria só o hub.
  it('antes da partida, «Abrir o plano da prova» abre o hub já no plano dos ritmos', async () => {
    vi.setSystemTime(em('07:00'));
    useAppStore.setState({ raceEvents: [PROVA], raceHubFocus: null });
    renderHome();
    const acao = await screen.findByTestId('home-v2-action');
    expect(acao).toHaveTextContent('Abrir o plano da prova');
    act(() => { acao.click(); });
    expect(useAppStore.getState().setEditingRaceId).toHaveBeenCalledWith('hoje');
    expect(useAppStore.getState().raceHubFocus).toEqual({ raceId: 'hoje', focus: 'plano' });
  });

  it('lista todas as provas por registar, uma linha cada (a de 7 dez já não some)', async () => {
    useAppStore.setState({ raceEvents: [PROVA, SETE, SEIS] });
    renderHome();
    await screen.findByTestId('home-v2-hero');
    const linhas = screen.getAllByTestId('home-v2-pending-race');
    expect(linhas.map((l) => l.textContent)).toEqual([
      expect.stringContaining('Corrida de 7 dez'),
      expect.stringContaining('Trail de 6 dez'),
    ]);
  });

  it('uma prova só no plano, sem estar na agenda: nada de «dia de prova» nem «o que conta é a prova»', async () => {
    useAppStore.setState({
      raceEvents: [],
      coachPlans: [{ id: 'p1', status: 'aceite', period_start: '2026-12-07', period_end: '2026-12-13' }],
      coachPlanItems: [
        { id: 'i-prova', plan_id: 'p1', planned_date: DIA, kind: 'corrida', training_type: 'prova', target_distance_km: 21, status: 'pendente' },
        { id: 'i-x', plan_id: 'p1', planned_date: '2026-12-11', kind: 'corrida', training_type: 'continuo', target_distance_km: 6, status: 'pendente' },
      ],
    });
    renderHome();
    const hoje = await screen.findByTestId('home-v2-today');
    const home = screen.getByTestId('home-v2');
    expect(home.textContent).not.toMatch(/Hoje é dia de prova|o que conta é a prova/);
    // Dito uma vez (revisão de 6e74f7a2): o herói tem o facto, o «Hoje» a explicação, a Carol cala-se.
    expect(screen.getByTestId('home-v2-hero')).toHaveTextContent('hoje, prova no plano');
    expect(screen.getByTestId('home-v2-hero')).toHaveAttribute('aria-label', 'O treino de hoje');
    expect(hoje).toHaveTextContent('Não está nas tuas provas');
    expect(hoje).not.toHaveTextContent(/prova no plano/i);
    expect(home.textContent.match(/prova no plano/gi)).toHaveLength(1);
    expect(screen.queryByTestId('home-v2-carol')?.textContent || '').not.toMatch(/O plano marca uma prova hoje/);
  });
  /* 7.ª crítica, P2: a prova só no plano tem caminho. «Marcar nas Provas» abre a prova
     nova com a data e a distância do item do plano; sem ação do dia, o check-in sobe para o topo. */
  describe('a prova só no plano tem caminho', () => {
    const SO_NO_PLANO = {
      raceEvents: [],
      racePrefill: null,
      coachPlans: [{ id: 'p1', status: 'aceite', period_start: '2026-12-07', period_end: '2026-12-13' }],
      coachPlanItems: [
        { id: 'i-prova', plan_id: 'p1', planned_date: DIA, kind: 'corrida', training_type: 'prova', target_distance_km: 21.1, status: 'pendente' },
        { id: 'i-x', plan_id: 'p1', planned_date: '2026-12-11', kind: 'corrida', training_type: 'continuo', target_distance_km: 6, status: 'pendente' },
      ],
    };

    it('«Marcar nas Provas» no «Hoje» abre a prova nova com a data e a distância do plano', async () => {
      useAppStore.setState(SO_NO_PLANO);
      renderHome();
      const hoje = await screen.findByTestId('home-v2-today');
      act(() => { within(hoje).getByRole('button', { name: 'Marcar nas Provas' }).click(); });
      expect(useAppStore.getState().racePrefill).toEqual({ date: DIA, distance_km: '21.1' });
      expect(useAppStore.getState().setOpenCreationMode).toHaveBeenCalledWith('race');
    });

    it('a ação aparece uma só vez: o herói diz o facto, o «Hoje» tem o botão (11.ª crítica)', async () => {
      useAppStore.setState(SO_NO_PLANO);
      renderHome();
      await screen.findByTestId('home-v2-today');
      expect(screen.getAllByRole('button', { name: /Marcar nas Provas/ })).toHaveLength(1);
      expect(screen.getAllByText(/Marcar nas Provas/)).toHaveLength(1);
      expect(screen.getByTestId('home-v2-hero')).toHaveTextContent('21,1 km');
    });

    it('sem ação do dia, o check-in vem logo a seguir ao herói, antes do «Hoje»', async () => {
      useAppStore.setState(SO_NO_PLANO);
      renderHome();
      const hoje = await screen.findByTestId('home-v2-today');
      expect(screen.queryByTestId('home-v2-action')).toBeNull();
      const checkins = screen.getAllByTestId('home-v2-checkin');
      expect(checkins).toHaveLength(1);
      const heroi = screen.getByTestId('home-v2-hero');
      expect(heroi.nextElementSibling).toBe(checkins[0]);
      expect(checkins[0].compareDocumentPosition(hoje) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('com uma ação do dia (um treino por fazer), o check-in fica no fundo', async () => {
      useAppStore.setState({
        ...SO_NO_PLANO,
        coachPlanItems: [{ id: 'i-c', plan_id: 'p1', planned_date: DIA, kind: 'corrida', training_type: 'continuo', target_distance_km: 6, status: 'pendente' }],
      });
      renderHome();
      await screen.findByTestId('home-v2-action');
      const checkin = screen.getByTestId('home-v2-checkin');
      expect(screen.getByTestId('home-v2-hero').nextElementSibling).not.toBe(checkin);
      expect(screen.getByTestId('home-v2-today').compareDocumentPosition(checkin) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  });
});
