import React from 'react';
import { render, screen, fireEvent, cleanup, act, waitFor, configure } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useAppStore, __emptyDataForTests } from '../../store';
import { setDesignV2 } from '../../utils/designV2';
import { addDaysISO, todayISO, lisbonTodayISO } from '../../lib/utils';
import { stopStrayRequests } from '../../test/noStrayRequests';
import { requestRaceBalance } from '../../utils/raceBalance';
import { sameAccount } from '../../utils/accountScope';
import { ToastProvider } from './ToastProvider';
import Coach from '../Coach/Coach';
import GymRegistration from '../Gym/GymRegistration';
import MealRegistration from '../Nutrition/MealRegistration';
import BodyRegistration from '../Body/BodyRegistration';
import RunRegistration from '../Run/RunRegistration';
import Perfil from '../Perfil/Perfil';
import AspetoSection from '../Perfil/AspetoSection';
import CupEnrollmentScreen from '../Run/CupEnrollmentScreen';
import CarolInterventionActions from './CarolInterventionActions';
import PantryFoodSheet from '../Pantry/PantryFoodSheet';
import Onboarding from '../Onboarding/Onboarding';
import useCarolNotices from '../BI/useCarolNotices';
import * as F from '@formulas/cup.fixtures.ts';
import { requestAccountDeletion, cancelAccountDeletion } from '../../utils/accountDeletion';

/* O que um pedido longo traz é de quem o pediu (revisão de 5502beaf). A pergunta, sai, e B entra sem recarregar:
   a resposta, a falha ou a gravação de A não podem aparecer em B. */
configure({ defaultIgnore: 'script, style, [role="log"] *' });
const db = vi.hoisted(() => ({ invoke: null, rows: {}, calls: [], espera: null }));
vi.mock('../../lib/supabase', () => {
  const chain = (table) => {
    const res = () => ({ data: db.rows[table] ?? [], error: null });
    const q = new Proxy({}, { get: (_t, k) => (k === 'then' ? (r, j) => Promise.resolve(db.espera).then(res).then(r, j)
      : ['single', 'maybeSingle'].includes(k) ? async () => { await db.espera; return { data: [res().data].flat()[0] ?? null, error: null }; }
        : () => { db.calls.push(`${table}.${String(k)}`); return q; }) });
    return q;
  };
  return {
    supabase: {
      auth: { getSession: async () => ({ data: { session: null } }) },
      rpc: async () => { await db.espera; return { data: [], error: null }; },
      storage: { from: () => ({ createSignedUrls: async () => ({ data: [], error: null }) }) },
      from: chain,
    },
    invokeEdgeFunctionWithTimeout: (...a) => db.invoke(...a),
    logAppEvent: () => {},
  };
});
stopStrayRequests();

const real = useAppStore.getState();
const conta = (id) => ({ profile: { id, display_name: id }, session: { user: { id } } });
let pedidos;
beforeEach(() => {
  localStorage.clear();
  Element.prototype.scrollIntoView = () => {};
  db.rows = {}; db.calls = []; db.espera = null;
  pedidos = [];
  db.invoke = vi.fn((nome) => new Promise((resolve) => { pedidos.push({ nome, resolve }); }));
  useAppStore.setState({
    ...__emptyDataForTests, ...conta('conta-a'), coachNotes: [], editingRaceId: null, runRacePrefill: null, racePrefill: null, planItemPrefill: null, openCreationMode: null,
    registerDay: null, navGuard: null, activeTab: 'coach', dataPending: false,
    loadInitialData: vi.fn(async () => {}), reloadCoachPlans: vi.fn(async () => []), reloadCoachGoalProposals: vi.fn(async () => []), reloadCoachNotes: vi.fn(async () => []),
  });
  act(() => setDesignV2(true));
});
afterEach(() => {
  cleanup();
  act(() => setDesignV2(false));
  vi.useRealTimers();
  useAppStore.setState({ loadInitialData: real.loadInitialData, reloadCoachPlans: real.reloadCoachPlans, reloadCoachGoalProposals: real.reloadCoachGoalProposals, reloadCoachNotes: real.reloadCoachNotes });
});

const monta = (ui) => render(<ToastProvider>{ui}</ToastProvider>);
const enviaDeA = async (ecra) => {
  fireEvent.change(screen.getByPlaceholderText('Escreve a tua pergunta...'), { target: { value: 'Pergunta da conta A' } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Enviar pergunta à Carol/i })); });
  expect(pedidos.map((p) => p.nome)).toEqual(['coach-chat']);
  return ecra;
};
/** A sai (o ecrã desmonta, como no App) e B entra. */
const entraB = async (ecra) => {
  ecra.unmount();
  await act(async () => { useAppStore.getState().setSession(null); });
  act(() => { useAppStore.setState({ ...conta('conta-b'), coachMessages: [{ id: 'b1', role: 'assistant', content: 'Olá, B.' }] }); });
};
const deixaCorrer = () => act(async () => { for (let i = 0; i < 20; i += 1) await Promise.resolve(); });

describe('a pergunta de A não acaba na conversa de B', () => {
  const RESPOSTAS = [
    ['a resposta', { data: { model_message: { id: 'm1', content: 'Resposta para A' }, suggestions: ['Sugestão de A'] }, error: null }],
    ['a falha, com o «Reenviar» da pergunta dele', { data: null, error: 'non-2xx' }],
    ['a frase da quota', { data: null, error: 'quota', isQuota: true, serverText: 'Já falámos muito hoje.' }],
    ['a conta com o pedido para apagar', { data: null, error: 'x', isDeletionPending: true }],
    ['a proposta de plano e de metas', { data: { model_message: { id: 'm1', content: 'Plano para A' }, plan_proposed: true, goal_proposed: true }, error: null }],
  ];
  it.each(RESPOSTAS)('%s', async (_n, resposta) => {
    const ecra = await enviaDeA(monta(<Coach />));
    await entraB(ecra);
    const escreveu = vi.fn();
    const larga = useAppStore.subscribe(escreveu);
    pedidos[0].resolve(resposta);
    await deixaCorrer();
    larga();
    expect(escreveu).not.toHaveBeenCalled();
    expect(useAppStore.getState().reloadCoachPlans).not.toHaveBeenCalled();
    expect(useAppStore.getState().coachMessages.map((m) => m.content)).toEqual(['Olá, B.']);
  });
  it.each([['timeout', { isTimeout: true }], ['a Carol ocupada (409), sem reenviar a pergunta na conta de B', { isBusy: true }]])('a espera depois de %s', async (_n, erro) => {
    vi.useFakeTimers();
    db.rows.coach_messages = [{ id: 'm9', role: 'model', content: 'Resposta tardia para A' }];
    const ecra = await enviaDeA(monta(<Coach />));
    await act(async () => { pedidos[0].resolve({ data: null, error: 'x', ...erro }); await Promise.resolve(); });
    await entraB(ecra);
    await act(async () => { await vi.advanceTimersByTimeAsync(20000); });
    expect(useAppStore.getState().coachMessages.map((m) => m.content)).toEqual(['Olá, B.']);
    expect(pedidos).toHaveLength(1);
  });
  it('na mesma conta, a resposta chega depois de sair do separador', async () => {
    const ecra = await enviaDeA(monta(<Coach />));
    ecra.unmount();
    pedidos[0].resolve({ data: { model_message: { id: 'm1', content: 'Resposta para A' } }, error: null });
    await deixaCorrer();
    expect(useAppStore.getState().coachMessages.map((m) => m.content)).toEqual(['Pergunta da conta A', 'Resposta para A']);
    expect(useAppStore.getState().coachLoading).toBe(false);
  });
});

describe('sair da conta', () => {
  it('limpa a conversa, os registos e o que estava a meio', () => {
    useAppStore.setState({ coachMessages: [{ id: '1', role: 'user', content: 'de A' }], runs: [{ id: 'r' }], coachSuggestions: ['x'], coachLoading: true, coachIntent: { text: 'x' }, coachNotes: [{ id: 'n' }] });
    act(() => { useAppStore.getState().setSession(null); });
    expect(useAppStore.getState()).toMatchObject({ profile: null, coachMessages: [], runs: [], coachSuggestions: [], coachLoading: false, coachIntent: null, coachNotes: [] });
  });
  it('um carregamento pedido por A depois de B entrar não apaga o que B tem', async () => {
    useAppStore.setState({ ...conta('conta-b'), loadInitialData: real.loadInitialData, runs: [{ id: 'de-b' }] });
    await act(async () => { await useAppStore.getState().loadInitialData('conta-a'); });
    expect(useAppStore.getState().runs).toEqual([{ id: 'de-b' }]);
    expect(db.calls).toEqual([]);
  });
});

describe('os outros pedidos longos', () => {
  const troca = () => act(() => { useAppStore.getState().setSession(null); useAppStore.setState(conta('conta-b')); });

  it('o resumo do dia de A não aparece a B, e B pede o seu', async () => {
    useAppStore.setState({ loadDailySummary: real.loadDailySummary });
    const deA = useAppStore.getState().loadDailySummary();
    troca();
    const deB = useAppStore.getState().loadDailySummary();
    expect(pedidos).toHaveLength(2);
    const resumo = (recap) => ({ data: { summary: { date: lisbonTodayISO(), recap } }, error: null });
    await act(async () => { pedidos[0].resolve(resumo('de A')); await deA; });
    expect(useAppStore.getState()).toMatchObject({ dailySummary: null, dailySummaryLoading: true });
    await act(async () => { pedidos[1].resolve(resumo('de B')); await deB; });
    expect(useAppStore.getState().dailySummary.recap).toBe('de B');
  });
  it('o balanço da prova não entra na conversa de B', async () => {
    const date = addDaysISO(todayISO(), -2);
    const race = { id: 'p1', name: 'Tejo', date, distance_km: 10, race_type: 'estrada', status: 'concluida', target_time_seconds: 3000, target_time: '50:00' };
    const run = { id: 'r1', race_id: 'p1', date, kind: 'competicao', distance_km: 10, duration_seconds: 3100, details: { official_time_seconds: 3100 } };
    requestRaceBalance({ race, run, runs: [run], raceEvents: [race], profile: { id: 'conta-a' } }).catch(() => {});
    expect(pedidos).toHaveLength(1);
    troca();
    pedidos[0].resolve({ data: { model_message: { id: 'b', content: 'Balanço de A' } }, error: null });
    await deixaCorrer();
    expect(useAppStore.getState().coachMessages).toEqual([]);
  });
  it('um copo de água de A não entra na lista de B', async () => {
    db.rows.water_logs = { id: 'w1', amount_ml: 250 };
    const copo = useAppStore.getState().addWaterLog({ amount_ml: 250, logged_at: new Date().toISOString() });
    troca();
    await act(async () => { await Promise.resolve(copo).catch(() => {}); });
    expect(useAppStore.getState().waterLogs).toEqual([]);
  });
  it('sameAccount: na mesma conta resolve e falha como sempre; noutra, nunca acaba', async () => {
    await expect(sameAccount(Promise.resolve(1))).resolves.toBe(1);
    await expect(sameAccount(Promise.reject(new Error('x')))).rejects.toThrow('x');
    const acabou = vi.fn();
    let falha;
    sameAccount(new Promise((_r, j) => { falha = j; })).then(acabou, acabou);
    troca();
    falha(new Error('x'));
    await deixaCorrer();
    expect(acabou).not.toHaveBeenCalled();
  });
});

describe('gravar um registo e sair antes de a Carol responder', () => {
  const escreve = (id, value) => fireEvent.change(document.getElementById(id), { target: { value } });
  const FORMS = [
    ['corrida', RunRegistration, () => { escreve('rr-distancia', '8'); escreve('rr-duracao', '45:00'); }],
    ['ginásio', GymRegistration, () => escreve('gr-duracao-ex-43m', '45 min')],
    ['refeição', MealRegistration, () => fireEvent.change(document.querySelector('textarea'), { target: { value: 'arroz com atum' } })],
    ['corpo', BodyRegistration, () => { const i = [...document.querySelectorAll('input')].find((x) => /peso/i.test(x.labels?.[0]?.textContent || x.getAttribute('aria-label') || '')); fireEvent.change(i, { target: { value: '70' } }); }],
  ];
  it.each(FORMS)('%s: nada escreve na conta seguinte', async (_n, Form, preenche) => {
    const ecra = monta(<Form onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Preencher à mão' }));
    preenche();
    const botao = screen.getAllByRole('button').filter((b) => /^(Guardar|Registar|Analisar)/.test(b.textContent.trim()) && !b.disabled).at(-1);
    await act(async () => { fireEvent.click(botao); });
    await waitFor(() => expect(pedidos.length).toBeGreaterThan(0));
    ecra.unmount();
    troca2();
    const escreveu = vi.fn();
    const larga = useAppStore.subscribe(escreveu);
    const registo = { id: 'novo', date: todayISO() };
    db.calls = [];
    for (const p of pedidos) p.resolve({ data: { assessment: registo, meal: registo, run: registo, session: registo, gym_session: registo }, error: null });
    await deixaCorrer();
    larga();
    expect(escreveu).not.toHaveBeenCalled();
    expect(useAppStore.getState().loadInitialData).not.toHaveBeenCalled();
    expect(db.calls).toEqual([]);
  });
  const troca2 = () => act(() => { useAppStore.getState().setSession(null); useAppStore.setState(conta('conta-b')); });
});

describe('as escritas curtas', () => {
  /** Deixa o pedido de A a meio, troca de conta e só depois o acaba. Devolve o que B tinha e tem. */
  const aMeio = async (age) => {
    let acaba;
    db.espera = new Promise((r) => { acaba = r; });
    await act(async () => { age(); });
    act(() => { useAppStore.getState().setSession(null); useAppStore.setState(conta('conta-b')); });
    const antes = useAppStore.getState();
    acaba();
    await deixaCorrer();
    return { antes, depois: useAppStore.getState() };
  };
  const perfilIntacto = ({ antes, depois }) => expect(depois.profile).toBe(antes.profile);

  it('guardar o Perfil de A não põe o perfil dele em B', async () => {
    const ecra = monta(<Perfil />);
    const nome = [...ecra.container.querySelectorAll('input')].find((i) => i.value === 'conta-a');
    fireEvent.change(nome, { target: { value: 'Nome de A' } });
    db.calls = [];
    const r = await aMeio(() => fireEvent.click(document.getElementById('perfil-guardar')));
    expect(db.calls).toContain('profiles.update');
    perfilIntacto(r);
  });
  it('o tema', async () => {
    monta(<AspetoSection />);
    const r = await aMeio(() => fireEvent.click(screen.getAllByRole('radio').find((b) => b.getAttribute('aria-checked') === 'false')));
    expect(db.calls).toContain('profiles.update');
    perfilIntacto(r);
  });
  it.each([['pedir para apagar a conta', requestAccountDeletion], ['cancelar o pedido', cancelAccountDeletion]])('%s', async (_n, pede) => {
    perfilIntacto(await aMeio(() => { pede(); }));
  });
  it('o género, na inscrição do Troféu', async () => {
    monta(<CupEnrollmentScreen view={{ edition: { ...F.CASCAIS_34_ABERTA, competition: F.CASCAIS_COMPETITION }, teams: F.CASCAIS_TEAMS, catalogReady: true, rounds: F.CASCAIS_ROUNDS, profileMissing: { gender: true, birthDate: false } }} onClose={() => {}} />);
    const toca = (id) => fireEvent.click(screen.getByTestId(id));
    for (const id of ['cup-enrollment-continuar', 'cup-federado-nao', 'cup-enrollment-continuar', 'cup-clube-t-ccd', 'cup-enrollment-continuar', 'cup-enrollment-continuar', 'cup-enrollment-continuar', 'cup-genero-f']) toca(id);
    perfilIntacto(await aMeio(() => toca('cup-enrollment-continuar')));
    expect(db.calls).toContain('profiles.update');
  });
  it('dispensar um assunto da Carol', async () => {
    useAppStore.setState({ profile: { ...conta('conta-a').profile, coach_intervention_status: 'needed', coach_intervention_reason: 'Trail em vez de recuperação.' }, dismissedInterventions: {} });
    db.rows.coach_interventions = [{ origin: 'run', reason: 'Trail em vez de recuperação.', opened_at: '2026-11-01T19:02:50Z' }];
    const record = { id: 'run-new', date: '2026-11-01', created_at: '2026-11-01T19:02:46Z', coach_notes: 'Excedeste o plano. Vamos falar para adaptar o plano.' };
    monta(<CarolInterventionActions record={record} type="run" />);
    const r = await aMeio(() => fireEvent.click(screen.getByTestId('carol-intervention-dismiss-run-new')));
    expect(db.calls.some((c) => c.startsWith('coach_interventions'))).toBe(true);
    perfilIntacto(r);
  });
  it('dispensar o aviso da Carol no Início', async () => {
    useAppStore.setState({ profile: { ...conta('conta-a').profile, coach_intervention_status: 'needed', coach_intervention_reason: 'Trail em vez de recuperação.' } });
    db.rows.profiles = [{ id: 'conta-a' }];
    let avisos;
    const Avisos = () => { avisos = useCarolNotices(); return null; };
    monta(<Avisos />);
    const r = await aMeio(() => { avisos.dismissDialog.confirm(); });
    expect(db.calls).toContain('profiles.update');
    perfilIntacto(r);
  });
  /* Desde a 19.ª crítica (P1) as notas vão antes do perfil, para o fim só se marcar com elas guardadas: são
     pedidas com A ainda na sessão, e é em A que ficam. Nenhuma é pedida já com B. */
  it('as notas do arranque de A não ficam na conta de B', async () => {
    const contas = [];
    const addCoachNote = vi.fn(async () => { contas.push(useAppStore.getState().profile?.id); return true; });
    const antigo = useAppStore.getState().addCoachNote;
    useAppStore.setState({ addCoachNote, profile: { ...conta('conta-a').profile, onboarding_done: false } });
    localStorage.setItem('ironcoach_onboarding_draft_conta-a', JSON.stringify({ weekly_km: '30', days_per_week: '4' }));
    monta(<Onboarding />);
    const toca = (n) => fireEvent.click(screen.getByRole('button', { name: n }));
    toca('Vamos a isso');
    for (let i = 0; i < 7; i += 1) {
      const saltar = screen.queryByRole('button', { name: 'Saltar' });
      const passo = screen.getByTestId('onboarding').dataset.step;
      if (saltar && ['objetivo', 'como-corres'].includes(passo)) fireEvent.click(saltar); else toca('Continuar');
    }
    await aMeio(() => toca(/Ver o Início primeiro/));
    expect(db.calls).toContain('profiles.update');
    expect(contas.length).toBeGreaterThan(0);
    expect(contas.every((id) => id === 'conta-a')).toBe(true);
    useAppStore.setState({ addCoachNote: antigo });
  });
  it('um alimento guardado por A não fecha nem recarrega a despensa de B', async () => {
    const loadPantry = vi.fn(async () => {});
    const onClose = vi.fn();
    const antigo = useAppStore.getState().loadPantry;
    useAppStore.setState({ loadPantry });
    monta(<PantryFoodSheet food={{ id: 'f1', name: 'Arroz', portion_grams: 100, kcal: 130 }} onClose={onClose} />);
    await aMeio(() => fireEvent.click(screen.getByRole('button', { name: /^Guardar/ })));
    expect(db.calls.some((c) => c.startsWith('athlete_foods'))).toBe(true);
    expect(loadPantry).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    useAppStore.setState({ loadPantry: antigo });
  });
  it.each([['aceitar', true], ['recusar', false]])('%s um plano não recarrega nem pede o resumo na conta de B', async (_n, aceita) => {
    const loadDailySummary = vi.fn(async () => {});
    useAppStore.setState({ loadDailySummary });
    db.rows.coach_plans = [{ id: 'pl', status: 'proposto', period_start: todayISO(), period_end: addDaysISO(todayISO(), 7), race_id: null, supersedes_plan_id: null, coach_plan_items: [] }];
    let resultado;
    await aMeio(() => { useAppStore.getState().respondToPlan('pl', aceita).then((v) => { resultado = v; }); });
    await deixaCorrer();
    expect(resultado).toBe(false);
    expect(useAppStore.getState().reloadCoachPlans).not.toHaveBeenCalled();
    expect(loadDailySummary).not.toHaveBeenCalled();
    useAppStore.setState({ loadDailySummary: real.loadDailySummary });
  });
});
