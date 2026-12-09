import { describe, it, expect } from 'vitest';
import { withoutHeroNumber, countPattern } from './DashboardV2';
import { runVerdict } from '../../utils/verdicts/run';
import { gymVerdict } from '../../utils/verdicts/gym';
import { nutritionPeriodVerdict } from '../../utils/verdicts/nutrition';
import { bodyVerdict } from '../../utils/verdicts/body';

/* A Carol sem repetir o herói, sobre os textos reais dos vereditos (revisão 🔴 de 52ccb37f): a lista
   do âmbito não tinha «passada», e «Na semana passada: 1 corrida e 5,0 km.» ficava «Na semana
   passada.». Aqui corre-se withoutHeroNumber sobre o que src/utils/verdicts/* escreve, para cada
   módulo, no período aberto e no fechado, com o herói real e com cada número do texto como herói.
   Nenhuma frase pode ficar só com o âmbito. */

/* A verificação, à parte da implementação: uma frase curta (até 4 palavras) que abre com uma
   preposição de tempo é âmbito sem veredito («Na semana passada.», «Em média.», «Desde 3 set.»). */
const ABRE_AMBITO = /^(?:na|no|nas|nos|em|nesta|neste|desde|até|por|ao|pela|pelo)$/i;
const frasesDe = (t) => String(t).split(/(?<=[.!?])\s+/).filter(Boolean);
const palavras = (f) => f.replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
function soAmbito(f) {
  const w = palavras(f);
  return w.length <= 4 && ABRE_AMBITO.test(w[0] || '');
}
function semOrfas(texto, hero, origem) {
  const out = withoutHeroNumber(texto, hero);
  for (const f of frasesDe(out)) {
    expect(soAmbito(f), `«${origem}» com o herói ${hero.n} deu «${out}»`).toBe(false);
    expect(palavras(f).length, `«${origem}» com o herói ${hero.n} deu «${out}»`).toBeGreaterThan(1);
  }
  return out;
}
/* Cada número do texto como herói (com a palavra a seguir como unidade, e a contagem): os
   vereditos repetem números de muitas formas. */
const NUM = /(\d+(?:,\d+)?)(?:\s+(\p{L}+))?/gu;
function varrer(texto) {
  for (const m of texto.matchAll(NUM)) {
    const n = m[1];
    const u = m[2] || '';
    const also = /^\d+$/.test(n) && u ? [countPattern(Number(n), u.replace(/s$/, ''))] : [];
    semOrfas(texto, { n, u, also }, texto);
  }
}

// Os mesmos ajudantes dos testes de cada módulo.
const semanas = (...kms) => kms.map((km, i) => ({ weekLabel: `S${i}`, acuteLoad: km, inProgress: false }));
const seguro = { ratio: 1.1, status: 'safe', hasEnoughData: true, acuteKm: 30, chronicWeeklyKm: 27 };
const mes = (over = {}) => ({
  kind: 'mes', isCurrent: false, scope: 'em setembro',
  periodStrength: 8, classes: 0, closedWeeks: 4, strengthInWeeks: 8,
  weeklyLoads: [6200, 7100, 7800, 8400], runCount: 0, ...over,
});
const key = (status, pctLabel, daysInGoal, nDays, extra = {}) => ({ status, pctLabel, daysInGoal, nDays, daysAbove: 0, ...extra });
const summary = ({ cal = key('ok', 96, 4, 6), prot = key('ok', 95, 5, 6), carbs = key('ok', 95, 4, 6), n = 6, both = { k: 4, n: 6 } } = {}) =>
  ({ nDays: n, byKey: { calories: cal, protein: prot, carbs, fat: key('ok', 98, 5, 6), water: key(null, null, 0, 0) }, both });
const pts = (weights) => weights.map((w, i) => ({ date: `2026-09-${String(1 + i * 4).padStart(2, '0')}`, weight: w }));
const trend = (weeklyRate, label, weights) => ({
  trend: label, weeklyRate, sufficient: weeklyRate !== null, spanDays: 12,
  pointsInWindow: weights.length, rawPoints: pts(weights), movingAverage: pts(weights),
});

const CORRIDA = [
  // Fechados.
  runVerdict({ weeklyVolume: semanas(10), runCount: 1, km: 5, scope: 'na semana passada', isCurrent: false }),
  runVerdict({ weeklyVolume: semanas(10), runCount: 9, km: 62.4, scope: 'no mês passado', isCurrent: false }),
  runVerdict({ acwr: { ratio: 1.9, status: 'danger', hasEnoughData: true }, weeklyVolume: semanas(10, 10, 40), runCount: 9, km: 62.4, scope: 'em setembro', isCurrent: false }),
  runVerdict({ weeklyVolume: semanas(10), runCount: 0, scope: 'em agosto', isCurrent: false, lastRunDate: '2026-07-20' }),
  // Abertos.
  runVerdict({ acwr: seguro, weeklyVolume: semanas(30, 30, 30), runCount: 8, km: 30, scope: 'neste mês' }),
  runVerdict({ acwr: { ratio: 1.31, status: 'warning', hasEnoughData: true, acuteKm: 23.1, chronicWeeklyKm: 17.6 }, weeklyVolume: semanas(15, 17, 23.1), runCount: 3, km: 23.1, scope: 'neste mês' }),
  runVerdict({ weeklyVolume: semanas(10), runCount: 2, km: 20, scope: 'em dezembro' }),
].map((v) => v.text);

const GINASIO = [
  gymVerdict(mes()),
  gymVerdict(mes({ periodStrength: 5, strengthInWeeks: 2 })),
  gymVerdict({ kind: 'mes', isCurrent: false, scope: 'em agosto', periodStrength: 0, classes: 0, observedDays: 31, early: 'ok' }),
  gymVerdict({ kind: 'semana', isCurrent: false, scope: 'na semana passada', periodStrength: 3, classes: 1, observedDays: 7, early: 'ok', closedWeeks: 1, strengthInWeeks: 3, weeklyLoads: [5000] }),
  gymVerdict({ kind: 'semana', isCurrent: true, scope: 'nesta semana', periodStrength: 1, observedDays: 3, early: 'ok' }),
  gymVerdict(mes({ kind: 'trimestre', isCurrent: true, scope: 'neste trimestre', periodStrength: 3, closedWeeks: 1, strengthInWeeks: 2, weeklyLoads: [5000] })),
].map((v) => v.text);

const NUTRICAO = [
  nutritionPeriodVerdict({ summary: summary({ prot: key('below', 88, 2, 6) }), isCurrent: true }),
  nutritionPeriodVerdict({ summary: summary({ cal: key('ok', 93, 40, 72), prot: key('below', 89, 33, 72), n: 72 }), isCurrent: false, where: 'no 3.º trimestre' }),
  nutritionPeriodVerdict({ summary: summary({ cal: key('below', 87, 2, 6) }) }),
  nutritionPeriodVerdict({ summary: summary({ cal: key('above', 122, 1, 6, { daysAbove: 5 }) }), isCurrent: false, where: 'na semana passada' }),
  nutritionPeriodVerdict({ summary: summary(), isCurrent: false, where: 'no mês passado' }),
].map((v) => v.text);

const SET = { where: 'em setembro', isCurrent: false };
const PASSADA = { where: 'na semana passada', isCurrent: false };
const OUT = { where: 'em outubro', isCurrent: true };
const CORPO = [
  bodyVerdict({ assessmentCount: 0, period: { where: 'nesta semana', isCurrent: true }, lastOutside: { date: '2026-10-02', weight: 74.2 } }),
  bodyVerdict({ weightTrend: trend(null, null, [76.4, 76.2]), period: OUT, assessmentCount: 2 }),
  bodyVerdict({ weightTrend: trend(-0.4, 'descendo', [77.8, 77.4, 77.0]), period: SET }),
  bodyVerdict({ weightTrend: trend(0, 'estavel', [75, 75, 75]), period: SET }),
  bodyVerdict({ weightTrend: trend(0, 'estavel', [75, 75, 75]), period: PASSADA }),
  bodyVerdict({ weightTrend: trend(0.3, 'subindo', [74, 74.3, 74.6]), period: OUT }),
  bodyVerdict({ weightTrend: trend(-1.4, 'descendo', [80, 78.6, 77.2]), period: SET }),
].map((v) => v.text);

describe('withoutHeroNumber sobre os vereditos reais (revisão de 52ccb37f)', () => {
  it('os textos existem (os ajudantes não deram NO_DATA em todos)', () => {
    for (const lista of [CORRIDA, GINASIO, NUTRICAO, CORPO]) expect(new Set(lista).size).toBeGreaterThan(2);
  });

  it('Corrida: com o herói real e com cada número do texto, nenhuma frase fica só com o âmbito', () => {
    expect(withoutHeroNumber('Na semana passada: 1 corrida e 5,0 km.', { n: '5,0', also: [countPattern(1, 'corrida')] })).toBe('');
    expect(withoutHeroNumber('No mês passado: 9 corridas e 62,4 km.', { n: '62,4', also: [countPattern(9, 'corrida')] })).toBe('');
    CORRIDA.forEach(varrer);
  });

  it('Ginásio', () => { GINASIO.forEach(varrer); });
  it('Nutrição', () => { NUTRICAO.forEach(varrer); });

  it('Corpo: o veredito fica sem o peso do herói («Em setembro, o peso esteve estável.»)', () => {
    expect(withoutHeroNumber('Em setembro, o peso esteve estável, em 75,0 kg.', { n: '75,0' })).toBe('Em setembro, o peso esteve estável.');
    CORPO.forEach(varrer);
  });

  it('as órfãs da revisão: «Em média.», «Desde 3 set.», «Por semana.» não ficam', () => {
    const hero = { n: '24,5' };
    expect(withoutHeroNumber('Em média, 24,5 km.', hero)).toBe('');
    expect(withoutHeroNumber('Desde 3 set: 24,5 km.', hero)).toBe('');
    expect(withoutHeroNumber('Por semana, 24,5 km.', hero)).toBe('');
    expect(withoutHeroNumber('No total, ontem, 24,5 km.', hero)).toBe('');
  });

  it('o conector só sai do troço logo a seguir ao que saiu', () => {
    expect(withoutHeroNumber('Mas o ritmo caiu, 24,5 km.', { n: '24,5' })).toBe('Mas o ritmo caiu.');
    const tres = { n: '3', u: 'treinos', also: [countPattern(3, 'treino', { fem: false })] };
    expect(withoutHeroNumber('Com calma, 3 treinos.', tres)).toBe('Com calma.');
    expect(withoutHeroNumber('3 corridas e 24,5 km, e o ritmo subiu.', { n: '24,5' })).toBe('O ritmo subiu.');
  });

  it('nounRe com fronteira: «avaliação» não apanha «avaliaçãozinha» (nem outra palavra mais longa)', () => {
    const re = countPattern(3, null, { nounRe: 'avalia(?:ção|ções)' });
    expect(re.test('três avaliações')).toBe(true);
    expect(re.test('três avaliaçõesx')).toBe(false);
  });
});
