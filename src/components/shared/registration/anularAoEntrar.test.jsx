import React from 'react';
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useAppStore } from '../../../store';
import { ToastProvider } from '../ToastProvider';
import { setDesignV2 } from '../../../utils/designV2';

/* Revisão de b3283fdb (bloqueava): o «Anular» dos prints saía ao escolher o ficheiro, e não quando a imagem entra,
   depois de comprimida. Um aviso nascido durante a compressão ficava, e repunha por cima do que entrou. Agora sai na
   mesma atualização que junta a imagem, e só se ela entrar: uma imagem que não se lê não muda nada, e o aviso fica. */
vi.setConfig({ testTimeout: 20000 });
vi.mock('../../../utils/firstRecord', () => ({ firstRecordMoment: () => null }));
vi.mock('@formulas/runRecord.ts', () => ({ runRecordMoment: () => null }));
vi.mock('../../../utils/bodyGoal', () => ({ bodyGoalMoment: () => null }));
const mocks = vi.hoisted(() => ({ invoke: vi.fn(), pendentes: [] }));
vi.mock('../../../lib/supabase', () => {
  const chain = () => { const c = { select: () => c, eq: () => c, order: () => c, limit: () => c, in: () => c, single: () => Promise.resolve({ data: null, error: null }), then: (r) => Promise.resolve({ data: [], error: null }).then(r), update: () => c, insert: () => c, delete: () => c }; return c; };
  return {
    supabase: { from: chain, storage: { from: () => ({ upload: (p) => Promise.resolve({ data: { path: p }, error: null }), remove: () => Promise.resolve({ error: null }), createSignedUrl: () => Promise.resolve({ data: { signedUrl: 'https://s/x' }, error: null }), createSignedUrls: (p) => Promise.resolve({ data: p.map(() => ({ signedUrl: 'https://s/x' })), error: null }) }) } },
    invokeEdgeFunctionWithTimeout: (...a) => mocks.invoke(...a),
  };
});
// Cada compressão fica pendente até o teste a soltar (`entra`) ou a fazer falhar (`ilegivel`).
vi.mock('../../../lib/image', () => ({ compressImage: () => new Promise((res, rej) => { mocks.pendentes.push({ res, rej }); }) }));
import { draftMediaStore } from '../../../utils/draftMediaPersistence';
const mem = new Map(); draftMediaStore.load = async (k) => mem.get(k); draftMediaStore.save = async (k, v) => { mem.set(k, v); }; draftMediaStore.remove = async (k) => { mem.delete(k); };
import Run from '../../Run/RunRegistration';
import Gym from '../../Gym/GymRegistration';
import Body from '../../Body/BodyRegistration';

const T = (ms = 0) => act(() => new Promise((r) => setTimeout(r, ms)));
const escolhe = async () => {
  fireEvent.change(document.querySelector('input[type="file"]:not([accept*="pdf"])'), { target: { files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] } });
  await T(5);
};
const entra = async () => { await act(async () => { mocks.pendentes.shift().res({ dataUrl: 'data:image/jpeg;base64,AAA', base64: 'AAA' }); await new Promise((r) => setTimeout(r, 10)); }); };
const ilegivel = async () => { await act(async () => { mocks.pendentes.shift().rej(new Error('não se lê')); await new Promise((r) => setTimeout(r, 10)); }); };
const prints = () => screen.queryAllByRole('button', { name: /^Remover print \d+$/ }).length;
const anular = () => screen.queryByRole('button', { name: 'Anular' });
let calar;
beforeEach(() => {
  localStorage.clear(); mem.clear(); mocks.invoke.mockReset(); mocks.pendentes.length = 0;
  calar = vi.spyOn(console, 'warn').mockImplementation(() => {});
  useAppStore.setState({ profile: { id: 'user-1' }, runs: [], raceEvents: [], shoes: [], gymSessions: [], bodyAssessments: [], coachPlans: [], coachPlanItems: [], runRacePrefill: null, planItemPrefill: null });
});
afterEach(() => { cleanup(); calar.mockRestore(); act(() => setDesignV2(false)); });

describe.each([
  ['corrida', Run, true],
  ['ginásio', Gym, false],
  ['avaliação', Body, false],
])('%s: o «Anular» dos prints sai quando a imagem entra', (_n, Comp, v2) => {
  const monta = async (n) => {
    if (v2) act(() => setDesignV2(true));
    render(<ToastProvider><Comp onClose={vi.fn()} /></ToastProvider>);
    for (let i = 0; i < n; i++) { await escolhe(); await entra(); }
    expect(prints()).toBe(n);
  };

  it('com 5 prints, dois a comprimir, tirar um dos 5: os dois entram, o «Anular» sai, e ficam 6 (não 7)', async () => {
    await monta(5);
    await escolhe(); await escolhe();
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 2' })); await T(5);
    expect(prints()).toBe(4);
    expect(anular()).not.toBeNull();
    await entra();
    expect(anular()).toBeNull();
    await entra();
    expect(prints()).toBe(6);
    expect(anular()).toBeNull();
  });

  it('o contrário: com a imagem a comprimir, o aviso de um print tirado ainda está, e «Anular» repõe-no', async () => {
    await monta(2);
    await escolhe();
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' })); await T(5);
    expect(prints()).toBe(1);
    fireEvent.click(anular()); await T(10);
    expect(prints()).toBe(2);
    await entra();
    expect(prints()).toBe(3);
  });

  it('tirar um print e escolher uma imagem que não se lê: não entra, e o aviso fica; «Anular» repõe o print tirado', async () => {
    await monta(2);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' })); await T(5);
    await escolhe();
    expect(anular()).not.toBeNull();
    await ilegivel();
    expect(prints()).toBe(1);
    expect(anular()).not.toBeNull();
    fireEvent.click(anular()); await T(10);
    await waitFor(() => expect(prints()).toBe(2));
  });
});
