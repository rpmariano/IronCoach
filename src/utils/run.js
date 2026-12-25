import { formatPaceMinKm as sharedFormatPaceMinKm } from '@formulas/paceFormat.ts';
import { isDesignV2 } from './designV2';
import { categorizeDistance, categorizeElevationRatio } from '@formulas/vocabulary.ts';
import { pickRaceRun } from '@formulas/raceRun.ts';
import { parseDurationInput } from './gymSets';
// Conversões de tempo e ritmo da Corrida, e os tipos de prova.
//
// Vive aqui (e não dentro de um componente) porque o registo de corrida e a
// agenda de provas precisam exatamente das mesmas conversões — foi a
// divergência entre os dois que gerou o bug do target_time.

// ---------------------------------------------------------------------------
// Tipos e distâncias de prova (Agenda de Provas)
// ---------------------------------------------------------------------------
// AS CHAVES TÊM DE BATER CERTO com o check constraint de race_events.race_type
// no schema — só distingue o piso, porque é isso que muda o formulário (D+ só
// faz sentido em trail); a distância é um campo à parte (ver abaixo).
export const RACE_TERRAIN_TYPES = [
  { key: 'estrada', label: 'Estrada' },
  { key: 'trail', label: 'Trail' },
];

export function raceTerrainLabel(key) {
  return (RACE_TERRAIN_TYPES.find(t => t.key === key) || {}).label || key;
}

/* A corrida que registou esta prova (specs/prova-concluida.md §1).
   `runs.race_id` é a ligação real e é sempre o que manda. A coincidência de
   data com uma corrida de competição fica como recurso, e SÓ para registos
   anteriores a essa coluna existir — era assim que o hub encontrava a
   corrida antes, e falhava em tudo o que fosse registado no dia seguinte.
   Ponto único: o hub, o cartão do Início e o da agenda têm de concordar
   sobre o que é uma prova "já registada".

   A regra vive em supabase/functions/_shared/formulas/raceRun.ts, partilhada
   com o servidor (o coach-proactive-tick): o recurso por data só numa prova
   já concluída, e com várias corridas possíveis a mais antiga — a mesma em
   qualquer ordem da lista e em qualquer dispositivo (2026-09-29). */
export function findRaceRun(runs, race) {
  return pickRaceRun(runs, race);
}

// Atalhos de distância — não são as únicas escolhas possíveis (Fase 0 do
// Troféu, 2026-09-26: há provas de 3,3 km, 7,4 km, milhas de 1,609 km, etc.
// — RunAgenda passou a aceitar qualquer distância num campo numérico livre,
// com esta lista só como pílulas de atalho). Continuam a alimentar
// raceDistanceLabel (o "nome bonito" quando a distância bate certo com uma
// destas) e a pílula do cartão. 21.0975/42.195 usam a distância oficial
// (não 21/42 redondos) e têm o nome próprio da prova em vez de "X km".
export const RACE_DISTANCE_OPTIONS = [
  { km: 5, label: '5 km' },
  { km: 8, label: '8 km' },
  { km: 10, label: '10 km' },
  { km: 15, label: '15 km' },
  { km: 21.0975, label: 'Meia maratona' },
  { km: 42.195, label: 'Maratona' },
  { km: 50, label: '50 km' },
  { km: 60, label: '60 km' },
  { km: 70, label: '70 km' },
  { km: 80, label: '80 km' },
  { km: 90, label: '90 km' },
  { km: 100, label: '100 km' },
];

// ---------------------------------------------------------------------------
// Prioridade da prova
// ---------------------------------------------------------------------------
// Decide o taper: uma prova principal leva 10-21 dias de polimento, uma prova
// de treino leva só 2-4. Sem esta distinção o coach aplicaria taper longo a
// tudo, prejudicando quem usa provas como treino.
// Chaves têm de bater certo com o check de race_events.race_priority — ver
// supabase/migrations/20260809120000_resting_hr_race_priority.sql.
export const RACE_PRIORITIES = [
  { key: 'a', label: 'Principal', description: 'Objetivo da época: leva taper completo.' },
  { key: 'b', label: 'Secundária', description: 'Importante, mas não é o foco: taper curto.' },
  { key: 'c', label: 'Treino', description: 'Corrida a sério dentro do plano: taper curto (2-4 dias).' },
];

export function racePriorityLabel(key) {
  return (RACE_PRIORITIES.find(p => p.key === key) || {}).label || key;
}

/** Com o substantivo, para uma linha sem rótulo: «Principal» sozinho não dizia o quê (11.ª crítica). */
export function racePriorityTag(key) {
  return { a: 'prova principal', b: 'prova secundária', c: 'prova de treino' }[key] || racePriorityLabel(key);
}

export function racePriorityDescription(key) {
  const d = (RACE_PRIORITIES.find(p => p.key === key) || {}).description || '';
  // No v2, sem inglês: «taper» é «afinação» (2.ª crítica).
  return isDesignV2() ? d.replace(/\btaper completo\b/g, 'afinação completa').replace(/\btaper curto\b/g, 'afinação curta').replace(/\btaper\b/g, 'afinação') : d;
}

// ---------------------------------------------------------------------------
// Banda de terreno de trail (rácio D+/km) — Bloco 8 #1/#2, ver
// specs/nivel-por-prova.md e src/coach-knowledge/08-nivel-por-prova-trail.md.
// ---------------------------------------------------------------------------
export const ELEVATION_RATIO_BANDS = [
  { key: 'rolante', label: 'Rolante', description: '< 25 m de D+ por km: transição fácil vindo da estrada.' },
  { key: 'ondulado', label: 'Ondulado', description: '25-50 m/km: caminhada tática nas subidas mais íngremes.' },
  { key: 'montanha', label: 'Montanha', description: '50-80 m/km: forte exigência excêntrica nas descidas.' },
  { key: 'alta_montanha', label: 'Alta montanha', description: '> 80 m/km: terreno técnico, progressão lenta.' },
];

export function elevationRatioLabel(key) {
  return (ELEVATION_RATIO_BANDS.find(b => b.key === key) || {}).label || key;
}

// Chave que identifica "a mesma pergunta de nível" — tipo de piso + categoria
// de distância +, só em trail, banda de desnível. Usada para saber quando o
// nível autodeclarado pelo atleta deixou de responder à pergunta que o
// motivou (mudou a distância de categoria, ou o D+ mudou de banda) — ver
// specs/nivel-por-prova.md, secção "Invalidação do nível declarado". Em
// trail sem D+ ainda preenchido devolve null: não há categoria para
// comparar, não porque a prova não tenha uma.
export function raceLevelCategoryKey(raceType, distanceKm, elevationGainM) {
  const distCat = categorizeDistance(distanceKm);
  if (!distCat) return null;
  if (raceType !== 'trail') return `estrada:${distCat}`;
  const elevCat = categorizeElevationRatio(distanceKm, elevationGainM);
  if (!elevCat) return null;
  return `trail:${distCat}:${elevCat}`;
}

// Etiqueta da pílula a partir da distância gravada — cai para "X km" numa
// prova antiga com uma distância fora da lista fixa (ex.: dados anteriores a
// esta reorganização).
export function raceDistanceLabel(km) {
  if (km == null) return '';
  const match = RACE_DISTANCE_OPTIONS.find(o => Math.abs(o.km - km) < 0.01);
  if (match) return match.label;
  const rounded = Math.round(km * 100) / 100;
  return `${rounded} km`;
}

// Move-se de RunRegistration.jsx sem alteração de comportamento: além do
// tempo-alvo da prova, é isto que interpreta a duração das corridas.
/* Um só leitor de durações para a corrida, a prova, o arranque e o ginásio (16.ª crítica, P1): o de
   gymSets, que lê «1h05», «1h30», «45 min», «45:30» e «1:05:10» por inteiro. O de antes lia «1h05» como
   1 minuto (parseFloat) e «5:99» como 6:39. */
export function parseDurationToSeconds(durStr) {
  return parseDurationInput(durStr);
}

/** Os segundos em h:mm:ss. Arredonda: a leitura dos prints pode trazer décimos, e «4:58.3» não é um tempo
 *  que os campos leiam (revisão da 12.ª crítica: uma parcial de 298,3 s travava a edição da corrida). */
export function formatDuration(seconds) {
  const totalSeconds = Math.round(seconds);
  if (!totalSeconds) return '';
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

// race.target_time é texto livre gravado tal como o atleta o escreveu
// (RunAgenda) — "50" (só minutos, sem ":ss") passa a validação da mesma
// forma que "50:00", mas mostrado em bruto fica sem unidade (bug-013:
// "Total: 50" lê-se como 50 segundos). Junta "min" só quando falta o
// separador ":" — formatos já em m:ss ou h:mm:ss ficam como estão.
// ── A classificação da prova (pedido 2026-09-13, "o resto é interessante") ──
// Vive em runs.details, ao lado de official_time_seconds e position, sem
// tocar na analyze-run: grava-se por update à parte no RunRegistration, como
// a hora. Só o que o diploma traz e a app não calcula: dorsal, escalão e
// posição nele, posição por género, total de participantes. O ritmo médio
// fica de fora (calcula-se) e o clube também (é do perfil, não da prova).
export const RACE_RESULT_FIELDS = ['bib_number', 'age_group', 'age_group_position', 'gender_position', 'participants', 'gun_time_seconds', 'official_splits'];

const ordinal = (n) => `${Number(n)}.º`;
// "1 850": espaço de milhar, como o resto da app (toLocaleString('pt-PT') não
// agrupa números de quatro dígitos).
const milhares = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/** "312.º geral de 1 850 · 41.º M40 · 280.º masculino · dorsal 1234" — só o
 *  que existe. `gender` é o do perfil ('M'/'F'), para dar nome à posição por
 *  género; sem ele fica "no género". */
export function describeRaceClassification(details, gender = null) {
  if (!details) return '';
  const n = (v) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? x : null; };
  const position = n(details.position);
  const participants = n(details.participants);
  const groupPosition = n(details.age_group_position);
  const genderPosition = n(details.gender_position);
  const group = typeof details.age_group === 'string' ? details.age_group.trim() : '';
  const bib = typeof details.bib_number === 'string' ? details.bib_number.trim() : (n(details.bib_number) ? String(details.bib_number) : '');
  const parts = [];
  if (position) parts.push(`${ordinal(position)} geral${participants ? ` de ${milhares(participants)}` : ''}`);
  else if (participants) parts.push(`${milhares(participants)} participantes`);
  if (groupPosition) parts.push(`${ordinal(groupPosition)} ${group || 'no escalão'}`);
  else if (group) parts.push(`escalão ${group}`);
  if (genderPosition) parts.push(`${ordinal(genderPosition)} ${gender === 'M' ? 'masculino' : gender === 'F' ? 'feminino' : 'no género'}`);
  if (bib) parts.push(`dorsal ${bib}`);
  return parts.join(' · ');
}

/** "Tempo bruto 51:51 · passagem aos 5 km 25:15" — o que o diploma trouxe
 *  além do tempo de chip (que é o tempo oficial). '' sem nada. */
export function describeRaceTimes(details) {
  if (!details) return '';
  const parts = [];
  const gun = Number(details.gun_time_seconds);
  if (Number.isFinite(gun) && gun > 0) parts.push(`tempo bruto ${formatDuration(Math.round(gun))}`);
  (Array.isArray(details.official_splits) ? details.official_splits : [])
    .filter((s) => s && Number(s.km) > 0 && Number(s.seconds) > 0)
    .forEach((s) => parts.push(`passagem aos ${Number(s.km)} km ${formatDuration(Math.round(Number(s.seconds)))}`));
  return parts.join(' · ');
}

export function formatTargetTimeLabel(targetTime) {
  const str = (targetTime || '').toString().trim();
  if (!str) return str;
  return str.includes(':') ? str : `${str} min`;
}

// ---------------------------------------------------------------------------
// Ritmo (min/km)
// ---------------------------------------------------------------------------
// Convenção da app: o ritmo é SEMPRE apresentado com dois pontos a separar
// minutos de segundos — "5:20" são 5min20s/km (decisão do Rui, 2026-11-26; até
// aí era com ponto, "5.20", que se lia como 5,2 minutos). Na entrada aceitamos
// ponto, vírgula ou dois-pontos, porque o utilizador escreve as três; à saída
// normalizamos sempre para dois pontos.

/* 19.ª crítica, P2: «5'20» e «5m20» liam-se 5:00 (o resto deitava-se fora) e «520» 520 minutos. Agora
   lê-se o texto inteiro ou nada: «5:20», «5.20», «5,2», «5'20"», «5m20s», «5 min 20», com ou sem «/km»;
   «520» é 5:20. O que sobra não se lê (null), e o campo diz como escrever. */
/* Também «5:20 min», «5:20 por km», «5:20 min/km» e «5'20''» (revisão 2 da 19.ª): liam-se antes e passaram
   a recusar-se. Um intervalo («5:20 a 5:30») continua a não se ler, e o campo diz como escrever. */
const PACE_TAIL = String.raw`\s*(?:\/\s*km|m(?:in)?\s*\/\s*km|min(?:utos)?(?:\s+por\s+km)?|por\s+km)?\s*$`;
const PACE_MS_RE = new RegExp(String.raw`^(\d{1,2})\s*(?:[.,:'’′´]|m(?:in)?)\s*(\d{1,2})?\s*(?:["”″]|''|’’|′′|s(?:eg)?)?` + PACE_TAIL);
const PACE_MIN_RE = new RegExp(String.raw`^(\d{1,2})\s*(?:m(?:in)?)?` + PACE_TAIL);
const PACE_DIGITS_RE = /^(\d{1,2})(\d{2})$/;
/* «4 15», «4-15» e «4;15» também são 4:15 (bloco C, curtos), como na calculadora. Só com dois algarismos nos
   segundos: «4-5» e «5:20-5:30» parecem intervalos e continuam a não se ler como ritmo. */
const PACE_SEP_RE = new RegExp(String.raw`^(\d{1,2})(?:\s*;\s*|\s+)(\d{2})` + PACE_TAIL);
/* O hífen só com um algarismo nos minutos («4-15»): «10-12» pode querer dizer entre 10 e 12, e dá erro (bloco C,
   curtos, revisão de 25b06a64). */
const PACE_HYPHEN_RE = new RegExp(String.raw`^0?(\d)\s*-\s*(\d{2})` + PACE_TAIL);
/* «0:04:15», «00:04:15» (o relógio com as horas a zero) e «4::15» também são 4:15 (bloco C, curtos). O acento agudo
   («4´15») entra no PACE_MS_RE, como o apóstrofo. «1:04:15» não: uma hora por km não é um ritmo. */
/* Só com minutos abaixo de 10 (revisão de 667b7ee9; bloqueava): «0:46:35» é um tempo, e no «Ritmo objetivo» de uma
   prova de 10 km gravava 7:45:50 sem erro. «04-15» também é 4:15. */
const PACE_ZERO_H_RE = new RegExp(String.raw`^0{1,2}:0?(\d):(\d{2})` + PACE_TAIL);
const PACE_DOUBLE_RE = new RegExp(String.raw`^(\d{1,2})\s*::\s*(\d{2})` + PACE_TAIL);

export function parsePaceToSeconds(paceStr) {
  if (paceStr === null || paceStr === undefined) return null;
  const str = paceStr.toString().trim().toLowerCase();
  if (!str) return null;

  const ms = str.match(PACE_MS_RE);
  if (ms) {
    const mins = parseInt(ms[1], 10);
    if (ms[2] === undefined) return mins * 60;
    // "5.2" é 5min20s, não 5min02s: o utilizador escreve as dezenas de segundos.
    const secs = parseInt(ms[2].padEnd(2, '0'), 10);
    return secs > 59 ? null : mins * 60 + secs;
  }
  const digits = str.match(PACE_DIGITS_RE) || str.match(PACE_SEP_RE) || str.match(PACE_HYPHEN_RE) || str.match(PACE_ZERO_H_RE) || str.match(PACE_DOUBLE_RE);
  if (digits) {
    const secs = parseInt(digits[2], 10);
    return secs > 59 ? null : parseInt(digits[1], 10) * 60 + secs;
  }
  const min = str.match(PACE_MIN_RE);
  return min ? parseInt(min[1], 10) * 60 : null;
}

/* Revisão da ligação ao plano, 4: nos dois campos de ritmo que se escrevem (o ritmo máximo da corrida e o da
   calculadora), «4.5» e «4:5» não se leem: não se sabe se é 4:05, 4:30 ou 4:50. O parsePaceToSeconds continua a
   lê-los como 4:50 nos outros sítios (o objetivo da prova). «4» é 4:00. */
export function parsePaceStrict(paceStr) {
  const str = String(paceStr ?? '').trim().toLowerCase();
  const ms = str.match(PACE_MS_RE);
  if (ms && ms[2] !== undefined && ms[2].length === 1) return null;
  return parsePaceToSeconds(paceStr);
}

// Delega em @formulas/paceFormat.ts (T1.5) — única implementação, partilhada
// com a Carol (specs/formulas-checklist.md Fase F). O formato de DOIS PONTOS
// ("5:20") é o canónico da app desde 2026-11-26.
export function formatPace(secondsPerKm) {
  return sharedFormatPaceMinKm(secondsPerKm);
}

/** O ritmo com a unidade, como no resto da app: "5:15 /km" (com espaço).
 *  Sem ritmo válido (vazio, zero, negativo, infinito) devolve "—", nunca " /km". */
export function formatPaceKm(secondsPerKm) {
  const n = Number(secondsPerKm);
  if (secondsPerKm == null || !Number.isFinite(n) || n <= 0) return '—';
  return `${formatPace(n)} /km`;
}

/** Os segundos por extenso: «1 h 30 min», «45 min», «1 min 30 s». O formato de uma duração em texto, em
 *  toda a app (9.ª crítica); o tempo de um cronómetro (uma prova, uma corrida) é h:mm:ss, formatDuration. */
export function describeDuration(totalSeconds) {
  if (!(totalSeconds > 0)) return '';
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return [h && `${h} h`, m && `${m} min`, s && `${s} s`].filter(Boolean).join(' ');
}

/** O mesmo, ao minuto («3 h 20 min»), ou null sem duração. */
export function formatHoursMinutes(totalSeconds) {
  if (!totalSeconds || totalSeconds <= 0) return null;
  return describeDuration(Math.round(totalSeconds / 60) * 60) || '0 min';
}
