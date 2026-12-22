import React from 'react';
import { render, screen, act, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';

// O HomeV2 é lazy no Home: pré-carregado, o primeiro findBy não espera pela importação (2026-12-07).
beforeAll(async () => { await import('./HomeV2'); }, 30000);
import { useAppStore } from '../../store';
import { todayISO, addDaysISO } from '../../lib/utils';
import { ToastProvider } from '../shared/ToastProvider';
import { setDesignV2 } from '../../utils/designV2';
import Home from './Home';
import { weekStartISO } from './DayPlanCard';

/* Os avisos do Início: tudo o que a v1 avisava, a v2 também avisa, nas mesmas condições (pedido do
   Rui, 25/11: «os popups de alerta para falar com a Carol não estavam a aparecer» com o v2). Até ao
   lote 2 (2026-12-07) cada caso montava o mesmo estado com o v2 desligado e ligado e comparava; com
   a v1 do Início apagada, cada caso diz o que a v1 dizia e confirma-o na v2. */

const today = todayISO();
const tomorrow = addDaysISO(today, 1);
const inDays = (n) => addDaysISO(today, n);

const baseState = {
  profile: { id: 'user-1', display_name: 'Rui', calorie_goal: 2400, protein_goal: 160 },
  meals: [{ id: 'm1', date: today }],
  waterLogs: [], runs: [], gymSessions: [], bodyAssessments: [], shoes: [], insightStates: {},
  dailySummary: null, dailySummaryLoading: false, dailySummaryNotice: null,
  raceEvents: [], coachPlans: [], coachPlanItems: [], coachGoalProposals: [],
  impressionShown: new Set(), impressionDismissed: new Set(),
};

beforeEach(() => {
  window.localStorage.clear();
  useAppStore.setState({
    ...baseState,
    setActiveTab: vi.fn(() => true), setEditingRaceId: vi.fn(), setOpenCreationMode: vi.fn(),
    setCoachIntent: vi.fn(), loadDailySummary: vi.fn().mockResolvedValue(null), logImpression: vi.fn(),
  });
});
afterEach(() => act(() => setDesignV2(false)));

/* Monta o Início (v2) e devolve o que `find` encontrou. */
async function noInicio(find) {
  act(() => setDesignV2(true));
  render(<ToastProvider><Home /></ToastProvider>);
  // O HomeV2 é lazy: a primeira carga, numa máquina carregada, passa do segundo por omissão.
  await screen.findByTestId('home-v2', {}, { timeout: 15000 });
  const out = find();
  cleanup();
  return out;
}

describe('Início — os avisos da v1 também na v2', () => {
  it('o botão flutuante da Carol com o contador (useCarolNotices): uma divergência do plano', async () => {
    useAppStore.setState({
      raceEvents: [{ id: 'r1', date: tomorrow, name: 'Corrida do Tejo', status: 'agendada', distance_km: 10 }],
      coachPlans: [{ id: 'p1', status: 'aceite', period_start: today, period_end: inDays(7) }],
      coachPlanItems: [{ id: 'i1', plan_id: 'p1', planned_date: tomorrow, kind: 'corrida', training_type: 'longo', status: 'pendente' }],
    });
    expect(await noInicio(() => screen.queryByTestId('coach-insight-button')?.getAttribute('data-alerts'))).toBe('1');
  });

  it('a intervenção da Carol (coach_intervention_status needed) conta no botão', async () => {
    useAppStore.setState({ profile: { ...baseState.profile, coach_intervention_status: 'needed', coach_intervention_reason: 'Dor no joelho' } });
    expect(Number(await noInicio(() => screen.queryByTestId('coach-insight-button')?.getAttribute('data-alerts')))).toBeGreaterThan(0);
  });

  it('sem plano, só com uma proposta: o «Hoje» diz que está no chat (e sem o aviso repetido)', async () => {
    useAppStore.setState({ coachPlans: [{ id: 'pp', status: 'proposto', period_start: today, period_end: inDays(7) }] });
    const r = await noInicio(() => ({ copy: !!screen.queryByText('A proposta está no chat'), banner: !!screen.queryByText('Tens uma proposta minha por rever') }));
    expect(r).toEqual({ copy: true, banner: false });
  });

  it('com plano aceite e outra proposta: o aviso das propostas por rever', async () => {
    useAppStore.setState({
      coachPlans: [
        { id: 'p1', status: 'aceite', period_start: today, period_end: inDays(7) },
        { id: 'pp', status: 'proposto', period_start: inDays(8), period_end: inDays(14) },
      ],
      coachPlanItems: [{ id: 'i1', plan_id: 'p1', planned_date: today, kind: 'corrida', training_type: 'continuo', target_distance_km: 5, status: 'pendente' }],
    });
    expect(await noInicio(() => !!screen.queryByText('Tens uma proposta minha por rever'))).toBe(true);
  });

  it('sem plano nenhum: «Sem plano acordado» e o pedido à Carol', async () => {
    expect(await noInicio(() => !!screen.queryByText('Sem plano acordado'))).toBe(true);
  });

  it('a semana do plano cumprida', async () => {
    // A semana é de segunda a domingo (19.ª crítica, A1-7): o plano começa na segunda desta semana.
    const segunda = weekStartISO(today);
    useAppStore.setState({
      coachPlans: [{ id: 'p1', status: 'aceite', period_start: segunda, period_end: inDays(7) }],
      coachPlanItems: [
        { id: 'a', plan_id: 'p1', planned_date: segunda, kind: 'corrida', training_type: 'continuo', target_distance_km: 8, status: 'concluido', actual_date: segunda },
        { id: 'c', plan_id: 'p1', planned_date: today, kind: 'corrida', training_type: 'continuo', target_distance_km: 5, status: 'concluido', actual_date: today },
      ],
    });
    expect(await noInicio(() => screen.queryByTestId('week-done')?.textContent || null)).toMatch(/Semana 1 cumprida/);
  });

  it('o marco da contagem da prova (a 7 dias)', async () => {
    useAppStore.setState({ raceEvents: [{ id: 'r7', name: 'Meia', date: inDays(7), status: 'agendada', distance_km: 21.0975, race_priority: 'a' }] });
    expect(await noInicio(() => screen.queryByTestId('race-milestone')?.textContent || null)).toMatch(/^Uma semana\./);
  });

  it('a ação da mensagem da Carol no dia da prova: no v2 é a única ação do Início (3.ª crítica)', async () => {
    // A fala depende da hora (de madrugada a única ação é abrir a prova, que o herói já faz): fixa-se depois da meta.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${today}T12:00:00`) });
    useAppStore.setState({ raceEvents: [{ id: 'rh', name: 'São Silvestre', date: today, start_time: '09:00:00', status: 'agendada', distance_km: 10 }] });
    const r = await noInicio(() => ({
      carol: screen.queryAllByTestId('carol-card-action').map((b) => b.textContent),
      action: screen.queryAllByTestId('home-v2-action').map((b) => b.textContent),
    }));
    // No v2 a ação da Carol não se repete: é o botão âmbar, um só.
    expect(r.carol).toEqual([]);
    vi.useRealTimers();
    expect(r.action).toHaveLength(1);
    expect(r.action[0]).toBeTruthy();
  });

  it('a prova concluída no dia a seguir (ProvaConcluidaCard), sem outra prova marcada', async () => {
    const ontem = inDays(-1);
    useAppStore.setState({
      raceEvents: [{ id: 'rc', name: 'São Silvestre', date: ontem, status: 'concluida', distance_km: 10, target_time_seconds: 3000 }],
      runs: [{ id: 'run-c', race_id: 'rc', kind: 'competicao', date: ontem, distance_km: 10, duration_seconds: 2998, details: { official_time_seconds: 2998 } }],
    });
    expect(await noInicio(() => screen.queryByTestId('race-card-completed')?.textContent || null)).toMatch(/Prova concluída · ontem.*São Silvestre/);
  });

  it('o check-in por fazer: só o cartão dele, sem o botão «Fazer o check-in» repetido (6.ª crítica, P1)', async () => {
    act(() => setDesignV2(true));
    useAppStore.setState({ dailyCheckins: [], checkinRequested: false });
    render(<ToastProvider><Home /></ToastProvider>);
    await screen.findByTestId('home-v2');
    expect(screen.getByTestId('home-v2-checkin')).toBeInTheDocument();
    expect(screen.queryByTestId('home-v2-action')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Fazer o check-in' })).toBeNull();
  });

  /* O pedido de check-in do store (requestCheckin: as boas-vindas da manhã, CarolWelcome) continua a
     abrir a folha no Início v2, agora que o check-in é só o cartão (revisão de 6e74f7a2). */
  it('o pedido de check-in pelo store abre a folha no cartão do Início, sem mexer no DOM', async () => {
    act(() => setDesignV2(true));
    useAppStore.setState({ dailyCheckins: [], checkinRequested: false });
    render(<ToastProvider><Home /></ToastProvider>);
    await screen.findByTestId('home-v2-checkin');
    expect(screen.queryByRole('dialog')).toBeNull();
    act(() => { useAppStore.getState().requestCheckin(); });
    // O CheckinCard ouve o pedido, abre a folha e limpa-o.
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(useAppStore.getState().checkinRequested).toBe(false);
  });

  it('o aviso da quota do resumo', async () => {
    useAppStore.setState({ dailySummary: { date: today, recap: 'Ontem correste.' }, dailySummaryNotice: { text: 'Hoje já usei os pedidos todos; amanhã há mais.', day: today } });
    expect(await noInicio(() => screen.queryByTestId('carol-quota-notice')?.textContent || null)).toMatch(/pedidos todos/);
  });
});
