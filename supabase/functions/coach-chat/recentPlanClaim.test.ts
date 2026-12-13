// Um plano aceite há menos de 48 h tornava verdade qualquer «antecipei o
// ginásio» (2026-12-13): com a data a gravar-se também nos ajustes, a guarda do
// incidente de 4/12 ficava cega a seguir a cada um. Aqui corre o handler a
// sério, com a rede (Supabase e Gemini) de mentira.
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { changeClaimMayStand, handler, PROPOSAL_NOT_SENT_TEXT } from "./index.ts";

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
 *  decidir. Devolve o que foi gravado e os pedidos ao Gemini. */
async function turn(message: string, reply: string, acceptedHoursAgo: number | null, pending = false) {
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
      body: JSON.stringify({ message }),
    }));
    const out = await res.json();
    assertEquals(res.status, 200, JSON.stringify(out));
    const forced = sent.map((b) => b.tool_config?.function_calling_config?.mode === "ANY");
    return { saved: saved as string | null, rounds: sent.length, forced, out };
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
  const t = await turn(ASKED, CLAIM, null, true);
  assertEquals([t.rounds, t.saved], [1, CLAIM]);
} });

Deno.test("changeClaimMayStand: só o plano aceite há pouco cede ao pedido", () => {
  const recent = { plan: false, recentPlan: true };
  assert(changeClaimMayStand(recent, false));
  assert(!changeClaimMayStand(recent, true));
  assert(changeClaimMayStand({ plan: true, recentPlan: false }, true));
  assert(!changeClaimMayStand({ plan: false, recentPlan: false }, false));
  assertStringIncludes(PROPOSAL_NOT_SENT_TEXT, "Pede-me outra vez");
});
