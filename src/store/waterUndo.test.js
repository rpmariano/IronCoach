import { describe, it, expect, vi, beforeEach } from 'vitest';

/* Anular um copo de água (revisão de 2026-12-13): o lembrete seguinte volta a contar da atividade de
   antes, a não ser que haja uma mais recente. A BD é a do mock, com o perfil numa linha. */
const db = { perfil: { id: 'u1', water_last_activity_at: null }, n: 0 };
vi.mock('../lib/supabase', () => ({
  supabase: {
    from: (table) => {
      let op = 'select';
      let values = null;
      const filtros = [];
      const correr = () => {
        if (table === 'water_logs') {
          if (op === 'insert') { db.n += 1; return { data: { ...values, id: `w${db.n}` }, error: null }; }
          return { data: [{ id: 'w' }], error: null };
        }
        const bate = filtros.every(([c, v]) => db.perfil[c] === v);
        if (op === 'update' && bate) Object.assign(db.perfil, values);
        return { data: bate ? [{ ...db.perfil }] : [], error: null };
      };
      const q = {
        insert: (v) => { op = 'insert'; values = v; return q; },
        update: (v) => { op = 'update'; values = v; return q; },
        delete: () => { op = 'delete'; return q; },
        select: () => q,
        eq: (c, v) => { filtros.push([c, v]); return q; },
        single: async () => correr(),
        maybeSingle: async () => { const r = correr(); return { ...r, data: r.data[0] || null }; },
        then: (res, rej) => Promise.resolve().then(correr).then(res, rej),
      };
      return q;
    },
  },
  invokeEdgeFunctionWithTimeout: vi.fn(),
}));

const { useAppStore } = await import('./index');
const ANTES = '2026-12-13T08:00:00.000Z';
const assentar = () => new Promise((r) => { setTimeout(r, 20); });

beforeEach(() => {
  db.perfil = { id: 'u1', water_last_activity_at: ANTES };
  // O store com uma hora velha: conta a da BD.
  useAppStore.setState({ waterLogs: [], profile: { id: 'u1', water_last_activity_at: '2026-12-12T08:00:00.000Z' } });
});

describe('removeWaterLog', () => {
  it('a última atividade volta à de antes do copo', async () => {
    const copo = await useAppStore.getState().addWaterLog(250, 'u1');
    await assentar();
    expect(db.perfil.water_last_activity_at).not.toBe(ANTES);
    expect(await useAppStore.getState().removeWaterLog(copo.id)).toBe(true);
    await assentar();
    expect(db.perfil.water_last_activity_at).toBe(ANTES);
    expect(useAppStore.getState().profile.water_last_activity_at).toBe(ANTES);
    expect(useAppStore.getState().waterLogs).toEqual([]);
  });

  it('com uma atividade mais recente, não lhe mexe', async () => {
    const copo = await useAppStore.getState().addWaterLog(250, 'u1');
    await assentar();
    db.perfil.water_last_activity_at = '2099-01-01T00:00:00.000Z';
    await useAppStore.getState().removeWaterLog(copo.id);
    await assentar();
    expect(db.perfil.water_last_activity_at).toBe('2099-01-01T00:00:00.000Z');
  });
});
