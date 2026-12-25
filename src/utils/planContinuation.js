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
 *  - De cada semana conta só a proposta mais recente: uma parte refeita não é uma parte perdida.
 *  - A anterior não pode estar por responder (aceitam-se por ordem), nem ter sido recusada depois de ele a aceitar.
 *    Aceitou-a se a app pediu a semana que a mensagem dela prometia: há uma proposta dessa semana sem nada escrito
 *    por ele no meio. O que ele escreva mais tarde não desfaz isso; «Aceitei o plano.» ou «Recusei o plano.» sim.
 *  - Das seguintes, nenhuma recusada com outra por aceitar depois dela.
 *  `plans`: os de treino; `messages`: as dele e as dela. Os dois com created_at. */
export function planChainHasGap(planId, plans, messages) {
  const at = (x) => Date.parse(x?.created_at);
  const day = (d) => String(d || '').slice(0, 10);
  const byTime = (list) => (list || []).filter((x) => Number.isFinite(at(x))).sort((a, b) => at(a) - at(b));
  const msgs = byTime(messages);
  const all = byTime(plans);
  const plan = all.find((p) => p.id === planId);
  if (!plan) return false;
  const lost = (p) => p.status === 'recusado' && !p.accepted_at;
  const newest = (from) => all.filter((p) => day(p.period_start) === from).at(-1);
  // A mensagem do turno que propôs p, a última proposta do turno de m, e a semana que m prometeu.
  const replyOf = (p) => msgs.find((m) => m.role !== 'user' && at(m) >= at(p));
  const planOf = (m) => all.filter((p) => replyOf(p) === m).at(-1);
  const promised = (m) => (validCont(m?.plan_continuation) ? day(m.plan_continuation.from) : null);
  const wroteBetween = (a, b, re = /./s) => msgs.some((m) => m.role === 'user' && at(m) > at(a) && at(m) < at(b) && re.test(m.content || ' '));

  const start = day(plan.period_start);
  if (all.some((p) => p.status === 'proposto' && p.period_end && dayAfter(p.period_end) === start && (p.race_id ?? null) === (plan.race_id ?? null))) return true;
  const promise = msgs.filter((m) => at(m) < at(plan) && promised(m) === start).at(-1);
  const before = promise && !wroteBetween(promise, plan, /^\s*(?:aceitei|recusei) o plano/i) && planOf(promise);
  if (before) {
    const now = newest(day(before.period_start));
    if (now.status === 'proposto') return true;
    const asked = all.some((p) => day(p.period_start) === start && at(p) > at(promise) && !wroteBetween(promise, p));
    if (asked && lost(now)) return true;
  }
  let last = plan;
  let missing = false;
  for (let n = 0; n < 15; n += 1) {
    const from = promised(replyOf(last));
    const next = from && newest(from);
    if (!next || at(next) <= at(last)) return false;
    if (missing && next.status === 'proposto') return true;
    missing = missing || lost(next);
    last = next;
  }
  return false;
}

/** O ecrã mostrou a cadeia inteira de `planId`? `partes`: os ids que ele mostrou, por ordem. Ao responder à
 *  primeira, as propostas pendentes seguidas da mesma prova, à volta dela, têm de ser exatamente essas. Nas
 *  outras já só se confere a ordem: as anteriores estão respondidas. A aceitar, também não pode haver uma parte
 *  prometida pelo turno da última e ainda por pedir (dentro do teto). A recusar pode: recusar logo a primeira
 *  parte é uma resposta normal, e a seguinte deixa de se pedir.
 *  `plans`: os de treino; `messages`: as dele e as dela. */
export function planPartsMatch(planId, partes, plans, messages, accept) {
  const day = (d) => String(d || '').slice(0, 10);
  const pending = (plans || []).filter((p) => p.status === 'proposto' && p.period_start && p.period_end);
  const linked = (a, b) => dayAfter(a.period_end) === day(b.period_start) && (a.race_id ?? null) === (b.race_id ?? null);
  const at = partes.indexOf(planId);
  if (at !== 0) return at > 0 && !pending.some((p) => partes.slice(0, at).includes(p.id));
  const chain = pending.filter((p) => p.id === planId);
  if (!chain.length) return false;
  const add = (p, put) => { if (p && !chain.includes(p)) { chain[put](p); return true; } return false; };
  while (add(pending.find((p) => linked(p, chain[0])), 'unshift'));
  while (add(pending.find((p) => linked(chain.at(-1), p)), 'push'));
  if (chain.length !== partes.length || chain.some((p, i) => p.id !== partes[i])) return false;
  if (!accept || chain.length >= MAX_PLAN_PARTS) return true;
  const last = chain.at(-1);
  const since = (messages || []).filter((m) => m.role !== 'user' && Date.parse(m.created_at) >= Date.parse(last.created_at));
  return !findPromisedContinuation(since, last);
}

const hasTraining = (planId, items) => (items || []).some((i) => i?.plan_id === planId && (i.kind === 'corrida' || i.kind === 'ginasio'));

/**
 * Reconstrói a cadeia das partes de um plano longo depois de recarregar a
 * página (tudo-ou-nada, b992ede9). A cadeia são as propostas PENDENTES de
 * TREINO (com itens corrida/ginasio: um plano só de refeições, que o
 * save_meal_suggestions também cria como proposto, nunca entra) com o mesmo
 * race_id (ou todas sem prova), de períodos seguidos (o period_start de uma é o
 * dia a seguir ao period_end da anterior). Não precisa da promessa de uma
 * mensagem: o servidor só deixa ficar por responder, ao lado de uma proposta
 * nova, as semanas que acabam antes dela (runProposeTrainingPlan, before). Uma só
 * pendente conta se uma mensagem prometer a semana a seguir (parte 1 de N,
 * continuação por pedir).
 *
 * O total são as partes que há, mais a prometida que ainda se possa pedir: a
 * continuação devolve-se com ela (desarmada, atada à última parte). Uma cadeia
 * antiga («parte 5 de 9») acaba na última parte que há, com todas as anteriores.
 *
 * @returns {null | { of: number, parts: {planId: string, part: number}[],
 *   latestPlanId: string, continuation: null | object }}
 */
export function rebuildPlanChain(plans, modelMessages = [], planItems = []) {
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
      const linked = prev && dayAfter(prev.period_end) === String(p.period_start).slice(0, 10);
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
