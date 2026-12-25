/* A primeira semana que se perdeu (2026-12-24): ele pediu «de 25 de dezembro a 6 de fevereiro», a prova é a 7.
   A parte 1 gravou-se com o período até à prova, a parte 2 recusou-a, e ele aceitou o plano sem ela. */
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { FakeFoodsDb } from "../analyze-meal/foodsTestkit.ts";
import { buildPlanContinuationTurn, nextPlanContinuation, parsePlanContinuation, type PlanContinuation, planPart, runProposeTrainingPlan, weekDaysText } from "./index.ts";

const U = "u1", START = "2026-12-25", RACE = "2027-02-07";
const add = (iso: string, n: number) => new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10);
const semana = (from: string, to: string, over: Record<string, unknown> = {}) => {
  const items = [];
  for (let d = from, i = 0; d <= to; d = add(d, 1), i++) {
    if (d === RACE) items.push({ planned_date: d, kind: "corrida", training_type: "prova" });
    else items.push(i % 2 ? { planned_date: d, kind: "corrida", training_type: "continuo", target_distance_km: 6 } : { planned_date: d, kind: "descanso", notes: "Descansa." });
  }
  return { period_start: from, period_end: to, summary: "Semana", items, race_id: "r1", ...over };
};
// deno-lint-ignore no-explicit-any
type Any = any;
const mundo = (): Any => {
  const d = new FakeFoodsDb();
  Object.assign(d.tables, {
    // O bloco aceite que já ia até à prova, e a primeira proposta, que ele recusou.
    coach_plans: [
      { id: "bloco", user_id: U, status: "aceite", race_id: "r1", period_start: "2026-11-30", period_end: RACE, accepted_at: "2026-11-29T10:00:00Z" },
      { id: "recusada", user_id: U, status: "recusado", race_id: "r1", period_start: START, period_end: add(START, 6), accepted_at: null },
    ],
    coach_plan_items: [{ id: "i0", user_id: U, plan_id: "bloco", planned_date: "2026-12-20", kind: "corrida", status: "concluido" }],
    coach_messages: [], runs: [], profiles: [{ id: U }],
    race_events: [{ id: "r1", user_id: U, name: "Meia de Cascais", date: RACE, status: "agendada", race_priority: "a", distance_km: 21.1 }],
  });
  return d;
};
const pendentes = (sb: Any) => sb.tables.coach_plans.filter((p: Any) => p.status === "proposto").map((p: Any) => [p.period_start, p.period_end, p.race_id]);
/** A cadeia toda, como a app a pede: a continuação de cada resposta volta no pedido seguinte. */
async function cadeia(sb: Any, primeira: Any, outras: (c: PlanContinuation) => Any = (c) => semana(c.from, c.to)) {
  assertStringIncludes(await runProposeTrainingPlan(sb, U, primeira), "Plano criado");
  let c = nextPlanContinuation(primeira, null);
  const partes = [c];
  for (let n = 0; c && n < 15; n++) {
    sb.tables.coach_messages.unshift({ id: `m${n}`, user_id: U, role: "model", plan_continuation: c });
    const pedida = parsePlanContinuation(c)!;
    const args = outras(pedida);
    assertStringIncludes(await runProposeTrainingPlan(sb, U, args, null, pedida), "Plano criado");
    c = nextPlanContinuation(args, pedida);
    partes.push(c);
  }
  return partes;
}
/** Todas as partes pendentes, seguidas desde o primeiro dia, e nenhuma recusada. */
const semBuracos = (sb: Any) => {
  const p = pendentes(sb);
  assertEquals(p[0][0], START);
  for (let i = 1; i < p.length; i++) assertEquals(p[i][0], add(p[i - 1][1], 1));
  assertEquals(sb.tables.coach_plans.filter((x: Any) => x.status === "recusado").map((x: Any) => x.id), ["recusada"]);
  assert(p.every((x: Any) => x[2] === "r1"));
};

for (const [nome, until] of [["6/2, na véspera da prova", "2027-02-06"], ["7/2, o dia da prova", RACE]]) {
  Deno.test(`plano até ${nome}: a parte 1 com o período até à prova grava-se com a semana dela e fica na cadeia`, async () => {
    const sb = mundo();
    const partes = await cadeia(sb, semana(START, add(START, 6), { period_end: RACE, plan_until: until }));
    assert(partes.length >= 2);
    semBuracos(sb);
    assertEquals(pendentes(sb)[0], [START, "2026-12-31", "r1"]);
  });
}

Deno.test("sem plan_until é um plano normal até à prova: nenhuma continuação, nada a perder", async () => {
  const sb = mundo();
  const partes = await cadeia(sb, semana(START, add(START, 6), { period_end: RACE }));
  assertEquals([partes, pendentes(sb)], [[null], [[START, RACE, "r1"]]]);
});

Deno.test("a parte 1 com o dia da prova lá no fim: a prova sai desta semana, e os treinos ficam", async () => {
  const args = semana(START, add(START, 6), { period_end: RACE, plan_until: RACE });
  args.items.push({ planned_date: RACE, kind: "corrida", training_type: "prova" } as Any);
  const sb = mundo();
  await cadeia(sb, args);
  semBuracos(sb);
  const p1 = sb.tables.coach_plans.find((p: Any) => p.status === "proposto").id;
  assertEquals(sb.tables.coach_plan_items.filter((i: Any) => i.plan_id === p1).length, 7);
});

Deno.test("a semana que abre dias depois do period_start, ou que é mais curta: as partes ligam-se na mesma", async () => {
  // «Quero treino no dia 26 e 27»: o primeiro treino a 26, com o período a abrir a 25.
  const tarde = semana(START, add(START, 6), { period_end: RACE, plan_until: "2027-02-06" });
  tarde.items = tarde.items.slice(1);
  const a = mundo();
  await cadeia(a, tarde);
  semBuracos(a);
  // Cinco dias, até 29/12.
  const curta = mundo();
  await cadeia(curta, semana(START, "2026-12-29", { plan_until: "2027-02-06" }));
  semBuracos(curta);
  // Os treinos passam da semana do period_start: conta do primeiro treino.
  const p = planPart(semana("2026-12-26", "2027-01-01", { period_start: "2026-12-20", period_end: RACE, plan_until: RACE }), null)!;
  assertEquals([p.period_start, p.period_end, p.next?.from], ["2026-12-26", "2027-01-01", "2027-01-02"]);
});

Deno.test("a parte 2 não recusa uma parte 1 já gravada com o período até à prova (o servidor de antes)", async () => {
  const sb = mundo();
  sb.tables.coach_plans.push({ id: "p1", user_id: U, status: "proposto", race_id: "r1", period_start: START, period_end: RACE, accepted_at: null });
  sb.tables.coach_plan_items.push({ id: "i1", user_id: U, plan_id: "p1", planned_date: "2026-12-26", kind: "corrida", status: "pendente" });
  const c = { from: "2027-01-01", to: "2027-01-07", part: 2, of: 7, until: "2027-02-06" };
  sb.tables.coach_messages.push({ id: "m1", user_id: U, role: "model", plan_continuation: c });
  assertStringIncludes(await runProposeTrainingPlan(sb, U, semana(c.from, c.to), null, c), "Plano criado");
  // E a parte 3 também não, nem a 1 nem a 2.
  const c3 = { from: "2027-01-08", to: "2027-01-14", part: 3, of: 7, until: "2027-02-06" };
  sb.tables.coach_messages.unshift({ id: "m2", user_id: U, role: "model", plan_continuation: c3 });
  assertStringIncludes(await runProposeTrainingPlan(sb, U, semana(c3.from, c3.to), null, c3), "Plano criado");
  assertEquals(pendentes(sb).map((p: Any) => p[0]), [START, "2027-01-01", "2027-01-08"]);
  // Uma pendente da mesma prova que nenhuma mensagem deu como parte continua a sair.
  const solta = mundo();
  solta.tables.coach_plans.push({ id: "px", user_id: U, status: "proposto", race_id: "r1", period_start: "2026-12-22", period_end: RACE, accepted_at: null });
  solta.tables.coach_plan_items.push({ id: "ix", user_id: U, plan_id: "px", planned_date: "2026-12-23", kind: "corrida", status: "pendente" });
  solta.tables.coach_messages.push({ id: "m1", user_id: U, role: "model", plan_continuation: c });
  await runProposeTrainingPlan(solta, U, semana(c.from, c.to), null, c);
  assertEquals(solta.tables.coach_plans.find((p: Any) => p.id === "px").status, "recusado");
});

Deno.test("uma parte sem race_id, ou com outro: fica com a prova da cadeia e não recusa as anteriores", async () => {
  const sb = mundo();
  await cadeia(sb, semana(START, add(START, 6), { period_end: RACE, plan_until: "2027-02-06" }), (c) => semana(c.from, c.to, { race_id: c.part === 3 ? "outra" : undefined }));
  semBuracos(sb);
});

Deno.test("o turno da continuação diz o dia da semana de cada data", () => {
  // As que saíram trocadas: sex 15/1, dom 17/1, qua 20/1, sáb 30/1.
  const turn = buildPlanContinuationTurn({ from: "2027-01-15", to: "2027-01-21", part: 4, of: 7, until: "2027-02-06" });
  for (const t of ["2027-01-15 é sexta", "2027-01-17 é domingo", "2027-01-20 é quarta"]) assertStringIncludes(turn, t);
  assertStringIncludes(weekDaysText("2027-01-29", "2027-02-04"), "2027-01-30 é sábado");
  assertEquals(weekDaysText("2027-02-05", "2027-02-06"), "os dias da semana: 2027-02-05 é sexta, 2027-02-06 é sábado; as notes e o texto dizem estes");
});
