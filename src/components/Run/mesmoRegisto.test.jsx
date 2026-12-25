import React from 'react';
import { render, screen, fireEvent, waitFor, act, within, cleanup } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useAppStore } from '../../store';
import RunRegistration from './RunRegistration';
import { setDesignV2 } from '../../utils/designV2';
import { todayISO } from '../../lib/utils';

/* 3.ª crítica do Design v2 (2026-11-30), P1: o registo de corrida à mão. O passo 5 fechado, o
   esforço em duas linhas de 5 com 44 px, o cabeçalho fixo, «Guardar corrida» sem imagem e o aviso
   de saída sem «Gravar e sair» quando falta o essencial. A v1 não muda. Mocks do critica2. */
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
const CSS = readFileSync(resolve(__dirname, '../../styles/v2-runreg.css'), 'utf8');
// O cabeçalho fixo passou para as peças partilhadas dos registos (14.ª crítica, P2).
const SHARED_CSS = readFileSync(resolve(__dirname, '../../styles/v2-registo-partilhado.css'), 'utf8');
const rule = (sel, css = CSS) => {
  const i = css.indexOf(`${sel} {`);
  return i < 0 ? '' : css.slice(i, css.indexOf('}', i));
};
const aMao = () => {
  render(<RunRegistration onClose={vi.fn()} />);
  fireEvent.click(screen.getByTestId('v2-reg-manual'));
};

beforeEach(() => {
  window.localStorage.clear();
  mocks.invoke.mockReset();
  useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [], shoes: [], runRacePrefill: null });
});
afterEach(() => act(() => setDesignV2(false)));


/* Revisão do bloco A, 1 (bloqueava): a 1.ª tentativa grava, a resposta perde-se, ele fecha e reabre o registo
   (ou recarrega). O rascunho volta com o id antigo; ele escreve outro registo e guarda. O reenvio
   substituía o primeiro. Agora pergunta «É o mesmo registo?». */
const __rede = { data: null, error: 'Failed to send a request to the Edge Function', isNetwork: true, status: null };
const __replayed = { data: { run: { id: 'r1', date: '2026-12-20', kind: 'treino', distance_km: 8, duration_seconds: 2700, details: {} }, replayed: true }, error: null };
const __gravado = { data: { run: { id: 'r1', date: '2026-12-24', kind: 'treino', distance_km: 9, duration_seconds: 2700, details: {} } }, error: null };
const __guardar = () => screen.getAllByRole('button', { name: /Guardar corrida/ }).at(-1);
const __montar = () => render(<RunRegistration onClose={vi.fn()} />);
const __clicarGuardar = async () => {
  fireEvent.click(__guardar());
  const folha = await screen.findByTestId('missing-metrics-bottom-sheet', {}, { timeout: 600 }).catch(() => null);
  if (folha) fireEvent.click(within(folha).getByRole('button', { name: /Prosseguir sem estas métricas/i }));
};

async function __reabrirComTentativaGravada() {
  mocks.invoke.mockResolvedValueOnce(__rede);
  const r1 = __montar();
  const manual = screen.queryByTestId('v2-reg-manual');
  if (manual) fireEvent.click(manual);
  fireEvent.change(screen.getByLabelText('Distância (km)'), { target: { value: '8' } });
  fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '45:00' } });
  await __clicarGuardar();
  await waitFor(() => expect(mocks.invoke).toHaveBeenCalled());
  // O rascunho grava-se ao fim de 600 ms.
  await act(async () => { await new Promise((r) => setTimeout(r, 750)); });
  r1.unmount();
  __montar();
  await waitFor(() => expect(screen.getByLabelText('Distância (km)')).toHaveValue('8'));
  fireEvent.change(screen.getByLabelText('Distância (km)'), { target: { value: '9' } });
  const enviados = mocks.invoke.mock.calls.filter((c) => c[1]?.body?.client_request_id);
  return { id: enviados[0][1].body.client_request_id, antes: mocks.invoke.mock.calls.length };
}

describe('revisão do bloco A, 1: «É o mesmo registo?» (corrida)', () => {
  beforeEach(() => { localStorage.clear(); mocks.invoke.mockReset(); useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [], shoes: [], runRacePrefill: null }); });

  it('«Corrigir esse»: a pergunta diz o que ficou guardado, e reenvia por cima', async () => {
    const { id, antes } = await __reabrirComTentativaGravada();
    mocks.invoke.mockResolvedValueOnce(__replayed).mockResolvedValueOnce(__gravado);
    await __clicarGuardar();
    const q = await screen.findByTestId('same-record-question', {}, { timeout: 4000 });
    expect(screen.getByText('É o mesmo registo?')).toBeInTheDocument();
    expect(q).toHaveTextContent('A primeira tentativa ficou guardada: corrida, 20 de dezembro.');
    fireEvent.click(within(q).getByRole('button', { name: 'Corrigir esse' }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(antes + 2));
    expect(mocks.invoke.mock.calls[antes + 1][1].body).toMatchObject({ client_request_id: id, resend: true, run_id: 'r1' });
  });

  it('«Guardar à parte»: um id novo, sem resend', async () => {
    const { id, antes } = await __reabrirComTentativaGravada();
    mocks.invoke.mockResolvedValueOnce(__replayed).mockResolvedValueOnce(__gravado);
    await __clicarGuardar();
    fireEvent.click(within(await screen.findByTestId('same-record-question', {}, { timeout: 4000 })).getByRole('button', { name: 'Guardar à parte' }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(antes + 2));
    const b = mocks.invoke.mock.calls[antes + 1][1].body;
    expect(b.client_request_id).not.toBe(id);
    expect(b.resend).toBeUndefined();
    expect(b.run_id).toBeUndefined();
  });

  it('fechar a pergunta: nada se grava, sem aviso de erro, e o rascunho e o pedido ficam', async () => {
    const { antes } = await __reabrirComTentativaGravada();
    mocks.invoke.mockResolvedValueOnce(__replayed);
    await __clicarGuardar();
    await screen.findByTestId('same-record-question', {}, { timeout: 4000 });
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('same-record-question')).toBeNull());
    expect(mocks.invoke).toHaveBeenCalledTimes(antes + 1);
    expect(screen.queryByTestId('analysis-failure')).toBeNull();
    expect(screen.getByLabelText('Distância (km)')).toHaveValue('9');
    expect(Object.keys(localStorage).some((k) => k.endsWith(':pedido'))).toBe(true);
  });
});

/* Revisão de 58a521d7, 5: «Guardar à parte» não tira o treino do plano ao primeiro registo; só o liga se
   estiver livre (a condição vai na base de dados). «Corrigir esse» liga como antes. */
describe('revisão de 58a521d7, 5: o treino do plano e o «Guardar à parte» (corrida)', () => {
  beforeEach(() => { localStorage.clear(); mocks.invoke.mockReset(); useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [], shoes: [], runRacePrefill: null }); });
  for (const [escolha, livre] of [['Guardar à parte', true], ['Corrigir esse', false]]) {
    it(`«${escolha}»: ${livre ? 'só se estiver livre' : 'como antes'}`, async () => {
      const completePlanItem = vi.fn().mockResolvedValue(true);
      useAppStore.setState({ completePlanItem, coachPlans: [{ id: 'p1', status: 'aceite' }], coachPlanItems: [{ id: 'i1', plan_id: 'p1', kind: 'corrida', training_type: 'continuo', planned_date: todayISO(), status: 'pendente' }] });
      await __reabrirComTentativaGravada();
      mocks.invoke.mockResolvedValueOnce(__replayed).mockResolvedValueOnce({ data: { run: { ...__gravado.data.run, id: livre ? 'r2' : 'r1', date: todayISO() } }, error: null });
      await __clicarGuardar();
      fireEvent.click(within(await screen.findByTestId('same-record-question', {}, { timeout: 4000 })).getByRole('button', { name: escolha }));
      await waitFor(() => expect(completePlanItem).toHaveBeenCalled(), { timeout: 4000 });
      expect(completePlanItem.mock.calls[0][1]).toMatchObject({ onlyIfFree: livre });
    });
  }
});

/* Revisão da ligação ao plano, 2: juntar e tirar um print deixava um rascunho vazio. A mesma regra dos outros
   registos: o rascunho que fica sem nada apaga-se; com alguma coisa escrita, fica. */
describe('corrida: o rascunho que fica vazio', () => {
  const espera = (ms) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
  const rascunho = () => Object.keys(localStorage).some((k) => /corrida-rascunho/.test(k) && !k.endsWith(':pedido'));
  const juntar = async () => {
    fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [new File(['p'], 'p.jpg', { type: 'image/jpeg' })] } });
    await screen.findByAltText('Print 1');
  };
  // A hora escrita também conta (a prova ao acaso, semente 560: juntar, escrever a hora, tirar o print e recarregar perdia-a).
  it.each([['sem mais nada: apaga-se', null], ['o contrário, com a distância escrita: fica', 'rr-distancia'], ['o contrário, com a hora escrita: fica', 'rr-hora-da-corrida']])('juntar e tirar um print, %s', async (_n, campo) => {
    const escrita = !!campo;
    render(<RunRegistration onClose={vi.fn()} />);
    if (escrita) {
      const m = screen.queryByRole('button', { name: /Preencher à mão/ }); if (m) fireEvent.click(m);
      fireEvent.change(document.getElementById(campo), { target: { value: campo === 'rr-distancia' ? '10' : '07:30' } });
    }
    await juntar();
    await espera(750);
    expect(rascunho()).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await espera(750);
    expect(rascunho()).toBe(escrita);
  });
});
