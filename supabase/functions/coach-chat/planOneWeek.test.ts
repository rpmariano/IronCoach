/* Uma semana só, num bloco que já tem treinos até à prova (2026-12-25): pedir «só de 26 a 31» para repor a semana
   que se perdeu não pode apagar as de janeiro, e a semana seguinte (planGap) tem de se conseguir gravar. */
import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { FakeFoodsDb } from "../analyze-meal/foodsTestkit.ts";
import { runProposeTrainingPlan } from "./index.ts";

const U = "u1", RACE = "2027-02-07";
// deno-lint-ignore no-explicit-any
const mundo = (dias: string[], raceId = "r1"): any => {
  const d = new FakeFoodsDb();
  Object.assign(d.tables, {
    coach_plans: [{ id: "bloco", user_id: U, status: "aceite", race_id: raceId, period_start: "2026-11-30", period_end: RACE }],
    coach_plan_items: dias.map((d, i) => ({ id: `b${i}`, plan_id: "bloco", user_id: U, kind: "corrida", planned_date: d, status: "pendente" })),
    coach_messages: [], runs: [], profiles: [{ id: U }],
    race_events: [{ id: "r1", user_id: U, name: "Meia", date: RACE, status: "agendada", race_priority: "a", distance_km: 21.1 }],
  });
  return d;
};
const corrida = (planned_date: string) => ({ planned_date, kind: "corrida", training_type: "continuo", target_distance_km: 6 });
const SEMANA = { period_start: "2026-12-26", period_end: RACE, race_id: "r1", summary: "Semana", items: [corrida("2026-12-26"), corrida("2026-12-28")] };
// deno-lint-ignore no-explicit-any
const novos = (sb: any) => sb.tables.coach_plan_items.filter((i: any) => i.plan_id !== "bloco").map((i: any) => `${i.planned_date} ${i.training_type}`);

Deno.test("só 26 a 31/12, com janeiro já marcado: a proposta acaba nos treinos dela, e aceitar não chega a janeiro", async () => {
  for (const items of [SEMANA.items, [...SEMANA.items, { planned_date: RACE, kind: "corrida", training_type: "prova" }]]) {
    const sb = mundo(["2027-01-05", "2027-02-01"]);
    assertStringIncludes(await runProposeTrainingPlan(sb, U, { ...SEMANA, items: structuredClone(items) }), "Plano criado com 2 treino(s)");
    assertEquals(novos(sb), ["2026-12-26 continuo", "2026-12-28 continuo"]);
  }
});

Deno.test("sem nada marcado depois da semana, ou com um bloco de outra prova: a prova entra como sempre", async () => {
  for (const sb of [mundo(["2026-12-20"]), mundo(["2027-01-05"], "outra")]) {
    assertStringIncludes(await runProposeTrainingPlan(sb, U, structuredClone(SEMANA)), "Plano criado com 3 treino(s)");
    assertEquals(novos(sb).at(-1), `${RACE} prova`);
  }
});

Deno.test("mudar 1 e 3/1 com 5 e 7/1 marcados: a prova sai da proposta, que a app antiga apagava-os; mudar até ao último dia, entra", async () => {
  const dias = ["2026-12-31", "2027-01-01", "2027-01-03", "2027-01-05", "2027-01-07"];
  const mudar = (...d: string[]) => ({ ...SEMANA, period_start: "2027-01-01", items: d.map(corrida) });
  const sb = mundo(dias);
  await runProposeTrainingPlan(sb, U, mudar("2027-01-01", "2027-01-03"));
  assertEquals(novos(sb), ["2027-01-01 continuo", "2027-01-03 continuo"]);
  const fim = mundo(dias);
  await runProposeTrainingPlan(fim, U, mudar("2027-01-01", "2027-01-07"));
  assertEquals(novos(fim).at(-1), `${RACE} prova`);
});

Deno.test("uma secundária pelo caminho: sai só a prova que tem treinos do bloco antes dela", async () => {
  const sb = mundo(["2027-01-10"]);
  sb.tables.race_events.push({ id: "r2", user_id: U, name: "10 km", date: "2027-01-06", status: "agendada", race_priority: "b", distance_km: 10 });
  await runProposeTrainingPlan(sb, U, structuredClone(SEMANA));
  assertEquals(novos(sb), ["2026-12-26 continuo", "2026-12-28 continuo", "2027-01-06 prova"]);
});

Deno.test("na semana da prova, a prova entra se não houver treinos do bloco antes dela", async () => {
  const sb = mundo(["2027-02-01"]);
  const r = await runProposeTrainingPlan(sb, U, { ...SEMANA, period_start: "2027-02-01", items: [{ planned_date: "2027-02-02", kind: "corrida", training_type: "recuperacao", target_distance_km: 5 }] });
  assertStringIncludes(r, "Plano criado com 2 treino(s)");
  assertEquals(novos(sb).at(-1), `${RACE} prova`);
});

Deno.test("a semana seguinte (planGap) para a prova grava-se, com o período dela", async () => {
  const sb = mundo(["2026-12-20"]);
  const r = await runProposeTrainingPlan(sb, U, { ...structuredClone(SEMANA), period_end: "2027-01-01" }, null, null, null, { from: "2026-12-26", to: "2027-01-01", raceId: "r1" });
  assertStringIncludes(r, "Plano criado com 2 treino(s), de 2026-12-26 a 2027-01-01");
  // E nunca passa do dia da prova.
  const passa = await runProposeTrainingPlan(mundo([]), U, { ...structuredClone(SEMANA), period_start: "2027-02-03", period_end: "2027-02-09", items: [corrida("2027-02-04")] }, null, null, null, { from: "2027-02-03", to: "2027-02-09", raceId: "r1" });
  assertStringIncludes(passa, `period_end tem de ser no máximo ${RACE}`);
});
