import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useAppStore } from '../../store';
import { todayISO, addDaysISO } from '../../lib/utils';
import { ToastProvider } from '../shared/ToastProvider';
import { setDesignV2 } from '../../utils/designV2';
import Home from './Home';

/* A entrada para «O plano» no Início v2 (2026-12-08): o ecrã ficou sem caminho quando saiu o
   Início v1 (52262e45). Uma .v2-row na secção de hoje, só com plano aceite em curso. */

/* O relógio parado (como em ad19f34c): o CI de master corre esta suite antes do deploy, e um teste
   que depende da data real é uma bomba-relógio. Quinta, 10 dez 2026, 10:00. */
const AGORA = new Date(2026, 11, 10, 10, 0);
vi.useFakeTimers({ toFake: ['Date'] });
vi.setSystemTime(AGORA);
const today = todayISO();
const inDays = (n) => addDaysISO(today, n);

const baseState = {
  profile: { id: 'user-1', display_name: 'Rui', calorie_goal: 2400, protein_goal: 160 },
  meals: [{ id: 'm1', date: today }], waterLogs: [], runs: [], gymSessions: [], bodyAssessments: [], shoes: [], insightStates: {}, dailyCheckins: [],
  dailySummary: null, dailySummaryLoading: false,
  raceEvents: [], coachPlans: [], coachPlanItems: [], coachGoalProposals: [],
  impressionShown: new Set(), impressionDismissed: new Set(),
  openCreationMode: null,
};
const PLANO = {
  coachPlans: [{ id: 'p1', status: 'aceite', period_start: today, period_end: inDays(7) }],
  coachPlanItems: [
    { id: 'i1', plan_id: 'p1', planned_date: today, kind: 'corrida', training_type: 'continuo', target_distance_km: 8, status: 'pendente' },
    { id: 'i2', plan_id: 'p1', planned_date: inDays(1), kind: 'corrida', training_type: 'longo', target_distance_km: 18, status: 'pendente' },
  ],
};

/* O Início carrega peças à parte: na primeira montagem do ficheiro, a frio, passa de 1 s (o tempo por
   omissão do findBy) e o teste falhava sem ter visto o ecrã. Espera-se pelo Início como nos outros. */
const renderHome = async () => {
  render(<ToastProvider><Home /></ToastProvider>);
  await screen.findByTestId('home-v2', {}, { timeout: 20000 });
};

// Com a máquina carregada, a primeira montagem passa dos 5 s que cada teste tem por omissão.
vi.setConfig({ testTimeout: 20000 });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AGORA);
  window.localStorage.clear();
  act(() => setDesignV2(true));
  useAppStore.setState({ ...baseState, setActiveTab: vi.fn(() => true), setEditingRaceId: vi.fn(), setCoachIntent: vi.fn(), loadDailySummary: vi.fn().mockResolvedValue(null) });
});
afterEach(() => { act(() => setDesignV2(false)); vi.useRealTimers(); });

describe('Início v2: a linha «O plano»', () => {
  it('com plano aceite: a linha aparece na secção de hoje, com o ícone, o subtítulo e o chevron, e abre o ecrã', async () => {
    useAppStore.setState(PLANO);
    await renderHome();
    const linha = await screen.findByTestId('home-v2-plano');
    expect(linha.tagName).toBe('BUTTON');
    expect(linha).toHaveClass('v2-row', 'is-solo');
    expect(linha).toHaveTextContent('O plano');
    expect(linha.querySelector('.v2-row-s')).toHaveTextContent('Os próximos treinos, um a um');
    expect(linha.querySelectorAll('svg')).toHaveLength(2);
    // Logo a seguir ao bloco de hoje, antes da faixa da semana.
    expect(screen.getByTestId('home-v2-today').compareDocumentPosition(linha) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(linha);
    expect(useAppStore.getState().openCreationMode).toBe('plano');
  });

  it('sem plano aceite (nenhum, ou só propostas): a linha não aparece', async () => {
    await renderHome();
    await screen.findByTestId('home-v2');
    expect(screen.queryByTestId('home-v2-plano')).toBeNull();
    act(() => useAppStore.setState({ coachPlans: [{ id: 'p2', status: 'proposto', period_start: today, period_end: inDays(7) }], coachPlanItems: [] }));
    expect(screen.queryByTestId('home-v2-plano')).toBeNull();
  });
  // Que a linha abre mesmo o ecrã, com a App inteira: App.planoEntrada.test.jsx.
});
