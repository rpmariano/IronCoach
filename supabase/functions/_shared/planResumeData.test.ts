import { assertEquals } from "jsr:@std/assert@1";
import { FakeFoodsDb } from "../analyze-meal/foodsTestkit.ts";
import { currentPlanGap, currentPlanResume, fetchPlanResumeInput } from "./planResumeData.ts";

// O leitor partilhado do tick e do coach-chat (A5): os mesmos dados, a mesma decisão.
const U = "u1";
const MSG_ID = "7cd927d8-4e21-4e49-b86d-0c86985cc812";
const NOW = Date.parse("2026-10-27T10:00:00Z");
const TODAY = "2026-10-27";

function world() {
  const db = new FakeFoodsDb();
  db.tables.coach_messages = [
    { id: "old", user_id: U, role: "model", created_at: "2026-10-20T10:00:00Z", plan_continuation: { from: "2026-10-27", to: "2026-11-02", part: 2, of: 2, until: "2026-11-02" } },
    { id: MSG_ID, user_id: U, role: "model", created_at: "2026-10-25T20:43:16Z", plan_continuation: { from: "2026-11-02", to: "2026-11-08", part: 2, of: 5, until: "2026-11-29" } },
    { id: "m-u", user_id: U, role: "user", created_at: "2026-10-26T09:00:00Z", content: "Como correu a minha semana?", plan_continuation: null },
    // De outro atleta: não conta.
    { id: "x", user_id: "u2", role: "model", created_at: "2026-10-26T20:00:00Z", plan_continuation: { from: "2026-11-02", to: "2026-11-08", part: 2, of: 2, until: "2026-11-08" } },
  ];
  db.tables.coach_plans = [
    // A parte 1, gravada no mesmo turno que a mensagem, e aceite.
    { id: "p1", user_id: U, status: "aceite", created_at: "2026-10-25T20:43:10Z", period_start: "2026-10-26", period_end: "2026-11-01" },
  ];
  db.tables.coach_plan_items = [
    { id: "i1", plan_id: "p1", planned_date: "2026-10-28", kind: "corrida", status: "pendente" },
    { id: "i2", plan_id: "p1", planned_date: "2026-10-30", kind: "descanso", status: "pendente" },
  ];
  db.tables.race_events = [{ id: "r1", user_id: U, name: "Meia de Lisboa", date: "2026-11-29", status: "agendada" }];
  return db;
}

Deno.test("fetchPlanResumeInput: a última mensagem com continuação, os aceites desde a cadeia, a prova agendada", async () => {
  const input = (await fetchPlanResumeInput(world(), U))!;
  assertEquals(input.lastContinuation?.id, MSG_ID);
  assertEquals([input.pendingTrainingPlans, input.plansCreatedAfter, input.continuationPlanStatus, input.raceName], [0, 0, "aceite", null]);
  assertEquals(input.acceptedItems.map((i) => i.planned_date), ["2026-10-28", "2026-10-30"]);
  const c = (await currentPlanResume(world(), U, NOW, TODAY))!;
  assertEquals([c.key, c.resume.applied, c.resume.raceName], [`plan_resume:${MSG_ID}`, true, null]);
  // A prova só dá nome quando a semana que falta acaba no dia dela.
  const near = world();
  near.tables.race_events[0].date = "2026-11-08";
  assertEquals((await fetchPlanResumeInput(near, U))!.raceName, "Meia de Lisboa");
});

Deno.test("fetchPlanResumeInput: a cadeia recusada e um plano criado depois calam a retoma (B1); a prova concluída não dá nome", async () => {
  const refused = world();
  refused.tables.coach_plans[0].status = "recusado";
  assertEquals(await currentPlanResume(refused, U, NOW, TODAY), null);
  const later = world();
  later.tables.coach_plans.push({ id: "p9", user_id: U, status: "recusado", created_at: "2026-10-26T12:00:00Z", period_start: "2026-11-02", period_end: "2026-11-08" });
  // A proposta recusada tem treinos: é o «não» dele, e cala também a falha de plano (3 dias).
  later.tables.coach_plan_items.push({ id: "i9", plan_id: "p9", planned_date: "2026-11-03", kind: "corrida", status: "pendente" });
  assertEquals(await currentPlanResume(later, U, NOW, TODAY), null);
  const done = world();
  Object.assign(done.tables.race_events[0], { status: "concluida", date: "2026-11-08" });
  assertEquals((await fetchPlanResumeInput(done, U))!.raceName, null);
});

Deno.test("fetchPlanResumeInput: sem continuação, ou com uma leitura falhada, null (não se retoma na dúvida)", async () => {
  const empty = new FakeFoodsDb();
  empty.tables.coach_messages = [];
  assertEquals(await fetchPlanResumeInput(empty, U), null);
  const warn = console.warn;
  console.warn = () => {};
  try {
    assertEquals(await fetchPlanResumeInput({ from: () => { throw new Error("rede"); } }, U), null);
  } finally {
    console.warn = warn;
  }
});

// ── A falha de plano antes da prova (planGap.ts, 2026-12-07) ──────────────
// O leitor partilhado do plano a meio (tick e chat): sem cadeia a meio, a falha
// de plano antes da prova (planGap.ts). Uma BD de mentira que aplica os filtros
// eq/gt/gte/not das consultas.

const RACE = "ab21f00a-e15e-407c-b4c3-e3068bf42a48";
const USER = "5048ff22-3c5f-4b72-abef-739e38dfd4e4";

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
function fakeSb(tables: Record<string, Row[]>, failTable: string | null = null) {
  return {
    from(table: string) {
      const filters: ((r: Row) => boolean)[] = [];
      // deno-lint-ignore no-explicit-any
      const q: any = {
        select: () => q,
        eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), q),
        gt: (c: string, v: string) => (filters.push((r) => r[c] > v), q),
        gte: (c: string, v: string) => (filters.push((r) => r[c] >= v), q),
        lte: (c: string, v: string) => (filters.push((r) => r[c] <= v), q),
        not: (c: string, _op: string, _v: unknown) => (filters.push((r) => r[c] != null), q),
        like: () => q,
        ilike: (c: string, v: string) => (filters.push((r) => new RegExp(`^${v.replace(/%/g, ".*")}$`, "i").test(String(r[c] ?? ""))), q),
        insert: (row: Row) => ((tables.app_logs ??= []).push(row), Promise.resolve({ error: null })),
        order: () => q,
        limit: () => q,
        result() {
          if (failTable === table) return { data: null, error: { message: "falhou" } };
          return { data: (tables[table] || []).filter((r) => filters.every((f) => f(r))), error: null };
        },
        maybeSingle: () => {
          const r = q.result();
          return Promise.resolve(r.error ? r : { data: r.data[0] ?? null, error: null });
        },
        then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(q.result()).then(ok, ko),
      };
      return q;
    },
  };
}

const RUI_DB = {
  coach_messages: [] as Row[],
  race_events: [{ user_id: USER, id: RACE, name: "Meia de Cascais", date: "2027-02-07", status: "agendada" }],
  coach_plans: [{
    user_id: USER, status: "aceite", race_id: RACE, period_end: "2027-02-07",
    coach_plan_items: [
      { planned_date: "2026-12-04", kind: "ginasio", status: "pendente", training_type: null },
      { planned_date: "2026-12-06", kind: "descanso", status: "pendente", training_type: null },
      { planned_date: "2027-02-07", kind: "corrida", status: "pendente", training_type: "prova" },
    ],
  }],
};

Deno.test("currentPlanResume: sem cadeia a meio, a falha de plano do Rui (7/12), pelo canal plan_resume", async () => {
  const c = await currentPlanResume(fakeSb(RUI_DB), USER, Date.parse("2026-12-07T18:00:00Z"), "2026-12-07");
  assertEquals(c?.trigger, "plan_resume");
  assertEquals(c?.key, `plan_resume:gap:${RACE}:2026-12-06`);
  assertEquals(c?.resume.gap?.from, "2026-12-08");
  assertEquals(c?.resume.gap?.to, "2026-12-14");
});

Deno.test("currentPlanGap: uma proposta de treino pendente cala a oferta; uma leitura falhada também", async () => {
  const pending = { ...RUI_DB, coach_plans: [...RUI_DB.coach_plans, { user_id: USER, status: "proposto", coach_plan_items: [{ kind: "corrida" }] }] };
  assertEquals(await currentPlanGap(fakeSb(pending), USER, "2026-12-07"), null);
  // Uma proposta só de refeições não é uma proposta de treino.
  const meals = { ...RUI_DB, coach_plans: [...RUI_DB.coach_plans, { user_id: USER, status: "proposto", coach_plan_items: [{ kind: "refeicao" }] }] };
  assertEquals((await currentPlanGap(fakeSb(meals), USER, "2026-12-07"))?.from, "2026-12-08");
  assertEquals(await currentPlanGap(fakeSb(RUI_DB, "race_events"), USER, "2026-12-07"), null);
});

Deno.test("currentPlanGap: com a semana seguinte aceite, nada", async () => {
  const withWeek = {
    ...RUI_DB,
    coach_plans: [{ ...RUI_DB.coach_plans[0], coach_plan_items: [...RUI_DB.coach_plans[0].coach_plan_items, { planned_date: "2026-12-12", kind: "corrida", status: "pendente", training_type: "longo" }] }],
  };
  assertEquals(await currentPlanGap(fakeSb(withWeek), USER, "2026-12-07"), null);
});

Deno.test("currentPlanGap: uma recusa de treino nos últimos 3 dias cala a oferta (o «não» dele vale); a de refeições não", async () => {
  const refusedTraining = { user_id: USER, status: "recusado", created_at: "2026-12-06T20:00:00Z", coach_plan_items: [{ kind: "corrida" }] };
  assertEquals(await currentPlanGap(fakeSb({ ...RUI_DB, coach_plans: [...RUI_DB.coach_plans, refusedTraining] }), USER, "2026-12-07"), null);
  // Só de refeições: não conta.
  const refusedMeals = { ...refusedTraining, coach_plan_items: [{ kind: "descanso" }] };
  assertEquals((await currentPlanGap(fakeSb({ ...RUI_DB, coach_plans: [...RUI_DB.coach_plans, refusedMeals] }), USER, "2026-12-07"))?.from, "2026-12-08");
  // Antiga: não conta.
  const old = { ...refusedTraining, created_at: "2026-12-01T20:00:00Z" };
  assertEquals((await currentPlanGap(fakeSb({ ...RUI_DB, coach_plans: [...RUI_DB.coach_plans, old] }), USER, "2026-12-07"))?.from, "2026-12-08");
  // A frase de decisão da persiana («Recusei o plano.») é a hora da recusa: conta.
  const said = { ...RUI_DB, coach_messages: [{ user_id: USER, role: "user", content: "Recusei o plano.", created_at: "2026-12-06T21:00:00Z" }] };
  assertEquals(await currentPlanGap(fakeSb(said), USER, "2026-12-07"), null);
});

Deno.test("currentPlanResume: uma leitura falhada fica em app_logs (além da consola), sem dados", async () => {
  const db: Record<string, Row[]> = { ...RUI_DB, app_logs: [] };
  const warn = console.warn;
  console.warn = () => {};
  try {
    assertEquals(await currentPlanGap(fakeSb(db, "race_events"), USER, "2026-12-07"), null);
  } finally {
    console.warn = warn;
  }
  assertEquals(db.app_logs.length, 1);
  assertEquals([db.app_logs[0].level, db.app_logs[0].event, db.app_logs[0].meta.part], ["error", "plan_resume_read_failed", "falha_de_plano"]);
});
