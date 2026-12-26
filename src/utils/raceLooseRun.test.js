import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../lib/supabase', () => ({ supabase: { from: () => ({}) }, invokeEdgeFunctionWithTimeout: vi.fn() }));

const { looseRaceRun } = await import('./raceLooseRun');
const { hiddenRecords } = await import('./hiddenRecords');
const { useAppStore } = await import('../store');

/* Decisão de 2026-12-26: uma edição já não liga provas sozinha; registar o resultado pelas Provas abre a corrida solta
   desse dia, em vez de criar uma segunda. */
const PROVA = { id: 'race-1', date: '2026-12-20', distance_km: 10, status: 'agendada' };
const solta = (o = {}) => ({ id: 'run-1', kind: 'competicao', race_id: null, date: '2026-12-20', distance_km: 10.05, ...o });

describe('looseRaceRun', () => {
  beforeEach(() => hiddenRecords.clear());

  it('uma competição sem prova nesse dia, com a distância da prova: é ela', () => {
    expect(looseRaceRun(PROVA, [solta()])?.id).toBe('run-1');
  });
  it('duas competições soltas no mesmo dia: nenhuma (registo novo, como antes)', () => {
    expect(looseRaceRun(PROVA, [solta(), solta({ id: 'run-2' })])).toBeNull();
  });
  it('uma escondida pelo «Anular» não conta', () => {
    hiddenRecords.set('run:run-1', { kind: 'run' });
    expect(looseRaceRun(PROVA, [solta()])).toBeNull();
  });
  it('um treino, outra distância, outro dia, ou já ligada a outra prova: nenhuma', () => {
    expect(looseRaceRun(PROVA, [solta({ kind: 'treino' })])).toBeNull();
    expect(looseRaceRun(PROVA, [solta({ distance_km: 21.1 })])).toBeNull();
    expect(looseRaceRun(PROVA, [solta({ date: '2026-12-21' })])).toBeNull();
    expect(looseRaceRun(PROVA, [solta({ race_id: 'race-9' })])).toBeNull();
  });
  it('outra prova sem corrida nesse dia a que também serve: nenhuma (a corrida pode ser da outra)', () => {
    const outra = (o = {}) => ({ ...PROVA, id: 'race-2', distance_km: 10, ...o });
    expect(looseRaceRun(PROVA, [solta()], [PROVA, outra()])).toBeNull();
    expect(looseRaceRun(PROVA, [solta()], [PROVA, outra({ status: 'cancelada' })])?.id).toBe('run-1');
    expect(looseRaceRun(PROVA, [solta()], [PROVA, outra({ distance_km: 5 })])?.id).toBe('run-1');
    expect(looseRaceRun(PROVA, [solta()], [PROVA, outra({ date: '2026-12-21' })])?.id).toBe('run-1');
    expect(looseRaceRun(PROVA, [solta(), solta({ id: 'run-2', race_id: 'race-2' })], [PROVA, outra()])?.id).toBe('run-1');
  });
  it('a prova já tem corrida: nenhuma', () => {
    expect(looseRaceRun(PROVA, [solta(), solta({ id: 'run-0', race_id: 'race-1' })])).toBeNull();
  });
});

describe('openRaceRun com a corrida solta', () => {
  beforeEach(() => {
    hiddenRecords.clear();
    useAppStore.setState({ raceEvents: [PROVA], runs: [solta()], navGuard: null, setActiveTab: () => true, editingRunId: null, runRacePrefill: null });
  });
  it('com os treinos lidos: abre a corrida em edição, em modo prova', () => {
    useAppStore.setState({ dataPending: false, loadedSlices: { training: true }, failedSlices: {}, readSlices: {} });
    useAppStore.getState().openRaceRun('race-1');
    expect(useAppStore.getState()).toMatchObject({ editingRunId: 'run-1', runRacePrefill: { raceId: 'race-1' } });
  });
  it('com outra prova igual nesse dia: registo novo, e a corrida que lá está não se abre', () => {
    useAppStore.setState({ raceEvents: [PROVA, { ...PROVA, id: 'race-2' }], dataPending: false, loadedSlices: { training: true }, failedSlices: {}, readSlices: {} });
    useAppStore.getState().openRaceRun('race-2');
    expect(useAppStore.getState()).toMatchObject({ editingRunId: null, runRacePrefill: { raceId: 'race-2' } });
  });
  it('com os treinos por ler: registo novo, como antes', () => {
    useAppStore.setState({ dataPending: false, loadedSlices: {}, failedSlices: { training: true }, readSlices: {} });
    useAppStore.getState().openRaceRun('race-1');
    expect(useAppStore.getState().editingRunId).toBeNull();
  });
});

describe('registerPlanItem num item de prova do plano', () => {
  beforeEach(() => {
    hiddenRecords.clear();
    useAppStore.setState({ raceEvents: [PROVA], runs: [solta()], navGuard: null, setActiveTab: () => true, editingRunId: null, runRacePrefill: null, planItemPrefill: null, dataPending: false, loadedSlices: { training: true }, failedSlices: {}, readSlices: {} });
  });
  const ITEM = { id: 'i1', plan_id: 'p1', planned_date: '2026-12-20', kind: 'corrida', training_type: 'prova', status: 'pendente' };
  it('com a prova na agenda: vai pelo registo da prova (a corrida solta abre em edição), sem prefill do plano', () => {
    useAppStore.getState().registerPlanItem(ITEM);
    expect(useAppStore.getState()).toMatchObject({ editingRunId: 'run-1', runRacePrefill: { raceId: 'race-1' }, planItemPrefill: null });
  });
  it('sem prova na agenda nesse dia: o registo do plano, como antes', () => {
    useAppStore.setState({ raceEvents: [] });
    useAppStore.getState().registerPlanItem(ITEM);
    expect(useAppStore.getState()).toMatchObject({ planItemPrefill: { id: 'i1' }, runRacePrefill: null });
  });
});
