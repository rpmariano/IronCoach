import React from 'react';
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react';
import { it, expect, beforeEach, vi } from 'vitest';
import { useAppStore } from '../../../store';
import { ToastProvider } from '../ToastProvider';
vi.setConfig({ testTimeout: 20000 });
vi.mock('../../../utils/firstRecord', () => ({ firstRecordMoment: () => null }));
const mocks = vi.hoisted(() => ({ invoke: vi.fn(), preview: vi.fn(), updates: [] }));
vi.mock('../../../lib/supabase', () => {
  const chain = () => { const c = { select: () => c, eq: () => c, order: () => c, limit: () => c, in: () => c, single: () => Promise.resolve({ data: null, error: null }), then: (r) => Promise.resolve({ data: [], error: null }).then(r), update: (p) => { mocks.updates.push(p); return c; }, insert: () => c, delete: () => c }; return c; };
  return {
  supabase: { from: chain, storage: { from: () => ({ upload: () => Promise.resolve({ data: {}, error: null }), remove: () => Promise.resolve({ error: null }), createSignedUrl: () => Promise.resolve({ data: { signedUrl: 'https://s/x' }, error: null }), createSignedUrls: (p) => Promise.resolve({ data: p.map(() => ({ signedUrl: 'https://s/x' })), error: null }) }) } },
  invokeEdgeFunctionWithTimeout: (...a) => (a[1]?.body?.mode === 'preview' ? mocks.preview(...a) : mocks.invoke(...a)),
}; });
vi.mock('../../../lib/image', () => ({ compressImage: () => Promise.resolve({ dataUrl: 'data:image/jpeg;base64,AAA', base64: 'AAA' }) }));
const Q429 = (scope) => ({ data: null, error: scope === 'hour' ? 'Fizeste muitos pedidos. Tenta outra vez daqui a 12 minutos.' : 'Amanhã continuo.', isQuota: true, quotaScope: scope, status: 429 });
const T = ({ children }) => <ToastProvider>{children}</ToastProvider>;
const btn = (n) => screen.queryByRole('button', { name: n });
const foto = async (alt) => { fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] } }); await screen.findByAltText(alt); };
const sleep = (ms) => act(() => new Promise((r) => setTimeout(r, ms)));
beforeEach(() => { localStorage.clear(); mocks.invoke.mockReset(); mocks.preview.mockReset(); useAppStore.setState({ profile: { id: 'user-1' }, runs: [], raceEvents: [], meals: [], gymSessions: [], bodyAssessments: [] }); });
const dialogo = async () => { fireEvent.click(screen.getAllByRole('button', { name: 'Fechar' })[0]); await sleep(50); return { manter: !!btn('Sair e guardar o rascunho'), guardar: !!btn('Guardar e sair'), texto: document.querySelector('[role="dialog"],[role="alertdialog"]')?.textContent }; };
import { draftMediaStore } from '../../../utils/draftMediaPersistence';
const mem = new Map(); draftMediaStore.load = async (k) => mem.get(k); draftMediaStore.save = async (k, v) => { mem.set(k, v); }; draftMediaStore.remove = async (k) => { mem.delete(k); };
import Gym from '../../Gym/GymRegistration';
import Body from '../../Body/BodyRegistration';
import Meal from '../../Nutrition/MealRegistration';

/* Revisão do bloco B, dados e registos, 4: só com fotos (ou prints), o rascunho não guardava a data, a hora e o
   tipo; no dia seguinte a refeição caía no dia errado. */
const rascunho = (fim) => { const k = Object.keys(localStorage).find((x) => x.endsWith(fim)); return k ? JSON.parse(localStorage.getItem(k)) : null; };

it('refeição só com uma foto: o rascunho guarda a data, a hora e o tipo', async () => {
  const { unmount } = render(<T><Meal onClose={vi.fn()} /></T>);
  await foto('Foto da refeição 1');
  await sleep(700);
  unmount();
  const r = rascunho('refeicao-rascunho:nova');
  expect(r).not.toBeNull();
  expect(r.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(r).toHaveProperty('mealTime');
  expect(r).toHaveProperty('mealType');
});

it('ginásio só com um print: o rascunho guarda a data e a hora', async () => {
  const { unmount } = render(<T><Gym onClose={vi.fn()} /></T>);
  await foto('Print 1');
  await sleep(700);
  unmount();
  const r = Object.keys(localStorage).filter((k) => /rascunho/.test(k) && !/:scroll$/.test(k)).map((k) => JSON.parse(localStorage.getItem(k))).find((v) => v && typeof v === 'object' && 'date' in v);
  expect(r).toBeTruthy();
  expect(r.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(r).toHaveProperty('startTime');
});

it('o caminho contrário: abrir e fechar sem nada não deixa rascunho', async () => {
  const { unmount } = render(<T><Meal onClose={vi.fn()} /></T>);
  await sleep(700);
  unmount();
  expect(rascunho('refeicao-rascunho:nova')).toBeNull();
});

/* Revisão do bloco B, pequenos: um treino de ginásio só com prints por ler fechava sem perguntar. */
it('ginásio só com um print por ler: fechar pergunta antes de sair', async () => {
  const onClose = vi.fn();
  render(<T><Gym onClose={onClose} /></T>);
  await foto('Print 1');
  const d = await dialogo();
  expect(d.manter || d.guardar).toBe(true);
  expect(onClose).not.toHaveBeenCalled();
});

it('o caminho contrário: o ginásio sem nada fecha logo', async () => {
  mem.clear(); // os prints dos testes de cima ficavam no rascunho das fotos
  const onClose = vi.fn();
  render(<T><Gym onClose={onClose} /></T>);
  await sleep(20);
  const d = await dialogo();
  expect(d.manter || d.guardar).toBe(false);
});

/* Revisão do bloco B (coordenador): a avaliação só com prints guarda a data e a hora no rascunho, como a
   refeição e o ginásio (cca31143). */
it('avaliação só com um print: o rascunho guarda a data e a hora', async () => {
  mem.clear();
  const { unmount } = render(<T><Body onClose={vi.fn()} /></T>);
  fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] } });
  await sleep(50);
  await sleep(700);
  unmount();
  const r = rascunho('avaliacao-rascunho:nova');
  expect(r).not.toBeNull();
  expect(r.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(r).toHaveProperty('assessmentTime');
});

/* Revisão dos dados e registos, 6: juntar uma foto, tirá-la e sair sem ✕ deixava um rascunho vazio, que no dia
   seguinte abria com «Retomei o que tinhas escrito» e a data da véspera. Um rascunho que fica sem nada apaga-se. */
it('refeição: juntar uma foto e tirá-la não deixa rascunho', async () => {
  mem.clear();
  const { unmount } = render(<T><Meal onClose={vi.fn()} /></T>);
  await foto('Foto da refeição 1');
  await sleep(700);
  expect(rascunho('refeicao-rascunho:nova')).not.toBeNull();
  fireEvent.click(btn('Remover foto 1'));
  await sleep(700);
  unmount();
  expect(rascunho('refeicao-rascunho:nova')).toBeNull();
});

it('ginásio: juntar um print e tirá-lo não deixa rascunho', async () => {
  mem.clear();
  const tem = () => Object.keys(localStorage).filter((k) => /rascunho/.test(k) && !/:scroll$/.test(k)).map((k) => JSON.parse(localStorage.getItem(k))).some((v) => v && typeof v === 'object' && 'date' in v);
  const { unmount } = render(<T><Gym onClose={vi.fn()} /></T>);
  await foto('Print 1');
  await sleep(700);
  expect(tem()).toBe(true);
  fireEvent.click(btn('Remover print 1'));
  await sleep(700);
  unmount();
  expect(tem()).toBe(false);
});

it('o caminho contrário: com duas fotos, tirar uma deixa o rascunho', async () => {
  mem.clear();
  const { unmount } = render(<T><Meal onClose={vi.fn()} /></T>);
  await foto('Foto da refeição 1');
  await foto('Foto da refeição 2');
  fireEvent.click(btn('Remover foto 1'));
  await sleep(700);
  unmount();
  expect(rascunho('refeicao-rascunho:nova')).not.toBeNull();
});

/* Revisão de 2629a2da (bloqueava): a refeição enviada sem resposta, com a foto tirada e outra junta, saía com outro
   client_request_id e podia ficar a dobrar. O rascunho vazio apaga-se; o pedido fica. */
it.each([
  ['refeição', Meal, 'Foto da refeição 1', 'Remover foto 1', 'refeicao-rascunho:nova'],
  ['ginásio', Gym, 'Print 1', 'Remover print 1', null],
])('%s: tirar a única foto apaga o rascunho, mas não o pedido', async (_n, Comp, alt, remover, fim) => {
  mem.clear();
  const { unmount } = render(<T><Comp onClose={vi.fn()} /></T>);
  await foto(alt);
  await sleep(700);
  const chave = fim ? Object.keys(localStorage).find((x) => x.endsWith(fim))
    : Object.keys(localStorage).find((k) => /rascunho/.test(k) && !/:(scroll|pedido)$/.test(k) && 'date' in (JSON.parse(localStorage.getItem(k)) || {}));
  expect(chave).toBeTruthy();
  // O envio que ficou sem resposta: o pedido com o id e o resumo do que foi.
  localStorage.setItem(`${chave}:pedido`, JSON.stringify({ id: 'req-1', sums: ['s1'], recordId: null }));
  fireEvent.click(btn(remover));
  await sleep(700);
  expect(localStorage.getItem(chave)).toBeNull();
  expect(JSON.parse(localStorage.getItem(`${chave}:pedido`))).toMatchObject({ id: 'req-1' });
  unmount();
});
