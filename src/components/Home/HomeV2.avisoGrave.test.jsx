import React from 'react';
import { render, screen, act, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';

// O HomeV2 é lazy no Home: pré-carregado, o primeiro findBy não espera pela importação.
beforeAll(async () => { await import('./HomeV2'); }, 30000);
import { useAppStore } from '../../store';
import { todayISO, addDaysISO } from '../../lib/utils';
import { ToastProvider } from '../shared/ToastProvider';
import { setDesignV2 } from '../../utils/designV2';
import Home from './Home';

/* O aviso grave fica visível (7.ª crítica, P1):
   · o treino no dia da prova tira-se com um toque, «Tirar a rodagem do dia da prova» (decisão do
     Rui), sem mandar para o chat;
   · um aviso grave que não sobe ao topo (a carga) ocupa o lugar da linha da Carol, com a ação dele. */

// Os avisos são os do useCarolNotices de verdade, menos quando o teste os troca (`trocar`).
let trocar = null;
vi.mock('../BI/useCarolNotices', async () => {
  const real = await vi.importActual('../BI/useCarolNotices');
  return { default: () => { const n = real.default(); return trocar ? trocar(n) : n; } };
});

const today = todayISO();
const tomorrow = addDaysISO(today, 1);

const baseState = {
  profile: { id: 'user-1', display_name: 'Rui', calorie_goal: 2400, protein_goal: 160 },
  meals: [{ id: 'm1', date: today }],
  waterLogs: [], runs: [], gymSessions: [], bodyAssessments: [], shoes: [], insightStates: {},
  dailySummary: null, dailySummaryLoading: false, dailySummaryNotice: null, dailyCheckins: [],
  raceEvents: [], coachPlans: [], coachPlanItems: [], coachGoalProposals: [],
  impressionShown: new Set(), impressionDismissed: new Set(),
};

beforeEach(() => {
  trocar = null;
  window.localStorage.clear();
  useAppStore.setState({
    // Os treinos lidos (sliceRead): sem isto, dataPending desligado e nada carregado é o caso «presos».
    loadedSlices: { training: true },
    ...baseState,
    setActiveTab: vi.fn(() => true), setEditingRaceId: vi.fn(), setOpenCreationMode: vi.fn(),
    setCoachIntent: vi.fn(), loadDailySummary: vi.fn().mockResolvedValue(null), logImpression: vi.fn(),
  });
});
afterEach(() => act(() => setDesignV2(false)));

async function renderHome() {
  act(() => setDesignV2(true));
  render(<ToastProvider><Home /></ToastProvider>);
  await screen.findByTestId('home-v2', {}, { timeout: 15000 });
}

const PROVA = { id: 'r1', date: tomorrow, name: 'Corrida do Tejo', status: 'agendada', distance_km: 10 };
const PLANO = { id: 'p1', status: 'aceite', period_start: today, period_end: addDaysISO(today, 7) };
const ITEM_PROVA = { id: 'ip', plan_id: 'p1', planned_date: tomorrow, kind: 'corrida', training_type: 'prova', status: 'pendente' };
const RODAGEM = { id: 'i18', plan_id: 'p1', planned_date: tomorrow, kind: 'corrida', training_type: 'longo', target_distance_km: 18, status: 'pendente' };

/* 14.ª crítica, P1: na véspera o aviso dizia «só cabe corrida leve» e o botão principal era «Começar a
   corrida de hoje» para os intervalos. O botão passa a ser o conserto, e o aviso não o repete. */
describe('a véspera com um treino forte hoje', () => {
  const INTERVALOS = { id: 'iv', plan_id: 'p1', planned_date: today, kind: 'corrida', training_type: 'intervalos', target_distance_km: 8, status: 'pendente' };
  it('o botão principal troca-o por corrida leve, e o «Anular» repõe o que estava', async () => {
    const easePlanItem = vi.fn(async (id) => {
      useAppStore.setState((s) => ({ coachPlanItems: s.coachPlanItems.map((i) => (i.id === id ? { ...i, training_type: 'ativacao', target_distance_km: null, target_duration_min: 25 } : i)) }));
      return { training_type: 'intervalos', target_distance_km: 8, target_duration_min: null, notes: null, prescription: null };
    });
    const undoEasePlanItem = vi.fn(async () => true);
    useAppStore.setState({ raceEvents: [PROVA], coachPlans: [PLANO], coachPlanItems: [ITEM_PROVA, INTERVALOS], easePlanItem, undoEasePlanItem });
    await renderHome();
    expect(screen.getByTestId('home-v2-plan-conflict')).toHaveTextContent('só cabe corrida leve');
    expect(screen.queryByRole('button', { name: 'Registar a corrida de hoje' })).toBeNull();
    const botao = screen.getByTestId('home-v2-action');
    expect(botao).toHaveTextContent('Trocar por ativação pré-prova');
    // Uma só vez: o aviso não repete o conserto que o botão principal já tem.
    expect(screen.getAllByRole('button', { name: 'Trocar por ativação pré-prova' })).toHaveLength(1);
    fireEvent.click(botao);
    await waitFor(() => expect(screen.queryByTestId('home-v2-plan-conflict')).toBeNull());
    expect(easePlanItem).toHaveBeenCalledWith('iv');
    expect(screen.getByTestId('home-v2-action')).toHaveTextContent('Registar a corrida de hoje');
    // O mesmo nome que o plano dá ao treino novo (revisão de 1087aa58).
    expect(screen.getByText('Treino trocado por ativação pré-prova.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Anular' }));
    expect(await screen.findByText('Anulado.')).toBeInTheDocument();
    expect(undoEasePlanItem).toHaveBeenCalledWith('iv', expect.objectContaining({ training_type: 'intervalos', target_distance_km: 8 }));
    expect(useAppStore.getState().setActiveTab).not.toHaveBeenCalledWith('coach');
  });
  it('se o treino já mudou entretanto, o «Anular» não o repõe e diz porquê', async () => {
    const easePlanItem = vi.fn(async () => ({ training_type: 'intervalos', target_distance_km: 8, target_duration_min: null, notes: null, prescription: null }));
    const undoEasePlanItem = vi.fn(async () => 'mudou');
    useAppStore.setState({ raceEvents: [PROVA], coachPlans: [PLANO], coachPlanItems: [ITEM_PROVA, INTERVALOS], easePlanItem, undoEasePlanItem });
    await renderHome();
    fireEvent.click(screen.getByTestId('home-v2-action'));
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }));
    expect(await screen.findByText('O treino já tinha mudado: ficou como está.')).toBeInTheDocument();
    expect(screen.queryByText('Não consegui anular. Tenta outra vez.')).toBeNull();
  });
});

/* 14.ª crítica, P2: o aviso de ajuste, uma linha por motivo, cada uma com a prova e o seu conserto (o dia da
   prova: ver o describe da 15.ª crítica, abaixo). */
describe('o aviso de ajuste do plano', () => {
  const emDois = addDaysISO(today, 2);
  const PROVA2 = { ...PROVA, date: emDois };
  const PLANO2 = { ...PLANO, period_end: addDaysISO(today, 9) };
  const NO_DIA = { id: 'nd', plan_id: 'p1', planned_date: emDois, kind: 'corrida', training_type: 'continuo', target_distance_km: 10, status: 'pendente' };
  const NA_VESPERA = { id: 'nv', plan_id: 'p1', planned_date: tomorrow, kind: 'corrida', training_type: 'intervalos', target_distance_km: 8, status: 'pendente' };
  it('um motivo por linha, cada um com o nome da prova e o seu conserto', async () => {
    useAppStore.setState({ raceEvents: [PROVA2], coachPlans: [PLANO2], coachPlanItems: [{ ...ITEM_PROVA, planned_date: emDois }, NO_DIA, NA_VESPERA] });
    await renderHome();
    const linhas = within(screen.getByTestId('home-v2-plan-lines')).getAllByRole('listitem');
    expect(linhas).toHaveLength(2);
    for (const l of linhas) expect(l).toHaveTextContent(/^Corrida do Tejo \([^)]+\): /);
    expect(within(linhas[0]).getByRole('button')).toHaveTextContent('Tirar a rodagem do dia da prova');
    expect(within(linhas[1]).getByRole('button')).toHaveTextContent('Trocar por ativação pré-prova');
  });
});

/* 15.ª crítica, P2: na manhã de uma prova, o aviso de ajuste mostrava o conserto da prova de amanhã. Revisão:
   o conserto da própria prova («Tirar … do dia da prova») serve de manhã e fica. */
describe('no dia da prova, antes da partida, só o ajuste desta prova', () => {
  const amanha = { ...PROVA, id: 'r2', name: 'Trail do Sico', date: tomorrow, race_priority: 'b' };
  const cenario = (hora, extra) => useAppStore.setState({
    raceEvents: [{ ...PROVA, date: today, start_time: hora }, amanha], coachPlans: [PLANO],
    coachPlanItems: [{ ...ITEM_PROVA, planned_date: today }, { ...ITEM_PROVA, id: 'ip2', planned_date: tomorrow }, ...extra],
  });
  const forteHoje = { id: 'fh', plan_id: 'p1', planned_date: today, kind: 'corrida', training_type: 'intervalos', target_distance_km: 8, status: 'pendente' };
  it('o treino no dia desta prova: o conserto dela, sem o de amanhã', async () => {
    cenario('23:59', [forteHoje]);
    await renderHome();
    const aviso = screen.getByTestId('home-v2-plan-conflict');
    expect(aviso).toHaveTextContent('no dia da prova o plano ainda tem');
    expect(aviso).not.toHaveTextContent('Trail do Sico');
    const fixes = screen.getAllByTestId('home-v2-plan-fix');
    expect(fixes).toHaveLength(1);
    expect(fixes[0]).toHaveTextContent(/do dia da prova/);
  });
  it('só motivos de outra prova: nenhum aviso até à partida; depois, sim', async () => {
    const naoHoje = { id: 'nh', plan_id: 'p1', planned_date: tomorrow, kind: 'corrida', training_type: 'continuo', target_distance_km: 10, status: 'pendente' };
    cenario('23:59', [naoHoje]);
    await renderHome();
    expect(screen.queryByTestId('home-v2-plan-conflict')).toBeNull();
    expect(screen.queryByTestId('home-v2-plan-fix')).toBeNull();
    cleanup();
    cenario('00:00', [naoHoje]);
    await renderHome();
    expect(screen.getByTestId('home-v2-plan-conflict')).toHaveTextContent('Trail do Sico');
  });
});

/* 16.ª crítica, P3: duas provas com um treino no dia, dois botões iguais «Tirar a rodagem do dia da prova». */
describe('dois consertos iguais, de duas provas', () => {
  it('cada botão diz de que prova é, no nome acessível', async () => {
    const d1 = addDaysISO(today, 3);
    const d2 = addDaysISO(today, 8);
    useAppStore.setState({
      raceEvents: [{ ...PROVA, date: d1 }, { ...PROVA, id: 'r2', name: 'Trail do Sico', date: d2 }],
      coachPlans: [{ ...PLANO, period_end: addDaysISO(today, 14) }],
      coachPlanItems: [{ ...ITEM_PROVA, planned_date: d1 }, { ...ITEM_PROVA, id: 'ip2', planned_date: d2 },
        { ...RODAGEM, planned_date: d1 }, { ...RODAGEM, id: 'i19', planned_date: d2 }],
    });
    await renderHome();
    const fixes = screen.getAllByTestId('home-v2-plan-fix');
    expect(fixes).toHaveLength(2);
    expect(fixes[0]).toHaveAccessibleName(/^Tirar a rodagem do dia da prova: Corrida do Tejo \(/);
    expect(fixes[1]).toHaveAccessibleName(/^Tirar a rodagem do dia da prova: Trail do Sico \(/);
  });
});

describe('o treino no dia da prova sai com um toque', () => {
  it('a véspera com uma rodagem no dia da prova: «Tirar a rodagem do dia da prova» tira-a do plano, sem chat', async () => {
    const cancelPlanItem = vi.fn(async (id) => {
      useAppStore.setState((s) => ({ coachPlanItems: s.coachPlanItems.map((i) => (i.id === id ? { ...i, status: 'cancelado' } : i)) }));
      return true;
    });
    useAppStore.setState({ raceEvents: [PROVA], coachPlans: [PLANO], coachPlanItems: [ITEM_PROVA, RODAGEM], cancelPlanItem });
    await renderHome();
    const aviso = screen.getByTestId('home-v2-plan-conflict');
    expect(aviso).toHaveTextContent('18 km');
    // Todos os motivos se consertam ali: sem «Falar com a Carol».
    expect(screen.queryByRole('button', { name: 'Falar com a Carol' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Tirar a rodagem do dia da prova' }));
    await waitFor(() => expect(screen.queryByTestId('home-v2-plan-conflict')).toBeNull());
    expect(cancelPlanItem).toHaveBeenCalledWith('i18');
    // Desfaz-se no aviso (8.ª crítica, P2).
    const restorePlanItem = vi.fn(async () => true);
    useAppStore.setState({ restorePlanItem });
    fireEvent.click(screen.getByRole('button', { name: 'Anular' }));
    expect(await screen.findByText('Anulado.')).toBeInTheDocument();
    expect(restorePlanItem).toHaveBeenCalledWith('i18');
    expect(useAppStore.getState().setActiveTab).not.toHaveBeenCalledWith('coach');
  });

  /* 8.ª crítica, P2: a véspera abre na prova; o conflito logo a seguir; o que falta registar no fim. */
  it('na véspera: o herói primeiro, depois o conflito, e só no fim o que falta registar', async () => {
    const ANTIGA = { id: 'r0', date: addDaysISO(today, -3), name: 'Milha Noturna', status: 'agendada', distance_km: 1.6 };
    useAppStore.setState({ raceEvents: [ANTIGA, PROVA], coachPlans: [PLANO], coachPlanItems: [ITEM_PROVA, RODAGEM] });
    await renderHome();
    const antes = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const heroi = screen.getByTestId('home-v2-hero');
    const conflito = screen.getByTestId('home-v2-plan-conflict');
    const porRegistar = screen.getByTestId('home-v2-pending-race');
    expect(antes(heroi, conflito)).toBe(true);
    expect(antes(conflito, screen.getByTestId('home-v2-checkin'))).toBe(true);
    expect(antes(screen.getByTestId('home-v2-week'), porRegistar)).toBe(true);
  });

  it('com um motivo que só a conversa resolve (a prova fora do plano), o botão fica e a conversa também', async () => {
    useAppStore.setState({ raceEvents: [PROVA], coachPlans: [PLANO], coachPlanItems: [RODAGEM], cancelPlanItem: vi.fn(async () => true) });
    await renderHome();
    expect(screen.getByRole('button', { name: 'Tirar a rodagem do dia da prova' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Falar com a Carol' })).toBeInTheDocument();
  });

  /* 16.ª crítica, P2: depois do conserto e do «Anular», o foco caía no body. */
  it('o foco não cai no body: depois do conserto, e depois do «Anular» volta ao conserto reposto', async () => {
    const cancelPlanItem = vi.fn(async (id) => {
      useAppStore.setState((s) => ({ coachPlanItems: s.coachPlanItems.map((i) => (i.id === id ? { ...i, status: 'cancelado' } : i)) }));
      return true;
    });
    const restorePlanItem = vi.fn(async (id) => {
      useAppStore.setState((s) => ({ coachPlanItems: s.coachPlanItems.map((i) => (i.id === id ? { ...i, status: 'pendente' } : i)) }));
      return true;
    });
    useAppStore.setState({ raceEvents: [PROVA], coachPlans: [PLANO], coachPlanItems: [ITEM_PROVA, RODAGEM], cancelPlanItem, restorePlanItem });
    await renderHome();
    const tirar = screen.getByRole('button', { name: 'Tirar a rodagem do dia da prova' });
    tirar.focus();
    fireEvent.click(tirar);
    await waitFor(() => expect(screen.queryByTestId('home-v2-plan-conflict')).toBeNull());
    await waitFor(() => expect(document.activeElement).not.toBe(document.body), { timeout: 1500 });
    const anular = screen.getByRole('button', { name: 'Anular' });
    anular.focus();
    fireEvent.click(anular);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Tirar a rodagem do dia da prova' })).toHaveFocus(), { timeout: 1500 });
  });

  it('se o plano não muda, diz-se, e o aviso fica', async () => {
    useAppStore.setState({ raceEvents: [PROVA], coachPlans: [PLANO], coachPlanItems: [ITEM_PROVA, RODAGEM], cancelPlanItem: vi.fn(async () => false) });
    await renderHome();
    fireEvent.click(screen.getByRole('button', { name: 'Tirar a rodagem do dia da prova' }));
    expect(await screen.findByText('Não consegui mudar o plano. Tenta outra vez.')).toBeInTheDocument();
    expect(screen.getByTestId('home-v2-plan-conflict')).toBeInTheDocument();
    // 19.ª crítica: falhado, o foco fica no botão do conserto.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Tirar a rodagem do dia da prova' })).toHaveFocus());
  });
});

describe('o aviso grave no lugar da linha da Carol', () => {
  it('a carga: o aviso com a ação dele ocupa o lugar da linha da Carol', async () => {
    const onTalk = vi.fn();
    const onDismiss = vi.fn();
    trocar = (n) => ({ ...n, alerts: [{ id: 'carga', severity: 'warning', title: 'A tua carga de corrida', message: 'Nestes 7 dias correste bem mais do que o teu habitual. Quero falar contigo sobre os próximos dias.', onTalk, onDismiss }] });
    // Na véspera, a linha da Carol é a fala da prova: o aviso grave toma-lhe o lugar.
    useAppStore.setState({ raceEvents: [PROVA] });
    await renderHome();
    const aviso = screen.getByTestId('home-v2-grave-alert');
    expect(aviso).toHaveTextContent('correste bem mais do que o teu habitual');
    expect(screen.queryByTestId('home-v2-carol')).toBeNull();
    // Uma vez só no Início (aviso do hook de 8b78ed08): nem no topo, nem na linha da Carol, nem no dock fechado.
    expect(screen.getAllByText(/correste bem mais do que o teu habitual/)).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Falar com a Carol' }));
    expect(onTalk).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Dispensar' }));
    expect(onDismiss).toHaveBeenCalled();
  });

  it('no dia da prova: a carga acima do limite fica por cima do herói; a falta de volume não aparece', async () => {
    const carga = (state) => (n) => ({ ...n, alerts: [{ id: 'carga', state, severity: 'warning', title: 'A tua carga de corrida', message: 'Uma frase.', onTalk: vi.fn() }] });
    trocar = carga('volume');
    useAppStore.setState({ raceEvents: [{ ...PROVA, date: today }] });
    act(() => setDesignV2(true));
    const { unmount } = render(<ToastProvider><Home /></ToastProvider>);
    await screen.findByTestId('home-v2');
    expect(screen.queryByTestId('home-v2-load-alert')).toBeNull();
    unmount();
    trocar = carga('carga');
    await renderHome();
    expect(screen.getByTestId('home-v2-load-alert').compareDocumentPosition(screen.getByTestId('home-v2-hero')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('um aviso de informação não tira o lugar à Carol', async () => {
    trocar = (n) => ({ ...n, alerts: [{ id: 'balanco', severity: 'info', title: 'O balanço da prova', message: 'Tenho o balanço.', onTalk: vi.fn() }] });
    useAppStore.setState({ raceEvents: [PROVA] });
    await renderHome();
    expect(screen.queryByTestId('home-v2-grave-alert')).toBeNull();
    expect(screen.getByTestId('home-v2-carol')).toBeInTheDocument();
  });
});

/* 19.ª crítica, A1-5: com uma dor que a Carol quer ver antes do treino, o aviso vinha por baixo de
   «Registar a corrida de hoje». Sobe para cima do herói, e o botão passa a secundário. */
describe('a dor num dia de treino', () => {
  const RODAGEM_HOJE = { id: 'ih', plan_id: 'p1', planned_date: today, kind: 'corrida', training_type: 'continuo', target_distance_km: 8, status: 'pendente' };
  it('o aviso vem antes do herói e do «Registar», que fica secundário', async () => {
    useAppStore.setState({
      profile: { ...baseState.profile, coach_intervention_status: 'needed', coach_intervention_reason: `Check-in de ${today}: Dor 6/10 (joelho).` },
      dailyCheckins: [{ date: today, sleep: 3, energy: 3, stress: 3, pain: 6, pain_location: 'joelho' }],
      coachPlans: [PLANO], coachPlanItems: [RODAGEM_HOJE],
    });
    await renderHome();
    const aviso = screen.getByTestId('home-v2-grave-alert');
    const botao = screen.getByRole('button', { name: 'Registar a corrida de hoje' });
    const heroi = screen.getByTestId('home-v2-hero');
    expect(aviso.compareDocumentPosition(heroi) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(aviso.compareDocumentPosition(botao) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(botao).toHaveClass('is-quiet');
  });

  it('sem dor, o «Registar» continua o principal', async () => {
    useAppStore.setState({ coachPlans: [PLANO], coachPlanItems: [RODAGEM_HOJE] });
    await renderHome();
    expect(screen.getByRole('button', { name: 'Registar a corrida de hoje' })).not.toHaveClass('is-quiet');
  });
});
