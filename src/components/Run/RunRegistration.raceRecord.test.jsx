import React from 'react';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useAppStore } from '../../store';
import { ToastProvider } from '../shared/ToastProvider';
import RunRegistration from './RunRegistration';
import { todayISO, addDaysISO } from '../../lib/utils';

vi.setConfig({ testTimeout: 15000 });

/* Bug de 2026-11-15 (pssmartins13): numa prova de 10 km com objetivo 56:40 a atleta escreveu «1:23»,
   que se gravou como 1 min 23 s; para refazer o tempo, apagou a prova inteira. Regras do Rui:
   o tempo impossível não se aceita (na entrada e ao gravar), e «Eliminar registo» vive dentro do
   editar registo — apaga a corrida ou o resultado, nunca a prova. */

vi.mock('../../utils/firstRecord', () => ({ firstRecordMoment: () => null }));
vi.mock('@formulas/runRecord.ts', () => ({ runRecordMoment: () => null }));
vi.mock('../../lib/image', () => ({ compressImage: () => Promise.resolve({ dataUrl: 'data:image/jpeg;base64,AAA', base64: 'AAA' }) }));

/* `db`: o servidor, por tabela e id (revisão de 81ee7ce8: o «Anular» lê-o antes de repor). Uma tabela sem linhas
   responde como antes (o id do filtro), para os testes que não precisam dele. */
const mocks = vi.hoisted(() => ({ ops: [], invoke: vi.fn(), falhaLigar: false, falhaProva: null, db: {}, aoReporProva: null }));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: (table) => {
      const op = { table, kind: null, patch: null, filters: {} };
      let sel = false;
      const linhas = () => Object.values(mocks.db[table] || {}).filter((r) => Object.entries(op.filters).every(([c, v]) => (v && v.in ? v.in.includes(r[c]) : v && v.is === null ? r[c] == null : r[c] === v)));
      const temTabela = () => !!mocks.db[table];
      const aplicar = () => {
        if (op.kind === 'update' && temTabela()) linhas().forEach((r) => { Object.assign(r, structuredClone(op.patch)); });
        if (op.kind === 'delete' && temTabela()) linhas().forEach((r) => { delete mocks.db[table][r.id]; });
      };
      const q = {
        delete: () => { op.kind = 'delete'; return q; },
        update: (patch) => { op.kind = 'update'; op.patch = patch; return q; },
        insert: (row) => {
          const feita = () => { if (temTabela() && row?.id) mocks.db[table][row.id] = structuredClone(row); mocks.ops.push({ table, kind: 'insert', patch: row, filters: {} }); };
          // O insert com .single() também fica registado (uma prova criada sozinha via-se só assim).
          return { select: () => ({ single: () => { feita(); return Promise.resolve({ data: null, error: null }); }, then: (res, rej) => { feita(); return Promise.resolve({ data: [{ id: row?.id }], error: null }).then(res, rej); } }) };
        },
        select: () => { if (!op.kind) op.kind = 'select'; sel = true; return q; },
        eq: (col, val) => { op.filters[col] = val; return q; },
        in: (col, vals) => { op.filters[col] = { in: vals }; return q; },
        is: (col, val) => { op.filters[col] = { is: val }; return q; },
        single: () => q,
        maybeSingle: () => {
          mocks.ops.push(op);
          if (op.kind === 'select') return Promise.resolve({ data: temTabela() ? (structuredClone(linhas()[0]) ?? null) : { id: op.filters.id }, error: null });
          aplicar();
          return Promise.resolve({ data: { id: op.filters.id }, error: null });
        },
        then: (res, rej) => {
          mocks.ops.push(op);
          if (mocks.falhaLigar && op.patch?.race_id) return Promise.resolve({ data: null, error: new Error('rede') }).then(res, rej);
          // A prova: 'antes' falha sem gravar; 'resposta' grava e a resposta perde-se.
          if (mocks.falhaProva && table === 'race_events' && op.kind === 'update' && op.patch?.status === 'concluida') {
            if (mocks.falhaProva === 'resposta') aplicar();
            return Promise.resolve({ data: null, error: new Error('rede') }).then(res, rej);
          }
          if (op.kind === 'select') return Promise.resolve({ data: temTabela() ? structuredClone(linhas()) : [], error: null }).then(res, rej);
          // O que acontece no ecrã enquanto a reposição da prova está a caminho (outra conta, por exemplo).
          if (table === 'race_events' && op.kind === 'update' && op.patch?.status === 'concluida' && mocks.aoReporProva) mocks.aoReporProva();
          const alvo = temTabela() ? linhas().map((r) => ({ id: r.id })) : [{ id: op.filters.id }];
          aplicar();
          return Promise.resolve({ data: sel ? alvo : [], error: null }).then(res, rej);
        },
      };
      return q;
    },
    storage: { from: () => ({ createSignedUrls: (paths) => Promise.resolve({ data: paths.map((p) => ({ signedUrl: `https://s/${p}` })), error: null }), createSignedUrl: (p) => Promise.resolve({ data: { signedUrl: `https://s/${p}` }, error: null }) }) },
  },
  invokeEdgeFunctionWithTimeout: (...a) => mocks.invoke(...a),
}));

const DATA = addDaysISO(todayISO(), -1);
const PROVA = {
  id: 'race-1', name: 'Corrida da Mulher', date: DATA, location: 'Lisboa', status: 'agendada',
  race_type: 'estrada', distance_km: 10, target_time: '56:40', target_time_seconds: 3400,
  target_pace_seconds_per_km: 340, experience_level: 'medio', race_priority: 'a',
};
const PROFILE = { id: 'user-1', name: 'Atleta' };
const CORRIDA = {
  id: 'run-1', user_id: 'user-1', kind: 'competicao', race_id: 'race-1', date: DATA, name: 'Corrida da Mulher',
  distance_km: 10.05, duration_seconds: 4985,
  details: { official_time_seconds: 4980, position: 812, bib_number: '1234', race_type: '10k', avg_hr: 160 },
};

const renderReg = (props) => render(<ToastProvider><RunRegistration onClose={() => {}} {...props} /></ToastProvider>);

describe('Registo da prova — tempo impossível', () => {
  beforeEach(() => {
    mocks.ops.length = 0;
    mocks.invoke.mockReset();
    localStorage.clear();
    useAppStore.setState({
      profile: PROFILE, session: { user: { id: 'user-1' } }, runs: [], shoes: [], coachPlans: [], coachPlanItems: [],
      raceEvents: [PROVA], runRacePrefill: { raceId: 'race-1' },
    });
  });

  it('«1:23» em 10 km com objetivo 56:40: a frase explica, sugere 1:23:00, e um toque corrige', () => {
    renderReg();
    const campo = screen.getByLabelText(/Tempo oficial/);
    fireEvent.change(campo, { target: { value: '1:23' } });
    expect(campo).toHaveValue('1:23');
    // A escrever não se acusa nada; ao sair do campo, sim.
    expect(screen.queryByTestId('rr-tempo-oficial-erro')).not.toBeInTheDocument();
    fireEvent.blur(campo);
    const erro = screen.getByTestId('rr-tempo-oficial-erro');
    expect(erro).toHaveTextContent('1:23 parece minutos — querias dizer 1:23:00?');
    expect(campo).toHaveAttribute('aria-invalid', 'true');

    fireEvent.click(within(erro).getByRole('button', { name: 'Usar 1:23:00' }));
    expect(campo).toHaveValue('1:23:00');
    expect(screen.queryByTestId('rr-tempo-oficial-erro')).not.toBeInTheDocument();
  });

  it('ao gravar, bloqueia — nada vai à análise', async () => {
    renderReg();
    fireEvent.change(screen.getByLabelText(/Tempo oficial/), { target: { value: '1:23' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar resultado/ }));
    expect((await screen.findAllByText('Tempo oficial: 1:23 parece minutos — querias dizer 1:23:00?')).length).toBeGreaterThan(0);
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('a duração (tempo pessoal) segue a mesma regra', () => {
    renderReg();
    const duracao = screen.getByPlaceholderText('00:00');
    fireEvent.change(duracao, { target: { value: '1:24' } });
    fireEvent.blur(duracao);
    expect(screen.getByTestId('rr-duracao-erro')).toHaveTextContent('1:24 parece minutos — querias dizer 1:24:00?');
  });
});

describe('Registo da prova — a ligação falha depois de gravar à mão', () => {
  afterEach(() => { mocks.falhaLigar = false; });
  it('a corrida continua a ser dos campos: um print junto depois não lhe ganha', async () => {
    mocks.invoke.mockReset();
    mocks.falhaLigar = true;
    localStorage.clear();
    useAppStore.setState({
      profile: PROFILE, session: { user: { id: 'user-1' } }, runs: [], shoes: [], coachPlans: [], coachPlanItems: [],
      raceEvents: [PROVA], runRacePrefill: { raceId: 'race-1' },
    });
    const gravada = { ...CORRIDA, race_id: null, details: { official_time_seconds: 3400 }, distance_km: 10, duration_seconds: 3400, photo_paths: [] };
    mocks.invoke.mockResolvedValue({ data: { run: gravada }, error: null });
    renderReg();
    fireEvent.change(screen.getByLabelText(/Tempo oficial/), { target: { value: '56:40' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar resultado/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Prosseguir/ }));
    await waitFor(() => expect(mocks.ops.some((o) => o.patch?.race_id)).toBe(true));
    await screen.findByRole('button', { name: /Tentar de novo/ });
    const rascunho = () => JSON.parse(localStorage.getItem('ironcoach:u:user-1:corrida-rascunho:nova:prova-race-1'));
    await new Promise((r) => { setTimeout(r, 800); });
    expect(rascunho()).toMatchObject({ createdRun: { id: 'run-1' }, createdManual: true });
  });
});

describe('Registo da prova — «Eliminar registo» dentro do editar', () => {
  afterEach(() => { mocks.db = {}; mocks.falhaLigar = false; mocks.falhaProva = null; });
  beforeEach(() => {
    mocks.ops.length = 0;
    localStorage.clear();
    mocks.db = {
      // O servidor devolve as horas com +00:00; o ecrã tem-nas com Z (revisão de 896a747d, 2).
      race_events: { 'race-1': structuredClone({ ...PROVA, user_id: 'user-1', status: 'concluida', coach_balance: 'Boa.', coach_balance_at: '2026-12-20T10:00:00.123+00:00', diploma_path: 'u/d.jpg' }) },
      runs: { 'run-1': structuredClone(CORRIDA) },
    };
    useAppStore.setState({
      profile: PROFILE, session: { user: { id: 'user-1' } }, shoes: [], coachPlans: [], coachPlanItems: [],
      raceEvents: [{ ...PROVA, status: 'concluida', coach_balance: 'Boa.', coach_balance_at: '2026-12-20T10:00:00.123Z', diploma_path: 'u/d.jpg' }],
      runs: [CORRIDA], runRacePrefill: null,
      setRaceEvents: (events) => useAppStore.setState({ raceEvents: events }),
    });
  });

  /* 21.ª crítica, n.º 27 (decisão do Rui): «Eliminar só o resultado» vem marcado, e eliminar a corrida tem «Anular»:
     o resultado sai já (desfaz-se no servidor) e a corrida só se elimina no servidor quando o aviso acaba. */
  it('só aparece a editar; por omissão «Eliminar só o resultado»; «Eliminar a corrida» esconde-a, e no servidor só a desliga até o aviso acabar', async () => {
    const onClose = vi.fn();
    renderReg({ runIdToEdit: 'run-1', onClose });
    fireEvent.click(screen.getByTestId('race-record-remove-button'));
    const popup = await screen.findByTestId('race-remove-record');
    expect(within(popup).getByLabelText(/Eliminar só o resultado/)).toBeChecked();
    expect(within(popup).getByText('Sai do histórico e dos totais. Podes anular logo a seguir.')).toBeInTheDocument();
    fireEvent.click(within(popup).getByLabelText(/Eliminar a corrida/));
    fireEvent.click(within(popup).getByRole('button', { name: 'Eliminar registo' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    // A prova primeiro, a corrida depois: se a prova falhasse, a corrida não se perdia.
    expect(mocks.ops.slice(0, 2)).toEqual([
      { table: 'race_events', kind: 'update', patch: { status: 'agendada', coach_balance: null, coach_balance_at: null }, filters: { id: 'race-1', user_id: 'user-1' } },
      { table: 'runs', kind: 'update', patch: { race_id: null, details: { race_type: '10k', avg_hr: 160 } }, filters: { id: 'run-1', user_id: 'user-1' } },
    ]);
    expect(mocks.ops.some((o) => o.kind === 'delete')).toBe(false);
    const prova = useAppStore.getState().raceEvents[0];
    expect(prova).toMatchObject({ id: 'race-1', status: 'agendada', coach_balance: null, diploma_path: 'u/d.jpg' });
    expect(useAppStore.getState().runs).toEqual([]);
    expect(await screen.findByText('Registo eliminado. A prova voltou a agendada.')).toBeInTheDocument();
  });

  it('«Anular» depois de eliminar a corrida: a corrida volta com o resultado, e a prova concluída com o balanço', async () => {
    renderReg({ runIdToEdit: 'run-1' });
    fireEvent.click(screen.getByTestId('race-record-remove-button'));
    const popup = await screen.findByTestId('race-remove-record');
    fireEvent.click(within(popup).getByLabelText(/Eliminar a corrida/));
    fireEvent.click(within(popup).getByRole('button', { name: 'Eliminar registo' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }));
    await waitFor(() => expect(useAppStore.getState().runs).toHaveLength(1));
    await waitFor(() => expect(useAppStore.getState().runs[0]).toMatchObject({ id: 'run-1', race_id: CORRIDA.race_id, details: CORRIDA.details }));
    expect(useAppStore.getState().raceEvents[0]).toMatchObject({ status: 'concluida', coach_balance: 'Boa.' });
    expect(mocks.ops.some((o) => o.kind === 'delete')).toBe(false);
  });

  /* Revisão de ffd7d1f0: o «Anular» com a prova gravada e a corrida a falhar deixava a prova «concluída» no servidor e
     «agendada» no ecrã, e o «Tentar de novo» saía com o tempo (o tempo oficial, a posição e o dorsal perdiam-se). */
  it('«Anular» com a corrida a falhar: o ecrã diz a prova gravada, e o «Tentar de novo» fica até repor', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderReg({ runIdToEdit: 'run-1' });
      fireEvent.click(screen.getByTestId('race-record-remove-button'));
      const popup = await screen.findByTestId('race-remove-record');
      fireEvent.click(within(popup).getByLabelText(/Eliminar a corrida/));
      fireEvent.click(within(popup).getByRole('button', { name: 'Eliminar registo' }));
      const anular = await screen.findByRole('button', { name: 'Anular' });
      mocks.falhaLigar = true;
      fireEvent.click(anular);
      const tentar = await screen.findByRole('button', { name: 'Tentar de novo' });
      // A prova ficou gravada no servidor: o ecrã também a diz concluída.
      expect(useAppStore.getState().raceEvents[0]).toMatchObject({ status: 'concluida', coach_balance: 'Boa.' });
      await act(async () => { vi.advanceTimersByTime(20000); });
      expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBe(tentar);
      mocks.falhaLigar = false;
      fireEvent.click(tentar);
      await waitFor(() => expect(useAppStore.getState().runs[0]).toMatchObject({ id: 'run-1', race_id: CORRIDA.race_id, details: CORRIDA.details }));
      expect(await screen.findByText('Anulado.')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  /* Revisão de 896a747d (bloqueadores): a reposição é uma gravação condicionada, sem ler antes. A prova só se repõe
     se ainda estiver «agendada»; cada corrida, se ainda estiver sem prova. */
  const eliminar = async ({ corrida = false } = {}) => {
    renderReg({ runIdToEdit: 'run-1' });
    fireEvent.click(screen.getByTestId('race-record-remove-button'));
    const popup = await screen.findByTestId('race-remove-record');
    if (corrida) fireEvent.click(within(popup).getByLabelText(/Eliminar a corrida/));
    fireEvent.click(within(popup).getByRole('button', { name: 'Eliminar registo' }));
    return screen.findByRole('button', { name: 'Anular' });
  };
  const ligada = () => mocks.db.runs['run-1'].race_id === 'race-1';

  it('o balanço da Carol chega depois de eliminar: o «Anular» repõe na mesma', async () => {
    const anular = await eliminar();
    Object.assign(mocks.db.race_events['race-1'], { coach_balance: 'Outro balanço.', coach_balance_at: '2026-12-21T09:00:00+00:00' });
    fireEvent.click(anular);
    expect(await screen.findByText('Anulado.')).toBeInTheDocument();
    expect(ligada()).toBe(true);
    expect(mocks.db.runs['run-1'].details).toEqual(CORRIDA.details);
    expect(mocks.db.race_events['race-1']).toMatchObject({ status: 'concluida', coach_balance: 'Boa.' });
  });

  it('repõe a prova, a corrida falha; «Tentar de novo» liga só a corrida (a hora com +00:00 não conta como mudança)', async () => {
    const anular = await eliminar();
    mocks.falhaLigar = true;
    fireEvent.click(anular);
    const tentar = await screen.findByRole('button', { name: 'Tentar de novo' });
    expect(screen.getByText('Não consegui repor o resultado. Tenta de novo.')).toBeInTheDocument();
    mocks.falhaLigar = false;
    const n = mocks.ops.length;
    fireEvent.click(tentar);
    expect(await screen.findByText('Anulado.')).toBeInTheDocument();
    expect(ligada()).toBe(true);
    // A prova, já reposta, não se grava outra vez.
    expect(mocks.ops.slice(n).some((o) => o.table === 'race_events')).toBe(false);
  });

  it('prova sem balanço: o «Anular» falha, regista-se 49:00, e o «Tentar de novo» não volta a pôr 52:00 nem liga duas corridas', async () => {
    mocks.db.race_events['race-1'].coach_balance = null;
    mocks.db.race_events['race-1'].coach_balance_at = null;
    useAppStore.setState({ raceEvents: [{ ...PROVA, status: 'concluida', coach_balance: null, coach_balance_at: null }] });
    const anular = await eliminar();
    mocks.falhaProva = 'antes';
    fireEvent.click(anular);
    const tentar = await screen.findByRole('button', { name: 'Tentar de novo' });
    mocks.falhaProva = null;
    // Outro registo, noutro aparelho: a prova concluída com outra corrida de 49:00.
    mocks.db.race_events['race-1'].status = 'concluida';
    mocks.db.runs['run-2'] = { id: 'run-2', user_id: 'user-1', race_id: 'race-1', date: DATA, details: { official_time_seconds: 2940 } };
    fireEvent.click(tentar);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull());
    await new Promise((r) => { setTimeout(r, 50); });
    expect(ligada()).toBe(false);
    expect(Object.values(mocks.db.runs).filter((r) => r.race_id === 'race-1')).toHaveLength(1);
    expect(screen.queryByText('Anulado.')).toBeNull();
    expect(screen.getByText('O resultado mudou entretanto. Não repus o antigo.')).toBeInTheDocument();
  });

  it('a resposta da prova perde-se: o «Tentar de novo» conta-a como reposta e liga a corrida', async () => {
    const anular = await eliminar();
    mocks.falhaProva = 'resposta';
    fireEvent.click(anular);
    const tentar = await screen.findByRole('button', { name: 'Tentar de novo' });
    mocks.falhaProva = null;
    expect(mocks.db.race_events['race-1'].status).toBe('concluida');
    fireEvent.click(tentar);
    expect(await screen.findByText('Anulado.')).toBeInTheDocument();
    expect(ligada()).toBe(true);
  });

  it('rede lenta: grava logo, sem ler antes', async () => {
    const anular = await eliminar();
    const n = mocks.ops.length;
    fireEvent.click(anular);
    expect(await screen.findByText('Anulado.')).toBeInTheDocument();
    const depois = mocks.ops.slice(n);
    /* Sem ler a prova antes; a única leitura é a de outra corrida já ligada, e vem antes de gravar a prova (revisão de
       af5f4e2f, 5): registada de novo, a prova ficava concluída com o balanço antigo e a corrida de outra. */
    expect(depois[0]).toMatchObject({ table: 'runs', kind: 'select' });
    expect(depois[1]).toMatchObject({ table: 'race_events', kind: 'update' });
    expect(depois.filter((o) => o.kind === 'select')).toEqual([expect.objectContaining({ table: 'runs', filters: { race_id: 'race-1', user_id: 'user-1' } })]);
  });

  it('dois toques no «Anular»: uma só gravação de cada', async () => {
    const anular = await eliminar();
    const n = mocks.ops.length;
    fireEvent.click(anular);
    fireEvent.click(anular);
    expect(await screen.findByText('Anulado.')).toBeInTheDocument();
    await new Promise((r) => { setTimeout(r, 50); });
    const depois = mocks.ops.slice(n).filter((o) => o.kind === 'update');
    expect(depois.filter((o) => o.table === 'race_events')).toHaveLength(1);
    expect(depois.filter((o) => o.table === 'runs')).toHaveLength(1);
  });

  it('o balanço que chega ao ecrã não tira o «Tentar de novo»; um novo guardar da corrida tira', async () => {
    const anular = await eliminar();
    mocks.falhaLigar = true;
    fireEvent.click(anular);
    await screen.findByRole('button', { name: 'Tentar de novo' });
    act(() => { useAppStore.setState({ raceEvents: useAppStore.getState().raceEvents.map((e) => (e.id === 'race-1' ? { ...e, coach_balance: 'Mais um.', coach_balance_at: '2026-12-22T08:00:00Z' } : e)) }); });
    await new Promise((r) => { setTimeout(r, 30); });
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
    act(() => { useAppStore.setState({ runs: useAppStore.getState().runs.map((r) => (r.id === 'run-1' ? { ...r, details: { ...r.details, avg_hr: 161 } } : r)) }); });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull());
  });

  /* Revisão de af5f4e2f: o «Tentar de novo» fixo ficava por cima do registo e do «A Carol está a analisar»; a corrida
     grava-se antes de a análise acabar e o store só muda no fim, e tocar-lhe nesse intervalo gravava o antigo por cima. */
  it('abrir um registo tira o «Tentar de novo»; com um registo aberto, nem aparece', async () => {
    const anular = await eliminar();
    mocks.falhaLigar = true;
    fireEvent.click(anular);
    await screen.findByRole('button', { name: 'Tentar de novo' });
    act(() => { useAppStore.setState({ openCreationMode: 'run' }); });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull());
  });
  it('a partir do hub da prova (openCreationMode «race»): o «Tentar de novo» aparece e fica até repor', async () => {
    const anular = await eliminar();
    act(() => { useAppStore.setState({ openCreationMode: 'race' }); });
    try {
      mocks.falhaLigar = true;
      fireEvent.click(anular);
      const tentar = await screen.findByRole('button', { name: 'Tentar de novo' });
      act(() => { useAppStore.setState({ openCreationMode: null }); });
      act(() => { useAppStore.setState({ openCreationMode: 'race' }); });
      expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBe(tentar);
    } finally {
      act(() => { useAppStore.setState({ openCreationMode: 'run' }); }); // tira o aviso fixo
      useAppStore.setState({ openCreationMode: null });
    }
  });
  it('a gravação a caminho com um registo aberto: o «Tentar de novo» não aparece', async () => {
    const anular = await eliminar();
    mocks.falhaLigar = true;
    mocks.aoReporProva = () => useAppStore.setState({ openCreationMode: 'run' });
    try {
      fireEvent.click(anular);
      await waitFor(() => expect(mocks.ops.some((o) => o.table === 'runs' && o.patch?.race_id)).toBe(true));
      await new Promise((r) => { setTimeout(r, 50); });
      expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull();
    } finally {
      mocks.aoReporProva = null;
      useAppStore.setState({ openCreationMode: null });
    }
  });
  it('reler a app (as corridas iguais, objetos novos) não tira o «Tentar de novo»', async () => {
    const anular = await eliminar();
    mocks.falhaLigar = true;
    fireEvent.click(anular);
    await screen.findByRole('button', { name: 'Tentar de novo' });
    act(() => { useAppStore.setState({ runs: structuredClone(useAppStore.getState().runs), raceEvents: structuredClone(useAppStore.getState().raceEvents) }); });
    await new Promise((r) => { setTimeout(r, 30); });
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  });
  it('outra corrida já ligada à prova no servidor: não se grava a prova', async () => {
    const anular = await eliminar();
    mocks.db.runs['run-2'] = { id: 'run-2', user_id: 'user-1', race_id: 'race-1', date: DATA, details: { official_time_seconds: 2940 } };
    const n = mocks.ops.length;
    fireEvent.click(anular);
    await waitFor(() => expect(mocks.ops.slice(n).some((o) => o.kind === 'select')).toBe(true));
    await new Promise((r) => { setTimeout(r, 50); });
    expect(mocks.ops.slice(n).some((o) => o.table === 'race_events' && o.kind === 'update')).toBe(false);
    expect(mocks.db.race_events['race-1'].status).toBe('agendada');
  });
  it('a prova repõe-se e a corrida foi entretanto para outra prova: não diz que não repôs', async () => {
    const anular = await eliminar();
    mocks.db.runs['run-1'].race_id = 'race-9';
    fireEvent.click(anular);
    await waitFor(() => expect(mocks.db.race_events['race-1'].status).toBe('concluida'));
    await new Promise((r) => { setTimeout(r, 50); });
    expect(mocks.db.runs['run-1'].race_id).toBe('race-9');
    expect(screen.queryByText(/Anulado\.|Não repus o antigo/)).toBeNull();
  });
  it('outra conta enquanto a prova se repõe: o ecrã não recebe nada desta', async () => {
    const anular = await eliminar();
    mocks.aoReporProva = () => useAppStore.setState({ session: { user: { id: 'user-2' } }, profile: { id: 'user-2' }, raceEvents: [], runs: [] });
    try {
      fireEvent.click(anular);
      await waitFor(() => expect(mocks.db.race_events['race-1'].status).toBe('concluida'));
      await new Promise((r) => { setTimeout(r, 50); });
      expect(useAppStore.getState().raceEvents).toEqual([]);
      expect(useAppStore.getState().runs).toEqual([]);
      expect(screen.queryByText(/Anulado\.|O resultado mudou/)).toBeNull();
    } finally {
      mocks.aoReporProva = null;
    }
  });

  it('outra conta (ou terminar sessão): o «Tentar de novo» sai, e nada se grava', async () => {
    const anular = await eliminar();
    mocks.falhaLigar = true;
    fireEvent.click(anular);
    await screen.findByRole('button', { name: 'Tentar de novo' });
    mocks.falhaLigar = false;
    const antes = structuredClone(mocks.db);
    act(() => { useAppStore.setState({ session: { user: { id: 'user-2' } }, profile: { id: 'user-2' } }); });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull());
    expect(mocks.db).toEqual(antes);
    expect(screen.queryByText('Anulado.')).toBeNull();
  });

  it('«Eliminar só o resultado»: a corrida fica como treino, sem os campos do resultado', async () => {
    renderReg({ runIdToEdit: 'run-1' });
    fireEvent.click(screen.getByTestId('race-record-remove-button'));
    const popup = await screen.findByTestId('race-remove-record');
    expect(within(popup).getByLabelText(/Eliminar só o resultado/)).toBeChecked();
    fireEvent.click(within(popup).getByRole('button', { name: 'Eliminar registo' }));

    await waitFor(() => expect(useAppStore.getState().raceEvents[0].status).toBe('agendada'));
    expect(mocks.ops.find((o) => o.table === 'runs')).toEqual({
      table: 'runs', kind: 'update',
      patch: { race_id: null, details: { race_type: '10k', avg_hr: 160 } },
      filters: { id: 'run-1', user_id: 'user-1' },
    });
    expect(useAppStore.getState().runs[0]).toMatchObject({ id: 'run-1', race_id: null, details: { race_type: '10k', avg_hr: 160 } });
    // Um termo por coisa (textos do bloco C, aprovados a 2026-12-25): «Eliminar», como o botão.
    expect(await screen.findByText('Resultado eliminado. A corrida ficou como treino.')).toBeInTheDocument();
  });

  /* Decisão de 2026-12-26: uma edição já não liga provas sozinha. Depois de «Eliminar só o resultado», corrigir a FC
     deixa a prova agendada; e o «Registar» da prova abre a MESMA corrida (antes criava uma segunda). */
  const eliminarSoResultado = async () => {
    const r = renderReg({ runIdToEdit: 'run-1' });
    fireEvent.click(screen.getByTestId('race-record-remove-button'));
    const popup = await screen.findByTestId('race-remove-record');
    fireEvent.click(within(popup).getByRole('button', { name: 'Eliminar registo' }));
    await waitFor(() => expect(mocks.db.race_events['race-1'].status).toBe('agendada'));
    r.unmount();
  };
  const guardarEdicao = async (id, mudar) => {
    const onClose = vi.fn();
    const r = renderReg({ runIdToEdit: id, onClose });
    await waitFor(() => expect(document.getElementById('rr-fc-media-bpm')).not.toBeNull());
    mudar();
    fireEvent.click(screen.getByRole('button', { name: /Guardar/ }));
    const continuar = await screen.findByRole('button', { name: /^(Continuar|Prosseguir)/ }, { timeout: 2000 }).catch(() => null);
    if (continuar) fireEvent.click(continuar);
    await waitFor(() => expect(onClose).toHaveBeenCalled(), { timeout: 8000 });
    r.unmount();
  };

  it('eliminar só o resultado e corrigir a FC: a prova continua agendada, e nenhuma outra nasce', async () => {
    await eliminarSoResultado();
    mocks.ops.length = 0;
    mocks.invoke.mockReset();
    mocks.invoke.mockImplementation(() => Promise.resolve({ data: { run: { ...mocks.db.runs['run-1'], avg_heart_rate_bpm: 158 } }, error: null }));
    await guardarEdicao('run-1', () => fireEvent.change(document.getElementById('rr-fc-media-bpm'), { target: { value: '158' } }));
    expect(mocks.db.race_events['race-1'].status).toBe('agendada');
    expect(mocks.db.runs['run-1'].race_id).toBeNull();
    expect(mocks.ops.some((o) => o.table === 'race_events' && (o.kind === 'insert' || o.patch?.status === 'concluida'))).toBe(false);
  });

  it('eliminar a prova e corrigir a FC: nenhuma prova nova', async () => {
    // A prova eliminada: a corrida fica solta (a FK põe race_id a null).
    delete mocks.db.race_events['race-1'];
    mocks.db.runs['run-1'].race_id = null;
    useAppStore.setState({ raceEvents: [], runs: [{ ...CORRIDA, race_id: null }] });
    mocks.invoke.mockReset();
    mocks.invoke.mockImplementation(() => Promise.resolve({ data: { run: { ...mocks.db.runs['run-1'], avg_heart_rate_bpm: 158 } }, error: null }));
    await guardarEdicao('run-1', () => fireEvent.change(document.getElementById('rr-fc-media-bpm'), { target: { value: '158' } }));
    expect(mocks.ops.some((o) => o.table === 'race_events' && o.kind === 'insert')).toBe(false);
    expect(mocks.db.runs['run-1'].race_id).toBeNull();
  });

  it('eliminar só o resultado e «Registar» na prova: abre a mesma corrida, e no fim há uma corrida e uma prova concluída', async () => {
    await eliminarSoResultado();
    // O item de prova do plano desse dia conclui-se com o registo da prova (completeRacePlanItem).
    const completePlanItem = vi.fn(() => Promise.resolve(true));
    useAppStore.setState({
      dataPending: false, loadedSlices: { training: true }, failedSlices: {}, readSlices: {}, navGuard: null, setActiveTab: () => true,
      coachPlans: [{ id: 'p1', status: 'aceite' }], coachPlanItems: [{ id: 'i1', plan_id: 'p1', planned_date: DATA, kind: 'corrida', training_type: 'prova', status: 'pendente' }],
      completePlanItem,
    });
    useAppStore.getState().registerPlanItem(useAppStore.getState().coachPlanItems[0]);
    expect(useAppStore.getState().editingRunId).toBe('run-1');
    mocks.ops.length = 0;
    mocks.invoke.mockReset();
    mocks.invoke.mockImplementation(() => Promise.resolve({ data: { run: { ...mocks.db.runs['run-1'] } }, error: null }));
    await guardarEdicao('run-1', () => fireEvent.change(screen.getByLabelText(/Tempo oficial/), { target: { value: '1:23:00' } }));
    expect(mocks.db.runs['run-1'].race_id).toBe('race-1');
    expect(mocks.db.race_events['race-1'].status).toBe('concluida');
    expect(Object.keys(mocks.db.runs)).toEqual(['run-1']);
    expect(mocks.ops.some((o) => o.table === 'runs' && o.kind === 'insert')).toBe(false);
    expect(useAppStore.getState().runs.filter((r) => r.date === DATA)).toHaveLength(1);
    expect(completePlanItem).toHaveBeenCalledWith('i1', expect.objectContaining({ runId: 'run-1' }));
  });

  it('a registar uma prova nova não há «Eliminar registo»', () => {
    useAppStore.setState({ raceEvents: [PROVA], runs: [], runRacePrefill: { raceId: 'race-1' } });
    renderReg();
    expect(screen.queryByTestId('race-record-remove-button')).not.toBeInTheDocument();
  });
});

/* As memórias têm interruptor («v1 lite», 2026-11-22): desligadas, a secção «Memórias» sai do
   registo da prova — os campos do resultado (dorsal, escalão, posição) ficam. */
describe('Registo da prova — memórias desligadas (v1 lite)', () => {
  let base;
  beforeEach(async () => {
    ({ FEATURE_BASE: base } = await import('../../store/featureFlagsSlice'));
    localStorage.clear();
    useAppStore.setState({
      profile: PROFILE, session: { user: { id: 'user-1' } }, runs: [], shoes: [], coachPlans: [], coachPlanItems: [],
      raceEvents: [PROVA], runRacePrefill: { raceId: 'race-1' },
    });
  });
  afterEach(() => useAppStore.setState({ featureFlags: { ...base } }));

  it('desligadas: as memórias passam a «Diploma» (sem medalha nem fotos); o resultado do diploma fica', () => {
    useAppStore.setState({ featureFlags: { ...base, race_memories: false } });
    renderReg();
    expect(screen.queryByTestId('race-memories')).toBeNull();
    expect(screen.getByTestId('race-diploma')).toHaveTextContent('Adicionar o diploma');
    expect(screen.queryByText('Adicionar a medalha')).toBeNull();
    expect(screen.getByTestId('race-result-fields')).toBeInTheDocument();
    expect(screen.getByLabelText('Dorsal')).toBeInTheDocument();
  });

  it('ligadas: a secção está lá', () => {
    renderReg();
    expect(screen.getByTestId('race-memories')).toBeInTheDocument();
  });
});
