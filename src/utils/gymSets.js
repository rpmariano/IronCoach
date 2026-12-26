import { foodKey } from '@formulas/foodKey.ts';
import { cardioSpecFor } from '@formulas/cardioFields.ts';
import { isIsometricExercise } from '@formulas/isometric.ts';
import { isMeasurableGoal } from '@formulas/goalCheck.ts';

/* O registo de ginásio no cliente: duração escrita ↔ segundos, o modelo de um
   exercício no formulário (força ou cardio, com objetivo) e a conversão para
   o que a analyze-gym grava — workout_session_sets e exercises_meta.
   Registo unificado (specs/plano-registo-plano-coach.md §2.2, F1). */

/* A duração escrita, em segundos, ou null se não se lê (ou é zero). Aceita «45», «45 min», «1h»,
   «1h30», «1 h 30 min», «1,5 h», «45:30» (minutos e segundos) e «1:05:10». Tem de se ler tudo: o que
   sobra não se ignora, senão «1h30m» dava 1 minuto (9.ª crítica). «1:30» continua a ser 1 min 30 s,
   como as sessões gravadas o mostram ao editar; o campo diz o valor lido (describeDuration). */
export function parseDurationInput(val) {
  const s = String(val ?? '').trim().toLowerCase().replace(/(\d),(\d)/g, '$1.$2');
  if (!s) return null;
  let secs = null;
  const clock = s.match(/^(?:(\d+):([0-5]?\d)|(\d+)):([0-5]?\d)$/);
  if (clock) {
    const [, h, m, onlyM, sec] = clock;
    secs = Number(h || 0) * 3600 + Number(m ?? onlyM) * 60 + Number(sec);
  } else {
    const N = '(\\d+(?:\\.\\d+)?)';
    const H = `${N}\\s*(?:h|hr|hrs|hora|horas)\\.?`;
    const M = `${N}\\s*(?:m|min|mins|minuto|minutos)\\.?`;
    const S = `${N}\\s*(?:s|seg|segs|segundo|segundos)\\.?`;
    // Depois das horas, um número sozinho são minutos («1h30»); depois dos minutos, segundos.
    const words = s.match(new RegExp(`^(?:${H})?\\s*(?:e\\s+)?(?:${M})?\\s*(?:e\\s+)?(?:${S})?$`));
    const hm = s.match(new RegExp(`^${H}\\s*(?:e\\s+)?${N}$`));
    const plain = s.match(new RegExp(`^${N}$`));
    /* Uma só regra para os algarismos sozinhos (17.ª crítica, P2), em todos os campos de tempo: até três são
       minutos («90» é 1h30), quatro ou mais leem-se como no cronómetro («4500» é 45:00, «15128» 1:51:28). */
    const stopwatch = /^\d{4,}$/.test(s) ? s.padStart(6, '0') : null;
    // Como no relógio, minutos e segundos até 59: «9999» não é um tempo.
    if (stopwatch) secs = Number(stopwatch.slice(-4, -2)) > 59 || Number(stopwatch.slice(-2)) > 59 ? null
      : Number(stopwatch.slice(0, -4)) * 3600 + Number(stopwatch.slice(-4, -2)) * 60 + Number(stopwatch.slice(-2));
    else if (plain) secs = Number(plain[1]) * 60;
    else if (hm) secs = Number(hm[1]) * 3600 + Number(hm[2]) * 60;
    else if (words) secs = Number(words[1] || 0) * 3600 + Number(words[2] || 0) * 60 + Number(words[3] || 0);
  }
  return secs > 0 ? Math.round(secs) : null;
}

// Inverso de parseDurationInput, para pré-preencher o campo de texto ao
// editar uma sessão já gravada (duration_seconds vem sempre em segundos).
export function formatDurationInput(seconds) {
  const totalSeconds = Math.round(seconds);
  if (!totalSeconds) return '';
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

// ── O exercício no formulário ────────────────────────────────────────────
// { key, name, type: 'forca'|'cardio', goal, fields, distanceUnit,
//   planBlockIndex, sets: [{ key, reps, weight, done, durationMin, distance, laps }] }
// Um rascunho antigo (antes do registo unificado) não tem type nem goal:
// lê-se como força, sem objetivo.

let seq = 0;
const uid = (p) => `${p}-${Date.now()}-${seq++}`;

const blank = (v) => v === '' || v === null || v === undefined;
const num = (v) => {
  if (blank(v)) return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

export const exerciseType = (ex) => (ex?.type === 'cardio' ? 'cardio' : 'forca');

/* #118 (2026-11-10, o Rui: «No hollow não são 30 reps mas sim segundos»). Os isométricos (hollow,
   prancha, wall sit, dead hang…) contam-se em segundos, não em repetições. Na força, cada exercício
   tem a unidade da série — 'reps' ou 's' (`repUnit`); sem escolha, vem do nome. Em segundos, o
   valor vive no mesmo campo da série (s.reps, para a sugestão, o ✓ e o − / + servirem iguais) e
   grava-se em workout_session_sets.duration_seconds, com reps a null — a coluna já existe e a
   analyze-gym já a aceita numa série de força (parseManualSets). */
const fold = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/* O classificador é o do servidor (@formulas/isometric.ts, dev-back 0d76f4d4): a app e o servidor
   decidem igual — prancha, hollow, wall sit/cadeirinha/agachamento na parede, dead hang/suspensão na
   barra, L-sit, superman hold, «isométrico»; fora os nomes com movimento (elevação, remada, pernas,
   jacks, toques…). «Superman» sozinho é de reps. «Estático» não conta (a bicicleta estática). */
export const isIsometricName = (name) => isIsometricExercise(name);
/** A unidade das séries de um exercício de força: a escolhida, senão a do nome. */
export const repUnitOf = (ex) => (ex?.repUnit === 's' || ex?.repUnit === 'reps' ? ex.repUnit : (isIsometricName(ex?.name) ? 's' : 'reps'));
/** Os segundos escritos num objetivo («30 s», «45 segundos», «hold 20s»), ou null. */
export function secondsFromGoal(goal) {
  const m = fold(goal).match(/(\d+)\s*(s|seg|segs|segundos?)\b/);
  return m ? Number(m[1]) : null;
}

export function newSet(values = {}) {
  return { key: uid('s'), reps: '', weight: '', done: false, durationMin: '', distance: '', laps: '', ...values };
}

/** Os campos de cardio deste exercício: os que ele já tem, senão os do
 *  catálogo, senão só o tempo. */
export function cardioFieldsOf(ex) {
  if (Array.isArray(ex?.fields) && ex.fields.length) return ex.fields;
  return cardioSpecFor(ex?.name)?.fields ?? ['duration'];
}

export function distanceUnitOf(ex) {
  return ex?.distanceUnit || cardioSpecFor(ex?.name)?.distanceUnit || 'km';
}

export function newExercise({ name = '', type, goal = '', fields = null, distanceUnit = null, planBlockIndex = null, sets = null, repUnit = null } = {}) {
  const t = type || (cardioSpecFor(name) ? 'cardio' : 'forca');
  return {
    key: uid('e'),
    name,
    type: t,
    goal,
    fields,
    distanceUnit,
    planBlockIndex,
    ...(repUnit ? { repUnit } : {}),
    sets: sets ?? (t === 'cardio' ? [newSet()] : [newSet()]),
  };
}

/** Mudar o nome: um exercício ainda vazio que passe a ser cardio conhecido
 *  ("Bicicleta", "Remo") muda de tipo sozinho. Com valores lá, não se mexe. */
export function renameExercise(ex, name) {
  const untouched = ex.sets.every(s => blank(s.reps) && blank(s.weight) && blank(s.durationMin) && blank(s.distance) && blank(s.laps));
  const spec = cardioSpecFor(name);
  if (untouched && spec && exerciseType(ex) !== 'cardio') return { ...ex, name, type: 'cardio', fields: null, sets: [newSet()] };
  return { ...ex, name };
}

/** Um exercício do Armário pronto a registar: 3 séries vazias na força (os
 *  valores da última vez aparecem como sugestão e o ✓ confirma-os), uma linha
 *  no cardio. */
export function exerciseFromLocker(row) {
  const type = row?.block_type === 'cardio' ? 'cardio' : 'forca';
  return newExercise({
    name: row?.name || '',
    type,
    fields: type === 'cardio' && Array.isArray(row?.cardio_fields) && row.cardio_fields.length ? row.cardio_fields : null,
    sets: type === 'cardio' ? [newSet()] : [newSet(), newSet(), newSet()],
  });
}

/* O peso de uma série (21.ª crítica, n.º 11, decisão do Rui): o que se grava é o que está no campo. O sugerido entra
   lá ao escrever as repetições; apagado de propósito, fica vazio. A série lembra de onde ele veio, e isso vai no
   rascunho com ela:
   · `weightAuto`: entrou sozinho (com as repetições, ou pelo ✓), e sai se as repetições se apagarem;
   · `weightOff`: a pessoa apagou-o, e nada volta a pô-lo sem ela o escrever.
   As repetições seguem a mesma regra ao contrário (decisão do Rui, 2026-12-26): as sugeridas entram ao escrever o peso
   (`repsAuto`), saem se ele se apagar, e apagadas de propósito (`repsOff`) não voltam a entrar com ele. */

/** A sugestão para uma série: a série anterior preenchida, senão a última
 *  vez que o atleta fez o exercício (Armário). Nunca inventa. Com `saved` (a editar um treino já gravado) não há
 *  sugestão nenhuma, nem para mostrar nem para preencher. */
export function setSuggestion(ex, setIdx, last, { saved = false } = {}) {
  if (saved) return null;
  const sug = suggestionFor(ex, setIdx, last);
  return sug && ex.sets[setIdx]?.weightOff ? { ...sug, weight: '' } : sug;
}

function suggestionFor(ex, setIdx, last) {
  // Uma série que veio do plano: as reps alvo e o kg da última vez (Armário),
  // lido na hora — a Carol não prescreve kg (decisão 5).
  const own = ex.sets[setIdx];
  if (own?.plan) {
    // As reps são o alvo do plano; a carga segue a que ele já usou numa série
    // anterior desta sessão, senão a da última vez (revisão pré-deploy, N10).
    let prevW = '';
    for (let i = setIdx - 1; i >= 0; i--) {
      if (!blank(ex.sets[i]?.weight)) { prevW = ex.sets[i].weight; break; }
    }
    const lastW = last?.last_weight != null && Number(last.last_weight) > 0 ? last.last_weight : '';
    return { reps: own.plan.reps ?? '', weight: !blank(prevW) ? prevW : (!blank(own.plan.weight) ? own.plan.weight : lastW) };
  }
  for (let i = setIdx - 1; i >= 0; i--) {
    const s = ex.sets[i];
    if (s && (!blank(s.reps) || !blank(s.weight))) return { reps: s.reps, weight: s.weight };
  }
  if (last && (last.last_reps != null || last.last_weight != null)) {
    return { reps: last.last_reps ?? '', weight: last.last_weight ?? '' };
  }
  return null;
}

/** O peso sugerido que se mostra no campo vazio, e de onde o ✓ e o − / + partem: só antes de haver repetições
 *  escritas. Depois, um campo sem peso é uma série sem peso, e o exemplo a cinzento parecia um valor. */
export function weightHint(ex, setIdx, last, opts) {
  if (!blank(ex.sets[setIdx]?.reps)) return '';
  const w = setSuggestion(ex, setIdx, last, opts)?.weight;
  return num(w) > 0 ? String(w) : '';
}

/** As repetições sugeridas que se mostram no campo vazio, e de onde o ✓ e o − / + partem: só antes de haver peso
 *  escrito. Depois, um campo vazio grava-se vazio. */
export function repsHint(ex, setIdx, last, opts) {
  if (!blank(ex.sets[setIdx]?.weight)) return '';
  return String(setSuggestion(ex, setIdx, last, opts)?.reps ?? '');
}

/** Escrever as repetições ou o peso de uma série, pelo campo ou pelos botões. */
export function typeSetValue(ex, setKey, field, value, last, opts) {
  return {
    ...ex,
    sets: ex.sets.map((s, i) => {
      if (s.key !== setKey) return s;
      if (field === 'weight') {
        const next = { ...s, weight: value, weightAuto: undefined, weightOff: blank(value) || undefined };
        if (blank(value)) return s.repsAuto ? { ...next, reps: '', repsAuto: undefined } : next;
        const r = setSuggestion(ex, i, last, opts)?.reps;
        return blank(s.reps) && !s.repsOff && num(r) > 0 ? { ...next, reps: String(r), repsAuto: true } : next;
      }
      const next = { ...s, [field]: value };
      if (field !== 'reps') return next;
      Object.assign(next, { repsAuto: undefined, repsOff: blank(value) || undefined });
      if (blank(value)) return s.weightAuto ? { ...next, weight: '', weightAuto: undefined } : next;
      const w = setSuggestion(ex, i, last, opts)?.weight;
      return blank(s.weight) && num(w) > 0 ? { ...next, weight: String(w), weightAuto: true } : next;
    }),
  };
}

/** Esta série vai no pedido? Sem valor nenhum que se grave, cai (flattenExercises). */
export const savesSet = (ex, s) => flattenExercises([{ ...ex, name: (ex.name || '').trim() || '-', sets: [s] }]).length > 0;
/** Feita, para contar e para se ver: com ✓ e com alguma coisa para gravar (um rascunho antigo pode trazer um ✓ vazio, e
 *  no cardio pode apagar-se o valor depois do ✓). */
export const isSetDone = (ex, s) => !!s.done && savesSet(ex, s);

/** O ✓ de uma série no modo Live: marca-a feita e, se estiver vazia, preenche com a sugestão. Sem nada para gravar, não
 *  fica feita: quem chama leva o foco ao campo. Desmarcar não apaga nada. */
export function toggleSetDone(ex, setKey, last, opts) {
  const marcada = tickSet(ex, setKey, last, opts);
  return { ...marcada, sets: marcada.sets.map((s, i) => {
    if (s.key !== setKey || !s.done || savesSet(ex, s)) return s;
    const antes = ex.sets[i];
    return antes.done ? { ...antes, done: false } : antes;
  }) };
}

function tickSet(ex, setKey, last, opts) {
  return {
    ...ex,
    sets: ex.sets.map((s, i) => {
      if (s.key !== setKey) return s;
      if (isSetDone(ex, s)) return { ...s, done: false };
      if (exerciseType(ex) === 'cardio') {
        // Cardio do plano: o ✓ confirma os alvos que ficaram por escrever.
        const p = s.plan || {};
        return {
          ...s,
          done: true,
          durationMin: blank(s.durationMin) && !blank(p.durationMin) ? String(p.durationMin) : s.durationMin,
          distance: blank(s.distance) && !blank(p.distance) ? String(p.distance) : s.distance,
          laps: blank(s.laps) && !blank(p.laps) ? String(p.laps) : s.laps,
        };
      }
      const w = blank(s.weight) ? weightHint(ex, i, last, opts) : '';
      return {
        ...s,
        done: true,
        reps: blank(s.reps) ? repsHint(ex, i, last, opts) : s.reps,
        ...(w ? { weight: w, weightAuto: true } : {}),
      };
    }),
  };
}

/** "Marcar todas": cada série por confirmar fica feita, com a sugestão onde
 *  estiver vazia — o exercício do plano cumprido tal e qual, num toque. Cada uma fica com o que mostrava antes do
 *  toque: uma série a mais do que o plano levava as repetições acabadas de pôr na anterior. A que não mostrava nada
 *  fica por fazer. */
export function markAllDone(ex, last) {
  return { ...ex, sets: ex.sets.map((s, i) => (isSetDone(ex, s) ? s : toggleSetDone(ex, s.key, last).sets[i])) };
}

/** Há séries vindas do plano ainda por confirmar? (Não contam ao gravar.) */
export const hasUnconfirmedPlanSets = (ex) => ex.sets.some(s => s.plan && !s.done && blank(s.reps) && blank(s.weight) && blank(s.durationMin) && blank(s.distance) && blank(s.laps));

/** Ajuste rápido (+2,5 kg, −1 rep) a partir do valor escrito ou da sugestão. */
export function nudgeSet(ex, setKey, field, delta, last, opts) {
  const i = ex.sets.findIndex((s) => s.key === setKey);
  if (i < 0) return ex;
  const typed = num(ex.sets[i][field]);
  const base = typed ?? num((field === 'weight' ? weightHint : repsHint)(ex, i, last, opts)) ?? 0;
  // «−» sem valor nenhum (nem sugestão) não faz nada: não grava 0 nem negativo.
  if (delta < 0 && typed == null && base <= 0) return ex;
  const next = Math.round((base + delta) * 100) / 100;
  // Descer até 0 (ou menos) limpa o campo — um 0 escrito por engano não conta como valor. Vale como escrever.
  return typeSetValue(ex, setKey, field, next > 0 ? String(next) : '', last, opts);
}

// Achata exercícios→séries em linhas prontas para workout_session_sets,
// espelhando flattenSets em supabase/functions/analyze-gym/index.ts — mesmas
// colunas (exercise_name, set_index, reps, weight), mais as de cardio
// (duration_seconds, distance_km, laps). Uma série sem valor nenhum cai.
export function flattenExercises(exercises) {
  const rows = [];
  for (const ex of exercises) {
    const name = (ex.name || '').trim();
    if (!name) continue;
    const cardio = exerciseType(ex) === 'cardio';
    const metres = distanceUnitOf(ex) === 'm';
    ex.sets.forEach((s, i) => {
      if (cardio) {
        const minutes = num(s.durationMin);
        const dist = num(s.distance);
        const laps = num(s.laps);
        const row = {
          exercise_name: name,
          set_index: i,
          reps: null,
          weight: null,
          duration_seconds: minutes && minutes > 0 ? Math.round(minutes * 60) : null,
          distance_km: dist && dist > 0 ? (metres ? dist / 1000 : dist) : null,
          laps: laps && laps > 0 ? Math.round(laps) : null,
        };
        if (row.duration_seconds === null && row.distance_km === null && row.laps === null) return;
        rows.push(row);
        return;
      }
      const value = blank(s.reps) ? null : parseInt(s.reps);
      const weight = blank(s.weight) ? null : parseFloat(String(s.weight).replace(',', '.'));
      // #118: em segundos, o valor vai para duration_seconds e as reps ficam vazias.
      if (repUnitOf(ex) === 's') {
        const secs = value && value > 0 ? value : null;
        if (secs === null && weight === null) return;
        rows.push({ exercise_name: name, set_index: i, reps: null, weight, duration_seconds: secs });
        return;
      }
      if (value === null && weight === null) return;
      rows.push({ exercise_name: name, set_index: i, reps: value, weight });
    });
  }
  return rows;
}

/** O objetivo e o tipo de cada exercício com nome (workout_sessions.exercises_meta). */
export function buildExercisesMeta(exercises) {
  const out = [];
  const seen = new Set();
  for (const ex of exercises) {
    const name = (ex.name || '').trim();
    const key = foodKey(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({
      name,
      goal: (ex.goal || '').trim() || null,
      block_type: exerciseType(ex),
      // #118: a unidade das séries de força, para um exercício em segundos gravado só com peso
      // reabrir em segundos (o servidor tem de a guardar em parseExercisesMeta).
      ...(exerciseType(ex) === 'forca' ? { rep_unit: repUnitOf(ex) } : {}),
      plan_block_index: Number.isInteger(ex.planBlockIndex) ? ex.planBlockIndex : null,
      // Decisão 9: o que se mede (reps, minutos, km, ritmo) a Carol julga pelos
      // números; só o qualitativo ("descida em 3 s") leva o que ele confirmou.
      goal_met: !isMeasurableGoal(ex.goal) && typeof ex.goalMet === 'boolean' ? ex.goalMet : null,
      // A afinação da máquina só vai se ele a escreveu ou apagou neste registo
      // (decisão 10): sem mexer, o servidor deixa a que o Armário já tem.
      ...(typeof ex.machineSettings === 'string' ? { machine_settings: ex.machineSettings.trim().slice(0, 120) } : {}),
    });
  }
  return out;
}

/** Os exercícios de uma sessão gravada, para a editar: séries agrupadas por
 *  nome, o tipo e o objetivo do exercises_meta (ou deduzidos das séries). */
export function exercisesFromSession(session) {
  const metaByKey = new Map((Array.isArray(session?.exercises_meta) ? session.exercises_meta : [])
    .filter(m => m?.name).map(m => [foodKey(m.name), m]));
  const grouped = new Map();
  for (const s of session?.workout_session_sets || []) {
    const name = s.exercise_name || 'Exercício';
    if (!grouped.has(name)) grouped.set(name, []);
    grouped.get(name).push(s);
  }
  return Array.from(grouped.entries()).map(([name, rows], i) => {
    const meta = metaByKey.get(foodKey(name));
    const isCardioRow = (r) => (r.duration_seconds || r.distance_km || r.laps) && !r.reps && !r.weight;
    // #118: um isométrico gravado só com tempo (sem meta, antes de 17-10) é força em segundos — mas
    // um cardio que o catálogo conhece (a bicicleta estática) é sempre cardio: lê-lo como força
    // perdia a distância e as voltas ao regravar (revisão do c4fa1fa9).
    const type = meta?.block_type === 'cardio' || meta?.block_type === 'forca'
      ? meta.block_type
      : (rows.every(isCardioRow) && (cardioSpecFor(name) || !isIsometricName(name)) ? 'cardio' : 'forca');
    // A unidade gravada no meta (rep_unit) manda; sem ela, só tempo e nenhuma rep é em segundos.
    const inSeconds = type === 'forca' && (meta?.rep_unit === 's' || meta?.rep_unit === 'reps'
      ? meta.rep_unit === 's'
      : rows.some(r => Number(r.duration_seconds) > 0) && rows.every(r => r.reps == null || r.reps === ''));
    const metres = cardioSpecFor(name)?.distanceUnit === 'm';
    const sorted = rows.slice().sort((a, b) => (a.set_index ?? 0) - (b.set_index ?? 0));
    const fields = type === 'cardio'
      ? ['duration', 'distance', 'laps'].filter(f => sorted.some(r => (f === 'duration' ? r.duration_seconds : f === 'distance' ? r.distance_km : r.laps)))
      : null;
    return {
      key: `e-${i}-${name}`,
      name,
      type,
      goal: meta?.goal || '',
      goalMet: typeof meta?.goal_met === 'boolean' ? meta.goal_met : null,
      fields: fields && fields.length ? fields : null,
      distanceUnit: null,
      planBlockIndex: Number.isInteger(meta?.plan_block_index) ? meta.plan_block_index : null,
      ...(type === 'forca' ? { repUnit: inSeconds ? 's' : 'reps' } : {}),
      sets: sorted.map((r, j) => ({
        key: r.id || `s-${i}-${j}`,
        reps: inSeconds ? (r.duration_seconds ? String(r.duration_seconds) : '') : (r.reps ?? ''),
        weight: r.weight ?? '',
        done: false,
        durationMin: r.duration_seconds ? String(Math.round((r.duration_seconds / 60) * 10) / 10) : '',
        distance: r.distance_km ? String(metres ? Math.round(r.distance_km * 1000) : r.distance_km) : '',
        laps: r.laps ?? '',
      })),
    };
  });
}

/** O Armário indexado pelo nome normalizado, para "da última vez". */
export function lockerIndex(rows) {
  const map = new Map();
  for (const r of rows || []) if (r?.name_key) map.set(r.name_key, r);
  return map;
}

export const lockerEntryFor = (index, name) => index?.get(foodKey(name || '')) || null;

/** "40 kg × 10" / "20 min · 8 km" — a última vez, numa linha curta. */
export function describeLast(row) {
  if (!row) return null;
  if (row.block_type === 'cardio') return null;
  const w = row.last_weight != null && Number(row.last_weight) > 0 ? `${String(row.last_weight).replace('.', ',')} kg` : null;
  const r = row.last_reps != null ? `${row.last_reps}` : null;
  if (w && r) return `${w} × ${r}`;
  if (r) return `${r} reps`;
  return w;
}

// ── Ler os prints e as notas para o formulário (F2, Opção A) ─────────────

const secToMin = (s) => (s ? String(Math.round((s / 60) * 10) / 10) : '');

/** Os exercícios que a Carol leu (preview da analyze-gym), no modelo do
 *  formulário. `planBlocks` são os blocos da prescrição do item do plano: o
 *  índice que ela devolveu traz o objetivo do plano de volta. */
export function exercisesFromPreview(preview, planBlocks = []) {
  return (preview?.exercises || []).map((pe, i) => {
    const idx = Number.isInteger(pe.plan_block_index) ? pe.plan_block_index : null;
    const goal = (idx !== null && planBlocks[idx]?.goal) || '';
    if (pe.type === 'cardio') {
      const s = pe.sets?.[0] || {};
      const metres = cardioSpecFor(pe.name)?.distanceUnit === 'm';
      const present = ['duration', 'distance', 'laps'].filter(f => (f === 'duration' ? s.duration_seconds : f === 'distance' ? s.distance_km : s.laps));
      const fields = ['duration', 'distance', 'laps'].filter(f => present.includes(f) || (cardioSpecFor(pe.name)?.fields || ['duration']).includes(f));
      return newExercise({
        name: pe.name,
        type: 'cardio',
        goal,
        fields,
        distanceUnit: metres ? 'm' : null,
        planBlockIndex: idx,
        sets: [newSet({
          durationMin: secToMin(s.duration_seconds),
          distance: s.distance_km ? String(metres ? Math.round(s.distance_km * 1000) : s.distance_km) : '',
          laps: s.laps ? String(s.laps) : '',
        })],
      });
    }
    // #118: as séries lidas só com tempo (o hollow do Hevy, «0:30») são segundos.
    const timed = (pe.sets || []).length > 0 && pe.sets.some(s => Number(s.duration_seconds) > 0) && pe.sets.every(s => !s.reps);
    return newExercise({
      name: pe.name,
      type: 'forca',
      goal,
      planBlockIndex: idx,
      ...(timed ? { repUnit: 's' } : {}),
      // Nomeado sem números (bug #67): uma série vazia para ele preencher.
      sets: (pe.sets || []).length
        ? pe.sets.map(s => newSet({ reps: timed ? (s.duration_seconds ? String(Math.round(s.duration_seconds)) : '') : (s.reps ?? ''), weight: s.weight ?? '' }))
        : null,
    });
  });
}

/* Lido ou escrito (revisão do bloco A, 2; a regra da avaliação). `fromRead` é `{ campo: valor lido }` dos
   campos que uma leitura preencheu; `readExercises` é `{ key: assinatura }` dos exercícios que vieram de uma
   leitura. Um lido que ninguém mudou desde então está aberto à leitura seguinte; o escrito nunca se perde. */
const READ_FIELDS = ['categories', 'classTypes', 'name', 'durationStr', 'calories', 'avgHr', 'maxHr', 'exertion'];
const sameValue = (a, b) => (Array.isArray(a) || Array.isArray(b) ? JSON.stringify(a ?? []) === JSON.stringify(b ?? []) : String(a ?? '') === String(b ?? ''));
const filledValue = (v) => (Array.isArray(v) ? v.length > 0 : !blank(v) && v !== 0);
/** A assinatura de um exercício: muda quando ele mexe em qualquer coisa dele (revisão do bloco A, print trocado,
 *  1: só olhava para o nome, o tipo e as séries, e o objetivo escrito no «Como se faz» saía na leitura seguinte).
 *  Tudo menos as chaves; um campo vazio (null, undefined, '') conta como ausente. */
const signaturePart = (o, skip) => Object.keys(o || {}).filter((k) => !skip.includes(k) && o[k] != null && o[k] !== '').sort().map((k) => [k, o[k]]);
export const exerciseSignature = (e) => JSON.stringify([signaturePart(e, ['key', 'sets']), (e.sets || []).map((s) => signaturePart(s, ['key']))]);
/* O lugar de cada exercício lido (revisão do bloco A, print trocado, 2.ª ronda): `readExercises` é
   `{ key: { sig, name, ord } }`: a assinatura de quando foi lido, o nome lido e a ordem entre os lidos desse
   nome. O lugar segue o nome lido, por isso mudar-lhe o nome não traz o original de volta. Um rascunho antigo
   (`{ key: assinatura }`) ganha o nome atual e a ordem na lista. */
function lugaresLidos(exercises, readExercises) {
  const out = new Map();
  const proxima = new Map();
  for (const e of exercises || []) {
    const m = readExercises?.[e.key];
    if (!m) continue;
    const mm = typeof m === 'string' ? { sig: m } : m;
    const name = mm.name ?? foodKey(e.name);
    const ord = Number.isInteger(mm.ord) ? mm.ord : (proxima.get(name) || 0);
    proxima.set(name, Math.max(proxima.get(name) || 0, ord + 1));
    out.set(e.key, { sig: mm.sig, name, ord });
  }
  return out;
}
/** Os campos lidos que ele já mudou saem de `fromRead`: passam a escritos, e voltar ao valor de antes não os
 *  devolve (revisão do bloco A, print trocado, 2.ª ronda). Devolve o mesmo objeto se nada mudou. */
export function podarLidos(form, fromRead) {
  let out = fromRead;
  for (const [k, v] of Object.entries(fromRead || {})) {
    if (!sameValue(form?.[k], v)) { if (out === fromRead) out = { ...fromRead }; delete out[k]; }
  }
  return out;
}
/** Os campos lidos que ninguém mudou. */
export function untouchedReadFields(form, fromRead) {
  return Object.entries(fromRead || {}).filter(([k, v]) => READ_FIELDS.includes(k) && filledValue(form?.[k]) && sameValue(form[k], v)).map(([k]) => k);
}
/** As chaves dos exercícios lidos que ninguém mudou. */
export function untouchedReadExercises(exercises, readExercises) {
  const lugares = lugaresLidos(exercises, readExercises);
  return (exercises || []).filter((e) => lugares.get(e.key)?.sig === exerciseSignature(e)).map((e) => e.key);
}
/** O valor vazio de cada campo lido, para o largar. */
export const READ_FIELD_EMPTY = { categories: [], classTypes: [], name: '', durationStr: '', calories: '', avgHr: '', maxHr: '', exertion: '' };

/** O que a leitura acrescenta ao formulário — só o que o atleta ainda não
 *  escreveu. "O que ele escreveu ganha ao que ela leu": grupos, nome e
 *  métricas só entram se estiverem vazios; os exercícios juntam-se, sem repetir
 *  um nome que já lá esteja. Devolve o que mudar e uma contagem para a frase.
 *  Bug #127: a duração que o atleta não escreveu (form.durationAuto: veio
 *  do plano ou de outra leitura) é substituída pela do print. */
export function mergePreview(form0, preview, planBlocks = [], { fromRead = {}, readExercises = {}, gone = false } = {}) {
  const patch = {};
  let metrics = 0;
  const m = preview.metrics || {};
  const readDuration = m.duration_seconds ? formatDurationInput(m.duration_seconds) : '';
  const previewExercises = exercisesFromPreview(preview, planBlocks);
  /* Revisão do bloco A, 2: o que esta leitura traz, campo a campo. Um lido intacto que ela traz fica aberto
     (como vazio); um que não traz fica, a não ser que um print da leitura de onde veio já tenha saído
     (`gone`). Uma leitura sem nada não mexe em nada. */
  const brought = {
    categories: !!preview.categories?.length,
    classTypes: form0.kind === 'aula' && !!preview.class_types?.length,
    name: !!preview.session_name,
    durationStr: !!readDuration,
    calories: m.calories_kcal != null,
    avgHr: !!m.avg_hr,
    maxHr: !!m.max_hr,
    exertion: !!m.exertion,
  };
  const algumValor = Object.values(brought).some(Boolean) || previewExercises.length > 0;
  const nextFromRead = {};
  const form = { ...form0 };
  for (const k of algumValor ? untouchedReadFields(form0, fromRead) : []) {
    if (brought[k] || gone) { form[k] = READ_FIELD_EMPTY[k]; if (!brought[k]) patch[k] = READ_FIELD_EMPTY[k]; }
    else nextFromRead[k] = fromRead[k];
  }
  if (!algumValor) Object.assign(nextFromRead, fromRead || {});
  /* Por lugares (revisão do bloco A, print trocado, 2.ª ronda): cada exercício lido tem o seu (o nome lido, a
     assinatura de quando foi lido e a ordem entre os lidos desse nome). Num lugar que ele mudou fica o dele e o
     novo desse lugar não entra; num lugar intacto, o novo substitui-o no mesmo sítio da lista; um lugar que a
     leitura nova não traz fica, a não ser que o print dele tenha saído (`gone`) e ninguém lhe tenha mexido.
     Como se casa (3.ª ronda, 2): primeiro pelo valor lido (a assinatura de quando foi lido, também nos que ele
     mudou depois); o que sobrar, pela ordem, e só sem print saído: com um print saído, o novo que sobra entra.
     Os escritos de raiz e os do plano com o mesmo nome seguem a regra de antes: cada um conta como um dos que
     chegam. */
  const porNome = (list) => {
    const m = new Map();
    for (const e of list) { const k = foodKey(e.name); if (!m.has(k)) m.set(k, []); m.get(k).push(e); }
    return m;
  };
  const lugares = algumValor ? lugaresLidos(form0.exercises, readExercises) : new Map();
  const intacto = (e) => lugares.get(e.key)?.sig === exerciseSignature(e);
  const lugaresPorNome = new Map();
  for (const e of form0.exercises) {
    const l = lugares.get(e.key);
    if (!l) continue;
    if (!lugaresPorNome.has(l.name)) lugaresPorNome.set(l.name, []);
    lugaresPorNome.get(l.name).push({ e, l });
  }
  for (const lista of lugaresPorNome.values()) lista.sort((x, y) => x.l.ord - y.l.ord);
  const escritosPorNome = porNome(form0.exercises.filter((e) => !lugares.has(e.key)));
  const substituir = new Map();
  const cobertos = new Set();
  const incoming = [];
  const novasMarcas = {};
  // A marca nova dos lugares que ficam: a ordem desta leitura (os que ela não trouxe vão para o fim).
  const remarcar = new Map();
  for (const [k, novos] of porNome(previewExercises)) {
    let escritos = (escritosPorNome.get(k) || []).length;
    const livres = [...(lugaresPorNome.get(k) || [])];
    const casar = (n, ord, p) => {
      livres.splice(livres.indexOf(p), 1);
      cobertos.add(p.e.key);
      if (intacto(p.e)) { substituir.set(p.e.key, n); novasMarcas[n.key] = { sig: exerciseSignature(n), name: k, ord }; }
      else remarcar.set(p.e.key, { ...p.l, ord });
    };
    const semPar = [];
    novos.forEach((n, ord) => {
      const sig = exerciseSignature(n);
      const p = livres.find((x) => x.l.sig === sig);
      if (p) casar(n, ord, p); else semPar.push([n, ord]);
    });
    for (const [n, ord] of semPar) {
      if (!gone && livres.length) { casar(n, ord, livres[0]); continue; }
      if (escritos > 0) { escritos -= 1; continue; }
      incoming.push(n);
      novasMarcas[n.key] = { sig: exerciseSignature(n), name: k, ord };
    }
    livres.forEach((p, i) => remarcar.set(p.e.key, { ...p.l, ord: novos.length + i }));
  }
  const largar = new Set(gone ? form0.exercises.filter((e) => intacto(e) && !cobertos.has(e.key)).map((e) => e.key) : []);
  form.exercises = form0.exercises.filter((e) => !largar.has(e.key)).map((e) => substituir.get(e.key) || e);

  if (!form.categories.length && preview.categories?.length) { patch.categories = preview.categories; nextFromRead.categories = preview.categories; }
  if (form.kind === 'aula' && !form.classTypes.length && preview.class_types?.length) { patch.classTypes = preview.class_types; nextFromRead.classTypes = preview.class_types; }
  if (!form.name.trim() && preview.session_name) { patch.name = preview.session_name; nextFromRead.name = preview.session_name; }

  if (readDuration && readDuration !== form.durationStr && (blank(form.durationStr) || form.durationAuto)) { patch.durationStr = readDuration; nextFromRead.durationStr = readDuration; metrics++; }
  if (blank(form.calories) && m.calories_kcal != null) { patch.calories = String(m.calories_kcal); nextFromRead.calories = patch.calories; metrics++; }
  if (blank(form.avgHr) && m.avg_hr) { patch.avgHr = String(m.avg_hr); nextFromRead.avgHr = patch.avgHr; metrics++; }
  if (blank(form.maxHr) && m.max_hr) { patch.maxHr = String(m.max_hr); nextFromRead.maxHr = patch.maxHr; metrics++; }
  if ((form.exertion === '' || form.exertion == null || form.exertion === 0) && m.exertion) { patch.exertion = m.exertion; nextFromRead.exertion = m.exertion; metrics++; }

  // Uma linha em branco que o atleta deixou aberta não é um exercício: sai.
  const kept = form.exercises.filter(e => (e.name || '').trim() || e.sets.some(s => !blank(s.reps) || !blank(s.weight) || !blank(s.durationMin) || !blank(s.distance) || !blank(s.laps)));
  if (incoming.length || substituir.size || kept.length !== form0.exercises.length) patch.exercises = [...kept, ...incoming];
  // Sem nada lido, as marcas ficam como estavam; senão, as dos que ficam (mudados incluídos: o lugar é deles) e as dos novos.
  const nextReadExercises = algumValor ? {} : { ...(readExercises || {}) };
  for (const e of kept) {
    if (novasMarcas[e.key]) nextReadExercises[e.key] = novasMarcas[e.key];
    else if (lugares.has(e.key)) nextReadExercises[e.key] = remarcar.get(e.key) || lugares.get(e.key);
  }
  for (const e of incoming) nextReadExercises[e.key] = novasMarcas[e.key];
  const entraram = incoming.length + substituir.size;

  return { patch, exercises: entraram, metrics, skipped: (preview.exercises || []).length - entraram, fromRead: nextFromRead, readExercises: nextReadExercises, algumValor };
}

/** A frase para o atleta, na voz da Carol, depois de uma leitura. */
export function readSummary({ exercises, metrics, skipped }, source) {
  const parts = [];
  if (exercises) parts.push(exercises === 1 ? '1 exercício' : `${exercises} exercícios`);
  if (metrics) parts.push(metrics === 1 ? '1 métrica' : `${metrics} métricas`);
  if (!parts.length) {
    return skipped
      ? 'Li o que está nos prints, mas já tens esses exercícios no formulário. Não mexi em nada.'
      : source === 'foto'
        ? 'Não consegui ler exercícios nem métricas nos prints. Tenta outro print, ou escreve-os abaixo.'
        : 'Não percebi exercícios nas observações. Tenta assim: «3x12 extensões 40 kg, 20 min bicicleta».';
  }
  return `Li ${parts.join(' e ')}. Revê e corrige o que for preciso antes de guardar.`;
}

/** Uma série gravada, em texto, para o cartão: força "12 reps × 40 kg"; cardio
 *  "5 min 18 s · 1 km · 3 voltas" (bug #73, 2026-10-19: uma passadeira com
 *  tempo e km aparecia como "reps × kg"). Só o que a série tem — nunca
 *  "undefined" nem "reps × kg" vazios. */
export function describeSavedSet(set) {
  const secs = Number(set?.duration_seconds);
  const km = Number(set?.distance_km);
  const laps = Number(set?.laps);
  const parts = [];
  if (secs > 0) {
    const m = Math.floor(secs / 60);
    const s = Math.round(secs % 60);
    parts.push(m > 0 ? (s > 0 ? `${m} min ${s} s` : `${m} min`) : `${s} s`);
  }
  if (km > 0) {
    parts.push(km < 1 ? `${Math.round(km * 1000)} m` : `${String(Math.round(km * 100) / 100).replace('.', ',')} km`);
  }
  if (laps > 0) parts.push(`${laps} ${laps === 1 ? 'volta' : 'voltas'}`);
  if (parts.length) return parts.join(' · ');
  const reps = set?.reps;
  const weight = set?.weight;
  const hasReps = reps !== null && reps !== undefined && reps !== '';
  const hasWeight = weight !== null && weight !== undefined && weight !== '';
  if (hasReps && hasWeight) return `${reps} reps × ${weight} kg`;
  if (hasReps) return `${reps} reps`;
  if (hasWeight) return `${weight} kg`;
  return '—';
}
