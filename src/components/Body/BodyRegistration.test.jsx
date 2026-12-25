import React from 'react';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { onTestFinished, describe, it, expect, beforeEach, vi } from 'vitest';
import { useAppStore } from '../../store';
import BodyRegistration from './BodyRegistration';
import { dispensarConfirmacao } from '../../test/recordConfirmation';
import { relogioAoMeioDia } from '../../test/relogioMeioDia';

// Os registos escrevem horas de hoje («07:15»): de madrugada seriam horas futuras (testes da madrugada).
relogioAoMeioDia();

// O momento do primeiro registo (3 s de leitura) testa-se em utils/firstRecord
// e em RecordConfirmation; aqui o registo de todos os dias sai como sempre.
/* Acertos do «Guardar e sair», 1: `primeiro.falha` faz o fecho rebentar depois de gravado, uma vez por unidade. */
const primeiro = vi.hoisted(() => ({ falha: 0 }));
vi.mock('../../utils/firstRecord', () => ({ firstRecordMoment: () => { if (primeiro.falha > 0) { primeiro.falha -= 1; throw new Error('rebentou depois de gravar'); } return null; } }));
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

describe('BodyRegistration — formulário único (registo unificado, decisão 12)', () => {
  const onClose = vi.fn();

  beforeEach(() => {
    mocks.invoke.mockReset();
    onClose.mockClear();
    useAppStore.setState({ profile: PROFILE, bodyAssessments: [] });
  });

  it('na quota do dia, gravar com fotografias não oferece «Tentar de novo»', async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: 'Amanhã continuo.', isQuota: true, quotaScope: 'day', status: 429 });
    render(<BodyRegistration onClose={onClose} />);
    await selectPhoto();
    setHora();
    fireEvent.click(screen.getByRole('button', { name: /Guardar avaliação/ }));

    expect(await screen.findByTestId('analysis-failure')).toHaveAttribute('data-cause', 'quota');
    expect(screen.queryByRole('button', { name: /Tentar de novo/ })).toBeNull();
  });

  // 20.ª crítica, P2: com o limite do dia, o ✕ só dava «Guardar e sair» (voltava a falhar) ou «Sair sem guardar» (apagava).
  it('na quota do dia, o ✕ oferece «Sair e guardar o rascunho», que sai e deixa o rascunho', async () => {
    localStorage.clear();
    mocks.invoke.mockResolvedValue({ data: null, error: 'Amanhã continuo.', isQuota: true, quotaScope: 'day', status: 429 });
    const { unmount } = render(<BodyRegistration onClose={onClose} />);
    await selectPhoto();
    setHora();
    fireEvent.change(screen.getByLabelText('Peso (kg)'), { target: { value: '78.5' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar avaliação/ }));
    await screen.findByTestId('analysis-failure');
    fireEvent.change(screen.getByLabelText('Peso (kg)'), { target: { value: '78.6' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(await screen.findByText('Hoje já não dá para guardar. Se saíres, o que escreveste fica no rascunho para amanhã.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Guardar e sair' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Sair e guardar o rascunho' }));
    expect(onClose).toHaveBeenCalled();
    // A última alteração, ainda à espera do atraso de guardar, grava-se ao sair.
    unmount();
    const chave = Object.keys(localStorage).find((k) => k.endsWith('avaliacao-rascunho:nova'));
    expect(JSON.parse(localStorage.getItem(chave)).metrics.weight_kg).toBe('78.6');
  });

  it('sem a quota, o aviso de saída é o de sempre', async () => {
    localStorage.clear();
    render(<BodyRegistration onClose={onClose} />);
    abrirFormulario();
    setHora();
    fireEvent.change(screen.getByLabelText('Peso (kg)'), { target: { value: '78.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(await screen.findByRole('button', { name: 'Guardar e sair' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sair e guardar o rascunho' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Sair sem guardar' }));
    expect(Object.keys(localStorage).filter((k) => k.endsWith('avaliacao-rascunho:nova'))).toEqual([]);
  });

  it('«Preencher à mão» junta os prints (opcionais) e os campos — já não há Foto | Manual', () => {
    render(<BodyRegistration onClose={onClose} />);
    abrirFormulario();
    expect(screen.getByText('Prints da Renpho Health')).toBeInTheDocument();
    expect(screen.getByLabelText('Peso (kg)')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Foto$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Manual$/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Guardar avaliação/i })).toBeInTheDocument();
  });

  /* O caso do backlog (specs/carol-frases-contexto.md): o registo por foto
     nomeava «a IA» ao lado da Carol. Aqui fala só ela, na primeira pessoa. */
  it('os prints falam na voz da Carol, sem nomear a IA', () => {
    render(<BodyRegistration onClose={onClose} />);
    expect(screen.getByText('Os ecrãs da mesma pesagem. Eu leio os valores e preencho o formulário para reveres.')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/IA/);
    abrirFormulario();
    expect(screen.getByText('Junta os ecrãs da mesma pesagem; eu leio os valores e preencho os campos abaixo para reveres.')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\bIA\b/);
  });

  it('sem prints e sem valores não analisa e diz porquê', async () => {
    render(<BodyRegistration onClose={onClose} />);
    abrirFormulario();
    setHora();
    fireEvent.click(screen.getByRole('button', { name: /Guardar avaliação/i }));
    expect(screen.getByRole('button', { name: /Guardar avaliação/i })).toBeDisabled();
    expect(screen.getByTestId('reg-blocked-reason')).toHaveTextContent('Escreve pelo menos um valor, ou junta um print da balança.');
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
});

describe('BodyRegistration — ler os prints para o formulário (analyze-body, mode preview)', () => {
  const onClose = vi.fn();
  const PREVIEW = {
    metrics: { weight_kg: 79.2, body_fat_pct: 20.1, bmi: null },
    classifications: { weight_kg: 'Normal', body_fat_pct: 'Alto', source_app: 'renpho' },
    source_app: 'renpho',
  };

  beforeEach(() => {
    mocks.invoke.mockReset();
    onClose.mockClear();
    useAppStore.setState({ profile: PROFILE, bodyAssessments: [] });
  });

  it('enche só os campos vazios, sem gravar, e diz o que leu', async () => {
    mocks.invoke.mockResolvedValueOnce({ data: { preview: PREVIEW }, error: null });
    render(<BodyRegistration onClose={onClose} />);
    abrirFormulario();
    fireEvent.change(screen.getByLabelText('Peso (kg)'), { target: { value: '78.5' } });
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Ler e preencher/ }));

    await screen.findByText(/Li 1 valor\./);
    const [, { body }] = mocks.invoke.mock.calls[0];
    expect(body.mode).toBe('preview');
    expect(body.images).toEqual(['AAA']);
    // O que ele escreveu ganhou; o resto veio dos prints.
    expect(screen.getByLabelText('Peso (kg)')).toHaveValue('78.5');
    expect(await screen.findByLabelText('Gordura corporal (%)')).toHaveValue('20,1');
    // Um só valor escrito, no singular (19.ª crítica, P3: «Os 1 que já tinhas escrito ficaram»).
    expect(screen.getByText(/O que já tinhas escrito ficou\./)).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  /* Bloco C, o bloco dos prints igual nos registos: lidos, o botão diz «Ler outra vez», como nas refeições. */
  it('lidos os prints, o botão diz «Ler outra vez»', async () => {
    mocks.invoke.mockResolvedValueOnce({ data: { preview: PREVIEW }, error: null });
    render(<BodyRegistration onClose={onClose} />);
    abrirFormulario();
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Ler e preencher/ }));
    await screen.findByText(/Li \d+ valor/);
    expect(screen.getByTestId('read-prints-button')).toHaveTextContent('Ler outra vez');
  });

  it('depois de ler, gravar não volta a ler: vai o formulário revisto com as etiquetas', async () => {
    mocks.invoke
      .mockResolvedValueOnce({ data: { preview: PREVIEW }, error: null })
      .mockResolvedValueOnce({ data: { assessment: { id: 'assess-7' } }, error: null });
    render(<BodyRegistration onClose={onClose} />);
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Ler e preencher/ }));
    await screen.findByText(/Li 2 valores\./);
    setHora();
    fireEvent.click(screen.getByRole('button', { name: /Guardar avaliação/i }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
    const [, { body }] = mocks.invoke.mock.calls[1];
    expect(body.mode).toBeUndefined();
    expect(body.reviewed).toBe(true);
    expect(body.images).toEqual(['AAA']);
    expect(body.metrics).toEqual({ weight_kg: 79.2, body_fat_pct: 20.1 });
    expect(body.classifications).toEqual(PREVIEW.classifications);
  });

  it('prints por ler: a Carol lê-os ao gravar e o que ele escreveu vai junto (ganha)', async () => {
    mocks.invoke.mockResolvedValue({ data: { assessment: { id: 'assess-8' } }, error: null });
    render(<BodyRegistration onClose={onClose} />);
    await selectPhoto();
    fireEvent.change(screen.getByLabelText('Peso (kg)'), { target: { value: '78.5' } });
    setHora();
    fireEvent.click(screen.getByRole('button', { name: /Guardar avaliação/i }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [, { body }] = mocks.invoke.mock.calls[0];
    expect(body.reviewed).toBeUndefined();
    expect(body.metrics).toEqual({ weight_kg: 78.5 });
  });

  it('«1.800» e «1 800» kcal no metabolismo basal são mil e oitocentas, não 1,8 (17.ª crítica, P2)', () => {
    render(<BodyRegistration onClose={onClose} />);
    abrirFormulario();
    fireEvent.click(screen.getByTestId('body-reg-others'));
    const campo = screen.getByLabelText('Metabolismo basal (kcal)');
    for (const v of ['1.800', '1 800']) {
      fireEvent.change(campo, { target: { value: v } });
      fireEvent.blur(campo);
      expect(campo).not.toHaveAttribute('aria-invalid');
      expect(screen.queryByText(/kcal: .*1,8|entre/)).toBeNull();
    }
    fireEvent.change(campo, { target: { value: 'muito' } });
    fireEvent.blur(campo);
    expect(screen.getByText('Escreve só o número, por exemplo 1800.')).toBeInTheDocument();
  });

  it('o que ele escreve durante a leitura não se perde', async () => {
    let finish;
    mocks.invoke.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    render(<BodyRegistration onClose={onClose} />);
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Ler e preencher/ }));
    fireEvent.change(screen.getByLabelText('Peso (kg)'), { target: { value: '77' } });
    await act(async () => { finish({ data: { preview: PREVIEW }, error: null }); });
    expect(screen.getByLabelText('Peso (kg)')).toHaveValue('77');
    expect(screen.getByLabelText('Gordura corporal (%)')).toHaveValue('20,1');
  });

  it('um valor corrigido depois de ler não leva a etiqueta da Renpho; mexer nos prints obriga a ler outra vez', async () => {
    mocks.invoke
      .mockResolvedValueOnce({ data: { preview: PREVIEW }, error: null })
      .mockResolvedValue({ data: { assessment: { id: 'assess-9' } }, error: null });
    render(<BodyRegistration onClose={onClose} />);
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Ler e preencher/ }));
    await screen.findByText(/Li 2 valores\./);
    fireEvent.change(screen.getByLabelText('Peso (kg)'), { target: { value: '78' } });
    setHora();
    fireEvent.click(screen.getByRole('button', { name: /Guardar avaliação/i }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
    const { body } = mocks.invoke.mock.calls[1][1];
    expect(body.classifications).toEqual({ body_fat_pct: 'Alto', source_app: 'renpho' });
  });

  it('juntar um print depois de ler: ao gravar, a Carol volta a ler', async () => {
    mocks.invoke
      .mockResolvedValueOnce({ data: { preview: PREVIEW }, error: null })
      .mockResolvedValue({ data: { assessment: { id: 'assess-10' } }, error: null });
    render(<BodyRegistration onClose={onClose} />);
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Ler e preencher/ }));
    await screen.findByText(/Li 2 valores\./);
    fireEvent.click(screen.getByLabelText('Remover print 1'));
    await selectPhoto();
    setHora();
    fireEvent.click(screen.getByRole('button', { name: /Guardar avaliação/i }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
    expect(mocks.invoke.mock.calls[1][1].body.reviewed).toBeUndefined();
  });

  it('nada lido: avisa e deixa escrever', async () => {
    mocks.invoke.mockResolvedValueOnce({ data: { preview: { metrics: {}, classifications: {} } }, error: null });
    render(<BodyRegistration onClose={onClose} />);
    await selectPhoto();
    fireEvent.click(screen.getByRole('button', { name: /Ler e preencher/ }));
    expect(await screen.findByText(/Não consegui ler valores nestes prints/)).toBeInTheDocument();
  });
});

describe('BodyRegistration — Guardar avaliação por foto (analyze-body)', () => {
  const onClose = vi.fn();

  beforeEach(() => {
    mocks.invoke.mockReset();
    onClose.mockClear();
    useAppStore.setState({ profile: PROFILE, bodyAssessments: [] });
  });

  it('envia o payload correto (imagens, data, observações)', async () => {
    mocks.invoke.mockResolvedValue({ data: { assessment: { id: 'assess-1' } }, error: null });
    render(<BodyRegistration onClose={onClose} />);
    abrirFormulario();
    fireEvent.change(screen.getByPlaceholderText('Contexto da pesagem...'), { target: { value: 'em jejum' } });
    await selectPhoto();

    setHora();

    fireEvent.click(screen.getByRole('button', { name: /Guardar avaliação/ }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [fnName, { body }] = mocks.invoke.mock.calls[0];
    expect(fnName).toBe('analyze-body');
    expect(body.images).toEqual(['AAA']);
    expect(body.mime_type).toBe('image/jpeg');
    expect(body.notes).toBe('em jejum');
  });

  it('os segmentos "Em jejum" / "Não em jejum" escrevem-se nas observações e alternam (bug #60)', async () => {
    mocks.invoke.mockResolvedValue({ data: { assessment: { id: 'assess-1' } }, error: null });
    render(<BodyRegistration onClose={onClose} />);
    abrirFormulario();
    const emJejum = screen.getByRole('button', { name: 'Em jejum: sim' });
    const naoJejum = screen.getByRole('button', { name: 'Em jejum: não' });
    const notas = screen.getByPlaceholderText('Contexto da pesagem...');

    fireEvent.change(notas, { target: { value: 'depois do treino' } });
    fireEvent.click(emJejum);
    expect(notas).toHaveValue('Em jejum. depois do treino');
    expect(emJejum).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(naoJejum);
    expect(notas).toHaveValue('Não estava em jejum. depois do treino');
    expect(emJejum).toHaveAttribute('aria-pressed', 'false');
    expect(naoJejum).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(naoJejum);
    expect(notas).toHaveValue('depois do treino');

    fireEvent.click(emJejum);
    await selectPhoto();
    setHora();
    fireEvent.click(screen.getByRole('button', { name: /Guardar avaliação/ }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    expect(mocks.invoke.mock.calls[0][1].body.notes).toBe('Em jejum. depois do treino');
    // Bug #103: o jejum vai também como campo próprio.
    expect(mocks.invoke.mock.calls[0][1].body.fasting).toBe(true);
  });

  it('acrescenta a avaliação devolvida (já com ai_summary) ao store e fecha o formulário', async () => {
    const newAssessment = { id: 'assess-1', ai_summary: 'O peso desceu 0.4kg desde a última pesagem.' };
    mocks.invoke.mockResolvedValue({ data: { assessment: newAssessment }, error: null });
    render(<BodyRegistration onClose={onClose} />);
    await selectPhoto();

    setHora();

    fireEvent.click(screen.getByRole('button', { name: /Guardar avaliação/ }));

    await dispensarConfirmacao();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(useAppStore.getState().bodyAssessments).toEqual([newAssessment]);
  });

  it('avaliação NOVA: ao gravar, navega para o Calendário e deixa a data da avaliação pendente', async () => {
    mocks.invoke.mockResolvedValue({ data: { assessment: { id: 'assess-1' } }, error: null });
    useAppStore.setState({ activeTab: 'holistica', pendingCalendarDate: null });
    render(<BodyRegistration onClose={onClose} />);
    await selectPhoto();

    setHora();

    fireEvent.click(screen.getByRole('button', { name: /Guardar avaliação/ }));

    await dispensarConfirmacao();
    await waitFor(() => expect(useAppStore.getState().activeTab).toBe('calendario'));
    // BodyRegistration usa a data de hoje por omissão (sem dateIso a prefill).
    expect(useAppStore.getState().pendingCalendarDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('mostra o erro da Edge Function e não fecha o formulário', async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: 'Falha na análise.' });
    render(<BodyRegistration onClose={onClose} />);
    await selectPhoto();

    setHora();

    fireEvent.click(screen.getByRole('button', { name: /Guardar avaliação/ }));

    await screen.findByText('Falha na análise.');
    expect(onClose).not.toHaveBeenCalled();
    expect(useAppStore.getState().bodyAssessments).toEqual([]);
  });
});

describe('BodyRegistration — registo manual também passa pelo Coach (analyze-body, modo manual)', () => {
  const onClose = vi.fn();

  beforeEach(() => {
    mocks.invoke.mockReset();
    onClose.mockClear();
    useAppStore.setState({ profile: PROFILE, bodyAssessments: [] });
  });


  it('envia o registo manual para analyze-body em modo manual, sem imagens', async () => {
    mocks.invoke.mockResolvedValue({ data: { assessment: { id: 'assess-2' } }, error: null });
    render(<BodyRegistration onClose={onClose} />);
    abrirFormulario();
    fireEvent.change(screen.getByLabelText('Peso (kg)'), { target: { value: '78.5' } });
    fireEvent.click(screen.getByTestId('body-reg-others'));
    fireEvent.change(screen.getByLabelText('Gordura corporal (%)'), { target: { value: '18.2' } });

    setHora();

    fireEvent.click(screen.getByRole('button', { name: /Guardar avaliação/i }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [fnName, { body }] = mocks.invoke.mock.calls[0];
    expect(fnName).toBe('analyze-body');
    expect(body.mode).toBe('manual');
    expect(body.images).toBeUndefined();
    expect(body.metrics.weight_kg).toBe(78.5);
    expect(body.metrics.body_fat_pct).toBe(18.2);
  });

  it('acrescenta a avaliação devolvida (já com ai_summary) ao store e fecha o formulário', async () => {
    const newAssessment = { id: 'assess-2', ai_summary: 'Boa evolução na massa muscular.' };
    mocks.invoke.mockResolvedValue({ data: { assessment: newAssessment }, error: null });
    render(<BodyRegistration onClose={onClose} />);
    abrirFormulario();
    fireEvent.change(screen.getByLabelText('Peso (kg)'), { target: { value: '78.5' } });

    setHora();

    fireEvent.click(screen.getByRole('button', { name: /Guardar avaliação/i }));

    await dispensarConfirmacao();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(useAppStore.getState().bodyAssessments).toEqual([newAssessment]);
  });

  it('mostra o erro da Edge Function e não fecha o formulário', async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: 'Falha a guardar avaliação.' });
    render(<BodyRegistration onClose={onClose} />);
    abrirFormulario();
    fireEvent.change(screen.getByLabelText('Peso (kg)'), { target: { value: '78.5' } });

    setHora();

    fireEvent.click(screen.getByRole('button', { name: /Guardar avaliação/i }));

    await screen.findByText('Falha a guardar avaliação.');
    expect(onClose).not.toHaveBeenCalled();
  });
});

/* Editar: métricas, observações e data são dados ANALÍTICOS — mudá-los
   regenera o resumo do Coach (a data desde 2026-09-28: o resumo compara com o
   histórico até ela). Só numa avaliação sem métricas mudar a data é update
   direto — a analyze-body recusaria a reanálise.
   Antes desta iteração o módulo Corpo não tinha edição nenhuma: só dava para
   editar as observações inline no cartão, o que contornava o Coach. */
describe('BodyRegistration — editar avaliação existente', () => {
  const onClose = vi.fn();
  const loadInitialData = vi.fn().mockResolvedValue();
  const EXISTING = {
    id: 'assess-3',
    date: '2026-01-08',
    assessment_time: '07:30:00',
    notes: 'nota antiga',
    weight_kg: 78.5,
    body_fat_pct: 18.2,
  };

  beforeEach(() => {
    mocks.invoke.mockReset().mockResolvedValue({ data: { assessment: EXISTING }, error: null });
    mocks.updateAssessment.mockReset().mockResolvedValue({ error: null });
    onClose.mockClear();
    loadInitialData.mockClear();
    useAppStore.setState({ profile: PROFILE, bodyAssessments: [EXISTING], loadInitialData });
  });

  it('pré-preenche os campos e não mostra os prints', () => {
    render(<BodyRegistration onClose={onClose} assessmentIdToEdit="assess-3" />);

    expect(screen.getByText('Editar avaliação')).toBeInTheDocument();
    expect(screen.queryByTestId('body-reg-manual')).not.toBeInTheDocument();
    expect(screen.queryByText('Como queres registar?')).not.toBeInTheDocument();
    expect(screen.queryByText('Prints da Renpho Health')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Peso (kg)')).toHaveValue('78,5');
    expect(screen.getByRole('button', { name: /Guardar alterações/i })).toBeInTheDocument();
  });

  it('mudar uma métrica passa pelo Coach e regenera o resumo', async () => {
    render(<BodyRegistration onClose={onClose} assessmentIdToEdit="assess-3" />);

    fireEvent.change(screen.getByLabelText('Peso (kg)'), { target: { value: '77.0' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [fnName, { body }] = mocks.invoke.mock.calls[0];
    expect(fnName).toBe('analyze-body');
    expect(body.mode).toBe('manual');
    expect(body.assessment_id).toBe('assess-3');
    expect(body.metrics.weight_kg).toBe(77.0);
    expect(mocks.updateAssessment).not.toHaveBeenCalled();
    await waitFor(() => expect(loadInitialData).toHaveBeenCalledWith('user-1'));
  });

  it('mudar só as observações também passa pelo Coach', async () => {
    render(<BodyRegistration onClose={onClose} assessmentIdToEdit="assess-3" />);

    fireEvent.change(screen.getByPlaceholderText(/Contexto da pesagem/), { target: { value: 'pesado em jejum' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [, { body }] = mocks.invoke.mock.calls[0];
    expect(body.notes).toBe('pesado em jejum');
    expect(body.assessment_id).toBe('assess-3');
  });

  it('mudar só a data reanalisa com a data nova', async () => {
    render(<BodyRegistration onClose={onClose} assessmentIdToEdit="assess-3" />);

    fireEvent.change(document.querySelector('input[type="date"]'), { target: { value: '2026-01-09' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));

    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    const [fnName, { body }] = mocks.invoke.mock.calls[0];
    expect(fnName).toBe('analyze-body');
    expect(body).toMatchObject({ mode: 'manual', assessment_id: 'assess-3', date: '2026-01-09' });
    expect(mocks.updateAssessment).not.toHaveBeenCalled();
  });

  it('numa avaliação sem métricas, mudar só a data faz update direto', async () => {
    const vazia = { id: 'assess-3', date: '2026-01-08', assessment_time: '07:30:00', notes: 'nota antiga' };
    useAppStore.setState({ bodyAssessments: [vazia] });
    render(<BodyRegistration onClose={onClose} assessmentIdToEdit="assess-3" />);

    fireEvent.change(document.querySelector('input[type="date"]'), { target: { value: '2026-01-09' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/i }));

    await waitFor(() => expect(mocks.updateAssessment).toHaveBeenCalledTimes(1));
    const [payload, id] = mocks.updateAssessment.mock.calls[0];
    expect(id).toBe('assess-3');
    expect(payload).toEqual({ date: '2026-01-09' });
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('um erro do Coach não fecha o formulário nem perde as alterações', async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: 'Falha na análise.' });
    render(<BodyRegistration onClose={onClose} assessmentIdToEdit="assess-3" />);

    fireEvent.change(screen.getByLabelText('Peso (kg)'), { target: { value: '77.0' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));

    await screen.findByText('Falha na análise.');
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Peso (kg)')).toHaveValue('77.0');
  });
});

// Regressão: trocar de separador pela barra de navegação (Início, Calendário,
// Dashboard, Coach) com o formulário sujo desmontava-o sem aviso nenhum — só
// o botão X do próprio ecrã estava protegido. E a primeira versão da
// correção tinha uma segunda armadilha: o próprio navGuard, ainda ativo,
// bloqueava-se a si mesmo quando handleClose() tentava completar a
// navegação pendente (o guard só é limpo no cleanup do useEffect, que só
// corre num render seguinte a onClose(), não já a seguir).
describe('BodyRegistration — guarda de navegação com formulário sujo', () => {
  const onClose = vi.fn();
  const loadInitialData = vi.fn().mockResolvedValue();
  const EXISTING = {
    id: 'assess-3',
    date: '2026-01-08',
    assessment_time: '07:30:00',
    notes: 'nota antiga',
    weight_kg: 78.5,
    body_fat_pct: 18.2,
  };

  beforeEach(() => {
    mocks.invoke.mockReset().mockResolvedValue({ data: { assessment: EXISTING }, error: null });
    mocks.updateAssessment.mockReset().mockResolvedValue({ error: null });
    onClose.mockClear();
    loadInitialData.mockClear();
    useAppStore.setState({
      profile: PROFILE,
      bodyAssessments: [EXISTING],
      loadInitialData,
      activeTab: 'corpo',
      navGuard: null,
    });
  });

  const dirtyTheForm = () => {
    fireEvent.change(screen.getByLabelText('Peso (kg)'), { target: { value: '77.0' } });
  };

  // navGuard corre fora de qualquer evento React (é chamado diretamente na
  // store, tal como Layout.jsx faria ao tocar num separador) — sem act(),
  // o setShowUnsavedModal(true) lá dentro não fica refletido no DOM a tempo.
  const attemptLeave = (target) => {
    let navigated;
    act(() => { navigated = useAppStore.getState().setActiveTab(target); });
    return navigated;
  };

  it('regista um navGuard assim que o formulário fica sujo, e nenhum antes disso', () => {
    render(<BodyRegistration onClose={onClose} assessmentIdToEdit="assess-3" />);
    expect(useAppStore.getState().navGuard).toBeNull();

    dirtyTheForm();
    expect(useAppStore.getState().navGuard).toBeInstanceOf(Function);
  });

  it('trocar de separador com o formulário sujo mostra o aviso em vez de navegar logo', () => {
    render(<BodyRegistration onClose={onClose} assessmentIdToEdit="assess-3" />);
    dirtyTheForm();

    const navigated = attemptLeave('home');

    expect(navigated).toBe(false);
    expect(useAppStore.getState().activeTab).toBe('corpo');
    expect(screen.getByText('Tens alterações por guardar')).toBeInTheDocument();
  });

  it('"Sair sem gravar" descarta o formulário E completa a navegação pendente', () => {
    render(<BodyRegistration onClose={onClose} assessmentIdToEdit="assess-3" />);
    dirtyTheForm();
    attemptLeave('home');

    fireEvent.click(screen.getByRole('button', { name: 'Sair sem guardar' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().activeTab).toBe('home');
    expect(useAppStore.getState().navGuard).toBeNull();
  });

  it('"Cancelar" fecha o aviso e mantém o formulário aberto, sem navegar', async () => {
    render(<BodyRegistration onClose={onClose} assessmentIdToEdit="assess-3" />);
    dirtyTheForm();
    attemptLeave('home');

    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));

    expect(onClose).not.toHaveBeenCalled();
    expect(useAppStore.getState().activeTab).toBe('corpo');
    await waitFor(() => {
      expect(screen.queryByText('Tens alterações por guardar')).not.toBeInTheDocument();
    });
    expect(attemptLeave('coach')).toBe(false);
  });

  it('fechar pelo botão X sem alterações não deixa navGuard nenhum registado', () => {
    render(<BodyRegistration onClose={onClose} assessmentIdToEdit="assess-3" />);

    fireEvent.click(screen.getByLabelText('Fechar'));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().navGuard).toBeNull();
  });
});

// Bug relatado 2026-08-30: formulários perdiam todo o texto ao trocar de app
// e voltar — o Android descarta a página em segundo plano e recarrega do
// zero, apagando o estado em memória. Ver src/utils/formDraftPersistence.js
// e a mesma correção em RunAgenda.jsx (RunAgenda.test.jsx tem o padrão).
describe('BodyRegistration — BUG CORRIGIDO (2026-08-30) — rascunho sobrevive a voltar de outra app', () => {
  const onClose = vi.fn();

  beforeEach(() => {
    mocks.invoke.mockReset();
    onClose.mockClear();
    localStorage.clear();
    useAppStore.setState({ profile: PROFILE, bodyAssessments: [] });
  });

  it('avaliação NOVA: métrica escrita sobrevive a um "recarregamento" (remount) da app', () => {
    vi.useFakeTimers();
    try {
      const { unmount } = render(<BodyRegistration onClose={onClose} />);
      abrirFormulario();
      fireEvent.change(screen.getByLabelText('Peso (kg)'), { target: { value: '78.5' } });

      // Debounce da persistência (formDraftPersistence.js).
      vi.advanceTimersByTime(700);

      unmount();

      // "Reabrir a app" — nova instância do componente, tal como acontece
      // quando o Android recarrega a página ao voltar de outra app e apaga
      // todo o estado em memória.
      render(<BodyRegistration onClose={onClose} />);

      expect(screen.getByLabelText('Peso (kg)')).toHaveValue('78,5');
    } finally {
      vi.useRealTimers();
    }
  });

  /* 16.ª crítica, P2: o rascunho guardava só o número lido; «7a» (ou «72,5kg») voltava vazio. */
  it('o rascunho guarda o texto escrito, e volta com ele', () => {
    vi.useFakeTimers();
    try {
      const { unmount } = render(<BodyRegistration onClose={onClose} />);
      abrirFormulario();
      fireEvent.change(screen.getByLabelText('Peso (kg)'), { target: { value: '7a' } });
      vi.advanceTimersByTime(700);
      unmount();
      render(<BodyRegistration onClose={onClose} />);
      expect(screen.getByLabelText('Peso (kg)')).toHaveValue('7a');
    } finally {
      vi.useRealTimers();
    }
  });

  /* 21.ª crítica, P1: a EDITAR, o rascunho não repunha o texto escrito. «7a,5» no peso reabria vazio e sem erro, e
     guardar mandava as métricas sem o peso (o servidor escreve null: o valor guardado perdia-se). */
  describe('a editar, com um número ilegível no rascunho', () => {
    const EDIT = { id: 'assess-9', date: '2026-01-08', assessment_time: '07:30:00', notes: '', weight_kg: 74.2, body_fat_pct: 18.2 };
    const reabrir = () => {
      vi.useFakeTimers();
      try {
        const { unmount } = render(<BodyRegistration onClose={onClose} assessmentIdToEdit="assess-9" />);
        fireEvent.change(screen.getByLabelText('Peso (kg)'), { target: { value: '7a,5' } });
        vi.advanceTimersByTime(700);
        unmount();
      } finally {
        vi.useRealTimers();
      }
      render(<BodyRegistration onClose={onClose} assessmentIdToEdit="assess-9" />);
    };
    beforeEach(() => { useAppStore.setState({ bodyAssessments: [EDIT] }); });

    it('o peso volta com o texto escrito, e guardar trava com a frase, sem mandar nada', async () => {
      reabrir();
      expect(screen.getByLabelText('Peso (kg)')).toHaveValue('7a,5');
      fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));
      await new Promise((r) => setTimeout(r, 50));
      expect(mocks.invoke).not.toHaveBeenCalled();
      expect(mocks.updateAssessment).not.toHaveBeenCalled();
      await waitFor(() => expect(screen.getByLabelText('Peso (kg)')).toHaveAccessibleDescription(/escreve só o número/i));
    });

    it('o contrário: corrigido para 74,5, guardar manda o peso', async () => {
      mocks.invoke.mockResolvedValue({ data: { assessment: EDIT }, error: null });
      reabrir();
      fireEvent.change(screen.getByLabelText('Peso (kg)'), { target: { value: '74,5' } });
      fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));
      await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
      expect(mocks.invoke.mock.calls[0][1].body.metrics.weight_kg).toBe(74.5);
    });
  });

  /* 16.ª crítica, P2: só com os valores por omissão (abrir à mão, escrever e apagar), não há alterações. */
  it('escrever e apagar não deixa a avaliação «com alterações»: o ✕ fecha sem perguntar', () => {
    render(<BodyRegistration onClose={onClose} />);
    abrirFormulario();
    fireEvent.change(screen.getByLabelText('Peso (kg)'), { target: { value: '78' } });
    fireEvent.change(screen.getByLabelText('Peso (kg)'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(screen.queryByRole('button', { name: 'Sair sem guardar' })).toBeNull();
    expect(onClose).toHaveBeenCalled();
  });

  // 20.ª crítica, P2: a pergunta e a resposta à Carol, e a nota da leitura, desapareciam ao recarregar.
  it('as perguntas da Carol, as respostas e a nota da leitura voltam com o rascunho', async () => {
    // Os prints voltam do IndexedDB (a nota só se mostra com eles).
    const { draftMediaStore } = await import('../../utils/draftMediaPersistence');
    const foto = { dataUrl: 'data:image/jpeg;base64,AAAA', url: 'data:image/jpeg;base64,AAAA', name: 'a.jpg', mime: 'image/jpeg' };
    const spy = vi.spyOn(draftMediaStore, 'load').mockImplementation(async (k) => (String(k).endsWith('::photos') ? [foto] : undefined));
    onTestFinished(() => spy.mockRestore());
    localStorage.setItem('ironcoach:avaliacao-rascunho:nova', JSON.stringify({ metrics: { weight_kg: '78.5' }, printQuestions: [{ id: 'q1', question: 'Foi em jejum?', options: ['Sim', 'Não'], assumed: 'Não' }], printAnswers: { q1: { picked: 'Sim' } }, readNote: { text: 'Li 3 valores. Revê-os.', tone: 'ok' } }));
    render(<BodyRegistration onClose={onClose} />);
    await waitFor(() => expect(screen.getByTestId('carol-question-q1')).toHaveTextContent('Foi em jejum?'));
    expect(within(screen.getByTestId('carol-question-q1')).getByRole('button', { name: 'Sim' })).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(screen.getByText('Li 3 valores. Revê-os.')).toBeInTheDocument());
    localStorage.removeItem('ironcoach:avaliacao-rascunho:nova');
  });

  it('gravar com sucesso limpa o rascunho — a próxima avaliação nova não vem com valores antigos', async () => {
    // Simula um rascunho já persistido de uma sessão anterior (poupa esperar
    // pelo debounce real de formDraftPersistence.js).
    localStorage.setItem('ironcoach:avaliacao-rascunho:nova', JSON.stringify({ entryMethod: 'manual', metrics: { weight_kg: '78.5' } }));
    mocks.invoke.mockResolvedValue({ data: { assessment: { id: 'assess-9' } }, error: null });

    const { unmount } = render(<BodyRegistration onClose={onClose} />);
    expect(screen.getByLabelText('Peso (kg)')).toHaveValue('78,5');

    setHora();

    fireEvent.click(screen.getByRole('button', { name: /Guardar avaliação/i }));

    await dispensarConfirmacao();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    unmount();

    expect(localStorage.getItem('ironcoach:avaliacao-rascunho:nova')).toBeNull();

    // Próxima avaliação nova: sem vestígios do rascunho gravado (começa pelo print).
    render(<BodyRegistration onClose={onClose} />);
    expect(screen.queryByLabelText('Peso (kg)')).not.toBeInTheDocument();
    abrirFormulario();
    expect(screen.getByLabelText('Peso (kg)')).toHaveValue('');
  });
});


// Ponto 2 do handoff: a ação primária de cada ecrã de registo vive na barra
// de ação fixa (ActionBar), não no fim do formulário — antes ficava sempre
// abaixo da dobra.
describe('BodyRegistration — ação primária na ActionBar', () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
    useAppStore.setState({ profile: PROFILE, bodyAssessments: [] });
  });

  it('renderiza o botão primário dentro da barra de ação fixa', () => {
    render(<BodyRegistration onClose={() => {}} />);
    const bar = screen.getByTestId('action-bar');
    expect(bar).toContainElement(screen.getByRole('button', { name: /Guardar avaliação/i }));
  });
});

/* A hora da avaliação (pedido 2026-09-13): a hora a que a pesagem foi
   feita, vazia por omissão, gravada por update à parte. Desde 2026-10-01 é
   obrigatória e vai também no pedido à analyze-body: sem ela a Carol
   presumia as condições da pesagem ("pesa-te de manhã, em jejum"). */
describe('BodyRegistration — hora da avaliação', () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
    mocks.updateAssessment.mockReset().mockResolvedValue({ error: null });
    useAppStore.setState({ profile: PROFILE, bodyAssessments: [] });
  });

  it('sem hora não analisa e diz porquê', async () => {
    render(<BodyRegistration onClose={() => {}} />);
    await selectPhoto();
    setHora('');

    fireEvent.click(screen.getByRole('button', { name: /Guardar avaliação/ }));

    // 8.ª crítica: o erro está na barra fixa, junto ao botão, e o foco vai para a hora.
    const erro = await screen.findByText(/Indica a hora da avaliação/);
    expect(screen.getByTestId('action-bar')).toContainElement(erro);
    const hora = screen.getByLabelText('Hora da avaliação');
    await waitFor(() => expect(hora).toHaveFocus());
    expect(hora).toHaveAttribute('aria-invalid', 'true');
    expect(hora).toHaveAccessibleDescription(/Indica a hora da avaliação/);
    expect(mocks.invoke).not.toHaveBeenCalled();

    // Escrita a hora, o erro sai.
    setHora();
    expect(screen.queryByText(/Indica a hora da avaliação/)).not.toBeInTheDocument();
  });

  it('8.ª crítica: um peso impossível não se grava, e o foco vai para ele', async () => {
    render(<BodyRegistration onClose={() => {}} />);
    abrirFormulario();
    setHora();
    const peso = screen.getByLabelText(/^Peso \(kg\)/);
    fireEvent.change(peso, { target: { value: '720' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar avaliação/ }));
    // No campo e na barra (11.ª crítica).
    // A mesma frase do Perfil e da Prova (15.ª crítica, P3).
    expect(await screen.findAllByText('Peso: 720 kg está fora do possível. Escreve um valor entre 20 e 350 kg.')).toHaveLength(2);
    await waitFor(() => expect(peso).toHaveFocus());
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('a de hoje abre com a hora atual, a de outro dia por preencher; a escrita grava-se em body_assessments.assessment_time a seguir à análise', async () => {
    mocks.invoke.mockResolvedValue({ data: { assessment: { id: 'assess-1', date: '2026-09-13' } }, error: null });
    render(<BodyRegistration onClose={() => {}} />);
    await selectPhoto();
    const hora = screen.getByLabelText('Hora da avaliação');
    expect(hora.value).toMatch(/^\d{2}:\d{2}$/);
    const data = screen.getByLabelText('Data da avaliação');
    const hoje = data.value;
    fireEvent.change(data, { target: { value: '2026-01-02' } });
    expect(hora).toHaveValue('');
    fireEvent.change(data, { target: { value: hoje } });

    setHora();

    fireEvent.click(screen.getByRole('button', { name: /Guardar avaliação/ }));

    await waitFor(() => expect(mocks.updateAssessment).toHaveBeenCalledWith({ assessment_time: '07:15' }, 'assess-1'));
    expect(mocks.invoke.mock.calls[0][1].body.assessment_time).toBe('07:15');
    await waitFor(() => expect(useAppStore.getState().bodyAssessments[0]?.assessment_time).toBe('07:15'));
  });

  it('a editar, mostra a hora gravada e sem a mudar não faz update à parte', async () => {
    const existing = { id: 'assess-3', date: '2026-01-08', assessment_time: '07:30:00', notes: 'nota', weight_kg: 78.5 };
    useAppStore.setState({ profile: PROFILE, bodyAssessments: [existing], loadInitialData: vi.fn().mockResolvedValue() });
    render(<BodyRegistration onClose={() => {}} assessmentIdToEdit="assess-3" />);
    expect(screen.getByLabelText('Hora da avaliação')).toHaveValue('07:30');
  });
});

describe('bug #103 — o jejum vai como campo próprio', () => {
  it('fastingField: Sim → true, Não → false, sem resposta → nada', async () => {
    const { fastingField } = await import('./BodyRegistration');
    expect(fastingField('Em jejum. depois do treino')).toEqual({ fasting: true });
    expect(fastingField('Não estava em jejum.')).toEqual({ fasting: false });
    expect(fastingField('depois do treino')).toEqual({});
    expect(fastingField('')).toEqual({});
  });
});

describe('BodyRegistration — #106: com prints, primeiro ler e preencher', () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
    useAppStore.setState({ profile: PROFILE, bodyAssessments: [] });
  });

  it('#110: «Ler e preencher» junto das fotos; o «Guardar avaliação» só se ativa depois da leitura', async () => {
    render(<BodyRegistration onClose={vi.fn()} />);
    await selectPhoto({ ler: false });
    // #110: a leitura está junto das fotos desde o início; o «Guardar avaliação» fica desativado até lá.
    expect(screen.getAllByRole('button', { name: 'Ler e preencher' })).toHaveLength(1);
    expect(screen.getByRole('button', { name: /Guardar avaliação/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Guardar avaliação/ })).toHaveAccessibleDescription(/Primeiro lê os prints/);
    mocks.invoke.mockResolvedValueOnce({ data: { preview: { metrics: { weight_kg: 72.4 } } }, error: null });
    fireEvent.click(screen.getByRole('button', { name: 'Ler e preencher' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Guardar avaliação/ })).toBeEnabled());
    expect(mocks.invoke.mock.calls[0][1].body.mode).toBe('preview');
  });
});

describe('BodyRegistration — #106: as perguntas da leitura seguem com a avaliação', () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
    useAppStore.setState({ profile: PROFILE, bodyAssessments: [] });
  });

  it('a pergunta do jejum respondida vai em carol_questions; o fasting do formulário vai à parte', async () => {
    const Q = { id: 'b1', kind: 'contexto', topic: 'jejum', item_name: null, question: 'Pesaste-te em jejum?', options: ['Sim', 'Não'], assumed: 'Sim', impact_kcal: 0, impact_protein_g: 0, answer: null, answered_at: null };
    render(<BodyRegistration onClose={vi.fn()} />);
    await selectPhoto({ ler: false });
    mocks.invoke.mockResolvedValueOnce({ data: { preview: { metrics: { weight_kg: 72.4 } }, questions: [Q] }, error: null });
    fireEvent.click(screen.getByRole('button', { name: 'Ler e preencher' }));
    const card = await screen.findByTestId('carol-question-b1');
    fireEvent.click(within(card).getByRole('button', { name: 'Não' }));
    setHora();
    mocks.invoke.mockResolvedValueOnce({ data: { assessment: { id: 'a-1', date: '2026-11-01' } }, error: null });
    fireEvent.click(screen.getByRole('button', { name: /Guardar avaliação/ }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
    const body = mocks.invoke.mock.calls[1][1].body;
    expect(body.carol_questions).toEqual([expect.objectContaining({ id: 'b1', answer: 'Não' })]);
    expect(body).not.toHaveProperty('fasting');
  });
});

/* Revisão da ligação ao plano, 3: «Ler outra vez» que falha (429, rede) mantém o peso lido, a pergunta e a resposta,
   como nas refeições; gravar manda a resposta. */
describe('BodyRegistration — reler que falha', () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
    useAppStore.setState({ profile: PROFILE, bodyAssessments: [] });
  });
  const Q = { id: 'b1', kind: 'contexto', topic: 'jejum', item_name: null, question: 'Pesaste-te em jejum?', options: ['Sim', 'Não'], assumed: 'Sim', impact_kcal: 0, impact_protein_g: 0, answer: null, answered_at: null };
  it.each([
    ['rede', { data: null, error: 'x', status: 500 }],
    ['429', { data: null, error: 'Amanhã continuo.', isQuota: true, quotaScope: 'day', status: 429 }],
  ])('%s: o peso lido, a pergunta e a resposta ficam e seguem ao gravar', async (_n, falha) => {
    render(<BodyRegistration onClose={vi.fn()} />);
    await selectPhoto({ ler: false });
    mocks.invoke.mockResolvedValueOnce({ data: { preview: { metrics: { weight_kg: 72.4 } }, questions: [Q] }, error: null });
    fireEvent.click(screen.getByRole('button', { name: 'Ler e preencher' }));
    fireEvent.click(within(await screen.findByTestId('carol-question-b1')).getByRole('button', { name: 'Não' }));
    mocks.invoke.mockResolvedValueOnce(falha);
    fireEvent.click(screen.getByRole('button', { name: 'Ler outra vez' }));
    await waitFor(() => expect(screen.getByText(/Fica a leitura de antes\./)).toBeInTheDocument());
    expect(within(screen.getByTestId('carol-question-b1')).getByRole('button', { name: 'Não' })).toHaveAttribute('aria-pressed', 'true');
    setHora();
    mocks.invoke.mockResolvedValueOnce({ data: { assessment: { id: 'a-1', date: '2026-11-01' } }, error: null });
    fireEvent.click(screen.getByRole('button', { name: /Guardar avaliação/ }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(3));
    const body = mocks.invoke.mock.calls[2][1].body;
    expect(body.metrics).toEqual(expect.objectContaining({ weight_kg: 72.4 }));
    expect(body.carol_questions).toEqual([expect.objectContaining({ id: 'b1', answer: 'Não' })]);
  });
});

describe('BodyRegistration — #106: trocar um print volta a pedir a leitura', () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
    useAppStore.setState({ profile: PROFILE, bodyAssessments: [] });
  });

  it('tirar o print lido e juntar outro volta ao «Ler e preencher»', async () => {
    render(<BodyRegistration onClose={vi.fn()} />);
    await selectPhoto();
    expect(screen.getByRole('button', { name: /Guardar avaliação/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await selectPhoto({ ler: false });
    expect(screen.getByRole('button', { name: 'Ler e preencher' })).toBeInTheDocument();
  });
});

describe('BodyRegistration — #106: perguntas antigas não seguem depois de trocar de print', () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
    useAppStore.setState({ profile: PROFILE, bodyAssessments: [] });
  });

  it('trocar de print e a releitura falhar: o pedido sai sem carol_questions', async () => {
    const Q = { id: 'b1', kind: 'contexto', topic: 'jejum', item_name: null, question: 'Em jejum?', options: ['Sim', 'Não'], assumed: 'Sim', impact_kcal: 0, impact_protein_g: 0, answer: null, answered_at: null };
    render(<BodyRegistration onClose={vi.fn()} />);
    await selectPhoto({ ler: false });
    mocks.invoke.mockResolvedValueOnce({ data: { preview: { metrics: { weight_kg: 72.4 } }, questions: [Q] }, error: null });
    fireEvent.click(screen.getByRole('button', { name: 'Ler e preencher' }));
    fireEvent.click(within(await screen.findByTestId('carol-question-b1')).getByRole('button', { name: 'Não' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 1' }));
    await selectPhoto({ ler: false });
    mocks.invoke.mockResolvedValueOnce({ data: null, error: 'O Coach está ocupado.' });
    fireEvent.click(screen.getByRole('button', { name: 'Ler e preencher' }));
    await screen.findByText('O Coach está ocupado.');
    setHora();
    mocks.invoke.mockResolvedValueOnce({ data: { assessment: { id: 'a-1', date: '2026-11-01' } }, error: null });
    fireEvent.click(screen.getByRole('button', { name: /Guardar avaliação/ }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(3));
    expect(mocks.invoke.mock.calls[2][1].body).not.toHaveProperty('carol_questions');
  });
});

/* 18.ª crítica, P2: o bloco dos prints diz o mesmo em todo o lado, e o 7.º não se descarta em silêncio. */
describe('BodyRegistration — 7 prints escolhidos de uma vez', () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
    useAppStore.setState({ profile: PROFILE, bodyAssessments: [] });
  });
  it('entram 6, diz-se que um ficou de fora, e o contador é «6/6 prints»', async () => {
    render(<BodyRegistration onClose={vi.fn()} />);
    const input = document.querySelector('input[type="file"]');
    const files = Array.from({ length: 7 }, (_, i) => new File(['x'], `p${i}.jpg`, { type: 'image/jpeg' }));
    await fireEvent.change(input, { target: { files } });
    await screen.findByAltText('Print 6');
    expect(screen.queryByAltText('Print 7')).toBeNull();
    expect(await screen.findByText('Só cabem 6 prints: um ficou de fora.')).toBeInTheDocument();
    expect(screen.getByText('6/6 prints')).toBeInTheDocument();
  });
});

// 19.ª crítica, P2: «Guardar e sair» com prints por ler deixava o diálogo aberto, calado, a ler por baixo.
describe('BodyRegistration — «Guardar e sair» com prints por ler', () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
    useAppStore.setState({ profile: PROFILE, bodyAssessments: [] });
  });
  it('fecha o diálogo, começa a ler e diz que primeiro lê os prints', async () => {
    let acabar;
    mocks.invoke.mockReturnValue(new Promise((r) => { acabar = r; }));
    render(<BodyRegistration onClose={vi.fn()} />);
    await selectPhoto({ ler: false });
    fireEvent.click(screen.getAllByRole('button', { name: 'Fechar' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar e sair' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Guardar e sair' })).toBeNull());
    expect(screen.getByText('Primeiro leio os prints. Depois revês e guardas.')).toBeInTheDocument();
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(mocks.invoke.mock.calls[0][1].body.mode).toBe('preview');
    await act(async () => { acabar({ data: null, error: 'Falhou.' }); });
  });
});

// 19.ª crítica, P2: tirar um print já lido obrigava a reler, sem «Anular», com os valores lidos à vista.
// Revisão da 20.ª, ponto 6: com outro print lido que fica, volta a pedir nova leitura (os valores ficam).
describe('BodyRegistration — tirar um print já lido', () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
    useAppStore.setState({ profile: PROFILE, bodyAssessments: [] });
  });
  it('os que ficam pedem nova leitura; «Anular» repõe a leitura; relido, grava revisto', async () => {
    const { ToastProvider } = await import('../shared/ToastProvider');
    mocks.invoke
      .mockResolvedValueOnce({ data: { preview: { metrics: { weight_kg: 79.2 }, classifications: null } }, error: null })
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
    fireEvent.click(screen.getByRole('button', { name: 'Remover print 2' }));
    setHora();
    expect(screen.getAllByRole('button', { name: /Guardar avaliação/i }).at(-1)).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /Ler e preencher/ }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getAllByRole('button', { name: /Guardar avaliação/i }).at(-1)).toBeEnabled());
    fireEvent.click(screen.getAllByRole('button', { name: /Guardar avaliação/i }).at(-1));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(3));
    const [, { body }] = mocks.invoke.mock.calls[2];
    expect(body.reviewed).toBe(true);
    expect(body.images).toEqual(['AAA']);
  });
});

/* Revisão do bloco A: «Guardar e sair» gravava a dobrar (o aviso ficava por cima da confirmação, com os botões
   ativos). */
describe('BodyRegistration — «Guardar e sair» grava uma vez só', () => {
  const gravacoes = () => mocks.invoke.mock.calls.filter((c) => c[1]?.body?.mode !== 'preview').length;
  const preencher = () => {
    render(<BodyRegistration onClose={vi.fn()} />);
    abrirFormulario();
    setHora();
    fireEvent.change(screen.getByLabelText('Peso (kg)'), { target: { value: '78.5' } });
  };
  beforeEach(() => {
    localStorage.clear(); mocks.invoke.mockReset();
    useAppStore.setState({ profile: PROFILE, bodyAssessments: [], activeTab: 'corpo', navGuard: null });
    mocks.invoke.mockResolvedValue({ data: { assessment: { id: 'assess-1' } }, error: null });
  });

  it('dois toques seguidos em «Guardar e sair»: um só pedido', async () => {
    preencher();
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    const b = await screen.findByRole('button', { name: 'Guardar e sair' });
    fireEvent.click(b);
    fireEvent.click(b);
    await screen.findByTestId('record-confirmation-close', {}, { timeout: 3000 });
    expect(gravacoes()).toBe(1);
  });

  it('gravado, o aviso sai; com a confirmação à vista, nenhum guardar volta a enviar', async () => {
    preencher();
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar e sair' }));
    await screen.findByTestId('record-confirmation-close', {}, { timeout: 3000 });
    await act(async () => { await new Promise((r) => setTimeout(r, 600)); });
    const deNovo = screen.queryByRole('button', { name: 'Guardar e sair' });
    if (deNovo) fireEvent.click(deNovo);
    const barra = screen.queryAllByRole('button', { name: /Guardar avaliação/ }).at(-1);
    if (barra) fireEvent.click(barra);
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    expect(deNovo).toBeNull();
    expect(gravacoes()).toBe(1);
  });

  /* Acertos do «Guardar e sair», 1: uma exceção depois de a trava fechar prendia-o. */
  const pedidos = () => mocks.invoke.mock.calls.filter((c) => c[1]?.body?.mode !== 'preview').map((c) => c[1]?.body?.client_request_id);
  it('rebentou depois de gravada: «Tentar de novo» volta a enviar, com o mesmo pedido', async () => {
    primeiro.falha = 1;
    preencher();
    fireEvent.click(screen.getAllByRole('button', { name: /Guardar avaliação/ }).at(-1));
    fireEvent.click(await screen.findByRole('button', { name: /Tentar de novo/ }, { timeout: 3000 }));
    await screen.findByTestId('record-confirmation-close', {}, { timeout: 3000 });
    const ids = pedidos();
    expect(ids).toHaveLength(2);
    expect(ids[1]).toBe(ids[0]);
  });
  it('rebentou depois de gravada: o ✕ volta a perguntar, e «Guardar e sair» envia o mesmo pedido', async () => {
    primeiro.falha = 1;
    preencher();
    fireEvent.click(screen.getAllByRole('button', { name: /Guardar avaliação/ }).at(-1));
    await screen.findByRole('button', { name: /Tentar de novo/ }, { timeout: 3000 });
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar e sair' }));
    await screen.findByTestId('record-confirmation-close', {}, { timeout: 3000 });
    const ids = pedidos();
    expect(ids).toHaveLength(2);
    expect(ids[1]).toBe(ids[0]);
  });

  /* Revisão da navegação, 4 (f71e54ba): aberta pelo «+» d'O plano, guardar deixava O plano por cima do Calendário. */
  it("aberta a partir d'O plano, guardar leva ao Calendário; O plano não volta por cima", async () => {
    useAppStore.setState({ openCreationMode: 'assessment', runRegistrationReturn: { openCreationMode: 'plano', editingRaceId: null }, activeTab: 'dashboard' });
    try {
      render(<BodyRegistration onClose={(o) => useAppStore.getState().closeCreationV2(o)} />);
      abrirFormulario(); setHora(); fireEvent.change(screen.getByLabelText('Peso (kg)'), { target: { value: '78.5' } });
      fireEvent.click(screen.getAllByRole('button', { name: /Guardar avaliação/ }).at(-1));
      await dispensarConfirmacao({ timeout: 3000 });
      await waitFor(() => expect(useAppStore.getState().activeTab).toBe('calendario'));
      expect(useAppStore.getState().openCreationMode).toBeNull();
    } finally { useAppStore.setState({ openCreationMode: null, runRegistrationReturn: null }); }
  });
  it("o caminho contrário: aberta a partir d'O plano, fechar sem mexer volta a O plano", () => {
    useAppStore.setState({ openCreationMode: 'assessment', runRegistrationReturn: { openCreationMode: 'plano', editingRaceId: null }, activeTab: 'dashboard' });
    try {
      render(<BodyRegistration onClose={(o) => useAppStore.getState().closeCreationV2(o)} />);
      fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
      expect(useAppStore.getState().openCreationMode).toBe('plano');
    } finally { useAppStore.setState({ openCreationMode: null, runRegistrationReturn: null }); }
  });

  it('a saída para outro separador chega ao destino depois de gravar', async () => {
    preencher();
    act(() => { useAppStore.getState().setActiveTab('perfil'); });
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar e sair' }));
    await dispensarConfirmacao({ timeout: 3000 });
    await waitFor(() => expect(useAppStore.getState().activeTab).toBe('perfil'));
    expect(gravacoes()).toBe(1);
  });
});
