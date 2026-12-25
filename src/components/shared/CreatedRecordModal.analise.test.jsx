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

  it('o que a folha já mostrava fica, abaixo da análise: a despensa e a intervenção; «Eliminar» por baixo de «Fechar»', () => {
    abrir('meal', { pantryAdded: ['Iogurte grego'], record: { ...REGISTO.meal.record, intervention_needed: true, coach_intervention_reason: 'Falta proteína.' } });
    const folha = screen.getByRole('dialog', { name: 'Refeição registada' });
    const analise = within(folha).getByTestId('created-record-analysis');
    const despensa = within(folha).getByTestId('pantry-added');
    expect(analise.compareDocumentPosition(despensa) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const fechar = within(folha).getByTestId('created-record-close');
    const eliminar = within(folha).getByRole('button', { name: 'Eliminar' });
    expect(fechar.compareDocumentPosition(eliminar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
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
