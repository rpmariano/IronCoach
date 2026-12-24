import { isMealOnlyItem, mealTextFromItems, MEAL_TYPE_ORDER } from '@formulas/mealSuggestions.ts';
import { freeMealText, parseMealSuggestion } from './homeModels';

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

/** As refeições de uma sugestão, por tipo (`rows`), e o texto livre (`head`), onde entram também as
 *  de um tipo que a app não conhece. `intro`: o texto apresenta a lista, e sai com ela. */
function mealRows(from) {
  const list = from?.meal_macros?.items;
  const listed = Array.isArray(list) && list.length > 0;
  const named = parseMealSuggestion(String(from?.meal_suggestion ?? '').replace(/^\s*[-•*]\s+/gm, '')).filter((r) => r.tipo);
  const all = listed ? list : named.map(({ tipo, texto }) => ({ tipo, texto }));
  const known = (r) => MEAL_TYPE_ORDER.includes(r.tipo);
  const unknown = all.filter((r) => !known(r));
  return {
    rows: all.filter(known), listed,
    head: [freeMealText(from), ...unknown.map((r) => mealTextFromItems([r]))].filter(Boolean).join('\n'),
    intro: listed && named.length > 0 && !unknown.length,
  };
}

/** As refeições do dia (`current`) com outras por cima (`incoming`): só se trocam as do mesmo tipo.
 *  O texto livre conta como mais um tipo: junta-se às refeições, nunca as apaga, e só outro texto
 *  livre o troca. Os totais são os do dia que fica: os das novas se não sobrar nada do antigo, os que
 *  lá estavam se nada mudar, e nenhuns numa mistura. Repetir dá o mesmo: um aceite que falhou a meio
 *  acaba-se a aceitar outra vez. */
export function mergeDayMeal(current, incoming) {
  const as = (i) => ({ meal_suggestion: i?.meal_suggestion ?? null, meal_macros: i?.meal_macros ?? null });
  const now = mealRows(current);
  const next = mealRows(incoming);
  if (!now.rows.length && !now.head) return as(hasMeal(incoming) ? incoming : current);
  if (!next.rows.length && !next.head) return as(current);
  const kept = now.rows.filter((r) => !next.rows.some((n) => n.tipo === r.tipo));
  const oldText = now.intro && !kept.length ? '' : now.head;
  if (!kept.length && (next.head || !oldText)) return as(incoming);
  const there = (n) => (now.listed
    ? now.rows.some((r) => r.tipo === n.tipo && r.texto === n.texto)
    : `\n${current.meal_suggestion}\n`.includes(`\n${mealTextFromItems([n])}\n`));
  if (next.rows.every(there) && (!next.head || next.head === now.head)) return as(current);
  const items = [...kept, ...next.rows].sort((a, b) => MEAL_TYPE_ORDER.indexOf(a.tipo) - MEAL_TYPE_ORDER.indexOf(b.tipo));
  const head = next.head || oldText;
  return {
    meal_suggestion: [head, mealTextFromItems(items)].filter(Boolean).join('\n'),
    // Com texto livre fica só o texto: com a lista, a próxima troca (mergeSingleMeal) apagava-o.
    meal_macros: head ? null : { items, kcal: null, protein_g: null, carbs_g: null, fat_g: null },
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
   só guarda ficam em `meal_macros.kept` (os tipos; 'texto' para o texto livre) e cedem às do
   plano de onde vieram, que podem ter mudado entretanto. As que ela traz ganham. */
const typesOf = (meal) => { const { rows, head } = mealRows(meal); return [...rows.map((r) => r.tipo), ...(head ? ['texto'] : [])]; };
/** Os tipos de refeição que a proposta traz em `target`; um item só de refeições é sempre guardado. */
const ownTypes = (target) => (isMealOnlyItem(target) ? [] : typesOf(target).filter((t) => !(target.meal_macros?.kept || []).includes(t)));

function overKept(target, old) {
  const own = ownTypes(target);
  if (own.length === typesOf(target).length) return mergeDayMeal(old, target);
  const now = mergeDayMeal(target, old);
  if (!own.length) return now;
  const { rows, head } = mealRows(target);
  const items = rows.filter((r) => own.includes(r.tipo));
  const text = own.includes('texto') ? head : '';
  return mergeDayMeal(now, { meal_suggestion: [text, mealTextFromItems(items)].filter(Boolean).join('\n'), meal_macros: text ? null : { items } });
}
function withKept(meal, own) {
  const kept = typesOf(meal).filter((t) => !own.includes(t));
  return kept.length ? { ...meal, meal_macros: { ...meal.meal_macros, kept } } : meal;
}
/** `meal_macros` sem a marca, que só serve até o aceite acabar: como estava antes de a ter. */
export function withoutKept({ kept: _kept, ...macros }) {
  return Object.keys(macros).length ? macros : null;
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
