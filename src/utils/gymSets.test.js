import { describeDuration } from './run';
import { describe, it, expect } from 'vitest';
import { parseDurationInput, formatDurationInput, flattenExercises, describeSavedSet, exercisesFromPreview, mergePreview, podarLidos } from './gymSets';

describe('parseDurationInput', () => {
  // A regra única dos tempos (17.ª crítica, P2): até três algarismos são minutos, quatro ou mais o cronómetro.
  it('«90» são 1h30; «4500» é 45:00; «15128» é 1:51:28; «9999» não é um tempo', () => {
    expect(parseDurationInput('90')).toBe(5400);
    expect(parseDurationInput('4500')).toBe(2700);
    expect(parseDurationInput('15128')).toBe(6688);
    expect(parseDurationInput('9999')).toBeNull();
  });
  it('lê minutos, mm:ss e hh:mm:ss', () => {
    expect(parseDurationInput('45')).toBe(2700);
    expect(parseDurationInput('45m')).toBe(2700);
    expect(parseDurationInput('45:30')).toBe(2730);
    expect(parseDurationInput('1:05:10')).toBe(3910);
  });
  it('vazio ou lixo dá null', () => {
    expect(parseDurationInput('  ')).toBeNull();
    expect(parseDurationInput('abc')).toBeNull();
  });
});

describe('parseDurationInput · horas e minutos (9.ª crítica)', () => {
  it.each([
    ['45 min', 2700], ['45min', 2700], ['1h', 3600], ['1h30', 5400], ['1h30m', 5400], ['1 h 30 min', 5400],
    ['1 hora e 30 minutos', 5400], ['1,5 h', 5400], ['1m30s', 90], ['90', 5400], ['1:30', 90],
  ])('«%s»', (text, secs) => expect(parseDurationInput(text)).toBe(secs));
  it.each(['1h30x', 'uma hora', '45 kg', '1:75', '45:', '-45', '0', '1h 2h', 'h'])('«%s» não se lê', (text) => expect(parseDurationInput(text)).toBeNull());
  it('o que uma sessão gravada mostra ao editar lê-se igual', () => {
    for (const s of [45, 90, 2730, 3600, 3910, 90000]) expect(parseDurationInput(formatDurationInput(s))).toBe(s);
  });
  it('o valor lido, por extenso', () => {
    expect(describeDuration(5400)).toBe('1 h 30 min');
    expect(describeDuration(90)).toBe('1 min 30 s');
    expect(describeDuration(null)).toBe('');
  });
});

describe('formatDurationInput', () => {
  it('é o inverso do parse', () => {
    expect(formatDurationInput(2730)).toBe('45:30');
    expect(formatDurationInput(3910)).toBe('1:05:10');
    expect(formatDurationInput(0)).toBe('');
    expect(formatDurationInput(null)).toBe('');
  });
});

describe('flattenExercises', () => {
  it('achata exercícios em linhas e salta nomes vazios e séries sem dados', () => {
    const rows = flattenExercises([
      { name: ' Prensa ', sets: [{ reps: '10', weight: '80' }, { reps: '', weight: '' }, { reps: '8', weight: '' }] },
      { name: '  ', sets: [{ reps: '5', weight: '5' }] },
    ]);
    expect(rows).toEqual([
      { exercise_name: 'Prensa', set_index: 0, reps: 10, weight: 80 },
      { exercise_name: 'Prensa', set_index: 2, reps: 8, weight: null },
    ]);
  });
});

describe('registo unificado — exercícios', async () => {
  const { exercisesFromSession, renameExercise, newExercise, newSet, buildExercisesMeta, flattenExercises: flat } = await import('./gymSets');

  it('exercisesFromSession: agrupa, lê o objetivo do exercises_meta e reconhece o cardio', () => {
    const ex = exercisesFromSession({
      exercises_meta: [{ name: 'Prensa', goal: 'descida em 3 s', block_type: 'forca' }],
      workout_session_sets: [
        { id: 'a', exercise_name: 'Prensa', set_index: 1, reps: 8, weight: 85 },
        { id: 'b', exercise_name: 'Prensa', set_index: 0, reps: 10, weight: 80 },
        { id: 'c', exercise_name: 'Remo', set_index: 0, reps: null, weight: null, duration_seconds: 600, distance_km: 2 },
      ],
    });
    expect(ex.map(e => [e.name, e.type, e.goal])).toEqual([['Prensa', 'forca', 'descida em 3 s'], ['Remo', 'cardio', '']]);
    expect(ex[0].sets.map(s => s.reps)).toEqual([10, 8]);
    expect(ex[1].sets[0]).toMatchObject({ durationMin: '10', distance: '2000' });
    expect(ex[1].fields).toEqual(['duration', 'distance']);
  });

  it('ida e volta: o remo em metros grava-se em km', () => {
    const [remo] = exercisesFromSession({ workout_session_sets: [{ exercise_name: 'Remo', set_index: 0, duration_seconds: 600, distance_km: 2 }] });
    expect(flat([remo])).toEqual([{ exercise_name: 'Remo', set_index: 0, reps: null, weight: null, duration_seconds: 600, distance_km: 2, laps: null }]);
  });

  it('renameExercise: um exercício vazio passa a cardio; com valores não mexe', () => {
    expect(renameExercise(newExercise({ type: 'forca' }), 'Elíptica').type).toBe('cardio');
    const cheio = newExercise({ type: 'forca', sets: [newSet({ reps: '10' })] });
    expect(renameExercise(cheio, 'Elíptica').type).toBe('forca');
  });

  it('buildExercisesMeta: um por nome, sem vazios', () => {
    const meta = buildExercisesMeta([newExercise({ name: 'Supino', type: 'forca', goal: ' RIR 2 ' }), newExercise({ name: 'supino' }), newExercise({ name: '' })]);
    expect(meta).toEqual([{ name: 'Supino', goal: 'RIR 2', block_type: 'forca', rep_unit: 'reps', plan_block_index: null, goal_met: null }]);
  });
});

describe('ler prints e notas para o formulário (F2)', async () => {
  const { mergePreview, exercisesFromPreview, readSummary, newExercise, newSet } = await import('./gymSets');
  const form = (over = {}) => ({ kind: 'forca', categories: [], classTypes: [], name: '', durationStr: '', calories: '', avgHr: '', maxHr: '', exertion: '', exercises: [], ...over });
  const PREVIEW = {
    session_name: 'Pernas', categories: ['Pernas Inferiores'], class_types: [],
    metrics: { duration_seconds: 3000, calories_kcal: 400, avg_hr: null, max_hr: 150, exertion: 7 },
    exercises: [
      { name: 'Extensões de pernas', type: 'forca', plan_block_index: 0, sets: [{ reps: 12, weight: 40 }, { reps: 12, weight: 40 }] },
      { name: 'Bicicleta', type: 'cardio', plan_block_index: null, sets: [{ duration_seconds: 1200, distance_km: 8 }] },
    ],
  };

  it('exercisesFromPreview: força com séries, cardio com tempo/km, e o objetivo vem do plano pelo índice', () => {
    const [ext, bike] = exercisesFromPreview(PREVIEW, [{ name: 'Extensões de pernas', goal: 'chegar às 12' }]);
    expect(ext).toMatchObject({ name: 'Extensões de pernas', type: 'forca', goal: 'chegar às 12', planBlockIndex: 0 });
    expect(ext.sets.map(s => [s.reps, s.weight])).toEqual([[12, 40], [12, 40]]);
    expect(bike).toMatchObject({ type: 'cardio', fields: ['duration', 'distance'] });
    expect(bike.sets[0]).toMatchObject({ durationMin: '20', distance: '8' });
  });

  it('o remo lido em km volta a metros no formulário', () => {
    const [remo] = exercisesFromPreview({ exercises: [{ name: 'Remo', type: 'cardio', sets: [{ duration_seconds: 600, distance_km: 2 }] }] });
    expect(remo.sets[0].distance).toBe('2000');
    expect(remo.distanceUnit).toBe('m');
  });

  it('mergePreview: formulário vazio recebe tudo e conta', () => {
    const r = mergePreview(form(), PREVIEW);
    expect(r.patch).toMatchObject({ categories: ['Pernas Inferiores'], name: 'Pernas', durationStr: '50:00', calories: '400', maxHr: '150', exertion: 7 });
    expect(r.patch.avgHr).toBeUndefined();
    expect(r).toMatchObject({ exercises: 2, metrics: 4 });
    expect(r.patch.exercises).toHaveLength(2);
  });

  it('mergePreview: o que o atleta escreveu ganha à leitura', () => {
    const mine = newExercise({ name: 'extensoes de pernas', type: 'forca', sets: [newSet({ reps: '10', weight: '35' })] });
    const r = mergePreview(form({ categories: ['Ombros'], name: 'Meu treino', durationStr: '40m', exercises: [mine] }), PREVIEW);
    expect(r.patch.categories).toBeUndefined();
    expect(r.patch.name).toBeUndefined();
    expect(r.patch.durationStr).toBeUndefined();
    expect(r.patch.exercises.map(e => e.name)).toEqual(['extensoes de pernas', 'Bicicleta']);
    expect(r).toMatchObject({ exercises: 1, skipped: 1 });
  });

  it('mergePreview: #127 — a duração do print substitui a prevista no plano; sem duração lida, a do plano fica', () => {
    expect(mergePreview(form({ durationStr: '45', durationAuto: true }), PREVIEW).patch.durationStr).toBe('50:00');
    expect(mergePreview(form({ durationStr: '45', durationAuto: true }), { ...PREVIEW, metrics: {} }).patch.durationStr).toBeUndefined();
  });

  it('mergePreview: uma linha em branco deixada aberta sai quando entram exercícios', () => {
    const r = mergePreview(form({ exercises: [newExercise({ type: 'forca' })] }), PREVIEW);
    expect(r.patch.exercises.map(e => e.name)).toEqual(['Extensões de pernas', 'Bicicleta']);
  });

  it('readSummary: a frase certa em cada caso', () => {
    expect(readSummary({ exercises: 3, metrics: 1, skipped: 0 }, 'foto')).toMatch(/Li 3 exercícios e 1 métrica\. Revê/);
    expect(readSummary({ exercises: 0, metrics: 0, skipped: 2 }, 'foto')).toMatch(/já tens esses exercícios/);
    expect(readSummary({ exercises: 0, metrics: 0, skipped: 0 }, 'foto')).toMatch(/Não consegui ler/);
    expect(readSummary({ exercises: 0, metrics: 0, skipped: 0 }, 'notas')).toMatch(/3x12 extensões/);
  });
});

describe('séries do plano: a sugestão segue a carga usada (N10), e o peso entra ao escrever as repetições (21.ª crítica, n.º 11)', async () => {
  const { flattenExercises, nudgeSet, setSuggestion, toggleSetDone, typeSetValue, weightHint, newExercise, newSet, lockerIndex } = await import('./gymSets');
  const LOCKER = lockerIndex([{ name: 'Prensa', name_key: 'prensa', last_weight: 100, last_reps: 10 }]);
  const ex = () => newExercise({ name: 'Prensa', type: 'forca', planBlockIndex: 0, sets: [
    newSet({ plan: { reps: '12', weight: '' }, reps: '10', weight: '110' }),
    newSet({ plan: { reps: '12', weight: '' } }),
  ] });

  it('a série 2 sugere as reps do plano com a carga que ele usou na 1', () => {
    expect(setSuggestion(ex(), 1, LOCKER.get('prensa'))).toEqual({ reps: '12', weight: '110' });
  });

  const last = LOCKER.get('prensa');
  const so = (over = {}) => newExercise({ name: 'Prensa', type: 'forca', sets: [newSet(over)] });
  const vai = (e) => flattenExercises([e]).map((r) => [r.reps, r.weight]);

  it('escrever as repetições, pelo campo ou pelos botões, põe o peso; apagá-las tira o que entrou sozinho', () => {
    const e = so(); const k = e.sets[0].key;
    const cheia = typeSetValue(e, k, 'reps', '9', last);
    expect(vai(cheia)).toEqual([[9, 100]]);
    expect(vai(nudgeSet(e, k, 'reps', 1, last))).toEqual([[11, 100]]);
    expect(vai(typeSetValue(cheia, k, 'reps', '', last))).toEqual([]);
    expect(vai(typeSetValue(typeSetValue(cheia, k, 'weight', '90', last), k, 'reps', '', last))).toEqual([[null, 90]]);
  });

  it('o peso apagado não volta: nem com as repetições, nem com o ✓, nem depois do rascunho', () => {
    const e = so(); const k = e.sets[0].key;
    const apagado = JSON.parse(JSON.stringify(typeSetValue(typeSetValue(e, k, 'reps', '9', last), k, 'weight', '', last)));
    expect(vai(typeSetValue(apagado, k, 'reps', '8', last))).toEqual([[8, null]]);
    expect(vai(toggleSetDone(apagado, k, last))).toEqual([[9, null]]);
    expect(weightHint(typeSetValue(apagado, k, 'reps', '', last), 0, last)).toBe('');
  });

  it('a editar um treino gravado não há sugestão nenhuma: nem à vista, nem pelo ✓, nem pelos botões', () => {
    const e = so(); const k = e.sets[0].key; const o = { saved: true };
    expect(setSuggestion(e, 0, last, o)).toBeNull();
    expect(weightHint(e, 0, last, o)).toBe('');
    expect(vai(toggleSetDone(e, k, last, o))).toEqual([]);
    expect(vai(nudgeSet(e, k, 'reps', 1, last, o))).toEqual([[1, null]]);
    expect(vai(nudgeSet(e, k, 'weight', 2.5, last, o))).toEqual([[null, 2.5]]);
  });

  it('a editar um treino gravado o peso não entra sozinho', () => {
    const e = so({ reps: '10' }); const k = e.sets[0].key;
    expect(vai(typeSetValue(e, k, 'reps', '12', last, { saved: true }))).toEqual([[12, null]]);
    expect(vai(toggleSetDone(e, k, last, { saved: true }))).toEqual([[10, null]]);
  });
});

describe('goal_met misto no exercises_meta (decisão 9)', async () => {
  const { buildExercisesMeta, newExercise, exercisesFromSession } = await import('./gymSets');
  it('só o qualitativo leva o que ele confirmou; o mensurável vai null (a Carol julga)', () => {
    const meta = buildExercisesMeta([
      { ...newExercise({ name: 'Supino', type: 'forca', goal: 'descida em 3 s' }), goalMet: true },
      { ...newExercise({ name: 'Prensa', type: 'forca', goal: 'chegar às 12 reps' }), goalMet: true },
      newExercise({ name: 'Remo sentado', type: 'forca', goal: 'descida em 2 s' }),
    ]);
    expect(meta.map(m => m.goal_met)).toEqual([true, null, null]);
  });
  it('editar uma sessão traz de volta o que ele confirmou', () => {
    const [ex] = exercisesFromSession({
      exercises_meta: [{ name: 'Supino', goal: 'descida em 3 s', block_type: 'forca', goal_met: false }],
      workout_session_sets: [{ id: 'a', exercise_name: 'Supino', set_index: 0, reps: 8, weight: 50 }],
    });
    expect(ex.goalMet).toBe(false);
  });
});

describe('afinação da máquina no exercises_meta (decisão 10)', async () => {
  const { buildExercisesMeta, newExercise } = await import('./gymSets');
  it('só vai quando ele a escreveu (ou apagou); senão fica de fora', () => {
    const meta = buildExercisesMeta([
      newExercise({ name: 'Leg Press', type: 'forca' }),
      { ...newExercise({ name: 'Supino', type: 'forca' }), machineSettings: ' banco furo 5 ' },
      { ...newExercise({ name: 'Remo sentado', type: 'forca' }), machineSettings: '' },
    ]);
    expect('machine_settings' in meta[0]).toBe(false);
    expect(meta[1].machine_settings).toBe('banco furo 5');
    expect(meta[2].machine_settings).toBe('');
  });
});

describe('describeSavedSet — a série gravada no cartão (bug #73)', () => {
  it('força: reps × kg', () => {
    expect(describeSavedSet({ reps: 12, weight: 40 })).toBe('12 reps × 40 kg');
    expect(describeSavedSet({ reps: 15, weight: null })).toBe('15 reps');
    expect(describeSavedSet({ reps: null, weight: 20 })).toBe('20 kg');
  });

  it('cardio: o tempo e os km que a passadeira de 2026-10-19 tinha (318 s, 1 km), não "reps × kg"', () => {
    const passadeira = { reps: null, weight: null, duration_seconds: 318, distance_km: '1', laps: null };
    expect(describeSavedSet(passadeira)).toBe('5 min 18 s · 1 km');
    expect(describeSavedSet(passadeira)).not.toMatch(/reps|kg/);
  });

  it('cardio: minutos certos, metros, voltas, vírgula decimal', () => {
    expect(describeSavedSet({ duration_seconds: 1200 })).toBe('20 min');
    expect(describeSavedSet({ duration_seconds: 45 })).toBe('45 s');
    expect(describeSavedSet({ distance_km: 0.4, laps: 16 })).toBe('400 m · 16 voltas');
    expect(describeSavedSet({ distance_km: 5.25, duration_seconds: 1800, laps: 1 })).toBe('30 min · 5,25 km · 1 volta');
  });

  it('sem nada: um traço, nunca "undefined"', () => {
    expect(describeSavedSet({})).toBe('—');
    expect(describeSavedSet(null)).toBe('—');
  });
});

describe('exercisesFromPreview — nomeado sem números (bug #67)', () => {
  it('força sem séries lidas entra com uma série vazia', () => {
    const [ex] = exercisesFromPreview({ exercises: [{ name: 'Gémeos', type: 'forca', plan_block_index: null, sets: [] }] });
    expect(ex.name).toBe('Gémeos');
    expect(ex.sets).toHaveLength(1);
    expect(ex.sets[0]).toMatchObject({ reps: '', weight: '' });
  });
});

/* #118 (2026-11-10, o Rui: «No hollow não são 30 reps mas sim segundos»): os isométricos contam-se
   em segundos — gravados em duration_seconds, com reps a null. */
describe('gymSets — isométricos em segundos (#118)', () => {
  it('pelo nome: hollow, prancha, wall sit, dead hang… sim; agachamento e supino não', async () => {
    const { isIsometricName, repUnitOf, secondsFromGoal } = await import('./gymSets');
    for (const n of ['Hollow hold', 'Hollow body', 'Prancha lateral', 'Plank', 'Wall sit', 'Agachamento na parede', 'Dead hang', 'Suspensão na barra', 'L-sit', 'Isométrico de glúteo']) {
      expect(isIsometricName(n)).toBe(true);
    }
    for (const n of ['Agachamento', 'Supino', 'Leg press', 'Remo', 'Elevação de gémeos']) expect(isIsometricName(n)).toBe(false);
    // O classificador do servidor (@formulas/isometric.ts): «Superman» sozinho é de reps; a cadeirinha
    // e o superman hold são isométricos; com movimento (toques, jacks, rocks), não.
    for (const n of ['Cadeirinha', 'Superman hold', 'Agachamento isométrico na parede']) expect([n, isIsometricName(n)]).toEqual([n, true]);
    for (const n of ['Superman', 'Prancha com toque nos ombros', 'Plank jacks', 'Hollow body rocks']) expect([n, isIsometricName(n)]).toEqual([n, false]);
    expect(repUnitOf({ name: 'Hollow hold' })).toBe('s');
    expect(repUnitOf({ name: 'Hollow hold', repUnit: 'reps' })).toBe('reps');
    expect(repUnitOf({ name: 'Supino', repUnit: 's' })).toBe('s');
    expect([secondsFromGoal('hold 30 s'), secondsFromGoal('45 segundos de cada lado'), secondsFromGoal('3 séries')]).toEqual([30, 45, null]);
  });

  it('grava em duration_seconds (reps null); relê-se em segundos ao editar', async () => {
    const { newExercise, newSet, flattenExercises, exercisesFromSession } = await import('./gymSets');
    const hollow = newExercise({ name: 'Hollow hold', sets: [newSet({ reps: '30' }), newSet({ reps: '25' }), newSet()] });
    const rows = flattenExercises([hollow, newExercise({ name: 'Supino', sets: [newSet({ reps: '10', weight: '40' })] })]);
    expect(rows).toEqual([
      { exercise_name: 'Hollow hold', set_index: 0, reps: null, weight: null, duration_seconds: 30 },
      { exercise_name: 'Hollow hold', set_index: 1, reps: null, weight: null, duration_seconds: 25 },
      { exercise_name: 'Supino', set_index: 0, reps: 10, weight: 40 },
    ]);
    const [ex] = exercisesFromSession({
      exercises_meta: [{ name: 'Hollow hold', block_type: 'forca' }],
      workout_session_sets: rows.slice(0, 2).map((r, i) => ({ ...r, id: `x${i}` })),
    });
    expect([ex.type, ex.repUnit, ex.sets.map((s) => s.reps)]).toEqual(['forca', 's', ['30', '25']]);
    // Sem meta (gravado antes): um isométrico só com tempo é força em segundos, não cardio.
    const [antigo] = exercisesFromSession({ workout_session_sets: [{ exercise_name: 'Prancha', set_index: 0, duration_seconds: 60 }] });
    expect([antigo.type, antigo.repUnit, antigo.sets[0].reps]).toEqual(['forca', 's', '60']);
    // Trocado para reps à mão: grava reps.
    expect(flattenExercises([{ ...hollow, repUnit: 'reps' }])[0]).toEqual({ exercise_name: 'Hollow hold', set_index: 0, reps: 30, weight: null });
  });

  it('a leitura dos prints: séries só com tempo vêm em segundos', async () => {
    const { exercisesFromPreview } = await import('./gymSets');
    const [ex] = exercisesFromPreview({ exercises: [{ name: 'Hollow hold', type: 'forca', sets: [{ duration_seconds: 30 }, { duration_seconds: 30 }] }] });
    expect([ex.repUnit, ex.sets.map((s) => s.reps)]).toEqual(['s', ['30', '30']]);
  });
});

/* Revisão do c4fa1fa9 (#118): os falsos isométricos e a perda de dados ao editar uma sessão antiga. */
describe('gymSets — revisão do #118', () => {
  it('«estático» não é isometria; «suspensão» só sozinha', async () => {
    const { isIsometricName } = await import('./gymSets');
    for (const n of ['Bicicleta estática', 'Bike estática', 'Remo estático', 'Elevação de pernas em suspensão', 'Remada em suspensão', 'Elevação de joelhos em suspensão']) {
      expect([n, isIsometricName(n)]).toEqual([n, false]);
    }
    expect(isIsometricName('Suspensão na barra')).toBe(true);
    expect(isIsometricName('Dead hang')).toBe(true);
  });

  it('uma Bicicleta estática antiga (sem exercises_meta) editada continua cardio e não perde a distância', async () => {
    const { exercisesFromSession, flattenExercises } = await import('./gymSets');
    const rows = [{ id: 'a', exercise_name: 'Bicicleta estática', set_index: 0, duration_seconds: 1200, distance_km: 8.5, laps: null }];
    const [ex] = exercisesFromSession({ workout_session_sets: rows });
    expect(ex.type).toBe('cardio');
    expect(ex.repUnit).toBeUndefined();
    expect(flattenExercises([ex])).toEqual([{ exercise_name: 'Bicicleta estática', set_index: 0, reps: null, weight: null, duration_seconds: 1200, distance_km: 8.5, laps: null }]);
    const [remo] = exercisesFromSession({ workout_session_sets: [{ id: 'b', exercise_name: 'Remo estático', set_index: 0, duration_seconds: 600, distance_km: 2 }] });
    expect(remo.type).toBe('cardio');
  });

  it('Elevação de pernas em suspensão fica em reps: grava reps 12, nunca 12 s', async () => {
    const { newExercise, newSet, flattenExercises, repUnitOf } = await import('./gymSets');
    const ex = newExercise({ name: 'Elevação de pernas em suspensão', sets: [newSet({ reps: '12' })] });
    expect(repUnitOf(ex)).toBe('reps');
    expect(flattenExercises([ex])).toEqual([{ exercise_name: 'Elevação de pernas em suspensão', set_index: 0, reps: 12, weight: null }]);
  });

  it('a unidade vai no exercises_meta (rep_unit) e manda ao reabrir — em segundos só com peso', async () => {
    const { newExercise, newSet, buildExercisesMeta, exercisesFromSession } = await import('./gymSets');
    const meta = buildExercisesMeta([
      newExercise({ name: 'Prancha com peso', repUnit: 's', sets: [newSet({ weight: '10' })] }),
      newExercise({ name: 'Supino', sets: [newSet({ reps: '10' })] }),
      newExercise({ name: 'Bicicleta', type: 'cardio' }),
    ]);
    expect(meta.map((m) => m.rep_unit)).toEqual(['s', 'reps', undefined]);
    const [ex] = exercisesFromSession({
      exercises_meta: [meta[0]],
      workout_session_sets: [{ id: 'p', exercise_name: 'Prancha com peso', set_index: 0, reps: null, weight: 10, duration_seconds: null }],
    });
    expect([ex.repUnit, ex.sets[0].weight]).toEqual(['s', 10]);
  });
});

/* Revisão do bloco A, 2: lido ou escrito no ginásio. */
describe('mergePreview: lido ou escrito', () => {
  const forma = (over = {}) => ({ kind: 'forca', categories: [], classTypes: [], name: '', durationStr: '', durationAuto: false, calories: '', avgHr: '', maxHr: '', exertion: '', exercises: [], ...over });
  const pv = (over = {}) => ({ session_name: null, categories: [], class_types: [], metrics: {}, exercises: [], ...over });
  const ex = (name, reps) => ({ name, type: 'forca', plan_block_index: null, sets: [{ reps, weight: 40 }] });

  it('reler: um lido intacto dá lugar ao novo; um escrito fica e conta como teu', () => {
    const a = mergePreview(forma(), pv({ metrics: { avg_hr: 160, calories_kcal: 500 }, exercises: [ex('Prensa', 10)] }));
    const f1 = forma({ avgHr: a.patch.avgHr, calories: a.patch.calories, exercises: a.patch.exercises });
    const f2 = { ...f1, calories: '520' }; // ele mexe nas calorias
    const b = mergePreview(f2, pv({ metrics: { avg_hr: 150, calories_kcal: 480 }, exercises: [ex('Prensa', 12)] }), [], { fromRead: a.fromRead, readExercises: a.readExercises });
    expect(b.patch.avgHr).toBe('150');
    expect(b.patch.calories).toBeUndefined();
    expect(b.patch.exercises.map((e) => [e.name, e.sets[0].reps])).toEqual([['Prensa', 12]]);
    expect(b.fromRead).toEqual({ avgHr: '150' });
  });

  it('o exercício que ele mexeu fica, mesmo com o mesmo nome na leitura nova', () => {
    const a = mergePreview(forma(), pv({ exercises: [ex('Prensa', 10)] }));
    const mexido = { ...a.patch.exercises[0], sets: [{ ...a.patch.exercises[0].sets[0], reps: '11' }] };
    const b = mergePreview(forma({ exercises: [mexido] }), pv({ exercises: [ex('Prensa', 12)] }), [], { fromRead: a.fromRead, readExercises: a.readExercises });
    expect((b.patch.exercises || [mexido]).map((e) => e.sets[0].reps)).toEqual(['11']);
    expect(b.skipped).toBe(1);
  });

  it('um print da leitura saiu (gone): os lidos intactos que a nova não traz também saem', () => {
    const a = mergePreview(forma(), pv({ metrics: { avg_hr: 160 }, exercises: [ex('Prensa', 10), ex('Remada', 8)] }));
    const f1 = forma({ avgHr: a.patch.avgHr, exercises: a.patch.exercises });
    const b = mergePreview(f1, pv({ exercises: [ex('Prensa', 12)] }), [], { fromRead: a.fromRead, readExercises: a.readExercises, gone: true });
    expect(b.patch.avgHr).toBe('');
    expect(b.patch.exercises.map((e) => e.name)).toEqual(['Prensa']);
  });

  /* Revisão do bloco A, print trocado, 1: a assinatura só via nome, tipo e séries; o objetivo escrito no «Como
     se faz» saía na leitura seguinte. */
  it.each([
    ['o objetivo', { goal: '3x10 a 40 kg' }],
    ['o «Cumpriste o objetivo?»', { goalMet: true }],
    ['a unidade das repetições', { repUnit: 's' }],
    ['a unidade da distância', { distanceUnit: 'm' }],
  ])('%s escrito no exercício lido conta como dele: a leitura seguinte não o tira', (_n, mudanca) => {
    const a = mergePreview(forma(), pv({ exercises: [ex('Prensa', 10)] }));
    const mexido = { ...a.patch.exercises[0], ...mudanca };
    const b = mergePreview(forma({ exercises: [mexido] }), pv({ exercises: [ex('Prensa', 12)] }), [], { fromRead: a.fromRead, readExercises: a.readExercises });
    const fica = b.patch.exercises || [mexido];
    expect(fica).toHaveLength(1);
    expect(fica[0]).toMatchObject(mudanca);
  });

  /* Revisão do bloco A, print trocado, 2: dois blocos do mesmo nome; corrigir o primeiro e reler fazia sair o
     segundo, que não voltava. */
  it('dois blocos do mesmo nome: corrigir o primeiro e reler deixa os dois', () => {
    const cardio = (min) => ({ name: 'Passadeira', type: 'cardio', plan_block_index: null, sets: [{ duration_seconds: min * 60 }] });
    const leitura = pv({ exercises: [cardio(10), ex('Prensa', 10), cardio(5)] });
    const a = mergePreview(forma(), leitura);
    const [p1, prensa, p2] = a.patch.exercises;
    const corrigido = { ...p1, sets: [{ ...p1.sets[0], durationMin: '12' }] };
    const b = mergePreview(forma({ exercises: [corrigido, prensa, p2] }), leitura, [], { fromRead: a.fromRead, readExercises: a.readExercises });
    const fica = b.patch.exercises || [corrigido, prensa, p2];
    // Os lidos substituídos entram no fim, como antes; o que conta é ficarem os três.
    expect(fica.map((e) => `${e.name} ${e.sets[0].durationMin || e.sets[0].reps}`).sort()).toEqual(['Passadeira 12', 'Passadeira 5', 'Prensa 10']);
  });

  it('dois blocos lidos e uma leitura nova só com um: o outro, sem substituto, fica', () => {
    const cardio = (min) => ({ name: 'Passadeira', type: 'cardio', plan_block_index: null, sets: [{ duration_seconds: min * 60 }] });
    const a = mergePreview(forma(), pv({ exercises: [cardio(10), cardio(5)] }));
    const b = mergePreview(forma({ exercises: a.patch.exercises }), pv({ exercises: [cardio(8)] }), [], { fromRead: a.fromRead, readExercises: a.readExercises });
    // Cada um no seu lugar (2.ª ronda): o 1.º lugar dá lugar ao 8, o 2.º, que a leitura não traz, fica.
    expect(b.patch.exercises.map((e) => e.sets[0].durationMin)).toEqual(['8', '5']);
    // Com o print saído (gone), saem os dois e fica só o da leitura nova.
    const c = mergePreview(forma({ exercises: a.patch.exercises }), pv({ exercises: [cardio(8)] }), [], { fromRead: a.fromRead, readExercises: a.readExercises, gone: true });
    expect(c.patch.exercises.map((e) => e.sets[0].durationMin)).toEqual(['8']);
  });

  /* Revisão do bloco A, print trocado, 2.ª ronda: cada exercício lido tem o seu lugar (o nome lido e a ordem entre
     os lidos desse nome); a leitura nova compara lugar com lugar. */
  describe('os lugares dos blocos lidos', () => {
    const P = (kg) => ({ name: 'Supino', type: 'forca', plan_block_index: null, sets: [{ reps: 8, weight: kg }] });
    const pesos = (list) => list.map((e) => String(e.sets[0].weight));
    const mexe = (list, i, kg) => list.map((e, j) => (j === i ? { ...e, sets: [{ ...e.sets[0], weight: kg }] } : e));
    const reler = (antes, lista, leitura, opts = {}) => mergePreview(forma({ exercises: lista }), pv({ exercises: leitura }), [], { fromRead: antes.fromRead, readExercises: antes.readExercises, ...opts });
    it.each([
      ['10,5 com o 5 a 6, lido 10,5', [10, 5], 1, 6, [10, 5], ['10', '6']],
      ['10,5,3 com o 5 a 6, lido 10,5,3', [10, 5, 3], 1, 6, [10, 5, 3], ['10', '6', '3']],
      ['10,5,3 com o 3 a 4, lido 10,5,3', [10, 5, 3], 2, 4, [10, 5, 3], ['10', '5', '4']],
      ['10,5 intactos, lido só 10', [10, 5], null, null, [10], ['10', '5']],
    ])('%s', (_n, primeira, i, kg, segunda, fica) => {
      const a = mergePreview(forma(), pv({ exercises: primeira.map(P) }));
      const lista = i === null ? a.patch.exercises : mexe(a.patch.exercises, i, kg);
      const b = reler(a, lista, segunda.map(P));
      expect(pesos(b.patch.exercises || lista)).toEqual(fica);
    });
    it('um lido intacto é substituído no mesmo sítio da lista', () => {
      const a = mergePreview(forma(), pv({ exercises: [P(10), ex('Prensa', 10)] }));
      const b = reler(a, a.patch.exercises, [P(12)]);
      expect(b.patch.exercises.map((e) => e.name)).toEqual(['Supino', 'Prensa']);
      expect(pesos(b.patch.exercises.slice(0, 1))).toEqual(['12']);
    });
    it('mudar o nome a um lido não traz o original de volta', () => {
      const a = mergePreview(forma(), pv({ exercises: [P(10)] }));
      const renomeado = { ...a.patch.exercises[0], name: 'Supino inclinado' };
      const b = reler(a, [renomeado], [P(10)]);
      expect((b.patch.exercises || [renomeado]).map((e) => e.name)).toEqual(['Supino inclinado']);
    });
    it('o lugar mudado fica dele nas leituras seguintes, e um lugar que a nova não traz sai com o print (gone)', () => {
      const a = mergePreview(forma(), pv({ exercises: [P(10), P(5)] }));
      const l1 = mexe(a.patch.exercises, 0, 11);
      const b = reler(a, l1, [P(10), P(5)]);
      const l2 = b.patch.exercises || l1;
      expect(pesos(l2)).toEqual(['11', '5']);
      const c = reler(b, l2, [P(9)]);
      expect(pesos(c.patch.exercises || l2)).toEqual(['11', '5']);
      // Com o print saído (3.ª ronda, 2), o novo que sobra não casa pela ordem: entra; o 5 intacto que não veio sai.
      const d = reler(b, l2, [P(9)], { gone: true });
      expect(pesos(d.patch.exercises || l2)).toEqual(['11', '9']);
    });
    /* Revisão do print trocado, 3.ª ronda, 2: dois blocos com o mesmo nome casam primeiro pelo valor lido (a
       assinatura de quando foi lido, também nos que ele mudou depois), e o resto pela ordem, sem print saído. */
    it.each([
      ['10,5, relê só o 5', [10, 5], null, null, [5], false, ['10', '5']],
      ['10,5 com o 5 a 6, sai o print do 10, relê o 5', [10, 5], 1, 6, [5], true, ['6']],
      ['10,5 com o 10 a 11, sai o print do 10, relê o 5', [10, 5], 0, 11, [5], true, ['11', '5']],
      ['10 lido e mudado para 11, junta um print com o 5, sai o primeiro, relê o 5', [10], 0, 11, [5], true, ['11', '5']],
    ])('pelo valor lido: %s', (_n, primeira, i, kg, segunda, gone, fica) => {
      const a = mergePreview(forma(), pv({ exercises: primeira.map(P) }));
      const lista = i === null ? a.patch.exercises : mexe(a.patch.exercises, i, kg);
      const b = reler(a, lista, segunda.map(P), { gone });
      expect(pesos(b.patch.exercises || lista)).toEqual(fica);
    });
    it('o caminho contrário: sem print saído, o que sobra casa pela ordem (10,5 com o 10 a 11, relê 9: 11 e 5)', () => {
      const a = mergePreview(forma(), pv({ exercises: [P(10), P(5)] }));
      const lista = mexe(a.patch.exercises, 0, 11);
      const b = reler(a, lista, [P(9)]);
      expect(pesos(b.patch.exercises || lista)).toEqual(['11', '5']);
    });
    it('as marcas que ficam não repetem a ordem das novas (uma terceira leitura casa bem)', () => {
      const a = mergePreview(forma(), pv({ exercises: [P(10), P(5)] }));
      const lista = mexe(a.patch.exercises, 0, 11);
      const b = reler(a, lista, [P(5)], { gone: true });
      const l2 = b.patch.exercises || lista;
      const ords = Object.values(b.readExercises).map((m) => `${m.name}#${m.ord}`);
      expect(new Set(ords).size).toBe(ords.length);
      const c = reler(b, l2, [P(5)]);
      expect(pesos(c.patch.exercises || l2)).toEqual(['11', '5']);
    });
    it('um escrito de raiz com o mesmo nome segue a regra de antes: conta como um dos que chegam', () => {
      const meu = { ...mergePreview(forma(), pv({ exercises: [P(20)] })).patch.exercises[0] };
      const b = mergePreview(forma({ exercises: [meu] }), pv({ exercises: [P(10), P(5)] }));
      expect(pesos(b.patch.exercises)).toEqual(['20', '5']);
    });
    it('um rascunho antigo, com as marcas só com a assinatura, continua a funcionar', () => {
      const a = mergePreview(forma(), pv({ exercises: [P(10), P(5)] }));
      const antigas = Object.fromEntries(Object.entries(a.readExercises).map(([k, m]) => [k, m.sig]));
      const lista = mexe(a.patch.exercises, 1, 6);
      const b = mergePreview(forma({ exercises: lista }), pv({ exercises: [P(10), P(5)] }), [], { readExercises: antigas });
      expect(pesos(b.patch.exercises || lista)).toEqual(['10', '6']);
    });
  });

  it('um campo lido que ele mudou e voltou ao valor lido continua dele (podarLidos)', () => {
    const fr = { avgHr: '150', calories: '400' };
    expect(podarLidos({ avgHr: '150', calories: '400' }, fr)).toBe(fr);
    expect(podarLidos({ avgHr: '151', calories: '400' }, fr)).toEqual({ calories: '400' });
  });

  it('uma leitura sem nada não mexe em nada', () => {
    const a = mergePreview(forma(), pv({ metrics: { avg_hr: 160 } }));
    const b = mergePreview(forma({ avgHr: '160' }), pv(), [], { fromRead: a.fromRead, gone: true });
    expect(b.patch).toEqual({});
    expect(b.fromRead).toEqual({ avgHr: '160' });
  });
});
