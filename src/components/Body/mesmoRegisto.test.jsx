import React from 'react';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi, onTestFinished } from 'vitest';
import { useAppStore } from '../../store';
import BodyRegistration from './BodyRegistration';
import { dispensarConfirmacao } from '../../test/recordConfirmation';
import { setDesignV2 } from '../../utils/designV2';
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

const guardar = () => screen.getAllByRole('button', { name: /Guardar avaliação/ }).at(-1);

/* Revisão do bloco A, 1 (bloqueava): a 1.ª tentativa grava, a resposta perde-se, ele fecha e reabre o registo
   (ou recarrega). O rascunho volta com o id antigo; ele escreve outra pesagem e guarda. O reenvio
   substituía a primeira. Agora pergunta «É o mesmo registo?». */
const rede = { data: null, error: 'Failed to send a request to the Edge Function', isNetwork: true, status: null };
const replayed = { data: { assessment: { id: 'a1', date: '2026-12-20', weight_kg: 80 }, replayed: true }, error: null };
const gravado = (id, extra = {}) => ({ data: { assessment: { id, date: '2026-12-24', weight_kg: 79, ...extra } }, error: null });

async function reabrirComTentativaGravada() {
  const { ToastProvider } = await import('../shared/ToastProvider');
  const ui = () => <ToastProvider><BodyRegistration onClose={vi.fn()} /></ToastProvider>;
  mocks.invoke.mockResolvedValueOnce(rede);
  const r1 = render(ui());
  abrirFormulario();
  setHora();
  fireEvent.change(screen.getByLabelText('Peso (kg)'), { target: { value: '80' } });
  fireEvent.click(guardar());
  await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
  await screen.findByTestId('analysis-failure').catch(() => null);
  // O rascunho grava-se ao fim de 600 ms.
  await act(async () => { await new Promise((r) => setTimeout(r, 750)); });
  r1.unmount();
  render(ui());
  await waitFor(() => expect(screen.getByLabelText('Peso (kg)')).toHaveValue('80'));
  // Outro registo, escrito por cima do rascunho reaberto.
  fireEvent.change(screen.getByLabelText('Peso (kg)'), { target: { value: '79' } });
  return mocks.invoke.mock.calls[0][1].body.client_request_id;
}

describe('revisão do bloco A, 1: «É o mesmo registo?» na avaliação', () => {
  beforeEach(() => { localStorage.clear(); mocks.invoke.mockReset(); useAppStore.setState({ profile: PROFILE, bodyAssessments: [] }); });

  it('«Corrigir esse»: a pergunta diz o que ficou guardado, e reenvia por cima', async () => {
    const id = await reabrirComTentativaGravada();
    mocks.invoke.mockResolvedValueOnce(replayed).mockResolvedValueOnce(gravado('a1'));
    fireEvent.click(guardar());
    const q = await screen.findByTestId('same-record-question');
    expect(screen.getByText('É o mesmo registo?')).toBeInTheDocument();
    expect(q).toHaveTextContent('A primeira tentativa ficou guardada: avaliação, 20 de dezembro.');
    fireEvent.click(within(q).getByRole('button', { name: 'Corrigir esse' }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(3));
    expect(mocks.invoke.mock.calls[2][1].body).toMatchObject({ client_request_id: id, resend: true, assessment_id: 'a1' });
  });

  it('«Guardar à parte»: um id novo, sem resend', async () => {
    const id = await reabrirComTentativaGravada();
    mocks.invoke.mockResolvedValueOnce(replayed).mockResolvedValueOnce(gravado('a2'));
    fireEvent.click(guardar());
    fireEvent.click(within(await screen.findByTestId('same-record-question')).getByRole('button', { name: 'Guardar à parte' }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(3));
    const b = mocks.invoke.mock.calls[2][1].body;
    expect(b.client_request_id).not.toBe(id);
    expect(b.resend).toBeUndefined();
    expect(b.assessment_id).toBeUndefined();
  });

  it('fechar a pergunta: nada se grava, sem aviso de erro, e o rascunho fica', async () => {
    await reabrirComTentativaGravada();
    mocks.invoke.mockResolvedValueOnce(replayed);
    fireEvent.click(guardar());
    await screen.findByTestId('same-record-question');
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('same-record-question')).toBeNull());
    expect(mocks.invoke).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('analysis-failure')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByLabelText('Peso (kg)')).toHaveValue('79');
    expect(Object.keys(localStorage).some((k) => k.endsWith(':pedido'))).toBe(true);
  });
});

/* A análise ao guardar (pedido do Rui, 2026-12-24), na avaliação: o ai_summary. Hora 00:01, para não ser
   uma hora futura a qualquer hora do dia. */
describe('avaliação: a análise ao guardar', () => {
  let ToastProvider;
  const montar = (props = {}) => render(<ToastProvider><BodyRegistration onClose={vi.fn()} {...props} /></ToastProvider>);
  const ANTIGA = { id: 'a9', date: '2026-12-01', assessment_time: '07:00:00', weight_kg: 80, ai_summary: 'A análise antiga.' };
  beforeEach(async () => {
    ({ ToastProvider } = await import('../shared/ToastProvider'));
    localStorage.clear();
    act(() => setDesignV2(true));
    mocks.invoke.mockReset();
    mocks.updateAssessment.mockReset().mockResolvedValue({ error: null });
    useAppStore.setState({ profile: PROFILE, bodyAssessments: [ANTIGA], activeTab: 'corpo', navGuard: null, newlyCreatedRecord: null, openCreationMode: 'assessment', loadInitialData: vi.fn().mockResolvedValue() });
  });
  afterEach(() => { act(() => setDesignV2(false)); useAppStore.setState({ newlyCreatedRecord: null, openCreationMode: null, bodyAssessments: [] }); });

  it('com análise: sem o visto, a folha leva o ai_summary e «Avaliação registada»', async () => {
    mocks.invoke.mockResolvedValue(gravado('a2', { ai_summary: 'Estás com 79 kg.' }));
    montar();
    abrirFormulario();
    setHora('00:01');
    fireEvent.change(screen.getByLabelText('Peso (kg)'), { target: { value: '79' } });
    fireEvent.click(guardar());
    await waitFor(() => expect(useAppStore.getState().activeTab).toBe('calendario'));
    expect(screen.queryByTestId('record-confirmation-close')).toBeNull();
    expect(useAppStore.getState().newlyCreatedRecord).toMatchObject({ type: 'body', analysis: true, label: 'Avaliação registada', record: { ai_summary: 'Estás com 79 kg.' } });
  });

  it('a editar com nova análise (o peso mudou): a folha leva «Avaliação reanalisada pela Carol»', async () => {
    mocks.invoke.mockResolvedValue({ data: { assessment: { ...ANTIGA, weight_kg: 78, ai_summary: 'A análise nova.' } }, error: null });
    montar({ assessmentIdToEdit: 'a9' });
    fireEvent.change(screen.getByLabelText('Peso (kg)'), { target: { value: '78' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));
    await waitFor(() => expect(useAppStore.getState().newlyCreatedRecord).toMatchObject({ analysis: true, label: 'Avaliação reanalisada pela Carol', record: { ai_summary: 'A análise nova.' } }));
    expect(screen.queryByTestId('record-confirmation-close')).toBeNull();
  });

  /* Revisão da análise ao guardar, 5: a Carol falhou e o servidor devolve a análise antiga. Não houve reanálise. */
  it('a editar com a Carol a falhar (veio a análise de antes): «Avaliação atualizada», a confirmação de hoje', async () => {
    mocks.invoke.mockResolvedValue({ data: { assessment: { ...ANTIGA, weight_kg: 78 } }, error: null });
    montar({ assessmentIdToEdit: 'a9' });
    fireEvent.change(screen.getByLabelText('Peso (kg)'), { target: { value: '78' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));
    const fechar = await screen.findByTestId('record-confirmation-close', {}, { timeout: 3000 });
    expect(fechar).toBeInTheDocument();
    expect(document.body.textContent).toContain('Avaliação atualizada');
    expect(document.body.textContent).not.toContain('reanalisada');
    await dispensarConfirmacao();
    expect(useAppStore.getState().newlyCreatedRecord).toBeNull();
  });

  it('a editar sem a Carol (só a hora): a confirmação de hoje, sem folha', async () => {
    montar({ assessmentIdToEdit: 'a9' });
    setHora('06:30');
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));
    await screen.findByTestId('record-confirmation-close', {}, { timeout: 3000 });
    await dispensarConfirmacao();
    expect(useAppStore.getState().newlyCreatedRecord).toBeNull();
  });
});

/* Revisão da ligação ao plano, 2: juntar e tirar um print deixava um rascunho vazio. A mesma regra dos outros
   registos: o rascunho que fica sem nada apaga-se; com alguma coisa escrita, fica. */
describe('avaliação: o rascunho que fica vazio', () => {
  beforeEach(() => { localStorage.clear(); mocks.invoke.mockReset(); useAppStore.setState({ profile: PROFILE, bodyAssessments: [] }); });
  const espera = (ms) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
  const rascunho = () => Object.keys(localStorage).some((k) => /avaliacao-rascunho/.test(k) && !k.endsWith(':pedido'));
  it.each([['sem mais nada: apaga-se', false], ['o contrário, com o peso escrito: fica', true]])('juntar e tirar um print, %s', async (_n, escrito) => {
    render(<BodyRegistration onClose={vi.fn()} />);
    if (escrito) {
      abrirFormulario();
      fireEvent.change(document.getElementById('br-weight_kg'), { target: { value: '72' } });
    }
    await selectPhoto({ ler: false });
    await espera(750);
    expect(rascunho()).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await espera(750);
    expect(rascunho()).toBe(escrito);
  });
});
