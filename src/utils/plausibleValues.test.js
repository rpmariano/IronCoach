import { describe, it, expect } from 'vitest';
import { clockProblem, goalTimeText, raceGoalProblem, declaredRaceProblems, weeklyHabitProblems, runTimeProblem, bodyMetricProblem, gymValueProblem, gymIsEmpty, goalValueProblem, gymValueProblems } from './plausibleValues';

const LABELS = [
  { key: 'weight_kg', label: 'Peso', unit: 'kg' },
  { key: 'body_fat_pct', label: 'Gordura corporal', unit: '%' },
  { key: 'muscle_mass_kg', label: 'Massa muscular', unit: 'kg' },
];
const supino = (weight, reps = 5, name = 'Supino', extra = {}) => [{ key: 'e1', name, type: 'forca', sets: [{ key: 's1', weight, reps }], ...extra }];

describe('runTimeProblem: uma corrida qualquer', () => {
  it('10 km em 12:00 não passa e sugere 1:12:00 (faltou a hora)', () => {
    const p = runTimeProblem({ text: '12:00', distanceKm: 10 });
    expect(p.message).toBe('12:00 em 10 km dá 1:12 /km. Querias dizer 1:12:00?');
    expect(p.suggestion).toEqual({ seconds: 4320, text: '1:12:00' });
  });
  it('10 km em 1:12 (minutos por horas) também sugere 1:12:00', () => {
    expect(runTimeProblem({ text: '1:12', distanceKm: 10 }).suggestion.text).toBe('1:12:00');
  });
  it('sem um tempo provável, pede para confirmar e não inventa', () => {
    const p = runTimeProblem({ text: '20:00', distanceKm: 42.2 });
    expect(p.suggestion).toBeNull();
    expect(p.message).toMatch(/Confirma a distância e o tempo/);
  });
  it.each([
    ['10 km a ritmo de elite', '27:30', 10],
    ['5 km em 14:00', '14:00', 5],
    ['1000 m de séries em 2:30', '2:30', 1],
    ['400 m em 0:55', '0:55', 0.4],
    ['caminhada de 5 km em 1:15:00', '1:15:00', 5],
    ['caminhada muito lenta: 2 km em 1:10:00', '1:10:00', 2],
    ['ultra de 100 km em 24:00:00', '24:00:00', 100],
  ])('aceita %s', (_, text, distanceKm) => {
    expect(runTimeProblem({ text, distanceKm })).toBeNull();
  });
  it('sem distância, ou sem tempo, não há o que dizer', () => {
    expect(runTimeProblem({ text: '12:00', distanceKm: null })).toBeNull();
    expect(runTimeProblem({ text: '', distanceKm: 10 })).toBeNull();
  });
});

describe('bodyMetricProblem', () => {
  it('apanha o zero a mais no peso e a percentagem acima de 100', () => {
    expect(bodyMetricProblem({ weight_kg: '720' }, LABELS)).toMatchObject({ key: 'weight_kg' });
    expect(bodyMetricProblem({ weight_kg: '72', body_fat_pct: '182' }, LABELS)).toMatchObject({ key: 'body_fat_pct', message: 'Gordura corporal: 182% está fora do possível. Escreve um valor entre 2 e 75%.' });
  });
  it('a massa muscular não pode pesar mais do que o corpo', () => {
    expect(bodyMetricProblem({ weight_kg: '60', muscle_mass_kg: '75' }, LABELS).message).toMatch(/mais do que o peso \(60 kg\)/);
  });
  it('aceita os extremos reais e os campos vazios', () => {
    expect(bodyMetricProblem({ weight_kg: '31.5', body_fat_pct: '4' }, LABELS)).toBeNull();
    expect(bodyMetricProblem({ weight_kg: '210', body_fat_pct: '58' }, LABELS)).toBeNull();
    expect(bodyMetricProblem({ weight_kg: '', body_fat_pct: null }, LABELS)).toBeNull();
  });
  it('a editar, um valor antigo em que ninguém mexeu não trava', () => {
    expect(bodyMetricProblem({ weight_kg: '720' }, LABELS, { weight_kg: 720 })).toBeNull();
    expect(bodyMetricProblem({ weight_kg: '721' }, LABELS, { weight_kg: 720 })).not.toBeNull();
  });
});

describe('gymValueProblem', () => {
  it('apanha uma carga com um zero a mais e diz onde está', () => {
    expect(gymValueProblem({ exercises: supino('800') })).toMatchObject({ exerciseKey: 'e1', field: 'gs-kg-s1', message: expect.stringContaining('Supino, série 1: 800 kg') });
  });
  it('aceita um recordista no agachamento e uma prensa pesada', () => {
    expect(gymValueProblem({ exercises: supino('595', 1, 'Agachamento') })).toBeNull();
    expect(gymValueProblem({ exercises: supino('800', 5, 'Prensa de pernas') })).toBeNull();
  });
  it('a FC e a duração impossíveis levam ao campo', () => {
    expect(gymValueProblem({ avgHr: '1450' }).field).toBe('gr-fc-media-bpm');
    expect(gymValueProblem({ durationStr: '9999' }).field).toBe('gr-duracao-ex-43m');
    expect(gymValueProblem({ avgHr: '145', maxHr: 190, calories: '900', durationStr: '1:30:00' })).toBeNull();
  });
});

describe('gymValueProblem · a editar', () => {
  const saved = { avgHr: 25, maxHr: 250, calories: 12000, durationSeconds: 90000, exercises: supino('800') };
  const form = { avgHr: '25', maxHr: 250, calories: '12000', durationStr: '25:00:00', exercises: supino('800') };
  it('os valores antigos em que ninguém mexeu não travam', () => {
    expect(gymValueProblem(form)).not.toBeNull();
    expect(gymValueProblem(form, saved)).toBeNull();
  });
  it('um valor mudado volta a ser verificado', () => {
    expect(gymValueProblem({ ...form, avgHr: '26' }, saved).field).toBe('gr-fc-media-bpm');
    expect(gymValueProblem({ ...form, exercises: supino('900') }, saved).field).toBe('gs-kg-s1');
    expect(gymValueProblem({ ...form, exercises: supino('800', 1, 'Remada') }, saved).exerciseKey).toBe('e1');
  });
});

describe('o que se declara no arranque (10.ª crítica)', () => {
  it('km e dias por semana', () => {
    expect(weeklyHabitProblems({ weekly_km: '9999', days_per_week: '99' })).toEqual({ weekly_km: '9999 km está fora do possível. Escreve um valor entre 0 e 400 km.', days_per_week: '99 está fora do possível. Escreve um valor inteiro entre 0 e 7.' });
    expect(weeklyHabitProblems({ weekly_km: '-5', days_per_week: '2.5' })).toHaveProperty('days_per_week');
    // 37,5 km em 0 dias deixou de passar (18.ª crítica, P2).
    expect(weeklyHabitProblems({ weekly_km: '37,5', days_per_week: '0' })).toHaveProperty('days_per_week');
    expect(weeklyHabitProblems({ weekly_km: '37,5', days_per_week: '3' })).toEqual({});
    expect(weeklyHabitProblems({ weekly_km: '', days_per_week: '' })).toEqual({});
    // E o contrário: 0 km com dias marcados (19.ª crítica). Os km vazios não contam como 0.
    expect(weeklyHabitProblems({ weekly_km: '0', days_per_week: '3' })).toEqual({ weekly_km: 'Com 3 dias por semana, corres alguns quilómetros. Escreve quantos.' });
    expect(weeklyHabitProblems({ weekly_km: '', days_per_week: '3' })).toEqual({});
    expect(weeklyHabitProblems({ weekly_km: '0', days_per_week: '0' })).toEqual({});
  });
  it('a prova: passada, longa de mais, objetivo ilegível ou impossível', () => {
    const p = (x) => declaredRaceProblems(x, '2026-12-13');
    expect(Object.keys(p({ race_date: '2020-01-01', race_distance_km: '99999', race_target_time: 'banana' }))).toEqual(['race_date', 'race_distance_km', 'race_target_time']);
    expect(p({ race_date: '2026-12-13', race_distance_km: '21.1', race_target_time: '1:45:00' })).toEqual({});
    expect(p({ race_distance_km: '100', race_target_time: '47:00' }).race_target_time).toContain('0:28 /km');
    expect(p({ race_distance_km: '10', race_target_time: '50' })).toEqual({});
    expect(p({ race_type: 'trail', race_elevation_gain_m: '999999' })).toHaveProperty('race_elevation_gain_m');
    expect(p({})).toEqual({});
  });
  // 20.ª crítica, P2: a subida com limite por km, a mesma regra do formulário da prova.
  it('a subida da prova: no máximo 1000 m por km', () => {
    const p = (x) => declaredRaceProblems(x, '2026-12-13');
    expect(p({ race_type: 'trail', race_distance_km: '21,1', race_elevation_gain_m: '25000' }).race_elevation_gain_m).toBe('É mais de 1000 m de subida por km. Confirma o valor, em metros.');
    expect(p({ race_type: 'trail', race_distance_km: '21,1', race_elevation_gain_m: '2500' })).toEqual({});
    expect(p({ race_type: 'trail', race_distance_km: '1', race_elevation_gain_m: '1000' })).toEqual({});
    // Sem distância, só o máximo de sempre.
    expect(p({ race_type: 'trail', race_elevation_gain_m: '25000' })).toEqual({});
  });
  it('o objetivo: «1h45» lê-se, «1:45» numa meia sugere 1:45:00, e o que já estava gravado não trava', () => {
    expect(['1h45', '1 h 45 min', '50 min', '1:45:00', ' 52 ', 'banana'].map(goalTimeText)).toEqual(['1:45:00', '1:45:00', '50:00', '1:45:00', '52', 'banana']);
    const meia = (goal) => ({ race_distance_km: '21.1', race_target_time: goal });
    expect(declaredRaceProblems(meia('1h45'))).toEqual({});
    expect(raceGoalProblem(meia('1:45')).suggestion.text).toBe('1:45:00');
    expect(raceGoalProblem(meia('banana')).suggestion).toBeNull();
    expect(declaredRaceProblems(meia('sub 2h'))).toHaveProperty('race_target_time');
    expect(declaredRaceProblems(meia('sub 2h'), undefined, { goalUntouched: true })).toEqual({});
  });
  it('minutos e segundos até 59, no tempo e na sugestão', () => {
    expect(clockProblem('25:99').message).toBe('25:99 não é um tempo: os minutos e os segundos vão até 59.');
    expect(clockProblem('1:60:00')).not.toBeNull();
    expect(clockProblem('75:00')).toBeNull();
    expect(clockProblem('1:59:59')).toBeNull();
    expect(runTimeProblem({ text: '0:99', distanceKm: 10 }).suggestion).toBeNull();
    expect(runTimeProblem({ text: '25:99', distanceKm: 5 }).message).toContain('vão até 59');
  });
});

describe('gymIsEmpty', () => {
  it('só a data e o tipo de sessão não são um treino', () => {
    expect(gymIsEmpty({ kind: 'forca' })).toBe(true);
    expect(gymIsEmpty({ kind: 'forca', exercises: [{ name: ' ' }] })).toBe(true);
    expect(gymIsEmpty({ kind: 'forca', exertion: 0 })).toBe(true);
    expect(gymIsEmpty({ kind: 'forca', exertion: 7 })).toBe(false);
  });
  it('uma coisa chega: um exercício, um grupo, a aula, uma métrica ou uma nota', () => {
    expect(gymIsEmpty({ exercises: [{ name: 'Supino' }] })).toBe(false);
    expect(gymIsEmpty({ kind: 'forca', categories: ['Peito'] })).toBe(false);
    expect(gymIsEmpty({ kind: 'aula', classTypes: ['Spinning'] })).toBe(false);
    expect(gymIsEmpty({ durationStr: '45' })).toBe(false);
    expect(gymIsEmpty({ notes: 'treino de peito' })).toBe(false);
  });
});

describe('a duração do ginásio a zero (14.ª crítica, P3)', () => {
  it('«0» lê-se como zero, e não «não percebi «0»»', async () => {
    const { gymValueProblem } = await import('./plausibleValues');
    for (const t of ['0', '0:00', '0 min']) {
      const p = gymValueProblem({ durationStr: t });
      expect(p.message).toBe('Duração: tem de ser mais de zero. Escreve, por exemplo, 45 min ou 1h30.');
      expect(p.message).not.toMatch(/não percebi/);
    }
    expect(gymValueProblem({ durationStr: '45 min' })).toBeNull();
  });
});

describe('o exercício sem nome (15.ª crítica, P2)', () => {
  it('com séries escritas, pede o nome no campo dele; vazio, não', async () => {
    const { gymValueProblem } = await import('./plausibleValues');
    const p = gymValueProblem({ exercises: [{ key: 'e9', name: '  ', sets: [{ key: 's1', weight: '40', reps: '10' }] }] });
    expect(p).toMatchObject({ exerciseKey: 'e9', field: 'gs-name-e9', message: 'Falta o nome do exercício: sem ele, as séries não se guardam.' });
    expect(gymValueProblem({ exercises: [{ key: 'e9', name: '', sets: [{ key: 's1', weight: '', reps: '' }] }] })).toBeNull();
    expect(gymValueProblem({ exercises: [{ key: 'c', name: '', type: 'cardio', sets: [{ key: 's1', durationMin: '20' }] }] })?.field).toBe('gs-name-c');
  });
});

describe('as metas do Perfil (15.ª crítica, P3)', () => {
  it('a massa muscular maior do que o peso-alvo não passa', async () => {
    const { goalValueProblem } = await import('./plausibleValues');
    expect(goalValueProblem('goal_muscle_mass_kg', { goal_weight_kg: 60, goal_muscle_mass_kg: 75 })).toBe('Massa muscular: 75 kg é mais do que o peso-alvo (60 kg). Confirma os dois valores.');
    expect(goalValueProblem('goal_muscle_mass_kg', { goal_weight_kg: 80, goal_muscle_mass_kg: 35 })).toBeNull();
    expect(goalValueProblem('goal_muscle_mass_kg', { goal_muscle_mass_kg: 35 })).toBeNull();
    // Já gravado assim e ninguém mexeu: não trava.
    const gravado = { goal_weight_kg: 60, goal_muscle_mass_kg: 75 };
    expect(goalValueProblem('goal_muscle_mass_kg', gravado, gravado)).toBeNull();
  });
});

/* 16.ª crítica, P1: uma só regra para números e tempos. */
describe('a altura em metros', () => {
  it('«1,78» sugere 178 cm', async () => {
    const { profileValueProblems } = await import('./plausibleValues');
    expect(profileValueProblems({ height_cm: '1.78' }).height_cm).toBe('1,78 cm está fora do possível. Querias dizer 178 cm?');
    expect(profileValueProblems({ height_cm: '17' }).height_cm).toBe('17 cm está fora do possível. Escreve um valor entre 90 e 250 cm.');
  });
});

/* 16.ª crítica, P3: «99:99:99» no arranque dizia o formato; na corrida, que os minutos vão até 59. */
describe('99:99:99 no objetivo da prova do arranque', () => {
  it('a mesma frase da corrida', async () => {
    const { raceGoalProblem } = await import('./plausibleValues');
    expect(raceGoalProblem({ race_distance_km: 10, race_target_time: '99:99:99' })?.message).toBe('99:99:99 não é um tempo: os minutos e os segundos vão até 59.');
  });
});

/* 16.ª crítica, P3: FC média 400 caía na FC máxima («não pode ser menor do que a média»). */
describe('a ordem das FC com uma média impossível', () => {
  it('não diz nada na máxima: o erro é da média', async () => {
    const { heartRateOrderProblem } = await import('./plausibleValues');
    expect(heartRateOrderProblem(400, 180)).toBeNull();
    expect(heartRateOrderProblem(170, 150)).toMatch(/não pode ser menor/);
  });
});

describe('18.ª crítica (P2): validação', () => {
  it('a caminhada tem limites próprios: 3:00 /km não passa, 9:00 /km sim; a corrida a 3:00 /km continua a passar', async () => {
    const { runTimeProblem: rtp } = await import('./plausibleValues');
    expect(rtp({ text: '15:00', distanceKm: 5, walk: true })?.message).toMatch(/a andar, não se vai tão depressa/);
    expect(rtp({ text: '45:00', distanceKm: 5, walk: true })).toBeNull();
    // Revisão: a marcha de elite (~3:50 /km) passa; abaixo de 3:30 /km, não.
    expect(rtp({ text: '19:10', distanceKm: 5, walk: true })).toBeNull();
    expect(rtp({ text: '17:00', distanceKm: 5, walk: true })).not.toBeNull();
    expect(rtp({ text: '15:00', distanceKm: 5 })).toBeNull();
  });
  it('0 repetições numa série não passa', async () => {
    const { gymValueProblems } = await import('./plausibleValues');
    const out = gymValueProblems({ exercises: [{ key: 'a', name: 'Supino', type: 'forca', sets: [{ key: 's1', weight: '60', reps: '0' }] }] });
    expect(out.map((p) => p.field)).toContain('gs-reps-s1');
  });
  it('km por semana com 0 dias não passa', async () => {
    const { weeklyHabitProblems } = await import('./plausibleValues');
    expect(weeklyHabitProblems({ weekly_km: '80', days_per_week: '0' }).days_per_week).toBe('Com 80 km por semana, corres pelo menos um dia. Escreve quantos.');
    expect(weeklyHabitProblems({ weekly_km: '0', days_per_week: '0' })).toEqual({});
  });
});

// 19.ª crítica, P2: o cardio do ginásio passava 99999 min e 99999 km.
describe('gymValueProblem · os limites do cardio', () => {
  const passadeira = (set) => ({ key: 'e1', name: 'Passadeira', type: 'cardio', sets: [{ key: 's1', ...set }] });
  it('99999 min e 99999 km travam, no campo de cada um', () => {
    expect(gymValueProblem({ exercises: [passadeira({ durationMin: '99999' })] })).toMatchObject({ field: 'gs-cardio-min-s1' });
    expect(gymValueProblem({ exercises: [passadeira({ distance: '99999' })] })).toMatchObject({ field: 'gs-cardio-dist-s1' });
    expect(gymValueProblem({ exercises: [passadeira({ laps: '2,5' })] })).toMatchObject({ field: 'gs-cardio-voltas-s1' });
  });
  it('valores normais passam; o que já estava gravado, tal e qual, também', () => {
    expect(gymValueProblem({ exercises: [passadeira({ durationMin: '30', distance: '5,2' })] })).toBeNull();
    expect(gymValueProblem({ exercises: [passadeira({ durationMin: '99999' })] }, { exercises: [passadeira({ durationMin: 99999 })] })).toBeNull();
  });
});

// 19.ª crítica, P2: peso-alvo de 30 kg ou 200 kg num atleta de 178 cm passava.
describe('goalValueProblem · o peso-alvo pela altura', () => {
  it('fora de um IMC de 15 a 40 diz-se, com o intervalo em kg', () => {
    expect(goalValueProblem('goal_weight_kg', { goal_weight_kg: 30, height_cm: 178 })).toBe('Peso-alvo: 30 kg não é um peso saudável para 178 cm. Escreve um valor entre 48 e 126 kg.');
    expect(goalValueProblem('goal_weight_kg', { goal_weight_kg: 200 }, { height_cm: 178 })).toMatch(/^Peso-alvo: 200 kg/);
    expect(goalValueProblem('goal_weight_kg', { goal_weight_kg: 72, height_cm: 178 })).toBeNull();
    // Sem altura não se sabe; o já gravado em que ninguém mexeu não trava.
    expect(goalValueProblem('goal_weight_kg', { goal_weight_kg: 30 })).toBeNull();
    expect(goalValueProblem('goal_weight_kg', { goal_weight_kg: 30, height_cm: 178 }, { goal_weight_kg: 30 })).toBeNull();
  });
});

// 19.ª crítica, P3: a prancha sem repUnit gravado é em segundos, como o campo diz.
describe('gymValueProblems · a prancha em segundos', () => {
  it('999999 segundos numa prancha sem repUnit não se recusa como repetições', () => {
    const ex = { key: 'e1', name: 'Prancha', type: 'forca', sets: [{ key: 's1', reps: '90' }] };
    expect(gymValueProblems({ exercises: [ex] }).filter((p) => p.exerciseKey === 'e1')).toEqual([]);
    const meio = { ...ex, sets: [{ key: 's1', reps: '45,5' }] };
    expect(gymValueProblems({ exercises: [meio] }).filter((p) => p.exerciseKey === 'e1')).toEqual([]);
    const zero = { ...ex, sets: [{ key: 's1', reps: '0' }] };
    expect(gymValueProblems({ exercises: [zero] }).find((p) => p.exerciseKey === 'e1').name).toMatch(/^segundos/);
  });
});

// Revisão 2 da 19.ª: um peso-alvo acima do limite do IMC, mas abaixo do peso de agora, é uma meta intermédia.
describe('goalValueProblem · peso-alvo intermédio', () => {
  it('135 kg a quem pesa 165 com 1,78 m passa; acima do peso de agora continua a travar', () => {
    expect(goalValueProblem('goal_weight_kg', { goal_weight_kg: 135, height_cm: 178, weight_kg: 165 }, { goal_weight_kg: null })).toBeNull();
    expect(goalValueProblem('goal_weight_kg', { goal_weight_kg: 135 }, { goal_weight_kg: null, height_cm: 178, weight_kg: 165 })).toBeNull();
    expect(goalValueProblem('goal_weight_kg', { goal_weight_kg: 170, height_cm: 178, weight_kg: 165 }, { goal_weight_kg: null })).toMatch(/não é um peso saudável/);
    expect(goalValueProblem('goal_weight_kg', { goal_weight_kg: 135, height_cm: 178 }, { goal_weight_kg: null })).toMatch(/não é um peso saudável/);
  });
});
