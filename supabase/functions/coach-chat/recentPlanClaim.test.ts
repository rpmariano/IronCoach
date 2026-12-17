// Um plano aceite há menos de 48 h tornava verdade qualquer «antecipei o
// ginásio» (2026-12-13): com a data a gravar-se também nos ajustes, a guarda do
// incidente de 4/12 ficava cega a seguir a cada um. Aqui corre o handler a
// sério, com a rede (Supabase e Gemini) de mentira.
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { athleteAskedExplicitChange, athleteAskedPlanChange, changeClaimMayStand, chatResponseFormat, claimedProposals, forcedRoundReply, forcedToolConfigRejected, handler, sentClaimMayStand, PROPOSAL_NOT_SENT_TEXT, PROPOSAL_STILL_NOT_SENT_TEXT } from "./index.ts";

const USER = "11111111-1111-1111-1111-111111111111";
const ENV: Record<string, string> = {
  SUPABASE_URL: "http://supabase.test",
  SUPABASE_ANON_KEY: "anon",
  SUPABASE_SERVICE_ROLE_KEY: "service",
  GEMINI_API_KEY: "chave-de-teste",
};
// deno-lint-ignore no-explicit-any
type Json = any;

const ASKED = "Quero antecipar o ginásio para hoje";
const CLAIM = "Antecipei o ginásio para hoje.";
const ADJUSTED = "O plano já está ajustado à tua semana. Hoje é dia de rodagem leve, sem pressa.";

/** Um turno do chat: a mensagem dele, a resposta (sempre a mesma) dela, e há
 *  quantas horas aceitou o plano (null: nenhum). `pending`: uma proposta por
 *  decidir; `before`: a mensagem dele no turno anterior; `proactive`: um turno
 *  por iniciativa dela; `tool`: na ronda `toolAt` (0: a 1.ª) ela chama a
 *  ferramenta com isto; `then`: o que responde depois da 1.ª ronda.
 *  Devolve o que foi gravado e os pedidos ao Gemini. */
async function turn(
  message: string,
  reply: string,
  acceptedHoursAgo: number | null,
  { pending = false, before: lastUser = null, proactive = null, tool = null, toolAt = 0, then = reply, toolName = "propose_training_plan" }: {
    pending?: boolean; before?: string | null; proactive?: string | null; tool?: Json; toolAt?: number | "forced"; then?: string; toolName?: string;
  } = {},
) {
  const proposed: Json[] = [];
  const plan = (status: string, accepted_at: string | null) => ({
    id: "p1", user_id: USER, status, accepted_at, period_start: "2026-12-07", period_end: "2026-12-20",
    coach_plan_items: [{ kind: "corrida" }],
  });
  const acceptedAt = acceptedHoursAgo === null ? null : new Date(Date.now() - acceptedHoursAgo * 3600e3).toISOString();
  const sent: Json[] = [];
  let saved: string | null = null;
  const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });
  const realFetch = globalThis.fetch;
  const before = Object.keys(ENV).map((k) => [k, Deno.env.get(k)] as const);
  for (const [k, v] of Object.entries(ENV)) Deno.env.set(k, v);
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input instanceof Request ? input : String(input), init);
    const url = new URL(req.url);
    const one = !!req.headers.get("accept")?.includes("vnd.pgrst.object");
    if (url.hostname.includes("googleapis")) {
      const body = await req.json();
      sent.push(body);
      const forcedReq = body.tool_config?.function_calling_config?.mode === "ANY";
      // Como a API a sério (2026-12-17): o modo ANY com o JSON é um 400.
      if (forcedReq && body.generationConfig?.response_mime_type === "application/json") {
        return json({ error: { code: 400, status: "INVALID_ARGUMENT", message: "Forced function calling (ANY mode) with a response mime type: 'application/json' is unsupported" } }, 400);
      }
      if (tool && (toolAt === "forced" ? forcedReq : sent.length === toolAt + 1)) {
        return json({ candidates: [{ content: { parts: [{ functionCall: { name: toolName, args: tool } }] }, finishReason: "STOP" }], usageMetadata: {} });
      }
      return json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: sent.length === 1 ? reply : then, mood: "neutral" }) }] }, finishReason: "STOP" }], usageMetadata: {} });
    }
    if (url.pathname === "/auth/v1/user") return json({ id: USER, aud: "authenticated", email: "a@b.pt" });
    if (url.pathname === "/rest/v1/profiles" && req.method === "PATCH") return json(one ? { id: USER } : [{ id: USER }]);
    if (url.pathname === "/rest/v1/coach_messages" && req.method === "POST") {
      const body = await req.json();
      const row = Array.isArray(body) ? body[0] : body;
      if (row.role === "model") saved = row.content;
      const out = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...row };
      return json(one ? out : [out], 201);
    }
    if (url.pathname === "/rest/v1/coach_messages" && req.method === "GET" && lastUser && url.searchParams.get("select")?.includes("content")) {
      const row = { id: "m1", role: "user", content: lastUser, created_at: new Date(Date.now() - 60e3).toISOString() };
      return json(one ? row : [row]);
    }
    if (url.pathname === "/rest/v1/coach_plans" && req.method === "POST") {
      proposed.push(await req.json());
      return json(one ? { id: "p2" } : [{ id: "p2" }], 201);
    }
    // Só a leitura da guarda (com os itens e sem mais nada) vê o plano.
    if (url.pathname === "/rest/v1/coach_plans" && req.method === "GET" && url.searchParams.get("select")?.endsWith("coach_plan_items(kind)")) {
      if (url.searchParams.get("status") === "eq.proposto") return json(pending ? [plan("proposto", null)] : []);
      const since = url.searchParams.get("accepted_at")?.replace("gte.", "");
      if (since) return json(acceptedAt && acceptedAt >= since ? [plan("aceite", acceptedAt)] : []);
    }
    if (url.pathname.startsWith("/rest/v1/rpc/")) return json(null);
    return json(one ? null : []);
  }) as typeof fetch;
  try {
    const res = await handler(new Request("http://x/coach-chat", {
      method: "POST",
      headers: { Authorization: "Bearer jwt", "Content-Type": "application/json" },
      body: JSON.stringify(proactive ? { proactive_trigger: proactive } : { message }),
    }));
    const out = await res.json();
    assertEquals(res.status, 200, JSON.stringify(out));
    const forced = sent.map((b) => b.tool_config?.function_calling_config?.mode === "ANY");
    return { saved: saved as string | null, rounds: sent.length, forced, proposed: proposed.length, out, sent };
  } finally {
    globalThis.fetch = realFetch;
    for (const [k, v] of before) v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v);
  }
}
const opts = { sanitizeOps: false, sanitizeResources: false };
const day = (n: number) => new Date(Date.now() + n * 86400e3).toISOString().slice(0, 10);
const TOOL = {
  period_start: day(1), period_end: day(3), summary: "Ginásio mais cedo.",
  items: [{ planned_date: day(1), kind: "corrida", training_type: "continuo", target_distance_km: 6, notes: "Ritmo confortável." }],
};

Deno.test({ name: "pedido de alteração: «antecipei o ginásio» sem a ferramenta é apanhado, com ou sem plano aceite há pouco", ...opts, fn: async () => {
  const honest = "Hoje fica o descanso, e o ginásio continua na quinta.";
  for (const hours of [2, 47]) {
    // Nas 48 h a correção vai com a ferramenta à mão, sem a forçar.
    const t = await turn(ASKED, CLAIM, hours, { then: honest });
    assertEquals([t.rounds, t.forced, t.saved], [2, [false, false], honest], `${hours} h`);
    assertStringIncludes(JSON.stringify(t.sent[1].contents.at(-1)), "Na resposta anterior disseste que enviaste uma proposta de plano");
    assert(JSON.stringify(t.sent[1].tools).includes("propose_training_plan"));
  }
  for (const hours of [49, null]) {
    const t = await turn(ASKED, CLAIM, hours);
    // Fora delas, a ferramenta vai forçada; e a frase falsa não fica.
    assertEquals([t.rounds, t.forced, t.saved], [2, [false, true], PROPOSAL_NOT_SENT_TEXT], `${hours} h`);
  }
} });

Deno.test({ name: "sem pedido de alteração: «o plano já está ajustado» passa nas 48 h, e fora delas é corrigido como antes", ...opts, fn: async () => {
  for (const message of ["Aceitei o plano.", "Como fica o meu dia?", "Já ajustaste o plano?"]) {
    const t = await turn(message, ADJUSTED, 2);
    assertEquals([t.rounds, t.saved], [1, ADJUSTED], message);
  }
  assertEquals((await turn("Como fica o meu dia?", ADJUSTED, 47)).saved, ADJUSTED);
  for (const hours of [49, null]) {
    const t = await turn("Como fica o meu dia?", ADJUSTED, hours);
    assertEquals(t.forced, [false, false], `${hours} h`);
    assertEquals(t.saved, "Hoje é dia de rodagem leve, sem pressa.", `${hours} h`);
  }
} });

Deno.test({ name: "uma proposta por decidir continua a tornar a frase verdadeira, mesmo com um pedido", ...opts, fn: async () => {
  const t = await turn(ASKED, CLAIM, null, { pending: true });
  assertEquals([t.rounds, t.saved], [1, CLAIM]);
} });

/* As frases da revisão do 55b9ef3d: nenhuma pede uma mudança. */
const NOT_A_CHANGE = [
  "Como fica a próxima semana?",
  "O que tenho na próxima semana?",
  "Quero ver o treino de amanhã",
  "Preciso de saber o treino de hoje",
  "Quero saber como correu a semana",
];

Deno.test({ name: "revisão do 55b9ef3d: uma pergunta sobre o plano não levanta a isenção — uma ronda, sem proposta", ...opts, fn: async () => {
  for (const message of NOT_A_CHANGE) {
    const t = await turn(message, ADJUSTED, 2);
    assertEquals([t.rounds, t.forced, t.saved], [1, [false], ADJUSTED], message);
  }
  // Fora das 48 h nada muda: corrige, com a ferramenta forçada pelo critério largo.
  assertEquals((await turn(NOT_A_CHANGE[0], ADJUSTED, 49)).forced, [false, true]);
} });

Deno.test({ name: "revisão do 55b9ef3d: os casos A e F_PLAN contam pelo texto, não por si", ...opts, fn: async () => {
  const a = await turn("Aceitei os novos objetivos.", ADJUSTED, 2);
  assertEquals([a.rounds, a.saved], [1, ADJUSTED]);
  const refused = { before: "Recusei o plano." };
  const keep = await turn("Afinal deixa ficar como está.", ADJUSTED, 2, refused);
  assertEquals([keep.rounds, keep.saved], [1, ADJUSTED]);
  // O mesmo caso, com um pedido às claras: apanhada.
  const ask = await turn("Passa o longo para domingo", "Passei o longo para domingo.", 2, refused);
  assertEquals([ask.rounds, ask.forced], [2, [false, false]]);
  // Fora das 48 h, o F_PLAN continua a forçar, como antes.
  assertEquals((await turn("Afinal deixa ficar como está.", ADJUSTED, 49, refused)).forced, [false, true]);
} });

Deno.test({ name: "um turno por iniciativa dela não é um pedido: a frase passa nas 48 h", ...opts, fn: async () => {
  const t = await turn("", ADJUSTED, 2, { proactive: "week_review" });
  assertEquals([t.rounds, t.saved], [1, ADJUSTED]);
} });

Deno.test({ name: "com a ferramenta chamada neste turno, «antecipei» é verdade e fica", ...opts, fn: async () => {
  const t = await turn(ASKED, CLAIM, 2, { tool: TOOL });
  assertEquals([t.proposed, t.out.plan_proposed, t.rounds, t.forced, t.saved], [1, true, 2, [false, false], CLAIM]);
} });

Deno.test({ name: "os pedidos às claras continuam a ter a correção nas 48 h, e a proposta sai se ela chamar a ferramenta", ...opts, fn: async () => {
  for (const message of ["Passa o longo para domingo", "Ajusta o plano", "Refaz a semana", "Muda o treino de amanhã para sexta"]) {
    // 1.ª ronda: a frase falsa. 2.ª, em AUTO: a ferramenta. 3.ª: a resposta.
    const t = await turn(message, "Ajustei o plano.", 2, { tool: TOOL, toolAt: 1, then: "Enviei-te a proposta para aceitares." });
    assertEquals([t.rounds, t.forced, t.proposed, t.saved], [3, [false, false, false], 1, "Enviei-te a proposta para aceitares."], message);
  }
} });

Deno.test({ name: "«Podes adiar a rodagem?» leva a ferramenta de plano, e a proposta sai", ...opts, fn: async () => {
  const hasTool = (b: Json) => JSON.stringify(b.tools ?? []).includes('"propose_training_plan"');
  for (const message of ["Podes adiar a rodagem?", "Adia as séries"]) {
    const t = await turn(message, "Enviei-te a proposta para aceitares.", null, { tool: TOOL });
    assertEquals([hasTool(t.sent[0]), t.proposed, t.out.plan_proposed, t.saved], [true, 1, true, "Enviei-te a proposta para aceitares."], message);
    // E se ela disser que mudou sem a chamar, a correção pode forçá-la.
    const lie = await turn(message, "Adiei a rodagem.", null);
    assertEquals([lie.rounds, lie.forced, lie.saved], [2, [false, true], PROPOSAL_NOT_SENT_TEXT], message);
  }
  // Uma conversa sem pedido continua sem ela.
  assertEquals(hasTool((await turn("A rodagem correu bem", "Boa!", null)).sent[0]), false);
} });

// Incidente de 2026-12-17 (Hollow hold a 35 s): a ronda forçada levava o JSON,
// a API recusava-a com um 400 e a correção nunca obrigava à chamada.
Deno.test("chatResponseFormat: a ronda forçada vai sem o JSON; as outras com ele", () => {
  assertEquals(chatResponseFormat(true, true), {});
  assertEquals(chatResponseFormat(true, false), {});
  assertEquals(chatResponseFormat(false, false).response_mime_type, "application/json");
  assert("response_schema" in chatResponseFormat(false, true));
  assertEquals(forcedRoundReply("Fica assim."), { reply: "Fica assim." });
  assertEquals(forcedRoundReply(JSON.stringify({ reply: "Fica.", mood: "neutral" })), { reply: "Fica.", mood: "neutral" });
});

Deno.test({ name: "«Sim, podes ajustar o plano.»: a correção força mesmo a ferramenta, e a proposta sai", ...opts, fn: async () => {
  const t = await turn("Sim, podes ajustar o plano.", "Enviei-te a proposta com o Hollow hold a 35 s.", null, {
    tool: TOOL, toolAt: "forced", then: "Está aí a proposta: o Hollow hold passa a 35 s.",
  });
  assertEquals([t.forced[1], t.proposed, t.out.plan_proposed], [true, 1, true]);
  // O pedido forçado não leva o JSON (nem o esquema), e não houve 400 pelo meio.
  assertEquals([t.sent[1].generationConfig.response_mime_type, t.sent[1].generationConfig.response_schema], [undefined, undefined]);
  assertEquals(t.rounds, 3);
  // As outras rondas continuam com ele.
  assertEquals([t.sent[0].generationConfig.response_mime_type, t.sent[2].generationConfig.response_mime_type], ["application/json", "application/json"]);
} });

// O 2.º passo do incidente: «Não apareceu o plano», e a frase falsa passava.
const FORMAL = "Enviei agora formalmente a proposta com o Hollow hold a 35 s no treino do dia 22.";

Deno.test("as frases de envio com um advérbio, ou com o plano em vez da proposta, são apanhadas", () => {
  for (const t of [
    FORMAL, "Enviei-te agora formalmente a proposta.", "Já te enviei formalmente a proposta.", "Enviei finalmente a proposta.",
    "Enviei-te novamente a proposta.", "Acabei de enviar formalmente a proposta.", "Enviei-te outra vez a proposta.",
    "Enviei-te o plano ajustado para aceitares.", "Mandei-te o novo plano.", "Acabei de enviar o plano.",
  ]) assertEquals([claimedProposals(t).plan, claimedProposals(t).sent], [true, true], t);
  for (const t of [
    "Não te enviei a proposta.", "Ontem enviei-te o plano.", "Preparei o plano a pensar na prova.", "Enviei-te a receita do jantar.",
    "Mandei-te o plano de nutrição? Não, ainda não.", "O plano que te enviei ontem continua de pé.",
  ]) assertEquals(claimedProposals(t).sent, false, t);
});

Deno.test("athleteAskedPlanChange: «não apareceu o plano» e afins pedem a proposta outra vez", () => {
  for (const m of [
    "Não apareceu o plano", "Não vejo a proposta", "Manda o plano", "Manda-me a proposta", "O plano não apareceu",
    "Onde está a proposta?", "Ainda não recebi a proposta", "Não me chegou a proposta", "Podes mandar o plano?", "Ok, envia a proposta",
  ]) assert(athleteAskedPlanChange(m, "E", false), m);
  for (const m of ["Não vejo a hora de correr", "O plano está ótimo", "Não recebi nada", "Gostei da proposta", "Envia-me a receita"]) {
    assertEquals(athleteAskedPlanChange(m, "E", false), false, m);
  }
  // Num turno por iniciativa dela, nunca.
  assertEquals(athleteAskedPlanChange("Não apareceu o plano", "E", true), false);
});

Deno.test({ name: "«Não apareceu o plano»: a correção força a ferramenta, e a frase falsa nunca passa", ...opts, fn: async () => {
  // A ronda 0 diz que enviou sem enviar; a correção é forçada e a proposta sai.
  const ok = await turn("Não apareceu o plano", FORMAL, null, { tool: TOOL, toolAt: "forced", then: "Está aí a proposta para aceitares." });
  assertEquals([ok.forced[1], ok.proposed, ok.out.plan_proposed], [true, 1, true]);
  // Se mesmo assim não houver chamada, a frase sai e fica a resposta honesta.
  const lie = await turn("Não apareceu o plano", FORMAL, null);
  assertEquals([lie.forced, lie.proposed, lie.saved], [[false, true], 0, PROPOSAL_NOT_SENT_TEXT]);
  // O 1.º passo: com mais texto à volta, já não fica um parágrafo solto.
  const why = "O Hollow hold a 35 s dá mais trabalho ao core sem mexer no resto da sessão.";
  const loose = await turn("Sim, podes ajustar o plano.", `${why} ${FORMAL}`, null);
  assertEquals([loose.proposed, loose.saved], [0, `${why}\n\n${PROPOSAL_STILL_NOT_SENT_TEXT}`]);
  assertStringIncludes(PROPOSAL_STILL_NOT_SENT_TEXT, "Ainda não te enviei a proposta");
} });

// Revisão do de243f7c.
Deno.test({ name: "uma proposta de refeições verdadeira não é um envio falso: sem forçar, e a resposta fica", ...opts, fn: async () => {
  const meals = { suggestions: [{ date: day(1), meal: "Aveia com fruta; frango com arroz." }, { date: day(2), meal: "Ovos; peixe com batata." }] };
  for (const reply of ["Enviei-te a proposta de refeições para aceitares.", "Enviei-te a proposta para aceitares no Início."]) {
    const t = await turn("Faz-me um plano alimentar para a semana", "x", null, { tool: meals, toolName: "save_meal_suggestions", then: reply });
    // Ronda 0: a ferramenta; ronda 1: a resposta. Nenhuma correção, nenhum plano de treino.
    assertEquals([t.rounds, t.forced, t.proposed, t.saved], [2, [false, false], 1, reply], reply);
  }
  // O plano alimentar não é o plano de treino.
  for (const t of ["Enviei-te o plano alimentar para aceitares.", "Mandei-te o plano de refeições.", "Enviei-te o plano de nutrição."]) {
    assertEquals(claimedProposals(t).sent, false, t);
  }
} });

Deno.test("forcedToolConfigRejected: só o erro do tool_config desliga o forçar na instância", () => {
  assert(forcedToolConfigRejected("Forced function calling (ANY mode) with a response mime type: 'application/json' is unsupported"));
  assert(forcedToolConfigRejected("Invalid value at 'tool_config.function_calling_config.mode'"));
  assertEquals(forcedToolConfigRejected("Invalid JSON payload received. Unknown name \"thinkingLevel\" at 'generation_config.thinking_config'"), false);
  assertEquals(forcedToolConfigRejected(""), false);
});

Deno.test({ name: "«Mandei-te o plano há bocado» com um plano aceite há pouco fica; «a proposta», ou com o pedido, não", ...opts, fn: async () => {
  const sentPlan = "Mandei-te o plano há bocado. Hoje é rodagem leve.";
  const t = await turn("Como fica o meu dia?", sentPlan, 2);
  assertEquals([t.rounds, t.saved], [1, sentPlan]);
  // Fora das 48 h, é corrigida.
  assertEquals((await turn("Como fica o meu dia?", sentPlan, null)).rounds, 2);
  // «A proposta» ele teria ainda por aceitar: o plano aceite não a torna verdade.
  assertEquals((await turn("Como fica o meu dia?", "Enviei-te a proposta há bocado.", 2)).rounds, 2);
  // Se ele diz que não lhe apareceu, também não.
  assertEquals((await turn("Não apareceu o plano", sentPlan, 2)).rounds, 2);
  const pend = { plan: false, recentPlan: true };
  assertEquals([sentClaimMayStand(pend, sentPlan, false), sentClaimMayStand(pend, sentPlan, true)], [true, false]);
  assertEquals(sentClaimMayStand({ plan: true, recentPlan: false }, "Enviei-te a proposta.", true), true);
} });

/* As frases da revisão do f27bba6e: têm um verbo, um treino e um dia, e não pedem mudança nenhuma. */
const NOT_ASKING = [
  "Podes tirar-me uma dúvida sobre o treino de amanhã?",
  "Passa-me o plano para amanhã",
  "Queria mudar o treino de amanhã, mas afinal fica assim",
  "Posso mudar o treino de amanhã se chover?",
  "Ontem pedi: muda o treino para sexta. Já está?",
  "Quero mudar os ténis antes do treino de domingo",
];

Deno.test({ name: "revisão do f27bba6e: frases com verbo, treino e dia que não pedem mudança — uma ronda, 0 propostas", ...opts, fn: async () => {
  for (const message of NOT_ASKING) {
    // Se a ronda de correção existisse, a ferramenta (aqui pronta na 2.ª) gravava a proposta.
    const t = await turn(message, ADJUSTED, 2, { tool: TOOL, toolAt: 1 });
    assertEquals([t.rounds, t.forced, t.proposed, t.saved], [1, [false], 0, ADJUSTED], message);
  }
} });

Deno.test({ name: "um engano do critério custa uma ronda: sem forçar, e a resposta verdadeira não se perde", ...opts, fn: async () => {
  // «Vamos mudar o treino de amanhã?» pode ser só uma pergunta: conta como pedido.
  const message = "Vamos mudar o treino de amanhã?";
  assert(athleteAskedExplicitChange(message, "E", false));
  // Fica sempre o texto todo: sozinha, com quase nada ou com uma resposta à volta.
  for (const reply of ["O plano já está ajustado à tua semana.", "Passei o treino para sexta. E o ginásio também.", ADJUSTED]) {
    const t = await turn(message, reply, 2);
    assertEquals([t.rounds, t.forced, t.proposed, t.saved], [2, [false, false], 0, reply], reply);
  }
  // Só saem as frases de objetivos falsas: um plano aceite não as torna verdadeiras.
  const goals = await turn(message, "O plano já está ajustado. Enviei-te a proposta de objetivos.", 2);
  assertEquals([goals.forced, goals.saved], [[false, false], "O plano já está ajustado."]);
  // «Enviei-te a proposta» nunca é verdade por um plano aceite: continua a forçar e a dar a resposta honesta.
  const sent = await turn(message, "Passei o treino para sexta. Enviei-te a proposta para aceitares.", 2);
  assertEquals([sent.forced, sent.saved], [[false, true], PROPOSAL_NOT_SENT_TEXT]);
} });

Deno.test({ name: "só a frase falsa dos objetivos: o plano aceite há pouco não muda nada", ...opts, fn: async () => {
  // Sem mais nada na resposta fica o texto, com ou sem plano aceite (a regra de sempre: pelo menos uma frase).
  const only = "Enviei-te a proposta de objetivos.";
  for (const hours of [2, 49, null]) {
    const t = await turn("Vamos mudar o treino de amanhã?", only, hours);
    assertEquals([t.rounds, t.forced, t.saved], [2, [false, false], only], `${hours} h`);
  }
  assertEquals((await turn("Vamos mudar o treino de amanhã?", `${only} Hoje descansa.`, 2)).saved, "Hoje descansa.");
} });

Deno.test("athleteAskedExplicitChange: o que é e o que não é um pedido de mudança", () => {
  for (const m of [
    ASKED, "Ajusta o plano", "Ajusta-me o plano, por favor", "Por favor ajusta o plano", "Refaz a semana", "Refaz a próxima semana toda",
    "Refazes a semana?", "Reorganiza os próximos dias", "Olá Carol\nmuda o plano", "Podes ajustar o resto da semana?", "Queria refazer o plano",
    "Quero que mudes o treino de amanhã", "Preciso que ajustes o plano", "Gostava que refizesses a semana", "Passa o longo para domingo, pode ser?",
    "Troca o ginásio de hoje com o de amanhã", "Não podes passar o longo para domingo?", "Hoje não posso correr. Muda o treino para amanhã",
    "Não quero correr hoje, passa a rodagem para amanhã", "Podes-me mudar o treino de amanhã?", "Quero que antecipes o ginásio para hoje",
    "Podes adiar a rodagem?", "Cancela a corrida de hoje", "Disseste que sim, e muda o longo para sábado",
  ]) for (const c of ["E", "F_PLAN"] as const) assert(athleteAskedExplicitChange(m, c, false), `${c}: ${m}`);
  for (const m of [
    ...NOT_A_CHANGE, ...NOT_ASKING, "Não posso mudar o treino de amanhã", "Não dá para mudar o treino de amanhã", "Nunca quero mudar o treino de amanhã",
    "Como posso mudar o plano?", "Quando é que posso mudar o plano?", "Onde posso mudar o treino de amanhã?", "Quero saber se posso mudar o treino de amanhã",
    "Posso trocar o gel por tâmaras no longo de domingo?", "Quero ajustar a hidratação para o longo de domingo",
    "Muda a hora do lembrete do treino de amanhã", "Quero cancelar a subscrição do plano", "Afinal deixa ficar como está.", "Já ajustaste o plano?", "O plano já está ajustado?", "Não quero mudar o plano",
    "Não preciso de ajustar a semana, está boa", "Não quero que mudes o treino de amanhã", "Passa-me o treino de hoje",
    "O que muda na próxima semana?", "Como correu a minha semana?", "Aumentei a proteína hoje, está bem?", "",
  ]) for (const c of ["E", "F_PLAN"] as const) assert(!athleteAskedExplicitChange(m, c, false), `${c}: ${m}`);
  // Nunca num turno dela, nem quando a mensagem é uma decisão ou não se pode propor.
  assert(!athleteAskedExplicitChange(ASKED, "E", true));
  for (const c of ["A", "B", "C", "D", "F_GOALS"] as const) assert(!athleteAskedExplicitChange(ASKED, c, false), c);
});

Deno.test("changeClaimMayStand: só o plano aceite há pouco cede ao pedido", () => {
  const recent = { plan: false, recentPlan: true };
  assert(changeClaimMayStand(recent, false));
  assert(!changeClaimMayStand(recent, true));
  assert(changeClaimMayStand({ plan: true, recentPlan: false }, true));
  assert(!changeClaimMayStand({ plan: false, recentPlan: false }, false));
  assertStringIncludes(PROPOSAL_NOT_SENT_TEXT, "Pede-me outra vez");
});
