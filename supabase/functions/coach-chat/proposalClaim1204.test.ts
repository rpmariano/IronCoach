// Incidente de 2026-12-04 (Rui, 12:35-12:36 UTC): «Quero antecipar o ginásio
// para hoje». Na ronda 0 ela disse que mudou o plano sem chamar o
// propose_training_plan; a guarda do #112 corrigiu, e na ronda 1 voltou a não o
// chamar e respondeu a frase abaixo. O strip final não a conhecia, e ficou.
// Revisão do ee18c74b: os regex apanhavam frases legítimas — os negativos dela
// estão todos aqui.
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
const NONE = { plan: false, goals: false, sent: false, change: false };

Deno.test("12-04: a frase exata é uma afirmação de envio e de alteração", () => {
  assertEquals(claimedProposals(RUI_1236), { plan: true, goals: false, sent: true, change: true });
  assertEquals(claimedProposals("Antecipei a sessão de ginásio para hoje.").change, true);
  assertEquals(claimedProposals("E passei o descanso para amanhã.").change, true);
  assertEquals(claimedProposals("Submeti a proposta de alteração ao plano.").sent, true);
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

Deno.test("12-04: verbos de alteração — antecipei, adiei, desloquei; passei/movi/mudei X para (dia); troquei com o de (dia) / por (treino)", () => {
  for (const s of [
    "Antecipei a sessão de ginásio para hoje.",
    "Antecipámos o treino de força.",
    "Adiei o longo para domingo.",
    "Adiámos a rodagem.",
    "Desloquei a corrida de hoje.",
    "Passei o descanso para amanhã.",
    "Movi o longo para sábado.",
    "Mudei o ginásio para hoje.",
    "Mudei a sessão de séries para a próxima quinta.",
    "Troquei o treino de quinta com o de sexta.",
    "Troquei a rodagem por descanso.",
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
  ]) assertEquals(claimedProposals(s), NONE, s);
});

Deno.test("revisão do ee18c74b: as frases legítimas da revisão não são apanhadas", () => {
  for (const s of [
    // O objeto não passa «que» nem pontuação; «antecipei-te que» é avisar.
    "Antecipei-te que o longo de domingo ia custar.",
    "Passei pela tua corrida de hoje com atenção.",
    "Passei a tua sessão em revista com cuidado.",
    // «com» e «por» soltos já não contam.
    "Passámos o longo com calma.",
    "Passei o treino de sexta com tranquilidade.",
    // «proposta de jantar» é uma sugestão de refeição.
    "Aqui tens uma proposta de jantar: arroz e frango.",
    "Está aqui a proposta de almoço para amanhã.",
    "Tens aqui uma proposta para o pequeno-almoço.",
  ]) assertEquals(claimedProposals(s), NONE, s);
});

Deno.test("12-04: outras frases legítimas não são apanhadas", () => {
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
  ]) assertEquals(claimedProposals(s), NONE, s);
});

Deno.test("12-04: o strip tira as duas frases do caso", () => {
  const text = "Boa ideia, com a tua semana isso encaixa bem. " + RUI_1236;
  assertEquals(stripProposalClaims(text, plan), "Boa ideia, com a tua semana isso encaixa bem.");
});

Deno.test("12-04: a rede final — o caso exato fica com a resposta honesta", () => {
  assertEquals(PROPOSAL_NOT_SENT_TEXT, "Não consegui preparar a proposta agora. Pede-me outra vez e eu envio-a para aceitares.");
  // Com o envio dito («Submeti a proposta»), mesmo sem o pedido.
  assertEquals(honestProposalReply(RUI_1236, plan), PROPOSAL_NOT_SENT_TEXT);
  assertEquals(honestProposalReply(RUI_1236, plan, true), PROPOSAL_NOT_SENT_TEXT);
  // Com o pedido do atleta: o que sobra só fala da proposta, ou é quase nada.
  assertEquals(honestProposalReply("Passei o descanso para amanhã. Vê a proposta e aceita.", plan, true), PROPOSAL_NOT_SENT_TEXT);
  assertEquals(honestProposalReply("Passei o descanso para amanhã. Boa!", plan, true), PROPOSAL_NOT_SENT_TEXT);
  // Com uma resposta a sério à volta, só saem as frases.
  const long = "Hoje tens energia e a semana está leve, por isso faz sentido treinar força agora e descansar amanhã antes do longo. " + RUI_1236;
  assertEquals(honestProposalReply(long, plan, true), "Hoje tens energia e a semana está leve, por isso faz sentido treinar força agora e descansar amanhã antes do longo.");
  // Sem afirmações, nada muda.
  assertEquals(honestProposalReply("Faz sentido antecipar o ginásio.", plan, true), "Faz sentido antecipar o ginásio.");
  // Só de objetivos: como antes, nunca a frase do plano.
  assertEquals(honestProposalReply("Enviei-te a proposta de objetivos.", { plan: false, goals: true }), "Enviei-te a proposta de objetivos.");
});

Deno.test("revisão do ee18c74b: uma alteração detetada sem pedido nunca troca a resposta, e o conselho fica", () => {
  const dor = "Mudei o treino de quinta para sexta. Confirma amanhã se a dor passou.";
  // Sem o pedido: só sai a frase.
  assertEquals(honestProposalReply(dor, plan, false), "Confirma amanhã se a dor passou.");
  // Com o pedido: «confirma» já não é uma frase presa à proposta — o conselho fica.
  assertEquals(honestProposalReply(dor, plan, true), "Confirma amanhã se a dor passou.");
  // Sem o pedido e sem envio: nem «Boa!» nem uma frase sobre a proposta trocam a resposta.
  assertEquals(honestProposalReply("Passei o descanso para amanhã. Boa!", plan, false), "Boa!");
  assertEquals(honestProposalReply("Passei o descanso para amanhã. Revê e aceita.", plan, false), "Revê e aceita.");
  // E se não sobrar nada, fica o texto (como antes).
  assertEquals(honestProposalReply("Passei o descanso para amanhã.", plan, false), "Passei o descanso para amanhã.");
});

Deno.test("12-04: o atleta pediu uma alteração ao plano (força a ferramenta na correção)", () => {
  for (const m of [
    "Quero antecipar o ginásio para hoje",
    "Passa o longo para domingo, pode ser?",
    "Podes adiar a rodagem?",
    "muda o treino de amanhã para quinta",
    "Olá Carol. Troca o ginásio de hoje com o de amanhã",
    "Consegues passar a sessão de força para sábado?",
    "Faz-me um plano para a semana",
  ]) assert(athleteAskedPlanChange(m, "E", false), m);
  assert(athleteAskedPlanChange("qualquer coisa", "F_PLAN", false));
});

Deno.test("revisão do ee18c74b: verbo comum com «hoje» não é um pedido de alteração", () => {
  for (const m of [
    "Aumentei a proteína hoje, está bem?",
    "Passo hoje pelo ginásio?",
    "Tirei o dia de hoje para descansar, fiz bem?",
    "Meti mais sal na comida hoje",
    "Juntei-me ao grupo de corrida hoje",
    "Reduzi o café esta semana",
    "Passei bem a noite, hoje estou pronto",
    "Como correu a minha semana?",
    "Obrigado pela ajuda",
    // Um pedido sem treino, ou um treino sem destino (com um verbo que não o diz).
    "Quero mudar para amanhã",
    "Passa o ginásio",
  ]) assert(!athleteAskedPlanChange(m, "E", false), m);
  assert(!athleteAskedPlanChange("Quero antecipar o ginásio para hoje", "E", true));
  assert(!athleteAskedPlanChange("Quero antecipar o ginásio para hoje", "D", false));
  assert(!athleteAskedPlanChange("Recusei o plano.", "D", false));
});

Deno.test("12-04: a ronda forçada — modo ANY, só o propose_training_plan, só nessa ronda, com rede para um 400", async () => {
  assertEquals(FORCED_PROPOSE_TOOL_CONFIG, { function_calling_config: { mode: "ANY", allowed_function_names: ["propose_training_plan"] } });
  const src = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  assertStringIncludes(src, "...(withTools && forceProposeTool ? { tool_config: FORCED_PROPOSE_TOOL_CONFIG } : {}),");
  assertStringIncludes(src, "forceProposeTool = missing.plan && !forcedToolRejected && athleteAskedPlanChange(message, turnCase, !!proactiveTrigger);");
  assert(/\/\/ A ferramenta só se força numa ronda\.\r?\n\s+forceProposeTool = false;/.test(src));
  assertStringIncludes(src, "if (forcedThisRound && geminiRes.status === 400 && hasTimeFor(chatDeadline)) {");
  // A rede final sabe se o atleta pediu.
  assertStringIncludes(src, "const stripped = honestProposalReply(replyText, unsent, athleteAskedPlanChange(message, turnCase, !!proactiveTrigger));");
});
