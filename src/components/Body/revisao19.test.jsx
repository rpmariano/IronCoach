import React from 'react';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useAppStore } from '../../store';
import BodyRegistration from './BodyRegistration';
import { dispensarConfirmacao } from '../../test/recordConfirmation';
import { relogioAoMeioDia } from '../../test/relogioMeioDia';

// Os registos escrevem horas de hoje («07:15»): de madrugada seriam horas futuras (testes da madrugada).
relogioAoMeioDia();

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

describe('revisão da 19.ª: a avaliação corporal', () => {
  beforeEach(() => { localStorage.clear(); mocks.invoke.mockReset(); useAppStore.setState({ profile: PROFILE, bodyAssessments: [] }); });
  it('tirar um print lido tem «Anular», e anula sem erro', async () => {
    const { ToastProvider } = await import('../shared/ToastProvider');
    mocks.invoke
      .mockResolvedValueOnce({ data: { preview: { metrics: { weight_kg: 79.2 }, classifications: null } }, error: null })
      .mockResolvedValueOnce({ data: { assessment: { id: 'assess-9' } }, error: null });
    render(<ToastProvider><BodyRegistration onClose={vi.fn()} /></ToastProvider>);
    await selectPhoto({ ler: false });
    const input = document.querySelector('input[type="file"]');
    await fireEvent.change(input, { target: { files: [new File(['b'], 'b.jpg', { type: 'image/jpeg' })] } });
    await screen.findByAltText('Print 2');
    fireEvent.click(screen.getByRole('button', { name: /Ler e preencher/ }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    await screen.findByText(/Li 1 valor/);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 2' }));
    expect(screen.queryByAltText('Print 2')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Anular' }));
    expect(await screen.findByAltText('Print 2')).toBeInTheDocument();
    await act(async () => { await new Promise((r) => setTimeout(r, 200)); });
    expect(screen.queryByText(/Não consegui anular/)).toBeNull();
  });

  it('S: «abc» e depois o print lê o valor: não trava', async () => {
    mocks.invoke.mockResolvedValueOnce({ data: { preview: { metrics: { weight_kg: 79.2 }, classifications: null } }, error: null })
      .mockResolvedValue({ data: { assessment: { id: 'a9' } }, error: null });
    render(<BodyRegistration onClose={vi.fn()} />);
    await selectPhoto({ ler: false });
    const peso = document.getElementById('br-weight_kg');
    expect(peso).not.toBeNull();
    fireEvent.change(peso, { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: /Ler e preencher/ }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    await act(async () => { await new Promise((r) => setTimeout(r, 200)); });
    expect(document.getElementById('br-weight_kg').value).toBe('79,2');
    setHora();
    fireEvent.click(screen.getByRole('button', { name: /Guardar avaliação/i }));
    await act(async () => { await new Promise((r) => setTimeout(r, 200)); });
    // O valor lido substitui o «abc»: guarda, sem travar no campo.
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
    expect(document.getElementById('br-weight_kg')?.getAttribute('aria-invalid') ?? null).not.toBe('true');
  });
});
