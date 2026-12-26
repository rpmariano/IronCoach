import { insightFamily, INSIGHT_FAMILIES, CLOSED_DAYS_TO_PASS } from './insightFamilies';

/* O estado de um insight da Carol, lido num sítio só.

   Escondido quando o atleta o percebeu ("Percebi", ou falou dele com a
   Carol — os dois gravam 'understood') ou o pôs de lado HOJE ("Agora não",
   pedido 2026-09-27). Um "Agora não" de outro dia já não esconde nada: é
   esse o "volta amanhã, se ainda se aplicar". O botão flutuante
   (BI/useCarolNotices.js) e o banner da Evolução · Geral
   (BI/SmartInsightsBanner.jsx) usam a mesma régua, para um insight nunca
   sair de um e ficar no outro. */
export function isInsightHidden(id, { states = {}, snoozes = {}, today, closed } = {}) {
  return isUnderstood(id, states, closed) || (!!today && (snoozes || {})[id] === today);
}

/* Percebido? Nas famílias da energia e da carga (utils/insightFamilies.js), calar um cala os iguais e os menos
   graves; um mais grave só volta se o último dia fechado (`closed`, de closedDayFamilyIds) estiver nesse nível
   acima do calado. Sem `closed`, nunca volta: o dia de hoje a meio não chega. */
export function isUnderstood(id, states = {}, closed) {
  const st = states || {};
  const fam = insightFamily(id);
  if (!fam) return st[id] === 'understood';
  const membros = INSIGHT_FAMILIES[fam.key];
  const calado = membros.reduce((min, m, r) => (st[m] === 'understood' && r < min ? r : min), Infinity);
  if (!Number.isFinite(calado)) return false;
  if (fam.rank >= calado) return true;
  const ontem = closed?.[fam.key]?.[0];
  const rOntem = ontem ? membros.indexOf(ontem) : -1;
  return !(rOntem >= 0 && rOntem < calado);
}

/* O que a Carol lê sobre cada insight no chat (Coach.jsx, activeInsights):
   com os nomes dos botões que o atleta vê e sem inventar — 'understood' vem
   tanto do "Percebi" como do "Falar com a Carol", e um 'ignored' antigo (ou
   vindo de outro dispositivo) já não quer dizer "até amanhã". */
export function insightStateForCarol(id, { states = {}, snoozes = {}, today, closed } = {}) {
  if (isUnderstood(id, states, closed)) return 'Tratado pelo atleta (carregou em "Percebi" ou já falou dele contigo)';
  if (today && (snoozes || {})[id] === today) return 'Ativo, posto de lado hoje pelo atleta ("Agora não"); volta a aparecer-lhe amanhã';
  if ((states || {})[id] === 'ignored') return 'Ativo (o atleta já o pôs de lado noutro dia)';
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

/* `loaded`: as fatias lidas (sem as falhadas). Sem ele, quem chama garante que chegaram todas.
   `closed`: os últimos dias fechados de cada família (closedDayFamilyIds). Um aviso da energia ou da carga só se
   larga com 3 dias fechados seguidos sem nenhum aviso da família; sem `closed`, não se larga. */
export function releasePassedInsights(states = {}, activeIds = [], { loaded, closed } = {}) {
  const active = new Set(activeIds);
  const lidas = loaded ? new Set(loaded) : null;
  const podeLargar = (id) => !lidas || insightSlices(id).every((s) => lidas.has(s));
  const next = { ...(states || {}) };
  let changed = false;
  for (const legacy of LEGACY_RACE_INSIGHT_IDS) {
    if (next[legacy] !== 'understood' || !podeLargar(legacy)) continue;
    for (const id of active) if (id.startsWith(`${legacy}_`) && next[id] !== 'understood') next[id] = 'understood';
    delete next[legacy];
    changed = true;
  }
  for (const [id, state] of Object.entries(next)) {
    if (state !== 'understood' || !podeLargar(id)) continue;
    const fam = insightFamily(id);
    const passou = fam
      ? (closed?.[fam.key]?.length >= CLOSED_DAYS_TO_PASS && closed[fam.key].slice(0, CLOSED_DAYS_TO_PASS).every((d) => !d))
      : !active.has(id);
    if (passou) { delete next[id]; changed = true; }
  }
  return changed ? next : null;
}

