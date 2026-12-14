import React from 'react';
import { render, screen, fireEvent, cleanup, act, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useAppStore } from '../../store';
import { setDesignV2 } from '../../utils/designV2';
import { addDaysISO, todayISO } from '../../lib/utils';
import { ToastProvider } from './ToastProvider';
import { resumedText } from './registration/DraftResumed';
import GymRegistration from '../Gym/GymRegistration';
import MealRegistration from '../Nutrition/MealRegistration';
import BodyRegistration from '../Body/BodyRegistration';
import RunRegistration from '../Run/RunRegistration';
import Calendar from '../Calendar/Calendar';
import Home from '../Home/Home';

/* O lote da 13.ª crítica: rascunhos, parciais e consistência. */
const db = vi.hoisted(() => ({ inserts: [], updates: [], invoke: null }));
vi.mock('../../lib/supabase', () => {
  const q = { eq: () => q, in: () => q, gte: () => q, lte: () => q, select: () => q, order: () => q, limit: () => q, single: async () => ({ data: null, error: null }), maybeSingle: async () => ({ data: null, error: null }), then: (r, j) => Promise.resolve({ data: [], error: null }).then(r, j) };
  return {
    supabase: {
      auth: { getSession: async () => ({ data: { session: null } }) },
      rpc: async () => ({ data: [], error: null }),
      storage: { from: () => ({ createSignedUrls: async () => ({ data: [], error: null }) }) },
      from: (table) => ({
        ...q,
        insert: (row) => { db.inserts.push({ table, row }); return { ...q, select: () => ({ single: async () => ({ data: row, error: null }) }) }; },
        update: (row) => ({ eq: (_c, id) => { db.updates.push({ table, id, row }); const done = { data: { id, ...row }, error: null }; return { select: () => ({ single: async () => done }), then: (r, j) => Promise.resolve(done).then(r, j) }; } }),
      }),
    },
    invokeEdgeFunctionWithTimeout: (...a) => db.invoke(...a),
    logAppEvent: () => {},
  };
});

const original = Element.prototype.scrollIntoView;
beforeEach(() => {
  localStorage.clear();
  db.inserts = []; db.updates = [];
  db.invoke = vi.fn(async () => ({ data: null, error: null }));
  Element.prototype.scrollIntoView = () => {};
  useAppStore.setState({
    runs: [], gymSessions: [], meals: [], bodyAssessments: [], raceEvents: [], coachPlans: [], coachPlanItems: [], shoes: [], coachNotes: [],
    coachIntent: null, activeTab: 'home',
    profile: { id: 'u1' }, session: { user: { id: 'u1' } }, editingRaceId: null, runRacePrefill: null, racePrefill: null, planItemPrefill: null, openCreationMode: null, registerDay: null, navGuard: null,
  });
  act(() => setDesignV2(true));
});
afterEach(() => { cleanup(); Element.prototype.scrollIntoView = original; act(() => setDesignV2(false)); vi.restoreAllMocks(); });

const monta = (ui) => render(<ToastProvider>{ui}</ToastProvider>);
const campo = (id) => document.getElementById(id);
const escreve = (id, value) => fireEvent.change(campo(id), { target: { value } });
const DIA = addDaysISO(todayISO(), -3);
const LIVRE = 'ironcoach:u:u1:corrida-rascunho:nova';
const guardaRascunho = (chave, valor) => localStorage.setItem(chave, JSON.stringify(valor));

describe('o rascunho do registo da prova', () => {
  const PROVA = { id: 'p1', name: 'Corrida do Tejo', date: DIA, distance_km: 10, race_type: 'estrada', status: 'agendada' };
  const abreProva = () => {
    useAppStore.setState({ raceEvents: [PROVA], runRacePrefill: { raceId: 'p1' } });
    monta(<RunRegistration onClose={() => {}} />);
  };
  it('o rascunho de um treino não entra na prova, nem se apaga', () => {
    guardaRascunho(LIVRE, { runName: 'Treino', runDistance: '8', runDuration: '45:00' });
    abreProva();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Registar a prova');
    expect(screen.queryByTestId('draft-resumed')).toBeNull();
    fireEvent.click(screen.getByTestId('v2-reg-manual'));
    expect(campo('rr-distancia')).not.toHaveValue('8');
    expect(JSON.parse(localStorage.getItem(LIVRE)).runDistance).toBe('8');
  });
  it('o rascunho desta prova retoma-se, com aviso; «Começar de novo» reabre a mesma prova', async () => {
    guardaRascunho(`${LIVRE}:prova-p1`, { raceId: 'p1', runKind: 'competicao', runDistance: '9,5', officialTime: '50:00', savedAt: Date.now() });
    abreProva();
    const aviso = screen.getByTestId('draft-resumed');
    expect(aviso).toHaveTextContent('Retomei o que tinhas escrito hoje.');
    expect(campo('rr-tempo-oficial')).toHaveValue('50:00');
    await act(async () => { fireEvent.click(within(aviso).getByRole('button', { name: 'Começar de novo' })); });
    await waitFor(() => expect(screen.queryByTestId('draft-resumed')).toBeNull());
    expect(screen.getByTestId('race-mode-header')).toHaveTextContent('Corrida do Tejo');
    expect(localStorage.getItem(`${LIVRE}:prova-p1`)).toBeNull();
    // E desfaz-se.
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Anular' })); });
    await waitFor(() => expect(campo('rr-tempo-oficial')).toHaveValue('50:00'));
  });
  it('um rascunho livre que já era desta prova continua nela', () => {
    guardaRascunho(LIVRE, { raceId: 'p1', runKind: 'competicao', officialTime: '48:00' });
    abreProva();
    expect(campo('rr-tempo-oficial')).toHaveValue('48:00');
    expect(screen.getByTestId('draft-resumed')).toHaveTextContent('Retomei o que tinhas escrito antes.');
  });
});

describe('os quatro registos dizem que retomaram um rascunho', () => {
  it.each([
    ['corrida', RunRegistration, 'corrida-rascunho', { runName: 'Corrida A' }],
    ['ginásio', GymRegistration, 'treino-rascunho', { name: 'Pernas' }],
    ['refeição', MealRegistration, 'refeicao-rascunho', { notes: 'arroz' }],
    ['corpo', BodyRegistration, 'avaliacao-rascunho', { notes: 'em jejum' }],
  ])('%s', async (_n, Form, chave, dados) => {
    const key = `ironcoach:u:u1:${chave}:nova`;
    guardaRascunho(key, { ...dados, savedAt: new Date(2026, 0, 12, 10).getTime() });
    monta(<Form onClose={() => {}} />);
    const aviso = screen.getByTestId('draft-resumed');
    expect(aviso).toHaveTextContent('Retomei o que tinhas escrito a 12 jan.');
    await act(async () => { fireEvent.click(within(aviso).getByRole('button', { name: 'Começar de novo' })); });
    await waitFor(() => expect(screen.queryByTestId('draft-resumed')).toBeNull());
    expect(localStorage.getItem(key)).toBeNull();
  });
  it('a data é a de quando se escreveu: retomá-lo não o torna de hoje', async () => {
    const key = 'ironcoach:u:u1:refeicao-rascunho:nova';
    const antigo = new Date(2026, 0, 12, 10).getTime();
    monta(<MealRegistration onClose={() => {}} />);
    act(() => { fireEvent.click(screen.getByRole('button', { name: 'Preencher à mão' })); });
    fireEvent.change(document.querySelector('textarea'), { target: { value: 'arroz' } });
    await waitFor(() => expect(localStorage.getItem(key)).not.toBeNull(), { timeout: 2000 });
    guardaRascunho(key, { ...JSON.parse(localStorage.getItem(key)), savedAt: antigo });
    cleanup();
    monta(<MealRegistration onClose={() => {}} />);
    await act(async () => { await new Promise((r) => setTimeout(r, 800)); });
    expect(JSON.parse(localStorage.getItem(key)).savedAt).toBe(antigo);
  });
  it('o dia por extenso', () => {
    const agora = new Date(2026, 11, 14, 9);
    expect(resumedText(new Date(2026, 11, 14, 1).getTime(), agora)).toBe('Retomei o que tinhas escrito hoje.');
    expect(resumedText(new Date(2026, 11, 13, 23).getTime(), agora)).toBe('Retomei o que tinhas escrito ontem.');
    expect(resumedText(new Date(2026, 11, 12, 23).getTime(), agora)).toBe('Retomei o que tinhas escrito a 12 dez.');
  });
});

describe('as parciais com erro', () => {
  it('a frase fica por baixo da linha, e não ao lado do campo', async () => {
    useAppStore.setState({ runs: [{ id: 'r1', kind: 'treino', training_type: 'continuo', name: 'Corrida', date: DIA, distance_km: 5, duration_seconds: 1500, details: { splits: [{ distance_km: 1, time_seconds: 298 }] } }] });
    monta(<RunRegistration onClose={() => {}} runIdToEdit="r1" />);
    const tempo = await screen.findByLabelText('Tempo da parcial 1');
    fireEvent.change(tempo, { target: { value: '99:99' } });
    fireEvent.blur(tempo);
    const frase = screen.getByText(/99:99 não é um tempo/);
    expect(tempo.closest('[data-testid="field-row"]')).not.toContainElement(frase);
    expect(tempo.getAttribute('aria-describedby')).toContain(frase.id);
  });
});

describe('uma só legenda dos dias', () => {
  const hoje = todayISO();
  const depois = addDaysISO(hoje, 1).slice(0, 7) === hoje.slice(0, 7) ? addDaysISO(hoje, 1) : null;
  const cenario = (dia, extra = {}) => useAppStore.setState({
    coachPlans: [{ id: 'pl', status: 'aceite', period_start: addDaysISO(hoje, -10), period_end: addDaysISO(hoje, 10) }],
    coachPlanItems: [{ id: 'i1', plan_id: 'pl', planned_date: dia, kind: 'corrida', training_type: 'rodagem', target_distance_km: 8, status: 'pendente' }],
    ...extra,
  });
  it('a legenda do Início e a do Calendário são a mesma', async () => {
    cenario(hoje);
    const a = monta(<Home />);
    const inicio = (await screen.findByTestId('home-v2-week-legend', {}, { timeout: 15000 })).innerHTML;
    a.unmount();
    monta(<Calendar />);
    expect(screen.getByTestId('calendar-legend').innerHTML).toBe(inicio);
  });
  it('no Calendário, o feito leva o visto e o que está no plano é o ponto cheio', () => {
    cenario(hoje);
    const a = monta(<Calendar />);
    const marca = () => screen.getByTestId(`calendar-day-${hoje}`).querySelector('[data-mark="corrida"]');
    expect(marca()).toHaveAttribute('data-state', 'planeado');
    expect(marca()).not.toHaveClass('is-hollow');
    expect(marca().querySelector('svg')).toBeNull();
    a.unmount();
    cenario(hoje, { runs: [{ id: 'r1', kind: 'treino', date: hoje, distance_km: 8, duration_seconds: 2800 }] });
    monta(<Calendar />);
    expect(marca()).toHaveAttribute('data-state', 'feito');
    expect(marca().querySelector('svg')).not.toBeNull();
  });
  it.runIf(depois)('a prova por correr é um losango oco, e a corrida leva o visto', () => {
    const prova = { id: 'p1', name: 'Tejo', date: depois, distance_km: 10, race_type: 'estrada', status: 'agendada' };
    useAppStore.setState({ raceEvents: [prova] });
    const a = monta(<Calendar />);
    const marca = (d) => screen.getByTestId(`calendar-day-${d}`).querySelector('[data-mark="prova"]');
    expect(marca(depois)).toHaveClass('is-hollow');
    a.unmount();
    useAppStore.setState({ raceEvents: [{ ...prova, date: hoje, status: 'concluida' }], runs: [{ id: 'r1', kind: 'competicao', race_id: 'p1', date: hoje, distance_km: 10, duration_seconds: 3000 }] });
    monta(<Calendar />);
    expect(marca(hoje)).toHaveClass('is-done');
  });
});
