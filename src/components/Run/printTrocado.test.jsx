import React from 'react';
import { render, screen, fireEvent, waitFor, act, within, cleanup } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useAppStore } from '../../store';
import RunRegistration from './RunRegistration';
import { setDesignV2 } from '../../utils/designV2';
import { todayISO } from '../../lib/utils';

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

  it('dois lidos, sai um: os valores esperam pela nova leitura, que substitui os lidos intactos mesmo sem os trazer', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 21.1, avg_heart_rate_bpm: 160 })).mockResolvedValueOnce(lido({ distance_km: 10 }));
    render(<RunRegistration onClose={vi.fn()} />);
    await juntar(1);
    await juntar(2);
    await ler(1);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(dist()).toBe('21,1');
    await ler(2);
    expect(dist()).toBe('10');
    expect(fc() ?? '').toBe('');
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
