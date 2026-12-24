import { isMealOnlyItem, mealTextFromItems, MEAL_TYPE_ORDER } from '@formulas/mealSuggestions.ts';
import { MEAL_SPLIT, parseMealSuggestion } from './homeModels';

/* As refeições de um plano só de refeições (save_meal_suggestions) dentro de um plano de treino —
   specs/plano-vinculado-a-prova.md §4.6. Fica sempre um só plano aceite por período: as refeições
   entram no plano de treino sem apagar treinos. Só contas, sem base de dados. */

const day = (v) => String(v || '').slice(0, 10);
const isTraining = (i) => i?.kind === 'corrida' || i?.kind === 'ginasio';

/** O resumo que a coach-chat dá sempre a um plano só de refeições (runSaveMealSuggestions). */
export const MEALS_PLAN_SUMMARY = 'Sugestões alimentares do Coach';

/** Um plano só de refeições: todos os itens com a marca «só refeições». Um plano só de
 *  descansos não é: esse decide o treino desses dias (a Carol a mandar parar uma semana). Um vazio
 *  conhece-se pelo resumo: um aceite que falhou pode ter-lhe tirado os itens e não o ter apagado. */
export function isMealsPlan(plan) {
  const items = plan?.coach_plan_items || [];
  return items.length > 0 ? items.every(isMealOnlyItem) : plan?.summary === MEALS_PLAN_SUMMARY;
}

export const overlaps = (a, b) => day(a.period_start) <= day(b.period_end) && day(a.period_end) >= day(b.period_start);

export const hasMeal = (i) => !!(i?.meal_suggestion || i?.meal_macros);

/** O item de onde a app lê as refeições de um dia (a mesma escolha de homeModels.mealsForDay). */
function mealItemOf(items) {
  const newest = items.slice().sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  return newest.find((i) => i.meal_macros?.items?.length) || newest.find((i) => i.meal_suggestion) || null;
}

/** As refeições de uma sugestão, por tipo, e o texto solto antes da primeira (`head`). */
function mealRows(from) {
  const list = from?.meal_macros?.items;
  if (Array.isArray(list) && list.length) return { rows: list, head: '', listed: true };
  const text = String(from?.meal_suggestion ?? '').replace(/\*\*/g, '').replace(/^\s*[-•*]\s+/gm, '').trim();
  const rows = parseMealSuggestion(text).filter((r) => r.tipo).map(({ tipo, texto }) => ({ tipo, texto }));
  return { rows, head: (rows.length ? text.slice(0, text.search(MEAL_SPLIT)) : text).trim(), listed: false };
}

/** As refeições do dia (`current`) com outras por cima (`incoming`), por tipo de refeição: só se
 *  trocam as que as novas trazem. O dia inteiro só troca quando não dá para saber de que refeição se
 *  trata: as novas sem nome, ou várias por cima de um texto sem nomes. Os totais são os do dia que
 *  fica: os das novas se não sobrar nenhuma das antigas, os que lá estavam se nada mudar, e nenhuns
 *  numa mistura. Repetir dá o mesmo: um aceite que falhou a meio acaba-se a aceitar outra vez. */
export function mergeDayMeal(current, incoming) {
  const whole = { meal_suggestion: incoming?.meal_suggestion ?? null, meal_macros: incoming?.meal_macros ?? null };
  const next = mealRows(incoming);
  if (!hasMeal(current) || !next.rows.length || next.rows.some((r) => !MEAL_TYPE_ORDER.includes(r.tipo))) return whole;
  const now = mealRows(current);
  const kept = now.rows.filter((r) => !next.rows.some((n) => n.tipo === r.tipo));
  const there = (n) => (now.listed
    ? now.rows.some((r) => r.tipo === n.tipo && r.texto === n.texto)
    : `\n${current.meal_suggestion}\n`.includes(`\n${mealTextFromItems([n])}\n`));
  if ((kept.length || now.head) && next.rows.every(there)) return { meal_suggestion: current.meal_suggestion ?? null, meal_macros: current.meal_macros ?? null };
  if (!kept.length && (now.rows.length || next.rows.length > 1)) return whole;
  const items = [...kept, ...next.rows].sort((a, b) => MEAL_TYPE_ORDER.indexOf(a.tipo) - MEAL_TYPE_ORDER.indexOf(b.tipo));
  return {
    meal_suggestion: [...new Set([now.head, next.head, mealTextFromItems(items)])].filter(Boolean).join('\n'),
    // Com texto solto fica só o texto: a lista não o levava, e a próxima troca apagava-o.
    meal_macros: now.head ? null : { items, kcal: null, protein_g: null, carbs_g: null, fat_g: null },
  };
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
   só guarda ficam em `meal_macros.kept` (os tipos; 'texto' para um texto sem nomes) e cedem às do
   plano de onde vieram, que podem ter mudado entretanto. As que ela traz ganham. */
const typesOf = (meal) => { const { rows, head } = mealRows(meal); return [...rows.map((r) => r.tipo), ...(head ? ['texto'] : [])]; };
/** Os tipos de refeição que a proposta traz em `target`; um item só de refeições é sempre guardado. */
const ownTypes = (target) => (isMealOnlyItem(target) ? [] : typesOf(target).filter((t) => !(target.meal_macros?.kept || []).includes(t)));

function overKept(target, old) {
  const own = ownTypes(target);
  if (own.length === typesOf(target).length) return mergeDayMeal(old, target);
  const now = mergeDayMeal(target, old);
  const items = mealRows(target).rows.filter((r) => own.includes(r.tipo));
  return items.length ? mergeDayMeal(now, { meal_macros: { items } }) : now;
}
function withKept(meal, own) {
  const kept = typesOf(meal).filter((t) => !own.includes(t));
  if (!kept.length) return meal;
  const { rows, head } = mealRows(meal);
  return { ...meal, meal_macros: { kcal: null, protein_g: null, carbs_g: null, fat_g: null, ...meal.meal_macros, items: head ? [] : rows, kept } };
}

/** Ao contrário: `old` são refeições que o atleta já tinha, e o treino novo (`proposalId`) cobre esse
 *  dia. Ficam as que ele traz, com as de outro tipo que o atleta já tinha. `target`: o item que as
 *  tem, se já se sabe qual é. null: não há nada a escrever. */
export function keepInDay(dayItems, date, old, proposalId, target = mealSeen(dayItems, date)) {
  if (!target) {
    const into = mealIntoDay(dayItems, date, old);
    return into.target?.plan_id === proposalId ? { ...into, meal: withKept(into.meal, []) } : into;
  }
  const meal = target.plan_id !== proposalId ? mergeDayMeal(old, target)
    : isMealOnlyItem(target) ? overKept(target, old) : withKept(overKept(target, old), ownTypes(target));
  const clear = olderMeals(dayItems.filter((i) => shownDay(i) === date), target, { ...target, ...meal });
  const flat = (m) => JSON.stringify([m.meal_suggestion ?? null, m.meal_macros ? [m.meal_macros.items, m.meal_macros.kcal ?? null, m.meal_macros.kept || []] : null]);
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
