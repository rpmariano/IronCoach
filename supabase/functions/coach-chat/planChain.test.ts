// No máximo duas semanas de treinos à frente, uma de cada vez (pedido do Rui, 2026-12-25).
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import golden from "../_shared/formulas/planChain.golden.json" with { type: "json" };
import { parseStoredContinuation } from "../_shared/formulas/planResume.ts";
import { FakeFoodsDb } from "../analyze-meal/foodsTestkit.ts";
import { buildPlanContinuationTurn, buildPlanGapTurn, nextPlanContinuation, parsePlanContinuation, runProposeTrainingPlan } from "./index.ts";

const START = "2026-10-26";
const add = (iso: string, n: number) => new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10);
const U = "u1";
const RACE = { id: "r1", user_id: U, name: "Meia de Lisboa", date: "2026-12-24", status: "agendada", race_priority: "a", distance_km: 21.1 };
/** Uma semana (ou menos) com treinos em dias alternados e descanso no resto. */
const week = (from: string, to: string, over: Record<string, unknown> = {}) => {
  const items = [];
  for (let d = from, i = 0; d <= to; d = add(d, 1), i++) {
    items.push(i % 2 ? { planned_date: d, kind: "descanso", notes: "Descansa." } : { planned_date: d, kind: "corrida", training_type: "continuo", target_distance_km: 6 });
  }
  return { period_start: from, period_end: to, summary: "Semana", items, ...over };
};
// deno-lint-ignore no-explicit-any
const db = (race: Record<string, unknown> | null = null): any => {
  const d = new FakeFoodsDb();
  Object.assign(d.tables, { coach_plans: [], coach_plan_items: [], coach_messages: [], race_events: race ? [race] : [], runs: [], profiles: [{ id: U }] });
  return d;
};

for (const c of golden.pedidos) {
  Deno.test(`pedido de plano — ${c.nome}`, async () => {
    const sb = db();
    const args = week(START, add(START, 6), { plan_until: c.until });
    assertStringIncludes(await runProposeTrainingPlan(sb, U, args), "Plano criado");
    const next = nextPlanContinuation(args, null);
    assertEquals(next, c.segunda);
    if (!next) return;
    // A mensagem da parte 1 guarda-a; o cliente devolve-a tal como veio.
    sb.tables.coach_messages.push({ id: "m1", user_id: U, role: "model", created_at: "2026-10-26T10:00:00Z", plan_continuation: next });
    const back = parsePlanContinuation(next)!;
    assertEquals(back, next);
    const two = week(back.from, back.to);
    assertStringIncludes(await runProposeTrainingPlan(sb, U, two, null, back), "Plano criado");
    assertEquals(nextPlanContinuation({ ...two, plan_until: c.until }, back), null);
    // As duas ficam por responder, e os treinos nunca passam do 14.º dia.
    // deno-lint-ignore no-explicit-any
    assertEquals(sb.tables.coach_plans.map((p: any) => p.status), ["proposto", "proposto"]);
    // deno-lint-ignore no-explicit-any
    assert(sb.tables.coach_plan_items.every((i: any) => i.planned_date <= add(START, 13)));
  });
}

Deno.test("a semana que abre sem itens também se liga: a segunda parte começa a seguir ao fim da primeira e não a recusa", async () => {
  const sb = db();
  const args = week(START, add(START, 6), { plan_until: add(START, 13) });
  args.items = args.items.slice(2);
  assertStringIncludes(await runProposeTrainingPlan(sb, U, args), "Plano criado");
  const next = nextPlanContinuation(args, null)!;
  assertEquals([next.from, next.to], [add(START, 7), add(START, 13)]);
  sb.tables.coach_messages.push({ id: "m1", user_id: U, role: "model", created_at: "2026-10-26T10:00:00Z", plan_continuation: next });
  assertStringIncludes(await runProposeTrainingPlan(sb, U, week(next.from, next.to), null, next), "Plano criado");
  // deno-lint-ignore no-explicit-any
  assertEquals(sb.tables.coach_plans.map((p: any) => p.status), ["proposto", "proposto"]);
});

Deno.test("prova a 60 dias: o período da primeira parte é a semana dela, mesmo com o plan_until antes da prova", async () => {
  const until = add(START, 13);
  const whole = await runProposeTrainingPlan(db(RACE), U, { ...week(START, add(START, 6)), period_end: RACE.date, race_id: "r1", plan_until: until });
  assertStringIncludes(whole, `de ${START} a ${add(START, 6)}`);
  const sb = db(RACE);
  const part = week(START, add(START, 6), { race_id: "r1", plan_until: until });
  assertStringIncludes(await runProposeTrainingPlan(sb, U, part), "Plano criado");
  assertEquals([sb.tables.coach_plans[0].race_id, nextPlanContinuation(part, null)?.to], ["r1", until]);
  // Sem partes, o plano de uma semana com o período até à prova continua a passar.
  assertStringIncludes(await runProposeTrainingPlan(db(RACE), U, { ...week(START, add(START, 6)), period_end: RACE.date, race_id: "r1" }), "Plano criado");
});

for (const c of golden.guardadas) {
  Deno.test(`continuação guardada — ${c.nome}`, () => {
    assertEquals(parseStoredContinuation(c.guardada), c.app);
    const asked = parsePlanContinuation(c.guardada)!;
    assertEquals(asked, c.servidor);
    // Seja qual for a parte, é a última: não vem outra a seguir.
    assertEquals(nextPlanContinuation(week(asked.from, asked.to, { plan_until: c.guardada.until }), asked), null);
    const turn = buildPlanContinuationTurn(asked);
    assertStringIncludes(turn, `parte ${asked.part} de ${asked.part}`);
    assertStringIncludes(turn, "as semanas propostas ficam todas em vigor");
  });
}

Deno.test("app antiga na parte 5 de 9: a sexta faz-se e nenhuma das aceites provisoriamente se perde", async () => {
  const sb = db();
  for (let n = 0; n < 5; n++) {
    const from = add(START, 7 * n);
    sb.tables.coach_plans.push({ id: `p${n + 1}`, user_id: U, status: "proposto", race_id: null, period_start: from, period_end: add(from, 6), accepted_at: null });
    sb.tables.coach_plan_items.push({ id: `i${n + 1}`, user_id: U, plan_id: `p${n + 1}`, planned_date: from, kind: "corrida", status: "pendente" });
    sb.tables.coach_messages.push({
      id: `m${n + 1}`, user_id: U, role: "model", created_at: `2026-10-26T1${n}:00:00Z`,
      plan_continuation: { from: add(from, 7), to: add(from, 13), part: n + 2, of: 9, until: "2026-12-24" },
    });
  }
  const asked = parsePlanContinuation(sb.tables.coach_messages[4].plan_continuation)!;
  assertStringIncludes(await runProposeTrainingPlan(sb, U, week(asked.from, asked.to), null, asked), "Plano criado");
  // deno-lint-ignore no-explicit-any
  assertEquals(sb.tables.coach_plans.map((p: any) => p.status), Array(6).fill("proposto"));
});

Deno.test("60 dias de treinos numa só chamada: o erro manda parar no 14.º dia e dizer que as outras combinam depois", async () => {
  const items = [week(START, START).items[0], { ...week(START, START).items[0], planned_date: add(START, 59) }];
  const erro = await runProposeTrainingPlan(db(), U, { period_start: START, period_end: add(START, 59), summary: "x", items });
  assertStringIncludes(erro, `com plan_until=${add(START, 13)}`);
  assertStringIncludes(erro, "No máximo duas semanas à frente");
  const quinze = await runProposeTrainingPlan(db(), U, { ...week(START, add(START, 12)) });
  assertStringIncludes(quinze, `com plan_until=${add(START, 12)}`);
  assertEquals(quinze.includes("No máximo duas semanas à frente"), false);
});

Deno.test("a semana seguinte (falta de plano até à prova) adapta-se ao que ele fez", () => {
  const t = buildPlanGapTurn({ raceId: "r1", raceName: "Meia de Lisboa", raceDate: "2026-12-24", lastTraining: "2026-11-07", planEnd: "2026-11-08", from: "2026-11-09", to: "2026-11-15" });
  assertStringIncludes(t, "o que ele fez do que lhe prescreveste nos últimos 14 dias");
  assertStringIncludes(t, "o estado de dor ou lesão, as regras de carga");
});
