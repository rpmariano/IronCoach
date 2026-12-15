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
import { startDailySummaryRefresh } from './dailySummaryRefresh';
import { todayISO } from '../lib/utils';
import { hiddenRecords } from './hiddenRecords';
import { GONE_KEEP_MS } from './recordDeletion';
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
  let anular;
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

  // 10.ª crítica, P2: a prova também. Nada do que depende dela muda enquanto houver «Anular».
  it('a prova: a corrida só a larga quando ela sai mesmo, e relê-se o plano; com «Anular» fica ligada', async () => {
    const corrida = { id: 'r1', race_id: 'b' };
    useAppStore.setState({ runs: [corrida] });
    monta('race');
    apagar();
    expect(useAppStore.getState().runs).toEqual([corrida]);
    fireEvent.click(screen.getByRole('button', { name: 'Anular' }));
    expect(lista('race')).toEqual([A, B, C]);
    await passa(TOAST_ACTION_MS * 2);
    expect(useAppStore.getState().runs).toEqual([corrida]);
    apagar();
    await passa(TOAST_ACTION_MS + 10);
    expect(useAppStore.getState().runs).toEqual([{ id: 'r1', race_id: null }]);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('a prova saiu com a corrida dela escondida: «Anular» na corrida traz-a solta, sem a prova que já não existe', async () => {
    monta('race');
    useAppStore.setState({ runs: [{ id: 'r1', race_id: 'b' }] });
    apagar();
    await passa(TOAST_ACTION_MS - 1000);
    act(() => deleteRecordWithUndo('run', { id: 'r1', race_id: 'b' }, vi.fn((_, o) => { anular = o?.action?.onClick || anular; })));
    await passa(1100);
    expect(bd.ops.map((o) => o.table)).toEqual(['race_events']);
    act(() => anular());
    expect(useAppStore.getState().runs).toEqual([{ id: 'r1', race_id: null }]);
  });

  it('eliminado no servidor: um carregamento atrasado não o traz de volta, e depois sai da memória', async () => {
    monta();
    apagar();
    await passa(TOAST_ACTION_MS + 10);
    act(() => useAppStore.setState({ runs: [A, B, C] })); // pedido antes da eliminação, chegou depois
    expect(lista()).toEqual([A, C]);
    expect(hiddenRecords.size).toBe(1);
    await passa(GONE_KEEP_MS);
    expect(hiddenRecords.size).toBe(0);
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

describe('eliminar com «Anular»: conta, ordem e pilha (revisão da 9.ª crítica)', () => {
  let api;
  function Grab() { api = useToast(); return null; }
  const abre = () => render(<main><h1>X</h1><ToastProvider><Grab /></ToastProvider></main>);
  beforeEach(() => {
    vi.useFakeTimers(); bd.ops.length = 0; bd.error = null; __resetDeletionsForTests();
    useAppStore.setState({ session: { user: { id: 'u1' } }, profile: { id: 'u1' }, reloadAfterRunDeleted: () => Promise.resolve() });
  });
  afterEach(() => { vi.useRealTimers(); });
  const anular = (i) => fireEvent.click(screen.getAllByRole('button', { name: 'Anular' })[i]);
  const ids = (list) => useAppStore.getState()[list].map((x) => x.id).join('');

  it('entrou outra conta: o aviso sai, e nada da antiga entra na lista dela', () => {
    useAppStore.setState({ runs: [A, B] });
    abre();
    act(() => deleteRecordWithUndo('run', A, api.showToast));
    act(() => useAppStore.setState({ session: { user: { id: 'u2' } }, profile: { id: 'u2' }, runs: [{ id: 'z' }] }));
    expect(screen.queryByRole('button', { name: 'Anular' })).toBeNull();
    expect(ids('runs')).toBe('z');
  });

  it('a mesma conta volta: a eliminação ficou cancelada e o registo aparece', async () => {
    useAppStore.setState({ runs: [A, B] });
    abre();
    act(() => deleteRecordWithUndo('run', A, api.showToast));
    act(() => useAppStore.setState({ session: null, profile: null, runs: [] }));
    act(() => useAppStore.setState({ session: { user: { id: 'u1' } }, profile: { id: 'u1' }, runs: [A, B] }));
    expect(ids('runs')).toBe('ab');
    await passa(TOAST_ACTION_MS * 2);
    expect(bd.ops).toEqual([]);
  });

  it.each([
    ['ab', [0, 0]], ['ab', [1, 0]], ['ba', [0, 0]], ['ba', [1, 0]], ['cb', [0, 0]], ['bc', [0, 0]], ['abc', [1, 1, 0]],
  ])('eliminar %s e anular %j: a lista fica na ordem de partida', (quais, cliques) => {
    const porId = { a: A, b: B, c: C };
    useAppStore.setState({ bodyAssessments: [A, B, C] });
    abre();
    for (const q of quais) act(() => deleteRecordWithUndo('body', porId[q], api.showToast));
    cliques.forEach(anular);
    expect(ids('bodyAssessments')).toBe('abc');
  });

  it('com o rato em cima e empurrado para fora da pilha, o aviso acaba e o registo elimina-se', async () => {
    useAppStore.setState({ runs: [A] });
    abre();
    act(() => deleteRecordWithUndo('run', A, api.showToast));
    fireEvent.mouseEnter(screen.getByRole('button', { name: 'Anular' }).closest('[data-toast-id]'));
    for (let i = 0; i < 4; i += 1) act(() => { api.showToast(`x${i}`, { type: 'info', action: { label: 'Y', onClick() {} } }); });
    await passa(TOAST_ACTION_MS + 10);
    expect(bd.ops).toHaveLength(1);
  });

  describe('o resumo do dia da Carol', () => {
    const hoje = todayISO();
    const R1 = { id: 'r1', date: hoje, distance_km: 10 };
    const R2 = { id: 'r2', date: hoje, distance_km: 5 };
    const G1 = { id: 'g1', date: hoje };
    let load; let stop;
    const comeca = (runs, gymSessions = []) => {
      load = vi.fn(() => Promise.resolve(bd.ops.length));
      useAppStore.setState({ runs: [], gymSessions: [], trainingLoadedFor: null, loadDailySummary: load });
      stop = startDailySummaryRefresh(useAppStore, { delayMs: 3000 });
      act(() => useAppStore.setState({ runs, gymSessions, trainingLoadedFor: 'u1' }));
      abre();
    };
    afterEach(() => stop());

    it.each([['run', [R1, R2], [], R1], ['gym', [R1], [G1], G1], ['run', [R1], [], R1]])('%s: pede-se uma vez, só depois de o servidor eliminar', async (kind, runs, gyms, alvo) => {
      comeca(runs, gyms);
      act(() => deleteRecordWithUndo(kind, alvo, api.showToast));
      await passa(TOAST_ACTION_MS - 10);
      expect(load).not.toHaveBeenCalled();
      await passa(3100);
      expect(bd.ops).toHaveLength(1);
      expect(load).toHaveBeenCalledTimes(1);
      expect(load).toHaveBeenCalledWith({ force: true });
      await passa(20000);
      expect(load).toHaveBeenCalledTimes(1);
    });

    it('«Anular» não pede nada', async () => {
      comeca([R1, R2]);
      act(() => deleteRecordWithUndo('run', R1, api.showToast));
      await passa(4000);
      anular(0);
      await passa(20000);
      expect(load).not.toHaveBeenCalled();
    });

    it('uma recarga falhada com um registo escondido não conta como treinos apagados', async () => {
      comeca([R1, R2]);
      act(() => deleteRecordWithUndo('run', R1, api.showToast));
      act(() => useAppStore.setState({ runs: [] }));
      await passa(4000);
      expect(load).not.toHaveBeenCalled();
    });
  });
});

/* 16.ª crítica, P2: depois do «Anular», o foco caía no body; vai ao registo reposto. */
describe('«Anular»: o foco vai ao registo reposto', () => {
  beforeEach(() => {
    vi.useFakeTimers(); bd.ops.length = 0; bd.error = null; __resetDeletionsForTests();
    useAppStore.setState({ session: { user: { id: 'u1' } }, profile: { id: 'u1' } });
  });
  afterEach(() => { vi.useRealTimers(); });
  it('o cartão volta, e o foco vai ao primeiro botão dele', async () => {
    function Lista() {
      const runs = useAppStore((s) => s.runs);
      const { showToast } = useToast();
      return (
        <main>
          <h1>Calendário</h1>
          {runs.map((r) => (
            <article key={r.id} data-record-id={`run:${r.id}`}>
              <button type="button">Editar {r.id}</button>
              <button type="button" onClick={() => deleteRecordWithUndo('run', r, showToast)}>Eliminar {r.id}</button>
            </article>
          ))}
        </main>
      );
    }
    useAppStore.setState({ runs: [A, B, C] });
    render(<ToastProvider><Lista /></ToastProvider>);
    fireEvent.click(screen.getByText('Eliminar b'));
    const anular = screen.getByRole('button', { name: 'Anular' });
    anular.focus();
    fireEvent.click(anular);
    await passa(200);
    expect(screen.getByText('Editar b')).toHaveFocus();
  });
});
