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
const dur = () => document.getElementById('rr-duracao')?.value ?? null;

/* 21.ª crítica, P1: com prints, «Guardar corrida» gravava sem distância ou sem tempo quando a leitura não os trouxe, ou
   quando se apagaram em «Confirma os números», e só depois avisava. À mão, o mesmo caso trava (missingCoreV2). Agora a
   mesma guarda, com o erro e o foco no campo, só com os prints de agora lidos: com a leitura falhada, a Carol lê-os ao
   guardar. */
const guardar = async () => {
  const b = screen.getByRole('button', { name: /^Guardar corrida$/ });
  fireEvent.click(b);
  await act(() => new Promise((r) => setTimeout(r, 80)));
};
// O pedido de guardar (o que não é a leitura dos prints).
const gravou = () => mocks.invoke.mock.calls.filter(([, o]) => o?.body?.mode !== 'preview').length;
const GRAVADA = { data: { run: { id: 'r1', date: todayISO(), kind: 'treino', name: 'Corrida', distance_km: 10, duration_seconds: 3000, details: {}, photo_paths: [] } }, error: null };

describe('corrida com prints: guardar sem a distância ou sem o tempo', () => {
  it('a leitura não trouxe o tempo: trava, com a frase e o foco no tempo, sem gravar', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 10 })).mockResolvedValue(GRAVADA);
    render(<ToastProvider><RunRegistration onClose={vi.fn()} /></ToastProvider>);
    await juntar(1); await ler(1);
    expect(dist()).toBe('10');
    await guardar();
    expect(gravou()).toBe(0);
    expect(screen.getByText('Para guardar, falta o tempo.')).toBeInTheDocument();
    expect(document.activeElement?.id).toBe('rr-duracao');
  });

  it('apagar a distância lida: trava, com a frase e o foco na distância, sem gravar', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 10, duration_seconds: 3000 })).mockResolvedValue(GRAVADA);
    render(<ToastProvider><RunRegistration onClose={vi.fn()} /></ToastProvider>);
    await juntar(1); await ler(1);
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '' } });
    await guardar();
    expect(gravou()).toBe(0);
    expect(screen.getByText('Para guardar, falta a distância.')).toBeInTheDocument();
    expect(document.activeElement?.id).toBe('rr-distancia');
  });

  it('o contrário: com a distância e o tempo lidos, grava', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 10, duration_seconds: 3000 })).mockResolvedValue(GRAVADA);
    render(<ToastProvider><RunRegistration onClose={vi.fn()} /></ToastProvider>);
    await juntar(1); await ler(1);
    expect(dur()).not.toBe('');
    await guardar();
    await waitFor(() => expect(gravou()).toBe(1));
  });

  // Nos treinos de repetições a distância é opcional, também à mão (missingCoreV2).
  it('o contrário: intervalos lidos só com o tempo, grava sem a distância', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ duration_seconds: 3000 })).mockResolvedValue(GRAVADA);
    render(<ToastProvider><RunRegistration onClose={vi.fn()} /></ToastProvider>);
    await juntar(1); await ler(1);
    fireEvent.change(document.getElementById('rr-tipo-de-treino'), { target: { value: 'intervalos' } });
    await guardar();
    await waitFor(() => expect(gravou()).toBe(1));
  });
});
