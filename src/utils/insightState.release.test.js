import { describe, it, expect } from 'vitest';
import { releasePassedInsights, isInsightHidden } from './insightState';

/* 21.ª crítica, n.º 7: «Percebi» calava o aviso para sempre, mesmo quando a condição passava e voltava semanas
   depois. Agora esconde só enquanto a condição dura; os avisos de prova levam o id da prova. */
describe('releasePassedInsights', () => {
  it('a condição passou: o «Percebi» sai, e o aviso volta se a condição voltar', () => {
    const next = releasePassedInsights({ bf_low: 'understood' }, []);
    expect(next).toEqual({});
    expect(isInsightHidden('bf_low', { states: next })).toBe(false);
  });

  it('o contrário: enquanto a condição dura, continua calado, e nada muda', () => {
    expect(releasePassedInsights({ bf_low: 'understood' }, ['bf_low'])).toBeNull();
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
    const st = { bf_low: 'understood', intensity_imbalance: 'understood', race_volume_r1: 'understood' };
    expect(releasePassedInsights(st, [], { loaded: ['training', 'raceEvents'] })).toEqual({ bf_low: 'understood' });
    expect(releasePassedInsights(st, [], { loaded: [] })).toBeNull();
    expect(releasePassedInsights(st, [], { loaded: ['training', 'bodyAssessments', 'raceEvents'] })).toEqual({});
  });

  it('a energia e a carga não passam por aqui: o silêncio delas é da família (insightFamilies.test)', () => {
    expect(releasePassedInsights({ ea_low: 'understood' }, [])).toBeNull();
  });
});
