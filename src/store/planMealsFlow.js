import { supabase } from '../lib/supabase';
import { hasMeal, mealIntoDay, placeMeals, splitMeals } from '../utils/planMeals';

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

/** Escreve as refeições em `target`, ou passa o item da refeição para o plano `hostId`. */
async function writeMeal(write, { target, meal, clear }, item, hostId, fromId) {
  if (clear.length && !await write(() => items().update({ meal_suggestion: null, meal_macros: null }).in('id', clear), 'clearing older meals of the day')) return false;
  return target
    ? write(() => items().update(meal).eq('id', target.id), 'writing meals into the day')
    : write(() => items().update({ ...meal, plan_id: hostId }).eq('id', item.id).eq('plan_id', fromId), 'moving meal item');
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
 * Um plano de treino passa a cobrir [start, end]: as refeições já aceites desses dias entram nele,
 * nos dias em que ele não traz refeição. As de fora ficam no plano delas, encurtado.
 * @param hosts os planos onde estão os dias dele; as refeições sem item do dia passam para o primeiro.
 * @returns {Promise<boolean>}
 */
export async function absorbMeals(hosts, start, end, mealsPlans, still) {
  const write = writer(still);
  for (const plan of mealsPlans) {
    const read = await items().select(DAY_ITEM).eq('plan_id', plan.id);
    if (!ok(read, 'reading accepted meals')) return false;
    const { inside, before, after } = splitMeals(read.data || [], start, end);
    // Dos dois lados do plano novo: as de trás passam para ele, para o que sobra não o atravessar.
    const crossing = before.length && after.length ? before : [];
    const dates = [...new Set(inside.map((i) => day(i.planned_date)))];
    let there = [];
    if (dates.length) {
      const host = await items().select(DAY_ITEM).in('plan_id', hosts).in('planned_date', dates);
      if (!ok(host, 'reading the days of the plan')) return false;
      there = host.data || [];
    }
    const gone = [];
    for (const item of inside) {
      const dayItems = there.filter((i) => day(i.planned_date) === day(item.planned_date));
      if (dayItems.some(hasMeal)) { gone.push(item.id); continue; }
      const into = mealIntoDay(dayItems, day(item.planned_date), item);
      if (!await writeMeal(write, into, item, hosts[0], plan.id)) return false;
      if (into.target) { Object.assign(into.target, into.meal); gone.push(item.id); } else there.push({ ...item, plan_id: hosts[0] });
    }
    if (crossing.length && !await write(() => items().update({ plan_id: hosts[0] }).in('id', crossing.map((i) => i.id)).eq('plan_id', plan.id), 'moving earlier meals')) return false;

    const rest = (crossing.length ? after : [...before, ...after]).map((i) => day(i.planned_date)).sort();
    if (!rest.length) {
      if (!await write(() => plans().delete().eq('id', plan.id), 'deleting the emptied meals plan')) return false;
      continue;
    }
    if (gone.length && !await write(() => items().delete().eq('plan_id', plan.id).in('id', gone), 'deleting merged meals')) return false;
    if (!await write(() => plans().update({ period_start: rest[0], period_end: rest.at(-1) }).eq('id', plan.id), 'trimming the meals plan')) return false;
  }
  return true;
}
