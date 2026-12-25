/* Escrever a meio de um plano em partes: ele aceita a semana de 25 a 31/12, vê a de 1 a 7/1 e pede uma troca nela.
   Até 2026-12-25 a proposta nova recusava as duas, e a semana já aceite perdia-se sem aviso. */
import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { FakeFoodsDb } from "../analyze-meal/foodsTestkit.ts";
import { buildPlanContext, MEAL_PLAN_PROPOSED_RESULT, nextPlanContinuation, readProposal, runProposeTrainingPlan, runSaveMealSuggestions } from "./index.ts";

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
  // Venha como vier no pedido: até à prova, com plan_until ou sem a prova.
  for (const over of [{}, { plan_until: "2099-01-14" }, { race_id: null }, { replace_active_plan: true }]) {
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

Deno.test("mudar só alguns dias da segunda semana: erro com os treinos dela, sem recusar nem gravar nada; a semana inteira a seguir passa", async () => {
  const bloco = ["2099-01-01", "2099-01-03", "2099-01-05", "2099-01-07"];
  const parciais: [string[], Record<string, unknown>][] = [
    [["2099-01-03"], {}], [["2099-01-05"], {}], [["2099-01-07"], {}], [["2099-01-03", "2099-01-05"], {}],
    // A começar no dia da segunda, mas sem dizer os outros dias; e a semana toda a começar noutro dia.
    [["2099-01-05"], { period_start: "2099-01-01", period_end: "2099-01-07" }], [["2099-01-01"], {}], [S2, { period_start: "2098-12-25" }],
  ];
  for (const comBloco of [false, true]) for (const [dias, over] of parciais) {
    const sb = mundo();
    if (comBloco) {
      sb.tables.coach_plans.push({ id: "bloco", user_id: U, status: "aceite", race_id: "r1", accepted_at: "2098-12-01", period_start: "2098-12-01", period_end: RACE });
      sb.tables.coach_plan_items.push(...bloco.map((d) => ({ id: `b-${d}`, plan_id: "bloco", user_id: U, status: "pendente", ...corrida(d) })));
    }
    const antes = structuredClone(sb.tables);
    const erro = await runProposeTrainingPlan(sb, U, pedido(dias, over));
    assertStringIncludes(erro, "propõe-a toda, de 2099-01-01 a 2099-01-07");
    assertEquals(S2.every((d) => erro.includes(`- ${d}: continuo 6 km`)), true);
    assertEquals(sb.tables, antes);
    // Ela repete a semana inteira, com o que mudou: é a troca.
    assertStringIncludes(await runProposeTrainingPlan(sb, U, pedido([...new Set([...S2, ...dias])].sort())), "Plano criado");
    const { p1, p2 } = estado(sb), n = sb.tables.coach_plans.at(-1);
    assertEquals([p1, p2, n.status, n.period_start, n.period_end], ["proposto", "recusado", "proposto", "2099-01-01", "2099-01-07"]);
  }
});

Deno.test("um dia que deixa de ter treino vai como descanso, e a troca passa", async () => {
  const sb = mundo();
  const items = [{ planned_date: "2099-01-01", kind: "descanso", notes: "Descansa." }, corrida("2099-01-03"), corrida("2099-01-05")];
  assertStringIncludes(await runProposeTrainingPlan(sb, U, pedido(S2, { items })), "Plano criado");
  assertEquals(estado(sb), { p1: "proposto", p2: "recusado", nova: "proposto" });
});

const descanso = (d: string, over = {}) => ({ planned_date: d, kind: "descanso", notes: "Descansa.", ...over });

Deno.test("a segunda semana toda a descanso: erro com a primeira, e essa passa como plano de uma semana, sem prometer outra", async () => {
  for (const comBloco of [false, true]) for (const comProva of [true, false]) for (const refeicao of [false, true]) {
    const race_id = comProva ? "r1" : null, fim = comProva ? RACE : "2099-01-07";
    const sb = mundo({ p1: { race_id }, p2: { race_id } });
    if (!comProva) sb.tables.race_events = [];
    if (comBloco) {
      sb.tables.coach_plans.push({ id: "bloco", user_id: U, status: "aceite", race_id, accepted_at: "2098-12-01", period_start: "2098-12-01", period_end: RACE });
      sb.tables.coach_plan_items.push(...S2.map((d) => ({ id: `b-${d}`, plan_id: "bloco", user_id: U, status: "pendente", ...corrida(d) })));
    }
    const antes = structuredClone(sb.tables);
    const items = S2.map((d) => descanso(d, refeicao ? { notes: undefined, meal_suggestion: "Almoço: arroz" } : {}));
    const erro = await runProposeTrainingPlan(sb, U, pedido(S2, { race_id, period_end: "2099-01-07", items }));
    assertStringIncludes(erro, `period_start=2098-12-25, period_end=${fim}`);
    assertStringIncludes(erro, "não digas que mudaste");
    assertEquals([S1.every((d) => erro.includes(`- ${d}: continuo 6 km`)), S2.some((d) => erro.includes(`- ${d}:`))], [true, false]);
    assertEquals(sb.tables, antes);
    // O que o erro manda fazer passa à primeira.
    const args = pedido(S1, { race_id, period_end: fim });
    assertStringIncludes(await runProposeTrainingPlan(sb, U, args), "Plano criado");
    assertEquals([estado(sb).p1, estado(sb).p2, sb.tables.coach_plans.at(-1).status], ["recusado", "recusado", "proposto"]);
    assertEquals(nextPlanContinuation(args, null), null);
    // Nem a promessa antiga (a parte 2 a 1/1) se volta a ligar: o período não acaba na véspera dela.
    assertEquals(sb.tables.coach_plans.at(-1).period_end, fim);
  }
});

Deno.test("no turno da continuação, uma semana só de descanso não se grava, e a primeira fica", async () => {
  const CONT = { from: "2099-01-01", to: "2099-01-07", part: 2, of: 2, until: "2099-01-07" };
  const sb = mundo({ p2: { status: "recusado" } });
  sb.tables.coach_messages.push({ id: "m1", user_id: U, role: "model", created_at: "2098-12-24T10:00:00Z", plan_continuation: CONT });
  const antes = structuredClone(sb.tables);
  assertStringIncludes(await runProposeTrainingPlan(sb, U, pedido(S2, { period_end: "2099-01-07", items: S2.map((d) => descanso(d)) }), null, CONT), "Nada ficou gravado");
  assertEquals(sb.tables, antes);
});

Deno.test("a semana da prova, com o resto a descanso, continua a ser uma parte", async () => {
  const sb = mundo();
  sb.tables.race_events[0].date = "2099-01-07";
  assertStringIncludes(await runProposeTrainingPlan(sb, U, pedido(S2, { period_end: "2099-01-07", items: S2.map((d) => descanso(d)) })), "Plano criado");
  assertEquals(estado(sb), { p1: "proposto", p2: "recusado", nova: "proposto" });
});

Deno.test("com a primeira parte já passada não há par: um dia só da segunda segue a regra normal, também a descanso", async () => {
  const dia = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  // Hoje é o 1.º, o 3.º ou o último dia da segunda semana.
  for (const hoje of [0, 2, 6]) for (const alvo of [2, 4, 6]) for (const item of [corrida, descanso]) {
    const d = (n: number) => dia(n - hoje);
    const sb = mundo({ p1: { period_start: d(-7), period_end: d(-1) }, p2: { period_start: d(0), period_end: d(6) } });
    // deno-lint-ignore no-explicit-any
    sb.tables.coach_plan_items.forEach((i: any, k: number) => i.planned_date = i.plan_id === "p1" ? d(-7 + 2 * k) : d(2 * (k - S1.length)));
    // O contexto dela mostra a segunda, sem falar de partes.
    const { pair, items } = await readProposal(sb, U);
    assertEquals([pair, items.map((i) => i.planned_date)], [null, [d(0), d(2), d(4)]]);
    assertStringIncludes(await runProposeTrainingPlan(sb, U, pedido([d(alvo)], { items: [item(d(alvo))] })), "Plano criado");
    assertEquals(estado(sb), { p1: "recusado", p2: "recusado", nova: "proposto" });
  }
});

Deno.test("só refeições para a segunda semana, com duas partes por aceitar: ficam como estão, e não contam para o par", async () => {
  const sb = mundo();
  const r = await runSaveMealSuggestions(sb, U, { suggestions: ["2099-01-01", "2099-01-02", "2099-01-03"].map((date) => ({ date, meal: "Almoço: arroz e frango" })) });
  assertStringIncludes(r, MEAL_PLAN_PROPOSED_RESULT);
  assertEquals(estado(sb), { p1: "proposto", p2: "proposto", nova: "proposto" });
  assertStringIncludes(await runProposeTrainingPlan(sb, U, pedido(S2)), "Plano criado");
  // deno-lint-ignore no-explicit-any
  assertEquals(sb.tables.coach_plans.map((p: any) => p.status), ["proposto", "recusado", "proposto", "proposto"]);
});

Deno.test("um plano para outra prova na segunda semana não é troca: recusa as duas", async () => {
  for (const inicio of ["2099-01-01", "2099-01-03"]) {
    const sb = mundo();
    sb.tables.race_events.push({ id: "r2", user_id: U, name: "Trail", date: "2099-01-10", status: "agendada", race_priority: "a", distance_km: 15 });
    const args = pedido([inicio, "2099-01-05"], { race_id: "r2", period_end: "2099-01-10" });
    assertStringIncludes(await runProposeTrainingPlan(sb, U, args), "Plano criado");
    assertEquals([estado(sb), nova(sb).race_id, nova(sb).period_end], [{ p1: "recusado", p2: "recusado", nova: "proposto" }, "r2", "2099-01-10"]);
  }
});

/** A base com as primeiras `vezes` leituras de uma tabela a falhar. */
// deno-lint-ignore no-explicit-any
const comFalhas = (sb: any, tabela: string, vezes: number) => {
  let n = 0;
  return new Proxy(sb, {
    get: (alvo, k) => k !== "from" ? Reflect.get(alvo, k) : (t: string) => {
      const q = alvo.from(t);
      if (t !== tabela || n >= vezes) return q;
      n += 1;
      // deno-lint-ignore no-explicit-any
      const falha: any = new Proxy({}, { get: (_o, m) => m === "then" ? (ok: (r: unknown) => void) => ok({ data: null, error: { message: "rede" } }) : () => falha });
      return falha;
    },
  });
};

Deno.test("uma leitura que decide o que se recusa: falha uma vez e segue; falha duas e não recusa nem grava nada", async () => {
  const CONT = { from: "2099-01-01", to: "2099-01-07", part: 2, of: 2, until: "2099-01-07" };
  for (const tabela of ["coach_messages", "coach_plans"]) for (const vezes of [1, 2]) {
    const sb = mundo({ p2: { status: "recusado" } });
    sb.tables.coach_messages.push({ id: "m1", user_id: U, role: "model", created_at: "2098-12-24T10:00:00Z", plan_continuation: CONT });
    const antes = structuredClone(sb.tables);
    const r = await runProposeTrainingPlan(comFalhas(sb, tabela, vezes), U, pedido(S2, { period_end: "2099-01-07" }), null, CONT);
    if (vezes === 1) {
      assertStringIncludes(r, "Plano criado");
      assertEquals(estado(sb), { p1: "proposto", p2: "recusado", nova: "proposto" });
    } else {
      assertStringIncludes(r, "Nada foi gravado");
      assertEquals(sb.tables, antes);
    }
  }
});

Deno.test("a começar no dia da segunda sem um dos dias dela: diz qual falta, e não recusa nada", async () => {
  const sb = mundo();
  for (const dias of [["2099-01-03", "2099-01-05", "2099-01-07"], ["2099-01-03", "2099-01-09"]]) {
    assertStringIncludes(await runProposeTrainingPlan(sb, U, pedido(dias, { period_start: "2099-01-01" })), "Faltam os dias 2099-01-01");
  }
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
