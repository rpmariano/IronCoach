import React from 'react';
import { render, screen, fireEvent, within, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useAppStore } from '../../store';
import { todayISO, addDaysISO } from '../../lib/utils';
import { ToastProvider } from '../shared/ToastProvider';
import { interventionKey } from '@formulas/proactiveTriggers.ts';
import * as F from '@formulas/cup.fixtures.ts';
import { supabase } from '../../lib/supabase';
import { CUP_EMPTY } from '../../store/cupSlice';
import { setDesignV2 } from '../../utils/designV2';
import Home from './Home';

/* O Início chama pela Carol quando o plano precisa de um ajuste
   (specs/plano-de-prova.md, "O plano tem de saber da prova"): a deteção é
   de utils/planDivergence.js — aqui testa-se só o que o Início faz com ela,
   que é a prioridade entre assuntos e o que leva ao chat.

   Desde 2026-09-13 os avisos vivem no botão flutuante e na janela dos
   insights. Desde o lote 2 (2026-12-07) o Início é só o v2 (HomeV2): os
   testes do cartão da Carol e da ordem dos cartões da v1 saíram com ela. */

// Os testes correm com a v2 ligada, como a app (utils/designV2.js).
beforeEach(() => act(() => setDesignV2(true)));
afterEach(() => act(() => setDesignV2(false)));

const today = todayISO();
const tomorrow = addDaysISO(today, 1);

const baseState = {
  profile: { id: 'user-1', display_name: 'Rui' },
  meals: [{ id: 'm1', date: today }],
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
  // As impressões lidas do servidor (ação 5.1): vazias, como num primeiro acesso.
  impressionShown: new Set(),
  impressionDismissed: new Set(),
};

const renderHome = () => render(
  <ToastProvider>
    <Home />
  </ToastProvider>,
);

const alertCount = () => {
  const button = screen.queryByTestId('coach-insight-button');
  return button ? Number(button.getAttribute('data-alerts')) : 0;
};

const openAlerts = () => fireEvent.click(screen.getByTestId('coach-insight-button'));

describe('Home — os avisos da Carol no botão flutuante', () => {
  let setCoachIntent;
  let setActiveTab;

  beforeEach(() => {
    window.localStorage.clear();
    setCoachIntent = vi.fn();
    setActiveTab = vi.fn();
    useAppStore.setState({
      ...baseState,
      setCoachIntent,
      setActiveTab,
      loadDailySummary: vi.fn().mockResolvedValue(null),
    });
  });

  // Uma prova amanhã, dentro de um plano aceite que não a tem como item: é
  // a divergência mais simples de todas.
  const comDivergencia = () => useAppStore.setState({
    raceEvents: [{ id: 'r1', date: tomorrow, name: 'Corrida do Tejo', status: 'agendada', distance_km: 10 }],
    coachPlans: [{ id: 'p1', status: 'aceite', period_start: today, period_end: addDaysISO(today, 7) }],
    coachPlanItems: [{ id: 'i1', plan_id: 'p1', planned_date: tomorrow, kind: 'corrida', training_type: 'longo', status: 'pendente' }],
  });

  it('sem divergência, a Carol não chama por nada', () => {
    renderHome();
    expect(alertCount()).toBe(0);
  });

  it('com divergência, o botão flutuante conta o aviso e a janela diz os motivos', () => {
    comDivergencia();
    renderHome();
    expect(alertCount()).toBe(1);

    openAlerts();
    const aviso = screen.getByTestId('carol-alert-plano');
    expect(aviso).toHaveTextContent('O plano precisa de um ajuste');
    expect(aviso).toHaveTextContent(/Corrida do Tejo \(.+\) não está no plano\./);
    expect(aviso).not.toHaveTextContent(/A Corrida do Tejo/);
  });

  it('"Falar com a Carol" entra no "Adaptar plano" com os motivos e a assinatura', () => {
    comDivergencia();
    renderHome();
    openAlerts();
    fireEvent.click(screen.getByTestId('carol-alert-talk-plano'));

    expect(setCoachIntent).toHaveBeenCalledTimes(1);
    const intent = setCoachIntent.mock.calls[0][0];
    expect(intent.kind).toBe('adapt_plan');
    // Duas queixas de uma vez: a prova não está lá, e o que lá está é um
    // treino longo no dia dela.
    expect(intent.divergence).toHaveLength(2);
    expect(intent.divergence[0]).toMatch(/^Corrida do Tejo \(.+\) não está no plano\.$/);
    expect(intent.divergence[1]).toMatch(/: no dia da prova o plano ainda tem uma rodagem longa\.$/);
    expect(intent.signature).toContain('p1|');
    expect(setActiveTab).toHaveBeenCalledWith('coach');
  });

  it('uma divergência já tratada não volta a chamar', () => {
    comDivergencia();
    const { unmount } = renderHome();
    openAlerts();
    fireEvent.click(screen.getByTestId('carol-alert-talk-plano'));
    const { signature } = setCoachIntent.mock.calls[0][0];
    // É o Coach que marca, ao receber resposta — aqui simula-se esse efeito.
    window.localStorage.setItem('ironcoach:plano-ajuste:user-1', signature);
    unmount();

    renderHome();
    expect(alertCount()).toBe(0);
  });

  it('uma intervenção pendente pesa mais do que o ajuste do plano, e pode dispensar-se', () => {
    comDivergencia();
    useAppStore.setState({ profile: { id: 'user-1', coach_intervention_status: 'needed', coach_intervention_reason: 'carga a subir' } });
    renderHome();
    expect(alertCount()).toBe(1);

    openAlerts();
    // Na voz dela e a dizer o assunto, sem o motivo técnico (2026-09-23).
    const aviso = screen.getByTestId('carol-alert-assuntos');
    expect(aviso).toHaveTextContent('Preciso de falar contigo');
    expect(aviso).toHaveTextContent('Há um registo teu que quero ver contigo.');
    expect(aviso).not.toHaveTextContent('carga a subir');
    // Na voz dela: nem o título nem a mensagem dizem "Carol" (2026-09-23).
    // O nome fica só no botão, que desde 2026-09-27 é o mesmo em todos os
    // avisos ("Falar com a Carol").
    const semBotoes = [...aviso.querySelectorAll('span, p')].map((n) => n.textContent).join(' ');
    expect(semBotoes).toContain('Preciso de falar contigo');
    expect(semBotoes).not.toMatch(/Carol/);
    expect(screen.queryByTestId('carol-alert-plano')).not.toBeInTheDocument();
    expect(screen.getByTestId('carol-alert-dismiss-assuntos')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('carol-alert-talk-assuntos'));
    expect(setCoachIntent).toHaveBeenCalledWith({ kind: 'proactive_intervention', reason: 'carga a subir' });
  });

  // Ação P.11: um bloco sem prova que acaba depois de amanhã, sem outro a seguir.
  const comFimDeBloco = () => useAppStore.setState({
    coachPlans: [{ id: 'b1', status: 'aceite', period_start: addDaysISO(today, -27), period_end: addDaysISO(today, 2) }],
    coachPlanItems: [{ id: 'i1', plan_id: 'b1', planned_date: tomorrow, kind: 'corrida', training_type: 'rodagem', status: 'pendente' }],
  });

  it('o bloco a acabar: o aviso na voz dela, e "Falar com a Carol" pede a conversa com o candidato do chat', () => {
    comFimDeBloco();
    renderHome();
    expect(alertCount()).toBe(1);

    openAlerts();
    const aviso = screen.getByTestId('carol-alert-fim-bloco');
    expect(aviso).toHaveTextContent('O bloco está a acabar');
    expect(aviso).toHaveTextContent('O teu bloco de treino acaba daqui a 2 dias e não há outro a seguir. Quero preparar o próximo contigo.');

    fireEvent.click(screen.getByTestId('carol-alert-talk-fim-bloco'));
    expect(setCoachIntent).toHaveBeenCalledWith({
      kind: 'proactive_moment',
      candidate: expect.objectContaining({ trigger: 'block_end', key: 'block_end:b1' }),
    });
    expect(setActiveTab).toHaveBeenCalledWith('coach');
  });

  it('o bloco a acabar dispensa-se, com a chave do candidato para os outros dispositivos', () => {
    comFimDeBloco();
    const logImpressionDismissed = vi.fn();
    useAppStore.setState({ logImpressionDismissed });
    renderHome();
    openAlerts();
    fireEvent.click(screen.getByTestId('carol-alert-dismiss-fim-bloco'));
    expect(logImpressionDismissed).toHaveBeenCalledWith({ kind: 'alert', key: 'block_end:b1', title: 'O bloco está a acabar' });
    expect(alertCount()).toBe(0);
  });

  it('abrir os avisos regista também a chave do momento no servidor, para o tick não o notificar hoje (P.10)', () => {
    comFimDeBloco();
    const logImpression = vi.fn();
    useAppStore.setState({ logImpression });
    renderHome();
    openAlerts();
    expect(logImpression).toHaveBeenCalledWith({ kind: 'alert', key: 'fim-bloco', title: 'O bloco está a acabar' });
    expect(logImpression).toHaveBeenCalledWith({ kind: 'alert', key: 'block_end:b1', title: 'O bloco está a acabar' });
  });

  it('um assunto por resolver regista a chave da intervenção, a mesma do servidor (P.10)', () => {
    const logImpression = vi.fn();
    useAppStore.setState({ logImpression, profile: { id: 'user-1', coach_intervention_status: 'needed', coach_intervention_reason: 'carga a subir' } });
    renderHome();
    openAlerts();
    expect(logImpression).toHaveBeenCalledWith({ kind: 'alert', key: interventionKey('carga a subir'), title: 'Preciso de falar contigo' });
  });

  it('dispensado noutro dispositivo, o bloco a acabar não aparece', () => {
    comFimDeBloco();
    useAppStore.setState({ impressionDismissed: new Set(['alert:block_end:b1']) });
    renderHome();
    expect(alertCount()).toBe(0);
  });

  /* Revisão de 2026-09-26 (backlog, Home.jsx:227): "está marcada como
     principal" tinha género (uma prova masculina, "o Trail...", não
     concordava) e não tinha número (duas provas A no mesmo bloco pediam
     "estão"). "principal"/"principais" não tem género, só número. */
  it('duas provas principais no mesmo bloco: o aviso concorda em número e não flexiona "marcada" em género', () => {
    useAppStore.setState({
      coachPlans: [{ id: 'p1', race_id: 'alvo1', status: 'aceite', period_start: today, period_end: addDaysISO(today, 30) }],
      raceEvents: [
        { id: 'alvo1', name: 'Meia de Lisboa', date: addDaysISO(today, 20), status: 'agendada' },
        { id: 'c1', name: 'Trail do Sico', date: addDaysISO(today, 5), status: 'agendada' },
        { id: 'c2', name: 'Meia da Amadora', date: addDaysISO(today, 10), status: 'agendada' },
      ],
    });
    renderHome();
    expect(alertCount()).toBe(1);

    openAlerts();
    const aviso = screen.getByTestId('carol-alert-conflito-provas');
    expect(aviso).toHaveTextContent(/Trail do Sico \(.+\), Meia da Amadora \(.+\) estão como principais a meio do plano para Meia de Lisboa \(.+\)\./);
    expect(aviso).not.toHaveTextContent(/marcad[oa]s?/);
  });

  /* Não se dispensa: a decisão é do atleta, mas tem de ser tomada. O único
     botão do cartão é "Falar com a Carol" — nem "Dispensar", nem "Agora
     não", nem outro que apareça com outro nome. */
  it('o conflito de provas não se dispensa: o cartão só tem "Falar com a Carol"', () => {
    useAppStore.setState({
      coachPlans: [{ id: 'p1', race_id: 'alvo1', status: 'aceite', period_start: today, period_end: addDaysISO(today, 30) }],
      raceEvents: [
        { id: 'alvo1', name: 'Meia de Lisboa', date: addDaysISO(today, 20), status: 'agendada' },
        { id: 'c1', name: 'Trail do Sico', date: addDaysISO(today, 5), status: 'agendada' },
      ],
    });
    renderHome();
    openAlerts();
    const aviso = screen.getByTestId('carol-alert-conflito-provas');
    const botoes = within(aviso).getAllByRole('button');
    expect(botoes).toHaveLength(1);
    expect(botoes[0]).toHaveAccessibleName('Falar com a Carol');
  });

  it('uma só prova principal em conflito, sem a prova-alvo na agenda: singular e "plano atual"', () => {
    useAppStore.setState({
      coachPlans: [{ id: 'p2', race_id: 'nao-agendada', status: 'aceite', period_start: today, period_end: addDaysISO(today, 20) }],
      raceEvents: [{ id: 'c1', name: 'Trail do Sico', date: addDaysISO(today, 5), status: 'agendada' }],
    });
    renderHome();
    openAlerts();
    const aviso = screen.getByTestId('carol-alert-conflito-provas');
    expect(aviso).toHaveTextContent(/Trail do Sico \(.+\) está como principal a meio do plano atual\./);
    expect(aviso).not.toHaveTextContent(/marcad[oa]s?/);
  });

  /* Revisão de 2026-09-26 (backlog, Home.jsx:255): "Correste a ${nome}"
     tinha preposição de género — uma prova masculina ("o Trail...") pedia
     "correste o". */
  it('o balanço da prova não usa preposição de género com o nome', () => {
    const raceDate = addDaysISO(today, -2);
    useAppStore.setState({
      raceEvents: [{ id: 'r1', name: 'Trail do Almonda', date: raceDate, status: 'concluida', race_type: 'trail', distance_km: 21 }],
      runs: [{ id: 'run-race', race_id: 'r1', kind: 'competicao', date: raceDate, distance_km: 21, duration_seconds: 7200, details: { official_time_seconds: 7200 } }],
    });
    renderHome();
    expect(alertCount()).toBe(1);

    openAlerts();
    const aviso = screen.getByTestId('carol-alert-balanco');
    expect(aviso).toHaveTextContent('Trail do Almonda: quero fazer o balanço contigo.');
    expect(aviso).not.toHaveTextContent(/Correste [ao] /);
  });

  it('o balanço da prova, sem nome guardado, fala em "A prova"', () => {
    const raceDate = addDaysISO(today, -2);
    useAppStore.setState({
      raceEvents: [{ id: 'r1', name: '', date: raceDate, status: 'concluida', race_type: 'trail', distance_km: 21 }],
      runs: [{ id: 'run-race', race_id: 'r1', kind: 'competicao', date: raceDate, distance_km: 21, duration_seconds: 7200, details: { official_time_seconds: 7200 } }],
    });
    renderHome();
    openAlerts();
    const aviso = screen.getByTestId('carol-alert-balanco');
    expect(aviso).toHaveTextContent('A prova: quero fazer o balanço contigo.');
  });
});

/* As refeições sugeridas do plano de hoje: na v1 viviam no "Como estou"; no
   Início v2 abrem-se em "Nutrição de hoje", na mesma folha (MealSheet). */
describe('Home — as refeições sugeridas de hoje', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useAppStore.setState({
      ...baseState,
      setCoachIntent: vi.fn(),
      setActiveTab: vi.fn(),
      loadDailySummary: vi.fn().mockResolvedValue(null),
    });
  });

  /* 19.ª crítica, P1: «Ver as refeições de hoje» abria a sugestão («Sem sugestão para este dia», com
     refeições registadas). Agora leva ao Calendário de hoje; a sugestão tem a sua entrada. */
  it('«Ver as refeições de hoje» leva às refeições registadas, no Calendário de hoje', async () => {
    const setActiveTab = vi.fn();
    useAppStore.setState({
      setActiveTab,
      pendingCalendarDate: null,
      profile: { id: 'user-1', display_name: 'Rui', calorie_goal: 2400, protein_goal: 160 },
      meals: [{ id: 'm1', date: today, meal_type: 'pequeno-almoco', meal_items: [{ name: 'Pão', calories: 520 }] }],
    });
    renderHome();
    fireEvent.click(await screen.findByTestId('home-v2-meals', {}, { timeout: 15000 }));
    expect(setActiveTab).toHaveBeenCalledWith('calendario');
    expect(useAppStore.getState().pendingCalendarDate).toBe(today);
    expect(screen.queryByTestId('meal-sheet')).toBeNull();
    // Sem sugestão no plano, não há entrada para ela.
    expect(screen.queryByTestId('home-v2-meal-suggestion')).toBeNull();
  });

  it('«Sugestão da Carol para hoje» abre a folha com as refeições sugeridas do plano', async () => {
    useAppStore.setState({
      // Com uma refeição com kcal: sem nenhuma, a nutrição de hoje é o painel vazio.
      profile: { id: 'user-1', display_name: 'Rui', calorie_goal: 2400, protein_goal: 160 },
      meals: [{ id: 'm1', date: today, meal_type: 'almoco', meal_items: [{ name: 'Arroz', calories: 400 }] }],
      coachPlans: [{ id: 'p1', status: 'aceite', period_start: today, period_end: addDaysISO(today, 6) }],
      coachPlanItems: [{
        id: 'i1', plan_id: 'p1', planned_date: today, kind: 'corrida', training_type: 'longo', target_distance_km: 12, status: 'pendente',
        meal_macros: { kcal: 2300, items: [{ tipo: 'almoco', texto: 'Atum com grão-de-bico' }] },
      }],
    });
    renderHome();
    fireEvent.click(await screen.findByTestId('home-v2-meal-suggestion', {}, { timeout: 15000 }));
    expect(screen.getByTestId('meal-sheet')).toHaveTextContent('Atum com grão-de-bico');
  });
});

/* Os atalhos de registo do primeiro dia passam pelo setActiveTab, que pode
   ser recusado por um navGuard (um formulário sujo noutro ecrã). A recusa
   tem de travar também o setOpenCreationMode — senão abria-se o registo
   por cima de uma navegação que não aconteceu, o efeito secundário que o
   contrato do store proíbe. Mesmo contrato de openRaceRun e do "+" do
   Layout (achado do grafo, 2026-09-17). */
describe('Home — os atalhos de registo respeitam a recusa do navGuard', () => {
  let setActiveTab;
  let setOpenCreationMode;

  const primeiroDia = () => {
    window.localStorage.clear();
    setActiveTab = vi.fn();
    setOpenCreationMode = vi.fn();
    useAppStore.setState({
      ...baseState,
      meals: [],
      setActiveTab,
      setOpenCreationMode,
      setCoachIntent: vi.fn(),
      loadDailySummary: vi.fn().mockResolvedValue(null),
    });
  };

  it('com o separador recusado, não abre o registo de corrida', () => {
    primeiroDia();
    setActiveTab.mockReturnValue(false);
    renderHome();
    fireEvent.click(screen.getByText(/Já correste( hoje)?\?/));
    expect(setActiveTab).toHaveBeenCalledWith('corrida');
    expect(setOpenCreationMode).not.toHaveBeenCalled();
  });

  it('com o separador aceite, abre o registo de corrida', () => {
    primeiroDia();
    setActiveTab.mockReturnValue(true);
    renderHome();
    fireEvent.click(screen.getByText(/Já correste( hoje)?\?/));
    expect(setActiveTab).toHaveBeenCalledWith('corrida');
    expect(setOpenCreationMode).toHaveBeenCalledWith('run');
  });
});

/* Arranque com dados ainda a chegar depois do prazo (dataPending, ver
   loadInitialData): as listas vazias não querem dizer "primeiro dia". */
describe('Home — dados ainda a chegar', () => {
  const vazio = (dataPending) => {
    window.localStorage.clear();
    useAppStore.setState({
      ...baseState,
      meals: [],
      dataPending,
      setActiveTab: vi.fn(),
      setOpenCreationMode: vi.fn(),
      setCoachIntent: vi.fn(),
      loadDailySummary: vi.fn().mockResolvedValue(null),
    });
  };

  it('com dados pendentes não mostra o primeiro dia', () => {
    vazio(true);
    renderHome();
    expect(screen.queryByText(/Já correste( hoje)?\?/)).toBeNull();
  });

  it('com tudo carregado e sem registos, mostra-o', () => {
    vazio(false);
    renderHome();
    expect(screen.getByText(/Já correste( hoje)?\?/)).toBeTruthy();
  });
});

/* O mapa da época (specs/trofeu.md §5, Fase 2; utils/cupMap.js). A regra
   inegociável é a da persona I: sem inscrição, o Início fica exatamente como
   era — nenhum aviso novo, os mesmos avisos de sempre, nenhuma leitura
   cup_*. Inscrito, o aviso entra abaixo do conflito de principais e da
   divergência do plano (revisão da Fase 2: o turno do mapa não leva os
   motivos da divergência, e à frente dela escondia-os). */
describe('Home — o mapa da época', () => {
  let setCoachIntent;
  let setActiveTab;
  let loadCup;
  let fromSpy;

  const ED = { ...F.CASCAIS_34_ABERTA, competition: F.CASCAIS_COMPETITION };
  const rounds = () => [
    { id: 'r-h1', edition_id: ED.id, round_no: 1, name: 'Padroeira', date: addDaysISO(today, 10), date_status: 'confirmada', terrain: 'estrada' },
    { id: 'r-h2', edition_id: ED.id, round_no: 2, name: 'Corta-mato', date: addDaysISO(today, 24), date_status: 'confirmada', terrain: 'corta_mato' },
  ];
  const inscrito = (over = {}) => useAppStore.setState({ cup: {
    ...CUP_EMPTY, status: 'ready', userId: 'user-1',
    editions: [ED],
    enrollments: [{ id: 'enr1', user_id: 'user-1', edition_id: ED.id, team_id: null, team_other: null, season_goal: 'participar', status: 'ativa' }],
    catalog: { [ED.id]: { status: 'ready', rounds: rounds(), courses: [], overrides: [], categories: [], teams: [] } },
    ...over,
  } });
  const MENSAGEM = 'Troféu de Cascais: já há datas no calendário. Quero ver contigo o papel de cada jornada ao lado das tuas provas principais.';

  const comDivergencia = () => useAppStore.setState({
    raceEvents: [{ id: 'r1', date: tomorrow, name: 'Corrida do Tejo', status: 'agendada', distance_km: 10 }],
    coachPlans: [{ id: 'p1', status: 'aceite', period_start: today, period_end: addDaysISO(today, 7) }],
    coachPlanItems: [{ id: 'i1', plan_id: 'p1', planned_date: tomorrow, kind: 'corrida', training_type: 'longo', status: 'pendente' }],
  });

  const cupReads = () => fromSpy.mock.calls.map(([t]) => t).filter((t) => String(t).startsWith('cup_'));

  beforeEach(() => {
    window.localStorage.clear();
    setCoachIntent = vi.fn();
    setActiveTab = vi.fn();
    loadCup = vi.fn().mockResolvedValue(null);
    fromSpy = vi.spyOn(supabase, 'from');
    useAppStore.setState({
      ...baseState,
      session: null,
      cup: CUP_EMPTY,
      loadCup,
      setCoachIntent,
      setActiveTab,
      loadDailySummary: vi.fn().mockResolvedValue(null),
    });
  });

  afterEach(() => fromSpy.mockRestore());

  it('persona I (sem inscrição): nenhum aviso novo e nenhuma leitura cup_*', () => {
    renderHome();
    expect(alertCount()).toBe(0);
    expect(screen.queryByTestId('carol-alert-mapa-epoca')).not.toBeInTheDocument();
    expect(loadCup).not.toHaveBeenCalled();
    expect(cupReads()).toEqual([]);
  });

  it('persona I com uma divergência: exatamente o aviso de sempre', () => {
    comDivergencia();
    renderHome();
    expect(alertCount()).toBe(1);
    openAlerts();
    expect(screen.getByTestId('carol-alert-plano')).toBeInTheDocument();
    expect(screen.queryByTestId('carol-alert-mapa-epoca')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('carol-alert-talk-plano'));
    expect(setCoachIntent.mock.calls[0][0].kind).toBe('adapt_plan');
    expect(loadCup).not.toHaveBeenCalled();
    expect(cupReads()).toEqual([]);
  });

  it('inscrito com calendário: o aviso com o texto exato, e "Falar com a Carol" pede o turno do mapa', () => {
    inscrito();
    renderHome();
    expect(alertCount()).toBe(1);
    openAlerts();
    const aviso = screen.getByTestId('carol-alert-mapa-epoca');
    expect(aviso).toHaveTextContent('O mapa da época');
    expect(aviso).toHaveTextContent(MENSAGEM);
    // Nem pontos, nem clube, nem outros atletas no aviso.
    expect(aviso.textContent).not.toMatch(/pontos|equipa|atletas|dorsal/i);

    fireEvent.click(screen.getByTestId('carol-alert-talk-mapa-epoca'));
    expect(setCoachIntent).toHaveBeenCalledWith({ kind: 'cup_map', signature: expect.stringMatching(new RegExp(`^cup_map:${ED.id}:[0-9a-z]+$`)), first: true });
    expect(setActiveTab).toHaveBeenCalledWith('coach');
    // A competição já estava em memória: nada se leu.
    expect(cupReads()).toEqual([]);
  });

  it('fica atrás da divergência do plano; tratada ela, o mapa aparece', () => {
    inscrito();
    comDivergencia();
    const { unmount } = renderHome();
    expect(alertCount()).toBe(1);
    openAlerts();
    expect(screen.getByTestId('carol-alert-plano')).toBeInTheDocument();
    expect(screen.queryByTestId('carol-alert-mapa-epoca')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('carol-alert-talk-plano'));
    const { kind, signature } = setCoachIntent.mock.calls[0][0];
    expect(kind).toBe('adapt_plan');
    unmount();

    // O Coach marca a divergência ao receber a resposta — simula-se aqui.
    window.localStorage.setItem('ironcoach:plano-ajuste:user-1', signature);
    renderHome();
    openAlerts();
    expect(screen.getByTestId('carol-alert-mapa-epoca')).toBeInTheDocument();
    expect(screen.queryByTestId('carol-alert-plano')).not.toBeInTheDocument();
  });

  /* O caso da revisão: intervalos na véspera da Meia (principal) de um
     inscrito com o mapa da inscrição por tratar. O aviso da véspera não pode
     ficar escondido atrás do mapa, nem o toque genérico ir parar ao mapa. */
  it('o trabalho forte na véspera de uma principal passa à frente do mapa', () => {
    inscrito();
    const meia = addDaysISO(today, 3);
    useAppStore.setState({
      raceEvents: [{ id: 'r-meia', date: meia, name: 'Meia do Tejo', status: 'agendada', distance_km: 21.1, race_priority: 'a' }],
      coachPlans: [{ id: 'p1', status: 'aceite', race_id: 'r-meia', period_start: today, period_end: meia }],
      coachPlanItems: [
        { id: 'i1', plan_id: 'p1', planned_date: addDaysISO(meia, -1), kind: 'corrida', training_type: 'intervalos', status: 'pendente' },
        { id: 'i2', plan_id: 'p1', planned_date: meia, kind: 'corrida', training_type: 'prova', status: 'pendente' },
      ],
    });
    renderHome();
    expect(alertCount()).toBe(1);
    openAlerts();
    const aviso = screen.getByTestId('carol-alert-plano');
    expect(aviso).toHaveTextContent(/Meia do Tejo.*véspera da prova/);
    expect(screen.queryByTestId('carol-alert-mapa-epoca')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('carol-alert-talk-plano'));
    expect(setCoachIntent.mock.calls[0][0]).toMatchObject({ kind: 'adapt_plan' });
    expect(setCoachIntent.mock.calls[0][0].divergence.join(' ')).toMatch(/véspera da prova/);
  });

  it('fica abaixo do conflito de principais e de um assunto por resolver', () => {
    inscrito();
    useAppStore.setState({
      coachPlans: [{ id: 'p1', status: 'aceite', race_id: 'r-obj', period_start: today, period_end: addDaysISO(today, 30) }],
      raceEvents: [
        { id: 'r-obj', name: 'Maratona do Porto', date: addDaysISO(today, 30), status: 'agendada', race_priority: 'a' },
        { id: 'r-int', name: 'São Silvestre', date: addDaysISO(today, 12), status: 'agendada', race_priority: 'a' },
      ],
      coachPlanItems: [],
    });
    const { unmount } = renderHome();
    openAlerts();
    expect(screen.getByTestId('carol-alert-conflito-provas')).toBeInTheDocument();
    expect(screen.queryByTestId('carol-alert-mapa-epoca')).not.toBeInTheDocument();
    unmount();

    useAppStore.setState({ coachPlans: [], raceEvents: [], profile: { id: 'user-1', coach_intervention_status: 'needed', coach_intervention_reason: 'carga a subir' } });
    renderHome();
    openAlerts();
    expect(screen.getByTestId('carol-alert-assuntos')).toBeInTheDocument();
    expect(screen.queryByTestId('carol-alert-mapa-epoca')).not.toBeInTheDocument();
  });

  it('dispensar cala-o aqui e regista a dispensa para os outros dispositivos', () => {
    inscrito();
    const logImpressionDismissed = vi.fn();
    useAppStore.setState({ logImpressionDismissed });
    renderHome();
    openAlerts();
    fireEvent.click(screen.getByTestId('carol-alert-dismiss-mapa-epoca'));
    expect(logImpressionDismissed).toHaveBeenCalledWith({ kind: 'alert', key: expect.stringMatching(/^cup_map:/), title: 'O mapa da época' });
    expect(alertCount()).toBe(0);
  });

  it('já conversado noutro dispositivo (impressão moment): não aparece', () => {
    inscrito();
    const { unmount } = renderHome();
    openAlerts();
    fireEvent.click(screen.getByTestId('carol-alert-talk-mapa-epoca'));
    const { signature } = setCoachIntent.mock.calls[0][0];
    unmount();

    useAppStore.setState({ impressionShown: new Set([`moment:${signature}`]) });
    renderHome();
    expect(alertCount()).toBe(0);
  });

  it('inscrito com o calendário todo decidido e o mapa da inscrição já tido: nada', () => {
    inscrito({ participations: [
      { id: 'p1', enrollment_id: 'enr1', round_id: 'r-h1', decision: 'vou', intent: 'controlar' },
      { id: 'p2', enrollment_id: 'enr1', round_id: 'r-h2', decision: 'nao_vou' },
    ] });
    window.localStorage.setItem('ironcoach:mapa-epoca:user-1', JSON.stringify([`cup_map:${ED.id}:0`]));
    renderHome();
    expect(alertCount()).toBe(0);
  });
});
