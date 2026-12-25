import React from 'react';
import { render as rtlRender, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useAppStore } from '../../store';
import MealRegistration from './MealRegistration';
import { dispensarConfirmacao } from '../../test/recordConfirmation';
import { setDesignV2 } from '../../utils/designV2';

// O momento do primeiro registo (3 s de leitura) testa-se em utils/firstRecord
// e em RecordConfirmation; aqui o registo de todos os dias sai como sempre.
// `momento.v`: o primeiro registo, para os parabéns antes da folha da análise (no fim deste ficheiro).
const momento = vi.hoisted(() => ({ v: null }));
vi.mock('../../utils/firstRecord', () => ({ firstRecordMoment: () => momento.v }));

// analyze-meal é a única coisa que estes testes exercitam de facto —
// "Adicionar alimento" no manual é puramente local (sem chamadas ao
// servidor), só "Guardar refeição" toca no Gemini, seja por foto ou manual.
// Editar passa pelo Gemini quando os dados analíticos mudam (alimentos ou
// observações); mudar só a data/tipo é update direto de meals.
const mocks = vi.hoisted(() => ({
  invoke: vi.fn(), updateMeal: vi.fn(), updateItem: vi.fn(), deleteItem: vi.fn(),
  // #106: a leitura das fotos (mode "preview") à parte — por omissão falha, e o gravar abre-se no
  // caminho de antes (a Carol lê as fotos ao gravar), que é o que os testes mais antigos verificam.
  preview: vi.fn(),
}));
const PREVIEW_FAILS = { data: null, error: 'Não consegui ler as fotos.', serverText: 'Não consegui ler as fotos.', status: 502, isNetwork: false };
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: (table) => {
      if (table === 'meals') {
        return { update: (payload) => ({ eq: (col, val) => mocks.updateMeal(payload, val) }) };
      }
      if (table === 'meal_items') {
        return {
          update: (payload) => ({ eq: (col, val) => mocks.updateItem(payload, val) }),
          delete: () => ({ eq: (col, val) => mocks.deleteItem(val) }),
        };
      }
      return {};
    },
  },
  invokeEdgeFunctionWithTimeout: (...args) => (args[1]?.body?.mode === 'preview' ? mocks.preview(...args) : mocks.invoke(...args)),
}));

// Evita FileReader/Image/canvas do jsdom — a compressão em si já está fora
// deste ficheiro, em src/lib/image.js.
vi.mock('../../lib/image', () => ({
  compressImage: () => Promise.resolve({ dataUrl: 'data:image/jpeg;base64,AAA', base64: 'AAA' }),
}));

const PROFILE = { id: 'user-1' };

/* v2 (o print primeiro): uma refeição nova abre só com as fotos e «Preencher à mão». Estes testes
   são do formulário inteiro: abrem-no logo, como quem toca em «Preencher à mão». O passo das fotos
   em si testa-se em MealRegistration.v2.test.jsx. */
const render = (ui, options) => {
  const result = rtlRender(ui, options);
  const manual = screen.queryByTestId('meal-reg-manual');
  if (manual) fireEvent.click(manual);
  return result;
};

const addPhoto = async () => {
  const input = document.querySelector('input[type="file"]');
  const file = new File(['conteudo'], 'refeicao.jpg', { type: 'image/jpeg' });
  await fireEvent.change(input, { target: { files: [file] } });
  await screen.findByAltText('Foto da refeição 1');
};
/** «Ler e preencher» (#106) e espera pelo resultado. */
const readPhotos = async () => {
  const before = mocks.preview.mock.calls.length;
  fireEvent.click(screen.getByRole('button', { name: /Ler e preencher|Ler outra vez/ }));
  await waitFor(() => expect(mocks.preview.mock.calls.length).toBe(before + 1));
  await waitFor(() => expect(screen.getByRole('button', { name: /Ler e preencher|Ler outra vez/ })).not.toBeDisabled());
};
/** Junta uma foto e lê-a (por omissão a leitura falha: o gravar segue o caminho de antes). */
const selectPhoto = async () => {
  if (!mocks.preview.getMockImplementation()) mocks.preview.mockResolvedValue(PREVIEW_FAILS);
  await addPhoto();
  await readPhotos();
};


/* Revisão do bloco A, 1 (bloqueava): a 1.ª tentativa grava, a resposta perde-se, ele fecha e reabre o registo
   (ou recarrega). O rascunho volta com o id antigo; ele escreve outro registo e guarda. O reenvio
   substituía o primeiro. Agora pergunta «É o mesmo registo?». */
const __rede = { data: null, error: 'Failed to send a request to the Edge Function', isNetwork: true, status: null };
const __replayed = { data: { meal: { id: 'm1', date: '2026-12-20', meal_items: [] }, replayed: true }, error: null };
const __gravado = { data: { meal: { id: 'm1', date: '2026-12-24', meal_items: [] } }, error: null };
const __guardar = () => screen.getAllByRole('button', { name: /Guardar refeição/ }).at(-1);
const __montar = () => render(<MealRegistration onClose={vi.fn()} />);
const __clicarGuardar = async () => {
  fireEvent.click(__guardar());
  
};

async function __reabrirComTentativaGravada() {
  mocks.invoke.mockResolvedValueOnce(__rede);
  const r1 = __montar();
  fireEvent.change(screen.getByPlaceholderText(/Detalhes que mudam os valores/), { target: { value: '2 ovos mexidos e um café' } });
  await __clicarGuardar();
  await waitFor(() => expect(mocks.invoke).toHaveBeenCalled());
  // O rascunho grava-se ao fim de 600 ms.
  await act(async () => { await new Promise((r) => setTimeout(r, 750)); });
  r1.unmount();
  __montar();
  await waitFor(() => expect(screen.getByPlaceholderText(/Detalhes que mudam os valores/)).toHaveValue('2 ovos mexidos e um café'));
  fireEvent.change(screen.getByPlaceholderText(/Detalhes que mudam os valores/), { target: { value: 'sopa de legumes e pão' } });
  const enviados = mocks.invoke.mock.calls.filter((c) => c[1]?.body?.client_request_id);
  return { id: enviados[0][1].body.client_request_id, antes: mocks.invoke.mock.calls.length };
}

describe('revisão do bloco A, 1: «É o mesmo registo?» (refeição)', () => {
  beforeEach(() => { localStorage.clear(); mocks.invoke.mockReset(); useAppStore.setState({ profile: PROFILE, meals: [] }); });

  it('«Corrigir esse»: a pergunta diz o que ficou guardado, e reenvia por cima', async () => {
    const { id, antes } = await __reabrirComTentativaGravada();
    mocks.invoke.mockResolvedValueOnce(__replayed).mockResolvedValueOnce(__gravado);
    await __clicarGuardar();
    const q = await screen.findByTestId('same-record-question', {}, { timeout: 4000 });
    expect(screen.getByText('É o mesmo registo?')).toBeInTheDocument();
    expect(q).toHaveTextContent('A primeira tentativa ficou guardada: refeição, 20 de dezembro.');
    fireEvent.click(within(q).getByRole('button', { name: 'Corrigir esse' }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(antes + 2));
    expect(mocks.invoke.mock.calls[antes + 1][1].body).toMatchObject({ client_request_id: id, resend: true, meal_id: 'm1' });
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
    expect(b.meal_id).toBeUndefined();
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
    expect(screen.getByPlaceholderText(/Detalhes que mudam os valores/)).toHaveValue('sopa de legumes e pão');
    expect(Object.keys(localStorage).some((k) => k.endsWith(':pedido'))).toBe(true);
  });
});

/* A análise ao guardar (pedido do Rui, 2026-12-24), na refeição: sem o visto, a folha leva a análise ao
   Calendário; o primeiro registo mostra os parabéns primeiro, com «Continuar», e a folha a seguir (regra 4). */
describe('refeição: a análise ao guardar', () => {
  const comAnalise = (meal) => ({ data: { meal: { id: 'm1', date: '2026-12-24', meal_items: [], ...meal } }, error: null });
  const preencher = () => {
    __montar();
    fireEvent.change(screen.getByPlaceholderText(/Detalhes que mudam os valores/), { target: { value: '2 ovos mexidos e um café' } });
  };
  beforeEach(() => {
    localStorage.clear();
    act(() => setDesignV2(true));
    mocks.invoke.mockReset();
    momento.v = null;
    useAppStore.setState({ profile: PROFILE, meals: [], activeTab: 'nutricao', navGuard: null, newlyCreatedRecord: null, openCreationMode: 'meal' });
  });
  afterEach(() => { momento.v = null; act(() => setDesignV2(false)); useAppStore.setState({ newlyCreatedRecord: null, openCreationMode: null }); });

  it('com análise: sem o visto, a folha leva a análise e «Refeição registada»', async () => {
    mocks.invoke.mockResolvedValue(comAnalise({ coach_notes: 'Bom pequeno-almoço.' }));
    preencher();
    await __clicarGuardar();
    await waitFor(() => expect(useAppStore.getState().activeTab).toBe('calendario'));
    expect(screen.queryByTestId('record-confirmation-close')).toBeNull();
    expect(useAppStore.getState().newlyCreatedRecord).toMatchObject({ type: 'meal', analysis: true, label: 'Refeição registada' });
  });

  it('o primeiro registo: os parabéns primeiro, com «Continuar»; a folha da análise só a seguir', async () => {
    momento.v = { title: 'A primeira refeição.', sub: 'Já sei por onde começar.' };
    mocks.invoke.mockResolvedValue(comAnalise({ coach_notes: 'Bom pequeno-almoço.' }));
    preencher();
    await __clicarGuardar();
    const continuar = await screen.findByTestId('record-confirmation-close', {}, { timeout: 3000 });
    expect(screen.getByText('A primeira refeição.')).toBeInTheDocument();
    expect(useAppStore.getState().newlyCreatedRecord).toBeNull();
    fireEvent.click(continuar);
    await waitFor(() => expect(useAppStore.getState().newlyCreatedRecord).toMatchObject({ analysis: true, label: 'Refeição registada' }));
  });

  it('sem análise: a confirmação de hoje', async () => {
    mocks.invoke.mockResolvedValue(comAnalise({ coach_notes: null }));
    preencher();
    await __clicarGuardar();
    await screen.findByTestId('record-confirmation-close', {}, { timeout: 3000 });
  });
});

/* Revisão de 013845cc: o formulário que fica vazio a meio, depois de uma tentativa sem resposta certa, pergunta
   «É o mesmo registo?» no reenvio, também sem recarregar, como depois de recarregar. Só quando ficou mesmo vazio. */
describe('refeição: esvaziar a meio depois de uma tentativa sem resposta', () => {
  const notas = () => screen.getByPlaceholderText(/Detalhes que mudam os valores/);
  const escrever = (v) => fireEvent.change(notas(), { target: { value: v } });
  const espera = (ms) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
  const guardarDeNovo = () => fireEvent.click(screen.getAllByRole('button', { name: /Guardar refeição|Tentar de novo/ }).at(-1));
  beforeEach(() => { localStorage.clear(); mocks.invoke.mockReset(); useAppStore.setState({ profile: PROFILE, meals: [] }); });

  it.each([['sem recarregar', false], ['a recarregar depois de esvaziar', true]])('%s: guardar, resposta perdida, esvaziar, preencher outra vez e guardar pergunta', async (_n, recarregar) => {
    mocks.invoke.mockResolvedValueOnce(__rede);
    const r1 = __montar();
    escrever('2 ovos mexidos e um café');
    await __clicarGuardar();
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    await espera(750);
    escrever('');
    await espera(50);
    // Vazio: o rascunho apaga-se; o pedido fica.
    expect(Object.keys(localStorage).some((k) => /refeicao-rascunho/.test(k) && !k.endsWith(':pedido'))).toBe(false);
    expect(Object.keys(localStorage).some((k) => k.endsWith(':pedido'))).toBe(true);
    if (recarregar) { r1.unmount(); __montar(); }
    escrever('sopa de legumes e pão');
    await espera(750);
    mocks.invoke.mockResolvedValueOnce(__replayed);
    guardarDeNovo();
    expect(await screen.findByTestId('same-record-question', {}, { timeout: 4000 })).toHaveTextContent('A primeira tentativa ficou guardada');
  });

  it('o contrário: corrigir sem esvaziar reenvia sem perguntar', async () => {
    mocks.invoke.mockResolvedValueOnce(__rede);
    __montar();
    escrever('2 ovos mexidos e um café');
    await __clicarGuardar();
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    escrever('2 ovos mexidos, um café e pão');
    await espera(750);
    mocks.invoke.mockResolvedValueOnce(__replayed).mockResolvedValueOnce(__gravado);
    guardarDeNovo();
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(3), { timeout: 4000 });
    expect(screen.queryByTestId('same-record-question')).toBeNull();
    expect(mocks.invoke.mock.calls[2][1].body).toMatchObject({ resend: true, meal_id: 'm1' });
  });

  it('um rascunho reposto depois de recarregar, esvaziado, apaga-se', async () => {
    const r1 = __montar();
    escrever('2 ovos mexidos e um café');
    await espera(750);
    r1.unmount();
    __montar();
    await waitFor(() => expect(notas()).toHaveValue('2 ovos mexidos e um café'));
    escrever('');
    await espera(750);
    expect(Object.keys(localStorage).some((k) => /refeicao-rascunho/.test(k) && !k.endsWith(':pedido'))).toBe(false);
  });
});
