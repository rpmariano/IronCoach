// Incidente de 2026-12-04 (Rui, 12:35-12:36 UTC): «Quero antecipar o ginásio
// para hoje». Na ronda 0 ela disse que mudou o plano sem chamar o
// propose_training_plan; a guarda do #112 corrigiu, e na ronda 1 voltou a não o
// chamar e respondeu a frase abaixo. O strip final não a conhecia, e ficou.
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import {
  athleteAskedPlanChange,
  claimedProposals,
  FORCED_PROPOSE_TOOL_CONFIG,
  honestProposalReply,
  PROPOSAL_NOT_SENT_TEXT,
  stripProposalClaims,
} from "./index.ts";

const RUI_1236 = "Antecipei a sessão de ginásio para hoje e passei o descanso para amanhã. " +
  "Submeti a proposta de alteração ao plano para reveres e aceitares aqui no Coach.";
const plan = { plan: true, goals: false };

Deno.test("12-04: a frase exata é uma afirmação de envio e de alteração", () => {
  assertEquals(claimedProposals(RUI_1236), { plan: true, goals: false, sent: true, change: true });
});

Deno.test("12-04: verbos de envio — submeti, coloquei, pus, «está aqui a proposta»", () => {
  for (const s of [
    "Submeti a proposta de alteração ao plano.",
    "Já te submeti a proposta.",
    "Coloquei a proposta aqui no Coach para aceitares.",
    "Pus a proposta nova no Coach.",
    "Acabei de submeter a proposta.",
    "Está aqui a proposta para reveres.",
    "Tens aqui a proposta nova.",
    "Aqui está a proposta, vê se te parece bem.",
  ]) assertEquals(claimedProposals(s).sent, true, s);
});

Deno.test("12-04: verbos de alteração — antecipei, adiei, passei/movi/mudei X para (dia), troquei, desloquei", () => {
  for (const s of [
    "Antecipei a sessão de ginásio para hoje.",
    "Antecipámos o treino de força.",
    "Adiei o longo para domingo.",
    "Adiámos a rodagem.",
    "Passei o descanso para amanhã.",
    "Movi o longo para sábado.",
    "Mudei o ginásio para hoje.",
    "Mudei a sessão de séries para a próxima quinta.",
    "Troquei o treino de quinta com o de sexta.",
    "Troquei a rodagem por descanso.",
    "Desloquei a corrida de hoje.",
    "Já te passei o treino de intervalos para depois de amanhã.",
  ]) assertEquals(claimedProposals(s).change, true, s);
});

Deno.test("12-04: as exclusões continuam — negação, passado com data, referência", () => {
  for (const s of [
    "Não antecipei a sessão de ginásio: fica para quinta.",
    "Ainda não passei o descanso para amanhã — diz-me se queres.",
    "Nunca submeti a proposta, desculpa.",
    "Ontem passei o teu longo para domingo, lembras-te?",
    "O plano que mudei para ti na semana passada continua de pé.",
  ]) assertEquals(claimedProposals(s), { plan: false, goals: false, sent: false, change: false }, s);
});

Deno.test("12-04: frases legítimas não são apanhadas", () => {
  for (const s of [
    "Se quiseres, posso antecipar o ginásio para hoje.",
    "Queres que passe o descanso para amanhã?",
    "Proponho adiar o longo para domingo.",
    "Passaste o longo para domingo, e bem.",
    "Passei os olhos pelo teu treino de amanhã e está ótimo.",
    "Mudei de ideias: o melhor é descansares hoje.",
    "Antecipaste-te bem à chuva.",
    "A proposta está no Coach desde ontem.",
    "Tens o ginásio marcado para quinta.",
  ]) assertEquals(claimedProposals(s), { plan: false, goals: false, sent: false, change: false }, s);
});

Deno.test("12-04: o strip tira as duas frases do caso", () => {
  const text = "Boa ideia, com a tua semana isso encaixa bem. " + RUI_1236;
  assertEquals(stripProposalClaims(text, plan), "Boa ideia, com a tua semana isso encaixa bem.");
});

Deno.test("12-04: a rede final — o caso exato fica com a resposta honesta", () => {
  assertEquals(PROPOSAL_NOT_SENT_TEXT, "Não consegui preparar a proposta agora. Pede-me outra vez e eu envio-a para aceitares.");
  assertEquals(honestProposalReply(RUI_1236, plan), PROPOSAL_NOT_SENT_TEXT);
  // O que sobra só faz sentido com a proposta: honesta também.
  assertEquals(honestProposalReply("Passei o descanso para amanhã. Vê se te parece bem e aceita.", plan), PROPOSAL_NOT_SENT_TEXT);
  assertEquals(honestProposalReply("Passei o descanso para amanhã. Boa!", plan), PROPOSAL_NOT_SENT_TEXT);
  // Com uma resposta a sério à volta, só saem as frases.
  const long = "Hoje tens energia e a semana está leve, por isso faz sentido treinar força agora e descansar amanhã antes do longo. " + RUI_1236;
  assertEquals(honestProposalReply(long, plan), "Hoje tens energia e a semana está leve, por isso faz sentido treinar força agora e descansar amanhã antes do longo.");
  // Sem afirmações, nada muda.
  assertEquals(honestProposalReply("Faz sentido antecipar o ginásio.", plan), "Faz sentido antecipar o ginásio.");
  // Só de objetivos: como antes, nunca a frase do plano.
  assertEquals(honestProposalReply("Enviei-te a proposta de objetivos.", { plan: false, goals: true }), "Enviei-te a proposta de objetivos.");
});

Deno.test("12-04: o atleta pediu uma alteração ao plano (força a ferramenta na correção)", () => {
  assert(athleteAskedPlanChange("Quero antecipar o ginásio para hoje", "E", false));
  assert(athleteAskedPlanChange("Passa o longo para domingo, pode ser?", "E", false));
  assert(athleteAskedPlanChange("Podes adiar a rodagem?", "E", false));
  assert(athleteAskedPlanChange("Faz-me um plano para a semana", "E", false));
  assert(athleteAskedPlanChange("muda o treino de amanhã", "E", false));
  assert(athleteAskedPlanChange("qualquer coisa", "F_PLAN", false));
  // Não: uma pergunta sem alteração, um turno proativo, os casos só de leitura.
  assert(!athleteAskedPlanChange("Como correu a minha semana?", "E", false));
  assert(!athleteAskedPlanChange("Obrigado pela ajuda", "E", false));
  assert(!athleteAskedPlanChange("Quero antecipar o ginásio para hoje", "E", true));
  assert(!athleteAskedPlanChange("Quero antecipar o ginásio para hoje", "D", false));
  assert(!athleteAskedPlanChange("Recusei o plano.", "D", false));
});

Deno.test("12-04: a ronda forçada — modo ANY, só o propose_training_plan, só nessa ronda, com rede para um 400", async () => {
  assertEquals(FORCED_PROPOSE_TOOL_CONFIG, { function_calling_config: { mode: "ANY", allowed_function_names: ["propose_training_plan"] } });
  const src = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  assertStringIncludes(src, "...(withTools && forceProposeTool ? { tool_config: FORCED_PROPOSE_TOOL_CONFIG } : {}),");
  assertStringIncludes(src, "forceProposeTool = missing.plan && !forcedToolRejected && athleteAskedPlanChange(message, turnCase, !!proactiveTrigger);");
  // Desliga-se logo a seguir à resposta dessa ronda.
  assert(src.indexOf("// A ferramenta só se força numa ronda.\n      forceProposeTool = false;") > 0 ||
    src.indexOf("// A ferramenta só se força numa ronda.\r\n      forceProposeTool = false;") > 0);
  // Um 400 na ronda forçada repete-a sem o tool_config.
  assertStringIncludes(src, "if (forcedThisRound && geminiRes.status === 400 && hasTimeFor(chatDeadline)) {");
  // E a rede final usa a resposta honesta.
  assertStringIncludes(src, "const stripped = honestProposalReply(replyText, unsent);");
});
