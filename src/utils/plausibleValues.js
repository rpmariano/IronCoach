import { checkRaceTime, parseClock, WORLD_RECORD_PACE_FLOOR_S_PER_KM } from '@formulas/raceTimeSanity.ts';
import { formatPaceKm, parseDurationToSeconds } from './run';
import { todayISO } from '../lib/utils';
import { formatDurationInput, parseDurationInput } from './gymSets';

/* Valores impossíveis nos registos (8.ª crítica, 2026-12-12): 10 km em 12:00 gravava-se num treino,
   e 720 kg numa pesagem. Os limites apanham o erro de entrada (um zero a mais, as horas em falta), e
   ficam para lá dos extremos reais: um atleta verdadeiro nunca os encontra. */

const fmt = (n) => String(n).replace('.', ',');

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

/** O problema de um tempo numa corrida qualquer, ou null: { message, suggestion: { seconds, text } | null }. */
export function runTimeProblem({ text, distanceKm }) {
  const km = Number(distanceKm);
  const clean = String(text ?? '').trim();
  const clock = clockProblem(clean);
  if (clock) return clock;
  const secs = parseClock(clean);
  if (!secs || !(km > 0)) return null;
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

/** O primeiro valor impossível das medidas, ou null. `labels`: [{ key, label, unit }].
 *  `saved`: a avaliação já gravada, a editar; um valor antigo que ninguém mexeu não trava. */
export function bodyMetricProblem(metrics, labels, saved = null) {
  const weight = readNumber(metrics?.weight_kg);
  for (const { key, label, unit } of labels) {
    const v = readNumber(metrics?.[key]);
    const limits = BODY_LIMITS[key];
    if (v === null || !limits) continue;
    if (saved && readNumber(saved[key]) === v) continue;
    const u = unit === '%' ? '%' : unit ? ` ${unit}` : '';
    if (v < limits[0] || v > limits[1]) {
      return { key, message: `${label}: ${fmt(v)}${u} está fora do possível (entre ${fmt(limits[0])} e ${fmt(limits[1])}${u}). Confirma o valor.` };
    }
    if (weight && PART_OF_WEIGHT.includes(key) && v > weight) {
      return { key, message: `${label}: ${fmt(v)} kg é mais do que o peso (${fmt(weight)} kg). Confirma os dois valores.` };
    }
  }
  return null;
}

/** A altura e o peso do arranque: { height_cm?, weight_kg? }, com a frase de cada um que não serve. */
export function profileValueProblems({ height_cm: height, weight_kg: weight }) {
  const out = {};
  const check = (key, raw, [min, max], unit) => {
    if (String(raw ?? '').trim() === '') return;
    const v = readNumber(raw);
    if (v === null || v < min || v > max) out[key] = `Escreve um valor entre ${min} e ${max} ${unit}.`;
  };
  check('height_cm', height, HEIGHT_LIMITS, 'cm');
  check('weight_kg', weight, BODY_LIMITS.weight_kg, 'kg');
  return out;
}

/* ── O que o atleta declara: a semana típica e a prova ──────────────────
   10.ª crítica: 9999 km por semana, 99 dias, uma prova em 2020 e 99999 km passavam no arranque. */
export const WEEKLY_KM_LIMITS = [0, 400];
export const DAYS_PER_WEEK_LIMITS = [0, 7];
// Dos 100 m às provas de vários dias.
export const RACE_KM_LIMITS = [0.1, 1000];
const RACE_ELEVATION_LIMITS = [0, 30000];

const outside = (raw, [min, max], unit, { whole = false } = {}) => {
  if (String(raw ?? '').trim() === '') return null;
  const v = readNumber(raw);
  if (v !== null && v >= min && v <= max && (!whole || Number.isInteger(v))) return null;
  return `Escreve um ${whole ? 'número' : 'valor'} entre ${fmt(min)} e ${fmt(max)}${unit ? ` ${unit}` : ''}.`;
};

/** Os km e os dias por semana do arranque: { weekly_km?, days_per_week? }, com a frase de cada um. */
export function weeklyHabitProblems({ weekly_km: km, days_per_week: days }) {
  const out = {};
  const badKm = outside(km, WEEKLY_KM_LIMITS, 'km');
  const badDays = outside(days, DAYS_PER_WEEK_LIMITS, '', { whole: true });
  if (badKm) out.weekly_km = badKm;
  if (badDays) out.days_per_week = badDays;
  return out;
}

/** A frase de uma distância de prova impossível, ou null (vazia também é null). */
export const raceDistanceProblem = (km) => outside(km, RACE_KM_LIMITS, 'km');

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
  if (!/^\d{1,3}$|^\d{1,3}:[0-5]\d$|^\d{1,2}:[0-5]\d:[0-5]\d$/.test(time) || !parseDurationToSeconds(time)) {
    return { message: 'Escreve o tempo em mm:ss ou h:mm:ss, por exemplo 50:00 ou 1:45:00.', suggestion: null };
  }
  if (raceDistanceProblem(km)) return null;
  return runTimeProblem({ text: time.includes(':') ? time : `${time}:00`, distanceKm: readNumber(km) });
}

/** A prova do arranque, que é toda opcional: só o que foi escrito e não serve.
 *  `goalUntouched`: o objetivo é o que já está gravado nessa prova, e ninguém lhe mexeu: não trava. */
export function declaredRaceProblems({ race_date: date, race_distance_km: km, race_target_time: goal, race_type: type, race_elevation_gain_m: climb }, today = todayISO(), { goalUntouched = false } = {}) {
  const out = {};
  if (date && date < today) out.race_date = 'Esta data já passou. Escolhe a data da prova.';
  const badKm = raceDistanceProblem(km);
  if (badKm) out.race_distance_km = badKm;
  const badGoal = goalUntouched ? null : raceGoalProblem({ race_distance_km: km, race_target_time: goal });
  if (badGoal) out.race_target_time = badGoal.message;
  const badClimb = type === 'trail' && outside(climb, RACE_ELEVATION_LIMITS, 'm');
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
export function gymValueProblem({ exercises = [], durationStr = '', avgHr, maxHr, calories }, saved = null) {
  for (const ex of exercises) {
    const name = (ex.name || '').trim();
    if (!name || ex.type === 'cardio') continue;
    const savedSets = (saved?.exercises || []).filter((e) => sameName(e.name, name)).flatMap((e) => e.sets || []);
    const wasSaved = (field, v) => savedSets.some((x) => readNumber(x[field]) === v);
    const maxKg = LEG_MACHINE.test(name) ? MAX_LEG_MACHINE_KG : MAX_LOAD_KG;
    for (const [i, s] of (ex.sets || []).entries()) {
      const kg = readNumber(s.weight);
      const reps = readNumber(s.reps);
      if (kg !== null && (kg < 0 || kg > maxKg) && !wasSaved('weight', kg)) {
        return { exerciseKey: ex.key, field: `gs-kg-${s.key}`, message: `${name}, série ${i + 1}: ${fmt(kg)} kg está fora do possível. Confirma a carga.` };
      }
      // Nas séries em segundos (prancha) o mesmo campo são segundos.
      if (reps !== null && (reps < 0 || (ex.repUnit !== 's' && reps > MAX_REPS)) && !wasSaved('reps', reps)) {
        return { exerciseKey: ex.key, field: `gs-reps-${s.key}`, message: `${name}, série ${i + 1}: ${fmt(reps)} repetições está fora do possível. Confirma o valor.` };
      }
    }
  }
  const secs = parseDurationInput(String(durationStr || ''));
  if (secs === null && String(durationStr ?? '').trim()) {
    return { field: DURATION_FIELD, message: durationUnreadText(durationStr) };
  }
  if (Number.isFinite(secs) && secs > 86400 && secs !== readNumber(saved?.durationSeconds)) {
    return { field: DURATION_FIELD, message: 'Duração: mais de 24 horas. Confirma o valor.' };
  }
  for (const m of GYM_METRICS) {
    const v = readNumber({ avgHr, maxHr, calories }[m.key]);
    if (v !== null && (v < m.min || v > m.max) && v !== readNumber(saved?.[m.key])) {
      return { field: m.id, message: `${m.label}: ${fmt(v)} ${m.unit} está fora do possível. Confirma o valor.` };
    }
  }
  return null;
}

/** Um treino sem nada dentro: nem exercícios, nem métricas, nem tipo, nem observações. */
export function gymIsEmpty({ exercises = [], categories = [], classTypes = [], kind, durationStr, calories, avgHr, maxHr, exertion, name, notes }) {
  const filled = (v) => String(v ?? '').trim() !== '';
  if (exercises.some((ex) => filled(ex.name))) return false;
  if (kind === 'aula' ? classTypes.length : categories.length) return false;
  // O esforço vai de 1 a 10: um 0 (de um rascunho antigo) é «sem esforço».
  return !(Number(exertion) > 0) && ![durationStr, calories, avgHr, maxHr, name, notes].some(filled);
}
