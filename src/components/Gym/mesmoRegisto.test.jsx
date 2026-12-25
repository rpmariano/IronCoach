import React from 'react';
import { render as rtlRender, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi, onTestFinished } from 'vitest';
import { useAppStore } from '../../store';
import GymRegistration from './GymRegistration';
import { todayISO } from '../../lib/utils';
import { dispensarConfirmacao } from '../../test/recordConfirmation';
import { setDesignV2 } from '../../utils/designV2';

// O momento do primeiro registo (3 s de leitura) testa-se em utils/firstRecord
// e em RecordConfirmation; aqui o registo de todos os dias sai como sempre.
/* Acertos do «Guardar e sair», 1: `primeiro.falha` faz o fecho rebentar depois de gravado, uma vez por unidade. */
const primeiro = vi.hoisted(() => ({ falha: 0 }));
vi.mock('../../utils/firstRecord', () => ({ firstRecordMoment: () => { if (primeiro.falha > 0) { primeiro.falha -= 1; throw new Error('rebentou depois de gravar'); } return null; } }));

// analyze-gym é a única coisa que estes testes exercitam de facto — tanto
// a foto como o manual gravam a sessão e geram o comentário do Coach numa só
// chamada à Edge Function. Editar passa pelo Gemini quando os dados
// analíticos mudam (séries, métricas, categorias, tipo ou observações);
// mudar só a data/nome é update direto de workout_sessions.
// `updates`/`updatePlanItem`: o store's completePlanItem escreve em
// coach_plan_items (Regista sem vir do botão "Registar sessão" — pedido
// 2026-09-14) — mesmo padrão de rastreio do RunRegistration.test.jsx.
const mocks = vi.hoisted(() => ({ locker: [], invoke: vi.fn(), updateSession: vi.fn(), deleteSets: vi.fn(), insertSets: vi.fn(), updates: [], updatePlanItem: vi.fn() }));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: (table) => {
      if (table === 'workout_sessions') {
        return { update: (payload) => ({ eq: (col, val) => mocks.updateSession(payload, val) }) };
      }
      if (table === 'workout_session_sets') {
        return {
          delete: () => ({ eq: (col, val) => mocks.deleteSets(val) }),
          insert: (rows) => mocks.insertSets(rows),
        };
      }
      if (table === 'athlete_exercises') {
        const chain = { select: () => chain, eq: () => chain, order: () => chain, limit: () => Promise.resolve({ data: mocks.locker || [], error: null }) };
        return chain;
      }
      if (table === 'coach_plan_items') {
        return { update: (payload) => ({ eq: (col, val) => { mocks.updates.push({ table, payload, id: val }); return mocks.updatePlanItem(payload, val); } }) };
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

/* #120: um treino novo começa só pelos prints (o passo do print). Estes testes são do formulário
   inteiro: abrem-no logo com «Preencher à mão» (quando o botão está lá; com um rascunho, a editar
   ou com o plano, o formulário já vem aberto). Os testes do passo do print estão em
   GymRegistration.v2.test.jsx. */
const render = (...args) => {
  const r = rtlRender(...args);
  const manual = screen.queryByRole('button', { name: 'Preencher à mão' });
  if (manual) fireEvent.click(manual);
  return r;
};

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
const selectPhoto = async ({ ler = true } = {}) => {
  const input = document.querySelector('input[type="file"]');
  const file = new File(['conteudo'], 'treino.jpg', { type: 'image/jpeg' });
  await fireEvent.change(input, { target: { files: [file] } });
  await screen.findByAltText('Print 1');
  if (ler) await passarLeitura();
};

// Ao gravar com séries do plano por confirmar aparece um aviso (revisão
// pré-deploy, N2): nos testes que não são sobre ele, grava-se só o confirmado.
// Um treino sem nada dentro já não segue para o servidor (8.ª crítica): o mínimo é uma métrica.
const escreverDuracao = (value = '45') =>
  fireEvent.change(document.getElementById('gr-duracao-ex-43m'), { target: { value } });
const gravarSoConfirmadasSeHouver = () => {
  const b = screen.queryByRole('button', { name: 'Guardar só as confirmadas' });
  if (b) fireEvent.click(b);
  gravarAssimSeHouver();
};
// #105: com exercícios por terminar, gravar pergunta primeiro.
const gravarAssimSeHouver = () => {
  const b = screen.queryByRole('button', { name: 'Guardar assim' });
  if (b) fireEvent.click(b);
};


/* Revisão do bloco A, 1 (bloqueava): a 1.ª tentativa grava, a resposta perde-se, ele fecha e reabre o registo
   (ou recarrega). O rascunho volta com o id antigo; ele escreve outro registo e guarda. O reenvio
   substituía o primeiro. Agora pergunta «É o mesmo registo?». */
const __rede = { data: null, error: 'Failed to send a request to the Edge Function', isNetwork: true, status: null };
const __replayed = { data: { session: { id: 's1', date: '2026-12-20' }, sets: [{ id: 1 }], replayed: true }, error: null };
const __gravado = { data: { session: { id: 's1', date: '2026-12-24' }, sets: [{ id: 2 }] }, error: null };
const __guardar = () => screen.getAllByRole('button', { name: /Guardar treino/i }).at(-1);
const __montar = () => render(<GymRegistration onClose={vi.fn()} />);
const __clicarGuardar = async () => {
  fireEvent.click(__guardar());
  gravarAssimSeHouver();
};

async function __reabrirComTentativaGravada() {
  mocks.invoke.mockResolvedValueOnce(__rede);
  const r1 = __montar();
  fireEvent.click(screen.getByRole('button', { name: /Adicionar exercício/ }));
  fireEvent.change(screen.getByPlaceholderText('Nome do exercício'), { target: { value: 'Prensa' } });
  fireEvent.change(screen.getByLabelText(/^Repetições da série 1,/), { target: { value: '10' } });
  await __clicarGuardar();
  await waitFor(() => expect(mocks.invoke).toHaveBeenCalled());
  // O rascunho grava-se ao fim de 600 ms.
  await act(async () => { await new Promise((r) => setTimeout(r, 750)); });
  r1.unmount();
  __montar();
  await waitFor(() => expect(screen.getByLabelText(/^Repetições da série 1,/)).toHaveValue('10'));
  fireEvent.change(screen.getByLabelText(/^Repetições da série 1,/), { target: { value: '12' } });
  const enviados = mocks.invoke.mock.calls.filter((c) => c[1]?.body?.client_request_id);
  return { id: enviados[0][1].body.client_request_id, antes: mocks.invoke.mock.calls.length };
}

describe('revisão do bloco A, 1: «É o mesmo registo?» (ginásio)', () => {
  beforeEach(() => { localStorage.clear(); mocks.invoke.mockReset(); useAppStore.setState({ profile: PROFILE, gymSessions: [], exerciseLocker: [], planItemPrefill: null }); });

  it('«Corrigir esse»: a pergunta diz o que ficou guardado, e reenvia por cima', async () => {
    const { id, antes } = await __reabrirComTentativaGravada();
    mocks.invoke.mockResolvedValueOnce(__replayed).mockResolvedValueOnce(__gravado);
    await __clicarGuardar();
    const q = await screen.findByTestId('same-record-question', {}, { timeout: 4000 });
    expect(screen.getByText('É o mesmo registo?')).toBeInTheDocument();
    expect(q).toHaveTextContent('A primeira tentativa ficou guardada: treino de ginásio, 20 de dezembro.');
    fireEvent.click(within(q).getByRole('button', { name: 'Corrigir esse' }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(antes + 2));
    expect(mocks.invoke.mock.calls[antes + 1][1].body).toMatchObject({ client_request_id: id, resend: true, session_id: 's1' });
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
    expect(b.session_id).toBeUndefined();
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
    expect(screen.getByLabelText(/^Repetições da série 1,/)).toHaveValue('12');
    expect(Object.keys(localStorage).some((k) => k.endsWith(':pedido'))).toBe(true);
  });
});

/* Revisão de 58a521d7 (bloqueava): os casos em que o registo anterior ainda era substituído sem pergunta. */
describe('revisão de 58a521d7: sem pergunta, nunca substitui (ginásio)', () => {
  beforeEach(() => { localStorage.clear(); mocks.invoke.mockReset(); mocks.updates.length = 0; useAppStore.setState({ profile: PROFILE, gymSessions: [], exerciseLocker: [], planItemPrefill: null, coachPlans: [], coachPlanItems: [] }); });

  it('1. com print, a meio da análise, «Sair sem guardar» fica bloqueado', async () => {
    __montar();
    await selectPhoto();
    escreverDuracao();
    let solta;
    mocks.invoke.mockImplementationOnce(() => new Promise((r) => { solta = r; }));
    await __clicarGuardar();
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalled());
    fireEvent.click(screen.getAllByRole('button', { name: 'Fechar' })[0]);
    expect(await screen.findByRole('button', { name: 'Sair sem guardar' })).toBeDisabled();
    await act(async () => { solta(__rede); });
  });

  it('sair do ecrã com a pergunta aberta: nada mais se envia', async () => {
    mocks.invoke.mockResolvedValueOnce(__rede);
    const r1 = __montar();
    fireEvent.click(screen.getByRole('button', { name: /Adicionar exercício/ }));
    fireEvent.change(screen.getByPlaceholderText('Nome do exercício'), { target: { value: 'Prensa' } });
    fireEvent.change(screen.getByLabelText(/^Repetições da série 1,/), { target: { value: '10' } });
    await __clicarGuardar();
    await act(async () => { await new Promise((r) => setTimeout(r, 750)); });
    r1.unmount();
    const r2 = __montar();
    await waitFor(() => expect(screen.getByLabelText(/^Repetições da série 1,/)).toHaveValue('10'));
    fireEvent.change(screen.getByLabelText(/^Repetições da série 1,/), { target: { value: '12' } });
    const antes = mocks.invoke.mock.calls.length;
    mocks.invoke.mockResolvedValueOnce(__replayed).mockResolvedValue(__gravado);
    await __clicarGuardar();
    await screen.findByTestId('same-record-question', {}, { timeout: 4000 });
    r2.unmount();
    await act(async () => { await new Promise((r) => setTimeout(r, 200)); });
    expect(mocks.invoke).toHaveBeenCalledTimes(antes + 1);
  });

  it('4. «Guardar e sair» e fechar a pergunta: o aviso de saída fecha-se também', async () => {
    await __reabrirComTentativaGravada();
    mocks.invoke.mockResolvedValueOnce(__replayed);
    fireEvent.click(screen.getAllByRole('button', { name: 'Fechar' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar e sair' }));
    gravarAssimSeHouver();
    await screen.findByTestId('same-record-question', {}, { timeout: 4000 });
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('same-record-question')).toBeNull());
    // O aviso fecha com a animação (400 ms).
    await act(async () => { await new Promise((r) => setTimeout(r, 600)); });
    expect(screen.queryByRole('button', { name: 'Sair sem guardar' })).toBeNull();
  });

  for (const [escolha, livre] of [['Guardar à parte', true], ['Corrigir esse', false]]) {
    it(`5. «${escolha}»: o treino do plano liga-se ${livre ? 'só se estiver livre' : 'como antes'}`, async () => {
      const completePlanItem = vi.fn().mockResolvedValue(true);
      useAppStore.setState({ completePlanItem, coachPlans: [{ id: 'p1', status: 'aceite' }], coachPlanItems: [{ id: 'i1', plan_id: 'p1', kind: 'ginasio', planned_date: todayISO(), status: 'pendente' }] });
      await __reabrirComTentativaGravada();
      mocks.invoke.mockResolvedValueOnce(__replayed).mockResolvedValueOnce(__gravado);
      await __clicarGuardar();
      fireEvent.click(within(await screen.findByTestId('same-record-question', {}, { timeout: 4000 })).getByRole('button', { name: escolha }));
      await waitFor(() => expect(completePlanItem).toHaveBeenCalled());
      expect(completePlanItem.mock.calls[0][1]).toMatchObject({ onlyIfFree: livre });
    });
  }
});

/* Revisão do bloco A: «Guardar e sair» gravava a dobrar. Depois de gravar, o aviso «Tens alterações por guardar»
   ficava por cima de «Treino registado», com os botões ativos, e outro toque mandava um pedido com id novo. */
describe('ginásio: «Guardar e sair» grava uma vez só', () => {
  const gravacoes = () => mocks.invoke.mock.calls.filter((c) => c[1]?.body?.client_request_id && c[1]?.body?.mode !== 'preview').length;
  const preencher = () => {
    __montar();
    fireEvent.click(screen.getByRole('button', { name: /Adicionar exercício/ }));
    fireEvent.change(screen.getByPlaceholderText('Nome do exercício'), { target: { value: 'Prensa' } });
    fireEvent.change(screen.getByLabelText(/^Repetições da série 1,/), { target: { value: '10' } });
  };
  beforeEach(() => { localStorage.clear(); mocks.invoke.mockReset(); useAppStore.setState({ profile: PROFILE, gymSessions: [], activeTab: 'ginasio', navGuard: null }); });

  it('dois toques seguidos em «Guardar e sair»: um só pedido', async () => {
    mocks.invoke.mockResolvedValue(__gravado);
    preencher();
    fireEvent.click(screen.getAllByRole('button', { name: 'Fechar' })[0]);
    const b = await screen.findByRole('button', { name: 'Guardar e sair' });
    fireEvent.click(b);
    fireEvent.click(b);
    gravarAssimSeHouver();
    await screen.findByTestId('record-confirmation-close', {}, { timeout: 3000 });
    expect(gravacoes()).toBe(1);
  });

  it('gravado, o aviso sai; com a confirmação à vista, nenhum guardar volta a enviar', async () => {
    mocks.invoke.mockResolvedValue(__gravado);
    preencher();
    fireEvent.click(screen.getAllByRole('button', { name: 'Fechar' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar e sair' }));
    gravarAssimSeHouver();
    await screen.findByTestId('record-confirmation-close', {}, { timeout: 3000 });
    await act(async () => { await new Promise((r) => setTimeout(r, 600)); });
    const deNovo = screen.queryByRole('button', { name: 'Guardar e sair' });
    if (deNovo) fireEvent.click(deNovo);
    fireEvent.click(__guardar());
    gravarAssimSeHouver();
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    expect(deNovo).toBeNull();
    expect(gravacoes()).toBe(1);
  });

  /* Acertos do «Guardar e sair», 1: uma exceção depois de a trava fechar prendia-o. */
  const pedidos = () => mocks.invoke.mock.calls.filter((c) => c[1]?.body?.client_request_id && c[1]?.body?.mode !== 'preview').map((c) => c[1].body.client_request_id);
  it('rebentou depois de gravado: «Tentar de novo» volta a enviar, com o mesmo pedido', async () => {
    mocks.invoke.mockResolvedValue(__gravado);
    primeiro.falha = 1;
    preencher();
    fireEvent.click(__guardar());
    gravarAssimSeHouver();
    fireEvent.click(await screen.findByRole('button', { name: /Tentar (de novo|outra vez)/ }, { timeout: 3000 }));
    gravarAssimSeHouver();
    await screen.findByTestId('record-confirmation-close', {}, { timeout: 3000 });
    const ids = pedidos();
    expect(ids).toHaveLength(2);
    expect(ids[1]).toBe(ids[0]);
  });
  it('rebentou depois de gravado: o ✕ volta a perguntar, e «Guardar e sair» envia o mesmo pedido', async () => {
    mocks.invoke.mockResolvedValue(__gravado);
    primeiro.falha = 1;
    preencher();
    fireEvent.click(__guardar());
    gravarAssimSeHouver();
    await screen.findByRole('button', { name: /Tentar (de novo|outra vez)/ }, { timeout: 3000 });
    fireEvent.click(screen.getAllByRole('button', { name: 'Fechar' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar e sair' }));
    gravarAssimSeHouver();
    await screen.findByTestId('record-confirmation-close', {}, { timeout: 3000 });
    const ids = pedidos();
    expect(ids).toHaveLength(2);
    expect(ids[1]).toBe(ids[0]);
  });

  it('a saída para outro separador chega ao destino depois de gravar', async () => {
    mocks.invoke.mockResolvedValue(__gravado);
    preencher();
    act(() => { useAppStore.getState().setActiveTab('perfil'); });
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar e sair' }));
    gravarAssimSeHouver();
    await dispensarConfirmacao({ timeout: 3000 });
    await waitFor(() => expect(useAppStore.getState().activeTab).toBe('perfil'));
    expect(gravacoes()).toBe(1);
  });
});

/* A análise ao guardar (pedido do Rui, 2026-12-24): com a análise da Carol, a folha dela é a confirmação (sem o
   visto de 3 s) e abre no Calendário; sem análise, ou a caminho de outro separador, a confirmação de hoje. */
describe('ginásio: a análise ao guardar', () => {
  const comAnalise = (session) => ({ data: { session: { id: 's1', date: '2026-12-24', ...session }, sets: [{ id: 2 }] }, error: null });
  const preencher = () => {
    __montar();
    fireEvent.click(screen.getByRole('button', { name: /Adicionar exercício/ }));
    fireEvent.change(screen.getByPlaceholderText('Nome do exercício'), { target: { value: 'Prensa' } });
    fireEvent.change(screen.getByLabelText(/^Repetições da série 1,/), { target: { value: '10' } });
  };
  beforeEach(() => {
    localStorage.clear();
    act(() => setDesignV2(true));
    mocks.invoke.mockReset();
    useAppStore.setState({ profile: PROFILE, gymSessions: [], exerciseLocker: [], planItemPrefill: null, activeTab: 'ginasio', navGuard: null, newlyCreatedRecord: null, openCreationMode: 'workout' });
  });
  afterEach(() => { act(() => setDesignV2(false)); useAppStore.setState({ newlyCreatedRecord: null, openCreationMode: null }); });

  it('com análise: sem o visto, e a folha leva a análise e o título de sempre ao Calendário', async () => {
    mocks.invoke.mockResolvedValue(comAnalise({ coach_notes: 'Boa série na prensa.' }));
    preencher();
    await __clicarGuardar();
    await waitFor(() => expect(useAppStore.getState().activeTab).toBe('calendario'));
    expect(screen.queryByTestId('record-confirmation-close')).toBeNull();
    expect(useAppStore.getState().newlyCreatedRecord).toMatchObject({ type: 'gym', analysis: true, label: 'Treino registado', record: { id: 's1', coach_notes: 'Boa série na prensa.' } });
  });

  it('sem análise (falhou): a confirmação de hoje, e a folha não leva análise', async () => {
    mocks.invoke.mockResolvedValue(comAnalise({ coach_notes: null }));
    preencher();
    await __clicarGuardar();
    await screen.findByTestId('record-confirmation-close', {}, { timeout: 3000 });
    await dispensarConfirmacao();
    await waitFor(() => expect(useAppStore.getState().activeTab).toBe('calendario'));
    expect(useAppStore.getState().newlyCreatedRecord?.analysis).toBeUndefined();
  });

  it('«Guardar e sair» a caminho de outro separador: respeita o destino, com a confirmação de hoje e sem a folha', async () => {
    mocks.invoke.mockResolvedValue(comAnalise({ coach_notes: 'Boa série na prensa.' }));
    preencher();
    act(() => { useAppStore.getState().setActiveTab('perfil'); });
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar e sair' }));
    gravarAssimSeHouver();
    await screen.findByTestId('record-confirmation-close', {}, { timeout: 3000 });
    await dispensarConfirmacao();
    await waitFor(() => expect(useAppStore.getState().activeTab).toBe('perfil'));
    expect(useAppStore.getState().newlyCreatedRecord).toBeNull();
  });

  it('«É o mesmo registo?» → «Corrigir esse»: a análise mostrada é a do registo que ficou gravado', async () => {
    const { antes } = await __reabrirComTentativaGravada();
    mocks.invoke.mockResolvedValueOnce({ ...__replayed, data: { ...__replayed.data, session: { ...__replayed.data.session, coach_notes: 'A análise antiga.' } } })
      .mockResolvedValueOnce(comAnalise({ coach_notes: 'A análise do corrigido.' }));
    await __clicarGuardar();
    fireEvent.click(within(await screen.findByTestId('same-record-question', {}, { timeout: 4000 })).getByRole('button', { name: 'Corrigir esse' }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(antes + 2));
    await waitFor(() => expect(useAppStore.getState().newlyCreatedRecord?.record?.coach_notes).toBe('A análise do corrigido.'));
    expect(useAppStore.getState().newlyCreatedRecord.analysis).toBe(true);
  });
});

/* Revisão de 013845cc: o formulário que fica vazio a meio, depois de uma tentativa sem resposta certa, pergunta
   «É o mesmo registo?» no reenvio, também sem recarregar. Só quando ficou mesmo vazio. */
describe('ginásio: esvaziar a meio depois de uma tentativa sem resposta', () => {
  const espera = (ms) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
  const guardarDeNovo = () => { fireEvent.click(screen.getAllByRole('button', { name: /Guardar treino|Tentar de novo/i }).at(-1)); gravarAssimSeHouver(); };
  const rascunho = () => Object.keys(localStorage).some((k) => /treino-rascunho/.test(k) && !k.endsWith(':pedido'));
  beforeEach(() => { localStorage.clear(); mocks.invoke.mockReset(); useAppStore.setState({ profile: PROFILE, gymSessions: [] }); });

  it.each([['sem recarregar', false], ['a recarregar depois de esvaziar', true]])('%s: guardar, resposta perdida, esvaziar, preencher outra vez e guardar pergunta', async (_n, recarregar) => {
    mocks.invoke.mockResolvedValueOnce(__rede);
    const r1 = __montar();
    escreverDuracao('45');
    await __clicarGuardar();
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    await espera(750);
    escreverDuracao('');
    await espera(50);
    expect(rascunho()).toBe(false);
    expect(Object.keys(localStorage).some((k) => k.endsWith(':pedido'))).toBe(true);
    if (recarregar) { r1.unmount(); __montar(); }
    escreverDuracao('50');
    await espera(750);
    mocks.invoke.mockResolvedValueOnce(__replayed);
    guardarDeNovo();
    expect(await screen.findByTestId('same-record-question', {}, { timeout: 4000 })).toHaveTextContent('A primeira tentativa ficou guardada');
  });

  it('o contrário: corrigir sem esvaziar reenvia sem perguntar', async () => {
    mocks.invoke.mockResolvedValueOnce(__rede);
    __montar();
    escreverDuracao('45');
    await __clicarGuardar();
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1));
    escreverDuracao('50');
    await espera(750);
    mocks.invoke.mockResolvedValueOnce(__replayed).mockResolvedValueOnce(__gravado);
    guardarDeNovo();
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(3), { timeout: 4000 });
    expect(screen.queryByTestId('same-record-question')).toBeNull();
    expect(mocks.invoke.mock.calls[2][1].body).toMatchObject({ resend: true });
  });

  it('um rascunho reposto depois de recarregar, esvaziado, apaga-se', async () => {
    const r1 = __montar();
    escreverDuracao('45');
    await espera(750);
    expect(rascunho()).toBe(true);
    r1.unmount();
    __montar();
    await waitFor(() => expect(document.getElementById('gr-duracao-ex-43m')).toHaveValue('45'));
    escreverDuracao('');
    await espera(750);
    expect(rascunho()).toBe(false);
  });
});
