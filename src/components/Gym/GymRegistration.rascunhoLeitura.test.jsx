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

/* Revisão do bloco B, dados e registos, 6: o rascunho do ginásio não guardava quantos prints a leitura viu nem
   quantos tentou. Depois de recarregar, os prints pediam nova leitura e as respostas repostas à Carol não serviam. */
const Q = { id: 'r1', kind: 'contexto', topic: 'local', item_name: null, question: 'Foi na máquina?', options: ['Sim', 'Não'], assumed: 'Não', impact_kcal: 0, impact_protein_g: 0, answer: null, answered_at: null };
const LIDO = { data: { preview: { exercises: [], metrics: { duration_seconds: 3000 }, categories: [], class_types: [], session_name: 'X' }, questions: [Q], readable: true }, error: null };

it('recarregar depois de ler e responder: não pede nova leitura, e a resposta fica', async () => {
  mocks.preview.mockResolvedValue(LIDO);
  const { unmount } = render(<T><Gym onClose={vi.fn()} /></T>); await foto('Print 1');
  fireEvent.click(btn('Ler e preencher')); await screen.findByTestId('carol-question-r1');
  fireEvent.click(btn('Sim')); await sleep(800);
  unmount();
  render(<T><Gym onClose={vi.fn()} /></T>); await screen.findByAltText('Print 1'); await sleep(100);
  expect(screen.getByTestId('carol-question-r1')).toBeInTheDocument();
  expect(btn(/Guardar treino/i).disabled).toBe(false);
  expect(mocks.preview).toHaveBeenCalledTimes(1);
});

it('o caminho contrário: um print por ler continua por ler depois de recarregar', async () => {
  const { unmount } = render(<T><Gym onClose={vi.fn()} /></T>); await foto('Print 1');
  await sleep(800); unmount();
  render(<T><Gym onClose={vi.fn()} /></T>); await screen.findByAltText('Print 1'); await sleep(100);
  expect(btn(/Guardar treino/i)?.disabled ?? true).toBe(true);
});
