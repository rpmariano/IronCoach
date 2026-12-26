import React from 'react';
import { render, screen, fireEvent, within, act } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useAppStore } from '../../store';
import { ToastProvider } from '../shared/ToastProvider';
import { setDesignV2 } from '../../utils/designV2';
import Calendar from './Calendar';
import { CalendarMonthV2 } from './CalendarV2Parts';

/* O Calendário no Design v2 (pedido do Rui, 25/11): a grelha plana, hoje a ciano, a prova a âmbar,
   os pontos dos registos; a prova da agenda como bloco plano, com «Eliminar prova» e o diálogo de
   sempre. Desligado, o Calendário de sempre. */

vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: () => {
      const q = { delete: () => q, update: () => q, eq: () => q, select: () => q, maybeSingle: () => Promise.resolve({ data: null, error: null }), then: (res, rej) => Promise.resolve({ error: null }).then(res, rej) };
      return q;
    },
  },
}));

const HOJE = new Date();
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const outroDia = new Date(HOJE.getFullYear(), HOJE.getMonth(), HOJE.getDate() === 15 ? 16 : 15);
const PROVA = { id: 'race-1', name: 'Meia de Lisboa', date: iso(outroDia), distance_km: 21.1, status: 'planeada', race_type: 'estrada', target_time: '1:45:00' };

const renderCalendario = () => render(<ToastProvider><Calendar /></ToastProvider>);

beforeEach(() => {
  window.localStorage.clear();
  useAppStore.setState({
    runs: [{ id: 'run-1', user_id: 'user-1', date: iso(HOJE), distance_km: 8, duration_seconds: 2700 }],
    gymSessions: [], meals: [{ id: 'm1', date: iso(HOJE), meal_type: 'almoco', meal_items: [] }], bodyAssessments: [],
    raceEvents: [PROVA], coachPlans: [], coachPlanItems: [],
    profile: { id: 'user-1' }, session: { user: { id: 'user-1' } },
    pendingCalendarDate: null, calendarView: null,
    // Os treinos lidos (sliceRead): sem isto, dataPending desligado e nada carregado é o caso «presos».
    loadedSlices: { training: true },
  });
});
afterEach(() => act(() => setDesignV2(false)));

describe('Calendário — Design v2', () => {
  /* Bloco C da 20.ª: o plano, o registo e «Registar neste dia» ficavam colados (0 px): a margin: 0 das listas v2
     anulava o space-y. A lista do dia separa-os com gap, que nenhuma margem anula. */
  it('a lista do dia separa os cartões com gap (e não com space-y)', () => {
    act(() => setDesignV2(true));
    renderCalendario();
    const lista = screen.getByTestId('calendar-day-list');
    expect(lista).toHaveClass('flex', 'flex-col', 'gap-3');
    expect(lista.className).not.toMatch(/space-y/);
  });

  it('desligado: o Calendário de sempre', () => {
    renderCalendario();
    expect(screen.queryByTestId('calendar-v2')).toBeNull();
    expect(screen.getByTestId('calendar-filter')).toBeInTheDocument();
  });

  // 20.ª crítica, bloco C: a 390×844 o detalhe do dia começava tapado pela faixa da Carol.
  it('tocar num dia leva a lista à vista, só se o título dela está na metade de baixo', () => {
    vi.useFakeTimers();
    try {
      act(() => setDesignV2(true));
      renderCalendario();
      const titulo = screen.getByTestId('calendar-list-title').parentElement;
      const scroll = vi.fn();
      titulo.scrollIntoView = scroll;
      let topo = 700;
      titulo.getBoundingClientRect = () => ({ top: topo, bottom: topo + 20, left: 0, right: 0, height: 20, width: 0 });
      window.innerHeight = 844;
      fireEvent.click(screen.getByTestId(`calendar-day-${PROVA.date}`));
      act(() => { vi.runOnlyPendingTimers(); });
      expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ block: 'start' }));
      scroll.mockClear();
      topo = 300;
      fireEvent.click(screen.getByTestId(`calendar-day-${iso(HOJE)}`));
      act(() => { vi.runOnlyPendingTimers(); });
      expect(scroll).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });

  it('ligado: a grelha plana, hoje marcado, a prova a âmbar e os pontos dos registos', () => {
    act(() => setDesignV2(true));
    renderCalendario();
    expect(screen.getByTestId('calendar-v2')).toBeInTheDocument();
    const hoje = screen.getByTestId(`calendar-day-${iso(HOJE)}`);
    expect(hoje).toHaveClass('is-today');
    expect(hoje).toHaveAttribute('aria-label', expect.stringMatching(/hoje, corrida, refeições$/));
    const prova = screen.getByTestId(`calendar-day-${PROVA.date}`);
    expect(prova).toHaveClass('is-race');
    expect(prova).toHaveAttribute('aria-label', expect.stringMatching(/prova: Meia de Lisboa/));
    // Sem etiquetas em maiúsculas espaçadas: o mês em texto normal.
    expect(screen.getByTestId('calendar-v2-month').className).not.toMatch(/uppercase/);
  });

  it('escolher um dia mostra os registos dele; o filtro continua a filtrar', () => {
    act(() => setDesignV2(true));
    renderCalendario();
    fireEvent.click(screen.getByTestId(`calendar-day-${PROVA.date}`));
    expect(screen.getByTestId(`calendar-day-${PROVA.date}`)).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('race-agenda-v2')).toHaveTextContent('Meia de Lisboa');
    fireEvent.click(screen.getByTestId('calendar-filter-corrida'));
    expect(screen.getByTestId('calendar-filter-corrida')).toHaveAttribute('aria-pressed', 'true');
  });

  it('a prova da agenda: um bloco plano com os números; «Eliminar prova» abre o diálogo de sempre', async () => {
    act(() => setDesignV2(true));
    renderCalendario();
    fireEvent.click(screen.getByTestId(`calendar-day-${PROVA.date}`));
    const card = screen.getByTestId('race-agenda-v2');
    expect(card).toHaveTextContent('21,1 km');
    expect(card).toHaveTextContent('1:45:00');
    const mais = within(card).getByTestId('race-agenda-v2-more');
    expect(mais).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(mais);
    expect(mais).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(within(card).getByRole('button', { name: 'Eliminar prova' }));
    expect(await screen.findByTestId('race-remove-race')).toHaveTextContent('«Meia de Lisboa» sai do calendário');
    // 17.ª crítica (P2): uma prova que não é objetivo do plano não fala do plano.
    expect(screen.getByTestId('race-remove-race')).not.toHaveTextContent(/plano/);
  });

  it('o «Ver tudo» da prova diz o que o cartão de sempre dizia: o ritmo-alvo e as semanas do ciclo', () => {
    act(() => setDesignV2(true));
    const futura = new Date(HOJE.getFullYear(), HOJE.getMonth(), HOJE.getDate());
    futura.setDate(futura.getDate() + 120);
    const LONGE = { ...PROVA, id: 'race-2', name: 'Maratona do Porto', date: iso(futura), target_pace_seconds_per_km: 299 };
    useAppStore.setState({ raceEvents: [LONGE], pendingCalendarDate: LONGE.date });
    renderCalendario();
    const card = screen.getByTestId('race-agenda-v2');
    fireEvent.click(within(card).getByTestId('race-agenda-v2-more'));
    expect(within(card).getByTestId('race-agenda-v2-target-pace')).toHaveTextContent(/Ritmo-alvo4[.:]59 \/km/);
    expect(within(card).getByTestId('race-agenda-v2-weeks')).toHaveTextContent(/semanas no total/);
  });

  it('a grelha do mês é um grupo com o nome do mês (não um grid sem linhas)', () => {
    act(() => setDesignV2(true));
    renderCalendario();
    expect(screen.queryByRole('grid')).toBeNull();
    expect(screen.getAllByRole('group').length).toBeGreaterThan(0);
  });
});

/* 3.ª crítica do Design v2 (P2): a prova e a corrida distinguem-se também pela forma. */
describe('Calendário v2 — a forma das marcas', () => {
  it('a prova é um losango e a corrida um ponto cheio, no dia e na legenda dos filtros', () => {
    act(() => setDesignV2(true));
    renderCalendario();
    const prova = screen.getByTestId(`calendar-day-${PROVA.date}`).querySelector('[data-mark="prova"]');
    expect(prova).toHaveClass('v2-cal-mark', 'is-prova');
    const corrida = screen.getByTestId(`calendar-day-${iso(HOJE)}`).querySelector('[data-mark="corrida"]');
    expect(corrida).toHaveClass('v2-cal-mark', 'is-corrida');
    expect(corrida).not.toHaveClass('is-prova');
    expect(screen.getByTestId('calendar-filter-prova').querySelector('[data-mark="prova"]')).toHaveClass('is-prova');
    expect(screen.getByTestId('calendar-filter-corrida').querySelector('[data-mark="corrida"]')).toHaveClass('v2-cal-mark');
  });
});


/* O losango da prova segue dayStatus (7.ª crítica, P1): sem a corrida ligada à prova, fica oco e o
   nome do dia diz «por registar», como a faixa do Início e as Provas. */
/* 8.ª crítica, P2: o treino do plano que passou sem registo tem a marca da faixa do Início. */
describe('Calendário v2 — o treino do plano por registar', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 9, 12, 0));
    useAppStore.setState({
      raceEvents: [], runs: [], gymSessions: [],
      coachPlans: [{ id: 'p1', status: 'aceite', period_start: '2026-12-01', period_end: '2026-12-31' }],
      coachPlanItems: [
        { id: 'i1', plan_id: 'p1', planned_date: '2026-12-07', kind: 'corrida', training_type: 'continuo', target_distance_km: 8, status: 'pendente' },
        { id: 'i2', plan_id: 'p1', planned_date: '2026-12-11', kind: 'corrida', training_type: 'continuo', status: 'pendente' },
      ],
    });
    act(() => setDesignV2(true));
  });
  afterEach(() => { vi.useRealTimers(); useAppStore.setState({ coachPlans: [], coachPlanItems: [] }); });

  it('o dia que passou leva o círculo oco e diz-se por registar; o que ainda vem, não', () => {
    renderCalendario();
    const dia = screen.getByTestId('calendar-day-2026-12-07');
    expect(dia).toHaveAttribute('aria-label', expect.stringMatching(/corrida do plano, por registar/));
    expect(dia.querySelector('[data-mark="corrida"]')).toHaveClass('is-hollow');
    expect(screen.getByTestId('calendar-day-2026-12-11').getAttribute('aria-label')).not.toMatch(/por registar/);
    fireEvent.click(dia);
    expect(screen.getByTestId('calendar-plan-item')).toHaveTextContent('Corrida contínua · 8 kmNo plano, por registar');
    expect(screen.queryByTestId('calendar-v2-empty')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Registar: Corrida contínua · 8 km' }));
    expect(useAppStore.getState()).toMatchObject({ openCreationMode: 'run', planItemPrefill: { id: 'i1', planned_date: '2026-12-07' } });
    act(() => useAppStore.setState({ openCreationMode: null, planItemPrefill: null }));
  });

  /* Revisão de 0e5e6a63: com os treinos falhados, um dia já feito oferecia «Registar: Corrida · 8 km» (a dobrar). */
  it('treinos falhados: o treino do plano sem «por registar» nem «Registar», e sem a marca oca no mês', () => {
    useAppStore.setState({ dataPending: false, loadedSlices: { training: true }, failedSlices: { training: true }, readSlices: {} });
    try {
      renderCalendario();
      const dia = screen.getByTestId('calendar-day-2026-12-07');
      expect(dia.getAttribute('aria-label')).not.toMatch(/por registar/);
      expect(dia.querySelector('.is-hollow')).toBeNull();
      fireEvent.click(dia);
      expect(screen.getByTestId('calendar-plan-item')).toHaveTextContent('Corrida contínua · 8 kmNo plano');
      expect(screen.getByTestId('calendar-plan-item').textContent).not.toMatch(/por registar/);
      expect(screen.queryByRole('button', { name: /^Registar:/ })).toBeNull();
    } finally {
      useAppStore.setState({ failedSlices: {} });
    }
  });

  /* Revisão de aa1aa603: não saber só vale para a ausência. Com os treinos falhados, o item concluído dizia «No plano»
     e a corrida acabada de gravar tinha «No plano» por cima: a pessoa julgava que não gravou. */
  it('treinos falhados: o que se sabe feito continua «Feito», e o que aí vem continua no mês', () => {
    useAppStore.setState((s) => ({
      dataPending: false, loadedSlices: { training: true }, failedSlices: { training: true }, readSlices: {},
      coachPlanItems: [...s.coachPlanItems,
        { id: 'i3', plan_id: 'p1', planned_date: '2026-12-08', kind: 'ginasio', status: 'concluido' },
        { id: 'i4', plan_id: 'p1', planned_date: '2026-12-09', kind: 'corrida', training_type: 'continuo', target_distance_km: 8, status: 'pendente' }],
      runs: [{ id: 'run-novo', user_id: 'user-1', date: '2026-12-09', distance_km: 8, duration_seconds: 2700 }],
    }));
    try {
      renderCalendario();
      fireEvent.click(screen.getByTestId('calendar-day-2026-12-08'));
      expect(screen.getByTestId('calendar-plan-item')).toHaveTextContent('GinásioNo plano, feito');
      // Hoje, com a corrida no store: o item do plano não fica por cima a dizer «No plano».
      fireEvent.click(screen.getByTestId('calendar-day-2026-12-09'));
      expect(screen.queryByTestId('calendar-plan-item')).toBeNull();
      // O que aí vem continua marcado no mês, e a legenda está lá desde o início.
      expect(screen.getByTestId('calendar-day-2026-12-11').getAttribute('aria-label')).toMatch(/no plano: corrida/);
      expect(screen.getByTestId('calendar-legend')).toBeInTheDocument();
      expect(screen.getByTestId('calendar-day-2026-12-07').querySelector('.is-hollow')).toBeNull();
    } finally {
      useAppStore.setState({ failedSlices: {} });
    }
  });

  // 9.ª crítica, P2: um dia futuro com treino dizia «Sem registos neste dia».
  it('um dia que ainda vem mostra o treino do plano, sem «Registar»', () => {
    renderCalendario();
    const dia = screen.getByTestId('calendar-day-2026-12-11');
    expect(dia).toHaveAttribute('aria-label', expect.stringMatching(/no plano: corrida/));
    fireEvent.click(dia);
    expect(screen.getByTestId('calendar-plan-item')).toHaveTextContent('No plano, por fazer');
    expect(screen.queryByRole('button', { name: /^Registar/ })).toBeNull();
    expect(screen.queryByTestId('calendar-v2-empty')).toBeNull();
    expect(screen.queryByTestId('calendar-plan-on-race-day')).toBeNull();
  });

  // 18.ª crítica, P2: a rodagem do plano no dia da prova não se assinalava.
  it('um treino do plano no dia de uma prova da agenda diz que é no dia da prova', () => {
    useAppStore.setState({ raceEvents: [{ id: 'rx', name: 'Meia', date: '2026-12-11', distance_km: 21.1, status: 'agendada', race_type: 'estrada' }] });
    renderCalendario();
    fireEvent.click(screen.getByTestId('calendar-day-2026-12-11'));
    expect(screen.getByTestId('calendar-plan-on-race-day')).toHaveTextContent('No dia da prova: o plano ainda o tem.');
  });

  it('um feito e outro por registar: a marca dos dois, e o que falta com «Registar»', () => {
    useAppStore.setState((s) => ({
      runs: [{ id: 'r1', user_id: 'user-1', date: '2026-12-07', distance_km: 8, duration_seconds: 2700 }],
      coachPlanItems: [...s.coachPlanItems, { id: 'i9', plan_id: 'p1', planned_date: '2026-12-07', kind: 'ginasio', categories: ['Pernas'], status: 'pendente' }],
    }));
    renderCalendario();
    const dia = screen.getByTestId('calendar-day-2026-12-07');
    expect(dia.querySelector('[data-mark="corrida"]')).not.toHaveClass('is-hollow');
    expect(dia.querySelector('[data-mark="ginasio"]')).toHaveClass('is-hollow');
    fireEvent.click(dia);
    expect(screen.getAllByTestId('calendar-plan-item')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Registar: Pernas' })).toBeInTheDocument();
  });

  it('uma prova só no plano: o losango oco; cancelada na agenda, nada por registar', () => {
    const plano = [{ id: 'i3', plan_id: 'p1', planned_date: '2026-12-05', kind: 'corrida', training_type: 'prova', status: 'pendente' }];
    useAppStore.setState({ coachPlanItems: plano });
    const { unmount } = renderCalendario();
    const dia = screen.getByTestId('calendar-day-2026-12-05');
    expect(dia).toHaveAttribute('aria-label', expect.stringMatching(/prova do plano, por registar/));
    expect(dia.querySelector('[data-mark="prova"]')).toHaveClass('is-hollow');
    fireEvent.click(dia);
    expect(screen.getByTestId('calendar-plan-item')).toHaveTextContent('por registar');
    unmount();
    useAppStore.setState({ raceEvents: [{ id: 'rc', name: 'São Silvestre', date: '2026-12-05', distance_km: 10, status: 'cancelada', race_type: 'estrada' }] });
    renderCalendario();
    const outra = screen.getByTestId('calendar-day-2026-12-05');
    expect(outra.getAttribute('aria-label')).not.toMatch(/do plano, por registar/);
    fireEvent.click(outra);
    expect(screen.queryByTestId('calendar-plan-item')).toBeNull();
  });

  // 15.ª crítica, P2: a prova do plano de hoje ou futura não tinha marca nenhuma.
  it('uma prova só no plano, hoje ou por vir: o losango oco, «no plano: prova»', () => {
    useAppStore.setState({ coachPlanItems: [
      { id: 'h', plan_id: 'p1', planned_date: '2026-12-09', kind: 'corrida', training_type: 'prova', status: 'pendente' },
      { id: 'f', plan_id: 'p1', planned_date: '2026-12-13', kind: 'corrida', training_type: 'competicao', status: 'pendente' },
    ] });
    renderCalendario();
    for (const d of ['2026-12-09', '2026-12-13']) {
      const dia = screen.getByTestId(`calendar-day-${d}`);
      expect(dia).toHaveAttribute('aria-label', expect.stringMatching(/no plano: prova/));
      const marca = dia.querySelector('[data-mark="prova"]');
      expect(marca).toHaveClass('is-hollow');
      expect(marca).toHaveAttribute('data-state', 'planeado');
    }
  });

  it('com a corrida registada, a marca é a da corrida', () => {
    useAppStore.setState({ runs: [{ id: 'r1', user_id: 'user-1', date: '2026-12-07', distance_km: 8, duration_seconds: 2700 }] });
    renderCalendario();
    const dia = screen.getByTestId('calendar-day-2026-12-07');
    expect(dia.getAttribute('aria-label')).not.toMatch(/por registar/);
    expect(dia.querySelectorAll('[data-mark="corrida"]')).toHaveLength(1);
  });
});

describe('Calendário v2 — a prova por registar', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 9, 12, 0));
  });
  afterEach(() => vi.useRealTimers());
  const SAO = { id: 'rc', name: 'São Silvestre', date: '2026-12-05', distance_km: 10, status: 'agendada', race_type: 'estrada' };

  it('sem corrida ligada: o losango oco e «por registar», mesmo com outra corrida no dia', () => {
    useAppStore.setState({ raceEvents: [SAO], runs: [{ id: 'r9', user_id: 'user-1', date: '2026-12-05', distance_km: 10, duration_seconds: 2900 }] });
    act(() => setDesignV2(true));
    renderCalendario();
    const dia = screen.getByTestId('calendar-day-2026-12-05');
    expect(dia).toHaveAttribute('aria-label', expect.stringMatching(/prova: São Silvestre, por registar/));
    expect(dia.querySelector('[data-mark="prova"]')).toHaveClass('is-hollow');
  });

  it('sem allRuns, a corrida ligada do próprio dia ainda conta (o fallback não usa a lista já filtrada)', () => {
    useAppStore.setState({ raceEvents: [SAO], runs: [{ id: 'r9', user_id: 'user-1', date: '2026-12-05', race_id: 'rc', distance_km: 10, duration_seconds: 2900 }] });
    act(() => setDesignV2(true));
    const { runs } = useAppStore.getState();
    const runsByDay = new Map([['2026-12-05', runs]]);
    const racesByDay = new Map([['2026-12-05', [SAO]]]);
    const vazio = new Map();
    render(<CalendarMonthV2
      currentDate={new Date(2026, 11, 9)} onPrev={() => {}} onNext={() => {}}
      daysInMonth={[new Date(2026, 11, 5)]} firstWeekday={0} selectedDate={new Date(2026, 11, 9)} onSelect={() => {}}
      racesByDay={racesByDay} runsByDay={runsByDay} gymByDay={vazio} mealsByDay={vazio} bodyByDay={vazio}
      filter={{ type: 'todos', raceStatus: 'todas' }} onChooseType={() => {}} onChooseRaceStatus={() => {}}
    />);
    const dia = screen.getByTestId('calendar-day-2026-12-05');
    expect(dia.getAttribute('aria-label')).not.toMatch(/por registar/);
    expect(dia.querySelector('[data-mark="prova"]')).not.toHaveClass('is-hollow');
  });

  it('duas provas no mesmo dia: cada uma com o seu estado', () => {
    const OUTRA = { id: 'r2', name: 'Milha Noturna', date: '2026-12-05', distance_km: 1.6, status: 'agendada', race_type: 'estrada' };
    useAppStore.setState({ raceEvents: [SAO, OUTRA], runs: [{ id: 'r9', user_id: 'user-1', date: '2026-12-05', race_id: 'rc', distance_km: 10, duration_seconds: 2900 }] });
    act(() => setDesignV2(true));
    renderCalendario();
    const label = screen.getByTestId('calendar-day-2026-12-05').getAttribute('aria-label');
    expect(label).toMatch(/prova: São Silvestre, registada; Milha Noturna, por registar/);
  });

  it('com a corrida ligada (de outro dia): o losango cheio, sem «por registar»', () => {
    useAppStore.setState({ raceEvents: [SAO], runs: [{ id: 'r9', user_id: 'user-1', date: '2026-12-06', race_id: 'rc', distance_km: 10, duration_seconds: 2900 }] });
    act(() => setDesignV2(true));
    renderCalendario();
    const dia = screen.getByTestId('calendar-day-2026-12-05');
    expect(dia.getAttribute('aria-label')).not.toMatch(/por registar/);
    expect(dia.querySelector('[data-mark="prova"]')).not.toHaveClass('is-hollow');
  });
});

// 19.ª crítica: o mês muda e a lista acompanha; «Voltar a hoje»; o mês ouve-se; a legenda só tem sinais da grelha.
describe('Calendário v2 — mudar de mês', () => {
  it('a lista vai ao dia 1 do mês novo; «Voltar a hoje» traz hoje; o mês é anunciado', () => {
    act(() => setDesignV2(true));
    renderCalendario();
    expect(screen.queryByTestId('calendar-back-today')).toBeNull();
    expect(screen.getByTestId('calendar-v2-month')).toHaveAttribute('aria-live', 'polite');
    fireEvent.click(screen.getByRole('button', { name: 'Mês seguinte' }));
    const prox = new Date(HOJE.getFullYear(), HOJE.getMonth() + 1, 1);
    expect(screen.getByTestId(`calendar-day-${iso(prox)}`)).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('calendar-list-title')).toHaveTextContent(/^1 de /);
    fireEvent.click(screen.getByTestId('calendar-back-today'));
    expect(screen.getByTestId(`calendar-day-${iso(HOJE)}`)).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByTestId('calendar-back-today')).toBeNull();
  });

  it('a legenda do Calendário não tem o meio círculo, que a grelha não usa', () => {
    act(() => setDesignV2(true));
    useAppStore.setState({ coachPlans: [{ id: 'p', status: 'aceite' }], coachPlanItems: [] });
    renderCalendario();
    const legenda = screen.queryByTestId('calendar-legend');
    expect(legenda).toBeInTheDocument();
    expect(legenda).toHaveTextContent('por registar');
    expect(legenda).not.toHaveTextContent('feito em parte');
  });
});

describe('Calendário v2 — o filtro Prova conta pelo momento da prova', () => {
  afterEach(() => vi.useRealTimers());
  it('a prova de hoje depois da meta prevista está por registar, não por realizar', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-22T18:00:00Z'));
    useAppStore.setState({ runs: [], raceEvents: [{ id: 'r-hoje', name: 'Milha', date: '2026-12-22', start_time: '09:00', distance_km: 1.6, status: 'agendada', race_type: 'estrada' }] });
    act(() => setDesignV2(true));
    renderCalendario();
    fireEvent.click(screen.getByTestId('calendar-filter-prova'));
    expect(screen.getByTestId('calendar-list-title')).toHaveTextContent('1 prova por registar');
  });
});

/* 21.ª crítica, n.º 1 e 12: com os registos ainda a carregar, o dia dizia-se vazio e convidava a registar. */
describe('Calendário — a carregar', () => {
  afterEach(() => useAppStore.setState({ dataPending: false, loadedSlices: {} }));
  const vazio = { runs: [], meals: [], raceEvents: [] };

  it('até os registos chegarem: «A carregar…», sem o dia vazio nem «Registar neste dia»', () => {
    act(() => setDesignV2(true));
    useAppStore.setState({ ...vazio, dataPending: true, loadedSlices: {} });
    renderCalendario();
    expect(screen.getByTestId('calendar-v2-loading')).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByTestId('calendar-v2-empty')).toBeNull();
    expect(screen.queryByTestId('calendar-register-day')).toBeNull();
  });

  it('o contrário: com o carregamento acabado, o dia vazio de sempre', () => {
    act(() => setDesignV2(true));
    useAppStore.setState({ ...vazio, dataPending: false });
    renderCalendario();
    expect(screen.queryByTestId('calendar-v2-loading')).toBeNull();
    expect(screen.getByTestId('calendar-v2-empty')).toBeInTheDocument();
  });
});
