import React from 'react';
import { render, screen, fireEvent, cleanup, act, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useAppStore } from '../../store';
import { setDesignV2 } from '../../utils/designV2';
import { addDaysISO, todayISO } from '../../lib/utils';
import { splitOverRunProblem, splitOverTimeProblem } from '../../utils/plausibleValues';
import { ToastProvider } from './ToastProvider';
import RunRegistration from '../Run/RunRegistration';
import RunAgenda from '../Run/RunAgenda';

/* A revisão do lote da 13.ª crítica (sobre 5502beaf). */
const db = vi.hoisted(() => ({ updates: [], inserts: [] }));
vi.mock('../../lib/supabase', () => {
  const q = { eq: () => q, in: () => q, is: () => q, neq: () => q, gte: () => q, lte: () => q, select: () => q, order: () => q, limit: () => q, single: async () => ({ data: null, error: null }), maybeSingle: async () => ({ data: null, error: null }), then: (r, j) => Promise.resolve({ data: [], error: null }).then(r, j) };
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
    invokeEdgeFunctionWithTimeout: async () => ({ data: null, error: null }),
    logAppEvent: () => {},
  };
});

beforeEach(() => {
  localStorage.clear();
  db.updates = []; db.inserts = [];
  Element.prototype.scrollIntoView = () => {};
  useAppStore.setState({
    runs: [], gymSessions: [], meals: [], bodyAssessments: [], raceEvents: [], coachPlans: [], coachPlanItems: [], shoes: [], coachNotes: [], activeTab: 'home',
    profile: { id: 'u1' }, session: { user: { id: 'u1' } }, editingRaceId: null, runRacePrefill: null, racePrefill: null, planItemPrefill: null, openCreationMode: null, registerDay: null, navGuard: null,
  });
  act(() => setDesignV2(true));
});
afterEach(() => { cleanup(); act(() => setDesignV2(false)); });

const monta = (ui) => render(<ToastProvider>{ui}</ToastProvider>);
const campo = (id) => document.getElementById(id);
const escreve = (id, value) => fireEvent.change(campo(id), { target: { value } });
const CORRIDAS = [3, 8, 14].map((d) => ({ id: `r${d}`, kind: 'treino', date: addDaysISO(todayISO(), -d), distance_km: 10, duration_seconds: 3300 }));
const abre = (state = {}) => { useAppStore.setState(state); return monta(<RunAgenda onClose={() => {}} />); };

describe('«Sugere-me um tempo» acompanha a prova', () => {
  // A distância começa vazia (20.ª crítica, P2): 10 km, como antes.
  const sugere = () => { if (!campo('ra-distancia').value) escreve('ra-distancia', '10'); fireEvent.click(screen.getByRole('button', { name: 'Sugere-me um tempo' })); };
  const tempo = () => campo('ra-objetivo-tempo-total').value;
  const segundos = (t) => t.split(':').reduce((a, n) => a * 60 + Number(n), 0);

  it('por mexer, outra distância, outro tipo e outra subida refazem o tempo e a frase', () => {
    abre({ runs: CORRIDAS });
    sugere();
    const dez = tempo();
    fireEvent.click(screen.getByRole('button', { name: 'Meia maratona' }));
    const meia = tempo();
    expect(segundos(meia)).toBeGreaterThan(segundos(dez) * 2);
    expect(screen.getByTestId('ra-tempo-sugerido')).toHaveTextContent(`${meia} é o que`);
    fireEvent.change(campo('ra-tipo'), { target: { value: 'trail' } });
    escreve('ra-d-desnivel-m', '1500');
    expect(segundos(tempo())).toBeGreaterThan(segundos(meia));
    expect(screen.getByTestId('ra-tempo-sugerido')).toHaveTextContent(`${tempo()} é o que`);
    // O ritmo acompanha-o.
    expect(segundos(campo('ra-objetivo-pace').value)).toBeCloseTo(segundos(tempo()) / 21.0975, -1);
  });
  it('mexido, fica o do atleta e a frase sai, mesmo que volte a escrever o mesmo', () => {
    abre({ runs: CORRIDAS });
    sugere();
    const dez = tempo();
    escreve('ra-objetivo-tempo-total', '48:00');
    expect(screen.queryByTestId('ra-tempo-sugerido')).toBeNull();
    escreve('ra-objetivo-tempo-total', dez);
    fireEvent.click(screen.getByRole('button', { name: '5 km' }));
    expect(tempo()).toBe(dez);
    expect(screen.queryByTestId('ra-tempo-sugerido')).toBeNull();
  });
  it('sem sugestão para a distância nova (campo vazio), a frase não fica a dizer que é para esta', () => {
    abre({ runs: CORRIDAS });
    sugere();
    escreve('ra-distancia', '');
    expect(screen.queryByTestId('ra-tempo-sugerido')).toBeNull();
  });
});

describe('«Marcar prova» diz que retomou um rascunho', () => {
  const CHAVE = 'ironcoach:u:u1:prova-rascunho:nova';
  const ANTIGO = new Date(2026, 0, 12, 10).getTime();
  const guarda = (extra = {}) => localStorage.setItem(CHAVE, JSON.stringify({ name: 'Corrida do Tejo', location: 'Lisboa', distance_km: '10', ...extra, savedAt: ANTIGO }));

  it('com a data, e «Começar de novo» apaga-o; o «Anular» devolve-o', async () => {
    guarda();
    abre();
    const aviso = screen.getByTestId('draft-resumed');
    expect(aviso).toHaveTextContent('Retomei o que tinhas escrito a 12 jan.');
    expect(campo('ra-nome-da-prova')).toHaveValue('Corrida do Tejo');
    await act(async () => { fireEvent.click(within(aviso).getByRole('button', { name: 'Começar de novo' })); });
    await waitFor(() => expect(screen.queryByTestId('draft-resumed')).toBeNull());
    expect(campo('ra-nome-da-prova')).toHaveValue('');
    expect(localStorage.getItem(CHAVE)).toBeNull();
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Anular' })); });
    await waitFor(() => expect(campo('ra-nome-da-prova')).toHaveValue('Corrida do Tejo'));
  });
  /* Revisão do bloco A, 4: o «Anular» repunha o texto e as fotos, mas não o pedido (o id e os envios): o
     registo que já estava no servidor ia outra vez, a dobrar. */
  it('«Começar de novo» e «Anular»: o pedido volta com o rascunho', async () => {
    guarda();
    const pedido = JSON.stringify({ id: 'id-antigo', sums: ['s1'], recordId: 'r1' });
    localStorage.setItem(`${CHAVE}:pedido`, pedido);
    abre();
    await act(async () => { fireEvent.click(within(screen.getByTestId('draft-resumed')).getByRole('button', { name: 'Começar de novo' })); });
    await waitFor(() => expect(screen.queryByTestId('draft-resumed')).toBeNull());
    expect(localStorage.getItem(`${CHAVE}:pedido`)).toBeNull();
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Anular' })); });
    await waitFor(() => expect(campo('ra-nome-da-prova')).toHaveValue('Corrida do Tejo'));
    expect(localStorage.getItem(`${CHAVE}:pedido`)).toBe(pedido);
  });
  it('reabrir não o torna de hoje', async () => {
    const guardado = () => JSON.parse(localStorage.getItem(CHAVE));
    const espera = () => act(() => new Promise((r) => { setTimeout(r, 900); })); // mais do que o atraso de guardar
    const ecra = abre();
    escreve('ra-nome-da-prova', 'Corrida do Tejo');
    await espera();
    ecra.unmount();
    localStorage.setItem(CHAVE, JSON.stringify({ ...guardado(), savedAt: ANTIGO }));
    const outra = abre();
    await espera();
    expect(guardado()).toMatchObject({ name: 'Corrida do Tejo', savedAt: ANTIGO });
    // Mudar alguma coisa, sim.
    escreve('ra-local', 'Lisboa');
    await espera();
    expect(guardado().savedAt).toBeGreaterThan(ANTIGO);
    outra.unmount();
  });
  it('a lista das provas a chegar depois não esvazia o rascunho nem o que se está a escrever', () => {
    guarda();
    abre();
    escreve('ra-local', 'Porto');
    act(() => { useAppStore.setState({ raceEvents: [{ id: 'p9', name: 'Outra', date: addDaysISO(todayISO(), 60), distance_km: 10, race_type: 'estrada', status: 'agendada' }] }); });
    expect(campo('ra-nome-da-prova')).toHaveValue('Corrida do Tejo');
    expect(campo('ra-local')).toHaveValue('Porto');
    expect(screen.getByTestId('draft-resumed')).toBeInTheDocument();
  });
  it('sem rascunho, nada', () => { abre(); expect(screen.queryByTestId('draft-resumed')).toBeNull(); });
  it('«Começar de novo» volta à prova que veio do arranque', async () => {
    guarda({ name: 'Outra' });
    abre({ racePrefill: { name: 'Prova do arranque', date: addDaysISO(todayISO(), 90), distance_km: '10' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Começar de novo' })); });
    await waitFor(() => expect(campo('ra-nome-da-prova')).toHaveValue('Prova do arranque'));
  });
  it('a editar uma prova gravada, também', async () => {
    const prova = { id: 'p1', name: 'Tejo', date: addDaysISO(todayISO(), 60), location: 'Lisboa', distance_km: 10, race_type: 'estrada', status: 'agendada', target_time: '50:00', target_pace_seconds_per_km: 300, experience_level: 'medio' };
    localStorage.setItem('ironcoach:u:u1:prova-rascunho:p1', JSON.stringify({ name: 'Tejo mudado', savedAt: ANTIGO }));
    abre({ raceEvents: [prova], editingRaceId: 'p1' });
    const aviso = screen.getByTestId('draft-resumed');
    expect(campo('ra-nome-da-prova')).toHaveValue('Tejo mudado');
    await act(async () => { fireEvent.click(within(aviso).getByRole('button', { name: 'Começar de novo' })); });
    await waitFor(() => expect(campo('ra-nome-da-prova')).toHaveValue('Tejo'));
  });
});

describe('depois de guardar', () => {
  const PROVA = { id: 'p1', name: 'Tejo', date: addDaysISO(todayISO(), 60), location: 'Lisboa', distance_km: 10, race_type: 'estrada', status: 'agendada', experience_level: 'medio', race_priority: 'a' };
  const guardar = () => act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Guardar prova' })); });
  const preenche = () => {
    escreve('ra-nome-da-prova', 'Prova Teste');
    escreve('ra-data', addDaysISO(todayISO(), 60));
    escreve('ra-local', 'Porto');
    escreve('ra-distancia', '10');
    fireEvent.change(campo('ra-nivel-para-esta-prova'), { target: { value: 'medio' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sugere-me um tempo' }));
  };

  it('com «Prova guardada» à vista, mudar de separador não diz que há alterações por guardar', async () => {
    abre({ runs: CORRIDAS });
    preenche();
    expect(useAppStore.getState().navGuard).toBeTruthy();
    await guardar();
    expect(db.inserts).toHaveLength(1);
    expect(screen.getByText('Prova guardada')).toBeInTheDocument();
    expect(useAppStore.getState().navGuard).toBeFalsy();
    act(() => { useAppStore.getState().setActiveTab('coach'); });
    expect(screen.queryByText(/alterações por guardar/i)).toBeNull();
  });
  it('a sugestão não passa para a prova gravada: mudar a distância não lhe muda o objetivo', async () => {
    abre({ runs: CORRIDAS });
    preenche();
    const tempo = campo('ra-objetivo-tempo-total').value;
    await guardar();
    // «Prova guardada» à vista; o hub da prova fica neste mesmo ecrã.
    act(() => { useAppStore.setState({ raceEvents: [{ ...PROVA, target_time: tempo, target_pace_seconds_per_km: 330 }], editingRaceId: 'p1' }); });
    await waitFor(() => expect(campo('ra-nome-da-prova')).toHaveValue('Tejo'));
    escreve('ra-distancia', '21,0975');
    expect(campo('ra-objetivo-tempo-total')).toHaveValue(tempo);
  });
});

describe('o aviso do conflito com o plano', () => {
  it('leva à prioridade, com «Mais dados» aberto', async () => {
    const date = addDaysISO(todayISO(), 30);
    abre({
      raceEvents: [{ id: 'p1', name: 'Maratona do Porto', date: addDaysISO(todayISO(), 50), distance_km: 42.195, race_type: 'estrada', status: 'agendada' }],
      coachPlans: [{ id: 'pl', status: 'aceite', race_id: 'p1', period_start: todayISO(), period_end: addDaysISO(todayISO(), 50) }],
    });
    escreve('ra-data', date);
    // Com um plano aceite, a prova nova começa «Secundária» (17.ª crítica); o aviso é de quem a faz principal.
    fireEvent.change(campo('ra-prioridade-desta-prova'), { target: { value: 'a' } });
    expect(screen.getByTestId('ra-mais-dados').open).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Mudar a prioridade' }));
    await waitFor(() => expect(campo('ra-prioridade-desta-prova')).toHaveFocus());
    expect(screen.getByTestId('ra-mais-dados').open).toBe(true);
  });
});

describe('os nomes dos erros têm um só estilo', () => {
  it('«Marcar prova» sem artigos, como os outros formulários', () => {
    abre();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar prova' }));
    expect(screen.getByTestId('save-error-text')).toHaveTextContent(/^Faltam: data, local e mais \d\.$/);
  });
});

describe('as parciais', () => {
  it('a folga nunca é menor do que 50 m e 5 s', () => {
    expect(splitOverRunProblem({ splitKm: '0.44', runKm: '0.4' })).toBeNull();
    expect(splitOverRunProblem({ splitKm: '0.45', runKm: '0.4' })).toBeNull();
    expect(splitOverRunProblem({ splitKm: '0.46', runKm: '0.4' })).toMatch(/mais do que a corrida/);
    expect(splitOverRunProblem({ splitKm: '10.5', runKm: '10' })).toBeNull();
    expect(splitOverRunProblem({ splitKm: '10.6', runKm: '10' })).toMatch(/mais do que a corrida/);
    expect(splitOverTimeProblem({ splitText: '1:05', runSeconds: 60 })).toBeNull();
    expect(splitOverTimeProblem({ splitText: '1:06', runSeconds: 60 })).toMatch(/demora mais/);
  });
  it('uma parcial antiga fica isenta depois de se apagar a de cima, e a nova que fica no lugar dela não', async () => {
    const run = { id: 'r1', date: addDaysISO(todayISO(), -2), kind: 'treino', training_type: 'continuo', name: 'Antiga', distance_km: 5, duration_seconds: 1500, details: { splits: [{ distance_km: 1, time_seconds: 300 }, { distance_km: 9, time_seconds: 4000 }] } };
    useAppStore.setState({ runs: [run] });
    monta(<RunRegistration runIdToEdit="r1" onClose={() => {}} />);
    const km = (i) => campo(`rr-parcial-km-${i}`);
    expect(km(1)).not.toHaveAttribute('data-problem');
    const linha = km(0).closest('[data-testid="field-row"]');
    fireEvent.click(within(linha).getAllByRole('button').at(-1));
    expect(km(0)).toHaveValue('9');
    expect(km(0)).not.toHaveAttribute('data-problem');
    expect(campo('rr-parcial-tempo-0')).not.toHaveAttribute('data-problem');
    // Mudar só o tempo não volta a travar a distância antiga.
    escreve('rr-parcial-tempo-0', '20:00');
    expect(km(0)).not.toHaveAttribute('data-problem');
    // Uma nova com os mesmos números é um valor escrito agora.
    fireEvent.click(screen.getByRole('button', { name: /Adicionar parcial/ }));
    escreve('rr-parcial-km-1', '9');
    expect(km(1).getAttribute('data-problem')).toMatch(/mais do que a corrida/);
  });
});

describe('uma prova antiga acima de uma hora por quilómetro', () => {
  it('por mexer não trava; mexida, sim', async () => {
    const date = addDaysISO(todayISO(), -20);
    const prova = { id: 'p1', name: 'Vertical', date, distance_km: 2, race_type: 'trail', status: 'concluida' };
    const run = { id: 'r1', race_id: 'p1', date, kind: 'competicao', name: 'Vertical', distance_km: 2.1, duration_seconds: 9000, details: { official_time_seconds: 9000 } };
    useAppStore.setState({ raceEvents: [prova], runs: [run] });
    monta(<RunRegistration runIdToEdit="r1" onClose={() => {}} />);
    expect(screen.getByTestId('race-mode-header')).toBeInTheDocument();
    expect(campo('rr-tempo-oficial')).toHaveValue('2:30:00');
    expect(campo('rr-tempo-oficial')).not.toHaveAttribute('data-problem');
    expect(campo('rr-duracao')).not.toHaveAttribute('data-problem');
    escreve('rr-tempo-oficial', '2:40:00');
    expect(campo('rr-tempo-oficial').getAttribute('data-problem')).toMatch(/mais de uma hora por quilómetro/);
  });
});
