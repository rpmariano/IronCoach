import React from 'react';
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react';
import { it, expect, beforeEach, vi } from 'vitest';
import { useAppStore } from '../../store';
import { ToastProvider } from '../shared/ToastProvider';
vi.setConfig({ testTimeout: 20000 });
vi.mock('../../utils/firstRecord', () => ({ firstRecordMoment: () => null }));
const mocks = vi.hoisted(() => ({ invoke: vi.fn(), preview: vi.fn(), updates: [] }));
vi.mock('../../lib/supabase', () => {
  const chain = () => { const c = { select: () => c, eq: () => c, order: () => c, limit: () => c, in: () => c, single: () => Promise.resolve({ data: null, error: null }), then: (r) => Promise.resolve({ data: [], error: null }).then(r), update: (p) => { mocks.updates.push(p); return c; }, insert: () => c, delete: () => c }; return c; };
  return {
  supabase: { from: chain, storage: { from: () => ({ upload: () => Promise.resolve({ data: {}, error: null }), remove: () => Promise.resolve({ error: null }), createSignedUrl: () => Promise.resolve({ data: { signedUrl: 'https://s/x' }, error: null }), createSignedUrls: (p) => Promise.resolve({ data: p.map(() => ({ signedUrl: 'https://s/x' })), error: null }) }) } },
  invokeEdgeFunctionWithTimeout: (...a) => (a[1]?.body?.mode === 'preview' ? mocks.preview(...a) : mocks.invoke(...a)),
}; });
vi.mock('../../lib/image', () => ({ compressImage: () => Promise.resolve({ dataUrl: 'data:image/jpeg;base64,AAA', base64: 'AAA' }) }));
const Q429 = (scope) => ({ data: null, error: scope === 'hour' ? 'Fizeste muitos pedidos. Tenta outra vez daqui a 12 minutos.' : 'Amanhã continuo.', isQuota: true, quotaScope: scope, status: 429 });
const T = ({ children }) => <ToastProvider>{children}</ToastProvider>;
const btn = (n) => screen.queryByRole('button', { name: n });
const foto = async (alt) => { fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] } }); await screen.findByAltText(alt); };
const sleep = (ms) => act(() => new Promise((r) => setTimeout(r, ms)));
beforeEach(() => { localStorage.clear(); mocks.invoke.mockReset(); mocks.preview.mockReset(); useAppStore.setState({ profile: { id: 'user-1' }, runs: [], raceEvents: [], meals: [], gymSessions: [], bodyAssessments: [] }); });
const dialogo = async () => { fireEvent.click(screen.getAllByRole('button', { name: 'Fechar' })[0]); await sleep(50); return { manter: !!btn('Sair e guardar o rascunho'), guardar: !!btn('Guardar e sair'), texto: document.querySelector('[role="dialog"],[role="alertdialog"]')?.textContent }; };
import { draftMediaStore } from '../../utils/draftMediaPersistence';
const mem = new Map(); draftMediaStore.load = async (k) => mem.get(k); draftMediaStore.save = async (k, v) => { mem.set(k, v); }; draftMediaStore.remove = async (k) => { mem.delete(k); };
import Gym from './GymRegistration';


/* Revisão do print trocado, 3.ª ronda, 3: com dois prints lidos, tirar um deixava os lidos à espera da nova leitura;
   se ela falhava, vinha vazia ou ele guardava sem reler, ficava o valor do print que saiu. Saem logo. */
const LIDO = { data: { preview: { exercises: [{ name: 'Supino', type: 'forca', sets: [{ reps: 8, weight: 60 }] }], metrics: { duration_seconds: 3000, avg_hr: 140 }, categories: [], class_types: [], session_name: null }, questions: [], readable: true }, error: null };
const duracao = () => screen.queryByLabelText('Duração')?.value ?? null;
const supino = () => screen.queryAllByDisplayValue('Supino').length;

it('dois prints lidos, sai um: a duração e o exercício lidos saem logo, e a releitura que falha não os traz', async () => {
  mocks.preview.mockResolvedValueOnce(LIDO).mockResolvedValueOnce({ data: null, error: 'x', status: 500 });
  render(<T><Gym onClose={vi.fn()} /></T>); await foto('Print 1'); await foto('Print 2');
  fireEvent.click(btn('Ler e preencher')); await waitFor(() => expect(duracao()).toBe('50:00'));
  expect(supino()).toBe(1);
  fireEvent.click(btn('Remover print 1')); await sleep(30);
  expect(duracao() ?? '').toBe('');
  expect(supino()).toBe(0);
  fireEvent.click(btn('Ler e preencher')); await waitFor(() => expect(mocks.preview).toHaveBeenCalledTimes(2)); await sleep(30);
  expect(duracao() ?? '').toBe('');
  expect(supino()).toBe(0);
});

it('o caminho contrário: a duração que ele mudou fica quando sai um print', async () => {
  mocks.preview.mockResolvedValueOnce(LIDO);
  render(<T><Gym onClose={vi.fn()} /></T>); await foto('Print 1'); await foto('Print 2');
  fireEvent.click(btn('Ler e preencher')); await waitFor(() => expect(duracao()).toBe('50:00'));
  fireEvent.change(screen.getByLabelText('Duração'), { target: { value: '55:00' } });
  fireEvent.click(btn('Remover print 1')); await sleep(30);
  expect(duracao()).toBe('55:00');
});
