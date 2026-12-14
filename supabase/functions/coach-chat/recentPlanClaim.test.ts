// Um plano aceite há menos de 48 h tornava verdade qualquer «antecipei o
// ginásio» (2026-12-13): com a data a gravar-se também nos ajustes, a guarda do
// incidente de 4/12 ficava cega a seguir a cada um. Aqui corre o handler a
// sério, com a rede (Supabase e Gemini) de mentira.
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { athleteAskedExplicitChange, changeClaimMayStand, handler, PROPOSAL_NOT_SENT_TEXT } from "./index.ts";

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
 *  por iniciativa dela; `tool`: na 1.ª ronda ela chama a ferramenta com isto.
 *  Devolve o que foi gravado e os pedidos ao Gemini. */
async function turn(
  message: string,
  reply: string,
  acceptedHoursAgo: number | null,
  { pending = false, before: lastUser = null, proactive = null, tool = null }: { pending?: boolean; before?: string | null; proactive?: string | null; tool?: Json } = {},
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
      sent.push(await req.json());
      if (tool && sent.length === 1) {
        return json({ candidates: [{ content: { parts: [{ functionCall: { name: "propose_training_plan", args: tool } }] }, finishReason: "STOP" }], usageMetadata: {} });
      }
      return json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ reply, mood: "neutral" }) }] }, finishReason: "STOP" }], usageMetadata: {} });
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
    return { saved: saved as string | null, rounds: sent.length, forced, proposed: proposed.length, out };
  } finally {
    globalThis.fetch = realFetch;
    for (const [k, v] of before) v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v);
  }
}
const opts = { sanitizeOps: false, sanitizeResources: false };

Deno.test({ name: "pedido de alteração: «antecipei o ginásio» sem a ferramenta é apanhado, com ou sem plano aceite há pouco", ...opts, fn: async () => {
  for (const hours of [2, 47, 49, null]) {
    const t = await turn(ASKED, CLAIM, hours);
    // Uma ronda de correção, com a ferramenta forçada; e a frase falsa não fica.
    assertEquals([t.rounds, t.forced], [2, [false, true]], `${hours} h`);
    assertEquals(t.saved, PROPOSAL_NOT_SENT_TEXT, `${hours} h`);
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
  assertEquals([ask.rounds, ask.forced, ask.saved], [2, [false, true], PROPOSAL_NOT_SENT_TEXT]);
  // Fora das 48 h, o F_PLAN continua a forçar, como antes.
  assertEquals((await turn("Afinal deixa ficar como está.", ADJUSTED, 49, refused)).forced, [false, true]);
} });

Deno.test({ name: "um turno por iniciativa dela não é um pedido: a frase passa nas 48 h", ...opts, fn: async () => {
  const t = await turn("", ADJUSTED, 2, { proactive: "week_review" });
  assertEquals([t.rounds, t.saved], [1, ADJUSTED]);
} });

Deno.test({ name: "com a ferramenta chamada neste turno, «antecipei» é verdade e fica", ...opts, fn: async () => {
  const day = (n: number) => new Date(Date.now() + n * 86400e3).toISOString().slice(0, 10);
  const tool = {
    period_start: day(1), period_end: day(3), summary: "Ginásio mais cedo.",
    items: [{ planned_date: day(1), kind: "corrida", training_type: "continuo", target_distance_km: 6, notes: "Ritmo confortável." }],
  };
  const t = await turn(ASKED, CLAIM, 2, { tool });
  assertEquals([t.proposed, t.out.plan_proposed, t.rounds, t.forced, t.saved], [1, true, 2, [false, false], CLAIM]);
} });

Deno.test({ name: "os pedidos às claras continuam a ser apanhados nas 48 h", ...opts, fn: async () => {
  for (const message of ["Ajusta o plano", "Refaz a semana", "Muda o treino de amanhã para sexta"]) {
    const t = await turn(message, "Ajustei o plano.", 2);
    assertEquals([t.rounds, t.forced, t.saved], [2, [false, true], PROPOSAL_NOT_SENT_TEXT], message);
  }
} });

Deno.test("athleteAskedExplicitChange: o que é e o que não é um pedido de mudança", () => {
  for (const m of [
    ASKED, "Ajusta o plano", "Ajusta-me o plano, por favor", "Por favor ajusta o plano", "Refaz a semana", "Refaz a próxima semana toda",
    "Refazes a semana?", "Reorganiza os próximos dias", "Olá Carol\nmuda o plano", "Podes ajustar o resto da semana?", "Queria refazer o plano",
    "Quero que mudes o treino de amanhã", "Preciso que ajustes o plano", "Gostava que refizesses a semana", "Passa o longo para domingo, pode ser?",
    "Troca o ginásio de hoje com o de amanhã", "Não podes passar o longo para domingo?", "Hoje não posso correr. Muda o treino para amanhã",
    "Não quero correr hoje, passa a rodagem para amanhã",
  ]) for (const c of ["E", "F_PLAN"] as const) assert(athleteAskedExplicitChange(m, c, false), `${c}: ${m}`);
  for (const m of [
    ...NOT_A_CHANGE, "Afinal deixa ficar como está.", "Já ajustaste o plano?", "O plano já está ajustado?", "Não quero mudar o plano",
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
