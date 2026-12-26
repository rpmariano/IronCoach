import React from 'react';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useAppStore } from '../../store';
import { setDesignV2 } from '../../utils/designV2';
import { raceRegisterable } from '../../utils/raceDayPhase';
import { ToastProvider } from './ToastProvider';
import PlanoScreen from '../Home/PlanoScreen';
import RaceCard from '../Run/RaceCard';
import Calendar from '../Calendar/Calendar';
import BodyRegistration from '../Body/BodyRegistration';

/* 10.ª crítica, P2 · um só «Registar», nunca antes da partida; e o dia vazio do Calendário. */
vi.mock('../../lib/supabase', () => ({
  supabase: {
    auth: { getSession: vi.fn(async () => ({ data: { session: null } })) },
    from: () => {
      const q = { delete: () => q, update: () => q, eq: () => q, select: () => q, order: () => q, limit: () => q, maybeSingle: async () => ({ data: null, error: null }), then: (r, j) => Promise.resolve({ data: [], error: null }).then(r, j) };
      return q;
    },
  },
}));

const HOJE = '2026-12-09'; // quarta-feira
const prova = (o = {}) => ({ id: 'p9', name: 'Corrida do Tejo', date: HOJE, distance_km: 10, race_type: 'estrada', status: 'planeada', start_time: '15:00', ...o });
const as = (h) => vi.setSystemTime(new Date(`${HOJE}T${h}:00`));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  as('10:00');
  window.localStorage.clear();
  useAppStore.setState({
    // Os treinos lidos (sliceRead): sem isto, dataPending desligado e nada carregado é o caso «presos».
    loadedSlices: { training: true },
    runs: [], gymSessions: [], meals: [], bodyAssessments: [], raceEvents: [], coachPlans: [], coachPlanItems: [],
    profile: { id: 'u1' }, session: { user: { id: 'u1' } }, pendingCalendarDate: null, calendarView: null, registerSheetDay: null, registerDay: null,
  });
  act(() => setDesignV2(true));
});
afterEach(() => { cleanup(); act(() => setDesignV2(false)); vi.useRealTimers(); });

describe('raceRegisterable', () => {
  it('com hora marcada, só depois da partida; sem hora, no próprio dia; nunca na véspera nem já registada', () => {
    const agora = new Date();
    expect(raceRegisterable(prova(), { agora })).toBe(false);
    expect(raceRegisterable(prova({ start_time: '09:00' }), { agora })).toBe(true);
    expect(raceRegisterable(prova({ start_time: null }), { agora })).toBe(true);
    expect(raceRegisterable(prova({ date: '2026-12-10', start_time: null }), { agora })).toBe(false);
    expect(raceRegisterable(prova({ date: '2026-12-01', status: 'concluida' }), { agora })).toBe(false);
  });
});

describe('o cartão da prova nas Provas', () => {
  const cartao = () => render(<ToastProvider><RaceCard ev={prova()} runs={[]} onEdit={vi.fn()} onToggleStatus={vi.fn()} onDelete={vi.fn()} onRegisterRace={vi.fn()} /></ToastProvider>);
  it('às 10:00 de uma prova às 15:00 não há «Registar a prova»; às 18:00 há', () => {
    cartao();
    expect(screen.queryByRole('button', { name: 'Registar a prova' })).toBeNull();
    cleanup();
    as('18:00');
    cartao();
    expect(screen.getByRole('button', { name: 'Registar a prova' })).toBeInTheDocument();
  });
});

describe('O plano', () => {
  it('a prova por registar tem o mesmo «Registar», que abre o registo dela', () => {
    as('18:00');
    const openRaceRun = vi.fn();
    useAppStore.setState({
      openRaceRun, raceEvents: [prova()],
      coachPlans: [{ id: 'pl', status: 'aceite', period_start: '2026-12-07', period_end: '2026-12-13', race_id: 'p9' }],
      coachPlanItems: [{ id: 'i1', plan_id: 'pl', planned_date: HOJE, kind: 'corrida', training_type: 'prova', is_race: true, target_distance_km: 10, status: 'pendente' }],
    });
    render(<PlanoScreen onClose={vi.fn()} />);
    const b = screen.getByTestId('plano-registar-prova-p9');
    expect(b).toHaveClass('v2-reg-btn');
    fireEvent.click(b);
    expect(openRaceRun).toHaveBeenCalledWith('p9');
  });
});

describe('O plano, a mesma regra das Provas (raceRegisterable)', () => {
  const monta = (o) => {
    useAppStore.setState({
      raceEvents: [prova(o)],
      coachPlans: [{ id: 'pl', status: 'aceite', period_start: '2026-12-07', period_end: '2026-12-13', race_id: 'p9' }],
      coachPlanItems: [{ id: 'i1', plan_id: 'pl', planned_date: HOJE, kind: 'corrida', training_type: 'prova', is_race: true, target_distance_km: 10, status: 'pendente' }],
    });
    render(<PlanoScreen onClose={vi.fn()} />);
    return screen.queryByTestId('plano-registar-prova-p9');
  };
  it('sem hora marcada, no próprio dia, há «Registar»', () => { expect(monta({ start_time: null })).toBeInTheDocument(); });
  it('meia hora depois da partida também', () => { as('15:30'); expect(monta()).toBeInTheDocument(); });
  it('antes da partida não', () => { as('14:00'); expect(monta()).toBeNull(); });
});

describe('Calendário', () => {
  const calendario = () => render(<ToastProvider><Calendar /></ToastProvider>);
  it('o que aí vem no plano é um ponto cheio, sem visto nem anel, com legenda', () => {
    useAppStore.setState({
      coachPlans: [{ id: 'pl', status: 'aceite', period_start: '2026-12-07', period_end: '2026-12-13' }],
      coachPlanItems: [{ id: 'i1', plan_id: 'pl', planned_date: '2026-12-11', kind: 'corrida', training_type: 'rodagem', target_distance_km: 8, status: 'pendente' }],
    });
    calendario();
    const marca = screen.getByTestId('calendar-day-2026-12-11').querySelector('[data-state="planeado"]');
    expect(marca).not.toHaveClass('is-hollow');
    expect(marca).not.toHaveClass('is-done');
    expect(screen.getByTestId('calendar-legend')).toHaveTextContent('no plano');
  });

  it('um dia vazio que já passou pede a folha do registo com esse dia; um futuro não', () => {
    calendario();
    fireEvent.click(screen.getByTestId('calendar-day-2026-12-03'));
    fireEvent.click(screen.getByTestId('calendar-register-day'));
    expect(useAppStore.getState().registerSheetDay).toBe('2026-12-03');
    fireEvent.click(screen.getByTestId('calendar-day-2026-12-20'));
    expect(screen.queryByTestId('calendar-register-day')).toBeNull();
  });

  // 19.ª crítica, P2: num dia com registo, não havia «Registar neste dia».
  it('um dia passado com um registo também tem «Registar neste dia»', () => {
    useAppStore.setState({ meals: [{ id: 'm9', date: '2026-12-03', meal_type: 'almoco', name: 'Almoço', meal_items: [], total_calories: 500 }] });
    calendario();
    fireEvent.click(screen.getByTestId('calendar-day-2026-12-03'));
    expect(screen.getByText('Almoço')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('calendar-register-day'));
    expect(useAppStore.getState().registerSheetDay).toBe('2026-12-03');
    useAppStore.setState({ meals: [], registerSheetDay: null });
  });

  it('o registo abre nesse dia, e fechar esquece-o', () => {
    act(() => useAppStore.getState().openRegistrationV2('assessment', '2026-12-03'));
    expect(useAppStore.getState().registerDay).toBe('2026-12-03');
    render(<ToastProvider><BodyRegistration onClose={vi.fn()} dateIso="2026-12-03" /></ToastProvider>);
    const mao = screen.queryByRole('button', { name: /Preencher à mão/ });
    if (mao) fireEvent.click(mao);
    expect(document.querySelector('input[type="date"]')).toHaveValue('2026-12-03');
    act(() => useAppStore.getState().closeCreationV2());
    expect(useAppStore.getState().registerDay).toBeNull();
  });
});
