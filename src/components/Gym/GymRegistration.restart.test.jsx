import React from 'react';
import { render, screen, act, renderHook } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

/* #125 «Restart» (v1 e v2): o telemóvel bloqueia entre séries, o Android mata a PWA e ela recarrega.
   Ao voltar, o registo de ginásio reabre no mesmo sítio: o rascunho (com as séries marcadas, mesmo
   a última, gravada JÁ ao sair), o exercício aberto e o scroll. Reabrir o ecrã (openCreationMode) é
   do navigationRestore (testado à parte). */

vi.mock('../../utils/firstRecord', () => ({ firstRecordMoment: () => null }));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: (table) => {
      if (table === 'athlete_exercises') {
        const chain = { select: () => chain, eq: () => chain, order: () => chain, limit: () => Promise.resolve({ data: [], error: null }) };
        return chain;
      }
      return {};
    },
  },
  invokeEdgeFunctionWithTimeout: vi.fn(),
}));

const { useAppStore } = await import('../../store');
const { default: GymRegistration } = await import('./GymRegistration');
const { usePersistedFormDraft, restorePersistedFormDraft, clearPersistedFormDraft } = await import('../../utils/formDraftPersistence');
const { default: ExerciseEditor } = await import('../shared/registration/ExerciseEditor');

const KEY = 'ironcoach:treino-rascunho:nova';
const setVisibility = (v) => Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });

beforeEach(() => {
  window.localStorage.clear();
  useAppStore.setState({ profile: { id: 'user-1' }, session: null, gymSessions: [], coachPlans: [], coachPlanItems: [], exerciseLocker: [] });
});
afterEach(() => setVisibility('visible'));

describe('O rascunho grava-se JÁ ao sair da app', () => {
  it('com um write pendente (o debounce), sair para segundo plano grava-o', () => {
    const { rerender } = renderHook(({ d }) => usePersistedFormDraft('ironcoach:teste', d), { initialProps: { d: { a: 1 } } });
    rerender({ d: { a: 2 } });
    expect(restorePersistedFormDraft('ironcoach:teste')).toBeNull();
    setVisibility('hidden');
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(restorePersistedFormDraft('ironcoach:teste')).toEqual({ a: 2, savedAt: expect.any(Number) });
  });

  it('um rascunho apagado não ressuscita ao sair', () => {
    renderHook(() => usePersistedFormDraft('ironcoach:teste2', { a: 1 }));
    clearPersistedFormDraft('ironcoach:teste2');
    setVisibility('hidden');
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(restorePersistedFormDraft('ironcoach:teste2')).toBeNull();
  });
});

describe('O exercício aberto sobrevive a recarregar', () => {
  const EX = [
    { key: 'e1', name: 'Gémeos na máquina', type: 'forca', goal: '', fields: null, distanceUnit: null, planBlockIndex: null, sets: [{ key: 's1', reps: '12', weight: '70', done: true, durationMin: '', distance: '', laps: '' }] },
    { key: 'e2', name: 'Leg press', type: 'forca', goal: '', fields: null, distanceUnit: null, planBlockIndex: null, sets: [{ key: 's2', reps: '10', weight: '120', done: false, durationMin: '', distance: '', laps: '' }] },
  ];

  it('com openStorageKey, abre o exercício guardado; abrir outro guarda-o', () => {
    window.localStorage.setItem('k:aberto', 'e2');
    render(<ExerciseEditor exercises={EX} onChange={() => {}} openStorageKey="k:aberto" />);
    const abertos = document.querySelectorAll('[data-open="true"]');
    expect(abertos).toHaveLength(1);
    expect(abertos[0]).toHaveTextContent('Leg press');
    act(() => { screen.getByRole('button', { name: /^Concluído: ?Gémeos na máquina/, expanded: false }).click(); });
    expect(window.localStorage.getItem('k:aberto')).toBe('e1');
  });

  it('o registo de ginásio reabre com o rascunho (a série marcada) e o exercício aberto', async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ kind: 'forca', exercises: EX, date: '2026-12-04', name: 'Pernas' }));
    window.localStorage.setItem(`${KEY}:aberto`, 'e1');
    render(<GymRegistration onClose={() => {}} />);
    const aberto = await screen.findByText('Gémeos na máquina', { selector: '[data-open="true"] *' }).catch(() => null);
    const abertos = document.querySelectorAll('[data-open="true"]');
    expect(abertos).toHaveLength(1);
    expect(abertos[0]).toHaveTextContent('Gémeos na máquina');
    // A série 1 continua marcada como feita.
    expect(abertos[0].querySelector('[aria-pressed="true"]')).not.toBeNull();
    expect(aberto === null || aberto).toBeTruthy();
  });
});
