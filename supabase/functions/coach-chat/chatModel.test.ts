import { assert, assertEquals } from "jsr:@std/assert@1";
import { CHAT_PRIMARY_MODEL, chatAttemptMs, createChatModelRouter } from "./index.ts";
import { GEMINI_BUSY_FALLBACK_MODEL, GEMINI_FALLBACK_MODEL, GEMINI_MODEL } from "../_shared/geminiModel.ts";

// Incidente de 30-10-2026, 09:50: o principal do chat (então o alias
// gemini-flash-latest) ficou pendurado 98 s; o 3.6 deu 400; a rede do esquema
// repetiu a ronda 0 — e essa repetição voltou ao principal pendurado até aos
// 125 s. Ninguém recebeu resposta.

Deno.test("chat: o principal é o modelo fixo, não o alias flash-latest", () => {
  assertEquals(CHAT_PRIMARY_MODEL, GEMINI_MODEL);
  assert((CHAT_PRIMARY_MODEL as string) !== GEMINI_FALLBACK_MODEL);
});

Deno.test("chat: depois de cair no recurso, as chamadas seguintes do pedido ficam no recurso — nunca voltam ao principal pendurado", async () => {
  const calls: string[] = [];
  const send = (model: string) => {
    calls.push(model);
    if (model === CHAT_PRIMARY_MODEL) return Promise.reject(new Error("Não consegui responder a tempo."));
    return Promise.resolve(new Response('{"error":{"code":400}}', { status: 400 }));
  };
  const router = createChatModelRouter();
  const deadline = Date.now() + 125000;
  assertEquals((await router.send(send, deadline)).status, 400);
  assertEquals(router.onFallback, true);
  // A repetição sem o esquema (round--) e as rondas seguintes: no mesmo modelo.
  assertEquals((await router.send(send, deadline)).status, 400);
  assertEquals((await router.send(send, deadline)).status, 400);
  assertEquals(calls, [CHAT_PRIMARY_MODEL, GEMINI_BUSY_FALLBACK_MODEL, GEMINI_BUSY_FALLBACK_MODEL, GEMINI_BUSY_FALLBACK_MODEL]);
});

Deno.test("chat: sem cair no recurso, todas as rondas no principal; o alias só num 404", async () => {
  const calls: string[] = [];
  const ok = (model: string) => { calls.push(model); return Promise.resolve(new Response("{}")); };
  const router = createChatModelRouter();
  await router.send(ok, Date.now() + 60000);
  await router.send(ok, Date.now() + 60000);
  assertEquals(calls, [CHAT_PRIMARY_MODEL, CHAT_PRIMARY_MODEL]);
  assertEquals(router.onFallback, false);

  const gone: string[] = [];
  const r404 = (model: string) => {
    gone.push(model);
    return Promise.resolve(new Response("", { status: model === CHAT_PRIMARY_MODEL ? 404 : 200 }));
  };
  const router2 = createChatModelRouter();
  assertEquals((await router2.send(r404, Date.now() + 60000)).status, 200);
  assertEquals(gone, [CHAT_PRIMARY_MODEL, GEMINI_FALLBACK_MODEL]);
  // Um 503 ou um 400 nunca vão para o alias.
  const busy: string[] = [];
  const r503 = (model: string) => { busy.push(model); return Promise.resolve(new Response("", { status: 503 })); };
  await createChatModelRouter().send(r503, Date.now() + 60000);
  assert(!busy.includes(GEMINI_FALLBACK_MODEL), busy.join());
});

Deno.test("chat: uma ronda que não é de plano não espera 100 s pelo principal", () => {
  assert(chatAttemptMs(false) <= 60000);
  assertEquals(chatAttemptMs(true), 100000);
});

Deno.test("chat: o alias só num 404 da 1.ª chamada — numa ronda seguinte, um 404 não leva as thoughtSignature para outro modelo (R1 de 8715a0b0)", async () => {
  const calls: string[] = [];
  let n = 0;
  const send = (model: string) => {
    calls.push(model);
    n++;
    return Promise.resolve(new Response("", { status: n === 1 ? 200 : 404 }));
  };
  const router = createChatModelRouter();
  assertEquals((await router.send(send, Date.now() + 60000)).status, 200);
  assertEquals((await router.send(send, Date.now() + 60000)).status, 404);
  assertEquals(calls, [CHAT_PRIMARY_MODEL, CHAT_PRIMARY_MODEL]);
});

Deno.test("legenda da prova: tem a rede do 404 (geminiWithFallback), já que o modelo do chat deixou de ser o alias (R2 de 8715a0b0)", async () => {
  const src = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  const start = src.indexOf("async function generateRaceCaption(");
  const body = src.slice(start, src.indexOf("\n}", start));
  assert(body.includes("geminiWithFallback("), body.slice(0, 300));
  assert(!body.includes("withBusyFallback("), "sem a rede do 404");
});

// R3 de 8715a0b0: o 400 do 3.6 com o pedido real do Rui. A sonda passou com a
// config do chat; o histórico dele tem turnos «model» seguidos (as mensagens
// por iniciativa da Carol: …UMMUMMMU…). Junta-se cada sequência do mesmo papel
// num só turno — válido em qualquer modelo — e regista-se a forma do pedido.
import { describeRequestShape, normalizeChatContents } from "./index.ts";

Deno.test("normalizeChatContents: turnos seguidos do mesmo papel juntam-se num só; nada se perde", () => {
  const t = (role: string, text: string) => ({ role, parts: [{ text }] });
  const out = normalizeChatContents([t("user", "u1"), t("model", "m1"), t("model", "m2"), t("model", "m3"), t("user", "u2"), t("user", "u3")]);
  assertEquals(out.map((c) => c.role), ["user", "model", "user"]);
  assertEquals(out[1].parts, [{ text: "m1" }, { text: "m2" }, { text: "m3" }]);
  assertEquals(out[2].parts, [{ text: "u2" }, { text: "u3" }]);
  // A começar por «model»: uma abertura do atleta antes, para o 1.º turno ser dele.
  const m0 = normalizeChatContents([t("model", "olá"), t("user", "u")]);
  assertEquals(m0.map((c) => c.role), ["user", "model", "user"]);
  // Textos vazios não vão (uma parte vazia é um 400 genérico).
  assertEquals(normalizeChatContents([t("user", "a"), t("model", ""), t("user", "b")]).map((c) => c.role), ["user"]);
});

Deno.test("describeRequestShape: a forma do pedido, sem texto nenhum do atleta", () => {
  const contents = [
    { role: "user", parts: [{ text: "SEGREDO do atleta" }] },
    { role: "model", parts: [{ functionCall: { name: "x", args: {} }, thoughtSignature: "abc" }] },
    { role: "user", parts: [{ functionResponse: { name: "x", response: {} } }, { inline_data: { mime_type: "image/jpeg", data: "AAA" } }] },
  ];
  const s = describeRequestShape("gemini-3.6-flash", "SISTEMA", contents, [{ functionDeclarations: [] }]);
  assertEquals(s.model, "gemini-3.6-flash");
  assertEquals(s.contents, 3);
  assertEquals(s.roles, "UMU");
  assertEquals([s.thoughtSignatures, s.functionCalls, s.functionResponses, s.inlineData], [1, 1, 1, 1]);
  assertEquals(s.maxSameRoleRun, 1);
  assert(s.bytes.system > 0 && s.bytes.contents > 0 && s.bytes.tools > 0);
  assert(!JSON.stringify(s).includes("SEGREDO") && !JSON.stringify(s).includes("SISTEMA"));
});

// 31-10: o 3.6 (principal na troca temporária) dá 400 a pedidos reais do chat
// (system de 147 KB); repetir sem o esquema no mesmo modelo não chegava.
Deno.test("chat: um 400 do principal na 1.ª chamada salta para o outro modelo; a repetição sem esquema fica para se ele também der 400", async () => {
  const calls: string[] = [];
  const send = (model: string) => {
    calls.push(model);
    return Promise.resolve(new Response("", { status: model === CHAT_PRIMARY_MODEL ? 400 : 200 }));
  };
  const router = createChatModelRouter();
  assertEquals((await router.send(send, Date.now() + 60000)).status, 200);
  assertEquals(calls, [CHAT_PRIMARY_MODEL, GEMINI_BUSY_FALLBACK_MODEL]);
  assertEquals(router.onFallback, true);

  // Os dois dão 400: devolve-se o 400 do outro, e a repetição (sem esquema) fica nele.
  const both: string[] = [];
  const all400 = (model: string) => { both.push(model); return Promise.resolve(new Response("", { status: 400 })); };
  const r2 = createChatModelRouter();
  assertEquals((await r2.send(all400, Date.now() + 60000)).status, 400);
  assertEquals((await r2.send(all400, Date.now() + 60000)).status, 400);
  assertEquals(both, [CHAT_PRIMARY_MODEL, GEMINI_BUSY_FALLBACK_MODEL, GEMINI_BUSY_FALLBACK_MODEL]);

  // Numa ronda seguinte, um 400 não muda de modelo (thoughtSignature).
  let n = 0;
  const later: string[] = [];
  const r3 = createChatModelRouter();
  const thenFail = (model: string) => { later.push(model); n++; return Promise.resolve(new Response("", { status: n === 1 ? 200 : 400 })); };
  await r3.send(thenFail, Date.now() + 60000);
  assertEquals((await r3.send(thenFail, Date.now() + 60000)).status, 400);
  assertEquals(later, [CHAT_PRIMARY_MODEL, CHAT_PRIMARY_MODEL]);
});

// 31-10: o system instruction do chat chega aos 147 KB; para propor cortes
// mede-se por secção em cada pedido (sem o texto, só tamanhos).
import { promptSizeReport, staticDoctrineChars } from "./index.ts";

Deno.test("promptSizeReport: tamanhos por secção, do maior para o menor, sem as vazias nem texto", () => {
  const r = promptSizeReport({ a: "xx", b: null, c: "xxxx", d: "", e: undefined, f: "SEGREDO" });
  assertEquals(Object.entries(r), [["f", 7], ["c", 4], ["a", 2]]);
  assert(!JSON.stringify(r).includes("SEGREDO"));
  // A doutrina fixa (igual para todos os atletas) mede-se uma vez e é grande.
  assert(staticDoctrineChars() > 50000, String(staticDoctrineChars()));
});

Deno.test("handler: o tamanho do prompt por secção vai para o log em cada pedido (ligações no código)", async () => {
  const src = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  assert(src.includes('console.log("coach-chat prompt", JSON.stringify({'));
  assert(src.includes("memory: promptSizeReport(memoryNamed),"));
});

// Corte (1), 31-10-2026: a doutrina de plano e o propose_training_plan só em
// turnos de plano. Na dúvida, incluem-se: um pedido indireto não pode ficar sem ela.
import { athleteAskedPlanChange, buildSystemInstruction, needsPlanDoctrine, PLAN_DOCTRINE_STUB } from "./index.ts";

Deno.test("needsPlanDoctrine: pedidos de plano diretos e indiretos incluem a doutrina", () => {
  for (const m of [
    "Faz-me um plano para a meia", "o que faço esta semana?", "e amanhã, corro ou descanso?", "Posso ajustar os treinos?",
    "Tenho a maratona daqui a 6 semanas", "Preciso de mudar o ginásio de quinta", "Que treino faço hoje?", "o que como antes do longo?",
  ]) assert(needsPlanDoctrine(m, "E", false, null), m);
});

Deno.test("needsPlanDoctrine: pedir para mudar um treino inclui-a sempre, mesmo sem palavra de plano", () => {
  for (const m of [
    "Podes adiar a rodagem?", "Podes cancelar a rodagem?", "Antecipa o fartlek", "Adia as séries", "Quero cancelar a aula",
    "Passa a rodagem para sexta", "Podes trocar as séries de quinta com a rodagem de sábado?",
  ]) {
    assert(athleteAskedPlanChange(m, "E", false), m);
    assert(needsPlanDoctrine(m, "E", false, null), m);
    // Os casos só de leitura continuam sem ela.
    for (const c of ["B", "C", "D", "F_GOALS"] as const) assertEquals(needsPlanDoctrine(m, c, false, null), false, `${c}: ${m}`);
  }
  // Falar de um treino sem pedir mudança, ou mudar outra coisa, não a inclui.
  for (const m of ["A rodagem correu bem", "Adorei as séries", "Cancelei a aula", "Cancela a subscrição", "O que é o fartlek?", "Passa-me a receita"]) {
    assertEquals(needsPlanDoctrine(m, "E", false, null), false, m);
  }
});

Deno.test("needsPlanDoctrine: dor, doença, cansaço ou viagem (a doutrina de adaptação propõe um plano ajustado) incluem-na", () => {
  for (const m of ["Dói-me o joelho desde ontem", "Estou com gripe", "Ando muito cansado", "Vou viajar na quinta", "Tenho uma lesão no gémeo"]) {
    assert(needsPlanDoctrine(m, "E", false, null), m);
  }
});

Deno.test("needsPlanDoctrine: a resposta ao diagnóstico (sem palavra-chave) inclui-a pela última mensagem da Carol", () => {
  assert(needsPlanDoctrine("3, sem lactose", "E", false, "Antes de te preparar o plano: quantos dias por semana consegues treinar?"));
  assert(needsPlanDoctrine("sim, quero", "E", false, "Queres que te proponha a semana com mais um treino de força?"));
});

Deno.test("needsPlanDoctrine: casos de plano e continuações sempre; leitura só e conversa sem plano, não", () => {
  assert(needsPlanDoctrine("", "A", false, null));
  assert(needsPlanDoctrine("Muda a terça", "F_PLAN", false, null));
  assert(needsPlanDoctrine("", "E", true, null));
  assertEquals(needsPlanDoctrine("Aceitei o plano.", "C", false, null), false); // só leitura
  assertEquals(needsPlanDoctrine("Obrigada pela explicação do VO2máx", "E", false, "O VO2máx é o consumo máximo de oxigénio."), false);
  assertEquals(needsPlanDoctrine("Olá Carol!", "E", false, null), false);
});

Deno.test("buildSystemInstruction: sem a doutrina de plano vai o stub; por omissão vai tudo", () => {
  const bio = { height_cm: null, weight_kg: null, gender: null, birth_date: null, experience_level: null, resting_hr_bpm: null, dietary_restrictions: null, dietary_notes: null };
  const base = [null, bio, null, null, "", "", null, null, null, null, null, null] as const;
  // deno-lint-ignore no-explicit-any
  const full = (buildSystemInstruction as any)(...base);
  const pad: unknown[] = [...base];
  while (pad.length < 36) pad.push(undefined);
  // deno-lint-ignore no-explicit-any
  const lean = (buildSystemInstruction as any)(...pad, false);
  assert(full.includes("PLANOS COM MAIS DE 7 DIAS") && full.includes("DIAGNÓSTICO ANTES DE PROPOR OU EDITAR"));
  assert(!lean.includes("PLANOS COM MAIS DE 7 DIAS") && !lean.includes("DIAGNÓSTICO ANTES DE PROPOR OU EDITAR"));
  assert(lean.includes(PLAN_DOCTRINE_STUB));
  assert(full.length - lean.length > 10000, String(full.length - lean.length));
  // A nutrição (refeição pontual, save_meal_suggestions) fica nos dois.
  assert(lean.includes("SUGESTÕES ALIMENTARES E PLANO ALIMENTAR"));
});

Deno.test("handler: sem a doutrina de plano, o propose_training_plan não vai nas ferramentas (ligações no código)", async () => {
  const src = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  assert(src.includes("const planDoctrine = !readOnlyTurn && needsPlanDoctrine("));
  assert(src.includes('const planned = o.planDoctrine ? tools : withoutTool(tools, "propose_training_plan");'));
});

// 31-10-2026 (sonda): o 3.6 recusa mais de 10 ferramentas num pedido, e o 3.8
// passou a recusar o conjunto de 11 também. Teto no código, e o Troféu sai dos
// turnos de plano com inscrição ativa.
import { allowedToolsFor, chatToolsFor, MAX_TOOLS_PER_REQUEST, READ_TOOL_NAMES, SERIES_DEFERRED_NOTE, type TurnCase } from "./index.ts";
// O mesmo cálculo do handler: só leitura (proativo, fotos, revisão de metas…) ou o caso do turno.
const allowedFor = (turnCase: TurnCase, readOnly: boolean) => (readOnly ? new Set(READ_TOOL_NAMES) : allowedToolsFor(turnCase));

Deno.test("chatToolsFor: nunca mais de 10 ferramentas, em todas as combinações de turno × inscrição × fotos × plano", () => {
  assertEquals(MAX_TOOLS_PER_REQUEST, 10);
  for (const turnCase of ["A", "B", "C", "D", "F_PLAN", "F_GOALS", "E"] as const) {
    for (const seriesOn of [false, true]) {
      for (const photos of [false, true]) {
        for (const planDoctrine of [false, true]) {
          for (const readOnly of [false, true]) {
            const decls = chatToolsFor(allowedFor(turnCase, readOnly || photos), { seriesOn, photos, planDoctrine })[0].functionDeclarations;
            const names = decls.map((d: { name: string }) => d.name);
            const label = JSON.stringify({ turnCase, seriesOn, photos, planDoctrine, readOnly });
            assert(names.length <= MAX_TOOLS_PER_REQUEST, `${label}: ${names.length} ferramentas`);
            assertEquals(new Set(names).size, names.length, label);
            if (!planDoctrine) assert(!names.includes("propose_training_plan"), label);
            // Turno de plano com inscrição: o Troféu sai.
            if (planDoctrine && names.includes("propose_training_plan")) assert(!names.some((n: string) => n.startsWith("set_cup")), label);
          }
        }
      }
    }
  }
});

Deno.test("chatToolsFor: o caso do incidente — E com plano e inscrição ativa — fica com 9, sem o Troféu; sem plano, o Troféu fica", () => {
  const plan = chatToolsFor(allowedFor("E", false), { seriesOn: true, photos: false, planDoctrine: true })[0].functionDeclarations.map((d: { name: string }) => d.name);
  assertEquals(plan.length, 9);
  assert(plan.includes("propose_training_plan") && !plan.includes("set_cup_participation"));
  const chat = chatToolsFor(allowedFor("E", false), { seriesOn: true, photos: false, planDoctrine: false })[0].functionDeclarations.map((d: { name: string }) => d.name);
  assert(chat.includes("set_cup_participation") && chat.includes("set_cup_season_goal") && !chat.includes("propose_training_plan"));
  assert(SERIES_DEFERRED_NOTE.includes("mensagem seguinte"));
});

Deno.test("handler: as ferramentas vêm do chatToolsFor e o aviso do Troféu entra nos turnos de plano (ligações no código)", async () => {
  const src = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  assert(src.includes("const toolsBlockAll = chatToolsFor(allowedTools, {"));
  assert(src.includes(String.raw`if (planDoctrine && seriesToolsOn) finalSystemInstruction += "\n\n" + SERIES_DEFERRED_NOTE;`));
});
