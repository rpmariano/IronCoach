// A falha de plano antes da prova (pedido do Rui, 2026-12-07). Relógio congelado:
// cada teste dá o «hoje» à regra.
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { detectPlanGap, isPlanGapKey, isRaceWeekGap, PLAN_GAP_MIN_RACE_DAYS, planGapCandidate, planGapKey, type PlanGapInput } from "./planGap.ts";
import { PLAN_RESUME_TRIGGER, planGapFacts, planGapPushMessage, planResumePushMessage } from "./planResume.ts";

const RACE = "ab21f00a-e15e-407c-b4c3-e3068bf42a48";
const CASCAIS = { id: RACE, name: "Meia de Cascais", date: "2027-02-07", status: "agendada" };
const item = (planned_date: string, kind: string, extra: Record<string, unknown> = {}) => ({ planned_date, kind, status: "pendente", ...extra });

/** O caso do Rui: o plano 862f9f66 (30/11 a 7/2, ligado à Meia de Cascais) com
 *  treinos só até 4/12 (o ginásio trocado na sexta), descansos até 6/12, e o item da prova. */
const RUI: PlanGapInput = {
  races: [CASCAIS],
  acceptedPlans: [{
    race_id: RACE,
    period_end: "2027-02-07",
    items: [
      item("2026-12-01", "descanso"), item("2026-12-02", "descanso"), item("2026-12-03", "descanso"),
      item("2026-12-04", "ginasio"), item("2026-12-05", "descanso"), item("2026-12-06", "descanso"),
      item("2027-02-07", "corrida", { training_type: "prova" }),
    ],
  }],
  pendingTrainingPlans: 0,
};

Deno.test("planGap: o caso do Rui a 7/12 — treinos até 4/12, o plano até 6/12 (descansos), a semana de 8 a 14/12 até à Meia de Cascais", () => {
  assertEquals(detectPlanGap(RUI, "2026-12-07"), {
    raceId: RACE, raceName: "Meia de Cascais", raceDate: "2027-02-07", lastTraining: "2026-12-04", planEnd: "2026-12-06", from: "2026-12-08", to: "2026-12-14",
  });
});

Deno.test("planGap: a chave é a do estado do plano — igual de um dia para o outro, nova com mais uma semana aceite", () => {
  const a = detectPlanGap(RUI, "2026-12-07")!;
  const b = detectPlanGap(RUI, "2026-12-08")!;
  assertEquals(planGapKey(a.raceId, a.planEnd), `plan_resume:gap:${RACE}:2026-12-06`);
  assertEquals(planGapKey(b.raceId, b.planEnd), planGapKey(a.raceId, a.planEnd));
  // No dia seguinte, a semana anda um dia (de amanhã), a chave não.
  assertEquals([b.from, b.to], ["2026-12-09", "2026-12-15"]);
  assert(isPlanGapKey(planGapKey(a.raceId, a.planEnd)));
  assert(!isPlanGapKey("plan_resume:3f0c4a1e-0000-4000-8000-000000000000"));
  assertEquals(planGapKey(RACE, null), `plan_resume:gap:${RACE}:nenhum`);
});

Deno.test("planGap: o último treino é hoje — a semana começa amanhã", () => {
  const input = { ...RUI, acceptedPlans: [{ ...RUI.acceptedPlans[0], items: [...RUI.acceptedPlans[0].items, item("2026-12-07", "corrida")] }] };
  const g = detectPlanGap(input, "2026-12-07")!;
  assertEquals([g.lastTraining, g.planEnd, g.from, g.to], ["2026-12-07", "2026-12-07", "2026-12-08", "2026-12-14"]);
});

Deno.test("planGap: com treino à frente (amanhã ou depois), o plano não acabou — nada", () => {
  const withLast = (d: string) => ({ ...RUI, acceptedPlans: [{ ...RUI.acceptedPlans[0], items: [item("2026-12-04", "ginasio"), item(d, "corrida")] }] });
  assertEquals(detectPlanGap(withLast("2026-12-08"), "2026-12-07"), null);
  assertEquals(detectPlanGap(withLast("2026-12-09"), "2026-12-07"), null);
});

Deno.test("planGap: a semana começa depois do fim do plano contado como na app — descansos planeados ficam", () => {
  // Treinos até hoje e descansos até 10/12: a semana é de 11 a 17/12 (não se sobrepõe aos descansos).
  const input = { ...RUI, acceptedPlans: [{ ...RUI.acceptedPlans[0], items: [
    item("2026-12-07", "corrida"), item("2026-12-08", "descanso"), item("2026-12-09", "descanso"), item("2026-12-10", "descanso"),
    // Não contam: um só de refeições, um cancelado, e a prova.
    item("2026-12-12", "descanso", { categories: ["so-refeicoes"] }), item("2026-12-13", "corrida", { status: "cancelado" }),
    item("2027-02-07", "corrida", { training_type: "competicao" }),
  ] }] };
  const g = detectPlanGap(input, "2026-12-07")!;
  assertEquals([g.lastTraining, g.planEnd, g.from, g.to], ["2026-12-07", "2026-12-10", "2026-12-11", "2026-12-17"]);
  assertEquals(planGapKey(g.raceId, g.planEnd), `plan_resume:gap:${RACE}:2026-12-10`);
});

Deno.test("planGap: o plano acaba antes da prova (sem a prova ligada) — conta se acabou há pouco", () => {
  const input: PlanGapInput = {
    races: [CASCAIS],
    acceptedPlans: [{ race_id: null, period_end: "2026-12-06", items: [item("2026-12-05", "corrida"), item("2026-12-06", "corrida")] }],
    pendingTrainingPlans: 0,
  };
  const g = detectPlanGap(input, "2026-12-07")!;
  assertEquals([g.raceId, g.lastTraining, g.from, g.to], [RACE, "2026-12-06", "2026-12-08", "2026-12-14"]);
  // Um plano que acabou há mais de 14 dias e não é da prova não conta: sem plano, não se oferece.
  assertEquals(detectPlanGap({ ...input, acceptedPlans: [{ ...input.acceptedPlans[0], period_end: "2026-11-20" }] }, "2026-12-07"), null);
});

Deno.test("planGap: sem falha — proposta pendente, prova perto, sem prova, sem plano", () => {
  assertEquals(detectPlanGap({ ...RUI, pendingTrainingPlans: 1 }, "2026-12-07"), null);
  assertEquals(detectPlanGap({ ...RUI, recentlyRefusedTrainingPlans: 1 }, "2026-12-07"), null);
  // A prova a menos de 3 dias: mandam a véspera e a manhã dela.
  assertEquals(PLAN_GAP_MIN_RACE_DAYS, 3);
  const perto = (date: string) => detectPlanGap({ ...RUI, races: [{ ...CASCAIS, date }], acceptedPlans: [{ ...RUI.acceptedPlans[0], race_id: null, period_end: "2026-12-14" }] }, "2026-12-07");
  for (const d of ["2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09"]) assertEquals(perto(d), null, d);
  assertEquals([perto("2026-12-10")?.from, perto("2026-12-10")?.to], ["2026-12-08", "2026-12-09"]);
  assertEquals(detectPlanGap({ ...RUI, races: [] }, "2026-12-07"), null);
  assertEquals(detectPlanGap({ ...RUI, races: [{ ...CASCAIS, status: "concluida" }] }, "2026-12-07"), null);
  assertEquals(detectPlanGap({ ...RUI, acceptedPlans: [] }, "2026-12-07"), null);
});

Deno.test("planGap: o item da prova, os cancelados e os descansos não contam como treino", () => {
  const input = { ...RUI, acceptedPlans: [{ ...RUI.acceptedPlans[0], items: [
    item("2026-12-04", "ginasio"),
    item("2026-12-12", "corrida", { status: "cancelado" }),
    item("2026-12-13", "descanso"),
    item("2027-02-07", "corrida", { training_type: "prova" }),
  ] }] };
  // O descanso de 13/12 conta como plano: a semana começa a 14/12.
  const g = detectPlanGap(input, "2026-12-07")!;
  assertEquals([g.lastTraining, g.planEnd, g.from], ["2026-12-04", "2026-12-13", "2026-12-14"]);
  // Sem nenhum treino aceite: a semana começa amanhã, e a chave diz «nenhum».
  const none = detectPlanGap({ ...RUI, acceptedPlans: [{ ...RUI.acceptedPlans[0], items: [item("2027-02-07", "corrida", { training_type: "prova" })] }] }, "2026-12-07")!;
  assertEquals([none.lastTraining, none.planEnd, none.from], [null, null, "2026-12-08"]);
});

Deno.test("planGap: depois das duas semanas de uma cadeia (planResume.ts, MAX_PLAN_PARTS), dispara no dia do último treino", () => {
  // Duas partes aceites, de 26/10 a 8/11: o último treino é no sábado, 7/11, e domingo é descanso.
  const dias = Array.from({ length: 14 }, (_, n) => new Date(Date.parse("2026-10-26") + n * 86400000).toISOString().slice(0, 10));
  const semanas = (raceDate: string): PlanGapInput => ({
    races: [{ ...CASCAIS, date: raceDate }],
    acceptedPlans: [{ race_id: RACE, period_end: "2026-11-08", items: dias.map((d, n) => item(d, n === 13 ? "descanso" : "corrida")) }],
    pendingTrainingPlans: 0,
  });
  for (const d of ["2026-10-26", "2026-11-01", "2026-11-06"]) assertEquals(detectPlanGap(semanas("2026-12-24"), d), null, d);
  const g = detectPlanGap(semanas("2026-12-24"), "2026-11-07")!;
  assertEquals([g.lastTraining, g.planEnd, g.from, g.to], ["2026-11-07", "2026-11-08", "2026-11-09", "2026-11-15"]);
  // Com a prova logo a seguir, a oferta vai do fim do plano à véspera dela.
  for (const [prova, to] of [["2026-11-15", "2026-11-14"], ["2026-11-14", "2026-11-13"], ["2026-11-12", "2026-11-11"], ["2026-11-10", "2026-11-09"]]) {
    const w = detectPlanGap(semanas(prova), "2026-11-07")!;
    assertEquals([w.from, w.to, isRaceWeekGap(w)], ["2026-11-09", to, true], prova);
  }
  assert(!isRaceWeekGap(g));
  // Só falta a véspera: um dia, e não «9 a 9/11».
  assertStringIncludes(planGapFacts(detectPlanGap(semanas("2026-11-10"), "2026-11-07")!), "semana que falta preparar: 9/11");
});

Deno.test("planGap: a semana acaba na véspera da prova", () => {
  const input = { ...RUI, races: [{ ...CASCAIS, date: "2026-12-18" }], acceptedPlans: [{ ...RUI.acceptedPlans[0], period_end: "2026-12-18" }] };
  const g = detectPlanGap(input, "2026-12-07")!;
  assertEquals([g.from, g.to], ["2026-12-08", "2026-12-14"]);
  // O plano (descansos) até 9/12 e a prova a 16/12: a semana é de 10 a 15/12, não até 16.
  const late = detectPlanGap({
    ...input,
    races: [{ ...CASCAIS, date: "2026-12-16" }],
    acceptedPlans: [{ ...input.acceptedPlans[0], items: [item("2026-12-04", "corrida"), item("2026-12-09", "descanso")] }],
  }, "2026-12-07")!;
  assertEquals([late.from, late.to], ["2026-12-10", "2026-12-15"]);
});

Deno.test("planGap: sem prova ligada ao plano, a principal vem antes de uma de treino mais perto", () => {
  const treino = { id: "22222222-2222-2222-2222-222222222222", name: "Troféu", date: "2026-12-12", status: "agendada", race_priority: "c" };
  const semLigar = { ...RUI, acceptedPlans: [{ ...RUI.acceptedPlans[0], race_id: null, period_end: "2026-12-06" }] };
  assertEquals(detectPlanGap({ ...semLigar, races: [treino, CASCAIS] }, "2026-12-07")!.raceName, "Meia de Cascais");
  assertEquals(detectPlanGap({ ...semLigar, races: [treino] }, "2026-12-07")!.raceName, "Troféu");
});

Deno.test("planGap: a prova é a do plano aceite, não a primeira que vem", () => {
  const outra = { id: "11111111-1111-1111-1111-111111111111", name: "Corrida de Natal", date: "2026-12-20", status: "agendada" };
  assertEquals(detectPlanGap({ ...RUI, races: [outra, CASCAIS] }, "2026-12-07")!.raceName, "Meia de Cascais");
});

Deno.test("planGap: o candidato vai pelo canal do plano a meio, sem cadeia de partes", () => {
  const g = detectPlanGap(RUI, "2026-12-07")!;
  const c = planGapCandidate(g, "2026-12-07T18:00:00.000Z");
  assertEquals(c.trigger, PLAN_RESUME_TRIGGER);
  assertEquals(c.key, `plan_resume:gap:${RACE}:2026-12-06`);
  assertEquals([c.resume.part, c.resume.of], [1, 1]);
  assertEquals(c.resume.gap, g);
  assertEquals(c.raceId, null);
});

Deno.test("planGap: os factos do Contexto e a notificação (frase fixa dela)", () => {
  const g = detectPlanGap(RUI, "2026-12-07")!;
  assertEquals(planGapFacts(g), "o plano aceite tem treinos até 4/12; prova: Meia de Cascais a 7/2; semana que falta preparar: 8 a 14/12");
  const push = planGapPushMessage(g);
  assertEquals(push, {
    title: "Carol",
    body: "O teu plano tem treinos até 4/12, mas a prova (Meia de Cascais) é só a 7/2. Preparo-te a semana de 8 a 14/12 quando abrires a conversa.",
  });
  assertEquals(planResumePushMessage(planGapCandidate(g, "2026-12-07T18:00:00.000Z")), push);
  assertStringIncludes(planGapPushMessage({ ...g, lastTraining: null }).body, "Ainda não tens treinos marcados até à prova (Meia de Cascais), a 7/2.");
  // Sem gerúndio («quando» não é um).
  assert(!/\b\w+(?:ando|endo|indo)\b/.test((push.body + planGapFacts(g)).replace(/\bquando\b/g, "")));
});
