import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import RaceCard from './RaceCard';
import { useAppStore } from '../../store';
import { CUP_EMPTY, __resetCupModuleState, cupEnrolledHintKey } from '../../store/cupSlice';
import * as F from '@formulas/cup.fixtures.ts';

/* O que o cartão da prova de sempre dizia além da próxima prova, no Início v2 (RaceCard, o que
   o HomeV2 monta com only="extras"): a prova concluída do dia a seguir e a próxima jornada do
   Troféu. Desde o lote 2 (2026-12-07) é só isto: o cartão "Para onde vou" da v1 (o carrossel, o
   trilho, a contagem, o estado vazio, o «Registar a prova» do cartão) saiu com a v1 do Início e
   de Provas. O «Registar a prova» do dia e a prova por registar são do HomeV2 (HomeV2.test.jsx). */

// O Supabase imitado: regista as tabelas lidas (nenhuma `cup_*` sem pista).
const net = vi.hoisted(() => ({ tables: {}, calls: [] }));
vi.mock('../../lib/supabase', () => {
  const builder = (table) => {
    const b = {};
    for (const m of ['select', 'eq', 'in', 'order', 'gte', 'lte', 'neq', 'limit', 'insert', 'delete', 'update']) b[m] = () => b;
    const result = () => Promise.resolve(net.tables[table] ?? { data: [], error: null });
    b.single = result;
    b.maybeSingle = result;
    b.then = (res, rej) => result().then(res, rej);
    return b;
  };
  return {
    supabase: {
      from: (t) => { net.calls.push(t); return builder(t); },
      rpc: (fn) => { net.calls.push(`rpc:${fn}`); return Promise.resolve({ data: null, error: null }); },
      functions: { invoke: () => Promise.resolve({ data: null, error: null }) },
    },
    invokeEdgeFunctionWithTimeout: () => Promise.resolve({ data: null, error: null }),
  };
});
// O dia é sempre um dia fixo: os testes não dependem da hora.
const clock = vi.hoisted(() => ({ today: null }));
vi.mock('../../lib/utils', async (importOriginal) => {
  const orig = await importOriginal();
  return {
    ...orig,
    todayISO: () => clock.today ?? orig.todayISO(),
    lisbonTodayISO: () => clock.today ?? orig.lisbonTodayISO(),
  };
});

beforeEach(() => {
  clock.today = '2026-10-20';
  net.tables = {};
  net.calls = [];
  __resetCupModuleState();
  useAppStore.setState({ session: null, cup: CUP_EMPTY, cupScreenRequest: null, coachPlans: [] });
});

const extras = (props) => render(<RaceCard only="extras" {...props} />);

const PROVA = {
  id: 'race-1',
  name: 'Meia de Lisboa',
  location: 'Lisboa',
  distance_km: 21.0975,
  race_type: 'estrada',
  race_priority: 'a',
  target_time: '1:52:00',
  status: 'agendada',
};
const PROFILE = { experience_level: 'medio' };

/* O dia a seguir à prova (specs/gamificacao-provas.md §3). Com a corrida
   ligada já não há nada a registar: o painel olha para trás — tempo, ordem
   no palmarés, conquistas — até se marcar a próxima prova ou passarem 7
   dias. */
const CONCLUIDA = { ...PROVA, status: 'concluida', target_time_seconds: 6720 };
const CORRIDA = (date) => ({
  id: 'run-1', kind: 'competicao', race_id: 'race-1', date, distance_km: 21.0975, duration_seconds: 6642,
  details: { official_time_seconds: 6642 },
});

describe('Home/RaceCard — o dia a seguir à prova', () => {
  const renderDiaASeguir = (props = {}) => extras({
    raceEvents: [{ ...CONCLUIDA, date: '2026-10-19' }],
    runs: [CORRIDA('2026-10-19')],
    profile: PROFILE,
    ...props,
  });

  it('mostra a prova concluída com o dia, o tempo e o objetivo, num painel v2', () => {
    renderDiaASeguir();
    const cartao = screen.getByTestId('race-card-completed');
    expect(cartao).toHaveClass('v2-inp-done');
    expect(cartao).toHaveTextContent('Prova concluída · ontem');
    expect(cartao).toHaveTextContent('Meia de Lisboa');
    expect(cartao).toHaveTextContent('1:50:42');
    expect(cartao).toHaveTextContent('objetivo 1:52:00');
  });

  it('mostra a ordem da prova no palmarés, em Barlow e sem âmbar', () => {
    renderDiaASeguir();
    expect(screen.getByText('1.ª')).toHaveClass('v2-num');
    expect(screen.getByText('1.ª')).not.toHaveAttribute('style');
  });

  it('mostra as conquistas desta prova em fichas neutras', () => {
    renderDiaASeguir();
    expect(screen.getByTestId('race-card-chip-prova_concluida')).toHaveClass('v2-inp-chip');
    expect(screen.getByTestId('race-card-chip-objetivo_batido')).toHaveTextContent('Objetivo batido');
    // Sem histórico de treino não há previsão — e sem previsão não há ficha.
    expect(screen.queryByTestId('race-card-chip-previsao_batida')).not.toBeInTheDocument();
  });

  /* Era "Previsão batida", um pseudo-chip do próprio cartão. Desde
     2026-09-21 quem o diz é a conquista `acima_do_treino` do palmarés, com a
     mesma condição — tinham passado a aparecer os dois para o mesmo facto. */
  it('com o treino a apontar para bem mais, a prova mostra "Acima do treino" — e uma só vez', () => {
    extras({
      raceEvents: [{ ...CONCLUIDA, date: '2026-10-19' }],
      runs: [
        { id: 'treino-1', date: '2026-09-10', distance_km: 10, duration_seconds: 3600, kind: 'treino' },
        { id: 'treino-2', date: '2026-09-30', distance_km: 14, duration_seconds: 5200, kind: 'treino' },
        CORRIDA('2026-10-19'),
      ],
      profile: PROFILE,
    });
    expect(screen.getByTestId('race-card-chip-acima_do_treino')).toHaveTextContent('Acima do treino');
    expect(screen.queryByTestId('race-card-chip-previsao_batida')).not.toBeInTheDocument();
  });

  it('"Ver memórias" abre o hub, "Próxima prova" marca a seguinte e "Todas as provas" vai a Provas', () => {
    const onOpenRace = vi.fn();
    const onCreateRace = vi.fn();
    const onOpenAllRaces = vi.fn();
    renderDiaASeguir({ onOpenRace, onCreateRace, onOpenAllRaces });

    const memorias = screen.getByTestId('race-card-memories');
    expect(memorias).toHaveClass('v2-act');
    fireEvent.click(memorias);
    expect(onOpenRace).toHaveBeenCalledWith('race-1');
    fireEvent.click(screen.getByTestId('race-card-next'));
    expect(onCreateRace).toHaveBeenCalled();
    // 16.ª crítica, P2: o Palmarés está no Perfil; o botão não o promete.
    expect(screen.getByTestId('race-card-all')).toHaveTextContent(/^Todas as provas$/);
    fireEvent.click(screen.getByTestId('race-card-all'));
    expect(onOpenAllRaces).toHaveBeenCalled();
  });

  it('sem quem abra Provas, não há "Todas as provas"', () => {
    renderDiaASeguir();
    expect(screen.queryByTestId('race-card-all')).not.toBeInTheDocument();
  });

  it('marcada a próxima prova, o Início volta a olhar para a frente: aqui não fica nada', () => {
    const { container } = extras({
      raceEvents: [
        { ...CONCLUIDA, date: '2026-10-19' },
        { ...PROVA, id: 'race-2', name: 'Maratona do Porto', date: '2026-11-19' },
      ],
      runs: [CORRIDA('2026-10-19')],
      profile: PROFILE,
    });
    expect(container).toBeEmptyDOMElement();
  });

  it('passados mais de 7 dias, sai — o sítio dela é o hub', () => {
    const { container } = extras({ raceEvents: [{ ...CONCLUIDA, date: '2026-10-11' }], runs: [CORRIDA('2026-10-11')], profile: PROFILE });
    expect(container).toBeEmptyDOMElement();
  });

  it('uma prova por registar há mais de 7 dias também não fica aqui', () => {
    const { container } = extras({ raceEvents: [{ ...PROVA, date: '2026-10-10' }], runs: [], profile: PROFILE });
    expect(container).toBeEmptyDOMElement();
  });
});

/* ── O Troféu (specs/trofeu.md §4.3) ──────────────────────────────────────
   As jornadas que não foram promovidas não contam como "a próxima prova":
   ficam numa linha "Troféu · próxima jornada" (ou no cartão da jornada, sem
   outras provas). Sem inscrição, nada disto aparece e nada se lê. */

const USER = 'u-cartao';
const HOJE = '2027-01-20';
const EDITION = { ...F.CASCAIS_34_ABERTA, competition: F.CASCAIS_COMPETITION };
const CATALOG = {
  [EDITION.id]: {
    status: 'ready', rounds: F.CASCAIS_ROUNDS, courses: F.CASCAIS_COURSES,
    overrides: F.CASCAIS_OVERRIDES, categories: F.CASCAIS_CATEGORIES, teams: F.CASCAIS_TEAMS,
  },
};
const CUP_PROFILE = { ...F.PERSONAS.cascais, id: USER, experience_level: 'medio' };
const ENROLLMENT = { id: 'en-1', user_id: USER, edition_id: EDITION.id, status: 'ativa', season_goal: 'participar', team_id: 't-ccd', entry_by: 'atleta', bib: '4321' };
const part = (roundId, extra = {}) => ({ id: `pa-${roundId}`, enrollment_id: ENROLLMENT.id, round_id: roundId, decision: 'vou', decision_source: 'atleta', intent: null, intent_source: null, ...extra });
const PARTICIPATIONS = [part('r-c2'), part('r-c3', { intent: 'controlar', intent_source: 'atleta' }), part('r-c4')];
const jornada = (id, roundId, date, extra = {}) => ({
  id, user_id: USER, date, cup_round_id: roundId, cup_link_origin: null, race_priority: 'b',
  race_type: 'estrada', status: 'agendada', ...extra,
});
const J2 = jornada('race-j2', 'r-c2', '2027-01-10', { name: 'Corta-mato do NAZA', distance_km: 8, race_type: 'corta_mato' });
const J3 = jornada('race-j3', 'r-c3', '2027-01-24', { name: 'Corrida CCD Cascais', distance_km: 7.4 });
const J4 = jornada('race-j4', 'r-c4', '2027-02-21', { name: 'GP Monte Real', distance_km: 10 });
const MEIA = { ...PROVA, id: 'meia', user_id: USER, date: '2027-03-21' };
const ARIA_J3 = 'Jornada 3, Corrida CCD Cascais, domingo, 24 de janeiro. Próxima: Vou, controlar, daqui a 4 dias.';

function cupReady(overrides = {}) {
  return { ...CUP_EMPTY, status: 'ready', userId: USER, editions: [], enrollments: [], dismissals: [], ...overrides };
}
const enrolledCup = (overrides = {}) => cupReady({ editions: [EDITION], enrollments: [ENROLLMENT], catalog: CATALOG, participations: PARTICIPATIONS, ...overrides });
const cupCalls = () => net.calls.filter((t) => /^(rpc:)?(cup_|enroll_cup|update_enrollment|leave_cup|set_participation)/.test(t));

/* Sem inscrição (a regra da persona I, §10): em nenhum estado da competição aparece a linha ou o
   cartão do Troféu, e nada se lê de cup_*. (Até ao lote 2 isto comparava o HTML com uma cópia
   congelada do cartão de antes da Fase 3, src/test/RaceCardAntesDaFase3.jsx; com o cartão da v1
   apagado, a régua passa a ser «nada do Troféu».) */
describe('Home/RaceCard — sem inscrição, nada do Troféu', () => {
  const J_SAIU = jornada('j-saiu', 'r-c2', '2027-01-18', { name: 'Jornada de quem saiu', distance_km: 8, status: 'concluida' });
  const RUN_SAIU = { id: 'run-saiu', race_id: 'j-saiu', kind: 'competicao', date: '2027-01-18', distance_km: 8, duration_seconds: 2400, details: { official_time_seconds: 2400 } };
  const PROVAS = [
    ['sem provas', [], []],
    ['uma principal', [MEIA], []],
    ['o dia a seguir a uma jornada de quem saiu', [J_SAIU], [RUN_SAIU]],
  ];
  const ESTADOS = [
    ['nada lido (idle)', () => CUP_EMPTY],
    ['lido, sem edição', () => cupReady()],
    ['M1 por aplicar', () => ({ ...CUP_EMPTY, status: 'indisponivel', userId: USER })],
    ['convite na área', () => cupReady({ editions: [EDITION], catalog: CATALOG })],
    ['saiu da edição', () => cupReady({ editions: [EDITION], enrollments: [{ ...ENROLLMENT, status: 'saiu' }], catalog: CATALOG })],
  ];

  beforeEach(() => { localStorage.removeItem(cupEnrolledHintKey(USER)); });

  for (const [nome, raceEvents, runs] of PROVAS) {
    it(`${nome}: em todos os estados da competição, sem linha nem cartão do Troféu — e zero leituras cup_*`, () => {
      clock.today = HOJE;
      for (const [estado, cup] of ESTADOS) {
        useAppStore.setState({ session: { user: { id: USER } }, profile: CUP_PROFILE, cup: cup(), raceEvents, runs });
        const { unmount } = extras({ raceEvents, runs, profile: CUP_PROFILE, onOpenAllRaces: () => {} });
        expect(screen.queryByTestId('race-card-cup-line'), estado).not.toBeInTheDocument();
        expect(screen.queryByTestId('race-card-cup'), estado).not.toBeInTheDocument();
        unmount();
      }
      expect(cupCalls()).toEqual([]);
    });
  }

  /* O único caminho em que o código do Troféu corre para quem não está inscrito: a pista local
     velha. Enquanto a leitura corre, a linha diz "a ler o calendário…"; acabada a leitura sem
     inscrição, a pista apaga-se e a linha sai. */
  it('pista local velha: a ler, a linha "a ler o calendário…"; lida a competição sem inscrição, sai', async () => {
    clock.today = HOJE;
    net.tables.cup_editions = { data: [], error: null };
    const raceEvents = [MEIA];
    useAppStore.setState({ session: { user: { id: USER } }, profile: CUP_PROFILE, cup: CUP_EMPTY, raceEvents, runs: [] });
    localStorage.setItem(cupEnrolledHintKey(USER), '1');
    const { container } = extras({ raceEvents, runs: [], profile: CUP_PROFILE, onOpenAllRaces: () => {} });
    const linha = screen.getByTestId('race-card-cup-line');
    expect(linha).toHaveTextContent('Troféu · a ler o calendário…');
    expect(linha).toHaveAttribute('role', 'status');

    await waitFor(() => expect(useAppStore.getState().cup.status).toBe('ready'));
    await waitFor(() => expect(screen.queryByTestId('race-card-cup-line')).not.toBeInTheDocument());
    expect(container).toBeEmptyDOMElement();
    expect(localStorage.getItem(cupEnrolledHintKey(USER))).toBeNull();
  });
});

describe('Home/RaceCard — com inscrição no Troféu', () => {
  const montar = ({ raceEvents = [J2, J3, J4, MEIA], runs = [], cup = enrolledCup(), today = HOJE, ...props } = {}) => {
    clock.today = today;
    // As provas também no store: é de lá que a vista do Troféu as lê.
    useAppStore.setState({ session: { user: { id: USER } }, profile: CUP_PROFILE, cup, raceEvents, runs });
    const handlers = { onOpenRace: vi.fn(), onRegisterRace: vi.fn(), onCreateRace: vi.fn(), ...props };
    const r = extras({ raceEvents, runs, profile: CUP_PROFILE, ...handlers });
    return { ...handlers, container: r.container };
  };

  it('com uma principal pela frente (o herói diz-a), só a linha "próxima jornada"', () => {
    const { onOpenRace } = montar({ onOpenAllRaces: vi.fn() });
    expect(screen.queryByTestId('race-card-cup')).not.toBeInTheDocument();
    // O "Todas as provas" do Início v2 é do herói, não da linha.
    expect(screen.queryByTestId('race-card-all')).not.toBeInTheDocument();

    const linha = screen.getByTestId('race-card-cup-line');
    expect(linha).toHaveClass('v2-inp-cup-line', 'is-next');
    expect(linha).toHaveTextContent('Troféu de Cascais · próxima jornada');
    expect(linha).toHaveTextContent('J3 Corrida CCD Cascais · dom 24 jan');
    expect(linha).toHaveTextContent('Vou · controlar · 7,4 km às 9:30');
    // Acessibilidade: a frase inteira, e o estado em texto com o ícone escondido.
    expect(screen.getByRole('button', { name: `Troféu de Cascais, próxima jornada: ${ARIA_J3}` })).toBe(linha);
    expect(linha.querySelector('[data-testid="cup-status"] [aria-hidden="true"]')).toHaveTextContent('✓');
    // A linha não é âmbar: o rótulo em tinta secundária, por classe (sem cor inline).
    const rotulo = linha.querySelector('.v2-inp-cup-k');
    expect(rotulo).toHaveTextContent('Troféu de Cascais · próxima jornada');
    expect(rotulo).not.toHaveAttribute('style');

    fireEvent.click(linha);
    expect(onOpenRace).toHaveBeenCalledWith('race-j3');
  });

  /* Revisão da Fase 3: a promovida aparecia duas vezes — como prova e outra
     vez na linha. A linha passa à seguinte. */
  it('uma jornada promovida a principal conta como prova: a linha mostra a jornada seguinte', () => {
    montar({ raceEvents: [J2, { ...J3, race_priority: 'a' }, J4, MEIA] });
    const linha = screen.getByTestId('race-card-cup-line');
    expect(linha).toHaveTextContent('J4 GP Monte Real');
    expect(linha).not.toHaveTextContent('Corrida CCD');
  });

  /* Revisão da Fase 3: a jornada do PRÓPRIO dia conta como prova (o
     "Registar a prova" do dia é do herói); a linha passa à seguinte. */
  it('no dia da jornada, a linha passa à seguinte', () => {
    montar({ today: '2027-01-24' });
    const linha = screen.getByTestId('race-card-cup-line');
    expect(linha).toHaveTextContent('J4 GP Monte Real');
    expect(linha).not.toHaveTextContent('Corrida CCD');
  });

  it('só jornadas, no dia de uma: não é o cartão da próxima, é a linha da seguinte', () => {
    montar({ today: '2027-01-24', raceEvents: [J3, J4] });
    expect(screen.queryByTestId('race-card-cup')).not.toBeInTheDocument();
    expect(screen.getByTestId('race-card-cup-line')).toHaveTextContent('J4 GP Monte Real');
  });

  it('todas as que faltam já estão ditas: não há linha a repeti-las', () => {
    // Só a J3 (promovida) e a Meia pela frente, e já sem mais jornadas com data.
    const rounds = F.CASCAIS_ROUNDS.filter((r) => r.id !== 'r-c4' && r.id !== 'r-c5');
    const cup = enrolledCup({ catalog: { [EDITION.id]: { ...CATALOG[EDITION.id], rounds } } });
    const { container } = montar({ raceEvents: [{ ...J3, race_priority: 'a' }, MEIA], cup, onOpenAllRaces: vi.fn() });
    expect(container).toBeEmptyDOMElement();
  });

  it('só jornadas: o cartão é a próxima jornada, com os dias em Barlow e o estado', () => {
    const { onOpenRace } = montar({ raceEvents: [J3, J4], onOpenAllRaces: vi.fn() });
    const cartao = screen.getByTestId('race-card-cup');
    expect(cartao).toHaveClass('v2-inp-cupcard');
    expect(cartao).toHaveTextContent('Troféu de Cascais · próxima jornada');
    expect(cartao).toHaveTextContent('J3 · Corrida CCD Cascais');
    expect(cartao).toHaveTextContent('dom 24 jan · 7,4 km às 9:30');
    expect(screen.getByTestId('race-card-cup-days')).toHaveTextContent('4dias');
    expect(screen.getByTestId('race-card-cup-days').querySelector('b')).toHaveClass('v2-num');
    expect(cartao).toHaveTextContent('Vou · controlar');
    expect(screen.getByTestId('race-card-all')).toHaveClass('v2-inp-all');
    const corpo = screen.getByRole('button', { name: `Troféu de Cascais, próxima jornada: ${ARIA_J3}` });
    expect(corpo).toHaveClass('v2-inp-cupcard-body');
    fireEvent.click(corpo);
    expect(onOpenRace).toHaveBeenCalledWith('race-j3');
  });

  it('a próxima jornada sem prova: o toque abre-a no ecrã do Troféu, em Provas', () => {
    const cup = enrolledCup({ participations: [part('r-c3', { decision: 'nao_sei' })] });
    const { onOpenRace } = montar({ raceEvents: [], cup });
    const cartao = screen.getByTestId('race-card-cup');
    expect(cartao).toHaveTextContent('Ainda não sei');
    fireEvent.click(screen.getByTestId('race-card-cup-body'));
    expect(onOpenRace).not.toHaveBeenCalled();
    expect(useAppStore.getState().activeTab).toBe('provas');
    expect(useAppStore.getState().cupScreenRequest).toMatchObject({ roundId: 'r-c3', mode: 'calendario' });
  });

  it('sem mais jornadas pela frente: a linha di-lo e abre o Troféu sem modo', () => {
    const rounds = F.CASCAIS_ROUNDS.filter((r) => r.date);
    const cup = enrolledCup({ catalog: { [EDITION.id]: { ...CATALOG[EDITION.id], rounds } } });
    montar({ today: '2027-06-01', raceEvents: [], cup, onOpenAllRaces: vi.fn() });
    const linha = screen.getByTestId('race-card-cup-line');
    expect(linha).toHaveTextContent('Troféu de Cascais · sem mais jornadas esta época');
    fireEvent.click(linha);
    // Sem jornada, sem modo: o ecrã do Troféu decide (a lista pré-marcada
    // quando há jornadas por decidir, §4.3).
    expect(useAppStore.getState().cupScreenRequest).toMatchObject({ roundId: null, mode: null });
  });

  it('calendário por sair: a linha di-lo, com a prova que há', () => {
    const cup = enrolledCup({ catalog: { [EDITION.id]: { ...CATALOG[EDITION.id], rounds: [] } } });
    montar({ raceEvents: [MEIA], cup });
    expect(screen.getByTestId('race-card-cup-line')).toHaveTextContent('Troféu de Cascais · calendário por sair');
  });

  it('com a pista e a vista ainda a chegar: a linha diz "a ler o calendário…" e depois a jornada', async () => {
    clock.today = HOJE;
    localStorage.setItem(cupEnrolledHintKey(USER), '1');
    net.tables.cup_editions = { data: [EDITION], error: null };
    net.tables.cup_enrollments = { data: [ENROLLMENT], error: null };
    net.tables.cup_participations = { data: PARTICIPATIONS, error: null };
    net.tables.cup_rounds = { data: F.CASCAIS_ROUNDS, error: null };
    net.tables.cup_categories = { data: F.CASCAIS_CATEGORIES, error: null };
    net.tables.cup_teams = { data: F.CASCAIS_TEAMS, error: null };
    net.tables.cup_round_courses = { data: F.CASCAIS_COURSES, error: null };
    net.tables.cup_round_course_overrides = { data: F.CASCAIS_OVERRIDES, error: null };
    useAppStore.setState({ session: { user: { id: USER } }, profile: CUP_PROFILE, cup: CUP_EMPTY, raceEvents: [J3, MEIA], runs: [] });
    extras({ raceEvents: [J3, MEIA], runs: [], profile: CUP_PROFILE });
    expect(screen.getByTestId('race-card-cup-line')).toHaveTextContent('Troféu · a ler o calendário…');
    await waitFor(() => expect(screen.getByTestId('race-card-cup-line')).toHaveTextContent('J3 Corrida CCD Cascais'));
  });

  it('uma jornada que passou e está por registar conta como prova: a linha aponta para a próxima', () => {
    montar({ today: '2027-01-12', raceEvents: [J2, J3, J4] });
    expect(screen.queryByTestId('race-card-cup')).not.toBeInTheDocument();
    expect(screen.getByTestId('race-card-cup-line')).toHaveTextContent('J3 Corrida CCD Cascais');
  });

  it('o dia a seguir a uma jornada já registada: olha para a próxima jornada, não para trás', () => {
    const feita = { ...J2, status: 'concluida' };
    const run = { id: 'run-j2', race_id: 'race-j2', kind: 'competicao', date: '2027-01-10', distance_km: 8, duration_seconds: 2400, details: { official_time_seconds: 2400 } };
    montar({ today: '2027-01-11', raceEvents: [feita, J3, J4], runs: [run] });
    expect(screen.queryByTestId('race-card-completed')).not.toBeInTheDocument();
    expect(screen.getByTestId('race-card-cup')).toHaveTextContent('J3 · Corrida CCD Cascais');
  });

  it('no dia a seguir a uma principal, a linha do Troféu aparece dentro da prova concluída', () => {
    const meiaFeita = { ...MEIA, date: '2027-01-17', status: 'concluida' };
    const run = { id: 'run-meia', race_id: 'meia', kind: 'competicao', date: '2027-01-17', distance_km: 21.0975, duration_seconds: 6642, details: { official_time_seconds: 6642 } };
    montar({ raceEvents: [meiaFeita, J3, J4], runs: [run] });
    expect(screen.getByTestId('race-card-completed')).toContainElement(screen.getByTestId('race-card-cup-line'));
    expect(screen.getByTestId('race-card-cup-line')).toHaveTextContent('J3 Corrida CCD Cascais');
  });

  it('nunca mostra o dorsal', () => {
    montar();
    expect(document.body.textContent).not.toContain('4321');
  });
});
