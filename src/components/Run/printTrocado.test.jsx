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

/* Revisão do bloco A, 2 (já existia em master): lia um print errado, tirava-o, lia o certo e ficavam os
   valores do errado, com «Já tinhas escrito esses valores. Ficaram os teus.», que era falso. A regra da
   avaliação: cada campo sabe se foi lido ou escrito; o que ele escreveu nunca se perde. */
const lido = (preview) => ({ data: { preview }, error: null });
const juntar = async (n) => {
  fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [new File([`p${n}`], `p${n}.jpg`, { type: 'image/jpeg' })] } });
  await screen.findByAltText(`Print ${n}`);
};
const ler = async (vezes) => {
  fireEvent.click(screen.getByRole('button', { name: /Ler e preencher|Ler os prints/ }));
  await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(vezes));
  await act(() => new Promise((r) => setTimeout(r, 80)));
};
const dist = () => document.getElementById('rr-distancia')?.value ?? null;
const fc = () => document.getElementById('rr-fc-media-bpm')?.value ?? null;

describe('corrida: o print trocado', () => {
  it('tirar o print errado larga os valores dele; o certo entra sem «Ficaram os teus»', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 21.1, avg_heart_rate_bpm: 160 })).mockResolvedValueOnce(lido({ distance_km: 10 }));
    render(<RunRegistration onClose={vi.fn()} />);
    await juntar(1);
    await ler(1);
    expect(dist()).toBe('21,1');
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await waitFor(() => expect(dist()).toBe(''));
    expect(fc() ?? '').toBe('');
    await juntar(1);
    await ler(2);
    expect(dist()).toBe('10');
    expect(fc() ?? '').toBe('');
    expect(screen.queryByText(/Ficaram os teus|já tinhas escrito/)).toBeNull();
  });

  it('reler sem tirar: os lidos intactos dão lugar aos novos; os que a nova leitura não traz ficam', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 21.1, avg_heart_rate_bpm: 160 })).mockResolvedValueOnce(lido({ distance_km: 10 }));
    render(<RunRegistration onClose={vi.fn()} />);
    await juntar(1);
    await ler(1);
    await juntar(2);
    await ler(2);
    expect(dist()).toBe('10');
    expect(fc()).toBe('160');
    expect(screen.queryByText(/Ficaram os teus|já tinhas escrito/)).toBeNull();
  });

  /* Revisão do print trocado, 3.ª ronda, 3: os valores esperavam pela nova leitura, e uma releitura que falhava ou
     vinha vazia gravava o valor do print que saiu. Agora saem no momento em que se tira o print. */
  it('dois lidos, sai um: os valores dele saem logo, e a nova leitura traz os seus', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 21.1, avg_heart_rate_bpm: 160 })).mockResolvedValueOnce(lido({ distance_km: 10 }));
    render(<RunRegistration onClose={vi.fn()} />);
    await juntar(1);
    await juntar(2);
    await ler(1);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(dist()).toBe('');
    expect(fc() ?? '').toBe('');
    await ler(2);
    expect(dist()).toBe('10');
    expect(fc() ?? '').toBe('');
  });

  it.each([
    ['falha', { data: null, error: 'x', status: 500 }],
    ['vem vazia', { data: { preview: {} }, error: null }],
  ])('dois lidos, sai um, e a releitura %s: o valor do print que saiu não volta', async (_n, res) => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 21.1, avg_heart_rate_bpm: 160 })).mockResolvedValueOnce(res);
    render(<RunRegistration onClose={vi.fn()} />);
    await juntar(1);
    await juntar(2);
    await ler(1);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await act(() => new Promise((r) => setTimeout(r, 50)));
    await ler(2);
    // Com a leitura falhada, o formulário pode estar fechado: abre-se para ver o valor.
    const manual = screen.queryByTestId('v2-reg-manual') || screen.queryByRole('button', { name: /Preencher à mão|Escrever/ });
    if (manual && !dist()) fireEvent.click(manual);
    expect(dist()).toBe('');
    expect(fc() ?? '').toBe('');
  });

  it('o caminho contrário: dois lidos, ele corrige a distância, sai um: a dele fica', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 21.1, avg_heart_rate_bpm: 160 }));
    render(<RunRegistration onClose={vi.fn()} />);
    await juntar(1);
    await juntar(2);
    await ler(1);
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '21' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(dist()).toBe('21');
  });

  it('o caminho contrário: o que ele escreveu fica, sempre, e só isso conta como «ficou»', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 21.1, avg_heart_rate_bpm: 160 })).mockResolvedValueOnce(lido({ distance_km: 10, avg_heart_rate_bpm: 150 }));
    render(<RunRegistration onClose={vi.fn()} />);
    await juntar(1);
    await ler(1);
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '21.2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(dist()).toMatch(/^21[.,]2$/);
    await juntar(1);
    await ler(2);
    expect(dist()).toMatch(/^21[.,]2$/);
    expect(fc()).toBe('150');
    expect(screen.getByText(/O que já tinhas escrito ficou\./)).toBeInTheDocument();
  });
});

/* Revisão do bloco A, print trocado, 3 (já existia): a hora e o tipo lidos ficavam fora do fromRead, e a pergunta
   «Foi a …?» ficava depois de tirar o print. O errado trazia 07:10, o certo 18:30, e gravava-se 07:10. */
describe('corrida: a hora, o tipo e a data do print tirado', () => {
  const abreTudo = () => { document.querySelectorAll('button[aria-expanded="false"]').forEach((b) => { if (/dados|relógio|passo|Mais/i.test(b.textContent)) fireEvent.click(b); }); };
  const hora = () => document.querySelector('input[type="time"]')?.value ?? null;
  const tipo = () => [...document.querySelectorAll('select')].map((s) => s.value).join('|');
  const T = (ms) => act(() => new Promise((r) => setTimeout(r, ms)));

  it('tirar o print errado larga a hora, o tipo e a pergunta da data; o certo entra', async () => {
    const ontem = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);
    mocks.invoke
      .mockResolvedValueOnce(lido({ distance_km: 21.1, start_time: '07:10', training_type: 'longo', date: ontem }))
      .mockResolvedValueOnce(lido({ distance_km: 10, start_time: '18:30', date: todayISO() }));
    render(<RunRegistration onClose={vi.fn()} />);
    await juntar(1);
    await ler(1);
    abreTudo();
    expect(hora()).toBe('07:10');
    expect(tipo()).toContain('longo');
    expect(document.body.textContent).toMatch(/Foi a /);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await T(60);
    abreTudo();
    expect(hora() ?? '').toBe('');
    expect(tipo()).not.toContain('longo');
    expect(document.body.textContent).not.toMatch(/Foi a /);
    await juntar(1);
    await ler(2);
    abreTudo();
    expect(hora()).toBe('18:30');
  });

  it('reler com um print saído: a hora lida que ninguém mudou dá lugar à nova', async () => {
    mocks.invoke
      .mockResolvedValueOnce(lido({ distance_km: 21.1, start_time: '07:10' }))
      .mockResolvedValueOnce(lido({ distance_km: 10, start_time: '18:30' }));
    render(<RunRegistration onClose={vi.fn()} />);
    await juntar(1);
    await juntar(2);
    await ler(1);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await T(50);
    await ler(2);
    abreTudo();
    expect(hora()).toBe('18:30');
  });

  it('o caminho contrário: a hora que ele escreveu fica', async () => {
    mocks.invoke
      .mockResolvedValueOnce(lido({ distance_km: 21.1, start_time: '07:10' }))
      .mockResolvedValueOnce(lido({ distance_km: 10, start_time: '18:30' }));
    render(<RunRegistration onClose={vi.fn()} />);
    await juntar(1);
    await ler(1);
    abreTudo();
    fireEvent.change(document.querySelector('input[type="time"]'), { target: { value: '07:15' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await T(50);
    abreTudo();
    expect(hora()).toBe('07:15');
    await juntar(1);
    await ler(2);
    abreTudo();
    expect(hora()).toBe('07:15');
  });
});

/* Revisão do bloco A, print trocado, 4: print e diploma com o mesmo tempo oficial e o mesmo lugar; tirar o print
   apagava os que o diploma também tinha dado. */
describe('prova: o diploma e o print com os mesmos valores', () => {
  const T = (ms) => act(() => new Promise((r) => setTimeout(r, ms)));
  const PROVA = { id: 'race-1', name: 'Meia de Lisboa', date: '2026-12-20', distance_km: 21.1, race_type: 'estrada', race_priority: 'a', target_time: '1:52:00', status: 'concluida' };
  const oficial = () => document.getElementById('rr-tempo-oficial')?.value ?? null;
  const lugar = () => document.getElementById('rr-posicao')?.value ?? null;
  const diplomaInput = () => document.querySelector('input[type=file][accept*="pdf"]');

  const montar = async (diploma) => {
    useAppStore.setState({ raceEvents: [PROVA], runRacePrefill: { raceId: 'race-1' } });
    mocks.invoke.mockImplementation(async (fn) => (fn === 'analyze-diploma'
      ? { data: { reading: diploma }, error: null }
      : lido({ distance_km: 21.3, duration_seconds: 6010, official_time_seconds: 6000, position: 123 })));
    render(<RunRegistration onClose={vi.fn()} />);
    await T(50);
    fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [new File(['p'], 'p.jpg', { type: 'image/jpeg' })] } });
    await screen.findByAltText('Print 1');
    fireEvent.click(screen.getByRole('button', { name: /Ler e preencher|Ler os prints/ }));
    await T(150);
    expect(oficial()).toBe('1:40:00');
    expect(lugar()).toBe('123');
    fireEvent.change(diplomaInput(), { target: { files: [new File(['d'], 'd.jpg', { type: 'image/jpeg' })] } });
    await waitFor(() => expect(mocks.invoke.mock.calls.some((c) => c[0] === 'analyze-diploma')).toBe(true));
    await T(150);
  };

  it('tirar o print deixa o tempo oficial e o lugar que o diploma deu', async () => {
    await montar({ chip_time_seconds: 6000, position: 123 });
    fireEvent.click(screen.getAllByRole('button', { name: /^Remover print 1/ })[0]);
    await T(80);
    expect(oficial()).toBe('1:40:00');
    expect(lugar()).toBe('123');
  });

  it('o caminho contrário: o diploma sem lugar, e o lugar que só veio do print sai com ele', async () => {
    await montar({ chip_time_seconds: 6000 });
    fireEvent.click(screen.getAllByRole('button', { name: /^Remover print 1/ })[0]);
    await T(80);
    expect(oficial()).toBe('1:40:00');
    expect(lugar() ?? '').toBe('');
  });
});

/* Revisão do bloco A, print trocado, 5 (já existia): a primeira leitura esvaziava os alvos do plano, e o alvo
   passava por valor escrito. Plano de 15 km em 1:30:00, primeiro print só com a FC, segundo com 14,2 km:
   ficavam 15 km e «Os 2 que já tinhas escrito ficaram». */
describe('corrida do plano: os alvos e as leituras', () => {
  const T = (ms) => act(() => new Promise((r) => setTimeout(r, ms)));
  const item = { id: 'it1', plan_id: 'p1', planned_date: todayISO(), kind: 'corrida', training_type: 'longo', status: 'pendente', title: 'Longo', target_distance_km: 15, target_duration: 5400 };
  const comPlano = () => useAppStore.setState({ planItemPrefill: item, coachPlans: [{ id: 'p1', status: 'aceite', period_start: '2026-12-01', period_end: '2027-01-30' }], coachPlanItems: [item] });
  afterEach(() => { useAppStore.setState({ planItemPrefill: null }); });

  it('um alvo que a primeira leitura não trouxe continua aberto à segunda', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ avg_heart_rate_bpm: 150 })).mockResolvedValueOnce(lido({ distance_km: 14.2, duration_seconds: 5000 }));
    comPlano();
    render(<RunRegistration onClose={vi.fn()} />);
    await juntar(1);
    await ler(1);
    expect(dist()).toBe('15');
    await juntar(2);
    await ler(2);
    expect(dist()).toBe('14,2');
    expect(screen.queryByText(/já tinhas escrito/)).toBeNull();
  });

  it('o caminho contrário: o alvo que ele mudou depois da leitura fica como dele', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ avg_heart_rate_bpm: 150 })).mockResolvedValueOnce(lido({ distance_km: 14.2 }));
    comPlano();
    render(<RunRegistration onClose={vi.fn()} />);
    await juntar(1);
    await ler(1);
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '15.3' } });
    await juntar(2);
    await ler(2);
    expect(dist()).toMatch(/^15[.,]3$/);
    expect(screen.getByText(/Já tinhas escrito esses valores\. Ficaram os teus\./)).toBeInTheDocument();
  });

  it('tirar o print errado que tinha substituído o alvo: a distância volta ao alvo, e não fica vazia', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 21.1 }));
    comPlano();
    render(<RunRegistration onClose={vi.fn()} />);
    await juntar(1);
    await ler(1);
    expect(dist()).toBe('21,1');
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await T(60);
    expect(dist()).toBe('15');
  });
});

/* Revisão do bloco A, print trocado, 6: dois prints lidos e um tirado; a nota mandava carregar em «Guardar
   corrida» com o botão à espera da nova leitura. */
describe('corrida: dois lidos, um tirado', () => {
  const T = (ms) => act(() => new Promise((r) => setTimeout(r, ms)));
  it('a nota da leitura sai, e o botão pede a nova leitura', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 10 }));
    render(<RunRegistration onClose={vi.fn()} />);
    await juntar(1);
    await juntar(2);
    await ler(1);
    expect(screen.getByText(/carrega em «Guardar corrida»/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await T(60);
    expect(screen.queryByText(/carrega em «Guardar corrida»/)).toBeNull();
    expect(screen.getByRole('button', { name: /Ler e preencher|Ler os prints/ })).toBeInTheDocument();
    // O valor do print que saiu sai com ele (3.ª ronda, 3).
    expect(dist()).toBe('');
  });

  it('o caminho contrário: tirar um print por ler deixa a nota', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 10 }));
    render(<RunRegistration onClose={vi.fn()} />);
    await juntar(1);
    await ler(1);
    await juntar(2);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 2' }));
    await T(60);
    expect(screen.getByText(/carrega em «Guardar corrida»/)).toBeInTheDocument();
  });
});

/* Revisão do bloco A, print trocado, 2.ª ronda: uma regra só para a origem de cada campo (vazio, alvo, lido,
   escrito; utils/fieldOrigins.js). Os três casos que os remendos deixavam abertos, e os que a regra fecha. */
describe('corrida: a origem de cada campo', () => {
  const T = (ms) => act(() => new Promise((r) => setTimeout(r, ms)));
  const hora = () => document.querySelector('input[type="time"]')?.value ?? null;
  const abreTudo = () => { document.querySelectorAll('button[aria-expanded="false"]').forEach((b) => { if (/dados|relógio|passo|Mais/i.test(b.textContent)) fireEvent.click(b); }); };
  const item = (km) => ({ id: `it${km}`, plan_id: 'p1', planned_date: todayISO(), kind: 'corrida', training_type: 'longo', status: 'pendente', title: `Longo ${km}`, target_distance_km: km });
  afterEach(() => { useAppStore.setState({ planItemPrefill: null }); });

  it('a) plano de 15 km, print com 14,2, ele corrige para 15, outro print com 14,2: fica 15', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 14.2 })).mockResolvedValueOnce(lido({ distance_km: 14.2 }));
    useAppStore.setState({ planItemPrefill: item(15), coachPlans: [{ id: 'p1', status: 'aceite' }], coachPlanItems: [item(15)] });
    render(<RunRegistration onClose={vi.fn()} />);
    await juntar(1);
    await ler(1);
    expect(dist()).toBe('14,2');
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '15' } });
    await juntar(2);
    await ler(2);
    expect(dist()).toBe('15');
    expect(screen.getByText(/Já tinhas escrito esses valores\. Ficaram os teus\./)).toBeInTheDocument();
  });

  /* Revisão do print trocado, 3.ª ronda, 1: recarregar apagava as origens (o efeito de podar corria com os campos
     vazios do primeiro render). */
  it('plano de 15 km escolhido no «Usar o plano», recarregar, print com 14,2: entra o 14,2', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 14.2 }));
    useAppStore.setState({ coachPlans: [{ id: 'p1', status: 'aceite', period_start: '2026-01-01', period_end: '2028-01-30' }], coachPlanItems: [item(15)] });
    const r = render(<RunRegistration onClose={vi.fn()} />);
    await T(20);
    fireEvent.click(screen.getByTestId('v2-reg-manual'));
    fireEvent.click(screen.getAllByRole('button', { name: /^Usar o plano: /, hidden: true })[0]);
    await T(20);
    expect(dist()).toBe('15');
    await T(750);
    r.unmount();
    render(<RunRegistration onClose={vi.fn()} />);
    await T(100);
    expect(dist()).toBe('15');
    await juntar(1);
    await ler(1);
    expect(dist()).toBe('14,2');
    expect(screen.queryByText(/Já tinhas escrito/)).toBeNull();
  });

  it('o caminho contrário: o plano de 15 km, ele escreve 16, recarregar, print com 14,2: fica 16', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 14.2 }));
    useAppStore.setState({ coachPlans: [{ id: 'p1', status: 'aceite', period_start: '2026-01-01', period_end: '2028-01-30' }], coachPlanItems: [item(15)] });
    const r = render(<RunRegistration onClose={vi.fn()} />);
    await T(20);
    fireEvent.click(screen.getByTestId('v2-reg-manual'));
    fireEvent.click(screen.getAllByRole('button', { name: /^Usar o plano: /, hidden: true })[0]);
    await T(20);
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '16' } });
    await T(750);
    r.unmount();
    render(<RunRegistration onClose={vi.fn()} />);
    await T(100);
    await juntar(1);
    await ler(1);
    expect(dist()).toBe('16');
  });

  it('b) prova de 21,1, print com 21,3, troca para a de 10 km e tira o print: 10, nunca 21,1', async () => {
    const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Lisbon' });
    useAppStore.setState({ raceEvents: [
      { id: 'race-1', name: 'Meia de Lisboa', date: hoje, distance_km: 21.1, race_type: 'estrada', status: 'agendada' },
      { id: 'race-2', name: 'Dez de Belém', date: hoje, distance_km: 10, race_type: 'estrada', status: 'agendada' },
    ] });
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 21.3 }));
    render(<RunRegistration onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId('v2-reg-manual'));
    fireEvent.click(screen.getByRole('button', { name: /^Prova$/i }));
    fireEvent.change(screen.getByLabelText('Qual prova?'), { target: { value: 'race-1' } });
    expect(dist()).toMatch(/^21[.,]1$/);
    await juntar(1);
    await ler(1);
    expect(dist()).toMatch(/^21[.,]3$/);
    fireEvent.click(screen.getByTestId('rr-trocar-prova'));
    fireEvent.change(screen.getByLabelText('Qual prova?'), { target: { value: 'race-2' } });
    expect(dist()).toMatch(/^21[.,]3$/);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await T(60);
    expect(dist()).toBe('10');
  });

  it('c) plano de 15 km, print só com a FC, «Mudar» para o de 8 km: ficam os alvos de 8, e um print com 8,2 entra', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ avg_heart_rate_bpm: 150 })).mockResolvedValueOnce(lido({ distance_km: 8.2 }));
    useAppStore.setState({ coachPlans: [{ id: 'p1', status: 'aceite' }], coachPlanItems: [item(15), item(8)] });
    render(<RunRegistration onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId('v2-reg-manual'));
    const region = () => screen.getByRole('region', { name: 'Treino do plano' });
    fireEvent.click(within(region()).getAllByRole('button', { name: /^Usar o plano/ })[0]);
    expect(dist()).toBe('15');
    await juntar(1);
    await ler(1);
    expect(dist()).toBe('15');
    fireEvent.click(within(region()).getByRole('button', { name: 'Mudar' }));
    const usar = within(region()).getAllByRole('button', { name: /^Usar o plano/ });
    fireEvent.click(usar.find((b) => /8/.test(b.closest('li,div')?.textContent || b.textContent)) || usar.at(-1));
    expect(dist()).toBe('8');
    await juntar(2);
    await ler(2);
    expect(dist()).toBe('8,2');
  });

  it('a hora escrita durante a leitura fica (a leitura usa o valor de quando acaba)', async () => {
    let solta;
    mocks.invoke.mockReturnValueOnce(new Promise((r) => { solta = r; }));
    render(<RunRegistration onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId('v2-reg-manual'));
    await juntar(1);
    fireEvent.click(screen.getByRole('button', { name: /Ler e preencher|Ler os prints/ }));
    await T(20);
    abreTudo();
    fireEvent.change(document.querySelector('input[type="time"]'), { target: { value: '06:45' } });
    await act(async () => { solta(lido({ distance_km: 10, start_time: '18:30' })); });
    await T(80);
    abreTudo();
    expect(hora()).toBe('06:45');
  });

  it('o tipo escolhido à mão não se perde ao recarregar: a leitura seguinte não o troca', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 10, training_type: 'longo' }));
    const r = render(<RunRegistration onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId('v2-reg-manual'));
    fireEvent.change(screen.getByLabelText(/Tipo de treino/), { target: { value: 'intervalos' } });
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '9' } });
    await T(750);
    r.unmount();
    render(<RunRegistration onClose={vi.fn()} />);
    await T(100);
    expect(screen.getByLabelText(/Tipo de treino/)).toHaveValue('intervalos');
    await juntar(1);
    await ler(1);
    expect(screen.getByLabelText(/Tipo de treino/)).toHaveValue('intervalos');
  });

  it('um segundo print só com a hora, tirado: a hora dele sai, os valores do primeiro ficam', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 10 })).mockResolvedValueOnce(lido({ start_time: '18:30' }));
    render(<RunRegistration onClose={vi.fn()} />);
    await juntar(1);
    await ler(1);
    await juntar(2);
    await ler(2);
    abreTudo();
    expect(hora()).toBe('18:30');
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 2' }));
    await T(60);
    // O 1.º continua lido: a nova leitura (pedida pelo botão) é que decide; a hora do 2.º não se grava.
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 10 }));
    await ler(3);
    abreTudo();
    expect(hora() ?? '').toBe('');
    expect(dist()).toBe('10');
  });
});

/* Revisão do print trocado, 3.ª ronda, 4: «Seguir sem os prints» na corrida tirava os prints e deixava o que só
   veio deles. Larga os lidos, como no ginásio, com o mesmo «Anular». */
describe('corrida: «Seguir sem os prints»', () => {
  const T = (ms) => act(() => new Promise((r) => setTimeout(r, ms)));
  const seguir = async () => {
    fireEvent.click(screen.getByRole('button', { name: /^Guardar corrida$/ }));
    const b = await screen.findByRole('button', { name: 'Seguir sem os prints' });
    fireEvent.click(b);
    await T(30);
  };
  it('os valores lidos saem com os prints, e o «Anular» devolve-os', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 21.1, duration_seconds: 6000, avg_heart_rate_bpm: 160 })).mockResolvedValue({ data: null, error: 'x', status: 500 });
    render(<ToastProvider><RunRegistration onClose={vi.fn()} /></ToastProvider>);
    await juntar(1);
    await ler(1);
    expect(dist()).toBe('21,1');
    await seguir();
    expect(screen.queryByAltText('Print 1')).toBeNull();
    expect(dist()).toBe('');
    expect(fc() ?? '').toBe('');
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }));
    await T(30);
    expect(screen.getByAltText('Print 1')).toBeInTheDocument();
    expect(dist()).toBe('21,1');
    expect(fc()).toBe('160');
  });
  /* Revisão da ligação ao plano, 4: com os prints juntados entretanto, o «Anular» pode passar de 6; o limite diz-se logo. */
  it.each([[3, true], [1, false]])('«Seguir sem os prints» com 4, juntar %s e «Anular»: diz o limite? %s', async (novos, diz) => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 10, duration_seconds: 3000 })).mockResolvedValue({ data: null, error: 'x', status: 500 });
    render(<ToastProvider><RunRegistration onClose={vi.fn()} /></ToastProvider>);
    const juntaN = async (n, de) => {
      const files = Array.from({ length: n }, (_, i) => new File([`p${de + i}`], `p${de + i}.jpg`, { type: 'image/jpeg' }));
      fireEvent.change(document.querySelector('input[type="file"]'), { target: { files } });
      await waitFor(() => expect(document.querySelectorAll('img[alt^="Print"]').length).toBe(n));
    };
    await juntaN(4, 0);
    await ler(1);
    await seguir();
    await juntaN(novos, 10);
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }));
    // Bloco C, revisão, 1: nunca mais de 6. Se já não cabem, os prints não voltam.
    await waitFor(() => expect(document.querySelectorAll('img[alt^="Print"]').length).toBe(diz ? novos : 4 + novos));
    await T(20);
    if (diz) expect(screen.getByText('Já tens 6 prints, o máximo. Tira um para juntar outro.')).toBeInTheDocument();
    else expect(screen.queryByText(/Já tens 6 prints/)).toBeNull();
  });
  it('o caminho contrário: a distância que ele escreveu fica, e o «Anular» não lha tira', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 21.1, duration_seconds: 6000, avg_heart_rate_bpm: 160 })).mockResolvedValue({ data: null, error: 'x', status: 500 });
    render(<ToastProvider><RunRegistration onClose={vi.fn()} /></ToastProvider>);
    await juntar(1);
    await ler(1);
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '21' } });
    await seguir();
    expect(dist()).toBe('21');
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }));
    await T(30);
    expect(dist()).toBe('21');
  });
});

/* Revisão do print trocado, 3.ª ronda, 6: a prova escolhida aqui vai no rascunho; o «Trocar de prova» desaparecia ao
   recarregar. */
describe('corrida: a prova escolhida aqui, depois de recarregar', () => {
  const T = (ms) => act(() => new Promise((r) => setTimeout(r, ms)));
  const provas = () => {
    const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Lisbon' });
    return [
      { id: 'race-1', name: 'Meia de Lisboa', date: hoje, distance_km: 21.1, race_type: 'estrada', status: 'agendada' },
      { id: 'race-2', name: 'Dez de Belém', date: hoje, distance_km: 10, race_type: 'estrada', status: 'agendada' },
    ];
  };
  it('o «Trocar de prova» continua, e trocar leva o nome que a prova trouxe', async () => {
    useAppStore.setState({ raceEvents: provas() });
    const r = render(<RunRegistration onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId('v2-reg-manual'));
    fireEvent.click(screen.getByRole('button', { name: /^Prova$/i }));
    fireEvent.change(screen.getByLabelText('Qual prova?'), { target: { value: 'race-1' } });
    expect(screen.getByTestId('rr-trocar-prova')).toBeInTheDocument();
    await T(750);
    r.unmount();
    render(<RunRegistration onClose={vi.fn()} />);
    await T(100);
    fireEvent.click(screen.getByTestId('rr-trocar-prova'));
    fireEvent.change(screen.getByLabelText('Qual prova?'), { target: { value: 'race-2' } });
    expect(dist()).toBe('10');
    expect(screen.queryByDisplayValue('Meia de Lisboa')).toBeNull();
  });
  it('o caminho contrário: a prova vinda do hub não ganha o «Trocar de prova» ao recarregar', async () => {
    useAppStore.setState({ raceEvents: provas(), runRacePrefill: { raceId: 'race-1' } });
    const r = render(<RunRegistration onClose={vi.fn()} />);
    await T(20);
    const m = screen.queryByTestId('v2-reg-manual');
    if (m) fireEvent.click(m);
    fireEvent.change(document.getElementById('rr-tempo-oficial'), { target: { value: '1:50:00' } });
    expect(screen.queryByTestId('rr-trocar-prova')).toBeNull();
    await T(750);
    r.unmount();
    useAppStore.setState({ runRacePrefill: { raceId: 'race-1' } });
    render(<RunRegistration onClose={vi.fn()} />);
    await T(100);
    expect(document.getElementById('rr-tempo-oficial').value).toBe('1:50:00');
    expect(screen.queryByTestId('rr-trocar-prova')).toBeNull();
  });
});

/* Revisão do bloco B, dados e registos, 8: o alvo do treino do plano entrava como tempo oficial e ficava ao escolher
   uma prova, como se fosse o resultado dela. */
describe('corrida: o alvo do plano no tempo oficial, ao escolher uma prova', () => {
  const T = (ms) => act(() => new Promise((r) => setTimeout(r, ms)));
  const hoje = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Lisbon' });
  const item = () => ({ id: 'itP', plan_id: 'p1', planned_date: todayISO(), kind: 'corrida', training_type: 'longo', status: 'pendente', title: 'Longo', target_distance_km: 15, target_duration: 5400 });
  const monta = () => {
    const it0 = item();
    useAppStore.setState({ planItemPrefill: it0, coachPlans: [{ id: 'p1', status: 'aceite' }], coachPlanItems: [it0], raceEvents: [{ id: 'race-1', name: 'Dez de Belém', date: hoje(), distance_km: 10, race_type: 'estrada', status: 'agendada' }] });
    render(<RunRegistration onClose={vi.fn()} />);
  };
  afterEach(() => { useAppStore.setState({ planItemPrefill: null }); });
  const escolhe = async () => {
    const m = screen.queryByTestId('v2-reg-manual'); if (m) fireEvent.click(m);
    fireEvent.click(screen.getByRole('button', { name: /^Prova$/i }));
    await T(10);
    fireEvent.change(screen.getByLabelText('Qual prova?'), { target: { value: 'race-1' } });
    await T(10);
  };
  it('os dois tempos do plano saem', async () => {
    monta();
    await T(10);
    await escolhe();
    expect(document.getElementById('rr-tempo-oficial').value).toBe('');
    expect(document.getElementById('rr-duracao').value).toBe('');
  });
  /* Revisão do print trocado, 2: o tempo oficial nunca recebe o alvo do plano, também sem prova escolhida. Com só o
     chip «Prova», o alvo (1:30:00) entrava no tempo oficial e gravava-se como resultado. */
  it('só o chip «Prova», sem escolher prova: o tempo oficial fica vazio', async () => {
    monta();
    await T(10);
    const m = screen.queryByTestId('v2-reg-manual'); if (m) fireEvent.click(m);
    fireEvent.click(screen.getByRole('button', { name: /^Prova$/i }));
    await T(10);
    expect(document.getElementById('rr-tempo-oficial').value).toBe('');
  });
  it('um rascunho de antes com o alvo no tempo oficial: o alvo não volta, o que ele escreveu volta', async () => {
    const it0 = item();
    for (const [oficial, esperado] of [['1:30:00', ''], ['48:30', '48:30']]) {
      localStorage.clear();
      useAppStore.setState({ planItemPrefill: it0, coachPlans: [{ id: 'p1', status: 'aceite' }], coachPlanItems: [it0], raceEvents: [] });
      const r1 = render(<RunRegistration onClose={vi.fn()} />);
      await T(10);
      const m = screen.queryByTestId('v2-reg-manual'); if (m) fireEvent.click(m);
      fireEvent.click(screen.getByRole('button', { name: /^Prova$/i }));
      await T(10);
      fireEvent.change(document.getElementById('rr-tempo-oficial'), { target: { value: oficial } });
      await T(900);
      r1.unmount();
      // O rascunho como uma versão anterior o guardava, com officialFromPlan.
      const key = Object.keys(localStorage).find((k) => k.includes('corrida-rascunho'));
      expect(key).toBeTruthy();
      localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), officialFromPlan: '1:30:00' }));
      useAppStore.setState({ planItemPrefill: it0 });
      render(<RunRegistration onClose={vi.fn()} />);
      await T(10);
      expect(document.getElementById('rr-tempo-oficial')?.value ?? `sem campo (${oficial})`).toBe(esperado);
      cleanup();
    }
  });
  it('o caminho contrário: o tempo oficial que ele escreveu fica', async () => {
    monta();
    await T(10);
    const m = screen.queryByTestId('v2-reg-manual'); if (m) fireEvent.click(m);
    fireEvent.click(screen.getByRole('button', { name: /^Prova$/i }));
    await T(10);
    fireEvent.change(document.getElementById('rr-tempo-oficial'), { target: { value: '48:30' } });
    fireEvent.change(screen.getByLabelText('Qual prova?'), { target: { value: 'race-1' } });
    await T(10);
    expect(document.getElementById('rr-tempo-oficial').value).toBe('48:30');
  });
});

/* Bloco C, revisão, D4: o «Anular» do «Seguir sem os prints», com outro print lido entretanto, junta também o que só
   os prints sabem (read_details) e as perguntas da Carol. A app, a temperatura e a pergunta do 1.º perdiam-se. */
describe('corrida: o «Anular» do «Seguir sem os prints» junta os detalhes e as perguntas', () => {
  const T = (ms) => act(() => new Promise((r) => setTimeout(r, ms)));
  const Q = { id: 'r1', kind: 'contexto', topic: 'local', item_name: null, question: 'Foi na passadeira?', options: ['Sim', 'Não'], assumed: 'Não', answer: null, answered_at: null };
  const Q2 = { ...Q, id: 'r2', question: 'Foi com calor?' };
  const guardar = async () => {
    fireEvent.click(screen.getByRole('button', { name: /^Guardar corrida$/ }));
    const p = await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }, { timeout: 1500 }).catch(() => null);
    if (p) fireEvent.click(p);
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(4));
    return mocks.invoke.mock.calls[3][1].body;
  };
  const percurso = async (segunda) => {
    mocks.invoke
      .mockResolvedValueOnce({ data: { preview: { distance_km: 21.1, duration_seconds: 6000, source_app: 'Garmin', temperature_c: 18, regularity_score: 80 }, questions: [Q] }, error: null })
      .mockResolvedValueOnce({ data: null, error: 'x', status: 500 }) // guardar falha: oferece «Seguir sem os prints»
      .mockResolvedValueOnce(segunda)
      .mockResolvedValue({ data: { run: { id: 'run-d4', kind: 'treino', distance_km: 21.1, duration_seconds: 6000, date: '2026-12-25' } }, error: null });
    render(<ToastProvider><RunRegistration onClose={vi.fn()} /></ToastProvider>);
    await juntar(1);
    await ler(1);
    fireEvent.click(within(await screen.findByTestId('carol-question-r1')).getByRole('button', { name: 'Sim' }));
    fireEvent.click(screen.getByRole('button', { name: /^Guardar corrida$/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Seguir sem os prints' }));
    await T(30);
    fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [new File(['p9'], 'p9.jpg', { type: 'image/jpeg' })] } });
    await waitFor(() => expect(document.querySelectorAll('img[alt^="Print"]').length).toBe(1));
    await ler(3);
    await T(30);
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }));
    await T(30);
  };
  it('a temperatura, a app e a regularidade do 1.º print e a pergunta dele, com a resposta, voltam e seguem ao guardar', async () => {
    await percurso({ data: { preview: { avg_heart_rate_bpm: 150, temperature_c: 20 }, questions: [Q2] }, error: null });
    expect(within(screen.getByTestId('carol-question-r1')).getByRole('button', { name: 'Sim' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('carol-question-r2')).toBeInTheDocument();
    const body = await guardar();
    // A leitura nova ganha no que as duas trazem (a temperatura); o resto do 1.º fica.
    expect(body.read_details).toEqual(expect.objectContaining({ source_app: 'Garmin', regularity_score: 80, temperature_c: 20 }));
  });
  it('a releitura do print novo falha: volta a pergunta do 1.º, com a resposta, e nenhuma outra', async () => {
    await percurso({ data: null, error: 'x', status: 500 });
    expect(within(screen.getByTestId('carol-question-r1')).getByRole('button', { name: 'Sim' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByTestId('carol-question-r2')).toBeNull();
  });
});

/* Revisão da ligação ao plano, 3: reler que falha (429, rede) mantém o que estava lido, a pergunta e a resposta, como
   nas refeições. Os números saíam do ecrã e «Guardar corrida» enviava-os sem se verem. */
describe('corrida: reler que falha', () => {
  const Q = { id: 'r1', kind: 'contexto', topic: 'local', item_name: null, question: 'Foi na passadeira?', options: ['Sim', 'Não'], assumed: 'Não', answer: null, answered_at: null };
  const reler = () => fireEvent.click(screen.getByRole('button', { name: /Ler e preencher|Ler os prints|Reler|Ler outra vez|Ler de novo/ }));
  it.each([
    ['com erro de rede', { data: null, error: 'x', status: 500 }],
    ['com o limite do dia (429)', { data: null, error: 'Amanhã continuo.', isQuota: true, quotaScope: 'day', status: 429 }],
  ])('%s: a distância lida, a pergunta e a resposta ficam', async (_n, falha) => {
    mocks.invoke.mockResolvedValueOnce({ data: { preview: { distance_km: 21.1, duration_seconds: 6000 }, questions: [Q] }, error: null }).mockResolvedValueOnce(falha);
    render(<ToastProvider><RunRegistration onClose={vi.fn()} /></ToastProvider>);
    await juntar(1);
    await ler(1);
    fireEvent.click(within(await screen.findByTestId('carol-question-r1')).getByRole('button', { name: 'Sim' }));
    reler(); // «Ler outra vez», com os mesmos prints
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
    await act(() => new Promise((r) => setTimeout(r, 80)));
    expect(screen.getByText(/Fica a leitura de antes\./)).toBeInTheDocument();
    expect(within(screen.getByTestId('carol-question-r1')).getByRole('button', { name: 'Sim' })).toHaveAttribute('aria-pressed', 'true');
    expect(dist()).toBe('21,1');
  });
  /* Bloco C, curtos: reler que responde sem nada também mantém a leitura, a pergunta e a resposta. */
  it('reler que responde sem valores: a distância lida, a pergunta e a resposta ficam, com «Fica a leitura de antes.»', async () => {
    mocks.invoke.mockResolvedValueOnce({ data: { preview: { distance_km: 21.1, duration_seconds: 6000 }, questions: [Q] }, error: null }).mockResolvedValueOnce({ data: { preview: {} }, error: null });
    render(<ToastProvider><RunRegistration onClose={vi.fn()} /></ToastProvider>);
    await juntar(1);
    await ler(1);
    fireEvent.click(within(await screen.findByTestId('carol-question-r1')).getByRole('button', { name: 'Sim' }));
    reler();
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
    await act(() => new Promise((r) => setTimeout(r, 80)));
    expect(screen.getByText(/Fica a leitura de antes\./)).toBeInTheDocument();
    expect(within(screen.getByTestId('carol-question-r1')).getByRole('button', { name: 'Sim' })).toHaveAttribute('aria-pressed', 'true');
    expect(dist()).toBe('21,1');
  });
  it('o contrário: a primeira leitura sem valores não diz «Fica a leitura de antes.»', async () => {
    mocks.invoke.mockResolvedValueOnce({ data: { preview: {} }, error: null });
    render(<ToastProvider><RunRegistration onClose={vi.fn()} /></ToastProvider>);
    await juntar(1);
    await ler(1);
    await act(() => new Promise((r) => setTimeout(r, 80)));
    expect(screen.queryByText(/Fica a leitura de antes/)).toBeNull();
    expect(screen.getByText(/Não consegui ler valores nestes prints/)).toBeInTheDocument();
  });
  it('o contrário: a primeira leitura que falha não deixa pergunta nenhuma', async () => {
    mocks.invoke.mockResolvedValueOnce({ data: null, error: 'x', status: 500 });
    render(<ToastProvider><RunRegistration onClose={vi.fn()} /></ToastProvider>);
    await juntar(1);
    await ler(1);
    expect(screen.queryByText(/Fica a leitura de antes/)).toBeNull();
    expect(screen.queryByTestId('carol-question-r1')).toBeNull();
  });
});

/* Bloco C, revisão, 1 a 4: o «Anular» de um print tirado. */
describe('corrida: o «Anular» dos prints tirados', () => {
  const T = (ms) => act(() => new Promise((r) => setTimeout(r, ms)));
  const LIMITE = 'Já tens 6 prints, o máximo. Tira um para juntar outro.';
  const nPrints = () => document.querySelectorAll('img[alt^="Print"]').length;
  const juntaN = async (n, de) => {
    const antes = nPrints();
    const files = Array.from({ length: n }, (_, i) => new File([`q${de + i}`], `q${de + i}.jpg`, { type: 'image/jpeg' }));
    fireEvent.change(document.querySelector('input[type="file"]'), { target: { files } });
    await waitFor(() => expect(nPrints()).toBe(antes + n));
  };
  const anular = async () => { fireEvent.click(await screen.findByRole('button', { name: 'Anular' })); await T(40); };
  const reler = () => fireEvent.click(screen.getByRole('button', { name: /Ler e preencher|Ler os prints|Ler outra vez/ }));

  it.each([[6, 6, true], [5, 6, false]])('1) tirar um print, juntar %s e «Anular»: ficam %s prints; diz o limite? %s', async (novos, ficam, diz) => {
    render(<ToastProvider><RunRegistration onClose={vi.fn()} /></ToastProvider>);
    await juntar(1);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await T(20);
    await juntaN(novos, 10);
    await anular();
    expect(nPrints()).toBe(ficam);
    if (diz) expect(screen.getByText(LIMITE)).toBeInTheDocument();
    else expect(screen.queryByText(LIMITE)).toBeNull();
  });

  it('1) «Seguir sem os prints» e «Anular» com os prints já no limite: não voltam, e diz o limite', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 10 })).mockResolvedValue({ data: null, error: 'x', status: 500 });
    render(<ToastProvider><RunRegistration onClose={vi.fn()} /></ToastProvider>);
    await juntaN(2, 0);
    await ler(1);
    fireEvent.click(screen.getByRole('button', { name: /^Guardar corrida$/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Seguir sem os prints' }));
    await T(30);
    await juntaN(5, 10);
    await anular();
    expect(nPrints()).toBe(5);
    expect(dist() ?? '').toBe('');
    expect(screen.getByText(LIMITE)).toBeInTheDocument();
  });

  it('2) dois prints tirados seguidos: um só aviso, e o «Anular» dele repõe os dois e os valores lidos', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 21.1, avg_heart_rate_bpm: 160 }));
    render(<ToastProvider><RunRegistration onClose={vi.fn()} /></ToastProvider>);
    await juntaN(2, 0);
    await ler(1);
    expect(dist()).toBe('21,1');
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await T(20);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await T(20);
    expect(nPrints()).toBe(0);
    expect(screen.getAllByText('Print removido.')).toHaveLength(1);
    await anular();
    expect(nPrints()).toBe(2);
    expect(dist()).toBe('21,1');
    expect(fc()).toBe('160');
  });

  it('3) o aviso «Print removido.» sai quando o formulário fecha; o contrário: com ele aberto, fica', async () => {
    const { rerender } = render(<ToastProvider><RunRegistration onClose={vi.fn()} /></ToastProvider>);
    await juntar(1);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await T(20);
    expect(screen.getByText('Print removido.')).toBeInTheDocument();
    rerender(<ToastProvider><div /></ToastProvider>);
    await T(20);
    expect(screen.queryByText('Print removido.')).toBeNull();
  });

  it.each([
    ['falha: o «Anular» repõe os valores', { data: null, error: 'x', status: 500 }, '21,1'],
    ['o contrário, chega: o «Anular» repõe só o print, e ficam os da leitura nova', lido({ distance_km: 5 }), '5'],
  ])('4) tirar um print e reler, que %s', async (_n, releitura, esperado) => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 21.1 })).mockResolvedValueOnce(releitura);
    render(<ToastProvider><RunRegistration onClose={vi.fn()} /></ToastProvider>);
    await juntaN(2, 0);
    await ler(1);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 2' }));
    await T(20);
    expect(dist() ?? '').toBe('');
    reler();
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
    await T(80);
    await anular();
    expect(nPrints()).toBe(2);
    expect(dist()).toBe(esperado);
  });
});

/* Revisão de 27eda745, 1: ler, juntar ou tirar um print e a releitura falhar escondia os campos (voltava ao passo do
   print), e «Guardar corrida» enviava os valores sem se verem. Com algum valor, lido ou escrito, os campos ficam. */
describe('corrida: os campos à vista quando há valores', () => {
  const T = (ms) => act(() => new Promise((r) => setTimeout(r, ms)));
  const FALHA = { data: null, error: 'x', status: 500 };
  const reler = async (vezes) => {
    fireEvent.click(screen.getByRole('button', { name: /Ler e preencher|Ler os prints|Ler outra vez/ }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(vezes));
    await T(80);
  };
  it('ler, juntar outro print e a releitura falhar: a distância fica à vista', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 10, duration_seconds: 3000, calories_kcal: 1500 })).mockResolvedValueOnce(FALHA);
    render(<ToastProvider><RunRegistration onClose={vi.fn()} /></ToastProvider>);
    await juntar(1);
    await ler(1);
    expect(dist()).toBe('10');
    await juntar(2);
    await reler(2);
    expect(dist()).toBe('10');
  });
  it('a distância escrita, tirar um print e a releitura falhar: fica à vista', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ duration_seconds: 3000 })).mockResolvedValueOnce(FALHA);
    render(<ToastProvider><RunRegistration onClose={vi.fn()} /></ToastProvider>);
    await juntar(1);
    await juntar(2);
    await ler(1);
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 2' }));
    await T(30);
    await reler(2);
    expect(dist()).toBe('10');
  });
  it('modo prova: ler, juntar outro print e a releitura falhar: o tempo oficial fica à vista', async () => {
    useAppStore.setState({ raceEvents: [{ id: 'race-1', name: 'Meia de Lisboa', date: '2026-12-20', distance_km: 21.1, race_type: 'estrada', race_priority: 'a', target_time: '1:52:00', status: 'concluida' }], runRacePrefill: { raceId: 'race-1' } });
    mocks.invoke.mockResolvedValueOnce(lido({ official_time_seconds: 6000, duration_seconds: 6010 })).mockResolvedValueOnce(FALHA);
    render(<ToastProvider><RunRegistration onClose={vi.fn()} /></ToastProvider>);
    await T(50);
    await juntar(1);
    await ler(1);
    expect(document.getElementById('rr-tempo-oficial')?.value).toBe('1:40:00');
    await juntar(2);
    await reler(2);
    expect(document.getElementById('rr-tempo-oficial')?.value).toBe('1:40:00');
  });
  it('o contrário: sem valor nenhum, a primeira leitura que falha fica no passo do print', async () => {
    mocks.invoke.mockResolvedValueOnce(FALHA);
    render(<ToastProvider><RunRegistration onClose={vi.fn()} /></ToastProvider>);
    await juntar(1);
    await ler(1);
    expect(dist()).toBeNull();
    expect(screen.getByTestId('v2-reg-shot')).toBeInTheDocument();
  });
});
