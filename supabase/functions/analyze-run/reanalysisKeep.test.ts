// A reanálise apagava a distância e o tempo de uma corrida já gravada
// (2026-12-13): juntar um print só de FC, sem `typed`, gravava null nas duas
// colunas. Aqui corre o handler a sério, com a rede (Supabase e Gemini) de
// mentira, para ver o que chega ao update e à nota da Carol.
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { computeBestPace, type RunForBestPace } from "../_shared/formulas/bestPace.ts";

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
const { resolveReanalysisExtraction, extractionFromForm, savedSplitsFit } = await import("./index.ts");
// deno-lint-ignore no-explicit-any
(Deno as any).serve = realServe;

type Json = Record<string, unknown>;

/** Uma reanálise de ponta a ponta: a corrida gravada, o que o Gemini lê dos
 *  prints, e o corpo do pedido. Devolve o que foi gravado e os textos que
 *  seguiram para o Gemini. */
async function reanalyse(saved: Json, read: Json, body: Json, status = 200) {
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
      // A 1.ª chamada é a leitura dos prints; a seguinte, a nota da Carol (no modo manual só há a nota).
      const answer = prompts.length === 1 && body.mode !== "manual" ? read : { coach_notes: "Nota de teste.", intervention_needed: false };
      return json({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }], usageMetadata: {} });
    }
    if (url.pathname === "/auth/v1/user") return json({ id: USER, aud: "authenticated", email: "a@b.pt" });
    if (url.pathname.startsWith("/storage/v1/")) {
      return req.method === "GET" ? new Response(new Uint8Array([1, 2, 3])) : json({ Key: "ok", Id: "ok" });
    }
    if (url.pathname === "/rest/v1/runs" && req.method === "PATCH") {
      const sent = await req.json();
      // O update da corrida traz os details; a nota da Carol grava outro a seguir.
      if ("details" in sent) patch = sent;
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
    assertEquals(res.status, status, JSON.stringify(out));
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

Deno.test({ name: "retirar um print: a mesma regra — fica o gravado, e a leitura dos que ficam ganha", ...opts, fn: async () => {
  const saved = savedRun({ photo_paths: [`${USER}/errado.jpg`, `${USER}/fc.jpg`] });
  const removed = await reanalyse(saved, onlyHr, { images: [], keep_paths: [`${USER}/fc.jpg`] });
  assertEquals([removed.patch?.distance_km, removed.patch?.duration_seconds], [10, 3000]);
  assertEquals(removed.patch?.photo_paths, [`${USER}/fc.jpg`]);
  const read = await reanalyse(saved, { distance_km: 9.8, duration_seconds: 2950 }, { images: [], keep_paths: [`${USER}/fc.jpg`] });
  assertEquals([read.patch?.distance_km, read.patch?.duration_seconds], [9.8, 2950]);
  // Trocar todos os prints por outro também é uma reanálise.
  const swapped = await reanalyse(saved, onlyHr, { keep_paths: [] });
  assertEquals([swapped.patch?.distance_km, swapped.patch?.duration_seconds], [10, 3000]);
  assertEquals((swapped.patch?.photo_paths as string[]).length, 1);
} });

// ── Os details, campo a campo (decisão do Rui, 2026-12-13) ────────────────
const laps = (n: number, seconds: number) => Array.from({ length: n }, () => ({ distance_km: 1, time_seconds: seconds }));
const SPLITS_A = laps(10, 300);
const SPLITS_B = [{ distance_km: 1, time_seconds: 280 }, { distance_km: 1, time_seconds: 290 }];
const ZONES_A = [{ zone: 1, minutes: 5 }, { zone: 2, minutes: 45 }];
const FULL = {
  avg_heart_rate_bpm: 150, max_heart_rate_bpm: 170, calories_kcal: 640, elevation_gain_m: 120, cadence_spm: 168,
  vo2_max: 47.5, temperature_c: 18, source_app: "samsung_health", splits: SPLITS_A, hr_zones: ZONES_A,
};

Deno.test({ name: "details: um print só de FC muda a FC e mantém o resto — no update e na nota da Carol", ...opts, fn: async () => {
  const { patch, prompts } = await reanalyse(savedRun({ details: FULL }), onlyHr, {});
  // A leitura não reconheceu a app («desconhecida»): fica a que já se sabia.
  assertEquals(patch?.details, { ...FULL, avg_heart_rate_bpm: 152, max_heart_rate_bpm: 171 });
  assertStringIncludes(prompts[1], "Desnível: 120m");
  assertStringIncludes(prompts[1], "Cadência: 168spm");
  assertStringIncludes(prompts[1], "FC máxima: 171 bpm");
} });

Deno.test({ name: "details: a leitura nova ganha ao gravado, e o typed ganha à leitura", ...opts, fn: async () => {
  const { patch } = await reanalyse(savedRun({ details: FULL }), { calories_kcal: 700, cadence_spm: 172, source_app: "samsung_health" }, { typed: { cadence_spm: 175 } });
  assertEquals(patch?.details, { ...FULL, calories_kcal: 700, cadence_spm: 175 });
} });

Deno.test({ name: "details: parciais e zonas são blocos inteiros — o novo substitui, sem misturar; sem novo, fica o gravado", ...opts, fn: async () => {
  const { patch } = await reanalyse(savedRun({ details: FULL }), { splits: SPLITS_B }, {});
  const d = patch?.details as Json;
  // Dois parciais lidos, dez gravados: os outros oito não sobram.
  assertEquals(d.splits, SPLITS_B);
  assertEquals(d.hr_zones, ZONES_A);
  const typed = await reanalyse(savedRun({ details: FULL }), { splits: SPLITS_B }, { typed: { splits: [{ distance_km: 5, time_seconds: 1500 }] } });
  assertEquals((typed.patch?.details as Json).splits, [{ distance_km: 5, time_seconds: 1500 }]);
} });

const OFFICIAL = {
  official_time_seconds: 2766, position: 212, bib_number: "1234", age_group: "M40", age_group_position: 31,
  gender_position: 190, participants: 900, gun_time_seconds: 2790, official_splits: [{ km: 5, seconds: 1390 }],
};
const raceBody = { kind: "competicao", training_type: null };

Deno.test({ name: "details: os dados oficiais da prova ficam no servidor, e a resposta já os traz (a app não tem o que repor)", ...opts, fn: async () => {
  const saved = savedRun({ kind: "competicao", training_type: null, details: { ...OFFICIAL, race_type: "10k", calories_kcal: 640 } });
  const { patch, run } = await reanalyse(saved, onlyHr, raceBody);
  assertEquals(patch?.details, { ...OFFICIAL, race_type: "10k", calories_kcal: 640, ...onlyHr, source_app: "desconhecida" });
  // persistRaceResultDetails (RunRegistration.jsx) compara com a corrida devolvida: igual, não escreve.
  const back = run.details as Json;
  for (const [k, v] of Object.entries(OFFICIAL)) assertEquals(back[k], v, k);
  // A disciplina é a do pedido, não a antiga.
  const changed = await reanalyse(saved, onlyHr, { ...raceBody, race_type: "21k" });
  assertEquals((changed.patch?.details as Json).race_type, "21k");
} });

Deno.test({ name: "details: mudar de tipo não arrasta o que só fazia sentido no antigo", ...opts, fn: async () => {
  const race = savedRun({ kind: "competicao", training_type: null, details: { ...OFFICIAL, race_type: "10k", calories_kcal: 640 } });
  const toTraining = await reanalyse(race, onlyHr, { kind: "treino", training_type: "continuo" });
  assertEquals(toTraining.patch?.details, { calories_kcal: 640, ...onlyHr, source_app: "desconhecida" });

  const intervals = savedRun({ training_type: "intervalos", details: { warmup_minutes: 15, recovery_seconds: 90, calories_kcal: 640 } });
  const toEasy = await reanalyse(intervals, onlyHr, { kind: "treino", training_type: "continuo" });
  assertEquals(toEasy.patch?.details, { calories_kcal: 640, ...onlyHr, source_app: "desconhecida" });
  // Sem mudar de tipo, ficam.
  const same = await reanalyse(intervals, onlyHr, { kind: "treino", training_type: "intervalos" });
  assertEquals([(same.patch?.details as Json).warmup_minutes, (same.patch?.details as Json).recovery_seconds], [15, 90]);
} });

Deno.test({ name: "details: com um print retirado, fica o que a edição mostra; o que ela não mostra só se a leitura o trouxer", ...opts, fn: async () => {
  const hidden = { temperature_c: 38, regularity_score: 90, recommended_hydration_ml: 900, source_app: "samsung_health" };
  const saved = savedRun({ photo_paths: [`${USER}/errado.jpg`, `${USER}/fc.jpg`], details: { ...FULL, ...hidden } });
  const drop = { images: [], keep_paths: [`${USER}/fc.jpg`] };
  const { temperature_c: _t, source_app: _s, ...visible } = FULL;
  // Os 38 °C do print errado não ficam, nem chegam à Carol; a app fica «desconhecida».
  const gone = await reanalyse(saved, onlyHr, drop);
  assertEquals(gone.patch?.details, { ...visible, ...onlyHr, source_app: "desconhecida" });
  assert(!gone.prompts[1].includes("38 °C"));
  // Os prints que restam trazem-nos: ficam os deles.
  const read = await reanalyse(saved, { temperature_c: 21, source_app: "samsung_health" }, drop);
  assertEquals(read.patch?.details, { ...visible, temperature_c: 21, source_app: "samsung_health" });
  // Sem print retirado, mantêm-se — e a nota da Carol continua a vê-los.
  const kept = await reanalyse(saved, onlyHr, {});
  assertEquals(kept.patch?.details, { ...FULL, ...hidden, ...onlyHr });
  assertStringIncludes(kept.prompts[1], "38 °C");
} });

Deno.test({ name: "parciais de outra distância: 21 voltas a 4:00 não ficam numa corrida de 10 km, nem dão um recorde de 5 km", ...opts, fn: async () => {
  const wrong = savedRun({ photo_paths: [`${USER}/errado.jpg`], distance_km: 21, duration_seconds: 5040, details: { splits: laps(21, 240), calories_kcal: 640 } });
  const read = { distance_km: 10, duration_seconds: 3300 };
  // Com o print trocado, e também só com mais um print (sem retirar nenhum).
  for (const body of [{ keep_paths: [] }, {}]) {
    const { patch, prompts } = await reanalyse(wrong, read, body);
    const d = patch?.details as Json;
    assert(!("splits" in d));
    assertEquals(d.calories_kcal, 640);
    assertEquals(computeBestPace([{ date: "2026-12-12", distance_km: 10, duration_seconds: 3300, details: d } as RunForBestPace], 5), null);
    assert(!prompts[1].includes("4:00"));
  }
  // Os parciais que o pedido ou a leitura trazem não passam por esta regra.
  const typed = await reanalyse(wrong, read, { typed: { splits: laps(2, 330) } });
  assertEquals((typed.patch?.details as Json).splits, laps(2, 330));
  // Ao contrário: 5 voltas não servem para os 10 km lidos a seguir.
  const short = await reanalyse(savedRun({ distance_km: 5, duration_seconds: 1200, details: { splits: laps(5, 240) } }), read, {});
  assert(!("splits" in (short.patch?.details as Json)));
  // A mesma distância, por outro print: ficam.
  const same = await reanalyse(savedRun({ details: { splits: SPLITS_A } }), { distance_km: 10.12 }, {});
  assertEquals((same.patch?.details as Json).splits, SPLITS_A);
} });

Deno.test("savedSplitsFit: os formatos reais", () => {
  const km = (...ds: (number | null)[]) => ds.map((d) => ({ distance_km: d, time_seconds: 300 }));
  // O último parcial em falta (6 voltas em 7,03 km) e as repetições sem pausas (3,00 de 5,29).
  assert(savedSplitsFit(laps(6, 300), 7.03, 7.03));
  assert(savedSplitsFit(km(0.5, 0.5, 0.5, 0.5, 0.5, 0.5), 5.29, 5.29));
  // A distância oficial escrita por cima da do relógio (21,77 km de voltas).
  assert(savedSplitsFit([...laps(21, 300), { distance_km: 0.77, time_seconds: 230 }], 21.1, 21.76));
  // Um «Rest» de 0 km soma zero; um parcial sem distância não se sabe quanto vale.
  assert(savedSplitsFit(km(1, 0, 1, 0, 1), 3.05, 5));
  assert(savedSplitsFit(km(1, null, 1), 5, 2));
  assert(!savedSplitsFit(km(5, null, 5), 5, 10));
  // Aquém, com a distância mudada: não servem. Sem a distância de antes: ficam.
  assert(!savedSplitsFit(laps(5, 300), 10, 5));
  assert(savedSplitsFit(laps(5, 300), 10, null));
  // Sem como comparar.
  assert(savedSplitsFit(laps(5, 300), null, 5));
  assert(savedSplitsFit(km(null, null), 10, 5));
  assert(savedSplitsFit({ a: 1 }, 10, 5));
  // Nas bordas da folga: 5 %, e 200 m nas curtas.
  assert(savedSplitsFit(km(10.5), 10, 10));
  assert(!savedSplitsFit(km(10.51), 10, 10));
  assert(savedSplitsFit(km(2.2), 2, 2));
  assert(!savedSplitsFit(km(2.21), 2, 2));
});

Deno.test({ name: "details gravados a null ou numa lista: fica só a leitura, na reanálise e no modo manual", ...opts, fn: async () => {
  for (const details of [null, [1, 2]]) {
    const re = await reanalyse(savedRun({ details }), onlyHr, {});
    assertEquals(re.patch?.details, { ...onlyHr, source_app: "desconhecida" });
    assertEquals([re.patch?.distance_km, re.patch?.duration_seconds], [10, 3000]);
    const manual = await reanalyse(savedRun({ details }), {}, manualBody({ calories_kcal: 500 }));
    assertEquals(manual.patch?.details, { calories_kcal: 500 });
  }
} });

Deno.test({ name: "apagar a classificação no modo manual: a resposta traz a antiga, e é por a ver diferente que a app a apaga", ...opts, fn: async () => {
  const race = savedRun({ kind: "competicao", training_type: null, details: { ...OFFICIAL, race_type: "10k" } });
  const { run } = await reanalyse(race, {}, manualBody({ kind: "competicao", training_type: null, race_type: "10k", official_time_seconds: null, position: null }));
  // O tempo oficial e a posição vão no pedido: vazios, ficam vazios.
  const { official_time_seconds: _o, position: _p, ...classification } = OFFICIAL;
  assertEquals(run.details, { ...classification, race_type: "10k" });
  // persistRaceResultDetails (RunRegistration.jsx): compara com a resposta, apaga o que veio a null e grava.
  const cleared = Object.fromEntries(Object.keys(classification).map((k) => [k, null]));
  const current = run.details as Json;
  assert(Object.entries(cleared).some(([k, v]) => JSON.stringify(current[k] ?? null) !== JSON.stringify(v)));
  const after = { ...current };
  for (const [k, v] of Object.entries(cleared)) if (v === null) delete after[k];
  assertEquals(after, { race_type: "10k" });
} });

// Retirar TODOS os prints não passa pela reanálise: a app grava em modo manual
// com o formulário (que abre com os valores gravados) e limpa os photo_paths.
const manualBody = (extra: Json) => ({ mode: "manual", images: undefined, distance_km: 10, duration_seconds: 3000, ...extra });

Deno.test({ name: "retirar todos os prints: a reanálise recusa sem gravar; o modo manual não apaga o que o pedido não traz", ...opts, fn: async () => {
  const refused = await reanalyse(savedRun({ details: FULL }), onlyHr, { images: [], keep_paths: [] }, 400);
  assertEquals([refused.patch, refused.prompts.length], [null, 0]);
  // Uma prova: a classificação e o que só os prints sabem não vão no pedido, e ficam.
  const race = savedRun({ kind: "competicao", training_type: null, details: { ...OFFICIAL, race_type: "10k", source_app: "strava", temperature_c: 18 } });
  const { patch } = await reanalyse(race, {}, manualBody({ kind: "competicao", training_type: null, race_type: "10k", official_time_seconds: 2766, position: 212 }));
  assertEquals(patch?.details, { ...OFFICIAL, race_type: "10k", source_app: "strava", temperature_c: 18 });
  // De prova para treino, a classificação não segue.
  const training = await reanalyse(race, {}, manualBody({ kind: "treino", training_type: "continuo" }));
  assertEquals(training.patch?.details, { source_app: "strava", temperature_c: 18 });
} });

Deno.test({ name: "modo manual: com prints retirados (keep_paths), o que a edição não mostra não fica; sem eles, tudo como antes", ...opts, fn: async () => {
  const hidden = { temperature_c: 38, regularity_score: 90, recommended_hydration_ml: 900, source_app: "samsung_health" };
  const paths = [`${USER}/a.jpg`, `${USER}/b.jpg`];
  const saved = savedRun({ photo_paths: paths, details: { ...hidden, calories_kcal: 640 } });
  const edit = async (extra: Json) => await reanalyse(saved, {}, manualBody({ calories_kcal: 640, ...extra }));
  const all = { ...hidden, calories_kcal: 640 };

  // A app publicada não manda keep_paths; e com os mesmos prints nada sai.
  const before = await edit({});
  assertEquals(before.patch?.details, all);
  assertStringIncludes(before.prompts[0], "38 °C");
  assertEquals((await edit({ keep_paths: paths })).patch?.details, all);
  assertEquals((await edit({ keep_paths: "lixo" })).patch?.details, all);

  // Todos retirados, ou só um: os quatro saem, também da nota da Carol.
  const none = await edit({ keep_paths: [] });
  assertEquals(none.patch?.details, { calories_kcal: 640 });
  assert(!none.prompts[0].includes("38 °C"));
  assertEquals((await edit({ keep_paths: [paths[0]] })).patch?.details, { calories_kcal: 640 });
  // Os photo_paths não se tocam aqui: é a app que os limpa a seguir.
  assert(!("photo_paths" in (none.patch as Json)));

  // Uma corrida sem prints não perde nada com keep_paths vazio.
  const noPhotos = await reanalyse(savedRun({ photo_paths: null, details: all }), {}, manualBody({ calories_kcal: 640, keep_paths: [] }));
  assertEquals(noPhotos.patch?.details, all);
  // Numa prova, a classificação fica: não vem dos prints.
  const race = savedRun({ kind: "competicao", training_type: null, photo_paths: paths, details: { ...OFFICIAL, ...hidden, race_type: "10k" } });
  const { patch } = await reanalyse(race, {}, manualBody({ kind: "competicao", training_type: null, race_type: "10k", official_time_seconds: 2766, position: 212, keep_paths: [] }));
  assertEquals(patch?.details, { ...OFFICIAL, race_type: "10k" });
} });

Deno.test({ name: "apagar de propósito: na edição sem prints, um campo vazio fica vazio", ...opts, fn: async () => {
  const { patch } = await reanalyse(savedRun({ details: FULL }), {}, manualBody({ distance_km: null, calories_kcal: null, cadence_spm: 168, splits: null }));
  assertEquals([patch?.distance_km, patch?.duration_seconds], [null, 3000]);
  assertEquals(patch?.details, { cadence_spm: 168, source_app: "samsung_health", temperature_c: 18 });
} });

Deno.test({ name: "details: um campo vazio (null) em typed conta como não escrito; um 0 escrito não traz o antigo de volta", ...opts, fn: async () => {
  const empty = await reanalyse(savedRun({ details: FULL }), onlyHr, { typed: { calories_kcal: null, cadence_spm: 175 } });
  assertEquals((empty.patch?.details as Json).calories_kcal, 640);
  const zero = await reanalyse(savedRun({ details: FULL }), onlyHr, { typed: { elevation_gain_m: 0 } });
  assert(!("elevation_gain_m" in (zero.patch?.details as Json)));
  // Um 0 lido vale no desnível (percurso plano), mas não na FC.
  const read = await reanalyse(savedRun({ details: FULL }), { elevation_gain_m: 0, avg_heart_rate_bpm: 0 }, {});
  assert(!("elevation_gain_m" in (read.patch?.details as Json)));
  assertEquals((read.patch?.details as Json).avg_heart_rate_bpm, 150);
} });

Deno.test("resolveReanalysisExtraction: um 0 lido não apaga o gravado; um gravado inválido não entra", () => {
  const read = (o: Json) => extractionFromForm(o);
  const zero = resolveReanalysisExtraction(read({ distance_km: 0, duration_seconds: 0 }), null, { distance_km: 10, duration_seconds: 3000 });
  assertEquals([zero.distance_km, zero.duration_seconds], [10, 3000]);
  const none = resolveReanalysisExtraction(read({}), null, { distance_km: null, duration_seconds: 0 });
  assertEquals([none.distance_km, none.duration_seconds], [null, null]);
  // numeric da BD em texto também serve.
  assertEquals(resolveReanalysisExtraction(read({}), null, { distance_km: "10.5", duration_seconds: 3000 }).distance_km, 10.5);
});
