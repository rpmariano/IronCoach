import { describe, it, expect } from 'vitest';
import { findPendingPlanItems, describePlanItem, exercisesFromPrescription, appendExercises } from './planPrefill';
import { flattenExercises, lockerIndex, markAllDone, newExercise, newSet, setSuggestion } from './gymSets';

const PLANS = [{ id: 'p1', status: 'aceite' }, { id: 'p2', status: 'proposto' }, { id: 'p3', status: 'recusado' }];
const item = (over) => ({ id: 'i', plan_id: 'p1', planned_date: '2026-10-18', kind: 'ginasio', status: 'pendente', ...over });

describe('findPendingPlanItems', () => {
  it('só planos aceites, pendentes, do tipo e do dia', () => {
    const items = [
      item({ id: 'a' }),
      item({ id: 'b', plan_id: 'p2' }),
      item({ id: 'c', status: 'concluido' }),
      item({ id: 'd', kind: 'corrida' }),
      item({ id: 'e', planned_date: '2026-10-19' }),
      item({ id: 'f', plan_id: 'p3' }),
      item({ id: 'g' }),
    ];
    expect(findPendingPlanItems('ginasio', '2026-10-18', PLANS, items).map(i => i.id)).toEqual(['a', 'g']);
    expect(findPendingPlanItems('ginasio', '2026-10-18', null, null)).toEqual([]);
  });
});

describe('exercisesFromPrescription — os alvos do plano são sugestão, não valores', () => {
  const LOCKER = lockerIndex([{ name: 'Extensões de pernas', name_key: 'extensoes de pernas', last_weight: 40, last_reps: 10 }]);
  const RX = { blocks: [
    { type: 'forca', name: 'Extensões de pernas', sets: 3, reps: 12, goal: 'chegar às 12' },
    { type: 'forca', name: 'Prensa', sets: 2, reps: 10 },
    { type: 'cardio', name: 'Remo', duration_min: 10, distance_km: 2 },
    { type: 'cardio', name: 'Piscina', laps: 20 },
    { name: '  ' },
  ] };

  it('força: N séries vazias com o alvo em plan; a sugestão junta o kg da última vez', () => {
    const [ext, prensa] = exercisesFromPrescription(RX);
    expect(ext).toMatchObject({ name: 'Extensões de pernas', type: 'forca', goal: 'chegar às 12', planBlockIndex: 0 });
    expect(ext.sets.map(s => [s.reps, s.weight, s.plan.reps])).toEqual([['', '', '12'], ['', '', '12'], ['', '', '12']]);
    expect(setSuggestion(ext, 0, LOCKER.get('extensoes de pernas'))).toEqual({ reps: '12', weight: 40 });
    expect(setSuggestion(prensa, 0, null)).toEqual({ reps: '10', weight: '' });
  });

  it('nada por confirmar se grava; "Marcar todas" grava o plano tal e qual', () => {
    const [ext] = exercisesFromPrescription(RX);
    expect(flattenExercises([ext])).toEqual([]);
    const feito = markAllDone(ext, LOCKER.get('extensoes de pernas'));
    expect(flattenExercises([feito]).map(r => [r.reps, r.weight])).toEqual([[12, 40], [12, 40], [12, 40]]);
  });

  it('"Marcar todas" com uma série a mais do que o plano grava o que ela mostrava', () => {
    const last = LOCKER.get('extensoes de pernas');
    const [ext] = exercisesFromPrescription(RX);
    const mais = { ...ext, sets: [...ext.sets, newSet()] };
    expect(setSuggestion(mais, 3, last)).toEqual({ reps: 10, weight: 40 });
    expect(flattenExercises([markAllDone(mais, last)]).map(r => [r.reps, r.weight])).toEqual([[12, 40], [12, 40], [12, 40], [10, 40]]);
    // Sem Armário a série não mostrava nada: nada se grava, e fica por fazer.
    const semNada = markAllDone(mais, null);
    expect(flattenExercises([semNada]).map(r => r.reps)).toEqual([12, 12, 12]);
    expect(semNada.sets.map(s => !!s.done)).toEqual([true, true, true, false]);
  });

  it('cardio: os campos do exercício, com os alvos em plan; o remo em metros', () => {
    const [, , remo, piscina] = exercisesFromPrescription(RX);
    expect(remo).toMatchObject({ type: 'cardio', fields: ['duration', 'distance'], distanceUnit: 'm', planBlockIndex: 2 });
    expect(remo.sets[0]).toMatchObject({ durationMin: '', distance: '', plan: { durationMin: '10', distance: '2000' } });
    expect(piscina.fields).toEqual(['duration', 'laps']);
    expect(flattenExercises([markAllDone(remo, null)])[0]).toMatchObject({ duration_seconds: 600, distance_km: 2 });
  });

  it('sem prescrição ou lixo: lista vazia; séries limitadas a 10', () => {
    expect(exercisesFromPrescription(null)).toEqual([]);
    expect(exercisesFromPrescription({ blocks: 'x' })).toEqual([]);
    expect(exercisesFromPrescription({ blocks: [{ type: 'forca', name: 'A', sets: 99, reps: 5 }] })[0].sets).toHaveLength(10);
  });
});

describe('appendExercises e describePlanItem', () => {
  it('junta sem repetir nomes e tira linhas em branco', () => {
    const vazio = newExercise({ type: 'forca' });
    const meu = newExercise({ name: 'prensa', type: 'forca', sets: [newSet({ reps: '10' })] });
    const r = appendExercises([vazio, meu], [newExercise({ name: 'Prensa', type: 'forca' }), newExercise({ name: 'Remo', type: 'cardio' })]);
    expect(r.map(e => e.name)).toEqual(['prensa', 'Remo']);
  });
  it('describePlanItem: grupos, duração e exercícios', () => {
    expect(describePlanItem({ categories: ['Pernas Inferiores'], target_duration_min: 45, prescription: { blocks: [{ type: 'forca', name: 'Prensa', sets: 3, reps: 10 }] } }))
      .toBe('Pernas inferiores · 45 min: Prensa 3×10');
    expect(describePlanItem({})).toBe('Treino de ginásio');
  });
});

describe('mealSuggestionsFor — a refeição sugerida no plano (Refeição, §1)', async () => {
  const { mealSuggestionsFor } = await import('./planPrefill');
  const DAY = '2026-10-19';
  const dia = (over = {}) => ({
    id: 'd1', plan_id: 'p1', planned_date: DAY, kind: 'descanso', status: 'pendente', created_at: '2026-10-18T10:00:00Z',
    meal_macros: { kcal: 2200, items: [
      { tipo: 'pequeno-almoco', texto: '60 g de aveia e 170 g de skyr' },
      { tipo: 'almoco', texto: '150 g de frango, arroz e salada' },
      { tipo: 'jantar', texto: '150 g de peixe e legumes' },
    ] },
    ...over,
  });

  it('com a do tipo escolhido, só essa; sem ela, as outras', () => {
    expect(mealSuggestionsFor(DAY, PLANS, [dia()], [], 'almoco').map(m => m.tipo)).toEqual(['almoco']);
    // Bug #77: um tipo sem sugestão no plano (a Ceia) não mostra as outras refeições do dia.
    expect(mealSuggestionsFor(DAY, PLANS, [dia()], [], 'ceia')).toEqual([]);
    // Sem tipo escolhido, ficam todas as em aberto.
    expect(mealSuggestionsFor(DAY, PLANS, [dia()], [], null).map(m => m.tipo)).toEqual(['pequeno-almoco', 'almoco', 'jantar']);
    expect(mealSuggestionsFor(DAY, PLANS, [dia()], [], 'almoco')[0]).toMatchObject({ id: `${DAY}:almoco`, label: 'Almoço', texto: '150 g de frango, arroz e salada' });
  });

  it('a sugestão mais recente do dia ganha, mesmo num item cancelado (um bloco novo aceite)', () => {
    const novo = dia({ id: 'd2', status: 'cancelado', created_at: '2026-10-19T15:00:00Z', meal_macros: { items: [{ tipo: 'almoco', texto: 'sugestão nova' }, { tipo: 'jantar', texto: 'jantar novo' }] } });
    expect(mealSuggestionsFor(DAY, PLANS, [dia(), novo], [], 'almoco')[0].texto).toBe('sugestão nova');
  });

  it('um cancelado fora do período do seu plano (bloco antigo arrumado) não dá sugestão', () => {
    const plans = [{ id: 'p1', status: 'aceite', period_start: '2026-10-01', period_end: '2026-10-18' }];
    expect(mealSuggestionsFor(DAY, plans, [dia({ status: 'cancelado' })], [], 'almoco')).toEqual([]);
    const dentro = [{ id: 'p1', status: 'aceite', period_start: '2026-10-01', period_end: '2026-10-31' }];
    expect(mealSuggestionsFor(DAY, dentro, [dia({ status: 'cancelado' })], [], 'almoco')).toHaveLength(1);
  });

  it('as já registadas nesse dia saem; outro dia ou plano não aceite não dão nada', () => {
    const meals = [{ date: DAY, meal_type: 'almoco' }, { date: '2026-10-18', meal_type: 'jantar' }];
    // O almoço já está registado: o tipo almoço não dá nada; os outros continuam (bug #77: só o do tipo escolhido).
    expect(mealSuggestionsFor(DAY, PLANS, [dia()], meals, 'almoco')).toEqual([]);
    expect(mealSuggestionsFor(DAY, PLANS, [dia()], meals, 'jantar').map(m => m.tipo)).toEqual(['jantar']);
    expect(mealSuggestionsFor(DAY, PLANS, [dia()], meals, null).map(m => m.tipo)).toEqual(['pequeno-almoco', 'jantar']);
    expect(mealSuggestionsFor('2026-10-20', PLANS, [dia()], [], 'almoco')).toEqual([]);
    expect(mealSuggestionsFor(DAY, PLANS, [dia({ plan_id: 'p2' })], [], 'almoco')).toEqual([]);
  });
});

/* #118: o plano só tem reps; num isométrico, o alvo vem em segundos — o do objetivo, senão o número. */
describe('exercisesFromPrescription — isométricos em segundos (#118)', () => {
  it('hollow 3×30 → 3 séries com alvo de 30 s; prancha com «hold 45 s» no objetivo → 45 s', async () => {
    const { exercisesFromPrescription } = await import('./planPrefill');
    const [hollow, prancha, supino] = exercisesFromPrescription({ blocks: [
      { type: 'forca', name: 'Hollow hold', sets: 3, reps: 30, goal: 'lombar colada ao chão' },
      { type: 'forca', name: 'Prancha', sets: 2, reps: 1, goal: 'hold 45 s' },
      { type: 'forca', name: 'Supino', sets: 3, reps: 10 },
    ] });
    expect([hollow.repUnit, hollow.sets.length, hollow.sets[0].plan.reps]).toEqual(['s', 3, '30']);
    expect([prancha.repUnit, prancha.sets[0].plan.reps]).toEqual(['s', '45']);
    expect([supino.repUnit, supino.sets[0].plan.reps]).toEqual([undefined, '10']);
  });
});

/* Seguimento do #118: o plano traz `seconds` nos blocos de força isométricos (sem reps). */
describe('exercisesFromPrescription — bloco com seconds', () => {
  it('abre em segundos com o alvo do bloco, mesmo com um nome que não parece isométrico', async () => {
    const { exercisesFromPrescription } = await import('./planPrefill');
    const [hollow, ponte] = exercisesFromPrescription({ blocks: [
      { type: 'forca', name: 'Hollow hold', sets: 3, seconds: 30, goal: 'hold 20 s' },
      { type: 'forca', name: 'Ponte de glúteos', sets: 2, seconds: 45 },
    ] });
    expect([hollow.repUnit, hollow.sets.length, hollow.sets[0].plan.reps]).toEqual(['s', 3, '30']);
    expect([ponte.repUnit, ponte.sets.length, ponte.sets[0].plan.reps]).toEqual(['s', 2, '45']);
  });
});

/* Revisão do c4fa1fa9: «Elevação de pernas em suspensão 3×12» é de reps — nunca «12 s». */
describe('exercisesFromPrescription — falso isométrico', () => {
  it('Elevação de pernas em suspensão 3×12 fica em reps', async () => {
    const { exercisesFromPrescription } = await import('./planPrefill');
    const [ex] = exercisesFromPrescription({ blocks: [{ type: 'forca', name: 'Elevação de pernas em suspensão', sets: 3, reps: 12 }] });
    expect([ex.repUnit, ex.sets[0].plan.reps]).toEqual([undefined, '12']);
  });
});

/* Seguimento do #118 (dev-back 1a481508): só um isométrico forte lê as reps como segundos. */
describe('exercisesFromPrescription — isométrico ambíguo fica em reps', () => {
  it('«Pallof hold 3×10» abre em reps (10 reps, não 10 s); com seconds no bloco, em segundos', async () => {
    const { exercisesFromPrescription } = await import('./planPrefill');
    const { repUnitOf } = await import('./gymSets');
    const [pallof, ponte, pallofS, lateral] = exercisesFromPrescription({ blocks: [
      { type: 'forca', name: 'Pallof hold', sets: 3, reps: 10 },
      { type: 'forca', name: 'Glute bridge hold', sets: 2, reps: 12, goal: 'hold 30 s' },
      { type: 'forca', name: 'Pallof hold', sets: 3, seconds: 20 },
      { type: 'forca', name: 'Prancha lateral', sets: 2, reps: 30 },
    ] });
    expect([pallof.repUnit, repUnitOf(pallof), pallof.sets[0].plan.reps]).toEqual(['reps', 'reps', '10']);
    expect([repUnitOf(ponte), ponte.sets[0].plan.reps]).toEqual(['reps', '12']);
    expect([repUnitOf(pallofS), pallofS.sets[0].plan.reps]).toEqual(['s', '20']);
    expect([repUnitOf(lateral), lateral.sets[0].plan.reps]).toEqual(['s', '30']);
  });
});
