// Simulação de percursos completos do plano — ver specs/plano-de-treino.md.
//
// Ao contrário dos mocks de index.test.ts, que devolvem valores fixos e
// ignoram o nome das colunas, este ficheiro monta um Supabase FALSO COM
// ESTADO: guarda as linhas, aplica os filtros a sério (eq/neq/gte/lte/in),
// e devolve o que ficou lá. É essa diferença que apanha bugs de nome de
// coluna — o bug real de `day` vs `planned_date` passava despercebido nos
// mocks rasos porque .eq() descartava o nome da coluna.
//
// Cada teste é um PERCURSO do atleta, não uma unidade isolada: propor plano
// → aceitar → juntar sugestões alimentares → substituir, pela ordem em que
// isso acontece na app.

import { assertEquals, assert, assertStringIncludes } from "jsr:@std/assert@1";
import golden from "../_shared/formulas/mealMerge.golden.json" with { type: "json" };
import { halfAcceptedError, isMealsOnlyPlan, readProposal, runProposeTrainingPlan, runSaveMealSuggestions, buildPlanContext } from "./index.ts";
import { isMealOnlyItem } from "../_shared/formulas/mealSuggestions.ts";

// ─── Supabase falso com estado ───────────────────────────────────────────
// Suporta as formas de query que o coach-chat usa, incluindo o select
// aninhado `coach_plan_items(kind)` de que replace_active_plan depende.

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

function createFakeDb(seed: Record<string, Row[]> = {}) {
  const db: Record<string, Row[]> = {
    coach_plans: [...(seed.coach_plans ?? [])],
    coach_plan_items: [...(seed.coach_plan_items ?? [])],
  };
  let counter = 0;
  const nextId = (prefix: string) => `${prefix}-${++counter}`;

  function makeQuery(table: string, op: string, payload?: Row | Row[]) {
    const filters: ((r: Row) => boolean)[] = [];
    let cols = "";
    let orderCol: string | null = null;
    let orderAsc = true;
    let limitN: number | null = null;
    let done = false;
    let result: { data: Row[]; error: null } = { data: [], error: null };

    const matching = () => db[table].filter((r) => filters.every((f) => f(r)));

    // Expande selects aninhados do tipo "coach_plan_items(kind)".
    const expand = (row: Row): Row => {
      const nested = cols.match(/(\w+)\s*\(([^)]*)\)/);
      if (!nested) return row;
      const [, childTable] = nested;
      const children = (db[childTable] ?? []).filter((c) => c.plan_id === row.id);
      return { ...row, [childTable]: children };
    };

    const exec = () => {
      if (done) return result;
      done = true;

      if (op === "insert") {
        const rows = Array.isArray(payload) ? payload : [payload as Row];
        const inserted = rows.map((r) => {
          const row = { id: r.id ?? nextId(table === "coach_plans" ? "plan" : "item"), ...r };
          db[table].push(row);
          return row;
        });
        result = { data: inserted, error: null };
        return result;
      }

      if (op === "update") {
        const hits = matching();
        for (const r of hits) Object.assign(r, payload);
        result = { data: hits, error: null };
        return result;
      }

      if (op === "delete") {
        const hits = matching();
        db[table] = db[table].filter((r) => !hits.includes(r));
        result = { data: hits, error: null };
        return result;
      }

      let rows = matching();
      if (orderCol) {
        rows = [...rows].sort((a, b) => {
          const x = a[orderCol!], y = b[orderCol!];
          if (x === y) return 0;
          return (x > y ? 1 : -1) * (orderAsc ? 1 : -1);
        });
      }
      if (limitN !== null) rows = rows.slice(0, limitN);
      result = { data: rows.map(expand), error: null };
      return result;
    };

    const api: Row = {
      select(c: string) { cols = c ?? ""; return api; },
      eq(c: string, v: unknown) { filters.push((r) => r[c] === v); return api; },
      neq(c: string, v: unknown) { filters.push((r) => r[c] !== v); return api; },
      gte(c: string, v: unknown) { filters.push((r) => r[c] >= (v as never)); return api; },
      lte(c: string, v: unknown) { filters.push((r) => r[c] <= (v as never)); return api; },
      is(c: string, v: unknown) { filters.push((r) => (r[c] ?? null) === v); return api; },
      in(c: string, vals: unknown[]) { filters.push((r) => vals.includes(r[c])); return api; },
      order(c: string, o?: { ascending?: boolean }) { orderCol = c; orderAsc = o?.ascending !== false; return api; },
      limit(n: number) { limitN = n; return api; },
      maybeSingle() { const r = exec(); return Promise.resolve({ data: r.data[0] ?? null, error: r.error }); },
      single() { const r = exec(); return Promise.resolve({ data: r.data[0] ?? null, error: r.error }); },
      // deno-lint-ignore no-explicit-any
      then(resolve: any, reject: any) { return Promise.resolve(exec()).then(resolve, reject); },
    };
    return api;
  }

  const sb = {
    from: (table: string) => ({
      select: (c: string) => makeQuery(table, "select").select(c),
      insert: (p: Row | Row[]) => makeQuery(table, "insert", p),
      update: (p: Row) => makeQuery(table, "update", p),
      delete: () => makeQuery(table, "delete"),
    }),
  };

  return { sb, db };
}

const USER = "user-1";
// Datas fixas no futuro para os planos contarem sempre como ativos, seja
// qual for o dia em que os testes correm.
const today = new Date().toISOString().slice(0, 10);
const plus = (n: number) => {
  const d = new Date(today + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const trainingPlan = (overrides: Row = {}) => ({
  period_start: today,
  period_end: plus(6),
  summary: "4 treinos, base aeróbica",
  items: [
    { planned_date: today, kind: "corrida", training_type: "continuo", target_distance_km: 8 },
    { planned_date: plus(2), kind: "ginasio", categories: ["Pernas"] },
    { planned_date: plus(5), kind: "corrida", training_type: "longo", target_distance_km: 18 },
  ],
  ...overrides,
});

// Aceitar uma proposta, espelhando respondToPlan (src/store/index.js): é na
// aceitação — e só nela — que um plano marcado para substituir outro o
// substitui de facto.
function accept(db: Record<string, Row[]>, planId: string) {
  const p = db.coach_plans.find((x) => x.id === planId);
  if (!p) return;
  if (p.supersedes_plan_id) {
    const old = db.coach_plans.find((x) => x.id === p.supersedes_plan_id);
    if (old) {
      old.summary = p.summary || old.summary;
      if (p.period_start < old.period_start) old.period_start = p.period_start;
      if (p.period_end > old.period_end) old.period_end = p.period_end;
      // remove antigos no intervalo substituído
      db.coach_plan_items = db.coach_plan_items.filter(
        (i) => !(i.plan_id === old.id && i.planned_date >= p.period_start && i.planned_date <= p.period_end),
      );
      // reatribui novos itens ao plano antigo
      db.coach_plan_items.forEach((i) => {
        if (i.plan_id === p.id) i.plan_id = old.id;
      });
      // apaga o registo temporário da proposta
      db.coach_plans = db.coach_plans.filter((x) => x.id !== p.id);
      return;
    }
  }
  p.status = "aceite";
  p.accepted_at = new Date().toISOString();
}

// Recusar uma proposta — nunca toca no plano que ela pretendia substituir.
function refuse(db: Record<string, Row[]>, planId: string) {
  const p = db.coach_plans.find((x) => x.id === planId);
  if (p) p.status = "recusado";
}

// ─── PERCURSO A: propor → aceitar → juntar refeições dentro do período ───

Deno.test("PERCURSO A: sugestões alimentares dentro do plano aceite entram nos dias já existentes", async () => {
  const { sb, db } = createFakeDb();

  await runProposeTrainingPlan(sb, USER, trainingPlan());
  assertEquals(db.coach_plans.length, 1);
  assertEquals(db.coach_plans[0].status, "proposto");
  accept(db, db.coach_plans[0].id);

  // O atleta pede sugestões para dois dias que JÁ têm treino — dias inteiros,
  // por isso só depois do sim dele (athlete_confirmed).
  const res = await runSaveMealSuggestions(sb, USER, {
    athlete_confirmed: true,
    suggestions: [
      { date: today, meal: "Aveia ao pequeno-almoço, frango ao almoço." },
      { date: plus(2), meal: "Reforça hidratos ao jantar." },
    ],
  });

  assert(res.includes("Gravado"), `esperava sucesso, veio: ${res}`);
  // Não pode criar um plano novo — os dias já existem no plano ativo.
  assertEquals(db.coach_plans.length, 1);
  // Nem itens novos: as sugestões colam-se aos itens de treino existentes.
  assertEquals(db.coach_plan_items.length, 3);

  const d0 = db.coach_plan_items.find((i) => i.planned_date === today);
  assertEquals(d0!.kind, "corrida");
  assertEquals(d0!.meal_suggestion, "Aveia ao pequeno-almoço, frango ao almoço.");
});

Deno.test("PERCURSO A2: sugestão num dia SEM treino dentro do período cria item 'só refeições', não um descanso", async () => {
  const { sb, db } = createFakeDb();
  await runProposeTrainingPlan(sb, USER, trainingPlan());
  accept(db, db.coach_plans[0].id);

  // plus(1) não tem treino nenhum no plano.
  await runSaveMealSuggestions(sb, USER, {
    athlete_confirmed: true,
    suggestions: [{ date: plus(1), meal: "Dia leve — proteína ao jantar." }],
  });

  assertEquals(db.coach_plans.length, 1);
  assertEquals(db.coach_plan_items.length, 4);
  const novo = db.coach_plan_items.find((i) => i.planned_date === plus(1));
  assertEquals(novo!.kind, "descanso");
  assert(isMealOnlyItem(novo), "o dia só com refeições leva a marca — nunca aparece como descanso planeado");
  assertEquals(novo!.plan_id, db.coach_plans[0].id);
  assertEquals(novo!.user_id, USER);
});

// ─── PERCURSO B: refeições primeiro, treino depois ───────────────────────

Deno.test("PERCURSO B: sem plano ativo, as sugestões criam o seu próprio plano proposto", async () => {
  const { sb, db } = createFakeDb();

  const res = await runSaveMealSuggestions(sb, USER, {
    suggestions: [
      { date: plus(1), meal: "Ovos e tosta." },
      { date: plus(3), meal: "Massa com atum." },
    ],
  });

  assert(res.includes("PROPOSTO"), res);
  assertEquals(db.coach_plans.length, 1);
  assertEquals(db.coach_plans[0].status, "proposto");
  assertEquals(db.coach_plans[0].summary, "Sugestões alimentares do Coach");
  assertEquals(db.coach_plans[0].period_start, plus(1));
  assertEquals(db.coach_plans[0].period_end, plus(3));
  assertEquals(db.coach_plan_items.length, 2);
  assert(db.coach_plan_items.every((i) => isMealOnlyItem(i)));
});

Deno.test("PERCURSO B2: plano de refeições aceite e plano de treino coexistem", async () => {
  const { sb, db } = createFakeDb();

  // Sem plano, só mais de um dia cria um plano de refeições.
  await runSaveMealSuggestions(sb, USER, {
    suggestions: [{ date: plus(1), meal: "Ovos e tosta." }, { date: plus(3), meal: "Massa com atum." }],
  });
  accept(db, db.coach_plans[0].id);

  await runProposeTrainingPlan(sb, USER, trainingPlan());
  accept(db, db.coach_plans[1].id);

  assertEquals(db.coach_plans.length, 2);
  assert(db.coach_plans.every((p) => p.status === "aceite"));
  // 2 itens de refeição + 3 de treino
  assertEquals(db.coach_plan_items.length, 5);
});

// ─── PERCURSO C: substituir o plano ativo ────────────────────────────────

Deno.test("PERCURSO C: replace_active_plan recusa o plano de treino e poupa o de refeições", async () => {
  const { sb, db } = createFakeDb();

  // Plano de refeições aceite
  await runSaveMealSuggestions(sb, USER, { suggestions: [{ date: plus(1), meal: "Ovos." }, { date: plus(3), meal: "Arroz." }] });
  const mealPlanId = db.coach_plans[0].id;
  accept(db, mealPlanId);

  // Plano de treino aceite
  await runProposeTrainingPlan(sb, USER, trainingPlan());
  const oldTrainingId = db.coach_plans[1].id;
  accept(db, oldTrainingId);

  // O atleta confirma que quer substituir o plano de treino.
  await runProposeTrainingPlan(sb, USER, {
    ...trainingPlan({ summary: "Plano novo" }),
    replace_active_plan: true,
  });
  const novoId = db.coach_plans[2].id;

  // Enquanto a proposta não for aceite, o plano antigo continua de pé.
  assertEquals(db.coach_plans.find((p) => p.id === oldTrainingId)!.status, "aceite");
  assertEquals(db.coach_plans[2].supersedes_plan_id, oldTrainingId);

  accept(db, novoId);

  const meal = db.coach_plans.find((p) => p.id === mealPlanId)!;
  const training = db.coach_plans.find((p) => p.id === oldTrainingId)!;

  assertEquals(training.status, "aceite", "ao aceitar, o plano de treino mantém-se como o plano ativo atualizado");
  assertEquals(training.summary, "Plano novo", "o resumo do plano ativo foi atualizado");
  assertEquals(meal.status, "aceite", "o plano de refeições não devia ser tocado");
  assertEquals(db.coach_plans.length, 2, "a proposta temporária foi incorporada e removida");
});

Deno.test("PERCURSO C2: sem replace_active_plan, o plano ativo fica intacto", async () => {
  const { sb, db } = createFakeDb();
  await runProposeTrainingPlan(sb, USER, trainingPlan());
  const firstId = db.coach_plans[0].id;
  accept(db, firstId);

  await runProposeTrainingPlan(sb, USER, trainingPlan({ summary: "Outro" }));

  assertEquals(db.coach_plans.find((p) => p.id === firstId)!.status, "aceite");
  assertEquals(db.coach_plans.length, 2);
});

// ─── PERCURSO D: sugestões a cavalo do período do plano ──────────────────

Deno.test("PERCURSO D: sugestões dentro e fora do plano — dentro colam, UM dia de fora fica na conversa", async () => {
  const { sb, db } = createFakeDb();
  await runProposeTrainingPlan(sb, USER, trainingPlan()); // today..plus(6)
  accept(db, db.coach_plans[0].id);

  const res = await runSaveMealSuggestions(sb, USER, {
    athlete_confirmed: true,
    suggestions: [
      { date: plus(2), meal: "Dentro do plano." },
      { date: plus(10), meal: "Fora do plano." },
    ],
  });

  assertEquals(db.coach_plans.length, 1, "um só dia sem plano não cria plano nenhum");
  assert(res.includes(`NÃO GRAVADO para ${plus(10)}`), res);

  // O de dentro colou-se ao item de ginásio que já lá estava.
  const dentro = db.coach_plan_items.find((i) => i.planned_date === plus(2) && i.plan_id === db.coach_plans[0].id);
  assertEquals(dentro!.kind, "ginasio");
  assertEquals(dentro!.meal_suggestion, "Dentro do plano.");
});

// ─── PERCURSO E: repetir a sugestão para o mesmo dia ─────────────────────

Deno.test("PERCURSO E: pedir sugestão duas vezes para o mesmo dia substitui, não duplica", async () => {
  const { sb, db } = createFakeDb();
  await runProposeTrainingPlan(sb, USER, trainingPlan());
  accept(db, db.coach_plans[0].id);

  await runSaveMealSuggestions(sb, USER, { athlete_confirmed: true, suggestions: [{ date: plus(2), meal: "Primeira versão." }] });
  await runSaveMealSuggestions(sb, USER, { athlete_confirmed: true, suggestions: [{ date: plus(2), meal: "Segunda versão." }] });

  const doDia = db.coach_plan_items.filter((i) => i.planned_date === plus(2));
  assertEquals(doDia.length, 1, "não pode duplicar o item do dia");
  assertEquals(doDia[0].meal_suggestion, "Segunda versão.");
});

Deno.test("PERCURSO E2: repetir num dia SEM treino também não duplica o item de descanso", async () => {
  const { sb, db } = createFakeDb();
  await runProposeTrainingPlan(sb, USER, trainingPlan());
  accept(db, db.coach_plans[0].id);

  await runSaveMealSuggestions(sb, USER, { athlete_confirmed: true, suggestions: [{ date: plus(1), meal: "Primeira." }] });
  await runSaveMealSuggestions(sb, USER, { athlete_confirmed: true, suggestions: [{ date: plus(1), meal: "Segunda." }] });

  const doDia = db.coach_plan_items.filter((i) => i.planned_date === plus(1));
  assertEquals(doDia.length, 1, "não pode duplicar o dia de descanso");
  assertEquals(doDia[0].meal_suggestion, "Segunda.");
});

Deno.test("PERCURSO E3: repetir sem meal_items preserva os macros já gravados (não apaga com null)", async () => {
  const { sb, db } = createFakeDb();
  await runProposeTrainingPlan(sb, USER, trainingPlan());
  accept(db, db.coach_plans[0].id);

  // meal_items/meal_estimated_* são OPCIONAIS em cada chamada, ao contrário
  // de `meal` (sempre obrigatório) — bug real 2026-09-05: uma chamada
  // seguinte sem meal_items sobrescrevia meal_macros com null mesmo sem
  // intenção nenhuma de apagar a estimativa.
  await runSaveMealSuggestions(sb, USER, {
    athlete_confirmed: true,
    suggestions: [{
      date: plus(2),
      meal: "Frango com arroz e brócolos.",
      meal_items: [
        { meal_type: "almoco", description: "150g de carne de aves cozida com 100g de vegetais." },
        { meal_type: "jantar", description: "150g de peixe grelhado com 100g de arroz." },
      ],
      meal_estimated_kcal: 1800,
      meal_estimated_protein_g: 140,
      meal_estimated_carbs_g: 180,
      meal_estimated_fat_g: 50,
    }],
  });

  const before = db.coach_plan_items.find((i) => i.planned_date === plus(2));
  assert(before!.meal_macros, "esperava meal_macros gravado na primeira chamada");
  assertEquals(before!.meal_macros.kcal, 1800);

  // Pedido seguinte só para afinar o texto — não traz meal_items.
  await runSaveMealSuggestions(sb, USER, {
    athlete_confirmed: true,
    suggestions: [{ date: plus(2), meal: "Só ajusta o tempero, mantém o resto." }],
  });

  const after = db.coach_plan_items.find((i) => i.planned_date === plus(2));
  assertEquals(after!.meal_suggestion, "Só ajusta o tempero, mantém o resto.\nAlmoço: 150g de carne de aves cozida com 100g de vegetais.\nJantar: 150g de peixe grelhado com 100g de arroz.");
  assertEquals(after!.meal_macros, { ...before!.meal_macros, note: "Só ajusta o tempero, mantém o resto." }, "meal_macros não pode ser apagado por uma chamada sem meal_items");
});

// ─── PERCURSO F: o contexto que o Coach vê a seguir ──────────────────────

Deno.test("PERCURSO F: depois de aceitar, o contexto do Coach mostra o plano como ATIVO, não pendente", async () => {
  const { sb, db } = createFakeDb();
  await runProposeTrainingPlan(sb, USER, trainingPlan());
  const planId = db.coach_plans[0].id;

  // Antes de aceitar: os itens são de um plano proposto.
  const pendentes = db.coach_plan_items.filter((i) => i.plan_id === planId);
  const ctxAntes = buildPlanContext(pendentes, [], today);
  assert(ctxAntes!.includes("PLANO PROPOSTO"), ctxAntes ?? "sem contexto");

  accept(db, planId);
  const ativos = db.coach_plan_items.filter((i) => i.plan_id === planId);
  const ctxDepois = buildPlanContext([], ativos, today);
  assert(ctxDepois!.includes("PLANO ACEITE EM CURSO"), ctxDepois ?? "sem contexto");
  // A sugestão alimentar aparece ao lado do treino, para o Coach não a repetir.
  assert(!ctxDepois!.includes("sugestão alimentar"), "ainda não há sugestões nenhumas");
});

Deno.test("PERCURSO F2: a sugestão alimentar aparece no contexto do plano ativo", async () => {
  const { sb, db } = createFakeDb();
  await runProposeTrainingPlan(sb, USER, trainingPlan());
  accept(db, db.coach_plans[0].id);
  await runSaveMealSuggestions(sb, USER, { athlete_confirmed: true, suggestions: [{ date: today, meal: "Aveia e banana." }] });

  const ativos = db.coach_plan_items.filter((i) => i.plan_id === db.coach_plans[0].id);
  const ctx = buildPlanContext([], ativos, today);
  assert(ctx!.includes("Aveia e banana."), `a sugestão devia estar no contexto: ${ctx}`);
});

// ─── PERCURSO G: validações ──────────────────────────────────────────────

Deno.test("PERCURSO G: uma sugestão sem data ou sem texto é ignorada, não rebenta", async () => {
  const { sb, db } = createFakeDb();
  await runProposeTrainingPlan(sb, USER, trainingPlan());
  accept(db, db.coach_plans[0].id);

  const res = await runSaveMealSuggestions(sb, USER, {
    athlete_confirmed: true,
    suggestions: [
      { date: plus(2), meal: "Válida." },
      { date: plus(3) },              // sem meal
      { meal: "Sem data." },          // sem date
    ],
  });

  assert(res.includes("Gravado"), res);
  assertEquals(db.coach_plan_items.filter((i) => i.meal_suggestion).length, 1);
});

Deno.test("PERCURSO G2: um plano proposto NÃO recebe sugestões — só o aceite conta", async () => {
  const { sb, db } = createFakeDb();
  // Proposto, nunca aceite.
  await runProposeTrainingPlan(sb, USER, trainingPlan());

  await runSaveMealSuggestions(sb, USER, {
    suggestions: [{ date: plus(2), meal: "Sugestão." }],
  });

  // Não há plano ACEITE: a sugestão nunca se cola ao proposto (que o atleta
  // ainda pode recusar), e um só dia fica na conversa — não cria plano.
  assertEquals(db.coach_plans.length, 1);
  const doTreino = db.coach_plan_items.filter((i) => i.plan_id === db.coach_plans[0].id);
  assert(doTreino.every((i) => !i.meal_suggestion), "o plano proposto não devia ser tocado");
});

// ─── PERCURSO H: dois planos aceites ao mesmo tempo ──────────────────────
// runSaveMealSuggestions escolhe UM plano ativo (.limit(1), ordenado por
// period_start desc). Desde que aceitar passou a viver no chat e vários
// planos podem coexistir (treino + refeições), essa escolha pode cair no
// plano errado. Estes testes verificam se isso acontece.

Deno.test("PERCURSO H: sugestão para um dia do plano de TREINO quando há um plano de refeições mais recente", async () => {
  const { sb, db } = createFakeDb();

  // Plano de TREINO aceite: today..plus(6)
  await runProposeTrainingPlan(sb, USER, trainingPlan());
  const treinoId = db.coach_plans[0].id;
  accept(db, treinoId);

  // Plano de REFEIÇÕES aceite, a começar DEPOIS: plus(10)..plus(11)
  await runSaveMealSuggestions(sb, USER, { suggestions: [{ date: plus(10), meal: "Fora." }, { date: plus(11), meal: "Fora 2." }] });
  const refeicoesId = db.coach_plans[1].id;
  accept(db, refeicoesId);

  const planosAntes = db.coach_plans.length;

  // Agora uma sugestão para um dia que está DENTRO do plano de treino.
  await runSaveMealSuggestions(sb, USER, { athlete_confirmed: true, suggestions: [{ date: plus(2), meal: "Dia de pernas." }] });

  const itemDoDia = db.coach_plan_items.filter((i) => i.planned_date === plus(2));
  assertEquals(itemDoDia.length, 1, "não devia criar um item paralelo para um dia que já existe no plano de treino");
  assertEquals(itemDoDia[0].plan_id, treinoId, "a sugestão devia colar-se ao item do plano de TREINO");
  assertEquals(itemDoDia[0].kind, "ginasio", "devia manter o treino de ginásio que lá estava");
  assertEquals(db.coach_plans.length, planosAntes, "não devia criar um plano novo");
});

Deno.test("PERCURSO H2: dia coberto por DOIS planos aceites sobrepostos não gera item duplicado", async () => {
  const { sb, db } = createFakeDb();

  // Dois planos de TREINO aceites, com períodos sobrepostos — plus(3) cai
  // dentro dos dois.
  await runProposeTrainingPlan(sb, USER, trainingPlan()); // today..plus(6)
  accept(db, db.coach_plans[0].id);

  await runProposeTrainingPlan(sb, USER, {
    period_start: plus(3),
    period_end: plus(9),
    summary: "Segundo bloco",
    items: [{ planned_date: plus(8), kind: "corrida", training_type: "continuo", target_distance_km: 5 }],
  });
  accept(db, db.coach_plans[1].id);

  await runSaveMealSuggestions(sb, USER, { athlete_confirmed: true, suggestions: [{ date: plus(3), meal: "Sugestão." }] });
  await runSaveMealSuggestions(sb, USER, { athlete_confirmed: true, suggestions: [{ date: plus(3), meal: "Corrigida." }] });

  const doDia = db.coach_plan_items.filter((i) => i.planned_date === plus(3));
  assertEquals(doDia.length, 1, `um dia não pode ter dois itens: ${JSON.stringify(doDia)}`);
  assertEquals(doDia[0].meal_suggestion, "Corrigida.");
});

// ─── PERCURSO I: recusar a proposta de substituição ──────────────────────

Deno.test("PERCURSO I: recusar a substituição não pode deixar o atleta sem plano nenhum", async () => {
  const { sb, db } = createFakeDb();

  await runProposeTrainingPlan(sb, USER, trainingPlan());
  const antigoId = db.coach_plans[0].id;
  accept(db, antigoId);

  // O atleta confirma que quer substituir, o Coach propõe o novo...
  await runProposeTrainingPlan(sb, USER, {
    ...trainingPlan({ summary: "Plano novo" }),
    replace_active_plan: true,
  });
  const novoId = db.coach_plans[1].id;

  // ...mas ao ver a proposta, muda de ideias e RECUSA.
  refuse(db, novoId);

  const ativos = db.coach_plans.filter((p) => p.status === "aceite");
  assertEquals(
    ativos.length,
    1,
    "recusar a proposta nova devia deixar o plano antigo de pé — senão o atleta fica sem plano nenhum",
  );
  assertEquals(ativos[0].id, antigoId);
});

Deno.test("PERCURSO I2: aceitar a substituição deixa exatamente um plano de treino ativo", async () => {
  const { sb, db } = createFakeDb();

  await runProposeTrainingPlan(sb, USER, trainingPlan());
  const antigoId = db.coach_plans[0].id;
  accept(db, antigoId);

  await runProposeTrainingPlan(sb, USER, {
    ...trainingPlan({ summary: "Plano novo" }),
    replace_active_plan: true,
  });
  accept(db, db.coach_plans[1].id);

  const ativos = db.coach_plans.filter((p) => p.status === "aceite");
  assertEquals(ativos.length, 1, "não podem ficar dois planos de treino ativos");
  assertEquals(ativos[0].summary, "Plano novo");
});

// ─── PERCURSO J: as regras das refeições (decididas a 2026-09-23) ────────

Deno.test("PERCURSO J1: dia inteiro dentro do plano SEM o sim do atleta não grava nada", async () => {
  const { sb, db } = createFakeDb();
  await runProposeTrainingPlan(sb, USER, trainingPlan());
  accept(db, db.coach_plans[0].id);

  const res = await runSaveMealSuggestions(sb, USER, {
    suggestions: [{ date: plus(2), meal: "Dia inteiro." }, { date: plus(1), meal: "Outro dia inteiro." }],
  });

  assert(res.startsWith("NÃO GRAVADO"), res);
  assert(db.coach_plan_items.every((i) => !i.meal_suggestion), "nada pode ter ficado gravado");
  assertEquals(db.coach_plan_items.length, 3, "nem itens novos");
});

Deno.test("PERCURSO J2: UMA refeição dentro do plano grava logo e substitui só essa refeição", async () => {
  const { sb, db } = createFakeDb();
  await runProposeTrainingPlan(sb, USER, trainingPlan());
  accept(db, db.coach_plans[0].id);

  await runSaveMealSuggestions(sb, USER, {
    athlete_confirmed: true,
    suggestions: [{
      date: plus(2),
      meal: "Almoço: peixe. Jantar: frango.",
      meal_items: [
        { meal_type: "almoco", description: "150g de peixe com arroz." },
        { meal_type: "jantar", description: "150g de frango com legumes." },
      ],
      meal_estimated_kcal: 1500, meal_estimated_protein_g: 110, meal_estimated_carbs_g: 150, meal_estimated_fat_g: 45,
    }],
  });

  // Sem confirmação: é só o jantar.
  const res = await runSaveMealSuggestions(sb, USER, {
    suggestions: [{ date: plus(2), meal_type: "jantar", meal: "Omelete de 3 ovos com salada." }],
  });

  assert(res.includes("Gravado"), res);
  const dia = db.coach_plan_items.find((i) => i.planned_date === plus(2))!;
  const porTipo = Object.fromEntries(dia.meal_macros.items.map((r: Row) => [r.tipo, r.texto]));
  assertEquals(porTipo.almoco, "150g de peixe com arroz.", "o almoço fica como estava");
  assertEquals(porTipo.jantar, "Omelete de 3 ovos com salada.", "só o jantar muda");
  assertEquals(dia.meal_macros.kcal, null, "os totais deixam de bater certo com a lista — não se mostram");
  assertEquals(dia.meal_suggestion, "Almoço: 150g de peixe com arroz.\nJantar: Omelete de 3 ovos com salada.", "o texto que a Carol lê acompanha a lista");
});

Deno.test("PERCURSO J3: UMA refeição num dia do plano sem nada marcado cria o dia 'só refeições'", async () => {
  const { sb, db } = createFakeDb();
  await runProposeTrainingPlan(sb, USER, trainingPlan());
  accept(db, db.coach_plans[0].id);

  await runSaveMealSuggestions(sb, USER, { suggestions: [{ date: plus(1), meal_type: "jantar", meal: "Sopa e peixe." }] });

  const dia = db.coach_plan_items.find((i) => i.planned_date === plus(1))!;
  assert(isMealOnlyItem(dia));
  assertEquals(dia.meal_macros.items, [{ tipo: "jantar", texto: "Sopa e peixe." }]);
});

Deno.test("PERCURSO J4: sem plano, uma refeição ou um só dia não cria plano nenhum", async () => {
  const { sb, db } = createFakeDb();
  const r1 = await runSaveMealSuggestions(sb, USER, { suggestions: [{ date: plus(1), meal_type: "jantar", meal: "Massa." }] });
  const r2 = await runSaveMealSuggestions(sb, USER, { suggestions: [{ date: plus(1), meal: "Dia inteiro." }] });
  assert(r1.includes("NÃO GRAVADO") && r2.includes("NÃO GRAVADO"), `${r1} | ${r2}`);
  assertEquals(db.coach_plans.length, 0);
  assertEquals(db.coach_plan_items.length, 0);
});

Deno.test("PERCURSO J5: sem plano, mais de um dia cria um plano PROPOSTO só de refeições", async () => {
  const { sb, db } = createFakeDb();
  const res = await runSaveMealSuggestions(sb, USER, {
    suggestions: [{ date: plus(1), meal: "Dia 1." }, { date: plus(2), meal: "Dia 2." }, { date: plus(3), meal: "Dia 3." }],
  });
  assert(res.includes("PROPOSTO"), res);
  assertEquals(db.coach_plans.length, 1);
  assertEquals(db.coach_plans[0].status, "proposto");
  assertEquals(db.coach_plan_items.length, 3);
  assert(db.coach_plan_items.every((i) => isMealOnlyItem(i)));
});

/** Um plano aceite em que o dia plus(2) já tem `meal`. */
async function comDia(meal: Row) {
  const { sb, db } = createFakeDb();
  await runProposeTrainingPlan(sb, USER, trainingPlan());
  accept(db, db.coach_plans[0].id);
  const dia = db.coach_plan_items.find((i) => i.planned_date === plus(2))!;
  Object.assign(dia, structuredClone(meal));
  const grava = (...suggestions: Row[]) => runSaveMealSuggestions(sb, USER, { athlete_confirmed: true, suggestions: suggestions.map((s) => ({ date: plus(2), ...s })) });
  const vejo = () => { const d = db.coach_plan_items.find((i) => i.planned_date === plus(2))!; return { meal_suggestion: d.meal_suggestion, meal_macros: d.meal_macros }; };
  return { db, grava, vejo };
}
const DOIS = { meal_suggestion: "Almoço: arroz\nJantar: massa", meal_macros: { items: [{ tipo: "almoco", texto: "arroz" }, { tipo: "jantar", texto: "massa" }], kcal: 1900, protein_g: 120, carbs_g: 200, fat_g: 60 } };

for (const c of golden.cases.filter((x) => x.carol)) {
  Deno.test(`PERCURSO J6: a coach-chat grava o mesmo que a app — ${c.name}`, async () => {
    const { grava, vejo } = await comDia(c.current);
    // `meal_items`: a lista que a Carol manda, quando não é a que fica gravada.
    const { items, ...totais } = c.incoming.meal_macros ?? { items: c.meal_items ?? [] };
    await grava(c.carol === "uma" ? { meal_type: items[0].tipo, meal: items[0].texto } : {
      meal: c.incoming.meal_suggestion,
      ...(c.carol === "dia" ? { meal_items: items.map((r) => ({ meal_type: r.tipo, description: r.texto })), ...Object.fromEntries(Object.entries(totais).map(([k, v]) => [`meal_estimated_${k}`, v])) } : {}),
    });
    assertEquals(vejo(), c.expected);
  });
}

Deno.test("PERCURSO J7: o resultado diz se as refeições se mantiveram", async () => {
  const a = await comDia(DOIS);
  const res = await a.grava({ meal: "Reforça hidratos." });
  assert(res.includes(`(${plus(2)}: Almoço, Jantar), que não mudaram. Não digas que o dia foi substituído.`), res);
  // Ao contrário: as refeições mudam, e o conselho fica.
  assertStringIncludes(await a.grava({ meal: "Almoço: sopa." }), `o conselho que já lá estava ficou (${plus(2)}).`);
  // Sem refeições por baixo, ou com nomes, não há nada a manter.
  for (const [antes, meal] of [[{ meal_suggestion: "Bebe água.", meal_macros: null }, "Reforça hidratos."], [DOIS, "Almoço: sopa."]] as [Row, string][]) {
    const b = await comDia(antes);
    const r = await b.grava({ meal });
    assert(!r.includes("não mudaram") && !r.includes("conselho que já"), r);
  }
  // Se o conselho sair, diz-se. Um dia em prosa sem lista que sirva fica no lugar dele.
  const c = await comDia({ meal_suggestion: "Bebe água.", meal_macros: null });
  assertStringIncludes(await c.grava({ meal: "Peixe e sopa.", meal_items: [{ meal_type: "almoco", description: "" }] }), `O conselho que já lá estava saiu (${plus(2)}).`);
  // Um conselho e um jantar no mesmo pedido, nas duas ordens: o jantar mudou, e só o almoço ficou.
  for (const pedido of [[{ meal: "Reforça hidratos." }, { meal_type: "jantar", meal: "peixe" }], [{ meal_type: "jantar", meal: "peixe" }, { meal: "Reforça hidratos." }]]) {
    const d = await comDia(DOIS);
    const r = await d.grava(...pedido);
    assert(r.includes(`Só a refeição pedida (Jantar de ${plus(2)})`) && r.includes(`(${plus(2)}: Almoço), que não mudaram`), r);
    assertEquals(d.vejo().meal_suggestion, "Reforça hidratos.\nAlmoço: arroz\nJantar: peixe");
  }
  // Um dia novo e um conselho: nada do que lá estava ficou.
  const f = await comDia(DOIS);
  const r = await f.grava({ meal: "Almoço: sopa. Jantar: peixe." }, { meal: "Reforça hidratos." }, { meal_type: "ceia", meal: "chá" });
  assert(!r.includes("não mudaram") && !r.includes("ficaram como estavam"), r);
});

Deno.test("PERCURSO J8: um dia inteiro com nomes substitui o dia, e tira a refeição que não traz", async () => {
  const a = await comDia(DOIS);
  await a.grava({ meal: "Almoço: sopa." });
  assertEquals(a.vejo(), { meal_suggestion: "Almoço: sopa.", meal_macros: null }, "a lista antiga não pode ficar: a app mostrava-a em vez desta");
  // Nomeadas só na lista, com totais que não servem: fica a lista sem eles. O jantar troca, e a sopa sai.
  const b = await comDia(DOIS);
  await b.grava({ meal: "Peixe ao almoço e sopa ao jantar.", meal_items: [{ meal_type: "almoco", description: "peixe" }, { meal_type: "jantar", description: "sopa" }] });
  const lista = { items: [{ tipo: "almoco", texto: "peixe" }, { tipo: "jantar", texto: "sopa" }], kcal: null, protein_g: null, carbs_g: null, fat_g: null };
  assertEquals(b.vejo(), { meal_suggestion: "Peixe ao almoço e sopa ao jantar.", meal_macros: lista });
  await b.grava({ meal_type: "jantar", meal: "bife" });
  assertEquals(b.vejo().meal_suggestion, "Almoço: peixe\nJantar: bife");
  // Uma refeição sem descrição, ou um texto que nomeia mais do que a lista: a lista escondia-a, e não se grava.
  for (const s of [
    { meal: "Peixe ao almoço e sopa ao jantar.", meal_items: [{ meal_type: "almoco", description: "peixe" }, { meal_type: "jantar", description: "" }] },
    { meal: "Peixe ao almoço e sopa ao jantar.", meal_items: [{ meal_type: "almoco", description: "peixe" }] },
    { meal: "Almoço: peixe. Lanche: fruta. Jantar: sopa.", meal_items: [{ meal_type: "almoco", description: "peixe" }, { meal_type: "jantar", description: "sopa" }] },
  ]) {
    const c = await comDia(DOIS);
    await c.grava(s);
    assertEquals(c.vejo(), { meal_suggestion: s.meal, meal_macros: null });
  }
  // Um tipo que a app não conhece passa para o conselho.
  const e = await comDia(DOIS);
  await e.grava({ meal: "Ovos a meio da manhã, peixe ao almoço e sopa ao jantar.", meal_items: [{ meal_type: "brunch", description: "ovos" }, { meal_type: "almoco", description: "peixe" }, { meal_type: "jantar", description: "sopa" }] });
  assertEquals(e.vejo().meal_macros, { ...lista, note: "brunch: ovos" });
});

Deno.test("PERCURSO J9: dois pedidos para o mesmo dia ficam os dois", async () => {
  const a = await comDia(DOIS);
  await a.grava({ meal_type: "almoco", meal: "sopa" }, { meal_type: "jantar", meal: "peixe" }, { meal: "Bebe água." });
  assertEquals(a.vejo().meal_suggestion, "Bebe água.\nAlmoço: sopa\nJantar: peixe");
  // Num dia do plano sem nada marcado nasce um item, e não dois.
  await a.grava({ date: plus(1), meal_type: "almoco", meal: "sopa" }, { date: plus(1), meal_type: "jantar", meal: "peixe" });
  const novos = a.db.coach_plan_items.filter((i) => i.planned_date === plus(1));
  assertEquals(novos.map((i) => i.meal_suggestion), ["Almoço: sopa\nJantar: peixe"]);
  // Fora de um plano também.
  const { sb, db } = createFakeDb();
  await runSaveMealSuggestions(sb, USER, { suggestions: [
    { date: plus(1), meal_type: "almoco", meal: "sopa" }, { date: plus(1), meal_type: "jantar", meal: "peixe" }, { date: plus(2), meal: "Bebe água." }, { date: plus(2), meal_type: "ceia", meal: "chá" },
  ] });
  assertEquals(db.coach_plan_items.map((i) => [i.planned_date, i.meal_suggestion]), [[plus(1), "Almoço: sopa\nJantar: peixe"], [plus(2), "Bebe água.\nCeia: chá"]]);
});

// ─── PERCURSO K: a Carol e uma proposta aceite a meio ────────────────────
// Um aceite que falha a meio deixa a proposta 'proposto' com accepted_at: o
// plano antigo já perdeu treinos, e os novos ainda estão nela (answerPlan, em
// src/store/index.js). Recusá-la deixava o atleta sem uns e sem os outros.

const half = (o: Row = {}): Row => ({
  id: "meio", user_id: USER, status: "proposto", accepted_at: `${today}T09:00:00Z`,
  period_start: today, period_end: plus(6), race_id: null, ...o,
});
const run = (id: string, plan_id: string, n = 1, o: Row = {}): Row => ({
  id, plan_id, user_id: USER, planned_date: plus(n), kind: "corrida", status: "pendente", ...o,
});
const HALF_ERROR = halfAcceptedError({ period_start: today, period_end: plus(6) });

Deno.test("PERCURSO K1: com uma proposta aceite a meio, a Carol não propõe outra, e nada muda na base", async () => {
  for (const [nome, seed, args, part] of [
    ["treino", [run("i1", "meio")], trainingPlan(), null],
    ["a substituir o plano ativo", [run("i1", "meio")], trainingPlan({ replace_active_plan: true }), null],
    // Os treinos já passaram para o plano: a proposta está vazia, e falta apagá-la.
    ["já sem treinos", [], trainingPlan(), null],
    ["só de refeições", [run("i1", "meio", 1, { kind: "descanso", categories: ["so-refeicoes"] })], trainingPlan(), null],
    // A parte seguinte de um plano partido também espera.
    ["numa parte", [run("i1", "meio")], trainingPlan({ period_start: plus(7), period_end: plus(13), items: [
      { planned_date: plus(8), kind: "corrida", training_type: "continuo", target_distance_km: 8 },
    ] }), { from: plus(7), to: plus(13), part: 2, of: 2, until: plus(13) }],
  ] as [string, Row[], Row, Row | null][]) {
    // Outra por decidir, ao lado: também não se recusa por causa de um plano que não chegou a haver.
    const outra = half({ id: "outra", accepted_at: null });
    const { sb, db } = createFakeDb({ coach_plans: [half(), outra], coach_plan_items: [...seed, run("i2", "outra", 2)] });
    const antes = structuredClone(db);
    // deno-lint-ignore no-explicit-any
    assertEquals(await runProposeTrainingPlan(sb, USER, args, null, part as any), HALF_ERROR, nome);
    assertEquals(db, antes, nome);
  }
});

Deno.test("PERCURSO K2: depois de acabar de a aceitar, a Carol já pode propor", async () => {
  const { sb, db } = createFakeDb({ coach_plans: [half()], coach_plan_items: [run("i1", "meio")] });
  assertEquals(await runProposeTrainingPlan(sb, USER, trainingPlan()), HALF_ERROR);
  db.coach_plans[0].status = "aceite";
  assert((await runProposeTrainingPlan(sb, USER, trainingPlan())).startsWith("Plano criado"));
  assertEquals(db.coach_plans.map((p) => p.status), ["aceite", "proposto"]);
});

/** O aceite de `id` muda a proposta mesmo antes de a Carol a recusar: depois de ela a ter lido. */
function changeBeforeRefusal(sb: Row, db: Record<string, Row[]>, id: string, change: Row) {
  const from = sb.from;
  sb.from = (table: string) => ({
    ...from(table),
    update: (p: Row) => {
      if (table === "coach_plans" && p.status === "recusado") Object.assign(db.coach_plans.find((x) => x.id === id)!, change);
      return from(table).update(p);
    },
  });
}

Deno.test("PERCURSO K3: o aceite começa entre a leitura e a recusa — a proposta fica, e as outras voltam a estar por decidir", async () => {
  const { sb, db } = createFakeDb({
    coach_plans: [half({ accepted_at: null }), half({ id: "outra", accepted_at: null, period_start: plus(7), period_end: plus(13) })],
    coach_plan_items: [run("i1", "meio"), run("i2", "outra", 8)],
  });
  changeBeforeRefusal(sb, db, "meio", { accepted_at: `${today}T10:00:00Z` });
  assertEquals(await runProposeTrainingPlan(sb, USER, trainingPlan()), HALF_ERROR);
  assertEquals(db.coach_plans.map((p) => [p.id, p.status]), [["meio", "proposto"], ["outra", "proposto"]]);
  assertEquals(db.coach_plan_items.map((i) => i.id), ["i1", "i2"]);
});

Deno.test("PERCURSO K4: aceite por inteiro entre a leitura e a recusa — o plano aceite não passa a recusado", async () => {
  // Sem data também: um plano aceite antigo pode não a ter.
  for (const accepted_at of [`${today}T10:00:00Z`, null]) {
    const { sb, db } = createFakeDb({ coach_plans: [half({ accepted_at: null })], coach_plan_items: [run("i1", "meio")] });
    changeBeforeRefusal(sb, db, "meio", { accepted_at, status: "aceite" });
    assert((await runProposeTrainingPlan(sb, USER, trainingPlan())).startsWith("Plano criado"));
    assertEquals(db.coach_plans.map((p) => p.status), ["aceite", "proposto"]);
  }
});

Deno.test("PERCURSO K5: sem conseguir ler ou recusar as propostas por decidir, não se propõe outra", async () => {
  // As leituras das propostas: a primeira, e a que confirma as que ficaram por recusar.
  for (const falha of ["ler", "recusar", "confirmar"]) {
    const { sb, db } = createFakeDb({ coach_plans: [half({ accepted_at: null })], coach_plan_items: [run("i1", "meio")] });
    if (falha === "confirmar") changeBeforeRefusal(sb, db, "meio", { accepted_at: `${today}T10:00:00Z` });
    const from = sb.from;
    // deno-lint-ignore no-explicit-any
    const erro: any = { then: (ok: (v: unknown) => void) => ok({ data: null, error: { message: "rede" } }) };
    for (const m of ["eq", "in", "is", "select"]) erro[m] = () => erro;
    let recusou = false;
    // deno-lint-ignore no-explicit-any
    sb.from = (table: string): any => {
      const t = from(table);
      if (table !== "coach_plans") return t;
      return {
        ...t,
        select: (c: string) => (falha === "ler" && c.includes("accepted_at")) || (falha === "confirmar" && recusou) ? erro : t.select(c),
        update: (p: Row) => { recusou = true; return falha === "recusar" ? erro : t.update(p); },
      };
    };
    const r = await runProposeTrainingPlan(sb, USER, trainingPlan());
    assert(r.startsWith("Erro") && r.includes("rede"), `${falha}: ${r}`);
    assertEquals(db.coach_plans.map((p) => [p.id, p.status]), [["meio", "proposto"]], falha);
  }
});

Deno.test("PERCURSO K6: ao repor as outras, a Carol só mexe nas que ela própria recusou", async () => {
  // A «outra» é aceite noutro aparelho entre a recusa e a reposição: não volta a estar por decidir.
  const { sb, db } = createFakeDb({
    coach_plans: [half({ accepted_at: null }), half({ id: "outra", accepted_at: null, period_start: plus(7), period_end: plus(13) })],
    coach_plan_items: [run("i1", "meio"), run("i2", "outra", 8)],
  });
  changeBeforeRefusal(sb, db, "meio", { accepted_at: `${today}T10:00:00Z` });
  const from = sb.from;
  sb.from = (table: string) => ({
    ...from(table),
    update: (p: Row) => {
      if (table === "coach_plans" && p.status === "proposto") db.coach_plans[1].status = "aceite";
      return from(table).update(p);
    },
  });
  assertEquals(await runProposeTrainingPlan(sb, USER, trainingPlan()), HALF_ERROR);
  assertEquals(db.coach_plans.map((p) => [p.id, p.status]), [["meio", "proposto"], ["outra", "aceite"]]);
});

Deno.test("PERCURSO K7: o contexto diz que a aceitação ficou a meio, mesmo com outra proposta ao lado ou já sem treinos", async () => {
  const outra = half({ id: "outra", accepted_at: null });
  const itens = [run("i2", "outra", 2, { training_type: "longo" }), run("i1", "meio", 1, { training_type: "continuo" })];
  const contexto = async (plans: Row[], items: Row[]) => {
    const { items: pending, halfAccepted } = await readProposal(createFakeDb({ coach_plans: plans, coach_plan_items: items }).sb, USER);
    return buildPlanContext(pending, [], today, null, false, [], [], halfAccepted);
  };
  const cabeca = `PLANO PROPOSTO, ACEITE A MEIO (de ${today} a ${plus(6)}): o atleta começou a aceitá-lo`;
  const comTreinos = (await contexto([outra, half()], itens))!;
  assert(comTreinos.startsWith(cabeca) && comTreinos.endsWith(`\n  - ${plus(1)}: continuo`), comTreinos);
  assert(comTreinos.includes("aqui no Coach") && comTreinos.includes("recusar já não dá"));
  const vazia = (await contexto([half()], []))!;
  assert(vazia.startsWith(cabeca) && !vazia.includes("PRIMEIRO PLANO"), vazia);
  // Por decidir, sem ninguém ter começado a aceitar: a secção de sempre.
  assertEquals(await contexto([outra], itens), `PLANO PROPOSTO (aguarda aceitação do atleta — não propões outro sem ele decidir):\n  - ${plus(2)}: longo`);
  assert((await contexto([], []))!.startsWith("PRIMEIRO PLANO"));
});

Deno.test("PERCURSO K8: a proposta de refeições decide-se no Coach, e não no Início", async () => {
  const { sb } = createFakeDb();
  const r = await runSaveMealSuggestions(sb, USER, { suggestions: [{ date: plus(1), meal: "Sopa" }, { date: plus(2), meal: "Peixe" }] });
  assert(r.includes("aceita ou recusa aqui no Coach") && !r.includes("Início"), r);
});

// ─── PERCURSO L: um plano aceite só de refeições não é um plano de treino ──
// Depois da prova só ficavam as refeições aceites, e a Carol lia «PLANO ACEITE
// EM CURSO … NÃO propões plano novo».

const mealDay = (id: string, plan_id: string, n: number, meal: string): Row =>
  run(id, plan_id, n, { kind: "descanso", categories: ["so-refeicoes"], meal_suggestion: meal });
const accepted = (id: string, a: number, b: number, items: Row[], o: Row = {}): Row => ({
  id, status: "aceite", period_start: plus(a), period_end: plus(b), race_id: null,
  coach_plan_items: items.map(({ kind, categories }) => ({ kind, categories })), ...o,
});

Deno.test("PERCURSO L1: só com refeições aceites, a Carol não lê que há plano em curso, e continua a ver as refeições", () => {
  const items = [mealDay("m1", "m", 1, "Sopa e peixe"), mealDay("m2", "m", 2, "Massa com atum")];
  const ctx = buildPlanContext([], items, today, null, true, [accepted("m", 0, 7, items, { summary: "Sugestões alimentares do Coach" })]);
  assertEquals(
    ctx,
    `REFEIÇÕES ACEITES, SEM TREINO (de ${today} a ${plus(7)} — só sugestões alimentares: não contam como plano de treino ` +
      `e não te impedem de propor treinos para esses dias; para a save_meal_suggestions, os dias deste período estão ` +
      `DENTRO de um plano aceite):\n  - ${plus(1)}: Sopa e peixe\n  - ${plus(2)}: Massa com atum`,
  );
});

Deno.test("PERCURSO L2: treino e refeições seguidos — o treino proíbe como sempre, e as refeições ficam à parte", () => {
  const treino = [run("t1", "t", 1, { training_type: "longo", target_distance_km: 18 }), mealDay("t2", "t", 2, "Arroz no plano")];
  const refeicoes = [mealDay("m1", "m", 8, "Sopa e peixe")];
  const prova = { race_id: "r1", summary: "Bloco da prova" };
  const plano = accepted("t", 0, 7, treino, prova);
  const comRefeicoes = buildPlanContext([], [...treino, ...refeicoes], today, plano, true, [accepted("m", 8, 9, refeicoes), plano])!;
  const soTreino = buildPlanContext([], treino, today, plano, true, [plano])!;
  // A secção do treino é a de sempre, à letra: as refeições não entram nela.
  assert(soTreino.startsWith("PLANO ACEITE EM CURSO") && soTreino.includes("Arroz no plano"));
  const [plan, meals, ...resto] = comRefeicoes.split("\n\n");
  assertEquals(plan, soTreino);
  assert(meals.startsWith(`REFEIÇÕES ACEITES, SEM TREINO (de ${plus(8)} a ${plus(9)}`) && meals.includes("Sopa e peixe"));
  assertEquals(resto, []);
});

Deno.test("PERCURSO L3: só é de refeições um plano em que nenhum dia tem treino nem descanso marcado", () => {
  const m = mealDay("m1", "m", 1, "x");
  assertEquals(isMealsOnlyPlan(accepted("m", 0, 7, [m])), true);
  // Um treino já feito ou cancelado também conta: os itens vêm todos, e não só os que faltam.
  assertEquals(isMealsOnlyPlan(accepted("m", 0, 7, [m, run("t", "m")])), false);
  assertEquals(isMealsOnlyPlan(accepted("m", 0, 7, [m, run("d", "m", 2, { kind: "descanso", categories: null })])), false);
  // Sem os itens à mão, ou sem nenhum, não se sabe: fica como sempre foi.
  assertEquals(isMealsOnlyPlan(accepted("m", 0, 7, [])), false);
  assertEquals(isMealsOnlyPlan({ id: "m" }), false);
});

Deno.test("PERCURSO L4: o handler lê os itens dos planos e o plano de cada dia, e o modo não conta as refeições (ligações no código)", async () => {
  const src = (await Deno.readTextFile(new URL("./index.ts", import.meta.url))).replaceAll("\r\n", "\n");
  assert(src.includes('.select("id, period_start, period_end, race_id, summary, race_lost_at, trimmed_at, coach_plan_items(kind, categories)")'));
  assert(src.includes('.select("plan_id, planned_date, kind, training_type, categories, target_distance_km, target_duration_min, notes, meal_suggestion, prescription")\n        .in("plan_id", activePlanIds)'));
  assert(src.includes("(activePlans || []).some((p: any) => !isMealsOnlyPlan(p)),\n    );"));
  assert(src.includes("await readProposal(sb, userId);") && src.includes("activePlans || [], recentExecution, halfAccepted, proposedChain);"));
});
