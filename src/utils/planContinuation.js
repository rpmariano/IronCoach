/* A continuação de um plano longo em partes (coach-chat, nextPlanContinuation):
   quando o turno de uma parte chega por sondagem (mais de 45 s) a resposta não
   traz plan_continuation, mas o cliente sabe o que pediu — e a seguinte deriva-se
   dele com a mesma regra do servidor: a semana a seguir a `to`, de 7 dias, sem
   passar o `until`; acaba quando `until` <= `to`, ou no teto de duas partes
   (capPlanContinuation): as de uma cadeia antiga, que ia até à prova, não se pedem. */

import { capPlanContinuation, MAX_PLAN_PARTS, PLAN_PART_DAYS } from '@formulas/planResume.ts';

export { PLAN_PART_DAYS };

const addDaysISO = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** A parte seguinte a `current` ({ from, to, part, of, until }), ou null. */
export function nextPlanContinuation(current) {
  if (!current || ![current.from, current.to, current.until].every((d) => typeof d === 'string' && ISO.test(d))) return null;
  const part = Number(current.part);
  const of = Number(current.of);
  if (!Number.isFinite(part) || !Number.isFinite(of) || current.until <= current.to) return null;
  const from = addDaysISO(current.to, 1);
  const lastDay = addDaysISO(from, PLAN_PART_DAYS - 1);
  const to = lastDay < current.until ? lastDay : current.until;
  return capPlanContinuation({ from, to, part: part + 1, of: Math.max(of, part + 1), until: current.until });
}

const validCont = (c) => !!c && typeof c.from === 'string' && typeof c.to === 'string'
  && Number.isFinite(Number(c.part)) && Number.isFinite(Number(c.of));

export const dayAfter = (iso) => addDaysISO(String(iso).slice(0, 10), 1);

/** A continuação que uma mensagem do modelo prometeu para a semana a seguir a
 *  este plano (o `from` dela é o dia a seguir ao period_end), ou null. A mais
 *  recente ganha. As que passam do teto de duas partes não contam: só com essas, esta parte é a última. */
export function findPromisedContinuation(modelMessages, plan) {
  if (!plan?.period_end) return null;
  const from = dayAfter(plan.period_end);
  const m = [...(modelMessages || [])].reverse().find((x) => validCont(x?.plan_continuation) && x.plan_continuation.from === from
    && Number(x.plan_continuation.part) <= MAX_PLAN_PARTS);
  return m ? capPlanContinuation({ ...m.plan_continuation, part: Number(m.plan_continuation.part) }) : null;
}

const hasTraining = (planId, items) => (items || []).some((i) => i?.plan_id === planId && (i.kind === 'corrida' || i.kind === 'ginasio'));

const sameWeek = (a, b) => String(a.period_start).slice(0, 10) === String(b.period_start).slice(0, 10) && (a.race_id ?? null) === (b.race_id ?? null);

/**
 * Reconstrói a cadeia das partes de um plano longo depois de recarregar a
 * página (tudo-ou-nada, b992ede9). A cadeia são as propostas PENDENTES de
 * TREINO (com itens corrida/ginasio: um plano só de refeições, que o
 * save_meal_suggestions também cria como proposto, nunca entra) com o mesmo
 * race_id (ou todas sem prova), de períodos seguidos (o period_start de uma é o
 * dia a seguir ao period_end da anterior) E ligadas por uma mensagem do modelo
 * com plan_continuation cujo `from` é o period_start da seguinte. Sem essa
 * ligação não há cadeia: duas propostas encostadas por acaso são propostas
 * normais. Uma só pendente conta se uma mensagem prometer a semana a seguir
 * (parte 1 de N, continuação por pedir).
 *
 * O total são as partes que há, mais a prometida que ainda se possa pedir: a
 * continuação devolve-se com ela (desarmada, atada à última parte). Uma cadeia
 * antiga («parte 5 de 9») acaba na última parte que há, com todas as anteriores.
 *
 * @returns {null | { of: number, parts: {planId: string, part: number}[],
 *   latestPlanId: string, continuation: null | object }}
 */
export function rebuildPlanChain(plans, modelMessages = [], planItems = []) {
  const conts = (modelMessages || []).map((m) => m?.plan_continuation).filter(validCont);
  if (!conts.length) return null;
  const starts = new Set(conts.map((c) => c.from));
  const pending = (plans || []).filter((p) => p?.status === 'proposto' && p.period_start && p.period_end && hasTraining(p.id, planItems));
  // Duas propostas da mesma semana (dois pedidos que se cruzaram): conta a mais recente, venham por que ordem vierem.
  const newer = (a, b) => `${a.created_at || ''} ${a.id}` > `${b.created_at || ''} ${b.id}`;
  const groups = new Map();
  for (const p of pending) {
    const key = p.race_id ?? 'sem-prova';
    groups.set(key, [...(groups.get(key) || []), p]);
  }
  let best = null;
  const consider = (run) => {
    if (run.length < 2 && !findPromisedContinuation(modelMessages, run.at(-1))) return;
    const [a, b] = [run.at(-1), best?.at(-1)];
    if (!b || String(a.period_start) > String(b.period_start) || (a.period_start === b.period_start && newer(a, b))) best = [...run];
  };
  for (const list of groups.values()) {
    const sorted = list.filter((p) => !list.some((q) => q !== p && sameWeek(p, q) && newer(q, p)))
      .sort((a, b) => String(a.period_start).localeCompare(String(b.period_start)));
    let run = [];
    for (const p of sorted) {
      const prev = run.at(-1);
      const linked = prev && dayAfter(prev.period_end) === String(p.period_start).slice(0, 10) && starts.has(String(p.period_start).slice(0, 10));
      if (linked) run.push(p);
      else { if (run.length) consider(run); run = [p]; }
    }
    if (run.length) consider(run);
  }
  if (!best) return null;
  const n = best.length;
  const latest = best.at(-1);
  const promise = n < MAX_PLAN_PARTS ? findPromisedContinuation(modelMessages, latest) : null;
  const of = promise ? n + 1 : n;
  return {
    of,
    parts: best.map((p, i) => ({ planId: p.id, part: i + 1 })),
    latestPlanId: latest.id,
    continuation: promise ? { ...promise, of, planId: latest.id, armed: false } : null,
  };
}

/** O que o ecrã mostra ao responder a `planId`: a cadeia que o rebuildPlanChain refaz, ou ela sozinha. O store
 *  chama-a com o que está na base (answerPlan, `partes`), e por isso as duas contas dão sempre o mesmo.
 *  `sameChain`: todas as pendentes dessas semanas, também as repetidas; é o que se recusa. */
export function planPartsOf(planId, plans, modelMessages, planItems) {
  const chain = rebuildPlanChain(plans, modelMessages, planItems);
  const mine = chain?.parts.some((p) => p.planId === planId) ? chain : null;
  const ids = mine ? mine.parts.map((p) => p.planId) : [planId];
  const shown = (plans || []).filter((p) => ids.includes(p.id));
  const sameChain = (plans || []).filter((p) => p.status === 'proposto' && hasTraining(p.id, planItems) && shown.some((q) => sameWeek(p, q)));
  return { ids, promised: !!mine?.continuation, sameChain: sameChain.map((p) => p.id) };
}
