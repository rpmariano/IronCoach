// A falha de plano antes da prova no coach-chat (pedido do Rui, 2026-12-07): o
// turno plan_resume dela com outro texto, o chip que propõe uma semana, e o
// balanço da semana que deixa de dizer «cumpriste o plano» e oferece a seguinte.
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import {
  buildPlanGapTurn,
  buildProactiveInstruction,
  parsePlanContinuation,
  PLAN_GAP_DETAILS_PREFIX,
  PLAN_GAP_INSTRUCTION,
  runProposeTrainingPlan,
} from "./index.ts";
import { FakeFoodsDb } from "../analyze-meal/foodsTestkit.ts";
import { detectPlanGap, planGapCandidate } from "../_shared/formulas/planGap.ts";
import { PLAN_RESUME_LATER, PLAN_RESUME_SEND, planGapFacts } from "../_shared/formulas/planResume.ts";

const RACE = "ab21f00a-e15e-407c-b4c3-e3068bf42a48";
const GAP = detectPlanGap({
  races: [{ id: RACE, name: "Meia de Cascais", date: "2027-02-07", status: "agendada" }],
  acceptedPlans: [{ race_id: RACE, period_end: "2027-02-07", items: [{ planned_date: "2026-12-04", kind: "ginasio", status: "pendente" }] }],
  pendingTrainingPlans: 0,
}, "2026-12-07")!;

Deno.test("plan_resume da falha de plano: outro texto, com os factos no Contexto; a cadeia fica com o dela", () => {
  const details = `${PLAN_GAP_DETAILS_PREFIX}${planGapFacts(GAP)}.`;
  const gapTurn = buildProactiveInstruction("plan_resume", details);
  assertStringIncludes(gapTurn, PLAN_GAP_INSTRUCTION);
  assertStringIncludes(gapTurn, "Contexto: FALTA PLANO ATÉ À PROVA: o plano aceite tem treinos até 4/12; prova: Meia de Cascais a 7/2; semana que falta preparar: 8 a 14/12.");
  assertStringIncludes(PLAN_GAP_INSTRUCTION, "NÃO proponhas o plano neste turno");
  assertStringIncludes(PLAN_GAP_INSTRUCTION, `«${PLAN_RESUME_SEND}» e «${PLAN_RESUME_LATER}»`);
  // A cadeia a meio continua com o texto dela.
  const chain = buildProactiveInstruction("plan_resume", null);
  assert(!chain.includes(PLAN_GAP_INSTRUCTION));
  assertStringIncludes(chain, "O plano em partes dele ficou a meio");
});

Deno.test("o chip na falha de plano: propõe UMA semana com a prova, sem plan_until — e não é uma cadeia de partes", () => {
  const t = buildPlanGapTurn(GAP);
  assertStringIncludes(t, "Propõe JÁ, com propose_training_plan, só os treinos de 2026-12-08 a 2026-12-14");
  assertStringIncludes(t, `period_start=2026-12-08, period_end=2026-12-14 e race_id=${RACE}`);
  assertStringIncludes(t, "uma semana só, sem plan_until");
  assertStringIncludes(t, "o perfil de carga que ele escolheu para a prova, o estado de dor ou lesão, as regras de carga e o que ele fez");
  // O candidato não passa por parsePlanContinuation (part 1): o chip segue pelo turno da semana que falta.
  assertEquals(parsePlanContinuation(planGapCandidate(GAP, "2026-12-07T18:00:00.000Z").resume), null);
});

Deno.test("o balanço da semana com a falha de plano: nunca «plano cumprido», oferece a semana seguinte", () => {
  const wr = buildProactiveInstruction("week_review", `Semana cumprida a 100%: sim. ${PLAN_GAP_DETAILS_PREFIX}${planGapFacts(GAP)}.`);
  assertStringIncludes(wr, `Se o Contexto trouxer "FALTA PLANO ATÉ À PROVA"`);
  assertStringIncludes(wr, "nunca digas que o plano está cumprido, completo ou terminado");
  assertStringIncludes(wr, "pergunta se lha preparas já");
  assertStringIncludes(wr, `«${PLAN_RESUME_SEND}» e «${PLAN_RESUME_LATER}»`);
  // O prefixo do Contexto é o mesmo que a regra cita.
  assertEquals(PLAN_GAP_DETAILS_PREFIX.trim(), "FALTA PLANO ATÉ À PROVA:");
});

Deno.test("a ligação: o turno, o chip, o balanço, as sugestões e o registo", async () => {
  const src = (await Deno.readTextFile(new URL("./index.ts", import.meta.url))).replace(/\r\n/g, "\n");
  // O chip: a falha de plano não passa por parsePlanContinuation.
  assertStringIncludes(src, "if (cand.resume.gap) planGapAsked = cand.resume.gap;");
  assertStringIncludes(src, "const planResumeSendStale = chipText === PLAN_RESUME_SEND.toLowerCase() && !planResumeAsked && !planGapAsked;");
  assertStringIncludes(src, "if (planContinuationIn || planGapAsked) body.is_plan_checkin = true;");
  assertStringIncludes(src, "if (planGapAsked) finalSystemInstruction += \"\\n\\n\" + buildPlanGapTurn(planGapAsked);");
  // O turno plan_resume e o balanço leem a falha; os factos do plano a meio só na cadeia.
  assertStringIncludes(src, "?? (proactiveTrigger === \"week_review\" ? await currentPlanGap(sb, userId, lisbonTodayISO()) : null);");
  assertStringIncludes(src, "if (planResumeTurn && !planResumeTurn.resume.gap) finalSystemInstruction += \"\\n\\nPLANO A MEIO: \"");
  // As duas respostas também no balanço com a falha, e a oferta fica entregue (o chip precisa dela).
  assertStringIncludes(src, "if (proactiveTrigger === \"plan_resume\" || (proactiveTrigger === \"week_review\" && turnPlanGap)) suggestions = [PLAN_RESUME_SEND, PLAN_RESUME_LATER];");
  assertStringIncludes(src, "await recordProactiveDelivered(sb, userId, \"plan_resume\", planGapKey(turnPlanGap.raceId, turnPlanGap.planEnd));");
  // O guarda da semana no servidor (revisão de 93a81625): o chip passa a semana ao propose.
  assertStringIncludes(src, "planGapAsked ? { from: planGapAsked.from, to: planGapAsked.to, raceId: planGapAsked.raceId } : null);");
});

Deno.test("o guarda da semana no runProposeTrainingPlan: fora da semana, outro período, plan_until ou outra prova — recusado", async () => {
  const sb = new FakeFoodsDb();
  const week = { from: "2026-12-08", to: "2026-12-14", raceId: RACE };
  const base = {
    period_start: "2026-12-08", period_end: "2026-12-14", race_id: RACE, summary: "Semana de base.",
    items: [{ planned_date: "2026-12-09", kind: "corrida", training_type: "continuo", target_distance_km: 6 }],
  };
  const run = (args: Record<string, unknown>) => runProposeTrainingPlan(sb, "u1", args, null, null, null, week);
  assertStringIncludes(await run({ ...base, items: [...base.items, { planned_date: "2026-12-15", kind: "corrida", training_type: "longo", target_distance_km: 10 }] }),
    "Erro: esta proposta é só a semana de 2026-12-08 a 2026-12-14 — os treinos vão de 2026-12-09 a 2026-12-15.");
  assertStringIncludes(await run({ ...base, period_end: "2027-02-07" }), "Erro: esta proposta é a semana de 2026-12-08 a 2026-12-14 — period_start=2026-12-08 e period_end=2026-12-14");
  assertStringIncludes(await run({ ...base, plan_until: "2027-02-07" }), "Erro: esta proposta é uma semana só — sem plan_until");
  assertStringIncludes(await run({ ...base, race_id: null }), `Erro: esta semana é da preparação da prova — race_id=${RACE}`);
  // Sem a semana (um turno normal), o guarda não se aplica.
  const free = await runProposeTrainingPlan(sb, "u1", { ...base, period_end: "2026-12-10", items: [{ planned_date: "2026-12-09", kind: "descanso" }] }, null, null, null, null);
  assert(!free.includes("esta proposta é só a semana"));
});
