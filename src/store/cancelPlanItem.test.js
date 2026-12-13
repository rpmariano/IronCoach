import { describe, it, expect, vi, beforeEach } from 'vitest';

/* cancelPlanItem (o «Tirar a rodagem do dia da prova» do Início, 7.ª crítica): só conta como feito
   quando o servidor devolve a linha mudada. Um update que a RLS filtra não dá erro, dá 0 linhas; aí
   o item fica como estava e a ação falha (o Início diz-o num toast e o aviso fica). */
const mocks = { rows: [], error: null, updates: [] };
vi.mock('../lib/supabase', () => ({
  supabase: {
    from: () => {
      const q = {
        update: (values) => { mocks.updates.push(values); return q; },
        eq: () => q,
        select: () => q,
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
  mocks.rows = []; mocks.error = null; mocks.updates = [];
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
