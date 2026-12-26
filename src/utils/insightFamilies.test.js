import { describe, it, expect, vi, afterEach } from 'vitest';
import { detectCoachInsights } from './biEngine';
import { releasePassedInsights, isInsightHidden } from './insightState';
import { closedDayFamilyIds } from './insightFamilies';

/* Revisão de 99d45160: o aviso calado voltava a cada refeição e a cada dia de corrida, porque o dia de hoje conta
   a meio e a condição entra e sai. Regra do Rui: esconder até a condição passar mesmo (insightFamilies.js).
   As duas simulações são as do revisor (sondaC e sondaE), com o atleta a carregar em «Percebi» sempre que vê. */
afterEach(() => { vi.useRealTimers(); });
const D = (n) => new Date(Date.UTC(2026, 11, 7 + n)).toISOString().slice(0, 10);
const prof = { id: 'u', experience_level: 'intermedio', gender: 'M' };
const vazio = { gymSessions: [], raceEvents: [], coachPlans: [], coachPlanItems: [], shoes: [] };

/* Um passo do atleta: abre a app, o que já passou larga, e carrega em «Percebi» no que vê da família. */
function passo(st, data, re) {
  const ids = detectCoachInsights(data, prof).map((x) => x.id);
  const closed = closedDayFamilyIds(data);
  st = releasePassedInsights(st, ids, { closed }) || st;
  const vis = ids.filter((id) => re.test(id) && !isInsightHidden(id, { states: st, closed }));
  for (const id of vis) st = { ...st, [id]: 'understood' };
  return { st, toques: vis.length };
}

describe('energia: 7 dias, quatro refeições por dia (sondaC)', () => {
  for (const [nome, refs, km, temAviso = true] of [
    ['come 2100, corre 8 km/dia', [450, 650, 300, 700], 8],
    ['come 2300, corre 8 km em dias alternados', [450, 750, 300, 800], [8, 0]],
    ['come 2500, corre 10 km em dias alternados', [500, 800, 350, 850], [10, 0]],
    ['come 2700, 10 km alternados (o contrário: come o que chega, nunca há aviso)', [500, 900, 400, 900], [10, 0], false],
  ]) {
    it(`${nome}: carrega em «Percebi» no máximo uma vez`, () => {
      vi.useFakeTimers();
      const kmd = (n) => (Array.isArray(km) ? km[((n % km.length) + km.length) % km.length] : km);
      const body = [{ date: D(-10), weight_kg: 72, body_fat_pct: 16, lean_body_mass_kg: 60 }];
      const meals = []; const runs = [];
      const poe = (n, i) => meals.push({ id: `m${n}_${i}`, date: D(n), calories: refs[i], protein: 20, carbs: 20, fat: 10, meal_type: 'x' });
      for (let n = -14; n < 0; n++) { refs.forEach((_, i) => poe(n, i)); if (kmd(n)) runs.push({ id: `r${n}`, date: D(n), distance_km: kmd(n), duration_seconds: kmd(n) * 330 }); }
      let st = {}; let toques = 0; let viu = false;
      const data = () => ({ ...vazio, runs, meals, bodyAssessments: body });
      for (let n = 0; n < 7; n++) {
        for (const [i, h] of [8, 13, 17, 20].entries()) {
          vi.setSystemTime(new Date(`${D(n)}T${String(h).padStart(2, '0')}:10:00Z`));
          if (i === 2 && kmd(n)) runs.push({ id: `r${n}`, date: D(n), distance_km: kmd(n), duration_seconds: kmd(n) * 330 });
          if (i === 0) ({ st } = { st: releasePassedInsights(st, detectCoachInsights(data(), prof).map((x) => x.id), { closed: closedDayFamilyIds(data()) }) || st });
          poe(n, i);
          if (detectCoachInsights(data(), prof).some((x) => /^(reds_risk|ea_)/.test(x.id))) viu = true;
          const r = passo(st, data(), /^(reds_risk|ea_)/);
          st = r.st; toques += r.toques;
        }
      }
      expect(viu).toBe(temAviso);
      expect(toques).toBeLessThanOrEqual(1);
    });
  }
});

describe('carga: 14 dias, corre dia sim dia não (sondaE)', () => {
  it('carrega em «Percebi» no máximo uma vez', () => {
    vi.useFakeTimers();
    const runs = [];
    for (let n = -35; n < 0; n++) if (n % 2 === 0) runs.push({ id: `r${n}`, date: D(n), distance_km: n > -8 ? 14 : 8, duration_seconds: (n > -8 ? 14 : 8) * 330, rpe: 6, kind: 'treino' });
    let st = {}; let toques = 0;
    for (let d = 0; d < 14; d++) {
      vi.setSystemTime(new Date(`${D(d)}T09:00:00Z`));
      if (d % 2 === 0) runs.push({ id: `r${d}`, date: D(d), distance_km: 13, duration_seconds: 13 * 330, rpe: 6, kind: 'treino' });
      const r = passo(st, { ...vazio, runs, meals: [], bodyAssessments: [] }, /acwr/);
      st = r.st; toques += r.toques;
    }
    expect(toques).toBeLessThanOrEqual(1);
  });
});

describe('a regra', () => {
  const fechados = (energia) => ({ energia, carga: [null, null, null] });
  it('calar um cala os iguais e os menos graves da família; não cala o de outra família', () => {
    const st = { ea_low: 'understood' };
    expect(isInsightHidden('ea_low', { states: st, closed: fechados(['ea_low', null, null]) })).toBe(true);
    expect(isInsightHidden('ea_subclinical', { states: st, closed: fechados(['ea_low', null, null]) })).toBe(true);
    expect(isInsightHidden('acwr_caution', { states: st, closed: fechados([null, null, null]) })).toBe(false);
  });

  it('mais grave do que o calado: só volta com o dia fechado de ontem nesse nível; o dia de hoje a meio não chega', () => {
    const st = { ea_low: 'understood' };
    expect(isInsightHidden('reds_risk', { states: st, closed: fechados(['ea_low', null, null]) })).toBe(true);
    expect(isInsightHidden('reds_risk', { states: st })).toBe(true);
    expect(isInsightHidden('reds_risk', { states: st, closed: fechados(['reds_risk', null, null]) })).toBe(false);
  });

  it('só passou com 3 dias fechados seguidos sem nenhum aviso da família', () => {
    const st = { reds_risk: 'understood' };
    expect(releasePassedInsights(st, [], { closed: fechados([null, null, 'ea_subclinical']) })).toBeNull();
    expect(releasePassedInsights(st, [], { closed: fechados([null, null]) })).toBeNull();
    expect(releasePassedInsights(st, [], {})).toBeNull();
    expect(releasePassedInsights(st, ['reds_risk'], { closed: fechados([null, null, null]) })).toEqual({});
  });

  it('os outros avisos ficam com a regra de sempre: largam quando deixam de se aplicar', () => {
    expect(releasePassedInsights({ bf_low: 'understood' }, [], { closed: fechados(['ea_low', 'ea_low', 'ea_low']) })).toEqual({});
    expect(releasePassedInsights({ bf_low: 'understood' }, ['bf_low'], { closed: fechados([null, null, null]) })).toBeNull();
  });

  it('os dias fechados não leem o que foi registado depois deles', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(`${D(0)}T09:00:00Z`));
    const body = [{ date: D(-10), weight_kg: 72, lean_body_mass_kg: 60 }];
    const meals = [];
    for (let n = -7; n < 0; n++) meals.push({ id: `m${n}`, date: D(n), calories: 2600, protein: 1, carbs: 1, fat: 1 });
    meals.push({ id: 'hoje', date: D(0), calories: 300, protein: 1, carbs: 1, fat: 1 });
    expect(closedDayFamilyIds({ meals, bodyAssessments: body, runs: [], gymSessions: [] }).energia).toEqual([null, null, null]);
  });
});
