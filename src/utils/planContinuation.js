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
 *  recente ganha. Fora do teto de duas partes, null: esta parte é a última. */
export function findPromisedContinuation(modelMessages, plan) {
  if (!plan?.period_end) return null;
  const from = dayAfter(plan.period_end);
  const m = [...(modelMessages || [])].reverse().find((x) => validCont(x?.plan_continuation) && x.plan_continuation.from === from);
  return m ? capPlanContinuation({ ...m.plan_continuation, part: Number(m.plan_continuation.part) }) : null;
}

/** Falta uma semana na cadeia a que esta proposta pertence? Aceitá-la gravava um plano com um buraco: a
 *  2026-12-24 a parte 1 tinha sido recusada no servidor, a cadeia refez-se sem ela ao voltar ao Coach, e a
 *  Carol ouviu «Aceitei o plano.» sem a primeira semana.
 *
 *  As partes ligam-se pelas mensagens: a que trouxe uma parte promete o início da seguinte, e a app pede-a sem
 *  texto do atleta. A anterior tem de já estar aceite (ou fundida: a proposta apaga-se), porque se aceitam por
 *  ordem; nenhuma das seguintes pode ter sido recusada.
 *  `plans`: os de treino, com created_at; `messages`: as dele e as dela, com created_at e plan_continuation. */
export function planChainHasGap(planId, plans, messages) {
  const at = (x) => Date.parse(x?.created_at);
  const day = (d) => String(d || '').slice(0, 10);
  const byTime = (list) => (list || []).filter((x) => Number.isFinite(at(x))).sort((a, b) => at(a) - at(b));
  const msgs = byTime(messages);
  const all = byTime(plans);
  const plan = all.find((p) => p.id === planId);
  if (!plan) return false;
  const lost = (p) => p.status === 'recusado' && !p.accepted_at;
  // A mensagem que prometeu esta parte: nada escrito por ele entre as duas.
  const promiseOf = (p) => {
    for (let i = msgs.length - 1; i >= 0; i -= 1) {
      if (at(msgs[i]) >= at(p)) continue;
      if (msgs[i].role === 'user') return null;
      if (validCont(msgs[i].plan_continuation)) return day(msgs[i].plan_continuation.from) === day(p.period_start) ? msgs[i] : null;
    }
    return null;
  };
  // A mensagem do turno que propôs p, e a última proposta do turno de m.
  const replyOf = (p) => msgs.find((m) => m.role !== 'user' && at(m) >= at(p));
  const planOf = (m) => all.filter((p) => replyOf(p) === m).at(-1);

  const promise = promiseOf(plan);
  const before = promise && planOf(promise);
  if (before && (lost(before) || before.status === 'proposto')) return true;
  let last = plan;
  for (let n = 0; n < 15; n += 1) {
    const reply = replyOf(last);
    const next = reply && all.filter((p) => at(p) > at(reply) && promiseOf(p) === reply).at(-1);
    if (!next) return false;
    if (lost(next)) return true;
    last = next;
  }
  return false;
}

const hasTraining = (planId, items) => (items || []).some((i) => i?.plan_id === planId && (i.kind === 'corrida' || i.kind === 'ginasio'));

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
  const groups = new Map();
  for (const p of pending) {
    const key = p.race_id ?? 'sem-prova';
    groups.set(key, [...(groups.get(key) || []), p]);
  }
  let best = null;
  const consider = (run) => {
    if (run.length < 2 && !findPromisedContinuation(modelMessages, run.at(-1))) return;
    if (!best || String(run.at(-1).period_start) > String(best.at(-1).period_start)) best = [...run];
  };
  for (const list of groups.values()) {
    const sorted = [...list].sort((a, b) => String(a.period_start).localeCompare(String(b.period_start)));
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
