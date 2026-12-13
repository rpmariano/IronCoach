// A reanálise apagava a distância e o tempo de uma corrida já gravada
// (2026-12-13): juntar um print só de FC, sem `typed`, gravava null nas duas
// colunas. Aqui corre o handler a sério, com a rede (Supabase e Gemini) de
// mentira, para ver o que chega ao update e à nota da Carol.
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";

const URL_BASE = "http://supabase.test";
const USER = "11111111-1111-1111-1111-111111111111";
const RUN = "22222222-2222-2222-2222-222222222222";

const ENV: Record<string, string> = {
  SUPABASE_URL: URL_BASE,
  SUPABASE_ANON_KEY: "anon",
  SUPABASE_SERVICE_ROLE_KEY: "service",
  GEMINI_API_KEY: "chave-de-teste",
};
for (const [k, v] of Object.entries(ENV)) Deno.env.set(k, v);

// O index.ts chama Deno.serve ao ser importado: guarda-se o handler em vez de abrir a porta.
let handler: ((req: Request) => Promise<Response>) | null = null;
const realServe = Deno.serve;
// deno-lint-ignore no-explicit-any
(Deno as any).serve = (h: (req: Request) => Promise<Response>) => {
  handler = h;
  return {};
};
const { resolveReanalysisExtraction, extractionFromForm } = await import("./index.ts");
// deno-lint-ignore no-explicit-any
(Deno as any).serve = realServe;

type Json = Record<string, unknown>;

/** Uma reanálise de ponta a ponta: a corrida gravada, o que o Gemini lê dos
 *  prints, e o corpo do pedido. Devolve o que foi gravado e os textos que
 *  seguiram para o Gemini. */
async function reanalyse(saved: Json, read: Json, body: Json) {
  let patch: Json | null = null;
  const prompts: string[] = [];
  const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input instanceof Request ? input : String(input), init);
    const url = new URL(req.url);
    if (url.hostname.includes("googleapis")) {
      const sent = await req.json();
      const text = (sent.contents?.[0]?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("");
      prompts.push(text);
      // A 1.ª chamada é a leitura dos prints; a seguinte, a nota da Carol.
      const answer = prompts.length === 1 ? read : { coach_notes: "Nota de teste.", intervention_needed: false };
      return json({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }], usageMetadata: {} });
    }
    if (url.pathname === "/auth/v1/user") return json({ id: USER, aud: "authenticated", email: "a@b.pt" });
    if (url.pathname.startsWith("/storage/v1/")) {
      return req.method === "GET" ? new Response(new Uint8Array([1, 2, 3])) : json({ Key: "ok", Id: "ok" });
    }
    if (url.pathname === "/rest/v1/runs" && req.method === "PATCH") {
      const sent = await req.json();
      // O primeiro update é o da reanálise; a nota da Carol grava outro a seguir.
      if ("photo_paths" in sent) patch = sent;
      return json({ ...saved, ...(patch ?? {}), ...sent });
    }
    if (url.pathname === "/rest/v1/runs" && url.searchParams.get("id") === `eq.${RUN}`) return json(saved);
    if (url.pathname.startsWith("/rest/v1/rpc/")) return json(null);
    // As outras leituras (histórico, plano, memória): vazias, no formato pedido.
    return req.headers.get("accept")?.includes("vnd.pgrst.object") ? json(null) : json([]);
  }) as typeof fetch;
  try {
    const res = await handler!(new Request("http://x/analyze-run", {
      method: "POST",
      headers: { Authorization: "Bearer jwt", "Content-Type": "application/json" },
      body: JSON.stringify({ run_id: RUN, images: ["AAAA"], mime_type: "image/jpeg", kind: "treino", training_type: "continuo", name: "Corrida", date: "2026-12-12", ...body }),
    }));
    const out = await res.json();
    assertEquals(res.status, 200, JSON.stringify(out));
    return { patch: patch as Json | null, prompts, run: out.run as Json };
  } finally {
    globalThis.fetch = realFetch;
  }
}

const savedRun = (extra: Json = {}): Json => ({
  id: RUN, user_id: USER, date: "2026-12-12", kind: "treino", training_type: "continuo",
  photo_paths: [`${USER}/fc.jpg`], distance_km: 10, duration_seconds: 3000, details: { avg_heart_rate_bpm: 150 }, ...extra,
});
const onlyHr = { avg_heart_rate_bpm: 152, max_heart_rate_bpm: 171 };
const onlyZones = { hr_zones: [{ zone: 2, minutes: 30 }, { zone: 3, minutes: 20 }] };
const opts = { sanitizeOps: false, sanitizeResources: false };

Deno.test({ name: "cenário 1: juntar outro print sem distância mantém os 10 km e os 50:00 — no update e na nota da Carol", ...opts, fn: async () => {
  const { patch, prompts, run } = await reanalyse(savedRun(), onlyHr, {});
  assertEquals([patch?.distance_km, patch?.duration_seconds], [10, 3000]);
  assertEquals([run.distance_km, run.duration_seconds], [10, 3000]);
  // A leitura nova entra na mesma.
  assertEquals((patch?.details as Json).avg_heart_rate_bpm, 152);
  // A nota da Carol recebe a distância e o ritmo da corrida, e não «—».
  assert(prompts.length >= 2, `só houve ${prompts.length} chamada(s) ao Gemini`);
  assertStringIncludes(prompts[1], "5:00/km");
} });

Deno.test({ name: "cenário 2: corrida antiga feita à mão, sem prints, com um print só de zonas", ...opts, fn: async () => {
  const { patch } = await reanalyse(savedRun({ photo_paths: null, distance_km: 8.5, duration_seconds: 2700, details: null }), onlyZones, { keep_paths: [] });
  assertEquals([patch?.distance_km, patch?.duration_seconds], [8.5, 2700]);
  assertEquals((patch?.details as Json).hr_zones, onlyZones.hr_zones);
  assertEquals((patch?.photo_paths as string[]).length, 1);
} });

Deno.test({ name: "uma leitura que traz valores ganha ao gravado, campo a campo", ...opts, fn: async () => {
  const both = await reanalyse(savedRun(), { distance_km: 12.3, duration_seconds: 3700 }, {});
  assertEquals([both.patch?.distance_km, both.patch?.duration_seconds], [12.3, 3700]);
  const distanceOnly = await reanalyse(savedRun(), { distance_km: 12.3 }, {});
  assertEquals([distanceOnly.patch?.distance_km, distanceOnly.patch?.duration_seconds], [12.3, 3000]);
} });

Deno.test({ name: "o typed ganha a tudo: à leitura e ao gravado", ...opts, fn: async () => {
  const { patch } = await reanalyse(savedRun(), { distance_km: 12.3, duration_seconds: 3700 }, { typed: { distance_km: 11 } });
  assertEquals([patch?.distance_km, patch?.duration_seconds], [11, 3700]);
  const noRead = await reanalyse(savedRun(), onlyHr, { typed: { duration_seconds: 3100 } });
  assertEquals([noRead.patch?.distance_km, noRead.patch?.duration_seconds], [10, 3100]);
} });

Deno.test({ name: "retirar um print: o gravado pode ser dele, por isso não se mantém (como antes)", ...opts, fn: async () => {
  const { patch } = await reanalyse(savedRun({ photo_paths: [`${USER}/errado.jpg`, `${USER}/fc.jpg`], distance_km: 21.1, duration_seconds: 7200 }), onlyHr, { images: [], keep_paths: [`${USER}/fc.jpg`] });
  assertEquals([patch?.distance_km, patch?.duration_seconds], [null, null]);
  assertEquals(patch?.photo_paths, [`${USER}/fc.jpg`]);
} });

Deno.test("resolveReanalysisExtraction: um 0 lido não apaga o gravado; um gravado inválido não entra", () => {
  const read = (o: Json) => extractionFromForm(o);
  const zero = resolveReanalysisExtraction(read({ distance_km: 0, duration_seconds: 0 }), null, { distance_km: 10, duration_seconds: 3000 }, []);
  assertEquals([zero.distance_km, zero.duration_seconds], [10, 3000]);
  const none = resolveReanalysisExtraction(read({}), null, { distance_km: null, duration_seconds: 0 }, []);
  assertEquals([none.distance_km, none.duration_seconds], [null, null]);
  // numeric da BD em texto também serve.
  assertEquals(resolveReanalysisExtraction(read({}), null, { distance_km: "10.5", duration_seconds: 3000 }, []).distance_km, 10.5);
});
