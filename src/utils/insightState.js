/* O estado de um insight da Carol, lido num sítio só.

   Escondido quando o atleta o percebeu ("Percebi", ou falou dele com a
   Carol — os dois gravam 'understood') ou o pôs de lado HOJE ("Agora não",
   pedido 2026-09-27). Um "Agora não" de outro dia já não esconde nada: é
   esse o "volta amanhã, se ainda se aplicar". O botão flutuante
   (BI/useCarolNotices.js) e o banner da Evolução · Geral
   (BI/SmartInsightsBanner.jsx) usam a mesma régua, para um insight nunca
   sair de um e ficar no outro. */
export function isInsightHidden(id, { states = {}, snoozes = {}, today } = {}) {
  return (states || {})[id] === 'understood' || (!!today && (snoozes || {})[id] === today);
}

/* O que a Carol lê sobre cada insight no chat (Coach.jsx, activeInsights):
   com os nomes dos botões que o atleta vê e sem inventar — 'understood' vem
   tanto do "Percebi" como do "Falar com a Carol", e um 'ignored' antigo (ou
   vindo de outro dispositivo) já não quer dizer "até amanhã". */
export function insightStateForCarol(id, { states = {}, snoozes = {}, today } = {}) {
  if ((states || {})[id] === 'understood') return 'Tratado pelo atleta (carregou em "Percebi" ou já falou dele contigo)';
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
export function releasePassedInsights(states = {}, activeIds = []) {
  const active = new Set(activeIds);
  const next = { ...(states || {}) };
  let changed = false;
  for (const legacy of LEGACY_RACE_INSIGHT_IDS) {
    if (next[legacy] !== 'understood') continue;
    for (const id of active) if (id.startsWith(`${legacy}_`) && next[id] !== 'understood') next[id] = 'understood';
    delete next[legacy];
    changed = true;
  }
  for (const [id, state] of Object.entries(next)) {
    if (state === 'understood' && !active.has(id)) { delete next[id]; changed = true; }
  }
  return changed ? next : null;
}

