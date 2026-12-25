/* Escrever a meio de um plano em partes: ele aceita a semana de 25 a 31/12, vê a de 1 a 7/1 e pede uma troca nela.
   Até 2026-12-25 a proposta nova recusava as duas, e a semana já aceite perdia-se sem aviso. */
import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { FakeFoodsDb } from "../analyze-meal/foodsTestkit.ts";
import { buildPlanContext, nextPlanContinuation, readProposal, runProposeTrainingPlan } from "./index.ts";

const U = "u1", RACE = "2099-02-07";
const corrida = (planned_date: string, over = {}) => ({ planned_date, kind: "corrida", training_type: "continuo", target_distance_km: 6, ...over });
const S1 = ["2098-12-25", "2098-12-27", "2098-12-31"], S2 = ["2099-01-01", "2099-01-03", "2099-01-05"];
// deno-lint-ignore no-explicit-any
const mundo = (over: Record<string, any> = {}): any => {
  const d = new FakeFoodsDb();
  const plano = (id: string, from: string, to: string) => ({ id, user_id: U, status: "proposto", race_id: "r1", accepted_at: null, period_start: from, period_end: to, ...over[id] });
  const itens = (id: string, dias: string[]) => dias.map((x) => ({ id: `${id}-${x}`, plan_id: id, user_id: U, status: "pendente", ...corrida(x) }));
  Object.assign(d.tables, {
    coach_plans: [plano("p1", "2098-12-25", "2098-12-31"), plano("p2", "2099-01-01", "2099-01-07")],
    coach_plan_items: [...itens("p1", S1), ...itens("p2", S2)],
    coach_messages: [], runs: [], profiles: [{ id: U }],
    race_events: [{ id: "r1", user_id: U, name: "Meia", date: RACE, status: "agendada", race_priority: "a", distance_km: 21.1 }],
  });
  return d;
};
const pedido = (dias: string[], over = {}) => ({ period_start: dias[0], period_end: RACE, race_id: "r1", summary: "Semana", items: dias.map((d) => corrida(d)), ...over });
// deno-lint-ignore no-explicit-any
const estado = (sb: any) => Object.fromEntries(sb.tables.coach_plans.map((p: any) => [["p1", "p2"].includes(p.id) ? p.id : "nova", p.status]));
// deno-lint-ignore no-explicit-any
const nova = (sb: any) => sb.tables.coach_plans.find((p: any) => !["p1", "p2"].includes(p.id));

Deno.test("trocar a segunda semana: a que ele aceitou fica, e a nova é a última parte", async () => {
  // Venha como vier no pedido: até à prova, com plan_until, sem a prova, ou a começar na semana aceite.
  for (const over of [{}, { plan_until: "2099-01-14" }, { race_id: null }, { period_start: "2098-12-25" }, { period_start: "2099-01-02", items: [corrida("2099-01-02"), corrida("2099-01-05")] }, { replace_active_plan: true }]) {
    const sb = mundo(), args = pedido(S2, over);
    assertStringIncludes(await runProposeTrainingPlan(sb, U, args), "Plano criado");
    assertEquals(estado(sb), { p1: "proposto", p2: "recusado", nova: "proposto" });
    const p = nova(sb);
    assertEquals([p.period_start, p.period_end, p.race_id, p.supersedes_plan_id ?? null], ["2099-01-01", "2099-01-07", "r1", null]);
    // deno-lint-ignore no-explicit-any
    assertEquals(sb.tables.coach_plan_items.filter((i: any) => i.plan_id === p.id && i.training_type === "prova"), []);
    assertEquals(nextPlanContinuation(args, null), null);
  }
});

Deno.test("um plano novo desde o início, a semana a seguir às duas, ou outra prova: recusa tudo, como sempre", async () => {
  const sb = mundo(), args = pedido(S1, { plan_until: "2099-01-07" });
  assertStringIncludes(await runProposeTrainingPlan(sb, U, args), "Plano criado");
  assertEquals(estado(sb), { p1: "recusado", p2: "recusado", nova: "proposto" });
  assertEquals(nextPlanContinuation(args, null)?.from, "2099-01-01");
  // Nunca ficam três em cadeia.
  const terceira = mundo();
  assertStringIncludes(await runProposeTrainingPlan(terceira, U, pedido(["2099-01-08", "2099-01-10"])), "Plano criado");
  assertEquals(estado(terceira), { p1: "recusado", p2: "recusado", nova: "proposto" });
  const outra = mundo({ p2: { race_id: null } });
  await runProposeTrainingPlan(outra, U, pedido(S2));
  assertEquals(estado(outra), { p1: "recusado", p2: "recusado", nova: "proposto" });
});

Deno.test("uma proposta velha nunca respondida é sempre recusada, também a da véspera", async () => {
  const sb = mundo({ p2: { status: "recusado" } });
  assertStringIncludes(await runProposeTrainingPlan(sb, U, pedido(S2)), "Plano criado");
  assertEquals(estado(sb), { p1: "recusado", p2: "recusado", nova: "proposto" });
  // A semana da prova por responder, e a recuperação pedida para o dia a seguir: sem a prova dela.
  const prova = mundo({ p1: { status: "recusado" }, p2: { period_start: "2099-02-01", period_end: RACE } });
  const dias = ["2099-02-08", "2099-02-10"];
  assertStringIncludes(await runProposeTrainingPlan(prova, U, pedido(dias, { race_id: undefined, period_end: "2099-02-14" })), "Plano criado");
  assertEquals([estado(prova), nova(prova).race_id ?? null], [{ p1: "recusado", p2: "recusado", nova: "proposto" }, null]);
});

Deno.test("dois pedidos da parte 2 ao mesmo tempo: a troca toma o lugar das duas, e a primeira semana fica", async () => {
  const sb = mundo();
  const p2 = sb.tables.coach_plans.find((p: { id: string }) => p.id === "p2");
  sb.tables.coach_plans.push({ ...p2, id: "p2x" });
  sb.tables.coach_plan_items.push({ id: "p2x-1", plan_id: "p2x", user_id: U, status: "pendente", ...corrida(S2[0]) });
  await runProposeTrainingPlan(sb, U, pedido(S2));
  // deno-lint-ignore no-explicit-any
  assertEquals(sb.tables.coach_plans.map((p: any) => p.status), ["proposto", "recusado", "recusado", "proposto"]);
});

Deno.test("a troca com treinos fora da semana diz à Carol qual é a semana, e não recusa nada", async () => {
  const sb = mundo();
  assertStringIncludes(await runProposeTrainingPlan(sb, U, pedido(["2099-01-03", "2099-01-09"], { period_start: "2099-01-01" })), "só os treinos de 2099-01-01 a 2099-01-07");
  assertEquals(estado(sb), { p1: "proposto", p2: "proposto" });
});

Deno.test("o contexto diz que semana está aceite provisoriamente, com os treinos das duas", async () => {
  const contexto = async (sb: unknown) => {
    const { items, halfAccepted, pair } = await readProposal(sb, U);
    return buildPlanContext(items, [], "2098-12-24", null, true, [], [], halfAccepted, pair)!;
  };
  const ctx = await contexto(mundo());
  assertStringIncludes(ctx, "de 2098-12-25 a 2098-12-31 já está ACEITE PROVISORIAMENTE; de 2099-01-01 a 2099-01-07 está por decidir");
  assertStringIncludes(ctx, 'period_start=2099-01-01, period_end=2099-01-07, race_id="r1" e sem plan_until');
  assertEquals([...S1, ...S2].every((d) => ctx.includes(`- ${d}: `)), true);
  // Uma só por decidir: a secção de sempre.
  const so = mundo({ p1: { status: "recusado" } });
  assertStringIncludes(await contexto(so), "PLANO PROPOSTO (aguarda aceitação do atleta");
});
