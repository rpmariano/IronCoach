import { isMealOnlyItem, mealTextFromItems, mergeSingleMeal } from '@formulas/mealSuggestions.ts';

/* As refeições de um plano só de refeições (save_meal_suggestions) dentro de um plano de treino —
   specs/plano-vinculado-a-prova.md §4.6. Fica sempre um só plano aceite por período: as refeições
   entram no plano de treino sem apagar treinos. Só contas, sem base de dados. */

const day = (v) => String(v || '').slice(0, 10);
const isTraining = (i) => i?.kind === 'corrida' || i?.kind === 'ginasio';

/** O resumo que a coach-chat dá sempre a um plano só de refeições (runSaveMealSuggestions). */
export const MEALS_PLAN_SUMMARY = 'Sugestões alimentares do Coach';

/** Um plano só de refeições: todos os itens com a marca «só refeições». Um plano só de
 *  descansos não é: esse decide o treino desses dias (a Carol a mandar parar uma semana). */
export function isMealsPlan(plan) {
  const items = plan?.coach_plan_items || [];
  return items.length > 0 && items.every(isMealOnlyItem);
}

export const overlaps = (a, b) => day(a.period_start) <= day(b.period_end) && day(a.period_end) >= day(b.period_start);

export const hasMeal = (i) => !!(i?.meal_suggestion || i?.meal_macros);

/** O item de onde a app lê as refeições de um dia (a mesma escolha de homeModels.mealsForDay). */
function mealItemOf(items) {
  const newest = items.slice().sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  return newest.find((i) => i.meal_macros?.items?.length) || newest.find((i) => i.meal_suggestion) || null;
}

/** As refeições do dia com as da proposta. Uma refeição só (a lista sem totais, como a
 *  mergeSingleMeal a cria) troca só essa, com a regra da coach-chat. Um dia inteiro troca o dia. */
export function mergeDayMeal(current, incoming) {
  const items = incoming?.meal_macros?.items;
  if (!hasMeal(current) || !Array.isArray(items) || items.length === 0 || incoming.meal_macros.kcal != null) {
    return { meal_suggestion: incoming?.meal_suggestion ?? null, meal_macros: incoming?.meal_macros ?? null };
  }
  // Repetir um aceite que falhou a meio tem de dar o mesmo. Num dia só com texto, a junção volta a
  // partir o texto pelos rótulos: a refeição que já lá está não se junta outra vez.
  const inText = (from, m) => !from.meal_macros?.items?.length && `\n${from.meal_suggestion ?? ''}\n`.includes(`\n${mealTextFromItems([m])}\n`);
  return items.reduce(
    (acc, m) => (inText(acc, m) ? acc : mergeSingleMeal(acc, m.tipo, m.texto)),
    { meal_suggestion: current.meal_suggestion ?? null, meal_macros: current.meal_macros ?? null },
  );
}

/** Onde entram as refeições `incoming` num dia do plano: `target` é o item do dia que as recebe
 *  (null: não há nenhum, e é o item da refeição que muda de plano), `meal` o que fica escrito, e
 *  `clear` os outros itens do dia com refeições antigas, que a app leria em vez destas. */
export function mealIntoDay(dayItems, date, incoming) {
  const current = mealItemOf(dayItems);
  // Um treino feito noutro dia aparece no dia em que foi feito: a refeição não vai com ele.
  const shown = (i) => (i.status === 'concluido' ? day(i.actual_date || i.planned_date) : day(i.planned_date));
  const live = dayItems.filter((i) => i.status !== 'cancelado' && shown(i) === date);
  const target = (live.includes(current) ? current : null) || live.find(isTraining) || live[0] || null;
  const meal = mergeDayMeal(current, incoming);
  const holder = { ...(target || incoming), ...meal };
  const after = [...dayItems.filter((i) => i !== target), holder];
  const clear = mealItemOf(after) === holder ? [] : dayItems.filter((i) => i !== target && hasMeal(i)).map((i) => i.id);
  return { target, meal, clear };
}

/**
 * Em que plano aceite fica cada dia de uma proposta só de refeições.
 * - um dia que um plano cobre fica nesse plano;
 * - os outros esticam o plano ao lado, só até ao dia preciso;
 * - um plano com prova acaba no dia dela: o que vem depois fica na própria proposta (null),
 *   que passa a ser um plano só desses dias, a seguir.
 * @returns {{ hostOf: Map<string, string|null>, limits: Map<string, {period_start: string, period_end: string}> } | null}
 *   null quando nenhum plano aceite se sobrepõe à proposta.
 */
export function placeMeals(proposal, accepted) {
  const norm = (p) => ({ id: p.id, race_id: p.race_id || null, period_start: day(p.period_start), period_end: day(p.period_end) });
  const byStart = (a, b) => a.period_start.localeCompare(b.period_start);
  const touching = (accepted || []).filter((p) => overlaps(p, proposal));
  const training = touching.filter((p) => !isMealsPlan(p)).map(norm).sort(byStart);
  const meals = touching.filter(isMealsPlan).map(norm).sort(byStart);
  const hosts = training.length ? training : meals;
  const others = training.length ? meals : [];
  if (!hosts.length) return null;

  const covers = (d) => (p) => p.period_start <= d && d <= p.period_end;
  const stretched = new Set();
  const stretch = (p, d) => {
    if (d < p.period_start) p.period_start = d;
    else if (d > p.period_end) p.period_end = d;
    stretched.add(p);
    return p.id;
  };
  const place = (d) => {
    const covering = hosts.find(covers(d)) || others.find(covers(d));
    if (covering) return covering.id;
    const prev = hosts.filter((p) => p.period_end < d).at(-1);
    const next = hosts.find((p) => p.period_start > d);
    // Um plano de refeições já aceite no caminho recebe o dia: esticar por cima dele dava dois.
    const between = others.find((m) => (!prev || m.period_start > prev.period_end) && (!next || m.period_end < next.period_start));
    if (between) return stretch(between, d);
    if (prev && !prev.race_id) return stretch(prev, d);
    if (next) return stretch(next, d);
    return null;
  };
  const days = [...new Set((proposal.coach_plan_items || []).map((i) => day(i.planned_date)))].filter(Boolean).sort();
  const hostOf = new Map(days.map((d) => [d, place(d)]));
  return { hostOf, limits: new Map([...stretched].map((p) => [p.id, { period_start: p.period_start, period_end: p.period_end }])) };
}

/** Um plano de refeições já aceite, quando um plano de treino passa a cobrir [start, end]: os dias
 *  dele aí dentro (`inside`) passam para o de treino; `before` e `after` são os que ficam de fora. */
export function splitMeals(items, start, end) {
  const at = (i) => day(i.planned_date);
  return {
    inside: items.filter((i) => at(i) >= start && at(i) <= end),
    before: items.filter((i) => at(i) < start),
    after: items.filter((i) => at(i) > end),
  };
}
