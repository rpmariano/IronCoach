import { insightFamily, INSIGHT_FAMILIES, isSilenced, closedFamilyDays, settleSilence } from './insightFamilies';
import { addDaysISO } from '@formulas/calendarPeriod.ts';

/* O estado de um insight da Carol, lido num sítio só.

   Escondido quando o atleta o percebeu ("Percebi", ou falou dele com a
   Carol — os dois gravam 'understood') ou o pôs de lado HOJE ("Agora não",
   pedido 2026-09-27). Um "Agora não" de outro dia já não esconde nada: é
   esse o "volta amanhã, se ainda se aplicar". O botão flutuante
   (BI/useCarolNotices.js) e o banner da Evolução · Geral
   (BI/SmartInsightsBanner.jsx) usam a mesma régua, para um insight nunca
   sair de um e ficar no outro. */
export function isInsightHidden(id, { states, snoozes, today, silences, days } = {}) {
  return isUnderstood(id, { states, silences, days }) || (!!today && (snoozes || {})[id] === today);
}

/* Percebido? Na energia e na carga decide o silêncio da família (utils/insightFamilies.js): `silences` e `days`, os
   de silencesNow. Nos outros, o 'understood' do próprio aviso. */
export function isUnderstood(id, { states, silences, days } = {}) {
  const fam = insightFamily(id);
  if (!fam) return (states || {})[id] === 'understood';
  return isSilenced(fam.key, silences?.[fam.key], days?.[fam.key], id);
}

/* O que a Carol lê sobre cada insight no chat (Coach.jsx, activeInsights):
   com os nomes dos botões que o atleta vê e sem inventar — 'understood' vem
   tanto do "Percebi" como do "Falar com a Carol", e um 'ignored' antigo (ou
   vindo de outro dispositivo) já não quer dizer "até amanhã". Com um aviso mais leve da família calado, o mais
   grave não está tratado: di-lo, menos quando foi este mesmo que ele calou e o silêncio desceu entretanto. */
export function insightStateForCarol(id, { states = {}, snoozes = {}, today, silences } = {}) {
  const fam = insightFamily(id);
  const calado = fam && silences?.[fam.key];
  const rank = (level) => insightFamily(level)?.rank ?? Infinity;
  // Um mais grave que ainda espera confirmação está escondido, mas não está tratado.
  if (fam ? !!calado && fam.rank >= rank(calado.level) : isUnderstood(id, { states })) return 'Tratado pelo atleta (carregou em "Percebi" ou já falou dele contigo)';
  if (today && (snoozes || {})[id] === today) return 'Ativo, posto de lado hoje pelo atleta ("Agora não"); volta a aparecer-lhe amanhã';
  if ((states || {})[id] === 'ignored') return 'Ativo (o atleta já o pôs de lado noutro dia)';
  if (calado?.level && rank(calado.pressed || calado.level) > fam.rank) {
    return 'Ativo (o atleta carregou em "Percebi" num aviso mais leve do mesmo tema, ou falou dele contigo; este, mais grave, ainda não o viu)';
  }
  return 'Ativo (pendente)';
}

/* «Percebi» e «Falar com a Carol» escondem o aviso só enquanto a condição dura (21.ª crítica, n.º 7, decisão do
   Rui): passada, o 'understood' sai, e o aviso volta se a condição voltar. `activeIds`: os avisos que se aplicam
   agora, lidos com os dados todos (quem chama garante que chegaram: com uma fatia por chegar, tudo pareceria
   passado e os calados voltavam todos de uma vez). Os avisos de prova levam o id da prova desde esta crítica:
   um 'understood' antigo, sem ele, passa para o aviso dessa família que está ativo, para não voltar.
   Devolve o estado novo, ou null se nada muda. */
export const LEGACY_RACE_INSIGHT_IDS = ['race_tactic_ultra', 'race_tactic_time', 'race_volume', 'race_tactic_pace'];

/* As fatias do carregamento que cada aviso lê (revisão de 99d45160): com as refeições presas, aos 45 s o
   dataPending desligava sem nada falhado, a energia parecia passada e o «Percebi» saía do store e do
   localStorage. Só se larga um aviso com as fatias dele lidas. Um id desconhecido pede-as todas. */
export const INSIGHT_SOURCE_SLICES = ['training', 'meals', 'bodyAssessments', 'raceEvents', 'coachPlans', 'coachPlanItems', 'shoes'];
const SLICES_BY_INSIGHT = [
  [/^(acwr_|intensity_imbalance$)/, ['training']],
  [/^(reds_risk$|ea_)/, ['meals', 'bodyAssessments', 'training']],
  [/^(bf_low$|visceral_|weight_loss_fast$)/, ['bodyAssessments']],
  [/^low_adherence$/, ['coachPlans', 'coachPlanItems', 'training', 'raceEvents']],
  [/^race_/, ['raceEvents', 'training']],
  [/^shoe_wear_/, ['shoes', 'training']],
];
export function insightSlices(id) {
  const hit = SLICES_BY_INSIGHT.find(([re]) => re.test(String(id)));
  return hit ? hit[1] : INSIGHT_SOURCE_SLICES;
}

const canRelease = (loaded) => {
  const lidas = loaded ? new Set(loaded) : null;
  return (id) => !lidas || insightSlices(id).every((s) => lidas.has(s));
};
/** As fatias lidas hoje (sliceDays, no store) e sem uma releitura falhada: por ler ou de outro dia, não chegam para largar nada. */
export const freshSlices = (sliceDays, failedSlices, today) => Object.keys(sliceDays || {}).filter((k) => sliceDays[k] === today && !failedSlices?.[k]);

/* `loaded`: as fatias lidas (sem as falhadas). Sem ele, quem chama garante que chegaram todas. A energia e a carga
   não passam por aqui: o silêncio delas é da família (silencesNow). */
export function releasePassedInsights(states = {}, activeIds = [], { loaded } = {}) {
  const active = new Set(activeIds);
  const podeLargar = canRelease(loaded);
  const next = { ...(states || {}) };
  let changed = false;
  for (const legacy of LEGACY_RACE_INSIGHT_IDS) {
    if (next[legacy] !== 'understood' || !podeLargar(legacy)) continue;
    for (const id of active) if (id.startsWith(`${legacy}_`) && next[id] !== 'understood') next[id] = 'understood';
    delete next[legacy];
    changed = true;
  }
  for (const [id, state] of Object.entries(next)) {
    if (state !== 'understood' || insightFamily(id) || !podeLargar(id) || active.has(id)) continue;
    delete next[id];
    changed = true;
  }
  return changed ? next : null;
}

const hasDate = (silence) => typeof silence?.since === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(silence.since) && !Number.isNaN(Date.parse(silence.since));

/** O silêncio de um «Percebi» de hoje num aviso da energia ou da carga; null nos outros. */
export function silenceFor(id, today) {
  const fam = insightFamily(id);
  return fam ? { key: fam.key, silence: { level: id, since: today, pressed: id } } : null;
}

/**
 * Os silêncios de hoje, já descidos ou largados (settleSilence), e os dias fechados de cada família, para
 * isInsightHidden e insightStateForCarol. Uma família com uma fatia por ler fica como está. Um silêncio com data no
 * futuro (relógio adiantado) passa a ser de hoje: senão nenhum dia contava até lá. Um sem data que se leia sai.
 * `silences` volta o mesmo objeto quando nada muda.
 */
export function silencesNow(data, activeIds, silences, { loaded, today, goalsFor } = {}) {
  const podeLargar = canRelease(loaded);
  let next = silences || {};
  for (const key of Object.keys(next)) {
    if (!hasDate(next[key])) { next = { ...next }; delete next[key]; }
    else if (next[key].since > today) next = { ...next, [key]: { ...next[key], since: today } };
  }
  const days = closedFamilyDays(data, next, today, goalsFor);
  for (const [key, ids] of Object.entries(INSIGHT_FAMILIES)) {
    const atual = next[key];
    if (!atual || !podeLargar(ids[0])) continue;
    const novo = settleSilence(key, atual, days[key], ids.find((id) => activeIds.includes(id)) || null);
    if (novo && novo.level === atual.level) continue;
    next = { ...next };
    if (novo) next[key] = { ...atual, ...novo }; else delete next[key];
  }
  return { silences: next, days };
}

/* Os «Percebi» de antes, guardados por aviso e sem dia: contam como calados há 3 dias, no mais grave de cada família.
   Levam `old`: a versão de antes mostrava um aviso mais grave logo que ele se aplicava, e à espera dos dias da regra de
   agora ele sumia ao atualizar. O «Percebi» seguinte já é um silêncio normal. Devolve null se não há nenhum. */
const OLD_SILENCE_DAYS = 3;
export function adoptOldSilences(states, silences, today) {
  const next = { ...(states || {}) };
  const out = { ...(silences || {}) };
  let changed = false;
  for (const [key, ids] of Object.entries(INSIGHT_FAMILIES)) {
    const old = ids.filter((id) => next[id] === 'understood');
    if (!old.length) continue;
    if (!hasDate(out[key])) out[key] = { ...silenceFor(old[0], addDaysISO(today, -OLD_SILENCE_DAYS)).silence, old: true };
    for (const id of old) delete next[id];
    changed = true;
  }
  return changed ? { states: next, silences: out } : null;
}
