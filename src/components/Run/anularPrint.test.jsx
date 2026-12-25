import React from 'react';
import { render, screen, fireEvent, waitFor, act, within, cleanup } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useAppStore } from '../../store';
import RunRegistration from './RunRegistration';
import { setDesignV2 } from '../../utils/designV2';
import { todayISO } from '../../lib/utils';
import { ToastProvider } from '../shared/ToastProvider';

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

/* Bloco C da 20.ª: «Anular» também ao tirar um print, como na avaliação. O print volta ao lugar dele e, sem nada a
   meio, a leitura e o que saiu com ele; o que ele escreveu entretanto fica. */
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
const campo = (id) => document.getElementById(id)?.value ?? null;
const montar = () => render(<ToastProvider><RunRegistration onClose={vi.fn()} /></ToastProvider>);

describe('corrida: «Anular» ao tirar um print', () => {
  it('tirar o print lido e «Anular»: o print volta, com a distância e a FC que vieram dele', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 21.1, avg_heart_rate_bpm: 160 }));
    montar();
    await juntar(1);
    await ler(1);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await waitFor(() => expect(campo('rr-distancia')).toBe(''));
    expect(await screen.findByText('Print removido.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Anular' }));
    await screen.findByAltText('Print 1');
    await waitFor(() => expect(campo('rr-distancia')).toBe('21,1'));
    expect(campo('rr-fc-media-bpm')).toBe('160');
  });

  it('o que ele escreveu entretanto fica: a distância escrita não volta ao valor lido', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 21.1, avg_heart_rate_bpm: 160 }));
    montar();
    await juntar(1);
    await ler(1);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await waitFor(() => expect(campo('rr-distancia')).toBe(''));
    fireEvent.change(document.getElementById('rr-distancia'), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Anular' }));
    await screen.findByAltText('Print 1');
    await waitFor(() => expect(campo('rr-fc-media-bpm')).toBe('160'));
    expect(campo('rr-distancia')).toBe('12');
  });

  /* Revisão de 7674f3f8 (bloqueava): começar outra leitura tira o «Anular»; a leitura nova fica. */
  it('o caminho contrário: com outra leitura entretanto, o «Anular» já não está e ficam os valores da nova', async () => {
    mocks.invoke.mockResolvedValueOnce(lido({ distance_km: 21.1 })).mockResolvedValueOnce(lido({ distance_km: 10 }));
    montar();
    await juntar(1);
    await juntar(2);
    await ler(1);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await ler(2);
    expect(campo('rr-distancia')).toBe('10');
    expect(screen.queryByRole('button', { name: 'Anular' })).toBeNull();
    expect(screen.getAllByRole('button', { name: /^Remover print \d$/ })).toHaveLength(1);
  });
});
