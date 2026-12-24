import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, within } from '@testing-library/react';

/* A fala única da Carol no dia da prova (3.ª crítica do Design v2, 2026-11-30): uma régua do tempo
   para o Início, o hub, o Calendário e as Leituras. Às 22:35 do dia da prova, o Início dizia «Já
   cortaste a meta?», o hub e as Leituras «Parte com calma», e o Calendário cortava «Se passares dos
   75…». O relógio fica parado em dezembro (Lisboa = UTC), para os testes passarem em qualquer dia. */

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: () => { throw new Error('sem rede nos testes'); },
    storage: { from: () => ({ createSignedUrl: (p) => Promise.resolve({ data: { signedUrl: `https://s/${p}` }, error: null }) }) },
  },
  invokeEdgeFunctionWithTimeout: vi.fn(),
}));

const { useRaceDayVoice, raceDoneToday, withoutRaceDayInsight, raceDayPhase, raceDayVoice, withRaceDayVoice, raceDaySuggestions, mergeSuggestions, VOICE_TEXT, RACE_MARGIN_MIN } = await import('./raceDayVoice');
const { withRaceVoice } = await import('./homeV2Focus');
const { useAppStore } = await import('../store');
const { setDesignV2 } = await import('./designV2');
const { default: CheckinCard } = await import('../components/Home/CheckinCard');
const { default: RaceHubView } = await import('../components/Run/RaceHubView');
const { default: RaceAgendaCardV2 } = await import('../components/Run/RaceAgendaCardV2');
const { calculateRaceTrainingPlan } = await import('./racePlanEngine');
const { ToastProvider } = await import('../components/shared/ToastProvider');

const DIA = '2026-12-31';
const at = (hhmm, dia = DIA) => new Date(`${dia}T${hhmm}:00Z`);
const SILVESTRE = { id: 'sil', name: 'São Silvestre', date: DIA, start_time: '18:00:00', distance_km: 10, race_type: 'estrada', race_priority: 'a', target_time: '50:00', target_time_seconds: 3000, status: 'agendada' };
const MANHA = { ...SILVESTRE, start_time: '09:00:00' };

const freeze = (hhmm, dia = DIA) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(at(hhmm, dia));
};
afterEach(() => {
  vi.useRealTimers();
  act(() => setDesignV2(false));
});

describe('a fase da prova', () => {
  it('antes da partida, a correr (até à meta prevista mais a margem), por registar e registada', () => {
    expect(RACE_MARGIN_MIN).toBe(30);
    expect(raceDayPhase(MANHA, { agora: at('08:59') })).toBe('antes');
    expect(raceDayPhase(MANHA, { agora: at('09:00') })).toBe('aCorrer');
    // 9:00 + 50 min + 30 min = 10:20.
    expect(raceDayPhase(MANHA, { agora: at('10:19') })).toBe('aCorrer');
    expect(raceDayPhase(MANHA, { agora: at('10:20') })).toBe('porRegistar');
    expect(raceDayPhase(MANHA, { agora: at('22:35') })).toBe('porRegistar');
    expect(raceDayPhase(MANHA, { agora: at('22:35'), registered: true })).toBe('registada');
    expect(raceDayPhase({ ...MANHA, status: 'concluida' }, { agora: at('22:35') })).toBe('registada');
  });

  // 20.ª crítica, P1 9: contava-se uma partida às 9:00, e às 10:40 a prova de 10 km já tinha passado.
  it('sem hora marcada, nunca se diz que passou: antes da partida o dia todo', () => {
    const semHora = { ...MANHA, start_time: null, target_time: null, target_time_seconds: null };
    for (const h of ['08:30', '10:40', '15:00', '23:30']) expect(raceDayPhase(semHora, { agora: at(h) }), h).toBe('antes');
    expect(raceDayPhase(semHora, { agora: at('15:00'), registered: true })).toBe('registada');
    const v = raceDayVoice({ race: semHora, agora: at('15:00') });
    expect(v.action).toMatchObject({ label: 'Registar a prova', registar: true });
    expect(v.secondary).toMatchObject({ kind: 'openRaceTime', label: 'Marcar a hora' });
  });

  /* Revisão da 20.ª, ponto 5: os km de hoje não chegavam à fala da prova sem hora; e, sem plano, às 21:00
     contava-se «2 h 45 antes da partida» de uma partida que não se conhece. */
  it('sem hora, com uma corrida registada hoje: pergunta pela prova e abre-a', () => {
    const semHora = { ...MANHA, start_time: null, target_time: null, target_time_seconds: null };
    const v = raceDayVoice({ race: semHora, agora: at('21:00'), kmHoje: 10 });
    expect(v.text).toBe('Vi 10 km registados hoje. Quero saber como correu a prova.');
    expect(v.action).toMatchObject({ kind: 'openRace', label: 'Abrir a prova' });
    // Sem plano nem corrida: nada de horas contadas a partir da partida.
    const s = raceDayVoice({ race: semHora, agora: at('21:00') });
    expect(s.text).not.toMatch(/antes da partida|\d+ h/);
    expect(s.text).toBe('Não marcaste a hora desta prova. Se já correste, regista-a e fazemos o balanço.');
  });
});

describe('a fala e a ação', () => {
  it('às 22:35 do dia da prova, por registar: o pedido do registo, sem «Já cortaste a meta?» nem «Parte com calma»', () => {
    const v = raceDayVoice({ race: MANHA, agora: at('22:35') });
    expect(v.phase).toBe('porRegistar');
    expect(v.text).toBe(VOICE_TEXT.porRegistar);
    expect(v.text).not.toMatch(/Já cortaste|Parte com calma/);
    expect(v.action).toEqual({ label: 'Registar a prova', raceId: 'sil', registar: true });
  });

  it('às 23h, o registo fica para amanhã; com uma corrida registada hoje, pergunta pela prova', () => {
    expect(raceDayVoice({ race: MANHA, agora: at('23:10') }).text).toBe(VOICE_TEXT.porRegistarNoite);
    const comCorrida = raceDayVoice({ race: MANHA, agora: at('12:00'), kmHoje: 10.02 });
    expect(comCorrida.text).toBe('Vi 10 km registados hoje. Quero saber como correu a prova.');
    expect(comCorrida.action).toEqual({ kind: 'openRace', label: 'Abrir a prova', raceId: 'sil' });
  });

  it('a correr: o pedido para quando cortar a meta; registada: recuperar', () => {
    expect(raceDayVoice({ race: MANHA, agora: at('09:30') }).text).toBe(VOICE_TEXT.aCorrer);
    const feita = raceDayVoice({ race: MANHA, agora: at('12:00'), registered: true });
    expect(feita.phase).toBe('registada');
    expect(feita.text).toBe(VOICE_TEXT.registada);
  });

  it('antes da partida, a frase da manhã da prova; na véspera, a da véspera', () => {
    const antes = raceDayVoice({ race: SILVESTRE, agora: at('10:00') });
    expect(antes.phase).toBe('antes');
    expect(antes.text).toMatch(/^Hoje é dia de prova: São Silvestre/);
    const vespera = raceDayVoice({ race: SILVESTRE, agora: at('15:00', '2026-12-30') });
    expect(vespera.phase).toBe('vespera');
    expect(vespera.text).toMatch(/^Amanhã é dia de prova: São Silvestre/);
    expect(raceDayVoice({ race: SILVESTRE, agora: at('15:00', '2026-12-20') })).toBeNull();
  });

  // Dentro do hub, a fala não manda para o hub (16.ª crítica).
  it('no hub, o ritmo do km 1 sem «está no hub da prova»', () => {
    const fora = raceDayVoice({ race: SILVESTRE, agora: at('10:00'), firstKmPaceLabel: '4.54' });
    const noHub = raceDayVoice({ race: SILVESTRE, agora: at('10:00'), firstKmPaceLabel: '4.54', inHub: true });
    expect(fora.text).toMatch(/está no hub da prova: arrancas a 4\.54\.$/);
    expect(noHub.text).toMatch(/ Arrancas a 4\.54, como diz o teu plano km a km\.$/);
  });

  it('as Leituras: a do dia da prova diz a fala; as outras ficam', () => {
    const v = raceDayVoice({ race: MANHA, agora: at('22:35') });
    const list = [{ id: 'race_day_sil', message: 'Parte com calma: a primeira metade é para guardar.' }, { id: 'acwr', message: 'x' }];
    expect(withRaceDayVoice(list, v)).toEqual([{ id: 'race_day_sil', message: VOICE_TEXT.porRegistar }, { id: 'acwr', message: 'x' }]);
    expect(withRaceDayVoice(list, null)).toBe(list);
    expect(withRaceDayVoice([{ id: 'race_day_sil', title: 'Dia da Prova: São Silvestre', message: 'x' }], v)[0].title).toBe('Dia da prova: São Silvestre');
  });

  it('o Início: a fala no lugar do «Aviso de hoje», com o aviso de segurança à frente', () => {
    const v = raceDayVoice({ race: MANHA, agora: at('22:35') });
    const out = withRaceVoice([
      { key: 'safety', text: 'Dor 8 no joelho.' },
      { key: 'warnings', text: 'Já cortaste a meta? Regista a prova e fazemos o balanço.' },
      { key: 'meal_suggestion', text: 'Hidratos.' },
    ], v);
    expect(out.map((m) => m.key)).toEqual(['safety', 'race_voice', 'meal_suggestion']);
    expect(out[1].text).toBe(VOICE_TEXT.porRegistar);
  });

  it('as sugestões do chat seguem a fase', () => {
    expect(raceDaySuggestions('porRegistar')).toEqual(['Como correu a prova?', 'O que como depois?']);
    expect(raceDaySuggestions('registada')).toEqual(['Como correu a prova?', 'O que como depois?']);
    expect(raceDaySuggestions(undefined)).toEqual([]);
    expect(mergeSuggestions(['Como correu a prova?', 'O que como depois?'], ['O que como depois?', 'E amanhã?', 'Outra'])).toEqual(['Como correu a prova?', 'O que como depois?', 'E amanhã?']);
  });
});

describe('os sítios do v2 dizem o mesmo', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useAppStore.setState({
      session: { user: { id: 'u1' } }, profile: { id: 'u1', experience_level: 'medio' },
      raceEvents: [MANHA], runs: [], meals: [], gymSessions: [], bodyAssessments: [], dailyCheckins: [],
      coachPlans: [], coachPlanItems: [], goalHistory: null,
    });
    act(() => setDesignV2(true));
  });

  it('o hub às 22:35: a fala do registo e, no dia da prova, sem «Adicionar ao calendário»', async () => {
    freeze('22:35');
    render(<RaceHubView race={MANHA} runs={[]} profile={{ experience_level: 'medio' }} calendarRaceId="sil" />);
    await screen.findByTestId('race-hub-v2-main');
    expect(screen.getByTestId('race-hub-day-line')).toHaveTextContent(VOICE_TEXT.porRegistar);
    expect(screen.getByTestId('race-hub-prerace').textContent).not.toMatch(/Parte com calma/);
    expect(screen.queryByRole('button', { name: /Adicionar ao calendário/i })).toBeNull();
  });

  it('o hub na véspera ainda sugere o calendário', async () => {
    freeze('15:00', '2026-12-30');
    render(<RaceHubView race={MANHA} runs={[]} profile={{ experience_level: 'medio' }} calendarRaceId="sil" />);
    await screen.findByTestId('race-hub-v2-main');
    expect(screen.getByRole('button', { name: /Adicionar ao calendário/i })).toBeInTheDocument();
  });

  it('o Calendário às 22:35: sem a fala do dia (vive no Início e no hub) e sem o «Se passares dos 75…»', () => {
    freeze('22:35');
    const plan = calculateRaceTrainingPlan({ race: MANHA, profile: { experience_level: 'medio' }, runs: [] });
    render(
      <RaceAgendaCardV2
        ev={MANHA} plan={plan} raceRun={null} done={false} isPast={false} canRegister raceDayReached canAddToCalendar
        dateLabel="31 dez" onEdit={vi.fn()} onToggleStatus={vi.fn()} onDelete={vi.fn()} onRegisterRace={vi.fn()}
      />,
    );
    // 4.ª crítica (P2): a fala do dia não se repete no Calendário, e a análise velha também não.
    expect(screen.queryByTestId('race-agenda-v2-carol')).toBeNull();
    expect(screen.getByTestId('race-agenda-v2').textContent).not.toMatch(/75/);
    expect(screen.queryByRole('button', { name: /Adicionar ao calendário/i })).toBeNull();
  });

  it('«Como acordaste hoje?» não aparece depois das 18h no dia da prova; de manhã, sim; a v1 fica', () => {
    freeze('18:05');
    const { unmount } = render(<ToastProvider><CheckinCard /></ToastProvider>);
    expect(screen.queryByText('Como acordaste hoje?')).toBeNull();
    unmount();

    act(() => setDesignV2(false));
    const v1 = render(<ToastProvider><CheckinCard /></ToastProvider>);
    expect(screen.getByText('Como acordaste hoje?')).toBeInTheDocument();
    v1.unmount();

    act(() => setDesignV2(true));
    vi.setSystemTime(at('10:00'));
    render(<ToastProvider><CheckinCard /></ToastProvider>);
    expect(within(screen.getByTestId('checkin-card')).getByText('Como acordaste hoje?')).toBeInTheDocument();
  });
});

describe('o relógio do hook (revisão de b2a904c3: a v1 não se redesenha a cada minuto)', () => {
  function Sonda({ race }) {
    const v = useRaceDayVoice(race);
    return <p data-testid="sonda">{v ? v.phase : 'nada'}</p>;
  }
  beforeEach(() => {
    useAppStore.setState({ raceEvents: [MANHA], runs: [], profile: { id: 'u1' } });
  });

  it('na v1: devolve null e nenhum intervalo arranca, mesmo no dia da prova', () => {
    freeze('22:35');
    const spy = vi.spyOn(globalThis, 'setInterval');
    try {
      render(<Sonda />);
      render(<Sonda race={MANHA} />);
      expect(screen.getAllByTestId('sonda').map((e) => e.textContent)).toEqual(['nada', 'nada']);
      expect(spy).not.toHaveBeenCalled();
    } finally { spy.mockRestore(); }
  });

  it('no v2, sem prova hoje nem amanhã: null e sem intervalo', () => {
    freeze('22:35', '2026-12-20');
    act(() => setDesignV2(true));
    const spy = vi.spyOn(globalThis, 'setInterval');
    try {
      render(<Sonda />);
      render(<Sonda race={MANHA} />);
      expect(screen.getAllByTestId('sonda').map((e) => e.textContent)).toEqual(['nada', 'nada']);
      expect(spy).not.toHaveBeenCalled();
    } finally { spy.mockRestore(); }
  });

  it('no v2, com a prova hoje: a fase e o relógio a correr', () => {
    freeze('22:35');
    act(() => setDesignV2(true));
    const spy = vi.spyOn(globalThis, 'setInterval');
    try {
      render(<Sonda />);
      expect(screen.getByTestId('sonda')).toHaveTextContent('porRegistar');
      expect(spy).toHaveBeenCalledTimes(1);
    } finally { spy.mockRestore(); }
  });
});

describe('A semana da prova (4.ª crítica, P2): acabada a de hoje, a véspera da de amanhã', () => {
  function Sonda() {
    const v = useRaceDayVoice();
    return <p data-testid="sonda">{v ? `${v.phase}:${v.text.slice(0, 40)}` : 'nada'}</p>;
  }
  const AMANHA = { ...MANHA, id: 'noturna', name: 'Corrida Noturna', date: '2027-01-01', start_time: '21:00:00' };

  it('às 22:35, com a de hoje por registar e outra amanhã: a fala é a da véspera da de amanhã', () => {
    freeze('22:35');
    act(() => setDesignV2(true));
    useAppStore.setState({ raceEvents: [MANHA, AMANHA], runs: [], profile: { id: 'u1' } });
    render(<Sonda />);
    expect(screen.getByTestId('sonda').textContent).toMatch(/^vespera:Amanhã é dia de prova: Corrida Noturna/);
    expect(raceDoneToday(MANHA, [], at('22:35'))).toBe(true);
  });

  it('de manhã, antes da partida de hoje: a fala é a de hoje', () => {
    freeze('08:00');
    act(() => setDesignV2(true));
    useAppStore.setState({ raceEvents: [MANHA, AMANHA], runs: [], profile: { id: 'u1' } });
    render(<Sonda />);
    expect(screen.getByTestId('sonda').textContent).toMatch(/^antes:/);
    expect(raceDoneToday(MANHA, [], at('08:00'))).toBe(false);
  });

  /* 5.ª crítica, P1: a fala passava à véspera, mas as leituras (biEngine) ficavam na prova de hoje e
     diziam «Parte com calma» depois da meta. */
  it('as leituras: acabada a de hoje, a reta final da de amanhã, sem o «Parte com calma»', async () => {
    const { detectCoachInsights } = await import('./biEngine');
    freeze('22:35');
    const noite = detectCoachInsights({ raceEvents: [MANHA, AMANHA], runs: [] }, {});
    expect(noite.some((i) => String(i.id).startsWith('race_day_'))).toBe(false);
    expect(noite.find((i) => i.id === 'race_final_week_noturna')?.message).toMatch(/^Falta 1 dia para Corrida Noturna/);
    expect(JSON.stringify(noite)).not.toMatch(/Parte com calma/);
    // De manhã, antes da partida, a de hoje continua a ser a do dia.
    vi.setSystemTime(at('08:00'));
    const manha = detectCoachInsights({ raceEvents: [MANHA, AMANHA], runs: [] }, {});
    expect(manha.find((i) => i.id === 'race_day_sil')?.message).toMatch(/Parte com calma/);
  });

  it('só a prova de hoje, acabada, sem outra amanhã: a lista fica como estava', async () => {
    const { withoutRaceDoneToday } = await import('./raceDayPhase');
    const list = [MANHA];
    expect(withoutRaceDoneToday(list, [], at('22:35'))).toBe(list);
    const duas = [MANHA, AMANHA];
    expect(withoutRaceDoneToday(duas, [], at('08:00'))).toBe(duas);
    expect(withoutRaceDoneToday(duas, [], at('22:35'))).toEqual([AMANHA]);
  });
});

describe('A fala do dia só no Início e no hub (4.ª crítica, P2)', () => {
  it('as Leituras e o Geral deixam a leitura do dia da prova quando há a fala única; as outras ficam', () => {
    const v = raceDayVoice({ race: MANHA, agora: at('22:35') });
    const list = [{ id: 'race_day_sil', message: 'Parte com calma.' }, { id: 'acwr', message: 'x' }];
    expect(withoutRaceDayInsight(list, v)).toEqual([{ id: 'acwr', message: 'x' }]);
    expect(withoutRaceDayInsight(list, null)).toBe(list);
  });

  /* 5.ª crítica, P1: este teste fixava o contrário (na véspera a lista ficava igual). Uma leitura do
     dia da prova na véspera só pode ser a da prova de hoje, já acabada, com outra amanhã: sai também. */
  it('na véspera da de amanhã, a leitura do dia da prova de hoje (acabada) também sai', () => {
    const list = [{ id: 'race_day_sil', message: 'Parte com calma.' }, { id: 'race_final_week_noturna', message: 'Falta 1 dia' }];
    const vespera = raceDayVoice({ race: SILVESTRE, agora: at('22:35', '2026-12-30') });
    expect(vespera.phase).toBe('vespera');
    expect(withoutRaceDayInsight(list, vespera)).toEqual([{ id: 'race_final_week_noturna', message: 'Falta 1 dia' }]);
  });
});


/* Revisão de 14b6cb64: desligado, o relógio não fica parado na hora em que o cartão montou. */
describe('useMinuteClock', () => {
  it('desligado, cada render lê a hora de agora; ligado, anda ao minuto', async () => {
    const { renderHook } = await import('@testing-library/react');
    const { useMinuteClock } = await import('./raceDayVoice');
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(at('08:00'));
    const { result, rerender } = renderHook(({ on }) => useMinuteClock(on), { initialProps: { on: false } });
    expect(result.current.toISOString()).toBe(at('08:00').toISOString());
    vi.setSystemTime(at('12:30'));
    rerender({ on: false });
    expect(result.current.toISOString()).toBe(at('12:30').toISOString());
    rerender({ on: true });
    act(() => { vi.advanceTimersByTime(2 * 60 * 1000); });
    expect(result.current.toISOString()).toBe(at('12:32').toISOString());
  });
});
