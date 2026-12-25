import { isMealOnlyItem, mealRows, mealTextFromItems, mergeDayMeal } from '@formulas/mealSuggestions.ts';

/* As refeições de um plano só de refeições (save_meal_suggestions) dentro de um plano de treino —
   specs/plano-vinculado-a-prova.md §4.6. Fica sempre um só plano aceite por período: as refeições
   entram no plano de treino sem apagar treinos. Só contas, sem base de dados. */

const day = (v) => String(v || '').slice(0, 10);
const isTraining = (i) => i?.kind === 'corrida' || i?.kind === 'ginasio';

/** O resumo que a coach-chat dá sempre a um plano só de refeições (runSaveMealSuggestions). */
export const MEALS_PLAN_SUMMARY = 'Sugestões alimentares do Coach';

/** Um plano só de refeições: todos os itens com a marca «só refeições». Um plano só de
 *  descansos não é: esse decide o treino desses dias (a Carol a mandar parar uma semana). Um vazio
 *  conhece-se pelo resumo: um aceite que falhou pode ter-lhe tirado os itens e não o ter apagado.
 *  Outro resumo, ou nenhum (null), é de um plano de treino: a meio de um ajuste pode só ter refeições por algum tempo. */
export function isMealsPlan(plan) {
  const items = plan?.coach_plan_items || [];
  if (!items.length) return plan?.summary === MEALS_PLAN_SUMMARY;
  return items.every(isMealOnlyItem) && (plan.summary === undefined || plan.summary === MEALS_PLAN_SUMMARY);
}

export const overlaps = (a, b) => day(a.period_start) <= day(b.period_end) && day(a.period_end) >= day(b.period_start);

export const hasMeal = (i) => !!(i?.meal_suggestion || i?.meal_macros);

/** O item de onde a app lê as refeições de um dia (a mesma escolha de homeModels.mealsForDay). */
function mealItemOf(items) {
  const newest = items.slice().sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  return newest.find((i) => i.meal_macros?.items?.length) || newest.find((i) => i.meal_suggestion) || null;
}

/** Um treino feito noutro dia aparece no dia em que foi feito, e a refeição não vai com ele. */
const shownDay = (i) => (i.status === 'concluido' ? day(i.actual_date || i.planned_date) : day(i.planned_date));

/** O item de onde o atleta lia as refeições do dia `date`, ou null. */
export const mealSeen = (dayItems, date) => mealItemOf(dayItems.filter((i) => shownDay(i) === date));

/** Os outros itens do dia que a app leria em vez de `holder`, que fica no lugar de `target`. */
const olderMeals = (dayItems, target, holder) => (mealItemOf([...dayItems.filter((i) => i !== target), holder]) === holder
  ? [] : dayItems.filter((i) => i !== target && hasMeal(i)).map((i) => i.id));

/** Onde entram as refeições `incoming` num dia do plano: `target` é o item do dia que as recebe
 *  (null: não há nenhum, e é o item da refeição que muda de plano), `meal` o que fica escrito, e
 *  `clear` os outros itens do dia com refeições antigas, que a app leria em vez destas. */
export function mealIntoDay(dayItems, date, incoming) {
  const here = dayItems.filter((i) => shownDay(i) === date);
  const current = mealItemOf(here);
  const live = here.filter((i) => i.status !== 'cancelado');
  const target = (live.includes(current) ? current : null) || live.find(isTraining) || live[0] || null;
  const meal = mergeDayMeal(current, incoming);
  return { target, meal, clear: olderMeals(here, target, { ...(target || incoming), ...meal }) };
}

/* Um aceite que falhou a meio pode já ter posto na proposta refeições que o atleta tinha. As que ela
   só guarda ficam em `meal_macros.kept.tipos` ('note' para o conselho do dia) e cedem às do plano de
   onde vieram, que podem ter mudado entretanto. As que ela traz ganham. `treino`: as que vieram do
   plano de treino que ela substitui. `by` é a proposta: a marca só vale enquanto o item for dela, e
   uma que ficou de outro aceite não engana ninguém. */
const typesOf = (meal) => { const { rows, note } = mealRows(meal); return [...rows.map((r) => r.tipo), ...(note ? ['note'] : [])]; };
/** Um item só de refeições, ou um treino já feito, nunca é da proposta: tudo o que tem é guardado. */
const allKept = (i) => isMealOnlyItem(i) || i.status === 'concluido';
const keptOf = (i) => {
  const mark = i.meal_macros?.kept;
  if (mark?.by === i.plan_id) return mark;
  return { tipos: allKept(i) ? typesOf(i) : [], treino: [] };
};

/** `target` com `old` por cima, menos os tipos `held`, que ficam. */
function overKept(target, old, held) {
  if (held.length === typesOf(target).length) return mergeDayMeal(old, target);
  const now = mergeDayMeal(target, old);
  if (!held.length) return now;
  const { rows, note, macros } = mealRows(target);
  const items = rows.filter((r) => held.includes(r.tipo));
  const mine = held.includes('note') ? note : '';
  // Com os totais dela: se alguma refeição ceder, mergeDayMeal tira-os.
  return mergeDayMeal(now, { meal_suggestion: [mine, mealTextFromItems(items)].filter(Boolean).join('\n'), meal_macros: items.length ? { ...macros, items, note: mine } : null });
}
/** `meal_macros` sem a marca, que só serve até o aceite acabar: como estava antes de a ter. */
export function withoutKept({ kept: _kept, ...macros }) {
  return Object.keys(macros).length ? macros : null;
}

/** Ao contrário: `old` são refeições que o atleta já tinha, e o treino novo (`proposalId`) cobre esse
 *  dia. Ficam as que ele traz, com as de outro tipo que o atleta já tinha. null: não há nada a escrever.
 *  @param target o item que as tem, se já se sabe qual é.
 *  @param fromTraining `old` estava no plano de treino que a proposta substitui.
 *  @param adjusting é um ajuste, e `old` está num plano só de refeições. O plano ajustado continua
 *    aceite até ao fim, e é a ele que vai o que se aceitar entre uma falha e a repetição: as dele são
 *    as mais novas. Num bloco novo é ao contrário, porque o antigo já fechou. */
export function keepInDay(dayItems, date, old, proposalId, { target = mealSeen(dayItems, date), fromTraining = false, adjusting = false } = {}) {
  const into = target ? { target, clear: null } : mealIntoDay(dayItems, date, old);
  const item = into.target;
  let { meal } = into;
  if (item && item.plan_id !== proposalId) {
    if (target) meal = mergeDayMeal(old, target);
  } else {
    const before = target ? keptOf(target) : { tipos: [], treino: [] };
    const own = target ? typesOf(target).filter((t) => !before.tipos.includes(t)) : [];
    const held = adjusting ? [...own, ...before.treino] : own;
    if (target) meal = overKept(target, old, held);
    const taken = typesOf(old).filter((t) => !held.includes(t));
    const types = typesOf(meal);
    const treino = types.filter((t) => (taken.includes(t) ? fromTraining : before.treino.includes(t)));
    const tipos = types.filter((t) => !own.includes(t));
    const implied = !treino.length && (!item || allKept(item));
    meal = { ...meal, meal_macros: meal.meal_macros && withoutKept(meal.meal_macros) };
    if (tipos.length && !implied) meal.meal_macros = { ...meal.meal_macros, kept: { by: proposalId, tipos, treino } };
  }
  if (!target) return { ...into, meal };
  const clear = olderMeals(dayItems.filter((i) => shownDay(i) === date), target, { ...target, ...meal });
  const flat = (m) => JSON.stringify([m.meal_suggestion ?? null, m.meal_macros ? [m.meal_macros.items, m.meal_macros.kcal ?? null, m.meal_macros.note || null, m.meal_macros.kept || null] : null]);
  return flat(meal) === flat(target) && !clear.length ? null : { target, meal, clear };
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
