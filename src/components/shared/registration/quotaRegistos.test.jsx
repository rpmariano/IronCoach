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
import Run from '../../Run/RunRegistration';
import Meal from '../../Nutrition/MealRegistration';
import { leaveQuota } from '../../../utils/useQuotaHit';
import { relogioAoMeioDia } from '../../../test/relogioMeioDia';

// Os registos escrevem horas de hoje («07:15»): de madrugada seriam horas futuras (testes da madrugada).
relogioAoMeioDia();
const manual = () => { const b = btn('Preencher à mão'); if (b) fireEvent.click(b); };

/* Revisão do bloco B, dados e registos, 1: o limite (429) num registo à mão, numa edição ou na leitura dos
   prints não chegava ao aviso de saída, que só via a quota da análise: oferecia «Guardar e sair», que voltava a
   falhar, e não «Sair e guardar o rascunho». */
const gymManual = async (res) => {
  mocks.invoke.mockResolvedValue(res);
  render(<T><Gym onClose={vi.fn()} /></T>); manual();
  fireEvent.change(screen.getByLabelText('Duração'), { target: { value: '50:00' } });
  fireEvent.click(btn(/Guardar treino/i)); await sleep(50); if (btn('Guardar assim')) fireEvent.click(btn('Guardar assim'));
  await waitFor(() => expect(mocks.invoke).toHaveBeenCalled());
};
const bodyManual = async (res) => {
  mocks.invoke.mockResolvedValue(res);
  render(<T><Body onClose={vi.fn()} /></T>); fireEvent.click(screen.getByTestId('body-reg-manual'));
  fireEvent.change(screen.getByLabelText('Hora da avaliação'), { target: { value: '07:15' } });
  fireEvent.change(screen.getByLabelText('Peso (kg)'), { target: { value: '78.5' } });
  fireEvent.click(btn(/Guardar avaliação/));
  await waitFor(() => expect(mocks.invoke).toHaveBeenCalled());
};
const runManual = async (res) => {
  mocks.invoke.mockResolvedValue(res);
  render(<T><Run onClose={vi.fn()} /></T>); manual();
  fireEvent.change(screen.getByPlaceholderText('0.00'), { target: { value: '10' } });
  fireEvent.change(screen.getByPlaceholderText('00:00'), { target: { value: '50:00' } });
  fireEvent.click(btn(/Guardar corrida/i)); await sleep(100); if (btn(/Prosseguir sem estas métricas/i)) fireEvent.click(btn(/Prosseguir sem estas métricas/i));
  await waitFor(() => expect(mocks.invoke).toHaveBeenCalled());
};
const FALHA = { data: null, error: 'Sem rede.', status: 500 };

it.each([['ginásio', gymManual], ['avaliação', bodyManual], ['corrida', runManual]])('%s à mão com o limite do dia: o ✕ oferece «Sair e guardar o rascunho»', async (_n, abrir) => {
  await abrir(Q429('day'));
  await screen.findByText(/Amanhã continuo/);
  const d = await dialogo();
  expect(d.manter).toBe(true);
  expect(d.guardar).toBe(false);
});

it.each([['ginásio', gymManual], ['avaliação', bodyManual], ['corrida', runManual]])('o caminho contrário: %s à mão com outra falha, o aviso é o de sempre', async (_n, abrir) => {
  await abrir(FALHA);
  await sleep(100);
  const d = await dialogo();
  expect(d.manter).toBe(false);
  expect(d.guardar).toBe(true);
});

it('ginásio: o limite na leitura dos prints também oferece o rascunho, e uma leitura com êxito tira-o', async () => {
  mocks.preview.mockResolvedValueOnce(Q429('day'));
  render(<T><Gym onClose={vi.fn()} /></T>); await foto('Print 1');
  fireEvent.click(btn('Ler e preencher'));
  await screen.findByText(/Amanhã continuo/);
  manual();
  fireEvent.change(screen.getByLabelText('Duração'), { target: { value: '50:00' } });
  let d = await dialogo();
  expect(d.manter).toBe(true);
  fireEvent.click(btn('Continuar a editar') || btn('Cancelar') || screen.getAllByRole('button', { name: /Continuar|Voltar/ })[0]);
  await sleep(50);
  mocks.preview.mockResolvedValueOnce({ data: { preview: { exercises: [], metrics: { duration_seconds: 3000 }, categories: [], class_types: [], session_name: 'X' }, questions: [], readable: true }, error: null });
  const reler = btn('Ler e preencher') || btn(/Tentar outra vez/) || btn(/Ler de novo/);
  fireEvent.click(reler);
  await waitFor(() => expect(mocks.preview).toHaveBeenCalledTimes(2));
  await sleep(50);
  d = await dialogo();
  expect(d.manter).toBe(false);
  expect(d.texto).not.toContain('rascunho');
});

it('leaveQuota: a da análise sem a recusa final, ou a de fora dela', () => {
  expect(leaveQuota(false, false)).toBe(false);
  expect(leaveQuota('final', false)).toBe(false);
  expect(leaveQuota('day', false)).toBe('day');
  expect(leaveQuota(false, 'hour')).toBe('hour');
  expect(leaveQuota('final', true)).toBe(true);
});

/* Revisão do bloco B, dados e registos, 2: o limite da HORA dizia «Hoje já não dá… para amanhã». */
const HORA = 'Agora já não dá para guardar. Se saíres, o que escreveste fica no rascunho.';
const DIA = 'Hoje já não dá para guardar. Se saíres, o que escreveste fica no rascunho para amanhã.';
it.each([['ginásio', gymManual], ['avaliação', bodyManual], ['corrida', runManual]])('%s com o limite da hora: o aviso de saída não diz «para amanhã»', async (_n, abrir) => {
  await abrir(Q429('hour'));
  await screen.findByText(/daqui a 12 minutos/);
  const d = await dialogo();
  expect(d.manter).toBe(true);
  expect(d.texto).toContain(HORA);
  expect(d.texto).not.toContain('para amanhã');
});
it('o caminho contrário: com o limite do dia, diz «para amanhã»', async () => {
  await bodyManual(Q429('day'));
  await screen.findByText(/Amanhã continuo/);
  expect((await dialogo()).texto).toContain(DIA);
});

const OK_MEAL = { data: { items: [{ name: 'Tosta mista', grams: 120, kcal_100g: 260, protein_100g: 10, carbs_100g: 30, fat_100g: 10 }], questions: [], facts: [], readable: true }, error: null };
const lerMeal = async () => { const n = mocks.preview.mock.calls.length; fireEvent.click(btn(/Ler e preencher|Ler outra vez|Tentar outra vez/)); await waitFor(() => expect(mocks.preview.mock.calls.length).toBe(n + 1)); await sleep(50); };
it('refeição: o limite da hora na leitura dá a frase da hora; uma leitura com êxito depois tira-o', async () => {
  mocks.preview.mockResolvedValueOnce(Q429('hour')).mockResolvedValue(OK_MEAL);
  render(<T><Meal onClose={vi.fn()} /></T>); await foto('Foto da refeição 1');
  await lerMeal();
  let d = await dialogo();
  expect(d.manter).toBe(true);
  expect(d.texto).toContain(HORA);
  fireEvent.click(screen.getAllByRole('button', { name: /Continuar|Voltar|Cancelar/ })[0]);
  await sleep(50);
  await lerMeal();
  expect(screen.getByLabelText('Gramas de Tosta mista')).toBeTruthy();
  d = await dialogo();
  expect(d.manter).toBe(false);
  expect(d.texto).not.toContain('rascunho');
});
