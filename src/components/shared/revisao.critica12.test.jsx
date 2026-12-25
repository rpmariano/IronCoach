import React from 'react';
import { render, screen, fireEvent, cleanup, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useAppStore } from '../../store';
import { setDesignV2 } from '../../utils/designV2';
import { addDaysISO, todayISO } from '../../lib/utils';
import { ToastProvider } from './ToastProvider';
import PaceCalculatorSheet from './PaceCalculatorSheet';
import { FieldInput } from './registration/Field';
import { numberFromText, numberTextProblem, textFromNumber } from '../../utils/numberText';
import { formatDuration, parseDurationToSeconds } from '../../utils/run';
import { declaredRaceProblems, splitSeconds, splitTimeProblem } from '../../utils/plausibleValues';
import GymRegistration from '../Gym/GymRegistration';
import Perfil from '../Perfil/Perfil';
import Onboarding from '../Onboarding/Onboarding';
import RunAgenda from '../Run/RunAgenda';
import RunRegistration from '../Run/RunRegistration';

/* A revisão do lote da 12.ª crítica. */
const db = vi.hoisted(() => ({ inserts: [], updates: [], insertResults: [], invoke: null }));
vi.mock('../../lib/supabase', () => {
  const q = { eq: () => q, in: () => q, gte: () => q, lte: () => q, select: () => q, order: () => q, limit: () => q, single: async () => ({ data: null, error: null }), maybeSingle: async () => ({ data: null, error: null }), then: (r, j) => Promise.resolve({ data: [], error: null }).then(r, j) };
  return {
    supabase: {
      auth: { getSession: async () => ({ data: { session: null } }) },
      rpc: async () => ({ data: [], error: null }),
      storage: { from: () => ({ createSignedUrls: async () => ({ data: [], error: null }) }) },
      from: (table) => ({
        ...q,
        insert: (row) => { db.inserts.push({ table, row }); const r = table === 'race_events' ? db.insertResults.shift() : null; return { ...q, select: () => ({ single: async () => r || { data: row, error: null } }) }; },
        update: (row) => ({ eq: (_c, id) => { db.updates.push({ table, id, row }); const done = { data: { id, status: 'agendada', ...row }, error: null }; return { select: () => ({ single: async () => done }), then: (r, j) => Promise.resolve(done).then(r, j) }; } }),
      }),
    },
    invokeEdgeFunctionWithTimeout: (...a) => db.invoke(...a),
    logAppEvent: () => {},
  };
});

const original = Element.prototype.scrollIntoView;
beforeEach(() => {
  localStorage.clear();
  db.inserts = []; db.updates = []; db.insertResults = [];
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
const escreveESai = (id, value) => { escreve(id, value); fireEvent.blur(campo(id)); };
const guardar = () => fireEvent.click(screen.getByRole('button', { name: /^(Guardar|Marcar prova|Tentar)/ }));
const DIA = addDaysISO(todayISO(), -3);
const corrida = (details, extra = {}) => ({ id: 'r1', kind: 'treino', training_type: 'continuo', name: 'Corrida', date: DIA, distance_km: 1, duration_seconds: 298, details, ...extra });
const abreCorrida = (run) => {
  useAppStore.setState({ runs: [run] });
  monta(<RunRegistration onClose={() => {}} runIdToEdit="r1" />);
};
const gravacoes = () => [...db.updates.filter((u) => u.table === 'runs'), ...db.invoke.mock.calls.filter((c) => c[0] === 'analyze-run')];

describe('uma parcial com décimos', () => {
  it('mostra-se ao segundo, e guardar sem mexer nos números grava, sem pedir reanálise', async () => {
    abreCorrida(corrida({ splits: [{ distance_km: 1, time_seconds: 298.3 }], max_pace_seconds_per_km: 241.6 }));
    expect(await screen.findByLabelText('Tempo da parcial 1')).toHaveValue('4:58');
    const botao = screen.getByRole('button', { name: /^Guardar/ });
    expect(botao).not.toHaveTextContent(/reanalisar/i);
    // Sem mudanças, «Guardar alterações» fica desativado (16.ª crítica, P3): muda-se só o nome, que não é analítico.
    escreve('rr-nome-da-corrida', 'Corrida B');
    guardar();
    await waitFor(() => expect(gravacoes()).toHaveLength(1));
    expect(db.invoke).not.toHaveBeenCalled();
    expect(screen.queryByTestId('save-error-text')).toBeNull();
  });
  it('o tempo e o tempo oficial com décimos não viram outro tempo', async () => {
    useAppStore.setState({ raceEvents: [{ id: 'p1', name: 'Meia', date: DIA, distance_km: 21.1, race_type: 'estrada', status: 'concluida' }] });
    abreCorrida(corrida({ official_time_seconds: 6300.4 }, { kind: 'competicao', race_id: 'p1', distance_km: 21.1, duration_seconds: 6302.6 }));
    await waitFor(() => expect(document.querySelector('input[value="1:45:00"]')).not.toBeNull());
    expect(document.querySelector('input[value="1:45:03"]')).not.toBeNull();
  });
  it('formatDuration arredonda, também ao minuto seguinte', () => {
    expect([298.3, 59.6, 3599.7, 0.2, null, undefined, '298.3'].map(formatDuration)).toEqual(['4:58', '1:00', '1:00:00', '', '', '', '4:58']);
  });
  it('o texto já gravado não trava', () => {
    expect(splitTimeProblem('4:58.3', '4:58.3')).toBeNull();
    expect(splitTimeProblem('4:58.3')).toMatch(/mm:ss/);
  });
});

describe('o desnível de cada parcial, lido dos prints', () => {
  const lida = () => corrida({ splits: [{ distance_km: 1, time_seconds: 300, elevation_gain_m: 12 }, { distance_km: 1, time_seconds: 298.3, elevation_gain_m: 0 }, { distance_km: 0.5, time_seconds: 150, elevation_gain_m: 7 }] }, { distance_km: 2.5, duration_seconds: 750 });
  const enviadas = () => db.invoke.mock.calls.at(-1)[1].body.splits;
  it('abrir a edição não pede reanálise por causa dele, e guardar não lhe toca', async () => {
    abreCorrida(lida());
    await screen.findByLabelText('Tempo da parcial 1');
    expect(screen.getByRole('button', { name: /^Guardar/ })).not.toHaveTextContent(/reanalisar/i);
    // Sem mudanças, «Guardar alterações» fica desativado (16.ª crítica, P3): muda-se só o nome, que não é analítico.
    escreve('rr-nome-da-corrida', 'Corrida B');
    guardar();
    await waitFor(() => expect(gravacoes()).toHaveLength(1));
    expect(db.invoke).not.toHaveBeenCalled();
    expect(db.updates[0].row).not.toHaveProperty('details.splits');
  });
  it('fica nas parciais em que a distância não mudou, e acompanha-as quando se remove uma', async () => {
    abreCorrida(lida());
    fireEvent.change(await screen.findByLabelText('Tempo da parcial 2'), { target: { value: '5:10' } });
    fireEvent.change(screen.getByLabelText('Distância da parcial 3 (km)'), { target: { value: '0,6' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remover parcial 1' }));
    guardar();
    await waitFor(() => expect(db.invoke).toHaveBeenCalled());
    expect(enviadas()).toEqual([{ distance_km: 1, time_seconds: 310, elevation_gain_m: 0 }, { distance_km: 0.6, time_seconds: 150 }]);
  });
  it('escrever a mesma distância outra vez não o perde', async () => {
    abreCorrida(lida());
    const km = await screen.findByLabelText('Distância da parcial 1 (km)');
    fireEvent.change(km, { target: { value: '' } });
    fireEvent.change(km, { target: { value: '1,0' } });
    fireEvent.change(screen.getByLabelText('Tempo da parcial 1'), { target: { value: '5:01' } });
    guardar();
    await waitFor(() => expect(db.invoke).toHaveBeenCalled());
    expect(enviadas()[0]).toEqual({ distance_km: 1, time_seconds: 301, elevation_gain_m: 12 });
  });
});

describe('as metas do Perfil', () => {
  it('«2.400» nas calorias e na água são 2400, escritos letra a letra; «2,400» pergunta', async () => {
    useAppStore.setState({ profile: { id: 'u1', calorie_goal: 2000, water_goal_ml: 2000 } });
    monta(<Perfil />);
    for (const id of ['perfil-calorias', 'perfil-agua']) {
      for (const t of ['2', '2.', '2.4', '2.40', '2.400']) escreve(id, t);
      fireEvent.blur(campo(id));
      expect(campo(id)).toHaveValue('2.400');
      expect(campo(id)).not.toHaveAttribute('aria-invalid');
    }
    fireEvent.click(campo('perfil-guardar'));
    await waitFor(() => expect(db.updates).toHaveLength(1));
    expect(db.updates[0].row).toMatchObject({ calorie_goal: 2400, water_goal_ml: 2400 });
    escreveESai('perfil-calorias', '2,400');
    expect(campo('perfil-calorias')).toHaveAccessibleDescription(/^Escreve 2400 ou 2,4/);
  });
  it('um decimal grava-se ao inteiro, como a coluna', async () => {
    useAppStore.setState({ profile: { id: 'u1', calorie_goal: 2000 } });
    monta(<Perfil />);
    escreveESai('perfil-calorias', '2400,5');
    fireEvent.click(campo('perfil-guardar'));
    await waitFor(() => expect(db.updates).toHaveLength(1));
    expect(db.updates[0].row.calorie_goal).toBe(2401);
  });
});

describe('uma parcial grava o que se validou', () => {
  it.each([['90s', 90], ['1h30', 5400], ['5:10', 310], ['5', 300]])('«%s» são %i segundos', (text, secs) => {
    expect(splitTimeProblem(text)).toBeNull();
    expect(splitSeconds(text)).toBe(secs);
  });
  it('«90s» chega à Carol como 90 segundos', async () => {
    abreCorrida(corrida({ splits: [{ distance_km: 1, time_seconds: 298 }] }));
    fireEvent.change(await screen.findByLabelText('Tempo da parcial 1'), { target: { value: '90s' } });
    guardar();
    await waitFor(() => expect(db.invoke).toHaveBeenCalled());
    expect(JSON.stringify(db.invoke.mock.calls[0])).toContain('"time_seconds":90}');
  });
});

describe('o objetivo «100:00» gravado pelo arranque', () => {
  const prova = { id: 'p1', name: 'Prova', date: addDaysISO(todayISO(), 60), location: 'Porto', distance_km: 21.1, race_type: 'estrada', race_priority: 'a', experience_level: 'medio', target_time: '100:00', target_time_seconds: 6000, target_pace_seconds_per_km: 284, status: 'agendada' };
  it('abre como 1:40:00 e deixa guardar só o nome', async () => {
    useAppStore.setState({ raceEvents: [prova], editingRaceId: 'p1' });
    monta(<RunAgenda onClose={() => {}} />);
    await waitFor(() => expect(campo('ra-objetivo-tempo-total')).toHaveValue('1:40:00'));
    escreve('ra-nome-da-prova', 'Prova nova');
    guardar();
    await waitFor(() => expect(db.updates).toHaveLength(1));
    expect(db.updates[0].row).toMatchObject({ name: 'Prova nova', target_time_seconds: 6000 });
  });
});

describe('um decimal gravado num campo inteiro', () => {
  it('a corrida guarda-se sem ir à Carol', async () => {
    abreCorrida(corrida({ calories_kcal: 450.4, sweat_loss_ml: 850.5, elevation_gain_m: 120.4, avg_heart_rate_bpm: 150.7, splits: [{ distance_km: 1, time_seconds: 298, elevation_gain_m: null }] }));
    await screen.findByLabelText('Tempo da parcial 1');
    // Sem mudanças, «Guardar alterações» fica desativado (16.ª crítica, P3): muda-se só o nome, que não é analítico.
    escreve('rr-nome-da-corrida', 'Corrida B');
    guardar();
    await waitFor(() => expect(gravacoes()).toHaveLength(1));
    expect(db.invoke).not.toHaveBeenCalled();
  });
  it('mudar as calorias continua a ir à Carol', async () => {
    abreCorrida(corrida({ calories_kcal: 450.4 }));
    await waitFor(() => expect(campo('rr-calorias-kcal')).toHaveValue('450,4'));
    escreve('rr-calorias-kcal', '460');
    guardar();
    await waitFor(() => expect(db.invoke).toHaveBeenCalled());
  });
  it('a subida total da prova com três casas não abre multiplicada por mil', async () => {
    useAppStore.setState({ raceEvents: [{ id: 'p1', name: 'Trail', date: addDaysISO(todayISO(), 60), location: 'Porto', distance_km: 21.1, race_type: 'trail', elevation_gain_m: 850.125, race_priority: 'a', experience_level: 'medio', target_time: '3:00:00', target_time_seconds: 10800, target_pace_seconds_per_km: 512, status: 'agendada' }], editingRaceId: 'p1' });
    monta(<RunAgenda onClose={() => {}} />);
    await waitFor(() => expect(campo('ra-d-desnivel-m')).toHaveValue('850'));
    escreve('ra-nome-da-prova', 'Trail 2');
    guardar();
    await waitFor(() => expect(db.updates).toHaveLength(1));
    expect(db.updates[0].row.elevation_gain_m).toBe(850);
  });
});

describe('os inteiros com milhares', () => {
  it('«1,200» pede confirmação; «1.200» são 1200; um decimal gravado não fica ilegível', () => {
    expect(numberFromText('metros', '1,200')).toBeNull();
    expect(numberTextProblem('metros', '1,200')).toBe('Escreve 1200 ou 1,2: «1,200» tanto pode ser um como o outro.');
    expect(numberFromText('metros', '1.200')).toBe('1200');
    expect(numberFromText('metros', '1,2')).toBe('1.2');
    expect(numberFromText('metros', '0,500')).toBe('0.500');
    expect(numberFromText('decimal', '1,200')).toBe('1.200');
    expect(textFromNumber(450.125, 'metros')).toBe('450,1');
    expect(textFromNumber(450.125)).toBe('450,125');
  });
  it('o campo diz a frase ao sair e cala-se ao corrigir', () => {
    const onValue = vi.fn();
    const Campo = () => { const [v, setV] = React.useState(''); return <FieldInput id="c" number="metros" value={v} onChange={(e) => { setV(e.target.value); onValue(e.target.value); }} />; };
    render(<Campo />);
    escreveESai('c', '1,200');
    expect(onValue).toHaveBeenLastCalledWith('');
    expect(campo('c')).toHaveValue('1,200');
    expect(campo('c')).toHaveAccessibleDescription(/^Escreve 1200 ou 1,2/);
    fireEvent.input(campo('c'), { target: { value: '1200' } });
    expect(onValue).toHaveBeenLastCalledWith('1200');
    expect(campo('c')).not.toHaveAttribute('aria-invalid');
  });
  it('as calorias, os passos e a perda de suor são texto, com o teclado dos números', async () => {
    abreCorrida(corrida({ calories_kcal: 450, total_steps: 9000, sweat_loss_ml: 850 }));
    await waitFor(() => expect(campo('rr-passos-totais')).toHaveValue('9000'));
    for (const id of ['rr-calorias-kcal', 'rr-passos-totais', 'rr-perda-transpiracao-ml']) {
      expect(campo(id)).toHaveAttribute('type', 'text');
      expect(campo(id)).toHaveAttribute('inputmode', 'numeric');
    }
    escreveESai('rr-passos-totais', '12.500');
    expect(campo('rr-passos-totais')).not.toHaveAttribute('aria-invalid');
    cleanup();
    useAppStore.setState({ gymSessions: [{ id: 'g1', name: 'Treino', date: DIA, categories: ['forca'], duration_seconds: 3600, calories_burned: 350, workout_session_sets: [] }] });
    monta(<GymRegistration onClose={() => {}} sessionIdToEdit="g1" />);
    await waitFor(() => expect(campo('gr-calorias-kcal')).toHaveAttribute('type', 'text'));
    escreveESai('gr-calorias-kcal', '1.200');
    expect(campo('gr-calorias-kcal')).not.toHaveAttribute('aria-invalid');
  });
  it('na subida total da prova também', async () => {
    useAppStore.setState({ openCreationMode: 'race' });
    monta(<RunAgenda onClose={() => {}} />);
    escreve('ra-tipo', 'trail');
    escreveESai('ra-d-desnivel-m', '1,200');
    expect(screen.getByTestId('ra-erro-elevation')).toHaveTextContent('Escreve 1200 ou 1,2');
  });
});

describe('a calculadora de ritmo', () => {
  it('a meio da escrita não dá erro; ao sair do campo dá, e cala-se ao corrigir', () => {
    render(<PaceCalculatorSheet onClose={() => {}} />);
    const ritmo = screen.getByLabelText('Ritmo');
    // «45» são 45 minutos (revisão da ligação ao plano, 4: um ou dois algarismos são minutos), fora do limite.
    fireEvent.change(ritmo, { target: { value: '45' } });
    expect(screen.queryByTestId('pace-problema')).toBeNull();
    expect(ritmo).not.toHaveAttribute('aria-invalid');
    fireEvent.blur(ritmo);
    expect(screen.getByTestId('pace-problema')).toHaveTextContent('Escreve um ritmo entre 1:30 e 30:00 por km.');
    expect(ritmo).toHaveAttribute('aria-invalid', 'true');
    fireEvent.change(ritmo, { target: { value: '453' } });
    expect(screen.queryByTestId('pace-problema')).toBeNull();
  });
  it('um tempo já escrito não acusa erro enquanto se escreve a distância', () => {
    render(<PaceCalculatorSheet onClose={() => {}} />);
    const km = screen.getByLabelText('Distância em quilómetros');
    fireEvent.change(screen.getByLabelText('Tempo total'), { target: { value: '14500' } });
    fireEvent.blur(screen.getByLabelText('Tempo total'));
    fireEvent.change(km, { target: { value: '2' } });
    expect(screen.queryByTestId('pace-problema')).toBeNull();
    fireEvent.blur(km);
    expect(screen.getByTestId('pace-problema')).toHaveTextContent('Para 2 km');
  });
});

describe('a prova do arranque', () => {
  const PROXIMA = addDaysISO(todayISO(), 90);
  const ateAProva = (props = {}) => {
    monta(<Onboarding onDone={() => {}} {...props} />);
    const clica = (nome) => fireEvent.click(screen.getByRole('button', { name: nome }));
    // A reentrada já começa em «Quem és» (17.ª crítica).
    if (!props.reentry) clica('Vamos a isso');
    for (let i = 0; i < 10 && screen.getByTestId('onboarding').dataset.step !== 'prova'; i += 1) {
      clica(['objetivo', 'como-corres'].includes(screen.getByTestId('onboarding').dataset.step) ? 'Saltar' : 'Continuar');
    }
    return clica;
  };
  const preenche = (data = PROXIMA) => {
    const põe = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
    põe(/Nome da prova/, 'Meia de Lisboa');
    põe(/Data/, data);
    põe(/Distância/, '21,1');
    põe(/Local/, 'Lisboa');
    põe(/Objetivo de tempo/, '100:00');
  };

  it('se a gravação falha, o formulário abre preenchido e guarda-a com o mesmo id', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    db.insertResults = [{ data: null, error: { message: 'Failed to fetch' } }, { data: null, error: { code: '23505', message: 'duplicate key value' } }];
    const clica = ateAProva();
    preenche();
    clica('Continuar');
    clica('Ver o Início primeiro');
    await waitFor(() => expect(useAppStore.getState().openCreationMode).toBe('race'));
    cleanup();
    monta(<RunAgenda onClose={() => {}} />);
    expect(campo('ra-nome-da-prova')).toHaveValue('Meia de Lisboa');
    expect(campo('ra-data')).toHaveValue(PROXIMA);
    expect(campo('ra-local')).toHaveValue('Lisboa');
    expect(campo('ra-distancia')).toHaveValue('21.1');
    expect(campo('ra-objetivo-tempo-total')).toHaveValue('1:40:00');
    expect(campo('ra-objetivo-pace')).toHaveValue('4:44');
    escreve('ra-nivel-para-esta-prova', 'medio');
    guardar();
    await waitFor(() => expect(db.updates.filter((u) => u.table === 'race_events')).toHaveLength(1));
    const ids = db.inserts.filter((i) => i.table === 'race_events').map((i) => i.row.id);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(ids[1]).toBe(ids[0]);
    expect(useAppStore.getState().raceEvents.map((r) => r.id)).toEqual([ids[0]]);
  });
  it('se a gravação falha ao sair para a Carol, o formulário abre na mesma, e a conversa espera por ele', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    db.insertResults = [{ data: null, error: { message: 'Failed to fetch' } }];
    const clica = ateAProva();
    preenche();
    clica('Continuar');
    clica('Combinar o meu plano');
    await waitFor(() => expect(useAppStore.getState().openCreationMode).toBe('race'));
    const { id } = db.inserts.find((i) => i.table === 'race_events').row;
    expect(useAppStore.getState()).toMatchObject({ activeTab: 'coach', coachIntent: 'onboarding_start', racePrefill: { name: 'Meia de Lisboa', new_id: id } });
  });
  it.each(['Ver o Início primeiro', 'Combinar o meu plano'])('rever o arranque com uma jornada do Troféu marcada, sem objetivo: «%s» não abre outra prova', async (saida) => {
    const jornada = { id: 'j1', cup_round_id: 'c1', name: 'Jornada 3', date: PROXIMA, location: 'Lisboa', distance_km: 10, race_type: 'estrada', target_time: null, target_time_seconds: null, status: 'agendada' };
    useAppStore.setState({ raceEvents: [jornada] });
    const onDone = vi.fn();
    const clica = ateAProva({ reentry: true, onDone });
    expect(screen.getByLabelText(/Nome da prova/)).toHaveValue('Jornada 3');
    clica('Continuar');
    clica(saida);
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(useAppStore.getState()).toMatchObject({ openCreationMode: null, racePrefill: null, raceEvents: [jornada] });
    expect(db.inserts.filter((i) => i.table === 'race_events')).toEqual([]);
  });
  it('um toque duplo no fecho: a segunda gravação, recusada pelo mesmo id, conta como feita', async () => {
    db.insertResults = [{ data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "race_events_pkey"' } }];
    const clica = ateAProva();
    preenche();
    clica('Continuar');
    clica('Ver o Início primeiro');
    await waitFor(() => expect(useAppStore.getState().raceEvents).toHaveLength(1));
    const { id } = db.inserts.find((i) => i.table === 'race_events').row;
    expect(useAppStore.getState().raceEvents[0]).toMatchObject({ id, name: 'Meia de Lisboa', status: 'agendada' });
    expect(useAppStore.getState().openCreationMode).toBeNull();
  });
  it('vinda do arranque, mudar a distância no formulário refaz o ritmo, não o objetivo', async () => {
    useAppStore.setState({ openCreationMode: 'race', racePrefill: { name: 'Meia', date: PROXIMA, distance_km: '21.1', race_type: 'estrada', location: 'Lisboa', target_time: '1:45:00' } });
    monta(<RunAgenda onClose={() => {}} />);
    expect(campo('ra-objetivo-pace')).toHaveValue('4:59');
    escreve('ra-distancia', '10');
    expect(campo('ra-objetivo-pace')).toHaveValue('10:30');
    escreve('ra-nivel-para-esta-prova', 'medio');
    guardar();
    await waitFor(() => expect(db.inserts).toHaveLength(1));
    expect(db.inserts[0].row).toMatchObject({ distance_km: 10, target_time_seconds: 6300, target_pace_seconds_per_km: 630 });
  });
  it('gravada, a saída para a Carol não abre formulário nenhum', async () => {
    const clica = ateAProva();
    preenche();
    clica('Continuar');
    clica('Combinar o meu plano');
    await waitFor(() => expect(useAppStore.getState().coachIntent).toBe('onboarding_start'));
    expect(useAppStore.getState().raceEvents).toHaveLength(1);
    expect(useAppStore.getState().openCreationMode).toBeNull();
  });
  it('uma data passada não manda para «Registar corrida», que ali não existe', () => {
    expect(declaredRaceProblems({ race_date: addDaysISO(todayISO(), -1) }).race_date).toBe('Esta data já passou. Indica o dia de uma prova que ainda vais correr.');
  });
  it('«Saltar sem marcar esta prova» não aparece quando ela já está marcada', () => {
    ateAProva();
    act(() => useAppStore.setState({ raceEvents: [{ id: 'p1', name: 'Meia de Lisboa', date: PROXIMA, distance_km: 21.1 }] }));
    expect(screen.getByRole('button', { name: 'Ainda não tenho prova marcada' })).toBeInTheDocument();
    preenche();
    expect(screen.queryByRole('button', { name: 'Saltar sem marcar esta prova' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ainda não tenho prova marcada' })).toBeNull();
    fireEvent.change(screen.getByLabelText(/Nome da prova/), { target: { value: 'Outra' } });
    expect(screen.getByRole('button', { name: 'Saltar sem marcar esta prova' })).toBeInTheDocument();
  });
});

it('parseDurationToSeconds continua a ler os tempos da máscara', () => {
  expect(['4:58', '1:40:00', '100:00'].map(parseDurationToSeconds)).toEqual([298, 6000, 6000]);
});

/* Revisão do 16.º lote, B3: uma corrida ligada à prova só pela data, aberta pelo hub, liga-se ao guardar.
   É uma alteração: «Guardar alterações» não pode ficar desativado. */
describe('ligar uma corrida à prova pelo hub', () => {
  it('conta como alteração: «Guardar alterações» ativo, e tocar nele grava', async () => {
    useAppStore.setState({
      raceEvents: [{ id: 'p1', name: 'Meia', date: DIA, distance_km: 21.1, race_type: 'estrada', status: 'concluida' }],
      runRacePrefill: { raceId: 'p1' },
    });
    abreCorrida(corrida({ official_time_seconds: 6300, race_type: '21k' }, { kind: 'competicao', distance_km: 21.1, duration_seconds: 6302 }));
    const botao = await screen.findByRole('button', { name: /^Guardar alterações/ });
    expect(botao).toBeEnabled();
    guardar();
    await waitFor(() => expect(gravacoes().length).toBeGreaterThan(0));
  });
});
