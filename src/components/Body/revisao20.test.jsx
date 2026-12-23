import React from 'react';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useAppStore } from '../../store';
import BodyRegistration from './BodyRegistration';
import { dispensarConfirmacao } from '../../test/recordConfirmation';

// O momento do primeiro registo (3 s de leitura) testa-se em utils/firstRecord
// e em RecordConfirmation; aqui o registo de todos os dias sai como sempre.
vi.mock('../../utils/firstRecord', () => ({ firstRecordMoment: () => null }));
vi.mock('../../utils/bodyGoal', () => ({ bodyGoalMoment: () => null }));

// analyze-body é a única coisa que estes testes exercitam de facto — tanto
// a foto como o manual gravam a avaliação e geram o comentário do Coach
// numa só chamada à Edge Function. Editar passa pelo Gemini quando as
// métricas, as observações ou a data mudam (a data desde 2026-09-28).
const mocks = vi.hoisted(() => ({ invoke: vi.fn(), updateAssessment: vi.fn() }));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: (table) => {
      if (table === 'body_assessments') {
        return { update: (payload) => ({ eq: (col, val) => mocks.updateAssessment(payload, val) }) };
      }
      return {};
    },
  },
  // #106: nos testes que não são sobre a leitura, selectPhoto passa o passo «Ler os prints»
  // com uma leitura falhada (mocks.skipRead) — fora de mocks.invoke, para não mexer nas contagens.
  invokeEdgeFunctionWithTimeout: (...args) => (mocks.skipRead && args[1]?.body?.mode === 'preview'
    ? Promise.resolve({ data: null, error: 'leitura saltada no teste' })
    : mocks.invoke(...args)),
}));

// Evita FileReader/Image/canvas do jsdom — a compressão em si já está fora
// deste ficheiro, em src/lib/image.js.
vi.mock('../../lib/image', () => ({
  compressImage: () => Promise.resolve({ dataUrl: 'data:image/jpeg;base64,AAA', base64: 'AAA' }),
}));

const PROFILE = { id: 'user-1' };

// A hora da avaliação é obrigatória desde 2026-10-01.
const setHora = (value = '07:15') =>
  fireEvent.change(screen.getByLabelText('Hora da avaliação'), { target: { value } });

/* #106: com prints, o primeiro passo é «Ler e preencher». selectPhoto() passa-o (uma
   leitura falhada abre o «Analisar» sem mudar o pedido); selectPhoto({ ler: false }) deixa-o por fazer,
   para os testes da leitura. */
const passarLeitura = async () => {
  mocks.skipRead = true;
  try {
    fireEvent.click(screen.getByRole('button', { name: 'Ler e preencher' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Ler e preencher' })).not.toBeInTheDocument());
  } finally {
    mocks.skipRead = false;
  }
};
// O registo novo começa pelo print (v2): «Preencher à mão» abre o formulário sem prints.
const abrirFormulario = () => fireEvent.click(screen.getByTestId('body-reg-manual'));

const selectPhoto = async ({ ler = true } = {}) => {
  const input = document.querySelector('input[type="file"]');
  const file = new File(['conteudo'], 'pesagem.jpg', { type: 'image/jpeg' });
  await fireEvent.change(input, { target: { files: [file] } });
  await screen.findByAltText('Print 1');
  if (ler) await passarLeitura();
};

/* 20.ª crítica, P1 7: cada campo sabe se foi lido ou escrito. Li um print errado (80,1), tirei-o e li o
   certo (70,4): ficavam os 80,1 com «Ficaram os teus». */
const lido = (kg) => ({ data: { preview: { metrics: { weight_kg: kg }, classifications: null } }, error: null });
const juntarPrint = async (n) => {
  const input = document.querySelector('input[type="file"]');
  await fireEvent.change(input, { target: { files: [new File([`p${n}`], `p${n}.jpg`, { type: 'image/jpeg' })] } });
  await screen.findByAltText(`Print ${n}`);
};
const ler = async (vezes) => {
  fireEvent.click(screen.getByRole('button', { name: /Ler e preencher/ }));
  await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(vezes));
  await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
};
const guardar = () => screen.getAllByRole('button', { name: /Guardar avaliação/ }).at(-1);
const peso = () => document.getElementById('br-weight_kg')?.value ?? null;

describe('revisão da 20.ª: lido ou escrito, na avaliação', () => {
  beforeEach(() => { localStorage.clear(); mocks.invoke.mockReset(); useAppStore.setState({ profile: PROFILE, bodyAssessments: [] }); });

  it('tirar o print errado larga o valor dele, e o certo entra sem «Ficaram os teus»', async () => {
    mocks.invoke.mockResolvedValueOnce(lido(80.1)).mockResolvedValueOnce(lido(70.4));
    const { ToastProvider } = await import('../shared/ToastProvider');
    render(<ToastProvider><BodyRegistration onClose={vi.fn()} /></ToastProvider>);
    await selectPhoto({ ler: false });
    await ler(1);
    expect(peso()).toBe('80,1');
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await waitFor(() => expect(peso()).toBe(''));
    await juntarPrint(1);
    await ler(2);
    expect(peso()).toBe('70,4');
    expect(screen.queryByText(/Ficaram os teus|já tinhas escrito/)).toBeNull();
  });

  it('reler substitui o lido; o escrito fica, e só esse é «dos teus»', async () => {
    mocks.invoke.mockResolvedValueOnce(lido(80.1)).mockResolvedValueOnce(lido(70.4)).mockResolvedValueOnce(lido(71));
    render(<BodyRegistration onClose={vi.fn()} />);
    await selectPhoto({ ler: false });
    await ler(1);
    await juntarPrint(2);
    await ler(2);
    expect(peso()).toBe('70,4');
    expect(screen.queryByText(/Ficaram os teus/)).toBeNull();
    // O caminho contrário: escrito por ele, a leitura não lhe mexe.
    fireEvent.change(document.getElementById('br-weight_kg'), { target: { value: '75' } });
    await juntarPrint(3);
    await ler(3);
    expect(peso()).toBe('75');
    expect(await screen.findByText(/Ficaram os teus/)).toBeInTheDocument();
  });

  it('tirar o print a meio da leitura: a leitura ultrapassada é ignorada', async () => {
    let fim;
    mocks.invoke.mockImplementationOnce(() => new Promise((r) => { fim = r; }));
    render(<BodyRegistration onClose={vi.fn()} />);
    await selectPhoto({ ler: false });
    fireEvent.click(screen.getByRole('button', { name: /Ler e preencher/ }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await act(async () => { fim(lido(80.1)); await new Promise((r) => setTimeout(r, 50)); });
    expect(peso() ?? '').toBe('');
  });

  it('«Anular» sem leitura nova repõe o valor; com leitura nova, só o print, por ler', async () => {
    mocks.invoke.mockResolvedValueOnce(lido(80.1)).mockResolvedValueOnce(lido(70.4));
    const { ToastProvider } = await import('../shared/ToastProvider');
    render(<ToastProvider><BodyRegistration onClose={vi.fn()} /></ToastProvider>);
    await selectPhoto({ ler: false });
    await ler(1);
    expect(peso()).toBe('80,1');
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await waitFor(() => expect(peso()).toBe(''));
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }));
    await waitFor(() => expect(peso()).toBe('80,1'));
    setHora();
    expect(guardar()).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await waitFor(() => expect(peso()).toBe(''));
    await juntarPrint(1);
    await ler(2);
    expect(peso()).toBe('70,4');
    fireEvent.click((await screen.findAllByRole('button', { name: 'Anular' })).at(-1));
    expect(await screen.findByAltText('Print 2')).toBeInTheDocument();
    expect(peso()).toBe('70,4');
    // Por ler: o «Guardar» espera pela leitura nova.
    await waitFor(() => expect(guardar()).toBeDisabled());
  });

  it('o caminho contrário: com outro print lido que fica, o valor e a leitura ficam', async () => {
    mocks.invoke.mockResolvedValueOnce(lido(80.1));
    render(<BodyRegistration onClose={vi.fn()} />);
    await selectPhoto({ ler: false });
    await juntarPrint(2);
    await ler(1);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 2' }));
    expect(peso()).toBe('80,1');
    setHora();
    expect(guardar()).toBeEnabled();
  });
});
