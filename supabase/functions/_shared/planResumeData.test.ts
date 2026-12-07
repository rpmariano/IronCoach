// O leitor partilhado do plano a meio (tick e chat): sem cadeia a meio, a falha
// de plano antes da prova (planGap.ts). Uma BD de mentira que aplica os filtros
// eq/gt/gte/not das consultas.
import { assertEquals } from "jsr:@std/assert@1";
import { currentPlanGap, currentPlanResume } from "./planResumeData.ts";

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
  assertEquals(c?.key, `plan_resume:gap:${RACE}:2026-12-04`);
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
