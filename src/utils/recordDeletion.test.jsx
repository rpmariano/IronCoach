import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const bd = vi.hoisted(() => ({ ops: [], error: null }));
vi.mock('../lib/supabase', () => ({
  supabase: {
    from: (table) => ({
      delete: () => {
        const op = { table, filters: {} };
        const q = { eq: (k, v) => { op.filters[k] = v; return q; }, then: (ok, no) => { bd.ops.push(op); return Promise.resolve({ error: bd.error }).then(ok, no); } };
        return q;
      },
    }),
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), getSession: () => Promise.resolve({ data: { session: null } }) },
  },
  invokeEdgeFunctionWithTimeout: vi.fn(),
}));

import { useAppStore } from '../store';
import { ToastProvider, useToast, TOAST_ACTION_MS } from '../components/shared/ToastProvider';
import { deleteRecordWithUndo, RECORD_KINDS, __resetDeletionsForTests } from './recordDeletion';

/* Anular depois de eliminar (9.ª crítica): o registo sai da lista logo, e no servidor só quando o
   aviso acaba. Na dúvida, nunca se perde nada. */
const A = { id: 'a' }; const B = { id: 'b' }; const C = { id: 'c' };
function Botao({ kind }) {
  const { showToast } = useToast();
  return <button type="button" onClick={() => deleteRecordWithUndo(kind, B, showToast)}>apagar</button>;
}
const monta = (kind = 'run') => {
  useAppStore.setState({ [RECORD_KINDS[kind].list]: [A, B, C] });
  return render(<main><h1>Corrida</h1><ToastProvider><Botao kind={kind} /></ToastProvider></main>);
};
const apagar = () => fireEvent.click(screen.getByText('apagar'));
const lista = (kind = 'run') => useAppStore.getState()[RECORD_KINDS[kind].list];
const passa = async (ms) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };

describe('eliminar com «Anular»', () => {
  const reload = vi.fn(() => Promise.resolve());
  beforeEach(() => {
    vi.useFakeTimers(); bd.ops.length = 0; bd.error = null; reload.mockClear(); __resetDeletionsForTests();
    useAppStore.setState({ session: { user: { id: 'u1' } }, profile: { id: 'u1' }, reloadAfterRunDeleted: reload });
  });
  afterEach(() => { vi.useRealTimers(); });

  it.each(Object.entries(RECORD_KINDS))('%s: sai da lista logo, e do servidor só quando o aviso acaba', async (kind, { table, done }) => {
    monta(kind);
    apagar();
    expect(lista(kind)).toEqual([A, C]);
    expect(screen.getByText(done)).toBeInTheDocument();
    await passa(TOAST_ACTION_MS - 10);
    expect(bd.ops).toEqual([]);
    await passa(20);
    expect(bd.ops).toEqual([{ table, filters: { id: 'b', user_id: 'u1' } }]);
    expect(lista(kind)).toEqual([A, C]);
  });

  it('«Anular» repõe o registo no mesmo sítio e nada chega ao servidor', async () => {
    monta();
    apagar();
    fireEvent.click(screen.getByRole('button', { name: 'Anular' }));
    expect(lista()).toEqual([A, B, C]);
    await passa(TOAST_ACTION_MS * 2);
    expect(bd.ops).toEqual([]);
  });

  it('se a app fechar antes, nada se elimina', async () => {
    const { unmount } = monta();
    apagar();
    unmount();
    await passa(TOAST_ACTION_MS * 2);
    expect(bd.ops).toEqual([]);
  });

  it('um carregamento a meio não traz o registo de volta', () => {
    monta();
    apagar();
    act(() => useAppStore.setState({ runs: [A, { ...B, name: 'nova' }, C] }));
    expect(lista()).toEqual([A, C]);
    fireEvent.click(screen.getByRole('button', { name: 'Anular' }));
    expect(lista()).toEqual([A, { id: 'b', name: 'nova' }, C]);
  });

  it('se falhar, o registo volta com «Tentar de novo», que elimina logo', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    bd.error = { message: 'rede' };
    monta();
    apagar();
    await passa(TOAST_ACTION_MS + 10);
    expect(lista()).toEqual([A, B, C]);
    expect(screen.getByText('Não consegui eliminar a corrida. Voltou para a lista.')).toBeInTheDocument();
    bd.error = null;
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' })); });
    expect(lista()).toEqual([A, C]);
    expect(bd.ops).toHaveLength(2);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('se entretanto entrou outra conta, nada se elimina', async () => {
    monta();
    apagar();
    act(() => useAppStore.setState({ session: { user: { id: 'u2' } }, profile: { id: 'u2' }, runs: [] }));
    await passa(TOAST_ACTION_MS + 10);
    expect(bd.ops).toEqual([]);
    expect(lista()).toEqual([]);
  });
});
