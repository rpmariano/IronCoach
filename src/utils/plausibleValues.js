import { checkRaceTime, parseClock, WORLD_RECORD_PACE_FLOOR_S_PER_KM } from '@formulas/raceTimeSanity.ts';
import { formatDuration, formatPaceKm, parseDurationToSeconds, parsePaceStrict, parsePaceToSeconds } from './run';
import { todayISO } from '../lib/utils';
import { distanceUnitOf, formatDurationInput, parseDurationInput, repUnitOf } from './gymSets';

/* Valores impossíveis nos registos (8.ª crítica, 2026-12-12): 10 km em 12:00 gravava-se num treino,
   e 720 kg numa pesagem. Os limites apanham o erro de entrada (um zero a mais, as horas em falta), e
   ficam para lá dos extremos reais: um atleta verdadeiro nunca os encontra. */

// Com separador de milhares (19.ª crítica, P3: «entre 800 e 10000 kcal»): 10 000, à portuguesa.
const fmt = (n) => {
  const [int, dec] = String(n).split('.');
  const grupos = Math.abs(Number(int)) >= 10000 ? int.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') : int;
  return dec != null ? `${grupos},${dec}` : grupos;
};

/* ── A corrida, fora de uma prova da agenda ─────────────────────────────
   Na prova manda o checkRaceTime com o objetivo. Aqui não há referência, e a distância pode ser
   curta: em menos de 3 km corre-se mesmo mais depressa do que 2:40/km (o recorde dos 1000 m anda
   pelos 2:12). Aí só se recusa o que nem um recordista de sprint faz. */
const SHORT_KM = 3;
const SPRINT_FLOOR_S_PER_KM = 90;
const SLOWEST_SUGGESTION_S_PER_KM = 1200; // 20 min/km: o mesmo teto da sugestão das provas

const plausiblePace = (secs, km) => secs / km >= WORLD_RECORD_PACE_FLOOR_S_PER_KM && secs / km <= SLOWEST_SUGGESTION_S_PER_KM;

/** «25:99» e «1:00:99» não são tempos: os segundos, e os minutos depois das horas, vão até 59.
 *  Minutos sem horas podem passar («75:00» é 1:15:00). A frase, ou null. */
export function clockProblem(text) {
  const clean = String(text ?? '').trim();
  if (!/^\d+(:\d{1,2}){1,2}$/.test(clean)) return null;
  const parts = clean.split(':').map(Number);
  if (parts.slice(1).every((n) => n <= 59)) return null;
  return { message: `${clean} não é um tempo: os minutos e os segundos vão até 59.`, suggestion: null };
}

/** «0:00» (ou «0») como tempo de uma corrida ou de uma prova, ou null. Guardava a corrida sem tempo e, a editar,
 *  apagava o que havia (21.ª crítica, n.º 8). */
export function zeroTimeProblem(text) {
  const clean = String(text ?? '').trim();
  if (!/^\d+(:\d{1,2}){0,2}$/.test(clean) || clean.split(':').some((n) => Number(n) !== 0)) return null;
  return { message: 'O tempo tem de ser mais de zero.', suggestion: null };
}

/* 10 km em 25:00:00 (13.ª crítica, P2). O limite é folgado: uma hora por quilómetro nem numa ultra de
   montanha com as paragens, nem a andar; abaixo de 1 km conta a hora inteira. */
const SLOWEST_S_PER_KM = 3600;
/** O problema de um tempo lento de mais, ou null. «50:00:00» em 10 km quase sempre era 50:00. */
export function slowTimeProblem({ text, distanceKm }) {
  const km = Number(distanceKm);
  const clean = String(text ?? '').trim();
  const secs = parseClock(clean);
  if (!secs || !(km > 0) || secs <= SLOWEST_S_PER_KM * Math.max(km, 1)) return null;
  const [h, m, s] = clean.split(':').map(Number);
  const menor = s === 0 && plausiblePace(h * 60 + m, km) ? h * 60 + m : null;
  const suggestion = menor ? { seconds: menor, text: formatDuration(menor) } : null;
  const what = `${clean} em ${fmt(km)} km é mais de uma hora por quilómetro.`;
  return { message: suggestion ? `${what} Querias dizer ${suggestion.text}?` : `${what} Confirma a distância e o tempo.`, suggestion };
}

/* A caminhada tem limites próprios (18.ª crítica, P2): a 3:00 /km passava, pelo limite da corrida. A
   marcha atlética de elite anda a cerca de 3:50 /km; o limite fica abaixo, a 3:30 /km. */
export const WALK_FASTEST_S_PER_KM = 210;

/** O problema de um tempo numa corrida qualquer, ou null: { message, suggestion: { seconds, text } | null }.
    `walk`: é uma caminhada, com os limites e as palavras dela. */
export function runTimeProblem({ text, distanceKm, walk = false }) {
  const km = Number(distanceKm);
  const clean = String(text ?? '').trim();
  const clock = zeroTimeProblem(clean) || clockProblem(clean);
  if (clock) return clock;
  const secs = parseClock(clean);
  if (!secs || !(km > 0)) return null;
  const lento = slowTimeProblem({ text: clean, distanceKm: km });
  if (lento) return lento;
  if (walk) {
    if (secs / km >= WALK_FASTEST_S_PER_KM) return null;
    return { message: `${clean} em ${fmt(km)} km dá ${formatPaceKm(secs / km)}: a andar, não se vai tão depressa. Confirma a distância e o tempo.`, suggestion: null };
  }
  if (km < SHORT_KM && secs / km >= SPRINT_FLOOR_S_PER_KM) return null;
  const res = checkRaceTime({ text: clean, distanceKm: km });
  if (res.ok) return null;
  // «1:12» lido como minutos → 1:12:00. Se não servir, faltou a hora: «12:00» → 1:12:00.
  let suggestion = res.suggestion;
  if (!suggestion && clean.split(':').length === 2 && secs < 3600 && plausiblePace(secs + 3600, km)) {
    const [m, s] = clean.split(':');
    suggestion = { seconds: secs + 3600, text: `1:${m.padStart(2, '0')}:${s.padStart(2, '0')}` };
  }
  const what = `${clean} em ${fmt(km)} km dá ${formatPaceKm(secs / km)}.`;
  return {
    message: suggestion ? `${what} Querias dizer ${suggestion.text}?` : `${what} Confirma a distância e o tempo.`,
    suggestion,
  };
}

/* ── A avaliação corporal ───────────────────────────────────────────── */
/** A altura, em cm: só no perfil (o arranque). */
export const HEIGHT_LIMITS = [90, 250];
export const BODY_LIMITS = {
  weight_kg: [20, 350],
  bmi: [8, 90],
  body_fat_pct: [2, 75],
  skeletal_muscle_pct: [10, 75],
  muscle_mass_kg: [8, 180],
  body_water_pct: [20, 85],
  protein_pct: [3, 40],
  bone_mass_kg: [0.5, 10],
  bmr_kcal: [400, 6000],
  visceral_fat: [0, 60],
  subcutaneous_fat_pct: [0.5, 75],
  metabolic_age: [5, 120],
  lean_body_mass_kg: [10, 250],
};
// O que é parte do peso não pode pesar mais do que ele.
const PART_OF_WEIGHT = ['muscle_mass_kg', 'bone_mass_kg', 'lean_body_mass_kg'];

const readNumber = (v) => {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

/** O primeiro valor impossível das medidas, ou null; os outros dizem-se cada um no seu campo (`problem`). `labels`: [{ key, label, unit }].
 *  `saved`: a avaliação já gravada, a editar; um valor antigo que ninguém mexeu não trava. */
export function bodyMetricProblem(metrics, labels, saved = null) {
  const weight = readNumber(metrics?.weight_kg);
  for (const { key, label, unit } of labels) {
    const v = readNumber(metrics?.[key]);
    const limits = BODY_LIMITS[key];
    if (v === null || !limits) continue;
    if (saved && readNumber(saved[key]) === v) continue;
    const u = unitText(unit);
    if (v < limits[0] || v > limits[1]) {
      // A mesma frase do Perfil e da Prova (15.ª crítica, P3), com o nome à frente: diz-se também na barra.
      return { key, message: `${label}: ${rangeMessage(v, limits[0], limits[1], unit)}` };
    }
    if (weight && PART_OF_WEIGHT.includes(key) && v > weight) {
      return { key, message: `${label}: ${fmt(v)} kg é mais do que o peso (${fmt(weight)} kg). Confirma os dois valores.` };
    }
  }
  return null;
}

/** O nascimento, a altura, o peso e a FC em repouso do perfil e do arranque, com a frase de cada um que
 *  não serve. `saved`: o perfil já gravado; o que ninguém mexeu não trava. */
export function profileValueProblems({ height_cm: height, weight_kg: weight, birth_date: birth, resting_hr_bpm: hr }, saved = null) {
  const out = {};
  const check = (key, raw, [min, max], unit) => {
    if (String(raw ?? '').trim() === '' || (saved && saved[key] != null && readNumber(saved[key]) === readNumber(raw))) return;
    const v = readNumber(raw);
    if (v === null || v < min || v > max) out[key] = outside(raw, [min, max], unit) || `Escreve um valor entre ${fmt(min)} e ${fmt(max)} ${unit}.`;
  };
  check('height_cm', height, HEIGHT_LIMITS, 'cm');
  // A altura em metros («1,78»): diz-se o que se queria (16.ª crítica, P1).
  const m = readNumber(height);
  if (out.height_cm && m !== null && m >= HEIGHT_LIMITS[0] / 100 && m <= HEIGHT_LIMITS[1] / 100) {
    out.height_cm = `${fmt(m)} cm está fora do possível. Querias dizer ${Math.round(m * 100)} cm?`;
  }
  check('weight_kg', weight, BODY_LIMITS.weight_kg, 'kg');
  const badBirth = birthDateProblem(birth, { saved: saved?.birth_date });
  if (badBirth) out.birth_date = badBirth;
  const badHr = valueProblem('resting_hr_bpm', hr, saved?.resting_hr_bpm);
  if (badHr) out.resting_hr_bpm = badHr;
  return out;
}

/* ── O que o atleta declara: a semana típica e a prova ──────────────────
   10.ª crítica: 9999 km por semana, 99 dias, uma prova em 2020 e 99999 km passavam no arranque. */
export const WEEKLY_KM_LIMITS = [0, 400];
export const DAYS_PER_WEEK_LIMITS = [0, 7];
// Dos 100 m às provas de vários dias.
export const RACE_KM_LIMITS = [0.1, 1000];
const RACE_ELEVATION_LIMITS = [0, 30000];
/* A subida por km (20.ª crítica, P2): 99 999 m em 21,1 km passava, e o hub dava 367:41 /km. Um
   quilómetro vertical sobe 1000 m num km; acima disso, por km, não há prova. */
const MAX_ELEVATION_PER_KM = 1000;
// Aprovado pelo Rui (2026-12-24, 20.ª crítica, P2).
export const ELEVATION_TOO_HIGH_TEXT = 'É mais de 1000 m de subida por km. Confirma o valor, em metros.';
/** A subida da prova acima do que cabe na distância, ou null (sem distância ou sem subida, nada). */
export function raceClimbPerKmProblem(climb, km) {
  const c = readNumber(climb);
  const d = readNumber(km);
  return c !== null && d !== null && d > 0 && c > d * MAX_ELEVATION_PER_KM ? ELEVATION_TOO_HIGH_TEXT : null;
}

/* A frase única de um valor fora do possível (15.ª crítica, P3, e a revisão dela): o valor escrito, e o
   intervalo que serve. Perfil, Avaliação e Prova dizem-na igual; a Avaliação põe o nome à frente. */
const unitText = (unit) => (unit === '%' ? '%' : unit ? ` ${unit}` : '');
// Uma só frase em todos os registos (16.ª crítica, P3): o ginásio dizia «(entre 30 e 240 bpm). Confirma o
// valor.» e os inteiros «Escreve um número entre».
const rangeMessage = (v, min, max, unit, whole = false) => {
  const range = max === Infinity
    ? `Escreve um valor${whole ? ' inteiro' : ''} de ${fmt(min)}${unitText(unit)} ou mais.`
    : `Escreve um valor${whole ? ' inteiro' : ''} entre ${fmt(min)} e ${fmt(max)}${unitText(unit)}.`;
  return v !== null && (v < min || v > max) ? `${fmt(v)}${unitText(unit)} está fora do possível. ${range}` : range;
};
const outside = (raw, [min, max], unit, { whole = false } = {}) => {
  if (String(raw ?? '').trim() === '') return null;
  const v = readNumber(raw);
  if (v !== null && v >= min && v <= max && (!whole || Number.isInteger(v))) return null;
  return rangeMessage(v, min, max, unit, whole);
};

/** Os km e os dias por semana do arranque: { weekly_km?, days_per_week? }, com a frase de cada um. */
export function weeklyHabitProblems({ weekly_km: km, days_per_week: days }) {
  const out = {};
  const badKm = outside(km, WEEKLY_KM_LIMITS, 'km');
  const badDays = outside(days, DAYS_PER_WEEK_LIMITS, '', { whole: true });
  if (badKm) out.weekly_km = badKm;
  if (badDays) out.days_per_week = badDays;
  // 80 km por semana em 0 dias passava (18.ª crítica, P2).
  if (!badKm && !badDays && readNumber(km) > 0 && readNumber(days) === 0) {
    out.days_per_week = `Com ${fmt(readNumber(km))} km por semana, corres pelo menos um dia. Escreve quantos.`;
  }
  // E o contrário: 0 km com dias marcados também passava (19.ª crítica, consistência).
  if (!badKm && !badDays && readNumber(km) === 0 && readNumber(days) > 0) {
    out.weekly_km = `Com ${fmt(readNumber(days))} ${readNumber(days) === 1 ? 'dia' : 'dias'} por semana, corres alguns quilómetros. Escreve quantos.`;
  }
  return out;
}

/** A frase de uma distância de prova impossível, ou null (vazia também é null). */
export const raceDistanceProblem = (km) => outside(km, RACE_KM_LIMITS, 'km');

/** A calculadora de ritmo: da corrida mais rápida (1:30 /km) a andar devagar (30:00 /km). */
export const CALC_PACE_LIMITS = [90, 1800];
/** O problema do que se escreveu na calculadora, ou null: { field: 'distancia' | 'ritmo' | 'tempo', message }. */
export function paceCalcProblem({ distance, km, pace, paceSecs, time, timeSecs, typed }) {
  const badKm = raceDistanceProblem(distance);
  if (badKm) return { field: 'distancia', message: badKm };
  const [min, max] = CALC_PACE_LIMITS;
  const text = typed === 'ritmo' ? pace : time;
  const badClock = clockProblem(text);
  if (badClock) return { field: typed, message: badClock.message };
  if (typed === 'ritmo') {
    return paceSecs && (paceSecs < min || paceSecs > max)
      ? { field: 'ritmo', message: `Escreve um ritmo entre ${formatDuration(min)} e ${formatDuration(max)} por km.` } : null;
  }
  return km && timeSecs && (timeSecs < min * km || timeSecs > max * km)
    ? { field: 'tempo', message: `Para ${fmt(km)} km, escreve um tempo entre ${formatDuration(Math.ceil(min * km))} e ${formatDuration(Math.floor(max * km))}.` } : null;
}

/** Os problemas de cada campo da calculadora, todos de uma vez (14.ª crítica, P3): { distancia?, ritmo?,
 *  tempo? }. «-5» km e «5:99» de ritmo eram um erro de cada vez, e só o primeiro se via. */
export function paceCalcProblems({ distance, km, pace, paceSecs, time, timeSecs, typed }) {
  const out = {};
  const badKm = raceDistanceProblem(distance);
  if (badKm) out.distancia = badKm;
  const badClock = clockProblem(typed === 'ritmo' ? pace : time);
  if (badClock) out[typed] = badClock.message;
  else if (!badKm) {
    const range = paceCalcProblem({ distance, km, pace, paceSecs, time, timeSecs, typed });
    if (range) out[range.field] = range.message;
  }
  return out;
}

/** As metas de proteína, hidratos e gordura que não batem com a das calorias (13.ª crítica, P3), ou null.
 *  Só avisa: 10% de folga, e só com as quatro preenchidas. */
export function macroGoalsNote({ calorie_goal: kcal, protein_goal: p, carbs_goal: c, fat_goal: f } = {}) {
  const [alvo, prot, hidr, gord] = [kcal, p, c, f].map(readNumber);
  if (![alvo, prot, hidr, gord].every((v) => v > 0)) return null;
  const soma = Math.round(4 * prot + 4 * hidr + 9 * gord);
  if (Math.abs(soma - alvo) <= alvo * 0.1) return null;
  const n = (v) => new Intl.NumberFormat('pt-PT', { useGrouping: 'always' }).format(v);
  return `A proteína, os hidratos e a gordura somam ${n(soma)} kcal, ${soma > alvo ? 'mais' : 'menos'} do que as ${n(alvo)} kcal da meta. Podes guardar assim, mas confirma os valores.`;
}

/** O objetivo de tempo como se grava: «1h45» e «50 min» passam a «1:45:00» e «50:00». O resto fica igual. */
export function goalTimeText(goal) {
  const time = String(goal ?? '').trim();
  const secs = /[hm]/i.test(time) ? parseDurationInput(time) : null;
  return secs ? formatDurationInput(secs) : time;
}

/** O problema do objetivo de tempo da prova do arranque, ou null: { message, suggestion }, como no formulário da prova. */
export function raceGoalProblem({ race_distance_km: km, race_target_time: goal }) {
  const time = goalTimeText(goal);
  if (!time) return null;
  // «99:99:99»: a mesma frase da corrida (16.ª crítica, P3).
  if (clockProblem(time)) return clockProblem(time);
  if (!/^\d{1,3}$|^\d{1,3}:[0-5]\d$|^\d{1,3}:[0-5]\d:[0-5]\d$/.test(time) || !parseDurationToSeconds(time)) {
    return { message: 'Escreve o tempo em mm:ss ou h:mm:ss, por exemplo 50:00 ou 1:45:00.', suggestion: null };
  }
  if (raceDistanceProblem(km)) return null;
  return runTimeProblem({ text: time.includes(':') ? time : `${time}:00`, distanceKm: readNumber(km) });
}

/** A prova do arranque, que é toda opcional: só o que foi escrito e não serve.
 *  `goalUntouched`: o objetivo é o que já está gravado nessa prova, e ninguém lhe mexeu: não trava. */
export function declaredRaceProblems({ race_date: date, race_distance_km: km, race_target_time: goal, race_type: type, race_elevation_gain_m: climb }, today = todayISO(), { goalUntouched = false, savedDate = null } = {}) {
  const out = {};
  const badDate = raceDateProblem(date, { today, saved: savedDate, past: 'Esta data já passou. Indica o dia de uma prova que ainda vais correr.' });
  if (badDate) out.race_date = badDate;
  const badKm = raceDistanceProblem(km);
  if (badKm) out.race_distance_km = badKm;
  const badGoal = goalUntouched ? null : raceGoalProblem({ race_distance_km: km, race_target_time: goal });
  if (badGoal) out.race_target_time = badGoal.message;
  const badClimb = type === 'trail' && (outside(climb, RACE_ELEVATION_LIMITS, 'm') || raceClimbPerKmProblem(climb, km));
  if (badClimb) out.race_elevation_gain_m = badClimb;
  return out;
}

/* ── O treino de ginásio ──────────────────────────────────────────────
   O recorde do agachamento com equipamento anda pelos 595 kg; nas máquinas de pernas (prensa,
   gémeos, trenó) há cargas reais bem acima disso. */
export const MAX_LOAD_KG = 600;
export const MAX_LEG_MACHINE_KG = 1200;
export const MAX_REPS = 2000;
const LEG_MACHINE = /prensa|press de pernas|leg ?press|hack|g[eé]meos|calf|tren[oó]|sled/i;
const GYM_METRICS = [
  { key: 'avgHr', id: 'gr-fc-media-bpm', label: 'FC média', unit: 'bpm', min: 30, max: 240 },
  { key: 'maxHr', id: 'gr-fc-maxima-bpm', label: 'FC máxima', unit: 'bpm', min: 30, max: 240 },
  { key: 'calories', id: 'gr-calorias-kcal', label: 'Calorias', unit: 'kcal', min: 0, max: 10000 },
];

const DURATION_FIELD = 'gr-duracao-ex-43m';
/** Uma duração que não se lê não se guarda em branco: diz-se como escrevê-la. */
export const durationUnreadText = (text) => `Duração: não percebi «${String(text).trim()}». Escreve, por exemplo, 45 min ou 1h30.`;

const sameName = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

/** O primeiro valor impossível do treino, ou null: { message, field?, exerciseKey? }.
 *  `saved`: o treino já gravado, a editar ({ exercises, durationSeconds, avgHr, maxHr, calories }); um
 *  valor antigo que ninguém mexeu não trava, como na corrida e no corpo. */
const SET_VALUE_KEYS = ['weight', 'reps', 'durationMin', 'distance', 'laps'];
/* O cardio no ginásio (19.ª crítica, P2): 99999 min e 99999 km passavam. Um dia inteiro, 300 km (ou 50 000 m,
   numa piscina ou no remo) e 2000 voltas chegam para qualquer sessão. */
const CARDIO_LIMITS = (unit) => [
  ['durationMin', 'cardio-min', 'tempo', 1440, 'min', false],
  ['distance', 'cardio-dist', 'distância', unit === 'm' ? 50000 : 300, unit === 'm' ? 'm' : 'km', false],
  ['laps', 'cardio-voltas', 'voltas', 2000, 'voltas', true],
];
const hasSetValues = (ex) => (ex?.sets || []).some((s) => SET_VALUE_KEYS.some((k) => String(s?.[k] ?? '').trim()));

/** Todos os valores impossíveis do treino, pela ordem do ecrã (16.ª crítica, P2: o resumo «Por corrigir: …»
 *  dos registos). Cada um com `name`, o nome do campo no resumo. */
export function gymValueProblems({ exercises = [], durationStr = '', avgHr, maxHr, calories }, saved = null) {
  const out = [];
  for (const ex of exercises) {
    const name = (ex.name || '').trim();
    // Séries sem nome de exercício perdiam-se ao guardar, sem uma palavra (15.ª crítica, P2).
    if (!name && hasSetValues(ex)) {
      out.push({ exerciseKey: ex.key, field: `gs-name-${ex.key}`, name: 'nome do exercício', missing: true, message: 'Falta o nome do exercício: sem ele, as séries não se guardam.' });
      continue;
    }
    if (!name) continue;
    if (ex.type === 'cardio') {
      const savedCardio = (saved?.exercises || []).filter((e) => sameName(e.name, name)).flatMap((e) => e.sets || []);
      for (const s of (ex.sets || []).slice(0, 1)) {
        for (const [key, id, label, max, unit, whole] of CARDIO_LIMITS(distanceUnitOf(ex))) {
          const v = readNumber(s[key]);
          if (v === null || savedCardio.some((x) => readNumber(x[key]) === v)) continue;
          if (v <= 0 || v > max || (whole && !Number.isInteger(v))) {
            out.push({ exerciseKey: ex.key, field: `gs-${id}-${s.key}`, name: `${label} (${name})`, message: `${name}: ${rangeMessage(v, whole ? 1 : 0.1, max, unit, whole)}` });
          }
        }
      }
      continue;
    }
    const savedSets = (saved?.exercises || []).filter((e) => sameName(e.name, name)).flatMap((e) => e.sets || []);
    const wasSaved = (field, v) => savedSets.some((x) => readNumber(x[field]) === v);
    const maxKg = LEG_MACHINE.test(name) ? MAX_LEG_MACHINE_KG : MAX_LOAD_KG;
    /* A unidade como o campo a mostra (19.ª crítica, P3): a prancha sem repUnit gravado diz «Segundos»
       no campo, e o erro falava em «999999 repetições». */
    const emSegundos = repUnitOf(ex) === 's';
    for (const [i, s] of (ex.sets || []).entries()) {
      const kg = readNumber(s.weight);
      const reps = readNumber(s.reps);
      if (kg !== null && (kg < 0 || kg > maxKg) && !wasSaved('weight', kg)) {
        out.push({ exerciseKey: ex.key, field: `gs-kg-${s.key}`, name: `carga (${name}, série ${i + 1})`, message: `${name}, série ${i + 1}: ${rangeMessage(kg, 0, maxKg, 'kg')}` });
      }
      const repsName = `${emSegundos ? 'segundos' : 'repetições'} (${name}, série ${i + 1})`;
      if (reps !== null && !emSegundos && !Number.isInteger(reps) && !wasSaved('reps', reps)) {
        out.push({ exerciseKey: ex.key, field: `gs-reps-${s.key}`, name: repsName, message: `${name}, série ${i + 1}: ${fmt(reps)} repetições não existe. ${rangeMessage(null, 1, MAX_REPS, '', true)}` });
      // Nas séries em segundos (prancha) o mesmo campo são segundos.
      // Uma série tem pelo menos 1 repetição, ou 1 segundo (18.ª crítica, P2: 0 reps gravava-se).
      } else if (reps !== null && (reps < 1 || (!emSegundos && reps > MAX_REPS)) && !wasSaved('reps', reps)) {
        out.push({ exerciseKey: ex.key, field: `gs-reps-${s.key}`, name: repsName, message: `${name}, série ${i + 1}: ${emSegundos ? rangeMessage(reps, 1, Infinity, 's') : rangeMessage(reps, 1, MAX_REPS, 'repetições', true)}` });
      }
    }
  }
  const secs = parseDurationInput(String(durationStr || ''));
  // «0» lê-se: é zero, e não «não percebi» (14.ª crítica, P3).
  if (/^0+(?:[:,.]0+)*\s*(?:min|h)?$/i.test(String(durationStr ?? '').trim())) {
    out.push({ field: DURATION_FIELD, name: 'duração', message: 'Duração: tem de ser mais de zero. Escreve, por exemplo, 45 min ou 1h30.' });
  } else if (secs === null && String(durationStr ?? '').trim()) {
    out.push({ field: DURATION_FIELD, name: 'duração', message: durationUnreadText(durationStr) });
  } else if (Number.isFinite(secs) && secs > 86400 && secs !== readNumber(saved?.durationSeconds)) {
    out.push({ field: DURATION_FIELD, name: 'duração', message: 'Duração: mais de 24 horas. Confirma o valor.' });
  }
  for (const m of GYM_METRICS) {
    const v = readNumber({ avgHr, maxHr, calories }[m.key]);
    if (v !== null && (v < m.min || v > m.max) && v !== readNumber(saved?.[m.key])) {
      out.push({ field: m.id, name: m.key === 'calories' ? 'calorias' : m.label, message: `${m.label}: ${rangeMessage(v, m.min, m.max, m.unit)}` });
    }
  }
  return out;
}

/** O primeiro valor impossível do treino, ou null: { message, field?, exerciseKey? }. */
export function gymValueProblem(values, saved = null) {
  return gymValueProblems(values, saved)[0] || null;
}

/** Um treino sem nada dentro: nem exercícios, nem métricas, nem tipo, nem observações. */
export function gymIsEmpty({ exercises = [], categories = [], classTypes = [], kind, durationStr, calories, avgHr, maxHr, exertion, name, notes }) {
  const filled = (v) => String(v ?? '').trim() !== '';
  // Séries escritas sem nome também contam: o guardar diz que falta o nome (15.ª crítica, P2).
  if (exercises.some((ex) => filled(ex.name) || hasSetValues(ex))) return false;
  if (kind === 'aula' ? classTypes.length : categories.length) return false;
  // O esforço vai de 1 a 10: um 0 (de um rascunho antigo) é «sem esforço».
  return !(Number(exertion) > 0) && ![durationStr, calories, avgHr, maxHr, name, notes].some(filled);
}

/* ── Uma só regra para todos os formulários (11.ª crítica) ─────────────────
   Cada função devolve a frase do valor que não serve, ou null. Quem a usa passa-a ao `problem` do
   FieldInput: diz-se ao sair do campo e ao guardar, nunca a cada tecla. `saved` é o valor já gravado:
   um valor antigo em que ninguém mexeu não trava. */

/** Os limites das medidas, por campo: [mín, máx, unidade, { whole, spm }]. */
export const VALUE_LIMITS = {
  resting_hr_bpm: [25, 120, 'bpm', { whole: true }],
  heart_rate_bpm: [30, 240, 'bpm'],
  calories_kcal: [0, 30000, 'kcal'],
  elevation_m: [0, 30000, 'm'],
  cadence_spm: [40, 300, 'passos por minuto'],
  vo2_max: [10, 100, ''],
  ground_contact_ms: [80, 600, 'ms'],
  flight_time_ms: [0, 400, 'ms'],
  vertical_oscillation_cm: [0, 30, 'cm'],
  asymmetry_pct: [0, 100, '%'],
  leg_stiffness: [0, 60, 'kN/m'],
  sweat_loss_ml: [0, 20000, 'ml'],
  total_steps: [0, 300000, 'passos'],
  zone_minutes: [0, 6000, 'min'],
  warmup_min: [0, 180, 'min'],
  recovery_s: [0, 3600, 's'],
  split_km: [0.01, 1000, 'km'],
  position: [1, 200000, '', { whole: true }],
  // As metas da alimentação, por dia.
  calorie_goal: [800, 10000, 'kcal'],
  protein_goal: [10, 500, 'g'],
  carbs_goal: [10, 1500, 'g'],
  fat_goal: [10, 500, 'g'],
  water_goal_ml: [250, 10000, 'ml'],
  ...Object.fromEntries(Object.entries(BODY_LIMITS).map(([k, l]) => [`goal_${k}`, [...l, { weight_kg: 'kg', muscle_mass_kg: 'kg', bone_mass_kg: 'kg', lean_body_mass_kg: 'kg', bmr_kcal: 'kcal', metabolic_age: 'anos', bmi: '', visceral_fat: '' }[k] ?? '%']])),
};

const sameAsSaved = (raw, saved) => saved !== null && saved !== undefined && saved !== '' && readNumber(raw) === readNumber(saved);

/** O valor de uma medida fora do possível, ou null (vazio também é null). */
export function valueProblem(key, raw, saved = null) {
  const limits = VALUE_LIMITS[key];
  if (!limits || sameAsSaved(raw, saved)) return null;
  const [min, max, unit, opts] = limits;
  return outside(raw, [min, max], unit, opts);
}

/** As metas do Perfil (15.ª crítica, P3): a massa muscular ou magra não pode passar do peso-alvo. A mesma
 *  frase da avaliação. `saved`: o perfil gravado; o par que ninguém mexeu não trava. */
export function goalValueProblem(key, draft = {}, saved = null) {
  const own = valueProblem(key, draft[key], saved?.[key]);
  if (own) return own;
  /* O peso-alvo pela altura (19.ª crítica, P2): 30 kg ou 200 kg num atleta de 178 cm passavam sem data.
     Fora de um IMC de 15 a 40 diz-se, com o intervalo em kg para esta altura. */
  if (key === 'goal_weight_kg') {
    const alvo = readNumber(draft.goal_weight_kg);
    const cm = readNumber(draft.height_cm ?? saved?.height_cm);
    if (alvo === null || !(cm >= 100 && cm <= 250) || sameAsSaved(draft.goal_weight_kg, saved?.goal_weight_kg)) return null;
    const m2 = (cm / 100) ** 2;
    const [min, max] = [Math.ceil(15 * m2), Math.floor(40 * m2)];
    /* Acima do limite, mas abaixo do peso de agora, é uma meta intermédia (revisão 2 da 19.ª): 135 kg a quem
       pesa 165 com 1,78 m é um passo para baixo, não um peso a que se quer chegar e ficar. */
    const atual = readNumber(draft.weight_kg ?? saved?.weight_kg);
    if (alvo > max && atual !== null && alvo < atual) return null;
    return alvo < min || alvo > max
      ? `Peso-alvo: ${fmt(alvo)} kg não é um peso saudável para ${fmt(cm)} cm. Escreve um valor entre ${fmt(min)} e ${fmt(max)} kg.`
      : null;
  }
  const part = key.replace(/^goal_/, '');
  if (!PART_OF_WEIGHT.includes(part)) return null;
  const v = readNumber(draft[key]);
  const w = readNumber(draft.goal_weight_kg);
  if (v === null || w === null || v <= w) return null;
  if (saved && readNumber(saved[key]) === v && readNumber(saved.goal_weight_kg) === w) return null;
  const nome = part === 'muscle_mass_kg' ? 'Massa muscular' : part === 'lean_body_mass_kg' ? 'Massa magra' : 'Massa óssea';
  return `${nome}: ${fmt(v)} kg é mais do que o peso-alvo (${fmt(w)} kg). Confirma os dois valores.`;
}

/** A posição numa prova: um inteiro, e nunca acima dos participantes quando se sabem quantos são. */
export function positionProblem(position, participants, saved = null) {
  const own = valueProblem('position', position, saved?.position);
  const total = readNumber(participants);
  const pos = readNumber(position);
  if (own || pos === null || total === null || valueProblem('position', participants)) return own;
  if (pos <= total || (sameAsSaved(position, saved?.position) && sameAsSaved(participants, saved?.participants))) return null;
  return `Escreve uma posição entre 1 e ${fmt(total)}, o número de participantes.`;
}

/** Os segundos do tempo escrito numa parcial, ou null. É o que se valida e o que se grava: com leituras
 *  diferentes, «90s» passava e gravava uma hora e meia (revisão da 12.ª crítica). */
export const splitSeconds = (text) => parseDurationInput(text);

/** O tempo de uma parcial: «5:10». «99:99» passava (12.ª crítica). `saved`: o texto do que já estava gravado. */
export function splitTimeProblem(text, saved = null) {
  const clean = String(text ?? '').trim();
  if (!clean || clean === saved) return null;
  return clockProblem(clean)?.message || (splitSeconds(clean) ? null : 'Escreve o tempo em mm:ss, por exemplo 5:10.');
}

/** Uma parcial não é maior, nem mais demorada, do que a corrida (13.ª crítica, P2). 5% de folga, do GPS, e
 *  nunca menos de 50 m e de 5 s: em 400 m, 5% são 20 m, menos do que os relógios arredondam. */
const SPLIT_SLACK_KM = 0.05;
const SPLIT_SLACK_S = 5;
const overRun = (part, whole, slack) => part > 0 && whole > 0 && part - whole > Math.max(whole * 0.05, slack) + 1e-9;
export function splitOverRunProblem({ splitKm, runKm }) {
  const s = readNumber(splitKm);
  const r = readNumber(runKm);
  return overRun(s, r, SPLIT_SLACK_KM) ? `Esta parcial tem ${fmt(s)} km, mais do que a corrida (${fmt(r)} km). Confirma as duas distâncias.` : null;
}
export function splitOverTimeProblem({ splitText, runSeconds }) {
  const s = splitSeconds(splitText);
  return overRun(s, runSeconds, SPLIT_SLACK_S) ? `Esta parcial demora mais do que a corrida (${formatDuration(runSeconds)}). Confirma os dois tempos.` : null;
}

/* 18.ª crítica, P2: 2×6 km numa corrida de 10 km, um em 0:10, gravavam-se. Cada parcial passa pela regra
   dos tempos (o ritmo possível), e as distâncias somadas não passam a da corrida. */
/** O ritmo impossível de uma parcial, ou null. Sem sugestão: aqui não há «Usar». */
export function splitPaceProblem({ splitText, splitKm }) {
  const km = readNumber(splitKm);
  const secs = splitSeconds(splitText);
  if (!(km > 0) || !secs) return null;
  const res = runTimeProblem({ text: formatDuration(secs), distanceKm: km });
  return res ? `Esta parcial: ${res.message.replace(/ Querias dizer [^?]*\?$/, ' Confirma a distância e o tempo.')}` : null;
}
/** As parciais somadas a passar a corrida, ou null. */
export function splitsSumProblem({ splits = [], runKm }) {
  const r = readNumber(runKm);
  const soma = splits.reduce((t, s) => t + (readNumber(s?.distance_km) > 0 ? readNumber(s.distance_km) : 0), 0);
  if (!overRun(soma, r, SPLIT_SLACK_KM)) return null;
  return `As parciais somam ${fmt(Math.round(soma * 1000) / 1000)} km, mais do que a corrida (${fmt(r)} km). Confirma as distâncias.`;
}
/** Os tempos das parciais somados a passar a duração, ou null (19.ª crítica: como as distâncias). */
export function splitsTimeSumProblem({ splits = [], runSeconds }) {
  const soma = splits.reduce((t, s) => t + (splitSeconds(s?.minutes) || 0), 0);
  if (!soma || !overRun(soma, runSeconds, SPLIT_SLACK_S)) return null;
  return `As parciais somam ${formatDuration(soma)}, mais do que a corrida (${formatDuration(runSeconds)}). Confirma os tempos.`;
}

/** A FC máxima não fica abaixo da média. Só com as duas escritas. */
export function heartRateOrderProblem(avg, max) {
  const a = readNumber(avg);
  const m = readNumber(max);
  // Uma média fora do possível (400) é erro dela, no campo dela: não passa para a máxima (16.ª crítica, P3).
  if (a !== null && (a < 30 || a > 240)) return null;
  return a !== null && m !== null && m < a ? `A FC máxima (${fmt(m)} bpm) não pode ser menor do que a média (${fmt(a)} bpm).` : null;
}

/** O ritmo máximo de uma corrida: «4:15», entre 1:00 e 30:00 por quilómetro. «banana» virava vazio em silêncio.
 *  Lê-se como os outros campos de ritmo (bloco C, formatos): «4.15», «4'15"», «4m15» e «4:15 /km» também, como
 *  o parsePaceToSeconds que o grava. Só «m:ss» passava, e o resto dizia-se errado. */
export function paceProblem(text, savedSeconds = null) {
  const clean = String(text ?? '').trim();
  if (!clean) return null;
  // «4.5» e «4:5» não se leem: 4:05, 4:30 ou 4:50? (revisão da ligação ao plano, 4)
  const secs = parsePaceStrict(clean);
  if (secs && savedSeconds && secs === Math.round(savedSeconds)) return null;
  return secs && secs >= 60 && secs <= 1800 ? null : 'Escreve o ritmo em minutos e segundos, por exemplo 4:15.';
}

/* As datas, por tipo. Um <input type="date"> aceita o que se escreve à mão: `min` e `max` não travam. */
export const OLDEST_RECORD = '2000-01-01';
export const MIN_AGE = 13;
export const MAX_AGE = 110;
const MAX_RACE_YEARS = 3;
const shiftYears = (iso, n) => `${String(Number(iso.slice(0, 4)) + n).padStart(4, '0')}${iso.slice(4)}`;

/** A data de um registo (corrida, treino, refeição, avaliação): nem futura nem absurdamente antiga. */
export function recordDateProblem(date, { saved = null, today = todayISO() } = {}) {
  if (!date) return 'Indica a data.';
  if (date === saved) return null;
  if (date > today) return 'Esta data ainda não chegou. Escolhe hoje ou um dia antes.';
  if (date < OLDEST_RECORD) return 'Esta data é demasiado antiga. Confirma o ano.';
  return null;
}

/** A hora de um registo de hoje que ainda não chegou (17.ª crítica, P2): 23:50 com o relógio nas 12:07
 *  passava. Uns minutos de folga, para o relógio do telemóvel. `saved`: a hora já gravada, a editar. */
export function recordTimeProblem(date, time, { saved = null, today = todayISO(), now = new Date() } = {}) {
  const t = String(time || '').slice(0, 5);
  if (!t || date !== today || t === String(saved || '').slice(0, 5)) return null;
  const agora = new Date(now.getTime() + 5 * 60000);
  const limite = `${String(agora.getHours()).padStart(2, '0')}:${String(agora.getMinutes()).padStart(2, '0')}`;
  return agora.getDate() === now.getDate() && t > limite ? 'Esta hora ainda não chegou. Escolhe uma hora até agora.' : null;
}

/** A data de nascimento. Vazia é null: é opcional. */
export function birthDateProblem(date, { saved = null, today = todayISO() } = {}) {
  if (!date || date === saved) return null;
  if (date > today) return 'Esta data ainda não chegou. Confirma o ano.';
  if (date < shiftYears(today, -MAX_AGE)) return 'Esta data é demasiado antiga. Confirma o ano.';
  if (date > shiftYears(today, -MIN_AGE)) return `A app é para quem tem ${MIN_AGE} anos ou mais. Confirma o ano.`;
  return null;
}

/** A data de uma prova: nem passada nem a mais de três anos. `saved`: a da prova já gravada; uma prova que já
 *  passou continua a poder corrigir-se para outro dia passado. `past`: a frase da data passada, onde não há
 *  «Registar corrida» (o arranque). */
export function raceDateProblem(date, { saved = null, today = todayISO(), past = 'Esta data já passou. Se já a correste, regista-a em «Registar corrida».' } = {}) {
  if (!date || date === saved) return null;
  if (date < today && !(saved && saved < today && date >= OLDEST_RECORD)) return past;
  if (date > shiftYears(today, MAX_RACE_YEARS)) return 'Esta data está demasiado longe. Confirma o ano.';
  return null;
}

/** A data-alvo das metas: entre duas semanas e dois anos, como diz a linha por baixo dela. */
export function goalDateProblem(date, { saved = null, today = todayISO() } = {}) {
  if (!date || date === saved) return null;
  if (date <= today) return 'Esta data já passou. Escolhe uma data entre duas semanas e dois anos.';
  const days = Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86400000);
  return days < 14 || days > 731 ? 'Escolhe uma data entre duas semanas e dois anos a partir de hoje.' : null;
}
