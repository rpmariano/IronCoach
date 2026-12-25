import { describe, it, expect } from 'vitest';
import { nextPlanContinuation, rebuildPlanChain, findPromisedContinuation, dayAfter } from './planContinuation';
import golden from '../../supabase/functions/_shared/formulas/planChain.golden.json';

/* A semana a seguir a `to`, de 7 dias, sem passar o `until`; no máximo duas partes. */
describe('nextPlanContinuation', () => {
  it('a segunda parte acaba no until, mesmo que fique curta', () => {
    expect(nextPlanContinuation({ from: '2026-10-26', to: '2026-11-01', part: 1, of: 2, until: '2026-11-04' }))
      .toEqual({ from: '2026-11-02', to: '2026-11-04', part: 2, of: 2, until: '2026-11-04' });
  });

  it('a segunda é a última, também numa cadeia antiga que ia até à prova', () => {
    expect(nextPlanContinuation({ from: '2026-11-02', to: '2026-11-08', part: 2, of: 9, until: '2026-12-24' })).toBeNull();
    expect(nextPlanContinuation({ from: '2026-11-23', to: '2026-11-29', part: 5, of: 9, until: '2026-12-24' })).toBeNull();
  });

  it('já chegou ao until (ou passou): acabou', () => {
    expect(nextPlanContinuation({ from: '2026-11-16', to: '2026-11-18', part: 4, of: 4, until: '2026-11-18' })).toBeNull();
    expect(nextPlanContinuation({ from: '2026-11-16', to: '2026-11-22', part: 4, of: 4, until: '2026-11-18' })).toBeNull();
  });

  it('atravessa o fim do mês e do ano', () => {
    expect(nextPlanContinuation({ from: '2026-12-22', to: '2026-12-28', part: 1, of: 3, until: '2027-01-20' }))
      .toEqual({ from: '2026-12-29', to: '2027-01-04', part: 2, of: 2, until: '2027-01-04' });
  });

  it('sem until ou com lixo: null', () => {
    expect(nextPlanContinuation(null)).toBeNull();
    expect(nextPlanContinuation({ from: '2026-11-02', to: '2026-11-08', part: 2, of: 3 })).toBeNull();
  });
});

/* O caso do Rui (2026-12-25): uma cadeia de 9 partes a meio. A parte à vista é a última, com todas as anteriores. */
describe('cadeias antigas, guardadas até à prova', () => {
  const START = '2026-10-26';
  const mais = (iso, n) => new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10);
  const parte = (n) => ({ id: `p${n}`, status: 'proposto', race_id: 'r1', period_start: mais(START, 7 * (n - 1)), period_end: mais(START, 7 * n - 1) });

  it.each(golden.guardadas.map((c) => [c.nome, c]))('%s', (_nome, { guardada, app }) => {
    const n = guardada.part - 1; // as partes que já há
    const partes = Array.from({ length: n }, (_, i) => parte(i + 1));
    const mensagens = partes.map((p, i) => ({ role: 'model', plan_continuation: { from: dayAfter(p.period_end), to: mais(p.period_end, 7), part: i + 2, of: 9, until: '2026-12-24' } }));
    expect(mensagens.at(-1).plan_continuation).toEqual(guardada);
    expect(findPromisedContinuation(mensagens, partes.at(-1))).toEqual(app);
    const cadeia = rebuildPlanChain(partes, mensagens, partes.map((p) => ({ plan_id: p.id, kind: 'corrida' })));
    expect(cadeia.parts).toEqual(partes.map((p, i) => ({ planId: p.id, part: i + 1 })));
    expect(cadeia.of).toBe(Math.max(n, 2));
    expect(cadeia.continuation).toEqual(app && { ...app, planId: 'p1', armed: false });
  });
});


