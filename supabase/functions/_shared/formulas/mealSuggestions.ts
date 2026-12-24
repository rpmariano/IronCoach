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

/** O que há numa sugestão:
 *  - `rows`: as refeições, da lista (`meal_macros.items`) ou, sem ela, do texto com nomes;
 *  - `note`: o conselho do dia («Reforça hidratos ao longo do dia»). Com lista é só o que estiver em
 *    `meal_macros.note`: o texto que veio com ela é a descrição dela, e nunca se adivinha a partir
 *    dele. Sem lista nem nomes, é o texto todo. Uma refeição de um tipo desconhecido vai para aqui;
 *  - `intro`: o que um texto com nomes, sem lista, diz antes da primeira refeição. Pode ser as duas
 *    coisas: fica se sobrar alguma refeição dele e não houver conselho. */
export function mealRows(from: DayMeal): { rows: MealRow[]; note: string; intro: string; macros: MealMacros | null } {
  const { kept: _kept, note: saved, ...own } = from?.meal_macros || {};
  const listed = Array.isArray(own.items) && own.items.length > 0;
  const text = plainText(from);
  const named = listed ? [] : namedMeals(text);
  const all: MealRow[] = listed ? own.items : named;
  const rows = all.filter((r) => MEAL_TYPE_ORDER.includes(r?.tipo));
  const unknown = all.filter((r) => r?.texto && !MEAL_TYPE_ORDER.includes(r.tipo));
  const note = listed ? [saved, ...unknown.map((r) => mealTextFromItems([r]))].filter(Boolean).join("\n") : named.length ? "" : text;
  return {
    rows, note,
    intro: named.length ? text.slice(0, text.search(MEAL_SPLIT)).trim() : "",
    macros: !rows.length ? null : listed && !unknown.length ? own as MealMacros : { items: rows, ...NO_TOTALS },
  };
}

const NO_TOTALS = { kcal: null, protein_g: null, carbs_g: null, fat_g: null };

/** As refeições do dia (`current`) com outras por cima (`incoming`): só se trocam as do mesmo tipo.
 *  É a regra da app (aceitar uma proposta) e da coach-chat (gravar num plano aceite).
 *  - O conselho junta-se às refeições, nunca as apaga, e só outro conselho o troca. Fica em
 *    `meal_macros.note`, que é a única fonte dele, e também à cabeça de `meal_suggestion`, para a
 *    Carol ler tudo.
 *  - Os totais ficam enquanto as refeições forem as mesmas; numa mistura não há totais.
 *  Repetir dá o mesmo: um aceite que falhou a meio acaba-se a aceitar outra vez. */
export function mergeDayMeal(current: DayMeal, incoming: DayMeal): SavedMeal {
  const as = (i: DayMeal): SavedMeal => ({ meal_suggestion: i?.meal_suggestion ?? null, meal_macros: i?.meal_macros ?? null });
  const now = mealRows(current);
  const next = mealRows(incoming);
  if (!now.rows.length && !now.note) return as(incoming?.meal_suggestion || incoming?.meal_macros ? incoming : current);
  if (!next.rows.length && !next.note) return as(current);
  const kept = now.rows.filter((r) => !next.rows.some((n) => n.tipo === r.tipo));
  const old = now.note || (kept.length || next.rows.length === 1 ? now.intro : "");
  if (!kept.length && (next.note || !old)) return as(incoming);
  const there = (n: MealRow) => (current?.meal_macros?.items?.length
    ? now.rows.some((r) => r.tipo === n.tipo && r.texto === n.texto)
    : `\n${current?.meal_suggestion}\n`.includes(`\n${mealTextFromItems([n])}\n`));
  if (next.rows.every(there) && (!next.note || next.note === now.note)) return as(current);
  const items = [...kept, ...next.rows].sort((a, b) => MEAL_TYPE_ORDER.indexOf(a.tipo) - MEAL_TYPE_ORDER.indexOf(b.tipo));
  const note = next.note || now.note || next.intro || old;
  const macros = (!next.rows.length ? now.macros : !kept.length ? next.macros : null) || { items, ...NO_TOTALS };
  return {
    meal_suggestion: [note, mealTextFromItems(items)].filter(Boolean).join("\n"),
    meal_macros: note ? { ...macros, note } : macros,
  };
}

/** Um dia inteiro de refeições, confirmado pelo atleta, no lugar das que lá estavam. O conselho do dia fica. */
export function replaceDayMeals(current: DayMeal, incoming: DayMeal): SavedMeal {
  return mergeDayMeal({ meal_suggestion: mealRows(current).note }, incoming);
}

/** Junta UMA refeição à sugestão que o dia já tem, substituindo só essa: a mesma regra de
 *  mergeDayMeal. O conselho fica sempre, e sem nada no dia nasce uma lista com essa refeição. */
export function mergeSingleMeal(existing: DayMeal, tipo: string, texto: string): SavedMeal {
  const items = [{ tipo, texto }];
  return mergeDayMeal(existing, { meal_suggestion: mealTextFromItems(items), meal_macros: { items, ...NO_TOTALS } });
}
