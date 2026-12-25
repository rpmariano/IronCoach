import React from 'react';
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useAppStore } from '../../../store';
import { ToastProvider } from '../ToastProvider';
import { setDesignV2 } from '../../../utils/designV2';
import { relogioAoMeioDia } from '../../../test/relogioMeioDia';

relogioAoMeioDia();

/* Revisão de b6fe3542 (bloqueava): todos os «Anular» dos três registos saem quando se começa a guardar, quando começa
   uma leitura, quando os valores de uma leitura entram e quando o formulário fecha. Por cima do ecrã de análise, o
   «Anular» dizia «Anulado.» e o registo ficava sem a linha; tirada a meio da leitura, repunha-se por cima das lidas.
   Os testes vão pelo pedido enviado. */
vi.setConfig({ testTimeout: 20000 });
vi.mock('../../../utils/firstRecord', () => ({ firstRecordMoment: () => null }));
vi.mock('@formulas/runRecord.ts', () => ({ runRecordMoment: () => null }));
vi.mock('../../../utils/bodyGoal', () => ({ bodyGoalMoment: () => null }));
// O guardar fica pendente (o ecrã de análise à vista) até o teste o soltar; a leitura, conforme o teste.
const mocks = vi.hoisted(() => ({ invoke: vi.fn(), preview: vi.fn(), guardar: [] }));
vi.mock('../../../lib/supabase', () => {
  const chain = () => { const c = { select: () => c, eq: () => c, order: () => c, limit: () => c, in: () => c, single: () => Promise.resolve({ data: null, error: null }), then: (r) => Promise.resolve({ data: [], error: null }).then(r), update: () => c, insert: () => c, delete: () => c }; return c; };
  return {
    supabase: { from: chain, storage: { from: () => ({ upload: (p) => Promise.resolve({ data: { path: p }, error: null }), remove: () => Promise.resolve({ error: null }), createSignedUrl: () => Promise.resolve({ data: { signedUrl: 'https://s/x' }, error: null }), createSignedUrls: (p) => Promise.resolve({ data: p.map(() => ({ signedUrl: 'https://s/x' })), error: null }) }) } },
    invokeEdgeFunctionWithTimeout: (...a) => (a[1]?.body?.mode === 'preview' ? mocks.preview(...a) : mocks.invoke(...a)),
  };
});
vi.mock('../../../lib/image', () => ({ compressImage: () => Promise.resolve({ dataUrl: 'data:image/jpeg;base64,AAA', base64: 'AAA' }) }));
import { draftMediaStore } from '../../../utils/draftMediaPersistence';
const mem = new Map(); draftMediaStore.load = async (k) => mem.get(k); draftMediaStore.save = async (k, v) => { mem.set(k, v); }; draftMediaStore.remove = async (k) => { mem.delete(k); };
import Run from '../../Run/RunRegistration';
import Gym from '../../Gym/GymRegistration';
import Body from '../../Body/BodyRegistration';

const T = (ms = 0) => act(() => new Promise((r) => setTimeout(r, ms)));
const btn = (n) => screen.queryAllByRole('button', { name: n }).find((b) => !b.disabled) || null;
const anular = () => screen.queryByRole('button', { name: 'Anular' });
const juntar = async (n) => {
  fireEvent.change(document.querySelector('input[type="file"]:not([accept*="pdf"])'), { target: { files: [new File([`p${n}`], `p${n}.jpg`, { type: 'image/jpeg' })] } });
  await screen.findByAltText(`Print ${n}`);
};
const lerPrints = () => fireEvent.click(screen.getByRole('button', { name: /Ler e preencher|Ler os prints/ }));
const envios = () => mocks.invoke.mock.calls.map((c) => c[1]?.body);
const pendente = () => new Promise((res) => { mocks.guardar.push(res); });
const lido = (preview) => ({ data: { preview }, error: null });
let calar;
beforeEach(() => {
  localStorage.clear(); mem.clear(); mocks.invoke.mockReset(); mocks.preview.mockReset(); mocks.guardar.length = 0;
  mocks.invoke.mockImplementation(pendente);
  calar = vi.spyOn(console, 'warn').mockImplementation(() => {});
  useAppStore.setState({ profile: { id: 'user-1' }, runs: [], raceEvents: [], shoes: [], gymSessions: [], bodyAssessments: [], coachPlans: [], coachPlanItems: [], runRacePrefill: null, planItemPrefill: null });
});
afterEach(() => { cleanup(); calar.mockRestore(); act(() => setDesignV2(false)); });

const parciais = () => document.querySelectorAll('[id^="rr-parcial-km-"]').length;
const SPLITS = [{ distance_km: 5, time_seconds: 1500 }, { distance_km: 6, time_seconds: 1800 }, { distance_km: 7, time_seconds: 2100 }];
const montaCorrida = async () => {
  act(() => setDesignV2(true));
  render(<ToastProvider><Run onClose={vi.fn()} /></ToastProvider>);
  await juntar(1);
};

describe('corrida', () => {
  it('ler, tirar uma parcial, «Guardar corrida»: com o ecrã de análise, já não há «Anular», e o pedido vai sem ela', async () => {
    mocks.preview.mockResolvedValue(lido({ distance_km: 18, duration_seconds: 5400, splits: SPLITS }));
    await montaCorrida();
    lerPrints(); await T(80);
    await waitFor(() => expect(parciais()).toBe(3));
    fireEvent.click(screen.getByRole('button', { name: 'Remover parcial 1' })); await T(20);
    expect(screen.getByText('Parcial removida.')).toBeInTheDocument();
    fireEvent.click(btn(/^Guardar corrida$/)); await T(50);
    expect(mocks.invoke).toHaveBeenCalled();
    expect(anular()).toBeNull();
    expect(envios().at(-1).typed.splits.map((x) => x.distance_km)).toEqual([6, 7]);
  });

  it('guardar falha, «Seguir sem os prints», «Guardar corrida»: já não há o «Anular» dos prints', async () => {
    mocks.preview.mockResolvedValue(lido({ distance_km: 10, duration_seconds: 3000 }));
    mocks.invoke.mockResolvedValueOnce({ data: null, error: 'x', status: 500 });
    await montaCorrida();
    lerPrints(); await T(80);
    fireEvent.click(btn(/^Guardar corrida$/)); await T(80);
    fireEvent.click(await screen.findByRole('button', { name: 'Seguir sem os prints' })); await T(30);
    expect(anular()).not.toBeNull();
    // Os lidos saíram com os prints: escreve-os.
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '10' } });
    fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '50:00' } }); await T(20);
    expect(anular()).not.toBeNull();
    fireEvent.click(btn(/^Guardar corrida$/)); await T(50);
    expect(mocks.invoke).toHaveBeenCalledTimes(2);
    expect(anular()).toBeNull();
  });

  it('tirar a única parcial durante a leitura, e a leitura traz 5, 6 e 7 km: o «Anular» sai, e ficam 3 parciais', async () => {
    let soltar; mocks.preview.mockReturnValue(new Promise((r) => { soltar = r; }));
    await montaCorrida();
    const manual = btn('Preencher à mão'); if (manual) fireEvent.click(manual);
    for (const b of screen.getAllByRole('button')) if (b.getAttribute('aria-expanded') === 'false' && !btn(/Adicionar parcial/)) fireEvent.click(b);
    fireEvent.click(btn(/Adicionar parcial/));
    lerPrints(); await T(20);
    fireEvent.click(screen.getByRole('button', { name: 'Remover parcial 1' })); await T(20);
    expect(screen.getByText('Parcial removida.')).toBeInTheDocument();
    await act(async () => { soltar(lido({ distance_km: 18, duration_seconds: 5400, splits: SPLITS })); await new Promise((r) => setTimeout(r, 80)); });
    expect(anular()).toBeNull();
    expect(parciais()).toBe(3);
  });

  it('o contrário: sem guardar nem ler, o «Anular» da parcial fica', async () => {
    mocks.preview.mockResolvedValue(lido({ distance_km: 10, duration_seconds: 3000, splits: SPLITS }));
    await montaCorrida();
    lerPrints(); await T(80);
    await waitFor(() => expect(parciais()).toBe(3));
    fireEvent.click(screen.getByRole('button', { name: 'Remover parcial 1' })); await T(20);
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '11' } }); await T(20);
    expect(anular()).not.toBeNull();
    fireEvent.click(anular()); await T(20);
    expect(parciais()).toBe(3);
  });
});

const EXS = [{ name: 'Prensa', type: 'forca', sets: [{ weight_kg: 100, reps: 10 }, { weight_kg: 80, reps: 12 }] }];
const montaGinasio = async () => {
  render(<ToastProvider><Gym onClose={vi.fn()} /></ToastProvider>);
  await juntar(1);
};
const abrirPrensa = () => fireEvent.click(screen.getByRole('button', { name: /^(?:Concluído:\s*)?Prensa/, expanded: false }));
const guardarGinasio = () => btn(/^Guardar treino$|^Guardar$|^Guardar aula$/);

describe('ginásio', () => {
  it('ler, tirar uma série, guardar: já não há «Anular», e o pedido vai com uma série', async () => {
    mocks.preview.mockResolvedValue(lido({ metrics: { duration_seconds: 3000 }, exercises: EXS }));
    await montaGinasio();
    lerPrints(); await T(80);
    abrirPrensa();
    fireEvent.click(screen.getByLabelText(/^Remover série 1 /)); await T(20);
    expect(screen.getByText('Série removida.')).toBeInTheDocument();
    fireEvent.click(guardarGinasio()); await T(50);
    expect(mocks.invoke).toHaveBeenCalled();
    expect(anular()).toBeNull();
    expect(envios().at(-1).sets.filter((x) => /Prensa/.test(x.exercise_name || x.name || ''))).toHaveLength(1);
  });

  it('guardar falha, «Seguir sem os prints», guardar: já não há o «Anular» dos prints', async () => {
    mocks.preview.mockResolvedValue(lido({ metrics: { duration_seconds: 3000 }, exercises: EXS }));
    mocks.invoke.mockResolvedValueOnce({ data: null, error: 'x', status: 500 });
    await montaGinasio();
    lerPrints(); await T(80);
    fireEvent.click(guardarGinasio()); await T(80);
    fireEvent.click(await screen.findByRole('button', { name: 'Seguir sem os prints' })); await T(30);
    expect(anular()).not.toBeNull();
    // O que veio dos prints saiu com eles: escreve uma nota.
    fireEvent.change(document.querySelector('textarea'), { target: { value: 'Pernas' } }); await T(20);
    expect(anular()).not.toBeNull();
    fireEvent.click(guardarGinasio()); await T(50);
    expect(mocks.invoke).toHaveBeenCalledTimes(2);
    expect(anular()).toBeNull();
  });

  it('tirar uma série durante a leitura: quando os valores entram, o «Anular» sai', async () => {
    mocks.preview.mockResolvedValueOnce(lido({ metrics: { duration_seconds: 3000 }, exercises: EXS }));
    await montaGinasio();
    lerPrints(); await T(80);
    await juntar(2);
    let soltar; mocks.preview.mockReturnValue(new Promise((r) => { soltar = r; }));
    lerPrints(); await T(20);
    abrirPrensa();
    fireEvent.click(screen.getByLabelText(/^Remover série 1 /)); await T(20);
    expect(screen.getByText('Série removida.')).toBeInTheDocument();
    await act(async () => { soltar(lido({ metrics: { duration_seconds: 3600 }, exercises: EXS })); await new Promise((r) => setTimeout(r, 80)); });
    expect(anular()).toBeNull();
  });

  it('mudar o exercício para cardio tira o aviso da série dele; eliminar outro exercício não o tira', async () => {
    mocks.preview.mockResolvedValue(lido({ metrics: { duration_seconds: 3000 }, exercises: [...EXS, { name: 'Remada', type: 'forca', sets: [{ weight_kg: 50, reps: 10 }] }] }));
    await montaGinasio();
    lerPrints(); await T(80);
    abrirPrensa();
    fireEvent.click(screen.getAllByLabelText(/^Remover série 1 /)[0]); await T(20);
    fireEvent.click(screen.getByRole('button', { name: /^(?:Concluído:\s*)?Remada/, expanded: false }));
    fireEvent.click(screen.getByRole('button', { name: 'Mais opções, Remada' }));
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar Remada' })); await T(20);
    expect(screen.getByText('Série removida.')).toBeInTheDocument();
    abrirPrensa();
    fireEvent.click(screen.getByRole('button', { name: 'Mais opções, Prensa' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mudar para cardio' })); await T(20);
    expect(screen.queryByText('Série removida.')).toBeNull();
  });
});
