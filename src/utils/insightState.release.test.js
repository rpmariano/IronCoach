import { describe, it, expect } from 'vitest';
import { releasePassedInsights, isInsightHidden } from './insightState';

/* 21.ª crítica, n.º 7: «Percebi» calava o aviso para sempre, mesmo quando a condição passava e voltava semanas
   depois. Agora esconde só enquanto a condição dura; os avisos de prova levam o id da prova. */
describe('releasePassedInsights', () => {
  it('a condição passou: o «Percebi» sai, e o aviso volta se a condição voltar', () => {
    // A carga é uma família (insightFamilies.js): passou com 3 dias fechados sem aviso.
    const next = releasePassedInsights({ acwr_danger: 'understood' }, [], { closed: { carga: [null, null, null] } });
    expect(next).toEqual({});
    expect(isInsightHidden('acwr_danger', { states: next })).toBe(false);
  });

  it('o contrário: enquanto a condição dura, continua calado, e nada muda', () => {
    expect(releasePassedInsights({ acwr_danger: 'understood' }, ['acwr_danger'])).toBeNull();
  });

  it('um «Agora não» (ignored) fica como estava', () => {
    expect(releasePassedInsights({ ea_low: 'ignored' }, [])).toBeNull();
  });

  it('um calado de antes, sem o id da prova, continua calado no aviso ativo dessa família (não voltam todos de uma vez)', () => {
    const next = releasePassedInsights({ race_volume: 'understood', bf_low: 'understood' }, ['race_volume_r1', 'bf_low']);
    expect(next).toEqual({ race_volume_r1: 'understood', bf_low: 'understood' });
  });

  it('o calado de antes cuja condição já passou sai', () => {
    expect(releasePassedInsights({ race_tactic_pace: 'understood' }, ['acwr_danger'])).toEqual({});
  });

  // Revisão de 99d45160: só com as fatias que o aviso lê.
  it('sem as fatias que o aviso lê, nada se larga; com elas, larga', () => {
    const st = { ea_low: 'understood', acwr_danger: 'understood', race_volume_r1: 'understood' };
    const closed = { energia: [null, null, null], carga: [null, null, null] };
    expect(releasePassedInsights(st, [], { loaded: ['training', 'raceEvents', 'bodyAssessments'], closed })).toEqual({ ea_low: 'understood' });
    expect(releasePassedInsights(st, [], { loaded: [], closed })).toBeNull();
    expect(releasePassedInsights(st, [], { loaded: ['training', 'meals', 'bodyAssessments', 'raceEvents'], closed })).toEqual({});
  });
});
