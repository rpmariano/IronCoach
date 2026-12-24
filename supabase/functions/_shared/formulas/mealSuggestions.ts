// Regras das sugestões de refeições da Carol (decididas a 2026-09-23).
//
//   Dia dentro de um plano aceite:
//     · UMA refeição (ex.: só o jantar) grava-se logo, sem confirmação, e
//       substitui só essa refeição no dia — as outras ficam.
//     · Um dia inteiro de refeições só se grava depois de o atleta dizer que
//       sim na conversa.
//   Dia sem plano:
//     · Uma refeição ou um dia fica só na conversa — a app não cria planos
//       por causa de refeições.
//     · Mais de um dia cria um plano proposto só de refeições (o atleta
//       aceita ou recusa); a Carol pode antes sugerir juntar-lhe treinos.
//
// Os itens de um plano só podem ser corrida, ginásio ou descanso. Um dia com
// refeições e sem treino guardava-se como "descanso" — e aparecia como dia de
// descanso planeado, que ninguém decidiu. A marca abaixo, em `categories`
// (que só o ginásio usa), distingue-o sem migração: mostra-se "Sem treino
// planeado" e conta como um dia sem treino em tudo o resto. Vive em
// formulas/ para a app a ler pelo @formulas.

export const MEAL_ONLY_CATEGORY = "so-refeicoes";

export const MEAL_ONLY_DAY_LABEL = "Sem treino planeado";

// deno-lint-ignore no-explicit-any
export function isMealOnlyItem(item: any): boolean {
  return !!item && item.kind === "descanso" && Array.isArray(item.categories) && item.categories.includes(MEAL_ONLY_CATEGORY);
}

export const MEAL_TYPE_ORDER = ["pequeno-almoco", "lanche-manha", "almoco", "lanche", "jantar", "ceia"];

export const MEAL_TYPE_LABEL: Record<string, string> = {
  "pequeno-almoco": "Pequeno-almoço",
  "lanche-manha": "Lanche da manhã",
  "almoco": "Almoço",
  "lanche": "Lanche",
  "jantar": "Jantar",
  "ceia": "Ceia",
};

type MealRow = { tipo: string; texto: string };
// deno-lint-ignore no-explicit-any
type MealMacros = { items: MealRow[]; kcal: number | null; protein_g: number | null; carbs_g: number | null; fat_g: number | null; [k: string]: any };

/** O texto do dia a partir da lista, uma linha "Rótulo: texto" por refeição.
 *  É o que a Carol e o resumo do dia leem (só leem meal_suggestion): sem o
 *  refazer, ela via o jantar antigo depois de o atleta o ter trocado
 *  (revisão pré-deploy de 2026-09-23). */
export function mealTextFromItems(items: MealRow[]): string {
  return items.map((r) => `${MEAL_TYPE_LABEL[r.tipo] || r.tipo}: ${r.texto}`).join("\n");
}

// "Almoço: …", "Lanche da tarde: …" — o que um texto corrido antigo usa para
// separar refeições. A app (parseMealSuggestion) usa este mesmo corte.
const LABEL_ALIASES: Array<[RegExp, string]> = [
  [/^pequeno-almo[cç]o$/i, "pequeno-almoco"],
  [/^lanche (da manh[ãa]|pr[ée]-treino)$/i, "lanche-manha"],
  [/^almo[cç]o$/i, "almoco"],
  [/^lanche( da tarde| p[óo]s-treino)?$/i, "lanche"],
  [/^jantar$/i, "jantar"],
  [/^ceia$/i, "ceia"],
];
export const MEAL_SPLIT = /(Pequeno-almo[cç]o|Lanche da manh[ãa]|Lanche da tarde|Lanche pr[ée]-treino|Lanche p[óo]s-treino|Lanche|Almo[cç]o|Jantar|Ceia):\s*/gi;

export function tipoOfLabel(label: string): string | null {
  const hit = LABEL_ALIASES.find(([re]) => re.test(label.trim()));
  return hit ? hit[1] : null;
}

// deno-lint-ignore no-explicit-any
type DayMeal = { meal_suggestion?: string | null; meal_macros?: any } | null | undefined;
type SavedMeal = { meal_suggestion: string | null; meal_macros: MealMacros | null };

const plainText = (from: DayMeal) => String(from?.meal_suggestion ?? "").replace(/\*\*/g, "").replace(/^\s*[-•*]\s+/gm, "").trim();

/** As refeições com nome de um texto corrido ("Almoço: … Jantar: …"). */
function namedMeals(text: string): MealRow[] {
  const parts = text.split(MEAL_SPLIT);
  const rows: MealRow[] = [];
  for (let i = 1; i < parts.length; i += 2) {
    const texto = (parts[i + 1] || "").trim().replace(/[\n\r]+/g, " ");
    const tipo = tipoOfLabel(parts[i]);
    if (tipo && texto) rows.push({ tipo, texto });
  }
  return rows;
}

/** O texto livre de uma sugestão («Reforça hidratos ao longo do dia»): o que vem em `meal_suggestion`
 *  antes da primeira refeição com nome, ou o texto todo se não nomeia nenhuma. Um texto que só repete
 *  a lista de refeições não conta. */
export function freeMealText(item: DayMeal): string {
  const text = plainText(item);
  const at = text.search(MEAL_SPLIT);
  if (at >= 0) return text.slice(0, at).trim();
  return (item?.meal_macros?.items || []).some((r: MealRow) => r?.texto && text.includes(r.texto)) ? "" : text;
}

/** As refeições de uma sugestão, por tipo (`rows`), e o texto livre (`head`), onde entram também as
 *  de um tipo que a app não conhece. `intro`: o texto apresenta a lista (veio com ela). */
export function mealRows(from: DayMeal): { rows: MealRow[]; head: string; listed: boolean; intro: boolean; macros: MealMacros | null } {
  const list = from?.meal_macros?.items;
  const listed = Array.isArray(list) && list.length > 0;
  const named = namedMeals(plainText(from));
  const all: MealRow[] = listed ? list : named;
  const rows = all.filter((r) => MEAL_TYPE_ORDER.includes(r?.tipo));
  const unknown = all.filter((r) => r?.texto && !MEAL_TYPE_ORDER.includes(r.tipo));
  const { kept: _kept, livre, ...own } = from?.meal_macros || {};
  return {
    rows, listed,
    head: [freeMealText(from), ...unknown.map((r) => mealTextFromItems([r]))].filter(Boolean).join("\n"),
    intro: listed && named.length > 0 && !unknown.length && !livre,
    macros: !listed || !rows.length ? null : unknown.length ? { items: rows, ...NO_TOTALS } : own as MealMacros,
  };
}

const NO_TOTALS = { kcal: null, protein_g: null, carbs_g: null, fat_g: null };

/** As refeições do dia (`current`) com outras por cima (`incoming`): só se trocam as do mesmo tipo.
 *  É a regra da app (aceitar uma proposta) e da coach-chat (gravar num plano aceite).
 *  - O texto livre junta-se às refeições, nunca as apaga, e só outro texto livre o troca. Fica em
 *    `meal_suggestion`, antes das refeições; `meal_macros.livre` diz que não é a apresentação da
 *    lista, que sai com ela quando um dia novo troca todas as refeições.
 *  - Os totais ficam enquanto as refeições forem as mesmas; numa mistura não há totais.
 *  Repetir dá o mesmo: um aceite que falhou a meio acaba-se a aceitar outra vez. */
export function mergeDayMeal(current: DayMeal, incoming: DayMeal): SavedMeal {
  const as = (i: DayMeal): SavedMeal => ({ meal_suggestion: i?.meal_suggestion ?? null, meal_macros: i?.meal_macros ?? null });
  const now = mealRows(current);
  const next = mealRows(incoming);
  if (!now.rows.length && !now.head) return as(incoming?.meal_suggestion || incoming?.meal_macros ? incoming : current);
  if (!next.rows.length && !next.head) return as(current);
  const kept = now.rows.filter((r) => !next.rows.some((n) => n.tipo === r.tipo));
  const oldText = now.intro && !kept.length && next.rows.length > 1 ? "" : now.head;
  if (!kept.length && (next.head || !oldText)) return as(incoming);
  const there = (n: MealRow) => (now.listed
    ? now.rows.some((r) => r.tipo === n.tipo && r.texto === n.texto)
    : `\n${current?.meal_suggestion}\n`.includes(`\n${mealTextFromItems([n])}\n`));
  if (next.rows.every(there) && (!next.head || next.head === now.head)) return as(current);
  const items = [...kept, ...next.rows].sort((a, b) => MEAL_TYPE_ORDER.indexOf(a.tipo) - MEAL_TYPE_ORDER.indexOf(b.tipo));
  const head = next.head || oldText;
  const macros = !next.rows.length ? now.macros : !kept.length ? next.macros : { items, ...NO_TOTALS };
  const livre = !!head && !(next.head ? next.intro : now.intro);
  return {
    meal_suggestion: [head, mealTextFromItems(items)].filter(Boolean).join("\n"),
    meal_macros: macros && livre ? { ...macros, livre } : macros,
  };
}

/** Junta UMA refeição à sugestão que o dia já tem, substituindo só essa: a mesma regra de
 *  mergeDayMeal. O texto livre fica sempre, e sem nada no dia nasce uma lista com essa refeição. */
export function mergeSingleMeal(existing: DayMeal, tipo: string, texto: string): SavedMeal {
  const items = [{ tipo, texto }];
  return mergeDayMeal(existing, { meal_suggestion: mealTextFromItems(items), meal_macros: { items, ...NO_TOTALS } });
}
