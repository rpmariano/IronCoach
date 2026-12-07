import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';

/* #121: «O primeiro treino de ginásio» a quem tinha 15 de força. O store dizia «primeiro» (estava
   parcial); antes de o dizer, pergunta-se ao histórico real (workout_sessions desta conta). */

const mocks = vi.hoisted(() => ({ invoke: vi.fn(), count: vi.fn(), queries: [] }));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: (table) => {
      if (table === 'athlete_exercises') {
        const chain = { select: () => chain, eq: () => chain, order: () => chain, limit: () => Promise.resolve({ data: [], error: null }) };
        return chain;
      }
      if (table === 'workout_sessions') {
        const q = { table, filters: [] };
        mocks.queries.push(q);
        const chain = {
          select: (cols, opts) => { q.select = [cols, opts]; return chain; },
          eq: (c, v) => { q.filters.push(['eq', c, v]); return chain; },
          neq: (c, v) => { q.filters.push(['neq', c, v]); return chain; },
          then: (res, rej) => Promise.resolve(mocks.count()).then(res, rej),
        };
        return chain;
      }
      return {};
    },
  },
  invokeEdgeFunctionWithTimeout: (...args) => mocks.invoke(...args),
}));
vi.mock('../../lib/image', () => ({
  compressImage: () => Promise.resolve({ dataUrl: 'data:image/jpeg;base64,AAA', base64: 'AAA' }),
}));

const { useAppStore } = await import('../../store');
const { default: GymRegistration } = await import('./GymRegistration');
const { isFirstInHistory } = await import('../../utils/firstRecordHistory');

const gravarComPrint = async () => {
  render(<GymRegistration onClose={() => {}} />);
  const input = document.querySelector('input[type="file"]');
  await fireEvent.change(input, { target: { files: [new File(['x'], 't.jpg', { type: 'image/jpeg' })] } });
  await screen.findByAltText('Print 1');
  // A leitura falha (passa o passo «Ler os prints»); gravar devolve a sessão com cargas.
  mocks.invoke
    .mockResolvedValueOnce({ data: null, error: 'leitura saltada' })
    .mockResolvedValueOnce({ data: { session: { id: 'sess-novo', kind: 'forca' }, sets: [{ id: 's1', exercise_name: 'Leg press', reps: 10, weight: 120 }] }, error: null });
  fireEvent.click(screen.getByRole('button', { name: 'Ler os prints e preencher' }));
  await waitFor(() => expect(screen.getByRole('button', { name: /Analisar treino/ })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: /Analisar treino/ }));
  await screen.findByTestId('record-confirmation-close', {}, { timeout: 3000 });
};

beforeEach(() => {
  window.localStorage.clear();
  mocks.invoke.mockReset(); mocks.count.mockReset(); mocks.queries.length = 0;
  // O store parcial: o treino «carregado» mas sem as sessões (o caso do Rui).
  useAppStore.setState({ profile: { id: 'user-1' }, session: null, gymSessions: [], runs: [], meals: [], bodyAssessments: [], trainingLoadedFor: 'user-1', coachPlans: [], coachPlanItems: [], exerciseLocker: [] });
});

describe('#121 — «o primeiro treino» pelo histórico real', () => {
  it('com 15 treinos no histórico, não diz «o primeiro», mesmo com o store vazio', async () => {
    mocks.count.mockReturnValue({ count: 15, error: null });
    await gravarComPrint();
    expect(screen.queryByText('O primeiro treino de ginásio.')).toBeNull();
    const q = mocks.queries.find((x) => x.select);
    expect(q.select[1]).toMatchObject({ count: 'exact', head: true });
    expect(q.filters).toEqual(expect.arrayContaining([['eq', 'user_id', 'user-1'], ['neq', 'id', 'sess-novo']]));
  });

  it('sem nenhum outro no histórico, diz', async () => {
    mocks.count.mockReturnValue({ count: 0, error: null });
    await gravarComPrint();
    expect(screen.getByText('O primeiro treino de ginásio.')).toBeInTheDocument();
  });

  it('se o histórico não responde, não diz (na dúvida, a confirmação de sempre)', async () => {
    mocks.count.mockReturnValue({ count: null, error: { message: 'falhou' } });
    await gravarComPrint();
    expect(screen.queryByText('O primeiro treino de ginásio.')).toBeNull();
  });
});

describe('#121 — enquanto a consulta corre, o rascunho não volta', () => {
  it('gravado, a chave do rascunho fica apagada durante e depois da consulta', async () => {
    let resolver;
    mocks.count.mockReturnValue(new Promise((r) => { resolver = r; }));
    render(<GymRegistration onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Preencher à mão' }));
    fireEvent.change(screen.getByPlaceholderText('Nome do treino'), { target: { value: 'Pernas' } });
    const input = document.querySelector('input[type="file"]');
    await fireEvent.change(input, { target: { files: [new File(['x'], 't.jpg', { type: 'image/jpeg' })] } });
    await screen.findByAltText('Print 1');
    mocks.invoke
      .mockResolvedValueOnce({ data: null, error: 'leitura saltada' })
      .mockResolvedValueOnce({ data: { session: { id: 'sess-novo', kind: 'forca' }, sets: [{ id: 's1', reps: 10, weight: 120 }] }, error: null });
    fireEvent.click(screen.getByRole('button', { name: 'Ler os prints e preencher' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Analisar treino/ })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: /Analisar treino/ }));
    await waitFor(() => expect(mocks.count).toHaveBeenCalled());
    // O debounce do rascunho (e mais um pouco) passa sem a consulta responder.
    await new Promise((r) => setTimeout(r, 900));
    expect(window.localStorage.getItem('ironcoach:treino-rascunho:nova')).toBeNull();
    resolver({ count: 3, error: null });
    await screen.findByTestId('record-confirmation-close');
    expect(window.localStorage.getItem('ironcoach:treino-rascunho:nova')).toBeNull();
  });
});

describe('isFirstInHistory', () => {
  it('sem conta, ou de um tipo que não conhece: false', async () => {
    expect(await isFirstInHistory('gym', null, 'x')).toBe(false);
    expect(await isFirstInHistory('meal', 'user-1', 'x')).toBe(false);
  });
  it('uma consulta que demora: false', async () => {
    mocks.count.mockReturnValue(new Promise(() => {}));
    expect(await isFirstInHistory('gym', 'user-1', 'x', { timeoutMs: 20 })).toBe(false);
  });
});
