import React from 'react';
import { render, screen, fireEvent, cleanup, act, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useAppStore } from '../../store';
import { setDesignV2 } from '../../utils/designV2';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { addDaysISO, todayISO } from '../../lib/utils';
import { ToastProvider } from './ToastProvider';
import { resumedText } from './registration/DraftResumed';
import GymRegistration from '../Gym/GymRegistration';
import MealRegistration from '../Nutrition/MealRegistration';
import BodyRegistration from '../Body/BodyRegistration';
import RunRegistration from '../Run/RunRegistration';
import Calendar from '../Calendar/Calendar';
import RunAgenda from '../Run/RunAgenda';
import { fieldsSummary, labelInSentence } from '../../utils/fieldsSummary';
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
    // Os treinos lidos (sliceRead): sem isto, dataPending desligado e nada carregado é o caso «presos».
    loadedSlices: { training: true },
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
  /* A mesma legenda, menos o meio círculo, que o Calendário não usa (19.ª crítica, parte 3: a legenda só
     tem os sinais que a grelha mostra). */
  it('a legenda do Calendário é a do Início sem o meio círculo', async () => {
    cenario(hoje);
    const a = monta(<Home />);
    const legendaInicio = await screen.findByTestId('home-v2-week-legend', {}, { timeout: 15000 });
    expect(legendaInicio.querySelector('.is-half')).not.toBeNull();
    legendaInicio.querySelector('.is-half').parentElement.remove();
    const inicio = legendaInicio.innerHTML;
    a.unmount();
    monta(<Calendar />);
    expect(screen.getByTestId('calendar-legend').querySelector('.is-half')).toBeNull();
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

/* 14.ª crítica, P2: a prova que passou e falta registar parecia «por correr» (o mesmo losango oco). */
describe('a prova por registar tem o seu sinal', () => {
  const hoje = todayISO();
  const ontem = addDaysISO(hoje, -1);
  // Na mesma semana (a faixa começa à segunda) e no mesmo mês (o Calendário abre neste).
  const naMesma = new Date(`${hoje}T12:00:00`).getDay() !== 1 && ontem.slice(0, 7) === hoje.slice(0, 7);
  const prova = { id: 'p1', name: 'Tejo', date: ontem, distance_km: 10, race_type: 'estrada', status: 'agendada' };
  // A faixa só aparece com um plano aceite.
  beforeEach(() => useAppStore.setState({
    coachPlans: [{ id: 'pl', status: 'aceite', period_start: addDaysISO(hoje, -10), period_end: addDaysISO(hoje, 10) }],
    coachPlanItems: [{ id: 'i1', plan_id: 'pl', planned_date: hoje, kind: 'corrida', training_type: 'rodagem', target_distance_km: 8, status: 'pendente' }],
  }));
  it('a legenda diz o losango por registar e o dia feito em parte', async () => {
    monta(<Home />);
    const legenda = await screen.findByTestId('home-v2-week-legend', {}, { timeout: 15000 });
    expect(legenda).toHaveTextContent('prova por correrprova por registarfeito em parte');
  });
  it.runIf(naMesma)('na faixa do Início e no Calendário, o losango leva o ponto', async () => {
    useAppStore.setState({ raceEvents: [prova], runs: [] });
    const a = monta(<Home />);
    await screen.findByTestId('home-v2-week', {}, { timeout: 15000 });
    expect(document.querySelector('[data-testid="home-v2-week"] svg[data-kind="prova"]')).toHaveAttribute('data-state', 'por-registar');
    expect(document.querySelector('[data-testid="home-v2-week"] svg[data-kind="prova"] circle')).not.toBeNull();
    a.unmount();
    useAppStore.setState({ raceEvents: [{ ...prova, date: addDaysISO(hoje, 1) }] });
    const b = monta(<Home />);
    await screen.findByTestId('home-v2-week', {}, { timeout: 15000 });
    const porCorrer = document.querySelector('[data-testid="home-v2-week"] svg[data-kind="prova"]');
    if (porCorrer) { expect(porCorrer).toHaveAttribute('data-state', 'por-correr'); expect(porCorrer.querySelector('circle')).toBeNull(); }
    b.unmount();
    useAppStore.setState({ raceEvents: [prova] });
    monta(<Calendar />);
    const marca = screen.getByTestId(`calendar-day-${ontem}`).querySelector('[data-mark="prova"]');
    expect(marca).toHaveAttribute('data-state', 'por-registar');
    // O ponto do meio é um ::after na cor da prova (o jsdom não desenha pseudo-elementos: lê-se a regra).
    expect(marca.style.color).not.toBe('');
    const css = readFileSync(resolve(process.cwd(), 'src/styles/v2-calendar.css'), 'utf8');
    expect(css).toMatch(/\.v2-cal-mark\.is-prova\.is-hollow\[data-state="por-registar"\]::after \{[^}]*background: currentColor/);
  });
  // Revisão de 1087aa58: a prova que só está no plano (sem prova marcada) ficava sem ponto na faixa e
  // com o ponto sem cor no Calendário.
  it.runIf(naMesma)('a prova só do plano, passada e por registar, também', async () => {
    const itemProva = { id: 'ip', plan_id: 'pl', planned_date: ontem, kind: 'corrida', training_type: 'prova', status: 'pendente' };
    useAppStore.setState({ raceEvents: [], runs: [], coachPlanItems: [...useAppStore.getState().coachPlanItems, itemProva] });
    const a = monta(<Home />);
    await screen.findByTestId('home-v2-week', {}, { timeout: 15000 });
    const losango = document.querySelector('[data-testid="home-v2-week"] svg[data-kind="prova"]');
    expect(losango).toHaveAttribute('data-state', 'por-registar');
    expect(losango.querySelector('circle')).not.toBeNull();
    a.unmount();
    monta(<Calendar />);
    const marca = screen.getByTestId(`calendar-day-${ontem}`).querySelector('[data-mark="prova"]');
    expect(marca).toHaveAttribute('data-state', 'por-registar');
    expect(marca.style.color).not.toBe('');
  });
});

const guardar = () => fireEvent.click(screen.getByRole('button', { name: /^Guardar|^Tentar de novo/ }));
const emTreze = addDaysISO(todayISO(), 20);

describe('«Marcar prova» com a estrutura dos outros registos', () => {
  const abre = (state = {}) => { useAppStore.setState(state); return monta(<RunAgenda onClose={() => {}} />); };

  it('passos numerados com os obrigatórios, o resto fechado em «Mais dados», e o mesmo botão', () => {
    abre();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Quando e onde', 'Que prova é', 'O teu nível', 'O teu objetivo']);
    const mais = screen.getByTestId('ra-mais-dados');
    expect(mais.open).toBe(false);
    for (const id of ['ra-hora-de-partida', 'ra-prioridade-desta-prova', 'ra-site-da-prova-opcional', 'ra-notas-opcional']) expect(mais).toContainElement(campo(id));
    for (const id of ['ra-data', 'ra-local', 'ra-nome-da-prova', 'ra-distancia', 'ra-nivel-para-esta-prova', 'ra-objetivo-tempo-total']) expect(mais).not.toContainElement(campo(id));
    expect(screen.queryByRole('button', { name: 'Cancelar' })).toBeNull();
  });
  it('cinco distâncias e «Outra»; a do campo aparece marcada', () => {
    abre();
    const grupo = within(screen.getByRole('group', { name: 'Atalhos da distância' }));
    expect(grupo.getAllByRole('button').map((b) => b.textContent)).toEqual(['5 km', '10 km', '15 km', 'Meia maratona', 'Maratona', 'Outra']);
    const marcadas = () => grupo.queryAllByRole('button', { pressed: true }).map((b) => b.textContent);
    // A distância começa vazia (20.ª crítica, P2): nenhuma marcada.
    expect(marcadas()).toEqual([]);
    escreve('ra-distancia', '10');
    expect(marcadas()).toEqual(['10 km']);
    escreve('ra-distancia', '21,0975');
    expect(marcadas()).toEqual(['Meia maratona']);
    escreve('ra-distancia', '7,4');
    expect(marcadas()).toEqual(['Outra']);
    // Com vírgula, como se escreve (17.ª crítica, P2: era «21.0975»).
    fireEvent.click(grupo.getByRole('button', { name: 'Meia maratona' }));
    expect(campo('ra-distancia')).toHaveValue('21,0975');
    expect(marcadas()).toEqual(['Meia maratona']);
    fireEvent.click(grupo.getByRole('button', { name: '5 km' }));
    fireEvent.click(grupo.getByRole('button', { name: 'Outra' }));
    expect(campo('ra-distancia')).toHaveValue('');
    expect(campo('ra-distancia')).toHaveFocus();
  });
  it('a barra diz o que falta, e um site errado abre «Mais dados»', async () => {
    abre();
    escreve('ra-site-da-prova-opcional', 'notaurl');
    guardar();
    // Com a distância, que começa vazia (20.ª crítica, P2).
    expect(screen.getByTestId('save-error-text')).toHaveTextContent('Por corrigir: data, local e mais 5.');
    await waitFor(() => expect(campo('ra-data')).toHaveFocus());
    expect(screen.getByTestId('ra-mais-dados').open).toBe(true);
  });
  it('a preparação curta diz quantas semanas faltam, quantas costuma levar e o que fazer', () => {
    abre({ profile: { id: 'u1', experience_level: 'medio' } });
    escreve('ra-distancia', '10');
    escreve('ra-data', emTreze);
    expect(screen.getByTestId('ra-prep-curta')).toHaveTextContent(/Faltam 2 semanas, e para esta distância e o teu nível a preparação costuma levar \d+\. Podes marcá-la na mesma/);
  });
  it('o objetivo diz que é obrigatório; sem corridas há um exemplo de ritmo, com elas uma sugestão', async () => {
    const a = abre();
    escreve('ra-distancia', '10');
    expect(screen.getByTestId('ra-objetivo-ajuda')).toHaveTextContent('É obrigatório um dos dois');
    expect(screen.getByTestId('ra-objetivo-exemplo')).toHaveTextContent('A 6:30 /km, um ritmo calmo, esta prova leva 1:05:00.');
    expect(screen.queryByTestId('ra-sugerir-tempo')).toBeNull();
    a.unmount();
    const corridas = [3, 8, 14].map((d) => ({ id: `r${d}`, kind: 'treino', date: addDaysISO(todayISO(), -d), distance_km: 10, duration_seconds: 3300 }));
    abre({ runs: corridas });
    escreve('ra-distancia', '10');
    fireEvent.click(screen.getByRole('button', { name: 'Sugere-me um tempo' }));
    expect(campo('ra-objetivo-tempo-total').value).toMatch(/^\d{1,2}:\d\d(:\d\d)?$/);
    expect(campo('ra-objetivo-pace').value).not.toBe('');
    expect(screen.getByTestId('ra-tempo-sugerido')).toBeInTheDocument();
  });
});

describe('os erros por corrigir têm nome', () => {
  it('o resumo: dois, três, e mais de três', () => {
    const f = (...n) => n.map((name) => ({ name, missing: true }));
    expect(fieldsSummary(f('tempo'))).toBeNull();
    expect(fieldsSummary(f('tempo', 'distância'))).toBe('Faltam: tempo e distância.');
    expect(fieldsSummary(f('a', 'b', 'c'))).toBe('Faltam: a, b e c.');
    expect(fieldsSummary(f('a', 'b', 'c', 'd', 'e'))).toBe('Faltam: a, b e mais 3.');
    // Revisão do 16.º lote: um só, também com os dois pontos («Falta nome da prova.» lia-se sem artigo).
    expect(fieldsSummary(f('nome da prova'), { evenOne: true })).toBe('Falta: nome da prova.');
    expect(fieldsSummary([{ name: 'a', missing: true }, { name: 'b' }])).toBe('Por corrigir: a e b.');
    expect([labelInSentence('FC média (bpm)'), labelInSentence('Duração')]).toEqual(['FC média', 'duração']);
  });
  it('no ginásio, a Duração também conta, e é ela que recebe o foco', async () => {
    monta(<GymRegistration onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Preencher à mão' }));
    escreve('gr-duracao-ex-43m', 'uma hora');
    escreve('gr-fc-media-bpm', '900');
    guardar();
    expect(await screen.findByTestId('save-error-text')).toHaveTextContent('Por corrigir: duração e FC média.');
    await waitFor(() => expect(campo('gr-duracao-ex-43m')).toHaveFocus());
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });
  it('no registo da prova, os tempos impossíveis contam e o foco vai ao primeiro do ecrã', async () => {
    useAppStore.setState({ raceEvents: [{ id: 'p1', name: 'Tejo', date: DIA, distance_km: 10, race_type: 'estrada', status: 'agendada' }], runRacePrefill: { raceId: 'p1' } });
    monta(<RunRegistration onClose={() => {}} />);
    if (screen.queryByTestId('v2-reg-manual')) fireEvent.click(screen.getByTestId('v2-reg-manual'));
    escreve('rr-tempo-oficial', '1:00');
    escreve('rr-duracao', '1:01');
    escreve('rr-posicao', '-4');
    guardar();
    expect(await screen.findByTestId('save-error-text')).toHaveTextContent(/^Por corrigir: tempo oficial, /);
    await waitFor(() => expect(campo('rr-tempo-oficial')).toHaveFocus());
    expect(screen.getByTestId('rr-tempo-oficial-erro')).not.toHaveAttribute('role');
    expect(screen.queryByTestId('reg-analysis-note')).toBeNull();
  });
  it('um campo em falta na corrida diz-se no campo, sem se anunciar sozinho, e a nota da análise cala-se', async () => {
    monta(<RunRegistration onClose={() => {}} />);
    fireEvent.click(screen.getByTestId('v2-reg-manual'));
    escreve('rr-distancia', '10');
    escreve('rr-duracao', '50:00');
    expect(screen.getByTestId('reg-analysis-note')).toBeInTheDocument();
    escreve('rr-nome-da-corrida', '');
    guardar();
    expect(await screen.findByTestId('rr-v2-field-error')).toHaveTextContent('Preenche o nome da corrida.');
    expect(screen.queryAllByRole('alert')).toEqual([]);
    expect(campo('rr-nome-da-corrida')).toHaveAccessibleDescription(/Preenche o nome da corrida/);
    expect(screen.queryByTestId('reg-analysis-note')).toBeNull();
  });
});

describe('13.ª crítica, P2: formatos, «voltar» e números', () => {
  it('a hora mostra-se sem o zero à frente e as maiúsculas só no início', async () => {
    const { clockText } = await import('../../utils/startTime');
    const { mealTypeLabel } = await import('../../utils/nutrition');
    const { sentenceCase } = await import('../../utils/phaseLabelsV2');
    expect([clockText('08:30:00'), clockText('18:05'), clockText(null)]).toEqual(['8:30', '18:05', null]);
    expect(mealTypeLabel('lanche')).toBe('Lanche da tarde');
    expect(sentenceCase('Ajuste Recomendado')).toBe('Ajuste recomendado');
  });

  it('um formulário aberto por cima fecha com o «voltar» e não com o Escape', async () => {
    const { useEscapeClose, closeTopOverlay } = await import('./Sheet');
    const fechar = vi.fn();
    function Ecra() { useEscapeClose(fechar, true, { escape: false }); return null; }
    const { unmount } = render(<Ecra />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(fechar).not.toHaveBeenCalled();
    expect(closeTopOverlay()).toBe(true);
    expect(fechar).toHaveBeenCalledTimes(1);
    unmount();
    expect(closeTopOverlay()).toBe(false);
  });

  it('tempos lentos de mais, parciais maiores do que a corrida e meias repetições pedem correção', async () => {
    const { gymValueProblem, runTimeProblem, splitOverRunProblem, splitOverTimeProblem } = await import('../../utils/plausibleValues');
    expect(runTimeProblem({ text: '25:00:00', distanceKm: 10 })?.message).toMatch(/mais de uma hora por quilómetro/);
    expect(runTimeProblem({ text: '50:00:00', distanceKm: 10 })?.suggestion?.text).toBe('50:00');
    // Uma ultra de 100 km em 34 h e uma caminhada de 4 km em 2 h ficam como estão.
    expect(runTimeProblem({ text: '34:00:00', distanceKm: 100 })).toBeNull();
    expect(runTimeProblem({ text: '2:00:00', distanceKm: 4 })).toBeNull();
    expect(splitOverRunProblem({ splitKm: '12', runKm: '10' })).toMatch(/mais do que a corrida/);
    expect(splitOverRunProblem({ splitKm: '10,2', runKm: '10' })).toBeNull();
    expect(splitOverTimeProblem({ splitText: '70:00', runSeconds: 3000 })).toMatch(/demora mais/);
    const series = (reps) => gymValueProblem({ exercises: [{ key: 'a', name: 'Supino', sets: [{ key: 's', reps, weight: '' }] }] });
    expect(series('8.5')?.message).toMatch(/valor inteiro/);
    expect(series('8')).toBeNull();
  });
});
