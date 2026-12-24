import { describe, it, expect, vi, beforeEach } from 'vitest';

/* cancelPlanItem (o «Tirar a rodagem do dia da prova» do Início, 7.ª crítica): só conta como feito
   quando o servidor devolve a linha mudada. Um update que a RLS filtra não dá erro, dá 0 linhas; aí
   o item fica como estava e a ação falha (o Início diz-o num toast e o aviso fica). */
const mocks = { rows: [], error: null, updates: [], eqs: [], iss: [] };
vi.mock('../lib/supabase', () => ({
  supabase: {
    from: () => {
      const q = {
        update: (values) => { mocks.updates.push(values); return q; },
        eq: (k, v) => { mocks.eqs.push([k, v]); return q; },
        select: () => q,
        is: (k, v) => { mocks.iss.push([k, v]); return q; },
        then: (resolve, reject) => Promise.resolve({ data: mocks.error ? null : mocks.rows, error: mocks.error }).then(resolve, reject),
      };
      return q;
    },
  },
  invokeEdgeFunctionWithTimeout: vi.fn(),
}));

const { useAppStore } = await import('./index');
const ITEM = { id: 'i18', plan_id: 'p1', kind: 'corrida', status: 'pendente' };

beforeEach(() => {
  mocks.rows = []; mocks.error = null; mocks.updates = []; mocks.eqs = []; mocks.iss = [];
  vi.spyOn(console, 'error').mockImplementation(() => {});
  useAppStore.setState({ coachPlanItems: [ITEM] });
});

describe('restorePlanItem (o «Anular»)', () => {
  beforeEach(() => useAppStore.setState({ coachPlanItems: [{ ...ITEM, status: 'cancelado' }] }));
  it('volta a pendente; sem linha de volta, falha e fica cancelado', async () => {
    expect(await useAppStore.getState().restorePlanItem('i18')).toBe(false);
    expect(useAppStore.getState().coachPlanItems[0].status).toBe('cancelado');
    mocks.rows = [{ id: 'i18' }];
    expect(await useAppStore.getState().restorePlanItem('i18')).toBe(true);
    expect(useAppStore.getState().coachPlanItems[0].status).toBe('pendente');
  });
});

describe('cancelPlanItem', () => {
  it('com a linha de volta, cancela no store e devolve true', async () => {
    mocks.rows = [{ id: 'i18' }];
    expect(await useAppStore.getState().cancelPlanItem('i18')).toBe(true);
    expect(mocks.updates).toEqual([{ status: 'cancelado' }]);
    expect(useAppStore.getState().coachPlanItems[0].status).toBe('cancelado');
  });

  it('0 linhas (a RLS filtrou o update) é falha: o item fica pendente', async () => {
    mocks.rows = [];
    expect(await useAppStore.getState().cancelPlanItem('i18')).toBe(false);
    expect(useAppStore.getState().coachPlanItems[0].status).toBe('pendente');
  });

  it('com erro, falha e o item fica pendente', async () => {
    mocks.error = { message: 'boom' };
    expect(await useAppStore.getState().cancelPlanItem('i18')).toBe(false);
    expect(useAppStore.getState().coachPlanItems[0].status).toBe('pendente');
  });
});

/* 14.ª crítica, P1: o treino forte da véspera troca-se por corrida leve, e o «Anular» repõe o que estava. */
describe('easePlanItem', () => {
  const FORTE = { ...ITEM, training_type: 'intervalos', target_distance_km: 8, notes: '6x800', prescription: { blocks: [] } };
  beforeEach(() => useAppStore.setState({ coachPlanItems: [FORTE] }));
  it('passa a ativação de 25 min e devolve o que estava', async () => {
    mocks.rows = [{ id: 'i18' }];
    const antes = await useAppStore.getState().easePlanItem('i18');
    expect(antes).toEqual({ training_type: 'intervalos', target_distance_km: 8, target_duration_min: null, notes: '6x800', prescription: { blocks: [] } });
    expect(mocks.updates).toEqual([{ training_type: 'ativacao', target_distance_km: null, target_duration_min: 25, notes: null, prescription: null }]);
    expect(useAppStore.getState().coachPlanItems[0]).toMatchObject({ training_type: 'ativacao', target_duration_min: 25, status: 'pendente' });
  });
  it('sem linha de volta, falha e o item fica como estava', async () => {
    expect(await useAppStore.getState().easePlanItem('i18')).toBeNull();
    expect(useAppStore.getState().coachPlanItems[0]).toEqual(FORTE);
  });
});

/* Revisão de 1087aa58: o «Anular» da troca só repõe se o item ainda for a ativação que lá se pôs. */
describe('undoEasePlanItem', () => {
  const ANTES = { training_type: 'intervalos', target_distance_km: 8, target_duration_min: null, notes: '6x800', prescription: null };
  const ATIVACAO = { ...ITEM, training_type: 'ativacao', target_distance_km: null, target_duration_min: 25 };
  it('ainda a ativação: repõe, e a BD só muda a linha que ainda o for', async () => {
    useAppStore.setState({ coachPlanItems: [ATIVACAO] });
    mocks.rows = [{ id: 'i18' }];
    expect(await useAppStore.getState().undoEasePlanItem('i18', ANTES)).toBe(true);
    expect(mocks.updates).toEqual([ANTES]);
    expect(mocks.eqs).toEqual(expect.arrayContaining([['training_type', 'ativacao'], ['target_duration_min', 25], ['status', 'pendente']]));
    expect(useAppStore.getState().coachPlanItems[0]).toMatchObject({ training_type: 'intervalos', target_distance_km: 8 });
  });
  it('já mudou (aqui ou na BD): não repõe', async () => {
    useAppStore.setState({ coachPlanItems: [{ ...ATIVACAO, training_type: 'rodagem', target_duration_min: 40 }] });
    mocks.rows = [{ id: 'i18' }];
    expect(await useAppStore.getState().undoEasePlanItem('i18', ANTES)).toBe('mudou');
    expect(mocks.updates).toEqual([]);
    useAppStore.setState({ coachPlanItems: [ATIVACAO] });
    mocks.rows = [];
    expect(await useAppStore.getState().undoEasePlanItem('i18', ANTES)).toBe('mudou');
    expect(useAppStore.getState().coachPlanItems[0]).toMatchObject({ training_type: 'ativacao' });
  });
});

/* Revisão de 58a521d7, 5: «Guardar à parte» tirava o treino do plano ao primeiro registo. Com `onlyIfFree` a
   condição vai na base de dados (o item sem registo ligado); sem linha de volta, o item fica como estava. */
describe('completePlanItem com onlyIfFree', () => {
  it('só liga se o item estiver livre; já ligado (0 linhas), fica como estava', async () => {
    useAppStore.setState({ coachPlanItems: [{ ...ITEM, status: 'concluido', completed_session_id: 's1' }] });
    mocks.rows = [];
    expect(await useAppStore.getState().completePlanItem('i18', { actualDate: '2026-12-24', sessionId: 's2', onlyIfFree: true })).toBe(false);
    expect(useAppStore.getState().coachPlanItems[0].completed_session_id).toBe('s1');
    mocks.rows = [{ id: 'i18' }];
    useAppStore.setState({ coachPlanItems: [ITEM] });
    expect(await useAppStore.getState().completePlanItem('i18', { actualDate: '2026-12-24', sessionId: 's2', onlyIfFree: true })).toBe(true);
    expect(useAppStore.getState().coachPlanItems[0].completed_session_id).toBe('s2');
    expect(mocks.iss).toEqual([['completed_run_id', null], ['completed_session_id', null], ['completed_run_id', null], ['completed_session_id', null]]);
  });
  it('o caminho contrário: sem onlyIfFree, liga como antes, sem condição', async () => {
    mocks.iss = [];
    expect(await useAppStore.getState().completePlanItem('i18', { actualDate: '2026-12-24', sessionId: 's2' })).toBe(true);
    expect(mocks.iss).toEqual([]);
    expect(useAppStore.getState().coachPlanItems[0].completed_session_id).toBe('s2');
  });
});
