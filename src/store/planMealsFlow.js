import { supabase } from '../lib/supabase';
import { MEAL_ONLY_CATEGORY } from '@formulas/mealSuggestions.ts';
import { hasMeal, keepInDay, mealIntoDay, MEALS_PLAN_SUMMARY, mealSeen, placeMeals, splitMeals, withoutKept } from '../utils/planMeals';

/* As escritas de quando refeições e treino se encontram (respondToPlan, no index.js). Cada passo
   pode repetir-se: uma falha a meio acaba-se a aceitar outra vez, e dois aparelhos ao mesmo tempo
   escrevem o mesmo. Uma falha devolve false, e a proposta fica por responder. */

const DAY_ITEM = 'id, plan_id, planned_date, actual_date, kind, status, categories, meal_suggestion, meal_macros, created_at';
const day = (v) => String(v || '').slice(0, 10);

const ok = ({ error }, what) => {
  if (error) console.error(`Error ${what}:`, error);
  return !error;
};
const items = () => supabase.from('coach_plan_items');
const plans = () => supabase.from('coach_plans');
/** Uma escrita de cada vez, e nenhuma depois de a conta mudar. */
const writer = (still) => async (query, what) => still() && ok(await query(), what);

/** Um id (uuid) que sai sempre igual dos mesmos dois: repetir um aceite, ou aceitar em dois
 *  aparelhos, encontra o que já se criou em vez de criar outro. */
export function idFrom(a, b) {
  const lanes = [0x9e3779b9, 0x243f6a88, 0xb7e15162, 0x6a09e667].map((seed) => {
    let h = seed;
    for (const ch of `${a}:${b}`) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193 + (seed & 0xfffe));
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0).toString(16).padStart(8, '0');
  }).join('');
  // Versão 8 («feito à medida») e a variante da norma.
  return `${lanes.slice(0, 8)}-${lanes.slice(8, 12)}-8${lanes.slice(13, 16)}-a${lanes.slice(17, 20)}-${lanes.slice(20)}`;
}
const createOnce = { onConflict: 'id', ignoreDuplicates: true };

/** A refeição `item`, que estava num treino que sai, num item só dela. */
const mealOnlyCopy = (item, planId, userId, proposalId) => ({
  id: idFrom(item.id, proposalId), plan_id: planId, user_id: userId, planned_date: day(item.planned_date), kind: 'descanso', status: 'pendente',
  categories: [MEAL_ONLY_CATEGORY], meal_suggestion: item.meal_suggestion ?? null, meal_macros: item.meal_macros ?? null, created_at: item.created_at,
});

/** Um plano só de refeições para `days`, com o que `fill` lá puser. Só fica aceite já com os itens:
 *  um plano aceite vazio não se distinguia de um de treino. */
async function newMealsPlan(write, id, userId, days, fill) {
  const row = { id, user_id: userId, status: 'recusado', race_id: null, period_start: days[0], period_end: days.at(-1), summary: MEALS_PLAN_SUMMARY };
  return await write(() => plans().upsert(row, createOnce), 'creating a meals plan')
    && await fill()
    && write(() => plans().update({ status: 'aceite', accepted_at: new Date().toISOString() }).eq('id', id), 'accepting the meals plan');
}

const clearMeals = (write, ids) => write(() => items().update({ meal_suggestion: null, meal_macros: null }).in('id', ids), 'clearing older meals of the day');

/** Escreve as refeições em `target`, ou passa o item da refeição para o plano `hostId`. As antigas do
 *  dia só se limpam com as novas já escritas: ao contrário, uma falha pelo meio perdia as que ficam. */
async function writeMeal(write, { target, meal, clear }, item, hostId, fromId) {
  if ((target || clear.length) && !await write(() => items().update(meal).eq('id', (target || item).id), 'writing meals into the day')) return false;
  if (clear.length && !await clearMeals(write, clear)) return false;
  return target ? true : write(() => items().update({ ...meal, plan_id: hostId }).eq('id', item.id).eq('plan_id', fromId), 'moving meal item');
}

/**
 * Aceitar uma proposta só de refeições por cima de planos aceites. Nenhum treino se apaga nem se
 * cancela, e do plano só mudam as refeições desses dias e, se for preciso, os limites.
 * @param begin confirma a proposta e marca o aceite como começado; devolve null para seguir.
 * @returns undefined (nada por baixo: aceita-se à parte), { done: boolean }, ou o que o `begin` devolveu.
 */
export async function acceptMeals(proposal, accepted, begin, still) {
  const write = writer(still);
  const placed = placeMeals(proposal, accepted);
  if (!placed) return undefined;
  const { hostOf, limits } = placed;
  const own = (proposal.coach_plan_items || []).slice().sort((a, b) => day(a.planned_date).localeCompare(day(b.planned_date)));
  const hostIds = [...new Set(hostOf.values())].filter(Boolean);
  let there = [];
  if (hostIds.length) {
    const read = await items().select(DAY_ITEM).in('plan_id', hostIds).in('planned_date', [...hostOf.keys()]);
    if (!ok(read, 'reading the days of the plan')) return { done: false };
    there = read.data || [];
  }
  const stop = await begin();
  if (stop) return stop;

  for (const [id, { period_start, period_end }] of limits) {
    // Só crescem: um pedido atrasado não encolhe o que outro já esticou.
    if (!await write(() => plans().update({ period_start }).eq('id', id).gt('period_start', period_start), 'stretching the plan start')) return { done: false };
    if (!await write(() => plans().update({ period_end }).eq('id', id).lt('period_end', period_end), 'stretching the plan end')) return { done: false };
  }
  const written = [];
  for (const item of own) {
    const d = day(item.planned_date);
    const hostId = hostOf.get(d);
    if (!hostId) continue;
    const plan = mealIntoDay(there.filter((i) => i.plan_id === hostId && day(i.planned_date) === d), d, item);
    if (!await writeMeal(write, plan, item, hostId, proposal.id)) return { done: false };
    if (plan.target) { Object.assign(plan.target, plan.meal); written.push(item.id); } else there.push({ ...item, ...plan.meal, plan_id: hostId });
    there.forEach((i) => { if (plan.clear.includes(i.id)) Object.assign(i, { meal_suggestion: null, meal_macros: null }); });
  }

  const left = own.map((i) => day(i.planned_date)).filter((d) => !hostOf.get(d));
  if (!left.length) return { done: await write(() => plans().delete().eq('id', proposal.id), 'deleting proposal container') };
  // Depois da prova: a proposta fica um plano só desses dias.
  if (written.length && !await write(() => items().delete().eq('plan_id', proposal.id).in('id', written), 'deleting merged meal items')) return { done: false };
  return {
    done: await write(() => plans()
      .update({ status: 'aceite', accepted_at: new Date().toISOString(), period_start: left[0], period_end: left.at(-1) })
      .eq('id', proposal.id), 'accepting the remaining meals'),
  };
}

/**
 * As refeições dos dias que a proposta `planId` substitui nos planos `sources`, a partir de `from`:
 * antes de esses itens saírem, passam para os dias dela, por tipo de refeição (as que ela traz
 * ganham). Um dia em que ela não tem nada recebe um item só da refeição.
 * @param last o último dia que se substitui (null: até ao fim).
 * @param end o último dia da proposta (null: sem limite), e `reach` até onde o plano dela estica;
 *   as refeições de depois ficam num plano só delas.
 * @returns {Promise<boolean>}
 */
export async function carryMeals({ sources, planId, from, last = null, end = null, reach, userId, still }) {
  const write = writer(still);
  const inRange = items().select(DAY_ITEM).in('plan_id', [...sources, planId]).gte('planned_date', from);
  const read = await (last ? inRange.lte('planned_date', last) : inRange);
  if (!ok(read, 'reading the meals of the replaced days')) return false;
  // Um treino feito fica sempre, com a refeição dele, esteja ainda no plano antigo ou já na proposta.
  const done = (i) => i.status === 'concluido';
  const old = (read.data || []).filter((i) => i.plan_id !== planId || done(i));
  const mine = (read.data || []).filter((i) => i.plan_id === planId && !done(i));
  const days = [...new Set(old.filter(hasMeal).map((i) => day(i.planned_date)))].sort();
  const until = end && days.at(-1) > end ? await reach(end) : end;
  if (end && !until) return false;
  const later = [];
  for (const d of days) {
    const at = (i) => day(i.planned_date) === d;
    const seen = mealSeen(old.filter(at), d);
    if (!seen) continue;
    if (until && d > until) { later.push(seen); continue; }
    const own = mine.filter(at);
    const fresh = mealSeen(own, d);
    if (!fresh && done(seen)) continue;
    const stay = old.filter((i) => at(i) && done(i));
    const into = keepInDay([...own, ...stay], d, seen, planId, fresh);
    if (!into) continue;
    if (into.target) {
      if (!await writeMeal(write, into)) return false;
    } else {
      const copy = mealOnlyCopy({ ...seen, ...into.meal }, planId, userId, planId);
      if (!await write(() => items().upsert(copy, createOnce), 'keeping a meal of a replaced training')) return false;
      if (into.clear.length && !await clearMeals(write, into.clear)) return false;
    }
  }
  if (!later.length) return true;
  const copies = later.map((i) => mealOnlyCopy(i, idFrom(sources[0], planId), userId, planId));
  return newMealsPlan(write, copies[0].plan_id, userId, copies.map((i) => i.planned_date),
    () => write(() => items().upsert(copies, createOnce), 'keeping the meals after the new plan'));
}

/** O aceite está a acabar: a marca das refeições que a proposta só guardava (planMeals.js) sai dos
 *  itens de `planId`. @returns {Promise<boolean>} */
export async function dropKept(planId, still) {
  const write = writer(still);
  const read = await items().select('id, meal_macros').eq('plan_id', planId);
  if (!ok(read, 'reading the kept meals')) return false;
  for (const i of (read.data || []).filter((x) => x.meal_macros?.kept)) {
    if (!await write(() => items().update({ meal_macros: withoutKept(i.meal_macros) }).eq('id', i.id), 'cleaning the kept meals')) return false;
  }
  return true;
}

/**
 * Um plano de treino passa a cobrir [start, end]: as refeições já aceites desses dias entram nele,
 * por tipo de refeição (as que ele traz ganham). As de fora ficam no plano delas, encurtado; com
 * dias dos dois lados, as de depois passam para outro plano só de refeições.
 * @param hosts os planos onde estão os dias dele, a proposta primeiro: é ela que recebe as refeições
 *   dos dias sem item.
 * @returns {Promise<boolean>}
 */
export async function absorbMeals(hosts, start, end, mealsPlans, userId, still) {
  const write = writer(still);
  for (const plan of mealsPlans) {
    const laterId = idFrom(plan.id, hosts[0]);
    // As de depois podem já ter passado, num aceite que falhou a meio.
    const read = await items().select(DAY_ITEM).in('plan_id', [plan.id, laterId]);
    if (!ok(read, 'reading accepted meals')) return false;
    const { inside, before, after } = splitMeals(read.data || [], start, end);
    const dates = [...new Set(inside.map((i) => day(i.planned_date)))];
    let there = [];
    if (dates.length) {
      const host = await items().select(DAY_ITEM).in('plan_id', hosts).in('planned_date', dates);
      if (!ok(host, 'reading the days of the plan')) return false;
      there = host.data || [];
    }
    const gone = [];
    for (const item of inside) {
      const d = day(item.planned_date);
      // Do dia passa o que o atleta lia.
      const unread = mealSeen(inside.filter((i) => day(i.planned_date) === d), d) !== item;
      const into = unread ? null : keepInDay(there.filter((i) => day(i.planned_date) === d), d, item, hosts[0]);
      if (!into) { gone.push(item.id); continue; }
      if (!await writeMeal(write, into, item, hosts[0], plan.id)) return false;
      if (into.target) { Object.assign(into.target, into.meal); gone.push(item.id); } else there.push({ ...item, plan_id: hosts[0] });
    }
    const daysOf = (list) => list.map((i) => day(i.planned_date)).sort();
    if (before.length && after.length && !await newMealsPlan(write, laterId, userId, daysOf(after),
      () => write(() => items().update({ plan_id: laterId }).in('id', after.map((i) => i.id)).eq('plan_id', plan.id), 'moving the later meals'))) return false;

    const rest = daysOf(before.length ? before : after);
    if (!rest.length) {
      if (!await write(() => plans().delete().eq('id', plan.id), 'deleting the emptied meals plan')) return false;
      continue;
    }
    if (gone.length && !await write(() => items().delete().eq('plan_id', plan.id).in('id', gone), 'deleting merged meals')) return false;
    if (!await write(() => plans().update({ period_start: rest[0], period_end: rest.at(-1) }).eq('id', plan.id), 'trimming the meals plan')) return false;
  }
  return true;
}
