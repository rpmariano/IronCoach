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
import Run from './RunRegistration';
const manual = () => { const b = btn('Preencher à mão'); if (b) fireEvent.click(b); };
const abrirDetalhes = (nome) => {
  if (btn(nome)) return;
  for (const b of screen.getAllByRole('button')) if (b.getAttribute('aria-expanded') === 'false') fireEvent.click(b);
};
const km = (i) => document.getElementById(`rr-parcial-km-${i}`);
const zona = (i) => document.getElementById(`rr-zona-min-${i}`);

/* Revisão do bloco B, dados e registos, 5: as parciais e as zonas de FC tinham a chave pelo índice. */
it('parcial com «6o» removida: a nova abre vazia', async () => {
  render(<T><Run onClose={vi.fn()} /></T>); manual(); abrirDetalhes(/Adicionar parcial/);
  fireEvent.click(btn(/Adicionar parcial/));
  fireEvent.change(km(0), { target: { value: '6o' } }); fireEvent.blur(km(0));
  fireEvent.click(btn('Remover parcial 1')); await sleep(30);
  expect(km(0)).toBeNull();
  fireEvent.click(btn(/Adicionar parcial/)); await sleep(30);
  expect(km(0).value).toBe('');
});

it('remover a 1.ª de duas parciais: a 2.ª fica com o texto dela', async () => {
  render(<T><Run onClose={vi.fn()} /></T>); manual(); abrirDetalhes(/Adicionar parcial/);
  fireEvent.click(btn(/Adicionar parcial/)); fireEvent.click(btn(/Adicionar parcial/));
  fireEvent.change(km(0), { target: { value: '5' } });
  fireEvent.change(km(1), { target: { value: '6o' } });
  fireEvent.click(btn('Remover parcial 1')); await sleep(30);
  expect(km(0).value).toBe('6o');
  expect(km(1)).toBeNull();
  // E a que entra a seguir não traz o «6o» da que subiu.
  fireEvent.click(btn(/Adicionar parcial/)); await sleep(30);
  expect(km(1).value).toBe('');
});

it('o caminho contrário: remover a 2.ª deixa a 1.ª como estava', async () => {
  render(<T><Run onClose={vi.fn()} /></T>); manual(); abrirDetalhes(/Adicionar parcial/);
  fireEvent.click(btn(/Adicionar parcial/)); fireEvent.click(btn(/Adicionar parcial/));
  fireEvent.change(km(0), { target: { value: '5o' } });
  fireEvent.change(km(1), { target: { value: '6' } });
  fireEvent.click(btn('Remover parcial 2')); await sleep(30);
  expect(km(0).value).toBe('5o');
  expect(km(1)).toBeNull();
});

it('zonas de FC: remover a 1.ª de duas deixa à 2.ª o texto dela, e a nova abre vazia', async () => {
  render(<T><Run onClose={vi.fn()} /></T>); manual(); abrirDetalhes(/Adicionar zona/);
  fireEvent.click(btn(/Adicionar zona/)); fireEvent.click(btn(/Adicionar zona/));
  fireEvent.change(zona(0), { target: { value: '12' } });
  fireEvent.change(zona(1), { target: { value: '9o' } });
  fireEvent.click(btn('Remover zona 1')); await sleep(30);
  expect(zona(0).value).toBe('9o');
  fireEvent.click(btn(/Adicionar zona/)); await sleep(30);
  expect(zona(1).value).toBe('');
});

/* Revisão dos dados e registos, 5: ao remover a parcial anterior, a linha que sobe ficava inválida sem a frase: a
   frase guardava-se pelo id do campo (rr-parcial-km-1), e a linha passava a ser a -0. Segue a linha. */
it('remover a 1.ª de duas parciais: a 2.ª, inválida, sobe com a frase dela', async () => {
  render(<T><Run onClose={vi.fn()} /></T>); manual(); abrirDetalhes(/Adicionar parcial/);
  fireEvent.click(btn(/Adicionar parcial/)); fireEvent.click(btn(/Adicionar parcial/));
  fireEvent.change(km(0), { target: { value: '5' } });
  fireEvent.change(km(1), { target: { value: '6o' } }); fireEvent.blur(km(1)); await sleep(30);
  const frase = document.getElementById('rr-parcial-km-1-erro')?.textContent;
  expect(frase).toBeTruthy();
  fireEvent.click(btn('Remover parcial 1')); await sleep(30);
  expect(document.getElementById('rr-parcial-km-0-erro')?.textContent).toBe(frase);
  expect(km(0)).toHaveAccessibleDescription(frase);
});

it('zonas de FC: remover a 1.ª de duas, a 2.ª inválida sobe com a frase dela', async () => {
  render(<T><Run onClose={vi.fn()} /></T>); manual(); abrirDetalhes(/Adicionar zona/);
  fireEvent.click(btn(/Adicionar zona/)); fireEvent.click(btn(/Adicionar zona/));
  fireEvent.change(zona(0), { target: { value: '10' } });
  fireEvent.change(zona(1), { target: { value: '99999' } }); fireEvent.blur(zona(1)); await sleep(30);
  const frase = document.getElementById('rr-zona-min-1-erro')?.textContent;
  expect(frase).toBeTruthy();
  fireEvent.click(btn('Remover zona 1')); await sleep(30);
  expect(document.getElementById('rr-zona-min-0-erro')?.textContent).toBe(frase);
});

it('o caminho contrário: remover a 2.ª parcial deixa a 1.ª com a frase dela, e a 2.ª sai sem frase', async () => {
  render(<T><Run onClose={vi.fn()} /></T>); manual(); abrirDetalhes(/Adicionar parcial/);
  fireEvent.click(btn(/Adicionar parcial/)); fireEvent.click(btn(/Adicionar parcial/));
  fireEvent.change(km(0), { target: { value: '6o' } }); fireEvent.blur(km(0)); await sleep(30);
  const frase = document.getElementById('rr-parcial-km-0-erro')?.textContent;
  expect(frase).toBeTruthy();
  fireEvent.click(btn('Remover parcial 2')); await sleep(30);
  expect(document.getElementById('rr-parcial-km-0-erro')?.textContent).toBe(frase);
  expect(document.getElementById('rr-parcial-km-1-erro')).toBeNull();
});
