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
import ExerciseEditor from '../shared/registration/ExerciseEditor';
import { useToast } from '../shared/ToastProvider';
import { useUndoToastChain } from '../shared/undoToast';
import { newExercise, newSet } from '../../utils/gymSets';

/* O «Anular» de uma parcial, de uma zona ou de uma série tirada (textos do bloco C, aprovados a 2026-12-25): repõe a
   linha no lugar dela, com os valores que tinha; tirar outra substitui o aviso; sai ao começar uma leitura dos prints. */
const manual = () => { const b = btn('Preencher à mão'); if (b) fireEvent.click(b); };
const abrirDetalhes = (nome) => {
  if (btn(nome)) return;
  for (const b of screen.getAllByRole('button')) if (b.getAttribute('aria-expanded') === 'false') fireEvent.click(b);
};
const km = (i) => document.getElementById(`rr-parcial-km-${i}`);
const zona = (i) => document.getElementById(`rr-zona-min-${i}`);
const anular = () => screen.queryByRole('button', { name: 'Anular' });

it('corrida: tirar a 1.ª de duas parciais e «Anular»: volta ao lugar dela, com o texto que tinha', async () => {
  render(<T><Run onClose={vi.fn()} /></T>); manual(); abrirDetalhes(/Adicionar parcial/);
  fireEvent.click(btn(/Adicionar parcial/)); fireEvent.click(btn(/Adicionar parcial/));
  fireEvent.change(km(0), { target: { value: '5o' } });
  fireEvent.change(km(1), { target: { value: '6' } });
  fireEvent.click(btn('Remover parcial 1')); await sleep(30);
  expect(await screen.findByText('Parcial removida.')).toBeInTheDocument();
  expect(km(0).value).toBe('6');
  fireEvent.click(anular()); await sleep(30);
  expect(km(0).value).toBe('5o');
  expect(km(1).value).toBe('6');
});

it('corrida: tirar uma zona e «Anular»: volta, com os minutos que tinha', async () => {
  render(<T><Run onClose={vi.fn()} /></T>); manual(); abrirDetalhes(/Adicionar zona/);
  fireEvent.click(btn(/Adicionar zona/)); fireEvent.click(btn(/Adicionar zona/));
  fireEvent.change(zona(0), { target: { value: '12' } });
  fireEvent.change(zona(1), { target: { value: '20' } });
  fireEvent.click(btn('Remover zona 2')); await sleep(30);
  expect(await screen.findByText('Zona removida.')).toBeInTheDocument();
  expect(zona(1)).toBeNull();
  fireEvent.click(anular()); await sleep(30);
  expect(zona(0).value).toBe('12');
  expect(zona(1).value).toBe('20');
});

it('tirar outra substitui o aviso: o «Anular» repõe só a última', async () => {
  render(<T><Run onClose={vi.fn()} /></T>); manual(); abrirDetalhes(/Adicionar parcial/);
  fireEvent.click(btn(/Adicionar parcial/)); fireEvent.click(btn(/Adicionar parcial/));
  fireEvent.change(km(0), { target: { value: '5' } });
  fireEvent.change(km(1), { target: { value: '6' } });
  fireEvent.click(btn('Remover parcial 1')); await sleep(30);
  fireEvent.click(btn('Remover parcial 1')); await sleep(30);
  expect(screen.getAllByRole('button', { name: 'Anular' })).toHaveLength(1);
  fireEvent.click(anular()); await sleep(30);
  expect(km(0).value).toBe('6');
  expect(km(1)).toBeNull();
});

it('o contrário: começar uma leitura dos prints tira o «Anular» da linha', async () => {
  mocks.preview.mockReturnValue(new Promise(() => {}));
  render(<T><Run onClose={vi.fn()} /></T>); manual(); abrirDetalhes(/Adicionar zona/);
  fireEvent.click(btn(/Adicionar zona/));
  fireEvent.click(btn('Remover zona 1')); await sleep(30);
  expect(anular()).not.toBeNull();
  await foto('Print 1');
  fireEvent.click(btn(/Ler e preencher|Ler os prints/)); await sleep(30);
  expect(anular()).toBeNull();
});

function Ginasio({ initial }) {
  const [exercises, setExercises] = React.useState(initial);
  const anularLinha = useUndoToastChain(useToast().showToast);
  return (<>
    <ExerciseEditor exercises={exercises} onChange={setExercises} anularLinha={anularLinha} />
    <pre data-testid="state">{JSON.stringify(exercises)}</pre>
  </>);
}
const estado = () => JSON.parse(screen.getByTestId('state').textContent);

it('ginásio: tirar a 1.ª de duas séries e «Anular»: volta ao lugar dela, com os valores que tinha', async () => {
  const a = newSet({ weight: 100, reps: 10 }); const b = newSet({ weight: 80, reps: 12 });
  render(<T><Ginasio initial={[newExercise({ name: 'Prensa', type: 'forca', sets: [a, b] })]} /></T>);
  fireEvent.click(screen.getByRole('button', { name: /^(?:Concluído:\s*)?Prensa/, expanded: false }));
  fireEvent.click(screen.getByLabelText(/^Remover série 1 /)); await sleep(10);
  expect(await screen.findByText('Série removida.')).toBeInTheDocument();
  expect(estado()[0].sets.map((s) => s.key)).toEqual([b.key]);
  fireEvent.click(anular()); await sleep(10);
  expect(estado()[0].sets).toEqual(JSON.parse(JSON.stringify([a, b])));
});

it('ginásio, o contrário: eliminar o exercício tira o aviso da série', async () => {
  render(<T><Ginasio initial={[newExercise({ name: 'Prensa', type: 'forca', sets: [newSet(), newSet()] })]} /></T>);
  fireEvent.click(screen.getByRole('button', { name: /^(?:Concluído:\s*)?Prensa/, expanded: false }));
  fireEvent.click(screen.getByLabelText(/^Remover série 1 /)); await sleep(10);
  expect(screen.getByText('Série removida.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Mais opções, Prensa' }));
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar Prensa' })); await sleep(10);
  expect(screen.queryByText('Série removida.')).toBeNull();
});
