import React from 'react';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useAppStore } from '../../store';
import { todayISO, addDaysISO } from '../../lib/utils';
import { ToastProvider } from '../shared/ToastProvider';
import { setDesignV2 } from '../../utils/designV2';
import Home from './Home';

/* O primeiro dia do Início, a olhar para o contexto (pedido 2026-09-26).

   O caminho principal do arranque: acabar o onboarding, combinar o plano no
   chat, aceitá-lo (ou fechar a folha sem escolher) e voltar ao Início ainda
   sem registos. Antes, isso era o "primeiro dia": o cartão dela negava o
   plano que tinha acabado de escrever, o "O que faço hoje" não aparecia, e
   a linha da corrida prometia "eu ajusto o plano" a quem não tinha plano. */

const baseState = {
  profile: { id: 'user-1', display_name: 'Rui' },
  meals: [],
  waterLogs: [],
  runs: [],
  gymSessions: [],
  bodyAssessments: [],
  shoes: [],
  insightStates: {},
  dailySummary: null,
  dailySummaryLoading: false,
  raceEvents: [],
  coachPlans: [],
  coachPlanItems: [],
  coachGoalProposals: [],
  coachNotes: [{ category: 'objetivo_pessoal', note: 'Voltar depois de uma pausa — retomar sem me lesionar.' }],
  dataPending: false,
  impressionShown: new Set(),
  impressionDismissed: new Set(),
};

// Os testes correm com a v2 ligada, como a app; o Início de todos os dias é o HomeV2 (lazy).
beforeEach(() => act(() => setDesignV2(true)));
afterEach(() => act(() => setDesignV2(false)));
const esperarInicio = () => screen.findByTestId('home-v2', {}, { timeout: 15000 });

const renderHome = () => render(
  <ToastProvider>
    <Home />
  </ToastProvider>,
);

describe('Home — o primeiro dia não nega o plano que ela escreveu', () => {
  let setActiveTab;

  beforeEach(() => {
    window.localStorage.clear();
    setActiveTab = vi.fn().mockReturnValue(true);
    useAppStore.setState({
      ...baseState,
      setActiveTab,
      setOpenCreationMode: vi.fn(),
      setCoachIntent: vi.fn(),
      reloadCoachNotes: vi.fn(),
      loadDailySummary: vi.fn().mockResolvedValue(null),
    });
  });

  it('sem nada (nem registos, nem prova, nem plano): o cartão do primeiro dia', () => {
    renderHome();
    expect(screen.getByTestId('first-day-card')).toBeInTheDocument();
    expect(screen.queryByTestId('day-plan-card')).not.toBeInTheDocument();
  });

  // 21.ª crítica, n.º 2: uma fatia falhada deixava as listas vazias, e a conta parecia nova.
  // Revisão de 3d4bf6bc: só as fatias que o decidem; a água ou os check-ins falhados não tiram o primeiro dia.
  it('com uma fatia que não o decide falhada (água, check-ins): o cartão do primeiro dia fica', () => {
    useAppStore.setState({ failedSlices: { waterLogs: true, dailyCheckins: true } });
    try {
      renderHome();
      expect(screen.getByTestId('first-day-card')).toBeInTheDocument();
    } finally {
      useAppStore.setState({ failedSlices: {} });
    }
  });

  it('com uma fatia do carregamento falhada: sem o cartão do primeiro dia', () => {
    useAppStore.setState({ failedSlices: { training: true } });
    try {
      renderHome();
      expect(screen.queryByTestId('first-day-card')).toBeNull();
    } finally {
      useAppStore.setState({ failedSlices: {} });
    }
  });

  /* 2026-10-05: "Falar com a Carol" leva a origem — é ela que abre a
     conversa do primeiro dia (onboarding_start, tratado no Coach.jsx). */
  it('"Falar com a Carol" no primeiro dia abre o chat com o pedido do arranque', () => {
    const setCoachIntent = vi.fn();
    useAppStore.setState({ setCoachIntent });
    renderHome();
    fireEvent.click(within(screen.getByTestId('first-day-card')).getByRole('button', { name: /Falar com a Carol/ }));
    expect(setCoachIntent).toHaveBeenCalledWith({ kind: 'onboarding_start' });
    expect(setActiveTab).toHaveBeenCalledWith('coach');
  });

  it('com o plano do arranque aceite e sem registos: o Início de todos os dias, com o treino de hoje', async () => {
    const today = todayISO();
    useAppStore.setState({
      coachPlans: [{ id: 'p1', status: 'aceite', period_start: today, period_end: addDaysISO(today, 6) }],
      coachPlanItems: [{ id: 'i1', plan_id: 'p1', planned_date: today, kind: 'corrida', training_type: 'rodagem', target_distance_km: 5, status: 'pendente' }],
    });
    renderHome();
    await esperarInicio();
    expect(screen.queryByTestId('first-day-card')).not.toBeInTheDocument();
    // "Antes de te dar volume, quero ver as primeiras saídas" — com o volume já no plano.
    expect(screen.queryByText(/Antes de te dar volume/)).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Hoje' })).toBeInTheDocument();
    expect(screen.getByTestId('home-v2-today')).toBeInTheDocument();
  });

  it('com a proposta por decidir e sem registos: a proposta está no chat, não "vamos escolher a tua prova"', async () => {
    useAppStore.setState({ coachPlans: [{ id: 'p1', status: 'proposto' }], coachNotes: [] });
    renderHome();
    await esperarInicio();
    expect(screen.queryByTestId('first-day-card')).not.toBeInTheDocument();
    expect(screen.queryByText(/Vamos escolher a tua prova/)).not.toBeInTheDocument();
    expect(screen.getByText('A proposta está no chat')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Ver a proposta'));
    expect(setActiveTab).toHaveBeenCalledWith('coach');
  });
});

/* A linha da corrida no primeiro dia, dos dois lados da meia-noite (hora de
   Lisboa; setembro é UTC+1). Só o relógio é falso: o React continua a usar
   os temporizadores de verdade. */
describe('Home — a linha da corrida do primeiro dia', () => {
  beforeEach(() => {
    window.localStorage.clear();
    // Sem objetivo: a linha só aparece quando o pedido dela não é já a corrida.
    useAppStore.setState({
      ...baseState,
      coachNotes: [],
      setActiveTab: vi.fn().mockReturnValue(true),
      setOpenCreationMode: vi.fn(),
      setCoachIntent: vi.fn(),
      reloadCoachNotes: vi.fn(),
      loadDailySummary: vi.fn().mockResolvedValue(null),
    });
    vi.useFakeTimers({ toFake: ['Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const linhaAs = (iso) => {
    vi.setSystemTime(new Date(iso));
    const { unmount } = renderHome();
    const texto = screen.getByText(/Já correste/).textContent;
    unmount();
    return texto;
  };

  it('nunca promete ajustar um plano que não existe', () => {
    for (const iso of ['2026-09-26T09:00:00+01:00', '2026-09-26T22:30:00+01:00', '2026-09-27T01:00:00+01:00']) {
      expect(linhaAs(iso)).not.toMatch(/ajusto o plano/);
    }
  });

  it('dias seguidos: "hoje" de dia, sem "hoje" depois das 23h e antes das 6h', () => {
    for (const dia of ['2026-09-25', '2026-09-26', '2026-09-27']) {
      expect(linhaAs(`${dia}T10:00:00+01:00`)).toBe('Já correste hoje? Regista a corrida e fico a saber por onde começar.');
      expect(linhaAs(`${dia}T22:59:00+01:00`)).toMatch(/Já correste hoje\?/);
      expect(linhaAs(`${dia}T23:10:00+01:00`)).toBe('Já correste? Regista a corrida e fico a saber por onde começar.');
      expect(linhaAs(`${addDaysISO(dia, 1)}T01:00:00+01:00`)).toBe('Já correste? Regista a corrida e fico a saber por onde começar.');
      expect(linhaAs(`${addDaysISO(dia, 1)}T06:00:00+01:00`)).toMatch(/Já correste hoje\?/);
    }
  });
});

/* O contexto primeiro, no Início do primeiro dia (revisão de 2026-09-26):
   quem veio voltar de uma pausa e contou à Carol a cirurgia não tem
   «Registar uma corrida» como pedido principal, nem a linha «Já correste?»,
   da véspera da cirurgia ao fim da recuperação. Dias seguidos, dos dois
   lados da meia-noite de Lisboa (setembro e outubro até dia 25 são UTC+1). */
describe('Home — o primeiro dia com uma cirurgia na memória dela', () => {
  const notas = [
    { category: 'objetivo_pessoal', note: 'Voltar depois de uma pausa — retomar sem me lesionar.' },
    { category: 'saude', note: 'Cirurgia ao menisco do joelho direito a 2026-09-25; paragem de corrida de 2 semanas.' },
  ];

  beforeEach(() => {
    window.localStorage.clear();
    useAppStore.setState({
      ...baseState,
      coachNotes: notas,
      setActiveTab: vi.fn().mockReturnValue(true),
      setOpenCreationMode: vi.fn(),
      setCoachIntent: vi.fn(),
      reloadCoachNotes: vi.fn(),
      loadDailySummary: vi.fn().mockResolvedValue(null),
    });
    vi.useFakeTimers({ toFake: ['Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const pedeCorrida = (iso) => {
    vi.setSystemTime(new Date(iso));
    const { unmount } = renderHome();
    const card = screen.getByTestId('first-day-card');
    const corre = !!screen.queryByRole('button', { name: /Registar uma corrida/ }) || !!screen.queryByText(/Já correste/);
    const lembra = /Não me esqueci da cirurgia/.test(card.textContent);
    unmount();
    return { corre, lembra };
  };

  it('dias seguidos: da véspera ao último dia da recuperação, ela pergunta por ele e não pela corrida', () => {
    for (const dia of ['2026-09-24', '2026-09-25', '2026-09-26', '2026-09-27', '2026-10-09']) {
      for (const hora of ['10:00', '23:30']) {
        expect(pedeCorrida(`${dia}T${hora}:00+01:00`), `${dia} ${hora}`).toEqual({ corre: false, lembra: true });
      }
    }
  });

  it('os dois lados da meia-noite nas pontas da janela', () => {
    expect(pedeCorrida('2026-09-23T23:59:00+01:00')).toEqual({ corre: true, lembra: false });
    expect(pedeCorrida('2026-09-24T00:00:00+01:00')).toEqual({ corre: false, lembra: true });
    expect(pedeCorrida('2026-10-09T23:59:00+01:00')).toEqual({ corre: false, lembra: true });
    expect(pedeCorrida('2026-10-10T00:00:00+01:00')).toEqual({ corre: true, lembra: false });
  });
});

/* Numa sessão nova, as notas do arranque chegam depois do primeiro ecrã
   (revisão de 2026-09-26): o cartão dizia logo «Vamos escolher a tua
   prova», antes de saber se havia objetivo. */
describe('Home — o primeiro dia com as notas ainda a chegar', () => {
  let terminar;

  beforeEach(() => {
    window.localStorage.clear();
    useAppStore.setState({
      ...baseState,
      coachNotes: [],
      setActiveTab: vi.fn().mockReturnValue(true),
      setOpenCreationMode: vi.fn(),
      setCoachIntent: vi.fn(),
      reloadCoachNotes: vi.fn(() => new Promise((resolve) => { terminar = resolve; })),
      loadDailySummary: vi.fn().mockResolvedValue(null),
    });
  });

  const cartao = () => screen.getByTestId('first-day-card');

  it('enquanto não chegam, só o olá; lidas e sem objetivo, escolher a prova', async () => {
    renderHome();
    expect(cartao()).toHaveTextContent(/^Olá, Rui\.$/);
    expect(cartao().querySelector('button')).toBeNull();
    await act(async () => { terminar([]); });
    expect(cartao()).toHaveTextContent('Olá, Rui. Vamos escolher a tua prova.');
  });

  it('chegam com um objetivo: o pedido dele, sem passar pelo "sem objetivo"', async () => {
    renderHome();
    expect(cartao()).not.toHaveTextContent(/escolher a tua prova/);
    const notas = [{ category: 'objetivo_pessoal', note: 'Correr mais rápido — sem prova, foco em ritmo.' }];
    await act(async () => {
      useAppStore.setState({ coachNotes: notas });
      terminar(notas);
    });
    expect(cartao()).toHaveTextContent('Rui, vamos pôr-te mais rápido.');
    expect(cartao()).not.toHaveTextContent(/escolher a tua prova/);
  });
});
