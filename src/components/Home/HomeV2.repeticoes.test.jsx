import React from 'react';
import { render, screen, act, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { useAppStore } from '../../store';
import { ToastProvider } from '../shared/ToastProvider';
import { setDesignV2 } from '../../utils/designV2';
import { withoutDayLine } from '../../utils/homeV2Focus';
import Home from './Home';

/* 6.ª crítica, P2: o Início repetia-se três vezes («O plano não pede treino hoje» + «Sem treino no
   plano» + a faixa; «Hoje é dia de prova» + «Hoje, o que conta é a prova»). Quando o «Hoje» já diz o
   quê, a Carol diz o porquê ou cala-se. */

describe('withoutDayLine', () => {
  it('escolhe a versão sem a frase do dia; fica o resto; só ela, a mensagem sai', () => {
    const so = { key: 'hoje', text: 'O plano não pede treino hoje.', withoutDay: { text: '', rest: null } };
    const comAgua = { key: 'warnings', text: 'O plano não pede treino hoje. Ainda não vi água hoje.', withoutDay: { text: 'Ainda não vi água hoje.', rest: 'Ainda não vi água hoje.' } };
    const outra = { key: 'meal_suggestion', text: 'Ao jantar, arroz.' };
    expect(withoutDayLine([so, comAgua, outra])).toEqual([
      { ...comAgua, text: 'Ainda não vi água hoje.', withoutDay: null, rest: undefined },
      outra,
    ]);
  });

  // Revisão de 6e74f7a2: cortar a frase do texto falhava sem sinal se o espaçamento mudasse.
  it('não depende do texto exato: espaços e pontuação diferentes não deixam a frase ficar', () => {
    const m = { key: 'warnings', text: 'O plano não pede treino hoje .  Ainda não vi água hoje.', withoutDay: { text: 'Ainda não vi água hoje.', rest: null } };
    const [r] = withoutDayLine([m]);
    expect(r.text).toBe('Ainda não vi água hoje.');
    expect(r.text).not.toMatch(/não pede treino/);
  });
});

const DIA = '2026-12-09';
// O limite do teste tem de caber a espera do renderHome (por omissão são 5 s).
vi.setConfig({ testTimeout: 20000 });
/* O Início carrega peças à parte: com a máquina carregada passa de 1 s (o tempo por omissão do findBy).
   Espera-se por ele como no HomeV2.plano.test. */
const renderHome = async () => {
  render(<ToastProvider><Home /></ToastProvider>);
  await screen.findByTestId('home-v2', {}, { timeout: 15000 });
};
beforeAll(async () => { await import('./HomeV2'); }, 30000);

describe('Início sem treino no plano', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${DIA}T10:00:00Z`));
    useAppStore.setState({
      session: { user: { id: 'u1' } },
      profile: { id: 'u1', display_name: 'Rui', calorie_goal: 2400, protein_goal: 160, experience_level: 'medio' },
      meals: [], waterLogs: [], runs: [], gymSessions: [], bodyAssessments: [], shoes: [], insightStates: {},
      dailyCheckins: [{ id: 'c', date: DIA, sleep: 4, energy: 4, stress: 2, pain: 0 }],
      dailySummary: null, dailySummaryLoading: false, coachGoalProposals: [], raceEvents: [],
      coachPlans: [{ id: 'p1', status: 'aceite', period_start: '2026-12-07', period_end: '2026-12-13' }],
      coachPlanItems: [{ id: 'i', plan_id: 'p1', planned_date: '2026-12-11', kind: 'corrida', training_type: 'continuo', target_distance_km: 6, status: 'pendente' }],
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

  it('o «Hoje» diz «Sem treino no plano» e a Carol não o repete', async () => {
    await renderHome();
    expect(await screen.findByTestId('home-v2-today')).toHaveTextContent('Sem treino no plano');
    const carol = screen.queryByTestId('home-v2-carol');
    expect(carol?.textContent || '').not.toMatch(/não há treino no plano|não pede treino hoje|não tens treino no plano/);
  });

  // 9.ª crítica: a fala da Carol está por cima da faixa e não muda com o dia escolhido. Aparecer só com
  // outro dia (e5b4cea9) empurrava a faixa debaixo do dedo.
  it('com outro dia escolhido na faixa, a fala da Carol fica como estava', async () => {
    await renderHome();
    await screen.findByTestId('home-v2-today');
    const antes = screen.queryByTestId('home-v2-carol')?.textContent;
    fireEvent.click(screen.getAllByTestId('home-v2-week-day').find((b) => b.getAttribute('aria-label').startsWith('sexta')));
    await waitFor(() => expect(screen.queryByTestId('home-v2-today')).toBeNull());
    expect(screen.queryByTestId('home-v2-carol')?.textContent).toBe(antes);
  });
});
