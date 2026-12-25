/* A semana da prova (2026-12-25): com o teto das duas semanas, quem as acaba a 7 dias ou menos da prova
   chegava lá sem plano. Da oferta à proposta gravada, com os dados que o servidor lê da base e as datas
   de hoje (a guarda da carga conta a partir do dia real). */
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { FakeFoodsDb } from "../analyze-meal/foodsTestkit.ts";
import { currentPlanGap, currentPlanResume } from "../_shared/planResumeData.ts";
import { PLAN_GAP_CHIP_MIN_RACE_DAYS } from "../_shared/formulas/planGap.ts";
import type { PlanGap } from "../_shared/formulas/planResume.ts";
import { buildPlanGapTurn, runProposeTrainingPlan } from "./index.ts";

const U = "u1", HOJE = new Date().toISOString().slice(0, 10);
const dia = (n: number) => new Date(Date.parse(`${HOJE}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** Duas semanas aceites que acabam hoje, a prova daqui a `n` dias, e 5 semanas a 40 km. */
// deno-lint-ignore no-explicit-any
const mundo = (n: number, items: [string, string, string?][] = [], races: any[] = []): any => {
  const d = new FakeFoodsDb();
  Object.assign(d.tables, {
    coach_plans: [{ id: "bloco", user_id: U, status: "aceite", race_id: "r1", period_start: dia(-13), period_end: dia(n), created_at: `${dia(-14)}T10:00:00Z` }],
    coach_plan_items: [[dia(-2), "corrida"], [dia(0), "corrida"], [dia(n), "corrida", "prova"], ...items].map(([planned_date, kind, training_type = null], i) =>
      ({ id: `b${i}`, plan_id: "bloco", user_id: U, kind, training_type, planned_date, status: "pendente" })),
    coach_messages: [], profiles: [{ id: U }],
    runs: Array.from({ length: 17 }, (_, i) => ({ id: `c${i}`, user_id: U, kind: "corrida", training_type: "continuo", date: dia(-1 - i * 2), distance_km: 11, duration_seconds: 3960 })),
    race_events: [{ id: "r1", user_id: U, name: "Meia", date: dia(n), status: "agendada", race_priority: "a", distance_km: 21.1 }, ...races],
  });
  return d;
};
/** A semana pelas regras do turno: corrida leve e ginásio longe da prova, e a dois dias dela ativação e descanso. */
const semana = (g: PlanGap) => {
  const prova = Date.parse(`${g.raceDate}T00:00:00Z`), items: Record<string, unknown>[] = [];
  for (let t = Date.parse(`${g.from}T00:00:00Z`); t <= Date.parse(`${g.to}T00:00:00Z`); t += 86400000) {
    const planned_date = new Date(t).toISOString().slice(0, 10), falta = (prova - t) / 86400000;
    items.push(falta === 2 ? { planned_date, kind: "descanso", notes: "Descansa." }
      : falta === 1 ? { planned_date, kind: "corrida", training_type: "ativacao", target_distance_km: 3 }
      : falta === 4 ? { planned_date, kind: "ginasio", categories: ["core"], target_duration_min: 30, notes: "Mobilidade e core." }
      : { planned_date, kind: "corrida", training_type: "continuo", target_distance_km: 6 });
  }
  return items;
};
// deno-lint-ignore no-explicit-any
const propor = (sb: any, g: PlanGap, items = semana(g)) => runProposeTrainingPlan(sb, U,
  { period_start: g.from, period_end: g.to, race_id: g.raceId, summary: "Semana da prova", items }, null, null, null, { from: g.from, to: g.to, raceId: g.raceId });
// deno-lint-ignore no-explicit-any
const gravados = (sb: any) => sb.tables.coach_plan_items.filter((i: any) => i.plan_id !== "bloco");

for (const n of [3, 5, 7, 8]) {
  Deno.test(`a prova a ${n} dias: oferece de amanhã à véspera, e a proposta grava-se`, async () => {
    const sb = mundo(n);
    const g = (await currentPlanGap(sb, U, HOJE))!;
    assertEquals([g.raceId, g.from, g.to], ["r1", dia(1), dia(n - 1)]);
    const turno = buildPlanGapTurn(g);
    assertStringIncludes(turno, `de ${dia(n - 2)} a ${dia(n - 1)} só ativação curta (training_type=ativacao, 3 a 5 km) ou descanso com nota, sem ginásio`);
    assertStringIncludes(turno, "não prometas outra semana, que a seguir é a prova");
    assert(!turno.includes("a seguinte vem quando"));
    assertStringIncludes(await propor(sb, g), `Plano criado com ${n - 1} treino(s), de ${dia(1)} a ${dia(n - 1)}`);
    assertEquals(gravados(sb).length, n - 1);
    assertEquals(sb.tables.coach_plans.filter((p: { status: string }) => p.status === "aceite").length, 1);
    // Proposta por decidir: não se volta a oferecer.
    assertEquals(await currentPlanGap(sb, U, HOJE), null);
  });
}

Deno.test("as regras dos dias antes da prova continuam a valer na semana dela", async () => {
  const sb = mundo(5), g = (await currentPlanGap(sb, U, HOJE))!;
  for (const mau of [{ kind: "ginasio", notes: "Core." }, { kind: "corrida", training_type: "intervalos", target_distance_km: 6 }]) {
    assertStringIncludes(await propor(sb, g, [{ planned_date: dia(3), ...mau }]), "só ativação curta (training_type=ativacao) ou descanso");
  }
  assertEquals(gravados(sb), []);
});

Deno.test("a 2 dias, na véspera, no dia e depois não oferece; o chip de uma oferta já feita ainda vale a 2 dias", async () => {
  for (const n of [2, 1, 0, -1]) assertEquals(await currentPlanGap(mundo(n), U, HOJE), null, `a ${n}`);
  const chip = (n: number) => currentPlanResume(mundo(n), U, Date.now(), HOJE, PLAN_GAP_CHIP_MIN_RACE_DAYS);
  const g = (await chip(2))!.resume.gap!;
  assertEquals([g.from, g.to], [dia(1), dia(1)]);
  assertStringIncludes(await propor(mundo(2), g), "Plano criado com 1 treino(s)");
  for (const n of [1, 0]) assertEquals(await chip(n), null);
});

Deno.test("outra prova hoje ou amanhã também cala a oferta; com ela a passar, a semana volta", async () => {
  const outra = (n: number) => [{ id: "r2", user_id: U, name: "Treino", date: dia(n), status: "agendada", race_priority: "c", distance_km: 5 }];
  for (const n of [0, 1]) assertEquals(await currentPlanGap(mundo(30, [], outra(n)), U, HOJE), null);
  assertEquals((await currentPlanGap(mundo(30, [], outra(2)), U, HOJE))?.raceId, "r1");
  assertEquals((await currentPlanGap(mundo(30, [], outra(-1)), U, HOJE))?.from, dia(1));
});

Deno.test("o chip pede o limite dele (a ligação no handler)", async () => {
  const src = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  assertStringIncludes(src, "const cand = await currentPlanResume(sb, userId, Date.now(), lisbonTodayISO(), PLAN_GAP_CHIP_MIN_RACE_DAYS);");
});
