import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor, within } from '@testing-library/react';
import { useAppStore } from '../../store';
import { setDesignV2 } from '../../utils/designV2';
import { ToastProvider } from './ToastProvider';
import CreatedRecordModal from './CreatedRecordModal';

/* A análise ao guardar (pedido do Rui, 2026-12-24): com `analysis`, a folha é a confirmação. O visto e o
   título de sempre, a análise inteira, o cartão fechado com «Ver tudo» e sem a repetir, e «Fechar». */

vi.mock('../../lib/supabase', () => {
  const chain = { select: () => chain, eq: () => chain, order: () => chain, limit: () => Promise.resolve({ data: [], error: null }), single: () => Promise.resolve({ data: null, error: null }), maybeSingle: () => Promise.resolve({ data: null, error: null }), then: (r) => Promise.resolve({ data: [], error: null }).then(r) };
  return {
    supabase: { from: () => chain, storage: { from: () => ({ createSignedUrls: () => Promise.resolve({ data: [], error: null }) }) } },
    invokeEdgeFunctionWithTimeout: () => Promise.resolve({ data: null, error: null }),
  };
});

const DIA = '2026-12-24';
const ANALISE = {
  gym: '**O esforço**\nAcabaste com esforço 7 em 10, dentro do que o plano pedia para hoje.',
  run: '**O ritmo**\nFizeste 8 km a 5:42/km, no ritmo certo para uma corrida contínua.',
  meal: 'Bom almoço para depois do treino: 38 g de proteína.',
  body: '**O peso**\nEstás com 78,4 kg, menos 600 g do que há duas semanas.',
};
const REGISTO = {
  gym: { label: 'Treino registado', record: { id: 'g1', date: DIA, start_time: '18:30', name: 'Pernas e core', kind: 'forca', categories: ['pernas'], coach_notes: ANALISE.gym, workout_sets: [] } },
  run: { label: 'Corrida registada', record: { id: 'r1', date: DIA, kind: 'treino', training_type: 'continuo', distance_km: 8, duration_seconds: 2736, details: {}, coach_notes: ANALISE.run } },
  meal: { label: 'Refeição registada', record: { id: 'm1', date: DIA, meal_time: '13:10', meal_type: 'almoco', calories: 640, protein_g: 38, coach_notes: ANALISE.meal, meal_items: [] } },
  body: { label: 'Avaliação registada', record: { id: 'b1', date: DIA, assessment_time: '07:20', weight_kg: 78.4, body_fat_pct: 17.2, ai_summary: ANALISE.body } },
};

const abrir = (type, extra = {}) => {
  const { label, record } = REGISTO[type];
  act(() => useAppStore.setState({ newlyCreatedRecord: { type, record, analysis: true, label, ...extra } }));
  return render(<ToastProvider><CreatedRecordModal /></ToastProvider>);
};

beforeEach(() => {
  act(() => setDesignV2(true));
  useAppStore.setState({ profile: { id: 'user-1' }, newlyCreatedRecord: null, recordSaved: false });
});
afterEach(() => {
  act(() => setDesignV2(false));
  useAppStore.setState({ newlyCreatedRecord: null, recordSaved: false });
});

describe('a análise ao guardar, nos quatro registos', () => {
  it.each(['gym', 'run', 'meal', 'body'])('%s: o visto e o título de sempre, a análise inteira, o cartão fechado sem a repetir, «Fechar»', async (type) => {
    abrir(type);
    const folha = screen.getByRole('dialog', { name: REGISTO[type].label });
    expect(within(folha).getByTestId('created-record-analysis-title')).toHaveTextContent(REGISTO[type].label);
    // A análise inteira (as primeiras palavras do texto, sem os títulos em negrito).
    const linha = within(folha).getByTestId('created-record-analysis');
    expect(linha.textContent).toContain(ANALISE[type].split('\n').at(-1).slice(0, 30));
    // Só uma vez: o cartão por baixo não a repete, e vem fechado com «Ver tudo».
    expect(within(folha).getAllByText((_, el) => el?.children.length === 0 && el.textContent.includes(ANALISE[type].split('\n').at(-1).slice(0, 30)))).toHaveLength(1);
    const verTudo = within(folha).getByRole('button', { name: /^Ver tudo/ });
    fireEvent.click(verTudo);
    expect(within(folha).getByRole('button', { name: /^Ver menos/ })).toBeInTheDocument();
    expect(within(folha).getAllByText((_, el) => el?.children.length === 0 && el.textContent.includes(ANALISE[type].split('\n').at(-1).slice(0, 30)))).toHaveLength(1);
    expect(within(folha).getByTestId('created-record-close')).toHaveTextContent('Fechar');
    // Sem perguntas nem intervenção, a folha fica: não fecha sozinha.
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(useAppStore.getState().newlyCreatedRecord).not.toBeNull();
    expect(screen.getByRole('dialog', { name: REGISTO[type].label })).toBeInTheDocument();
  });

  it('não fecha sozinha: passados 4 s, continua aberta', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      abrir('gym');
      await act(async () => { vi.advanceTimersByTime(4000); });
      expect(screen.getByRole('dialog', { name: 'Treino registado' })).toBeInTheDocument();
    } finally { vi.useRealTimers(); }
  });

  it('«Fechar» e Escape fecham; com ela aberta o registo conta como gravado (recordSaved), e fechada deixa de contar', async () => {
    const { unmount } = abrir('run');
    expect(useAppStore.getState().recordSaved).toBe(true);
    fireEvent.click(screen.getByTestId('created-record-close'));
    expect(useAppStore.getState().newlyCreatedRecord).toBeNull();
    expect(useAppStore.getState().recordSaved).toBe(false);
    unmount();
    abrir('meal');
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(useAppStore.getState().newlyCreatedRecord).toBeNull());
  });

  it('o foco entra na folha ao abrir', async () => {
    abrir('body');
    const folha = screen.getByRole('dialog', { name: 'Avaliação registada' });
    await waitFor(() => expect(folha.contains(document.activeElement)).toBe(true));
  });

  it('o que a folha já mostrava fica, abaixo da análise: a despensa e a intervenção; «Fechar» no rodapé, «Eliminar» no fim do que rola', () => {
    abrir('meal', { pantryAdded: ['Iogurte grego'], record: { ...REGISTO.meal.record, intervention_needed: true, coach_intervention_reason: 'Falta proteína.' } });
    const folha = screen.getByRole('dialog', { name: 'Refeição registada' });
    const analise = within(folha).getByTestId('created-record-analysis');
    const despensa = within(folha).getByTestId('pantry-added');
    expect(analise.compareDocumentPosition(despensa) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const fechar = within(folha).getByTestId('created-record-close');
    const eliminar = within(folha).getByRole('button', { name: 'Eliminar' });
    // «Fechar» no rodapé fixo; «Eliminar» discreto no fim do que rola (revisão da análise ao guardar, 2).
    expect(within(folha).getByTestId('premium-modal-footer').contains(fechar)).toBe(true);
    expect(folha.querySelector('.data-form').contains(eliminar)).toBe(true);
  });

  it('o caminho contrário: sem `analysis` (sem análise, ou uma edição sem a Carol), nada muda: a folha não abre', async () => {
    act(() => useAppStore.setState({ newlyCreatedRecord: { type: 'gym', record: REGISTO.gym.record } }));
    render(<ToastProvider><CreatedRecordModal /></ToastProvider>);
    expect(screen.queryByTestId('created-record-analysis')).toBeNull();
    await waitFor(() => expect(useAppStore.getState().newlyCreatedRecord).toBeNull());
    expect(useAppStore.getState().recordSaved).toBe(false);
  });

  it('com `analysis` mas sem texto de análise (falhou), a folha não abre', async () => {
    abrir('body', { record: { ...REGISTO.body.record, ai_summary: null } });
    expect(screen.queryByTestId('created-record-analysis')).toBeNull();
    await waitFor(() => expect(useAppStore.getState().newlyCreatedRecord).toBeNull());
  });
});

/* Revisão da análise ao guardar (52a8f006): 1) voltar a subir no texto com o dedo não fecha a folha; 2) «Fechar» fixo
   em baixo, fora do que rola, e «Guardar como refeição» e «Eliminar» no fim do que rola; 3) a margem do cabeçalho;
   6) a área segura no rodapé fixo (o pb-safe não existia em nenhum CSS). */
describe('a folha da análise: o arrasto, o «Fechar» fixo, as margens', () => {
  const toque = (el, tipo, y) => fireEvent[tipo](el, { touches: [{ clientY: y }] });

  it('a ler a meio da análise, puxar para baixo até ao topo do texto não fecha a folha', async () => {
    abrir('gym');
    const folha = screen.getByRole('dialog', { name: REGISTO.gym.label });
    const corpo = folha.querySelector('.data-form');
    let topo = 300;
    Object.defineProperty(corpo, 'scrollTop', { configurable: true, get: () => topo });
    toque(folha, 'touchStart', 100);
    // O dedo desce 250 px: o texto rola até ao topo, e só os últimos 20 px puxam a folha.
    toque(folha, 'touchMove', 200); topo = 150;
    toque(folha, 'touchMove', 330); topo = 0;
    toque(folha, 'touchMove', 350);
    toque(folha, 'touchEnd', 350);
    await act(async () => { await new Promise((r) => setTimeout(r, 450)); });
    expect(useAppStore.getState().newlyCreatedRecord).not.toBeNull();
  });

  /* Revisão da análise ao guardar (bloqueava): um só gesto que começa a meio do texto e passa o topo mais de 60 px
     fechava a folha. Esse toque nunca arrasta. */
  it('um só gesto que começa a meio do texto e passa o topo 200 px não fecha a folha', async () => {
    abrir('gym');
    const folha = screen.getByRole('dialog', { name: REGISTO.gym.label });
    const corpo = folha.querySelector('.data-form');
    let topo = 300;
    Object.defineProperty(corpo, 'scrollTop', { configurable: true, get: () => topo });
    const alvo = corpo.firstElementChild || corpo;
    toque(alvo, 'touchStart', 100);
    toque(alvo, 'touchMove', 150); topo = 0;
    toque(alvo, 'touchMove', 250);
    toque(alvo, 'touchMove', 450);
    toque(alvo, 'touchEnd', 450);
    await act(async () => { await new Promise((r) => setTimeout(r, 450)); });
    expect(useAppStore.getState().newlyCreatedRecord).not.toBeNull();
  });

  it('o caminho contrário: com o texto já no topo, o toque dentro dele arrasta e fecha', async () => {
    abrir('gym');
    const folha = screen.getByRole('dialog', { name: REGISTO.gym.label });
    const corpo = folha.querySelector('.data-form');
    const alvo = corpo.firstElementChild || corpo;
    toque(alvo, 'touchStart', 100);
    toque(alvo, 'touchMove', 200);
    toque(alvo, 'touchEnd', 200);
    await waitFor(() => expect(useAppStore.getState().newlyCreatedRecord).toBeNull());
  });

  it('o caminho contrário: com o texto no topo, puxar 100 px fecha', async () => {
    abrir('gym');
    const folha = screen.getByRole('dialog', { name: REGISTO.gym.label });
    toque(folha, 'touchStart', 100);
    toque(folha, 'touchMove', 200);
    toque(folha, 'touchEnd', 200);
    await waitFor(() => expect(useAppStore.getState().newlyCreatedRecord).toBeNull());
  });

  it('«Fechar» fica no rodapé fixo, fora do que rola; «Guardar como refeição» e «Eliminar» no fim do que rola', () => {
    abrir('meal');
    const folha = screen.getByRole('dialog', { name: REGISTO.meal.label });
    const rodape = within(folha).getByTestId('premium-modal-footer');
    const corpo = folha.querySelector('.data-form');
    expect(within(rodape).getByTestId('created-record-close')).toHaveTextContent('Fechar');
    expect(corpo.contains(within(folha).getByTestId('created-record-close'))).toBe(false);
    expect(within(corpo).getByRole('button', { name: 'Eliminar' })).toBeInTheDocument();
    expect(within(rodape).queryByRole('button', { name: 'Eliminar' })).toBeNull();
    // A área segura vai no rodapé (v2-pm-foot), não no fundo da folha.
    expect(rodape).toHaveClass('v2-pm-foot');
    expect(folha).not.toHaveClass('v2-pm-safe');
    expect(folha.className).not.toMatch(/pb-safe/);
  });

  it('o conteúdo tem a margem do cabeçalho (px-5), e não 4 px', () => {
    abrir('run');
    const folha = screen.getByRole('dialog', { name: REGISTO.run.label });
    const linha = within(folha).getByTestId('created-record-analysis');
    const caixa = linha.closest('.space-y-5');
    expect(caixa).toHaveClass('px-5');
    expect(caixa).not.toHaveClass('px-1');
  });
});

/* Revisão do 52a8f006, 4: a corrida com métricas em falta leva «Juntar mais dados» na folha, discreto; o toque reabre
   a corrida no registo, em edição, com a folha das métricas em falta. */
describe('a folha da análise: «Juntar mais dados» da corrida', () => {
  afterEach(() => useAppStore.setState({ runMoreData: null, editingRunId: null, openCreationMode: null, runRegistrationReturn: null }));

  it('na corrida com métricas em falta: o toque fecha a folha e pede a corrida em edição, com o que falta', () => {
    abrir('run', { more: { missing: ['avg_heart_rate_bpm'] } });
    const folha = screen.getByRole('dialog', { name: REGISTO.run.label });
    const mais = within(folha.querySelector('.data-form')).getByRole('button', { name: 'Juntar mais dados' });
    expect(mais).toHaveClass('v2-link');
    fireEvent.click(mais);
    const st = useAppStore.getState();
    expect(st.newlyCreatedRecord).toBeNull();
    expect(st).toMatchObject({ editingRunId: 'r1', openCreationMode: 'run', runMoreData: { runId: 'r1', missing: ['avg_heart_rate_bpm'] } });
  });

  it('o caminho contrário: sem métricas em falta, não há «Juntar mais dados»', () => {
    abrir('run');
    expect(screen.queryByRole('button', { name: 'Juntar mais dados' })).toBeNull();
  });
});
