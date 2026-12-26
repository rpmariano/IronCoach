import React from 'react';
import { render, screen, fireEvent, act, within, cleanup, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';

// O HomeV2 é lazy no Home: pré-carregado, o primeiro findBy não espera pela importação (2026-12-07).
beforeAll(async () => { await import('./HomeV2'); }, 30000);
import { useAppStore } from '../../store';
import { ToastProvider } from '../shared/ToastProvider';
import { setDesignV2 } from '../../utils/designV2';
import Home from './Home';
import { weekTitle, dayTitle } from './HomeV2';

/* A faixa «Esta semana» do Início (2026-12-07): desliza entre semanas, os dias são botões e o dia
   escolhido aparece no lugar do «Hoje». Relógio congelado: segunda, 7 de dezembro de 2026. */

const PLANO = {
  coachPlans: [{ id: 'p1', status: 'aceite', period_start: '2026-11-30', period_end: '2026-12-13' }],
  coachPlanItems: [
    { id: 'i1', plan_id: 'p1', planned_date: '2026-12-01', kind: 'corrida', training_type: 'continuo', target_distance_km: 8, status: 'concluido' },
    { id: 'i2', plan_id: 'p1', planned_date: '2026-12-03', kind: 'ginasio', training_type: 'forca', status: 'pendente' },
    { id: 'i3', plan_id: 'p1', planned_date: '2026-12-07', kind: 'corrida', training_type: 'continuo', target_distance_km: 6, status: 'pendente' },
    { id: 'i4', plan_id: 'p1', planned_date: '2026-12-09', kind: 'corrida', training_type: 'longo', target_distance_km: 14, target_duration_min: 80, notes: 'Ritmo fácil, 5:40 a 5:55/km — zona 2 do início ao fim.', status: 'pendente' },
    { id: 'i5', plan_id: 'p1', planned_date: '2026-12-10', kind: 'ginasio', categories: ['Pernas'], status: 'pendente', prescription: { blocks: [
      { type: 'forca', name: 'Agachamento', sets: 4, reps: 8 },
      { type: 'forca', name: 'Prancha', sets: 3, seconds: 40 },
    ] } },
  ],
};
const CORRIDA = { id: 'r1', date: '2026-12-01', distance_km: 8.2, duration_seconds: 2700, run_type: 'continuo' };

const baseState = {
  profile: { id: 'user-1', display_name: 'Rui', calorie_goal: 2400, protein_goal: 160 },
  meals: [], waterLogs: [], runs: [], gymSessions: [], bodyAssessments: [], shoes: [], insightStates: {}, dailyCheckins: [],
  dailySummary: null, dailySummaryLoading: false,
  raceEvents: [], coachPlans: [], coachPlanItems: [], coachGoalProposals: [],
  impressionShown: new Set(), impressionDismissed: new Set(),
};

let setActiveTab; let setPendingCalendarDate;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 7, 10, 0));
  window.localStorage.clear();
  setActiveTab = vi.fn(() => true); setPendingCalendarDate = vi.fn();
  useAppStore.setState({
    // Os treinos lidos (sliceRead): sem isto, dataPending desligado e nada carregado é o caso «presos».
    loadedSlices: { training: true },
    ...baseState, ...PLANO, runs: [CORRIDA],
    setActiveTab, setPendingCalendarDate, setCoachIntent: vi.fn(), setEditingRaceId: vi.fn(), setOpenCreationMode: vi.fn(),
    loadDailySummary: vi.fn().mockResolvedValue(null),
  });
});
afterEach(() => {
  act(() => setDesignV2(false));
  vi.useRealTimers();
});

async function renderHome() {
  act(() => setDesignV2(true));
  render(<ToastProvider><Home /></ToastProvider>);
  await screen.findByTestId('home-v2', {}, { timeout: 15000 });
}
const dias = () => screen.getAllByTestId('home-v2-week-day');

describe('títulos', () => {
  it('weekTitle', () => {
    expect(weekTitle(0, '2026-12-07')).toBe('Esta semana');
    expect(weekTitle(-1, '2026-11-30')).toBe('Semana passada');
    expect(weekTitle(1, '2026-12-14')).toBe('Próxima semana');
    expect(weekTitle(-2, '2026-11-23')).toBe('23 a 29 nov');
    expect(weekTitle(3, '2026-12-28')).toBe('28 dez a 3 jan');
  });
  it('dayTitle', () => {
    expect(dayTitle('2026-12-07', '2026-12-07')).toBe('Hoje');
    expect(dayTitle('2026-12-06', '2026-12-07')).toBe('Ontem');
    expect(dayTitle('2026-12-08', '2026-12-07')).toBe('Amanhã');
    expect(dayTitle('2026-12-09', '2026-12-07')).toBe('qua, 9 dez');
  });

});

describe('Início v2 — a faixa da semana', () => {
  it('hoje vem escolhido, e sem o «Voltar a hoje»', async () => {
    await renderHome();
    expect(screen.getByTestId('home-v2-week-title')).toHaveTextContent('Esta semana');
    expect(dias()[0]).toHaveAttribute('aria-pressed', 'true');
    expect(dias()[0]).toHaveAccessibleName(/segunda, hoje: corrida/i);
    expect(screen.getByTestId('home-v2-day-title')).toHaveTextContent('Hoje');
    expect(screen.queryByTestId('home-v2-back-today')).toBeNull();
  });

  it('as setas mudam de semana; o resumo do dia vem do plano e dos registos', async () => {
    await renderHome();
    fireEvent.click(screen.getByTestId('home-v2-week-prev'));
    expect(screen.getByTestId('home-v2-week-title')).toHaveTextContent('Semana passada');
    // Terça, 1 dez: corrida feita; quinta, 3 dez: ginásio.
    expect(dias()[1]).toHaveAccessibleName(/terça: corrida, feito/i);
    expect(dias()[3]).toHaveAccessibleName(/quinta: ginásio/i);
    expect(screen.getByTestId('home-v2-back-today')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('home-v2-week-next'));
    fireEvent.click(screen.getByTestId('home-v2-week-next'));
    expect(screen.getByTestId('home-v2-week-title')).toHaveTextContent('Próxima semana');
    fireEvent.click(screen.getByTestId('home-v2-week-next'));
    expect(screen.getByTestId('home-v2-week-title')).toHaveTextContent('21 a 27 dez');
  });

  it('mudar de semana leva o detalhe ao mesmo dia dela, e «Nutrição de hoje» só aparece com o hoje à vista (12.ª crítica)', async () => {
    await renderHome();
    expect(screen.getByText('Nutrição de hoje')).toBeInTheDocument();
    expect(screen.getByTestId('home-v2-week-legend')).toHaveTextContent('feitopor registarno planoprova por correrprova por registarfeito em parte');
    fireEvent.click(dias()[1]); // terça, 8
    fireEvent.click(screen.getByTestId('home-v2-week-prev'));
    expect(dias()[1]).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('home-v2-day-title')).toHaveTextContent('ter, 1 dez');
    expect(screen.queryByText('Nutrição de hoje')).toBeNull();
    fireEvent.click(screen.getByTestId('home-v2-back-today'));
    expect(screen.getByTestId('home-v2-day-title')).toHaveTextContent('Hoje');
    expect(screen.getByText('Nutrição de hoje')).toBeInTheDocument();
  });

  it('os pontos usam os tokens da faixa; um dia feito é o círculo na cor do tipo com o visto', async () => {
    await renderHome();
    fireEvent.click(screen.getByTestId('home-v2-week-prev'));
    // Terça, 1 dez: corrida feita. Quinta, 3 dez: ginásio por fazer.
    const feito = dias()[1].querySelector('.v2-week-done');
    expect(feito).toHaveAttribute('data-kind', 'corrida');
    expect(feito.style.background).toBe('var(--v2-week-run)');
    expect(feito.querySelector('svg')).not.toBeNull();
    expect(dias()[3].querySelector('.v2-week-hollow-dot').style.borderColor).toBe('var(--gym)');
    expect(dias()[3].querySelector('.v2-week-done')).toBeNull();
  });

  it('deslizar para a direita vai à semana anterior; um deslize vertical não muda nada', async () => {
    await renderHome();
    const faixa = screen.getByTestId('home-v2-week');
    fireEvent.pointerDown(faixa, { clientX: 300, clientY: 10 });
    fireEvent.pointerUp(faixa, { clientX: 300, clientY: 200 });
    expect(screen.getByTestId('home-v2-week-title')).toHaveTextContent('Esta semana');
    fireEvent.pointerDown(faixa, { clientX: 100, clientY: 10 });
    fireEvent.pointerUp(screen.getByTestId('home-v2-week'), { clientX: 220, clientY: 20 });
    expect(screen.getByTestId('home-v2-week-title')).toHaveTextContent('Semana passada');
    const nova = screen.getByTestId('home-v2-week');
    fireEvent.pointerDown(nova, { clientX: 220, clientY: 10 });
    fireEvent.pointerUp(nova, { clientX: 100, clientY: 20 });
    expect(screen.getByTestId('home-v2-week-title')).toHaveTextContent('Esta semana');
  });

  it('escolher um dia passado mostra o plano com o estado e o que foi registado, sem as ações de hoje', async () => {
    await renderHome();
    fireEvent.click(screen.getByTestId('home-v2-week-prev'));
    fireEvent.click(dias()[1]);
    expect(dias()[1]).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('home-v2-day-title')).toHaveTextContent('ter, 1 dez');
    expect(screen.getByTestId('home-v2-day-state')).toHaveTextContent('Feito');
    expect(within(screen.getByTestId('home-v2-day-records')).getByText(/8[,.]2/)).toBeInTheDocument();
    expect(screen.queryByTestId('home-v2-today')).toBeNull();
    // Quinta: o ginásio ficou por fazer.
    fireEvent.click(dias()[3]);
    expect(screen.getByTestId('home-v2-day-state')).toHaveTextContent('Por registar');
    // A faixa diz o mesmo, com marca própria (8.ª crítica, P2).
    expect(dias()[3]).toHaveAccessibleName(/ginásio, por registar/);
    expect(dias()[3].querySelector('.v2-week-hollow-dot[data-kind="ginasio"]')).toBeTruthy();
    fireEvent.click(screen.getByTestId('home-v2-day-calendar'));
    expect(setPendingCalendarDate).toHaveBeenCalledWith('2026-12-03');
    expect(setActiveTab).toHaveBeenCalledWith('calendario');
  });

  it('uma caminhada não conta como «corrida, feito»', async () => {
    useAppStore.setState({ coachPlans: [], coachPlanItems: [], runs: [{ id: 'w1', date: '2026-12-08', kind: 'treino', training_type: 'caminhada', distance_km: 4, duration_seconds: 2700 }] });
    await renderHome();
    expect(dias()[1]).toHaveAccessibleName(/terça: livre/i);
    expect(dias()[1]).not.toHaveAccessibleName(/feito/);
  });

  it('uma prova noutra semana, sem item no plano, é dia de prova na faixa e no dia escolhido', async () => {
    useAppStore.setState({ raceEvents: [{ id: 'rx', name: 'São Silvestre', date: '2026-12-31', status: 'agendada', distance_km: 10 }] });
    await renderHome();
    fireEvent.click(screen.getByTestId('home-v2-week-next'));
    fireEvent.click(screen.getByTestId('home-v2-week-next'));
    fireEvent.click(screen.getByTestId('home-v2-week-next'));
    expect(screen.getByTestId('home-v2-week-title')).toHaveTextContent('28 dez a 3 jan');
    expect(dias()[3]).toHaveAccessibleName(/quinta: prova/i);
    // A prova por correr é um losango oco, como no Calendário (13.ª crítica, P2); os outros, pontos.
    expect(dias()[3].querySelector('.v2-week-hollow')).toHaveAttribute('data-kind', 'prova');
    fireEvent.click(dias()[3]);
    expect(screen.getByTestId('home-v2-day-race')).toHaveTextContent('Dia de prova: São Silvestre');
  });

  it('num dia passado, a análise da Carol que pede conversa tem «Falar com a Carol» e «Dispensar», sem Editar nem Eliminar', async () => {
    useAppStore.setState({ runs: [{ ...CORRIDA, coach_notes: 'Ritmo alto para um contínuo. Queres adaptar o plano?' }] });
    await renderHome();
    fireEvent.click(screen.getByTestId('home-v2-week-prev'));
    fireEvent.click(dias()[1]);
    const recs = screen.getByTestId('home-v2-day-records');
    expect(within(recs).getByTestId('carol-intervention-talk-r1')).toBeInTheDocument();
    expect(within(recs).getByTestId('carol-intervention-dismiss-r1')).toBeInTheDocument();
    expect(within(recs).queryByRole('button', { name: /^Eliminar/ })).toBeNull();
    expect(within(recs).queryByRole('button', { name: /^Editar/ })).toBeNull();
  });

  it('um dia futuro com ginásio mostra os exercícios do plano, com as séries', async () => {
    await renderHome();
    fireEvent.click(dias()[3]);
    expect(screen.getByTestId('home-v2-day-title')).toHaveTextContent('qui, 10 dez');
    expect(screen.getByTestId('home-v2-day-state')).toHaveTextContent('Por fazer');
    const ex = screen.getByTestId('home-v2-day-exercises');
    expect(within(ex).getByText('Agachamento')).toBeInTheDocument();
    expect(within(ex).getByText('4×8')).toBeInTheDocument();
    expect(within(ex).getByText('3×40 s')).toBeInTheDocument();
    expect(screen.queryByTestId('home-v2-today')).toBeNull();
  });

  it('um dia futuro com corrida mostra a distância, a duração e o ritmo e as zonas da Carol', async () => {
    await renderHome();
    fireEvent.click(dias()[2]);
    const item = screen.getByTestId('home-v2-day-item');
    expect(item).toHaveTextContent(/14 km/);
    expect(screen.getByTestId('home-v2-day-duration')).toHaveTextContent('80 min');
    expect(screen.getByTestId('home-v2-day-note')).toHaveTextContent('Ritmo fácil, 5:40 a 5:55/km: zona 2 do início ao fim.');
    expect(screen.queryByTestId('home-v2-day-exercises')).toBeNull();
  });

  it('amanhã: «Amanhã» e «Por fazer»; «Voltar a hoje» repõe tudo', async () => {
    await renderHome();
    fireEvent.click(dias()[2]);
    expect(screen.getByTestId('home-v2-day-title')).toHaveTextContent('qua, 9 dez');
    expect(screen.getByTestId('home-v2-day-state')).toHaveTextContent('Por fazer');
    fireEvent.click(dias()[1]);
    expect(screen.getByTestId('home-v2-day-title')).toHaveTextContent('Amanhã');
    fireEvent.click(screen.getByTestId('home-v2-week-next'));
    fireEvent.click(screen.getByTestId('home-v2-back-today'));
    expect(screen.getByTestId('home-v2-week-title')).toHaveTextContent('Esta semana');
    expect(screen.getByTestId('home-v2-day-title')).toHaveTextContent('Hoje');
    expect(dias()[0]).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('home-v2-today')).toBeInTheDocument();
    expect(screen.queryByTestId('home-v2-back-today')).toBeNull();
  });
});

/* O deslizar que segue o dedo (2.º pedido do Rui, 2026-12-07). O jsdom não tem matchMedia: sem
   ele a faixa troca direto (como com prefers-reduced-motion); aqui é posto à mão. */
describe('Início v2 — o deslizar da faixa', () => {
  const comMovimento = (reduce) => {
    window.matchMedia = vi.fn((q) => ({ matches: reduce && /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {} }));
  };
  afterEach(() => { delete window.matchMedia; });
  const faixa = () => screen.getByTestId('home-v2-week-track');

  it('as três semanas estão lado a lado, e só a do meio tem os botões que contam', async () => {
    await renderHome();
    expect(faixa().querySelectorAll('ol')).toHaveLength(3);
    expect(dias()).toHaveLength(7);
    const vizinha = faixa().querySelectorAll('ol')[0];
    expect(vizinha).toHaveAttribute('aria-hidden', 'true');
    expect(vizinha.querySelector('button')).toHaveAttribute('tabindex', '-1');
  });

  it('durante o gesto a faixa anda com o dedo; ao largar, troca de semana e anima até ao centro', async () => {
    comMovimento(false);
    await renderHome();
    const vp = screen.getByTestId('home-v2-week-viewport');
    fireEvent.pointerDown(vp, { clientX: 300, clientY: 10 });
    fireEvent.pointerMove(vp, { clientX: 240, clientY: 12 });
    expect(faixa().style.transform).toBe('translateX(calc(-1 * 100% / 3 + -60px))');
    expect(faixa().style.transition).toBe('none');
    fireEvent.pointerUp(vp, { clientX: 220, clientY: 12 });
    expect(screen.getByTestId('home-v2-week-title')).toHaveTextContent('Próxima semana');
    expect(faixa().style.transform).toBe('translateX(calc(-1 * 100% / 3 + 0px))');
    expect(faixa().style.transition).toMatch(/^transform 280ms/);
  });

  it('um gesto curto volta ao sítio, sem trocar de semana nem escolher o dia', async () => {
    comMovimento(false);
    await renderHome();
    const vp = screen.getByTestId('home-v2-week-viewport');
    fireEvent.pointerDown(dias()[2], { clientX: 200, clientY: 10 });
    fireEvent.pointerMove(dias()[2], { clientX: 225, clientY: 10 });
    fireEvent.pointerUp(vp, { clientX: 225, clientY: 10 });
    fireEvent.click(dias()[2]);
    expect(screen.getByTestId('home-v2-week-title')).toHaveTextContent('Esta semana');
    expect(screen.getByTestId('home-v2-day-title')).toHaveTextContent('Hoje');
    expect(faixa().style.transform).toBe('translateX(calc(-1 * 100% / 3 + 0px))');
    expect(faixa().style.transition).toMatch(/^transform 280ms/);
  });

  it('as setas fazem a mesma animação; com prefers-reduced-motion a troca é direta e a faixa não segue o dedo', async () => {
    comMovimento(false);
    await renderHome();
    fireEvent.click(screen.getByTestId('home-v2-week-prev'));
    expect(screen.getByTestId('home-v2-week-title')).toHaveTextContent('Semana passada');
    expect(faixa().style.transition).toMatch(/^transform 280ms/);

    comMovimento(true);
    fireEvent.click(screen.getByTestId('home-v2-week-next'));
    expect(screen.getByTestId('home-v2-week-title')).toHaveTextContent('Esta semana');
    expect(faixa().style.transition).toBe('none');
    const vp = screen.getByTestId('home-v2-week-viewport');
    fireEvent.pointerDown(vp, { clientX: 300, clientY: 10 });
    fireEvent.pointerMove(vp, { clientX: 200, clientY: 10 });
    expect(faixa().style.transform).toBe('translateX(calc(-1 * 100% / 3 + 0px))');
    fireEvent.pointerUp(vp, { clientX: 200, clientY: 10 });
    expect(screen.getByTestId('home-v2-week-title')).toHaveTextContent('Próxima semana');
  });
});

/* O estado do dia (7.ª crítica, P1): a faixa, o dia escolhido e o «Hoje» leem o mesmo dayStatus. */
describe('o estado do dia na faixa (dayStatus)', () => {
  // Quinta, 10 de dezembro: a prova foi na terça.
  beforeEach(() => vi.setSystemTime(new Date(2026, 11, 10, 10, 0)));
  const SAO = { id: 'rc', name: 'São Silvestre', date: '2026-12-08', distance_km: 10, status: 'agendada' };

  it('uma prova passada com uma corrida que não é a dela fica «por registar», com o losango oco, nunca «feito»', async () => {
    useAppStore.setState({ raceEvents: [SAO], runs: [CORRIDA, { id: 'r9', date: '2026-12-08', distance_km: 10, duration_seconds: 2900 }] });
    await renderHome();
    const sab = dias()[1];
    expect(sab).toHaveAttribute('aria-label', 'terça: prova, por registar');
    expect(sab.querySelector('.v2-week-hollow')).not.toBeNull();
    expect(sab.querySelector('.v2-week-done')).toBeNull();
    // O dia escolhido diz o mesmo, com o «Registar».
    fireEvent.click(sab);
    expect(screen.getByTestId('home-v2-day-race-state')).toHaveTextContent('Por registar');
    expect(screen.getByTestId('home-v2-day-race-register')).toHaveAccessibleName('Registar a prova: São Silvestre');
    // 18.ª crítica, P2: a linha «Falta registar» da mesma prova não repete o «Registar».
    expect(screen.getAllByRole('button', { name: 'Registar a prova: São Silvestre' })).toHaveLength(1);
  });

  it('com a corrida ligada à prova, fica registada (o losango com o visto)', async () => {
    useAppStore.setState({ raceEvents: [SAO], runs: [CORRIDA, { id: 'r9', date: '2026-12-08', race_id: 'rc', distance_km: 10, duration_seconds: 2900 }] });
    await renderHome();
    const sab = dias()[1];
    expect(sab).toHaveAttribute('aria-label', 'terça: prova, registada');
    expect(sab.querySelector('.v2-week-done[data-kind="prova"]')).not.toBeNull();
    fireEvent.click(sab);
    expect(screen.getByTestId('home-v2-day-race-state')).toHaveTextContent('Registada');
    expect(screen.queryByTestId('home-v2-day-race-register')).toBeNull();
  });

  it('com o ginásio no plano por fazer e uma corrida registada, o dia é parcial (como no Calendário)', async () => {
    // O plano tem ginásio hoje (i5); a corrida registada hoje manda.
    useAppStore.setState({ runs: [CORRIDA, { id: 'r3', date: '2026-12-10', distance_km: 6, duration_seconds: 2000 }] });
    await renderHome();
    expect(dias()[3]).toHaveAttribute('aria-label', 'quinta, hoje: 1 de 2 feitos, ginásio por fazer');
  });

  /* 9.ª crítica, P2: um feito e outro por registar é um dia parcial, com o «Registar» do que falta. (Na
     7.ª o feito ganhava ao pendente, e a faixa dizia «feito» onde O plano dizia «por registar».) */
  it('dia passado: ginásio do plano pendente e uma corrida registada dão um dia parcial, com «Registar»', async () => {
    useAppStore.setState({
      runs: [CORRIDA, { id: 'r4', date: '2026-12-09', distance_km: 7, duration_seconds: 2400 }],
      coachPlanItems: PLANO.coachPlanItems.map((i) => (i.id === 'i4' ? { id: 'i4', plan_id: 'p1', planned_date: '2026-12-09', kind: 'ginasio', status: 'pendente' } : i)),
    });
    await renderHome();
    expect(dias()[2]).toHaveAttribute('aria-label', 'quarta: 1 de 2 feitos, ginásio por registar');
    expect(dias()[2].querySelector('[data-state="parcial"]')).toBeTruthy();
    // 19.ª crítica: a metade cheia com a cor das outras marcas cheias (o néon, com aro no Claro).
    const metade = dias()[2].querySelector('[data-state="parcial"] .v2-week-half');
    expect(metade).toHaveAttribute('fill', 'var(--v2-week-run)');
    expect(dias()[2]).toHaveTextContent('1 de 2');
    fireEvent.click(dias()[2]);
    fireEvent.click(screen.getByTestId('home-v2-day-register'));
    expect(useAppStore.getState()).toMatchObject({ openCreationMode: 'workout', planItemPrefill: { id: 'i4', planned_date: '2026-12-09' } });
    useAppStore.setState({ openCreationMode: null, planItemPrefill: null });
    expect(useAppStore.getState().coachPlanItems.find((i) => i.id === 'i4').status).toBe('pendente');
  });

  it('a prova de hoje já passou e falta registá-la: o «Registar» é do «Hoje» e a linha «Falta registar» dela sai', async () => {
    vi.setSystemTime(new Date(2026, 11, 7, 20, 0));
    const openRaceRun = vi.fn();
    useAppStore.setState({
      openRaceRun,
      raceEvents: [
        { id: 'hoje', name: 'Corrida de Natal', date: '2026-12-07', start_time: '10:00', distance_km: 10, status: 'agendada' },
        { id: 'amanha', name: 'Milha de Lisboa', date: '2026-12-08', distance_km: 1.6, status: 'agendada' },
      ],
      coachPlanItems: PLANO.coachPlanItems.map((i) => (i.id === 'i3' ? { ...i, training_type: 'prova', target_distance_km: 10 } : i)),
    });
    await renderHome();
    const hoje = screen.getByTestId('home-v2-today');
    expect(hoje).toHaveTextContent('Prova: Corrida de Natal');
    expect(hoje).toHaveTextContent('A prova de hoje já passou. Falta registá-la.');
    expect(screen.queryAllByTestId('home-v2-pending-race').map((el) => el.textContent).join(' ')).not.toMatch(/Corrida de Natal/);
    fireEvent.click(within(hoje).getByRole('button', { name: 'Registar a prova: Corrida de Natal' }));
    expect(openRaceRun).toHaveBeenCalledWith('hoje');
  });

  // Revisão pré-deploy de 8b78ed08: com treino ainda no dia, o «Registar» também está no «Hoje» (a
  // linha «Falta registar» dela sai a contar com ele; sem ele a prova sumia do Início).
  it('a prova de hoje já passou, há outra amanhã e o dia ainda tem treino: o «Registar» continua no «Hoje»', async () => {
    vi.setSystemTime(new Date(2026, 11, 7, 20, 0));
    const openRaceRun = vi.fn();
    useAppStore.setState({
      openRaceRun,
      raceEvents: [
        { id: 'hoje', name: 'Corrida de Natal', date: '2026-12-07', start_time: '10:00', distance_km: 10, status: 'agendada' },
        { id: 'amanha', name: 'Milha de Lisboa', date: '2026-12-08', distance_km: 1.6, status: 'agendada' },
      ],
    });
    await renderHome();
    const prova = screen.getByTestId('home-v2-today-race');
    expect(prova).toHaveTextContent('Prova: Corrida de Natal');
    expect(prova).toHaveTextContent('A prova de hoje já passou. Falta registá-la.');
    expect(screen.queryAllByTestId('home-v2-pending-race').map((el) => el.textContent).join(' ')).not.toMatch(/Corrida de Natal/);
    fireEvent.click(within(prova).getByRole('button', { name: 'Registar a prova: Corrida de Natal' }));
    expect(openRaceRun).toHaveBeenCalledWith('hoje');
  });

  // Revisão pré-deploy de 8b78ed08: uma prova cancelada não é «a prova da agenda». Com a do plano, o
  // «Hoje» tem o caminho para a marcar (dizia «Marca-a nas Provas» sem botão).
  it('prova cancelada hoje e prova no plano: «Marcar nas Provas» está lá', async () => {
    vi.setSystemTime(new Date(2026, 11, 7, 9, 0));
    useAppStore.setState({
      raceEvents: [{ id: 'canc', name: 'Corrida Cancelada', date: '2026-12-07', distance_km: 10, status: 'cancelada' }],
      coachPlanItems: PLANO.coachPlanItems.map((i) => (i.id === 'i3' ? { ...i, training_type: 'prova', target_distance_km: 10 } : i)),
    });
    await renderHome();
    expect(screen.getByTestId('home-v2-today')).toHaveTextContent('Marca-a nas Provas');
    expect(screen.getByTestId('home-v2-mark-race')).toBeInTheDocument();
  });

  // Aviso do hook de bd2324b7: com uma cancelada e outra prova no mesmo dia, o «Hoje» diz o nome da
  // que conta (raceOfDay), nunca o da cancelada (raceForDate apanhava a primeira).
  it('uma cancelada e a prova de hoje no mesmo dia: o «Hoje» tem o nome da que conta', async () => {
    vi.setSystemTime(new Date(2026, 11, 7, 20, 0));
    useAppStore.setState({
      raceEvents: [
        { id: 'canc', name: 'Corrida Cancelada', date: '2026-12-07', distance_km: 10, status: 'cancelada' },
        { id: 'hoje', name: 'Corrida de Natal', date: '2026-12-07', start_time: '10:00', distance_km: 10, status: 'agendada' },
        { id: 'amanha', name: 'Milha de Lisboa', date: '2026-12-08', distance_km: 1.6, status: 'agendada' },
      ],
      coachPlanItems: PLANO.coachPlanItems.map((i) => (i.id === 'i3' ? { ...i, training_type: 'prova', target_distance_km: 10 } : i)),
    });
    await renderHome();
    expect(screen.getByTestId('home-v2-today')).toHaveTextContent('Prova: Corrida de Natal');
    expect(screen.getByTestId('home-v2')).not.toHaveTextContent('Corrida Cancelada');
  });

  // Menores da 9.ª crítica: a faixa não se mexe ao tocar num dia. Está por cima do dia escolhido, e o que
  // está por cima dela (o check-in, as linhas por registar, a Carol) não muda com ele.
  it('escolher um dia não muda nada por cima da faixa', async () => {
    vi.setSystemTime(new Date(2026, 11, 8, 9, 0));
    await renderHome();
    const depoisDoDia = () => !!(screen.getByTestId('home-v2-day-title').compareDocumentPosition(screen.getByTestId('home-v2-checkin')) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(depoisDoDia()).toBe(false);
    const faixa = screen.getByTestId('home-v2-weeknav');
    expect(faixa.compareDocumentPosition(screen.getByTestId('home-v2-day-title')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const porCima = () => [...faixa.parentElement.children].slice(0, [...faixa.parentElement.children].indexOf(faixa)).map((el) => el.textContent);
    const antes = porCima();
    fireEvent.click(dias()[0]);
    expect(screen.getAllByTestId('home-v2-checkin')).toHaveLength(1);
    expect(porCima()).toEqual(antes);
  });
});

describe('18.ª crítica (P2): o dia escolhido fica, e «Voltar a hoje» não deixa o foco no body', () => {
  it('sair do Início e voltar mantém a semana e o dia escolhidos', async () => {
    await renderHome();
    fireEvent.click(screen.getByTestId('home-v2-week-prev'));
    fireEvent.click(screen.getAllByTestId('home-v2-week-day')[3]);
    expect(screen.getByTestId('home-v2-day-title')).toHaveTextContent('qui, 3 dez');
    cleanup();
    await renderHome();
    expect(screen.getByTestId('home-v2-week-title')).toHaveTextContent('Semana passada');
    expect(screen.getByTestId('home-v2-day-title')).toHaveTextContent('qui, 3 dez');
  });
  it('«Voltar a hoje» põe o foco no dia de hoje da faixa', async () => {
    await renderHome();
    fireEvent.click(screen.getByTestId('home-v2-week-prev'));
    const voltar = screen.getByTestId('home-v2-back-today');
    voltar.focus();
    fireEvent.click(voltar);
    await waitFor(() => expect(document.activeElement).toHaveAttribute('aria-label', expect.stringMatching(/hoje/)));
  });
});

// 19.ª crítica: um segundo treino no dia vê-se na faixa e o nome acessível di-lo.
describe('faixa: dois treinos no mesmo dia', () => {
  it('quarta com corrida e ginásio: dois pontos (o segundo na cor do ginásio) e «corrida e ginásio» no nome', async () => {
    useAppStore.setState({ coachPlanItems: [...PLANO.coachPlanItems, { id: 'i6', plan_id: 'p1', planned_date: '2026-12-09', kind: 'ginasio', categories: ['Core'], status: 'pendente' }] });
    await renderHome();
    const quarta = dias()[2];
    expect(quarta).toHaveAttribute('aria-label', 'quarta: corrida e ginásio');
    // 20.ª crítica, P2: o «+1» não cabia na coluna; o segundo ponto, como no Calendário.
    expect(within(quarta).getByTestId('home-v2-week-second')).toHaveAttribute('style', expect.stringMatching(/--gym|gym/));
    expect(quarta.querySelectorAll('.v2-week-k .v2-dot')).toHaveLength(2);
    expect(quarta.textContent).not.toMatch(/\+1/);
    expect(within(dias()[3]).queryByTestId('home-v2-week-second')).toBeNull();
  });
});
