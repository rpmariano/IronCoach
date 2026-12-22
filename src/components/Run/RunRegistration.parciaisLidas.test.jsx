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

/* 4.ª revisão da 19.ª, médio 3: as parciais lidas e intocadas só avisam da soma; escritas à mão, travam. */
describe('parciais lidas em tempo total, duração em movimento', () => {
  const ler = async (splits, mexer = null) => {
    mocks.invoke
      .mockResolvedValueOnce({ data: { preview: { distance_km: 10, duration_seconds: 3000, splits } }, error: null })
      .mockResolvedValue({ data: { run: { id: 'run-p', name: 'x', date: todayISO(), kind: 'treino', training_type: 'continuo', distance_km: 10, duration_seconds: 3000, details: {}, photo_paths: ['a'] } }, error: null });
    render(<RunRegistration onClose={vi.fn()} />);
    fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [new File(['x'], 'print.jpg', { type: 'image/jpeg' })] } });
    await screen.findByAltText('Print 1');
    fireEvent.click(screen.getByRole('button', { name: 'Ler e preencher' }));
    await screen.findByTestId('v2-reg-confirm');
    await act(() => new Promise((r) => setTimeout(r, 100)));
    if (mexer) mexer();
    fireEvent.click(screen.getByRole('button', { name: /Guardar corrida/ }));
    await act(() => new Promise((r) => setTimeout(r, 300)));
    return mocks.invoke.mock.calls.length;
  };
  it('controlo: a soma igual à duração grava', async () => { expect(await ler([{ distance_km: 5, time_seconds: 1500 }, { distance_km: 5, time_seconds: 1500 }])).toBe(2); });
  it('paragem de 4 min num semáforo: as parciais somam 54:00 e a corrida 50:00; devia gravar com aviso, como as zonas', async () => {
    expect(await ler([{ distance_km: 5, time_seconds: 1500 }, { distance_km: 5, time_seconds: 1740 }])).toBe(2);
    expect(screen.getByTestId('rr-parciais-aviso')).toHaveTextContent('As parciais somam 54:00, mais do que a corrida (50:00). Se o relógio conta o tempo total e a duração é em movimento, está certo.');
  });
  it('mexidas à mão, a soma acima da duração trava, como nas zonas', async () => {
    const mexer = () => fireEvent.change(document.getElementById('rr-parcial-tempo-1'), { target: { value: '29:01' } });
    expect(await ler([{ distance_km: 5, time_seconds: 1500 }, { distance_km: 5, time_seconds: 1740 }], mexer)).toBe(1);
  });
});
