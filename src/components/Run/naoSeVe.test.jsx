import React from 'react';
import { render, screen, fireEvent, waitFor, act, within, cleanup } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useAppStore } from '../../store';
import RunRegistration from './RunRegistration';
import { setDesignV2 } from '../../utils/designV2';
import { todayISO } from '../../lib/utils';
import { ToastProvider } from '../shared/ToastProvider';
import { relogioAoMeioDia } from '../../test/relogioMeioDia';

// Os registos escrevem horas de hoje («07:15»): de madrugada seriam horas futuras (testes da madrugada).
relogioAoMeioDia();

/* Mocks do critica2. */
vi.setConfig({ testTimeout: 15000 });

vi.mock('../../utils/firstRecord', () => ({ firstRecordMoment: () => null }));
vi.mock('@formulas/runRecord.ts', () => ({ runRecordMoment: () => null }));

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: () => ({
      insert: () => ({ select: () => ({ single: () => Promise.resolve({ data: null, error: null }) }) }),
      update: () => ({ eq: () => Promise.resolve({ error: null }) }),
      delete: () => ({ eq: () => ({ eq: () => Promise.resolve({ error: null }) }) }),
    }),
    storage: {
      from: () => ({
        upload: (path) => Promise.resolve({ data: { path }, error: null }),
        createSignedUrl: (path) => Promise.resolve({ data: { signedUrl: `https://signed/${path}` }, error: null }),
        createSignedUrls: (paths) => Promise.resolve({ data: paths.map((p) => ({ signedUrl: `https://signed/${p}` })), error: null }),
        remove: () => Promise.resolve({ data: null, error: null }),
      }),
    },
  },
  invokeEdgeFunctionWithTimeout: (...args) => mocks.invoke(...args),
}));
vi.mock('../../lib/image', () => ({
  compressImage: () => Promise.resolve({ dataUrl: 'data:image/jpeg;base64,AAA', base64: 'AAA' }),
}));

const PROFILE = { id: 'user-1' };
beforeEach(() => { window.localStorage.clear(); mocks.invoke.mockReset(); act(() => setDesignV2(true)); useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [], shoes: [], coachPlans: [], coachPlanItems: [], runRacePrefill: null }); });
afterEach(() => { cleanup(); act(() => setDesignV2(false)); });


/* Revisão de e3847db8 (bloqueava): nunca se envia o que não se vê. Os testes vão pelo pedido enviado. */
const lido = (preview) => ({ data: { preview }, error: null });
const T = (ms) => act(() => new Promise((r) => setTimeout(r, ms)));
const envios = () => mocks.invoke.mock.calls.filter((c) => c[0] === 'analyze-run' && c[1]?.body?.mode !== 'preview').map((c) => c[1].body);
const campo = (b, k) => b?.typed?.[k] ?? b?.[k];
const juntar = async (n) => {
  fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [new File([`p${n}`], `p${n}.jpg`, { type: 'image/jpeg' })] } });
  await screen.findByAltText(`Print ${n}`);
};
const ler = async (vezes) => {
  fireEvent.click(screen.getByRole('button', { name: /Ler e preencher|Ler os prints/ }));
  await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(vezes));
  await T(80);
};
const guardar = () => screen.getAllByRole('button', { name: /^Guardar (corrida|resultado)$/ }).at(-1);
const montar = () => render(<ToastProvider><RunRegistration onClose={vi.fn()} /></ToastProvider>);
const gravada = { data: { run: { id: 'run-n', name: 'Corrida', date: todayISO(), kind: 'treino', training_type: 'continuo', distance_km: 15, duration_seconds: 5400, details: {}, photo_paths: [] } }, error: null };

describe('corrida: no passo do print, o «Guardar» não envia o que não se vê (1)', () => {
  const ITEM = { id: 'it-15', kind: 'corrida', planned_date: todayISO(), target_distance_km: 15, target_duration: 5400, training_type: 'continuo', title: 'Rodagem 15 km' };
  beforeEach(() => useAppStore.setState({ planItemPrefill: ITEM, coachPlanItems: [ITEM], coachPlans: [] }));
  afterEach(() => useAppStore.setState({ planItemPrefill: null, coachPlanItems: [] }));

  it('do «Registar» do Início, sem tocar em nada: o «Guardar» está inativo, com o motivo, e não envia', async () => {
    mocks.invoke.mockResolvedValue(gravada);
    montar();
    expect(document.getElementById('rr-distancia')).toBeNull();
    const b = guardar();
    expect(b).toBeDisabled();
    expect(screen.getByTestId('reg-blocked-reason')).toHaveTextContent('Falta a distância e o tempo.');
    fireEvent.click(b);
    await T(50);
    expect(envios()).toHaveLength(0);
  });
  it('o contrário: «Preencher à mão» mostra os alvos do plano, e o «Guardar» envia esses', async () => {
    mocks.invoke.mockResolvedValue(gravada);
    montar();
    fireEvent.click(screen.getByTestId('v2-reg-manual'));
    expect(document.getElementById('rr-distancia').value).toBe('15');
    expect(document.getElementById('rr-duracao').value).toBe('1:30:00');
    fireEvent.click(guardar());
    await waitFor(() => expect(envios()).toHaveLength(1));
    expect(campo(envios()[0], 'distance_km')).toBe(15);
    expect(campo(envios()[0], 'duration_seconds')).toBe(5400);
  });
  it('com um print cuja leitura falhou, o ecrã fica no print: o «Guardar» está inativo e não envia', async () => {
    mocks.invoke.mockResolvedValueOnce({ data: null, error: 'x', status: 500 }).mockResolvedValue(gravada);
    montar();
    await juntar(1);
    await ler(1);
    expect(document.getElementById('rr-distancia')).toBeNull();
    const b = guardar();
    expect(b).toBeDisabled();
    fireEvent.click(b);
    await T(50);
    expect(envios()).toHaveLength(0);
  });
});

describe('corrida (prova): o mesmo no passo do print', () => {
  const PROVA = { id: 'race-1', name: 'Meia de Lisboa', date: todayISO(), distance_km: 21.1, race_type: 'meia', status: 'planeada' };
  beforeEach(() => useAppStore.setState({ raceEvents: [PROVA], runRacePrefill: { raceId: 'race-1' } }));
  afterEach(() => useAppStore.setState({ raceEvents: [], runRacePrefill: null }));
  it('com um print cuja leitura falhou: «Guardar resultado» inativo, e não envia', async () => {
    mocks.invoke.mockResolvedValueOnce({ data: null, error: 'x', status: 500 }).mockResolvedValue(gravada);
    montar();
    await juntar(1);
    await ler(1);
    expect(document.getElementById('rr-distancia')).toBeNull();
    const b = guardar();
    expect(b).toBeDisabled();
    fireEvent.click(b);
    await T(50);
    expect(envios()).toHaveLength(0);
  });
  it('o contrário: com a leitura a trazer valores, os campos ficam à vista', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 21.1, duration_seconds: 6000 }));
    montar();
    await juntar(1);
    await ler(1);
    expect(document.getElementById('rr-distancia')).not.toBeNull();
  });
});

/* 2: a hora, o tipo, as notas, o esforço, o nome e as sapatilhas contam como valor, lidos ou escritos. Ler, escrever,
   juntar outro print, a releitura falhar (a leitura sai do ecrã) e tirar os dois: os lidos saem; o que ele escreveu
   fica à vista e vai no pedido. */
describe('corrida: o que ele escreveu fora dos números também conta (2)', () => {
  const SAPATILHAS = [{ id: 'sh-1', name: 'Pegasus', status: 'ativa', km_total: 100 }];
  beforeEach(() => useAppStore.setState({ shoes: SAPATILHAS }));
  // Juntar outro print e a releitura falhar tira a leitura do ecrã; tirar os dois prints larga os lidos.
  const tirarTudo = async () => {
    await juntar(2);
    await ler(2);
    for (let i = 0; i < 2; i++) { fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' })); await T(30); }
  };
  const escrever = {
    notas: () => fireEvent.change(document.getElementById('rr-observacoes-opcional'), { target: { value: 'Pernas pesadas' } }),
    nome: () => fireEvent.change(document.getElementById('rr-nome-da-corrida'), { target: { value: 'Treino na serra' } }),
    hora: () => fireEvent.change(document.getElementById('rr-hora-da-corrida'), { target: { value: '07:15' } }),
    tipo: () => fireEvent.change(document.getElementById('rr-tipo-de-treino'), { target: { value: 'fartlek' } }),
    esforço: () => fireEvent.click(within(screen.getByTestId('v2-runreg-effort')).getByRole('button', { name: /^7/ })),
    sapatilhas: () => fireEvent.change(document.getElementById('rr-sapatilhas-opcional'), { target: { value: 'sh-1' } }),
  };
  const noPedido = {
    notas: (b) => expect(campo(b, 'notes')).toBe('Pernas pesadas'),
    nome: (b) => expect(campo(b, 'name')).toBe('Treino na serra'),
    // A hora não vai no pedido da corrida (grava-se a seguir, à parte): fica à vista.
    hora: () => expect(document.getElementById('rr-hora-da-corrida').value).toBe('07:15'),
    tipo: (b) => expect(campo(b, 'training_type')).toBe('fartlek'),
    esforço: (b) => expect(campo(b, 'effort_rpe')).toBe(7),
    sapatilhas: (b) => expect(campo(b, 'shoe_id')).toBe('sh-1'),
  };
  it.each(Object.keys(escrever))('%s escrito(a), tirar o print lido: os campos ficam à vista e vai no pedido', async (k) => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 10, duration_seconds: 3000 })).mockResolvedValueOnce({ data: null, error: 'x', status: 500 }).mockResolvedValue(gravada);
    montar();
    await juntar(1);
    await ler(1);
    escrever[k]();
    await T(20);
    await tirarTudo();
    expect(document.getElementById('rr-distancia')).not.toBeNull();
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '9' } });
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '45:00' } });
    fireEvent.click(guardar());
    await waitFor(() => expect(envios()).toHaveLength(1));
    noPedido[k](envios()[0]);
  });
  /* Com a releitura falhada, o formulário inteiro abre; depois fica aberto (revisão de fbad03ca, b), com os campos
     vazios, e o «Guardar» continua a não enviar. */
  it('o contrário: sem escrever nada, tirar o print lido deixa os campos vazios à vista, e o «Guardar» não envia', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 10, duration_seconds: 3000 })).mockResolvedValueOnce({ data: null, error: 'x', status: 500 }).mockResolvedValue(gravada);
    montar();
    await juntar(1);
    await ler(1);
    await tirarTudo();
    expect(document.getElementById('rr-distancia').value).toBe('');
    fireEvent.click(guardar());
    await T(50);
    expect(envios()).toHaveLength(0);
  });
});

/* 3: o D+ do plano numa secção fechada que diz «1 dado lido do relógio»: abre, porque vai no pedido. */
describe('corrida: a secção fechada abre se tiver um alvo do plano que vai no pedido (3)', () => {
  afterEach(() => useAppStore.setState({ planItemPrefill: null, coachPlanItems: [] }));
  const comItem = (extra) => {
    const ITEM = { id: 'it-d', kind: 'corrida', planned_date: todayISO(), target_distance_km: 12, training_type: 'continuo', title: 'Serra', ...extra };
    useAppStore.setState({ planItemPrefill: ITEM, coachPlanItems: [ITEM], coachPlans: [] });
  };
  it('com o D+ do plano: «Mais dados do relógio» abre, com o D+ à vista, e o D+ vai no pedido', async () => {
    comItem({ elevation_gain_m: 300 });
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 12.4, duration_seconds: 4000, avg_heart_rate_bpm: 150 })).mockResolvedValue(gravada);
    montar();
    await juntar(1);
    await ler(1);
    expect(screen.getByTestId('v2-reg-more')).toHaveAttribute('open');
    expect(document.getElementById('rr-desnivel-subida-m').value).toBe('300');
    fireEvent.click(guardar());
    await waitFor(() => expect(envios()).toHaveLength(1));
    expect(campo(envios()[0], 'elevation_gain_m')).toBe(300);
  });
  it('o contrário: sem alvo lá dentro, fica fechada', async () => {
    comItem({});
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 12.4, duration_seconds: 4000, avg_heart_rate_bpm: 150 }));
    montar();
    await juntar(1);
    await ler(1);
    expect(screen.getByTestId('v2-reg-more')).not.toHaveAttribute('open');
  });
});

/* Revisão de fbad03ca, a (bloqueava): aberta e fechada à mão, «Mais dados do relógio» não abria com o D+ do plano ou da
   prova que chegava a seguir, e o D+ ia no pedido sem se ver. Um alvo novo no D+ abre-a outra vez. */
describe('corrida: um alvo novo no D+ abre outra vez a secção fechada à mão (a)', () => {
  afterEach(() => useAppStore.setState({ planItemPrefill: null, coachPlanItems: [], raceEvents: [] }));
  const abrirEFechar = async () => {
    const s = within(screen.getByTestId('v2-reg-more')).getByText(/Mais dados do relógio|lidos? do relógio/);
    const d = screen.getByTestId('v2-reg-more');
    d.open = true; fireEvent(d, new Event('toggle')); await T(10);
    d.open = false; fireEvent(d, new Event('toggle')); await T(10);
    expect(s).toBeTruthy();
    expect(d).not.toHaveAttribute('open');
  };
  it('treino: ler, abrir e fechar, «Usar o plano» com D+ 123: a secção abre, e o D+ que vai no pedido está à vista', async () => {
    const ITEM = { id: 'it-d', plan_id: 'p1', kind: 'corrida', planned_date: todayISO(), target_distance_km: 10, training_type: 'continuo', status: 'pendente', title: 'Serra', elevation_gain_m: 123 };
    useAppStore.setState({ coachPlanItems: [ITEM], coachPlans: [{ id: 'p1', status: 'aceite', period_start: '2026-01-01', period_end: '2028-01-30' }] });
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 10, duration_seconds: 3000 })).mockResolvedValue(gravada);
    montar();
    await juntar(1);
    await ler(1);
    await abrirEFechar();
    fireEvent.click(screen.getAllByRole('button', { name: /^Usar o plano: / })[0]); await T(20);
    expect(screen.getByTestId('v2-reg-more')).toHaveAttribute('open');
    expect(document.getElementById('rr-desnivel-subida-m').value).toBe('123');
    fireEvent.click(guardar());
    await waitFor(() => expect(envios()).toHaveLength(1));
    expect(campo(envios()[0], 'elevation_gain_m')).toBe(123);
  });
  it('prova: ler, abrir e fechar, escolher a prova com D+ 123: a secção abre', async () => {
    const PROVA = { id: 'race-d', name: 'Trail', date: todayISO(), distance_km: 10, elevation_gain_m: 123, race_type: 'trail', status: 'agendada' };
    useAppStore.setState({ raceEvents: [PROVA] });
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 10, duration_seconds: 3000, calories: 600 })).mockResolvedValue(gravada);
    montar();
    await juntar(1);
    await ler(1);
    fireEvent.click(screen.getByRole('button', { name: /^Prova$/ })); await T(10);
    await abrirEFechar();
    fireEvent.change(document.getElementById('rr-qual-prova'), { target: { value: 'race-d' } }); await T(20);
    expect(screen.getByTestId('v2-reg-more')).toHaveAttribute('open');
    expect(document.getElementById('rr-desnivel-subida-m').value).toBe('123');
  });
  it('o contrário: fechada outra vez à mão depois do alvo, fica fechada', async () => {
    const ITEM = { id: 'it-d', plan_id: 'p1', kind: 'corrida', planned_date: todayISO(), target_distance_km: 10, training_type: 'continuo', status: 'pendente', title: 'Serra', elevation_gain_m: 123 };
    useAppStore.setState({ coachPlanItems: [ITEM], coachPlans: [{ id: 'p1', status: 'aceite', period_start: '2026-01-01', period_end: '2028-01-30' }] });
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 10, duration_seconds: 3000 }));
    montar();
    await juntar(1);
    await ler(1);
    fireEvent.click(screen.getAllByRole('button', { name: /^Usar o plano: / })[0]); await T(20);
    await abrirEFechar();
    expect(screen.getByTestId('v2-reg-more')).not.toHaveAttribute('open');
  });
});

/* Revisão de 1a2d781f, 8d: o formulário inteiro tem outra secção, «Mais dados (frequência cardíaca, cadência, desnível…)».
   Aberta e fechada à mão, «Usar o plano» com D+ 123 deixava-a fechada e o valor ia no pedido («1 preenchido» não chega). */
describe('corrida: um alvo novo no D+ abre também «Mais dados» do formulário inteiro (8d)', () => {
  afterEach(() => useAppStore.setState({ planItemPrefill: null, coachPlanItems: [], raceEvents: [], coachPlans: [] }));
  const ITEM = { id: 'it-d', plan_id: 'p1', kind: 'corrida', planned_date: todayISO(), target_distance_km: 10, training_type: 'continuo', status: 'pendente', title: 'Serra', elevation_gain_m: 123 };
  const PROVA = { id: 'race-d', name: 'Trail', date: todayISO(), distance_km: 10, elevation_gain_m: 123, race_type: 'trail', status: 'agendada' };
  const secao = () => screen.getByTestId('v2-reg-step5');
  const abrirEFechar = async () => {
    const d = secao();
    d.open = true; fireEvent(d, new Event('toggle')); await T(10);
    d.open = false; fireEvent(d, new Event('toggle')); await T(10);
    expect(d).not.toHaveAttribute('open');
  };
  const aMao = async () => {
    montar();
    fireEvent.click(screen.getByRole('button', { name: 'Preencher à mão' })); await T(10);
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '10' } });
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '50:00' } }); await T(10);
  };
  const releituraFalhada = async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 10, duration_seconds: 3000 })).mockResolvedValueOnce({ data: null, error: 'x', status: 500 });
    montar();
    await juntar(1);
    await ler(1);
    await juntar(2);
    await ler(2);
    expect(document.getElementById('rr-distancia')).not.toBeNull();
  };
  const escolheAlvo = async (kind) => {
    if (kind === 'treino') fireEvent.click(screen.getAllByRole('button', { name: /^Usar o plano: / })[0]);
    else fireEvent.change(document.getElementById('rr-qual-prova'), { target: { value: 'race-d' } });
    await T(20);
  };
  it.each([
    ['treino', '«Preencher à mão»'], ['treino', 'a releitura falhada'], ['prova', '«Preencher à mão»'], ['prova', 'a releitura falhada'],
  ])('%s, com %s: abrir e fechar «Mais dados», o alvo com D+ 123: a secção abre, e o D+ que vai no pedido está à vista', async (kind, via) => {
    if (kind === 'treino') useAppStore.setState({ coachPlanItems: [ITEM], coachPlans: [{ id: 'p1', status: 'aceite', period_start: '2026-01-01', period_end: '2028-01-30' }] });
    else useAppStore.setState({ raceEvents: [PROVA] });
    mocks.invoke.mockReset();
    if (via === 'a releitura falhada') await releituraFalhada(); else await aMao();
    mocks.invoke.mockResolvedValue(gravada);
    if (kind === 'prova') { fireEvent.click(screen.getByRole('button', { name: /^Prova$/ })); await T(10); }
    await abrirEFechar();
    await escolheAlvo(kind);
    expect(secao()).toHaveAttribute('open');
    const dplus = document.getElementById('rr-desnivel-subida-m');
    expect(secao().contains(dplus)).toBe(true);
    expect(dplus.value).toBe('123');
    if (kind === 'prova') fireEvent.change(document.getElementById('rr-tempo-oficial'), { target: { value: '50:00' } });
    const n = envios().length;
    fireEvent.click(guardar());
    await waitFor(() => expect(envios().length).toBe(n + 1));
    /* Com a releitura falhada, o guardar vai pelos prints, e o alvo não segue em `typed` (já era assim antes): o que
       vai no pedido nunca é um valor escondido. */
    if (via === 'a releitura falhada') expect([123, null]).toContain(envios().at(-1).typed.elevation_gain_m);
    else expect(campo(envios().at(-1), 'elevation_gain_m')).toBe(123);
  });
  it('o contrário: fechada outra vez à mão depois do alvo, fica fechada', async () => {
    useAppStore.setState({ coachPlanItems: [ITEM], coachPlans: [{ id: 'p1', status: 'aceite', period_start: '2026-01-01', period_end: '2028-01-30' }] });
    await aMao();
    await escolheAlvo('treino');
    await abrirEFechar();
    expect(secao()).not.toHaveAttribute('open');
  });
});

/* Revisão de fbad03ca, b: depois de o formulário inteiro abrir, fica aberto até fechar o registo. Apagar o único valor
   para o reescrever voltava ao passo do print, e o que se escrevia a seguir perdia-se. */
describe('corrida: o formulário inteiro, uma vez aberto, fica aberto (b)', () => {
  it('ler, a releitura falha, tirar os prints, escrever a distância, apagá-la e reescrever: os campos ficam e vai no pedido', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 10, duration_seconds: 3000 })).mockResolvedValueOnce({ data: null, error: 'x', status: 500 }).mockResolvedValue(gravada);
    montar();
    await juntar(1);
    await ler(1);
    fireEvent.change(document.getElementById('rr-observacoes-opcional'), { target: { value: 'x' } }); await T(10);
    await juntar(2);
    await ler(2);
    for (let i = 0; i < 2; i++) { fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' })); await T(30); }
    fireEvent.change(document.getElementById('rr-observacoes-opcional'), { target: { value: '' } }); await T(20);
    expect(document.getElementById('rr-distancia')).not.toBeNull();
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '9' } });
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '45:00' } });
    fireEvent.click(guardar());
    await waitFor(() => expect(envios()).toHaveLength(1));
    expect(campo(envios()[0], 'distance_km')).toBe(9);
  });
});
