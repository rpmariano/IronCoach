// O contrato do «Tentar de novo» com valores mudados (20.ª crítica, P1 5), nos
// handlers a sério das quatro funções: registo novo → a mesma tentativa outra
// vez (replayed) → reenvio (resend: true) com outro corpo. A rede é toda
// simulada: um PostgREST em memória, o Storage e o Gemini (que recusa — o
// comentário da Carol é best-effort).
import { assert, assertEquals } from "jsr:@std/assert@1";
import { createClient } from "npm:@supabase/supabase-js@2";
import { replaceSaved } from "./resend.ts";

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
const USER = "11111111-1111-4111-8111-111111111111";
const db: Record<string, Row[]> = {};
const bucket = new Set<string>();
let geminiCalls = 0;
/** O que o Gemini responde (null: recusa). */
let geminiReply: (() => Promise<string>) | null = null;
/** O próximo pedido que falha; `skip`: os que passam antes dele; `lost`: a base
 *  grava e só a resposta se perde; `down`: daí para a frente nada mais se grava. */
let failNext: { table: string; method: string; skip?: number; lost?: boolean; down?: boolean } | null = null;
let isDown = false;
/** Corre no próximo upload: já depois de o reenvio ler o registo e antes de o gravar. */
let onUpload: (() => void) | null = null;
let longestUrl = 0;
let seq = 0;

const json = (body: unknown, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function matches(r: Row, params: URLSearchParams): boolean {
  for (const [col, raw] of params) {
    if (["select", "order", "limit", "offset", "on_conflict", "columns", "or"].includes(col) || col.includes("->")) continue;
    const dot = raw.indexOf(".");
    const op = raw.slice(0, dot);
    const v = raw.slice(dot + 1);
    const cur = r[col];
    if (op === "eq" && String(cur) !== v) return false;
    if (op === "neq" && String(cur) === v) return false;
    if (op === "is" && v === "null" && cur != null) return false;
    if (op === "in" && !v.slice(1, -1).split(",").map((x) => x.replace(/^"|"$/g, "")).includes(String(cur))) return false;
    if (op === "lt" && !(cur != null && String(cur) < v)) return false;
    if (op === "lte" && !(cur != null && String(cur) <= v)) return false;
    if (op === "gt" && !(cur != null && String(cur) > v)) return false;
    if (op === "gte" && !(cur != null && String(cur) >= v)) return false;
  }
  return true;
}

async function fakeFetch(input: Request | URL | string, init?: RequestInit): Promise<Response> {
  const req = new Request(input as string, init);
  const url = new URL(req.url);
  if (url.hostname.includes("googleapis")) {
    geminiCalls++;
    if (geminiReply) {
      const text = JSON.stringify({ text: await geminiReply(), intervention_needed: false });
      return json({ candidates: [{ content: { parts: [{ text }] } }], usageMetadata: {} });
    }
    return json({ error: { message: "recusado" } }, 400);
  }
  if (url.pathname.startsWith("/auth/v1/user")) return json({ id: USER, aud: "authenticated", email: "a@b.test" });
  if (url.pathname.startsWith("/storage/v1/object/")) {
    if (req.method === "DELETE") {
      for (const p of (await req.json()).prefixes) bucket.delete(p);
      return json([]);
    }
    onUpload?.();
    onUpload = null;
    bucket.add(decodeURIComponent(url.pathname.split("/").slice(5).join("/")));
    await req.body?.cancel();
    return json({ Key: "ok" });
  }
  if (url.pathname.startsWith("/rest/v1/rpc/")) return json({ code: "PGRST202", message: "sem rpc" }, 404);
  const table = url.pathname.replace("/rest/v1/", "");
  const rows = (db[table] ??= []);
  longestUrl = Math.max(longestUrl, req.url.length);
  let lost = false;
  if (failNext && failNext.table === table && failNext.method === req.method && !(failNext.skip && failNext.skip-- > 0)) {
    lost = !!failNext.lost;
    isDown = !!failNext.down;
    failNext = null;
    if (!lost) return json({ code: "XX000", message: "falhou" }, 500);
  }
  if (isDown && req.method !== "GET") return json({ code: "XX000", message: "em baixo" }, 500);
  const one = (req.headers.get("accept") ?? "").includes("vnd.pgrst.object");
  const reply = (list: Row[]) => {
    if (lost) return json({ code: "XX000", message: "resposta perdida" }, 500);
    const copy = structuredClone(list);
    if (one) return copy.length === 1 ? json(copy[0]) : json({ code: "PGRST116", message: "0 rows", details: "The result contains 0 rows" }, 406);
    return json(copy);
  };
  if (req.method === "GET") return reply(rows.filter((r) => matches(r, url.searchParams)));
  if (req.method === "POST") {
    const list: Row[] = [await req.json()].flat();
    const out = list.map((p) => ({ id: `r${++seq}`, created_at: new Date().toISOString(), ...p }));
    rows.push(...out);
    return reply(out);
  }
  const hits = rows.filter((r) => matches(r, url.searchParams));
  if (req.method === "PATCH") {
    const patch = await req.json();
    for (const r of hits) Object.assign(r, patch);
    return reply(hits);
  }
  db[table] = rows.filter((r) => !hits.includes(r));
  return reply(hits);
}

type Handler = (req: Request) => Response | Promise<Response>;
const handlers: Record<string, Handler> = {};
const ENV = { GEMINI_API_KEY: "teste", SUPABASE_URL: "http://supabase.test", SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: "service" };
async function loadHandlers() {
  if (handlers["analyze-run"]) return;
  let last: Handler | null = null;
  // deno-lint-ignore no-explicit-any
  (Deno as any).serve = (h: Handler) => { last = h; };
  await import("../analyze-run/index.ts"); handlers["analyze-run"] = last!;
  await import("../analyze-gym/index.ts"); handlers["analyze-gym"] = last!;
  await import("../analyze-body/index.ts"); handlers["analyze-body"] = last!;
  await import("../analyze-meal/index.ts"); handlers["analyze-meal"] = last!;
}
/** Um teste com a rede e o ambiente simulados, repostos no fim: o ambiente é
 *  do processo todo, e com a service role definida os ficheiros seguintes
 *  ligavam o disjuntor a sério (_shared/geminiCircuit.ts). */
function test(name: string, fn: () => Promise<void>) {
  Deno.test({ name, sanitizeOps: false, sanitizeResources: false, fn: async () => {
    const before = Object.keys(ENV).map((k) => [k, Deno.env.get(k)] as const);
    const [realFetch, realServe] = [globalThis.fetch, Deno.serve];
    for (const [k, v] of Object.entries(ENV)) Deno.env.set(k, v);
    globalThis.fetch = fakeFetch as typeof fetch;
    try {
      await loadHandlers();
      await fn();
    } finally {
      [failNext, geminiReply, onUpload, isDown] = [null, null, null, false];
      globalThis.fetch = realFetch;
      // deno-lint-ignore no-explicit-any
      (Deno as any).serve = realServe;
      for (const [k, v] of before) v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v);
    }
  } });
}
/** O próximo pedido ao Gemini fica à espera; os seguintes respondem com `next`. */
function holdGemini(next: (() => Promise<string>) | null) {
  let release = (_: string) => {};
  let arrived = () => {};
  const waiting = new Promise<void>((ok) => { arrived = ok; });
  geminiReply = () => {
    geminiReply = next;
    arrived();
    return new Promise((ok) => { release = ok; });
  };
  return { waiting, release: (text: string) => release(text) };
}
async function call(fn: string, body: Row): Promise<{ status: number; body: Row }> {
  const res = await handlers[fn](new Request(`http://edge.test/${fn}`, {
    method: "POST", headers: { Authorization: "Bearer x", "Content-Type": "application/json" }, body: JSON.stringify(body),
  }));
  return { status: res.status, body: await res.json() };
}
/** A primeira tentativa já acabou (o reenvio não tem de esperar por ela). */
const age = (table: string) => { for (const r of db[table]) r.created_at = "2026-01-01T00:00:00Z"; };
const IMG = (n: number) => btoa(`imagem-${n}`);
const CID = (n: number) => `22222222-2222-4222-8222-${String(n).padStart(12, "0")}`;

const RUN = {
  date: "2026-12-20", kind: "treino", training_type: "continuo", name: "Corrida", name_is_auto: false, effort_rpe: 5, notes: "ok", shoe_id: null,
  images: [IMG(1)], mime_type: "image/jpeg", reviewed: true, typed: { distance_km: 10, duration_seconds: 3000 },
  read_details: { temperature_c: 12 },
};

test("corrida: a resposta repetida traz a linha toda; o reenvio com prints substitui sem perder nada", async () => {
  const first = await call("analyze-run", { ...RUN, client_request_id: CID(1) });
  assertEquals(first.status, 200, JSON.stringify(first.body));
  const again = await call("analyze-run", { ...RUN, name: "Outra", client_request_id: CID(1) });
  assertEquals([again.body.replayed, again.body.run.id, again.body.run.name], [true, first.body.run.id, "Corrida"]);
  assertEquals(again.body.run.photo_paths.length, 1);

  age("runs");
  Object.assign(db.runs[0], { race_id: "prova-1", start_time: "08:00", coach_notes: "dos valores de antes" });
  const oldPath = db.runs[0].photo_paths[0];
  const r = await call("analyze-run", {
    ...RUN, run_id: first.body.run.id, resend: true, name: "Longo", training_type: "longo", effort_rpe: 7, shoe_id: "33333333-3333-4333-8333-333333333333",
    images: [IMG(1), IMG(2)], typed: { distance_km: 12, duration_seconds: 3700 }, read_details: { temperature_c: 14 },
  });
  assertEquals([r.status, r.body.replayed, db.runs.length], [200, undefined, 1], JSON.stringify(r.body));
  const row = db.runs[0];
  assertEquals([row.name, row.training_type, row.effort_rpe, row.distance_km, row.duration_seconds], ["Longo", "longo", 7, 12, 3700]);
  assertEquals([row.shoe_id, row.details.temperature_c], ["33333333-3333-4333-8333-333333333333", 14]);
  // O que a app grava à parte fica; o comentário dos valores de antes sai.
  assertEquals([row.race_id, row.start_time, row.coach_notes, row.client_request_id], ["prova-1", "08:00", null, CID(1)]);
  assertEquals([row.photo_paths.length, row.photo_paths.includes(oldPath), bucket.has(oldPath)], [2, false, false]);
  assert(row.photo_paths.every((p: string) => bucket.has(p)));
});

test("corrida: o reenvio à mão (tirou os prints) grava como um registo à mão; de outro atleta ou apagada é 404", async () => {
  const id = db.runs[0].id;
  const manual = { mode: "manual", date: "2026-12-21", kind: "treino", training_type: "continuo", name: "À mão", distance_km: 8, duration_seconds: 2400, resend: true };
  const r = await call("analyze-run", { ...manual, run_id: id });
  assertEquals([r.status, db.runs[0].name, db.runs[0].photo_paths, db.runs[0].distance_km], [200, "À mão", [], 8], JSON.stringify(r.body));
  assertEquals(db.runs[0].details?.temperature_c, undefined);
  assertEquals([...bucket].filter((p) => p.startsWith(USER)).length, 0);
  db.runs.push({ id: "alheia", user_id: "outro", name: "x", created_at: "2026-01-01T00:00:00Z" });
  assertEquals((await call("analyze-run", { ...manual, run_id: "alheia" })).status, 404);
  assertEquals((await call("analyze-run", { ...manual, run_id: "nao-ha" })).status, 404);
  assertEquals(db.runs[1].name, "x");
});

test("corrida: uma falha a substituir deixa o registo e os prints dele como estavam", async () => {
  const first = await call("analyze-run", { ...RUN, client_request_id: CID(2) });
  age("runs");
  const row = db.runs.find((x) => x.id === first.body.run.id)!;
  db.runs.forEach((x) => x.coach_notes ??= null); // como na base: a coluna vem sempre
  const before = structuredClone(row);
  const files = [...bucket].sort();
  failNext = { table: "runs", method: "PATCH" };
  const r = await call("analyze-run", { ...RUN, run_id: row.id, resend: true, name: "Nova", images: [IMG(3)] });
  assertEquals([r.status, row, [...bucket].sort()], [500, before, files]);
});

const SET = (name: string, weight: number) => ({ exercise_name: name, set_index: 0, reps: 8, weight });
const GYM = {
  date: "2026-12-20", kind: "forca", name: "Pernas", categories: ["Pernas"], class_types: [], notes: null, exertion: 6,
  sets: [SET("Agachamento", 80), SET("Prensa", 120)], exercises_meta: [{ name: "Agachamento", goal: "3x8", block_type: "forca" }],
  images: [IMG(1)], mime_type: "image/jpeg", reviewed: true,
};

test("ginásio: repetida traz as séries; o reenvio troca séries, prints e objetivos sem contar outra execução", async () => {
  const first = await call("analyze-gym", { ...GYM, client_request_id: CID(3) });
  assertEquals([first.status, first.body.sets?.length], [200, 2], JSON.stringify(first.body));
  const again = await call("analyze-gym", { ...GYM, client_request_id: CID(3) });
  assertEquals([again.body.replayed, again.body.session.id, again.body.sets.length], [true, first.body.session.id, 2]);
  age("workout_sessions");
  const times = db.athlete_exercises.filter((e) => e.name === "Agachamento").at(-1)!.times_performed;

  const r = await call("analyze-gym", {
    ...GYM, session_id: first.body.session.id, resend: true, exertion: 8, images: [IMG(1), IMG(2)],
    sets: [SET("Agachamento", 90), SET("Lunges", 20)], exercises_meta: [{ name: "Lunges", goal: "2x10", block_type: "forca" }],
  });
  assertEquals(r.status, 200, JSON.stringify(r.body));
  assertEquals(r.body.sets.map((s: Row) => [s.exercise_name, s.weight]), [["Agachamento", 90], ["Lunges", 20]]);
  assertEquals(db.workout_session_sets.map((s) => [s.session_id, s.exercise_name]), [[r.body.session.id, "Agachamento"], [r.body.session.id, "Lunges"]]);
  assertEquals([db.workout_sessions.length, db.workout_sessions[0].exertion, db.workout_sessions[0].photo_paths.length], [1, 8, 2]);
  assertEquals(db.workout_sessions[0].exercises_meta[0].name, "Lunges");
  assertEquals(db.athlete_exercises.filter((e) => e.name === "Agachamento").at(-1)!.times_performed, times);

  // As séries novas não entram: ficam as que lá estavam.
  failNext = { table: "workout_session_sets", method: "POST" };
  const bad = await call("analyze-gym", { ...GYM, session_id: first.body.session.id, resend: true });
  assertEquals([bad.status, db.workout_session_sets.length, db.workout_sessions[0].exertion], [500, 2, 8]);
  // A linha não se atualiza: as séries novas saem outra vez.
  failNext = { table: "workout_sessions", method: "PATCH" };
  const bad2 = await call("analyze-gym", { ...GYM, session_id: first.body.session.id, resend: true });
  assertEquals([bad2.status, db.workout_session_sets.map((s) => s.exercise_name)], [500, ["Agachamento", "Lunges"]]);

  const manual = await call("analyze-gym", { ...GYM, images: undefined, reviewed: undefined, mode: "manual", session_id: first.body.session.id, resend: true });
  assertEquals([manual.status, manual.body.sets.length, db.workout_session_sets.length, db.workout_sessions[0].photo_paths], [200, 2, 2, []]);
});

test("avaliação: o reenvio troca valores, prints e classificações; à mão as classificações saem", async () => {
  const BODY = {
    date: "2026-12-20", notes: null, images: [IMG(1)], mime_type: "image/jpeg", reviewed: true, metrics: { weight_kg: 70, body_fat_pct: 15 },
    classifications: { body_fat_pct: "normal", source_app: "Zepp Life" },
  };
  const first = await call("analyze-body", { ...BODY, client_request_id: CID(4) });
  assertEquals(first.status, 200, JSON.stringify(first.body));
  const again = await call("analyze-body", { ...BODY, client_request_id: CID(4) });
  assertEquals([again.body.replayed, again.body.assessment.id], [true, first.body.assessment.id]);
  const id = first.body.assessment.id;
  db.body_assessments[0].assessment_time = "07:30";
  const r = await call("analyze-body", { ...BODY, assessment_id: id, resend: true, images: [IMG(1), IMG(2)], metrics: { weight_kg: 71 }, classifications: {} });
  const row = db.body_assessments[0];
  assertEquals([r.status, db.body_assessments.length, row.weight_kg, row.body_fat_pct, row.photo_paths.length], [200, 1, 71, null, 2], JSON.stringify(r.body));
  assertEquals([row.classifications?.body_fat_pct, row.assessment_time], [undefined, "07:30"]);
  const m = await call("analyze-body", { mode: "manual", date: "2026-12-20", metrics: { weight_kg: 72 }, assessment_id: id, resend: true });
  assertEquals([m.status, row.weight_kg, row.photo_paths, row.classifications], [200, 72, [], null], JSON.stringify(m.body));
});

const FOOD = (name: string, grams: number) => ({
  name, quantity_grams: grams, preview_grams: grams, calories_per_100g: 200, protein_per_100g: 10, carbs_per_100g: 20, fat_per_100g: 5,
});

test("refeição: o reenvio do registo revisto guarda alimentos, fotos e respostas, e não ensina a despensa duas vezes", async () => {
  const question = {
    id: "q1", kind: "preparacao", topic: "leite", item_name: "Galão", question: "Que leite levou?", options: ["Magro", "Meio-gordo"], assumed: "Meio-gordo",
    impact_kcal: 20, impact_protein_g: 0,
  };
  const MEAL = {
    date: "2026-12-20", meal_type: "lanche", meal_time: "16:00", notes: null, images: [IMG(1)], mime_type: "image/jpeg", reviewed: true,
    items: [FOOD("Galão", 200), FOOD("Queque", 80)], carol_questions: [{ ...question, answer: "Meio-gordo" }], facts: [{ topic: "queque", value: "caseiro" }],
  };
  const first = await call("analyze-meal", { ...MEAL, client_request_id: CID(5) });
  assertEquals([first.status, first.body.items?.length], [200, 2], JSON.stringify(first.body));
  const again = await call("analyze-meal", { ...MEAL, client_request_id: CID(5) });
  assertEquals([again.body.replayed, again.body.meal.id, again.body.items.length, again.body.meal.meal_items.length], [true, first.body.meal.id, 2, 2]);
  age("meals");
  const rules = structuredClone(db.athlete_food_rules);
  const foods = structuredClone(db.athlete_foods);

  const r = await call("analyze-meal", {
    ...MEAL, meal_id: first.body.meal.id, resend: true, meal_type: "pequeno-almoco", meal_time: "09:15", images: [IMG(1), IMG(2)],
    items: [FOOD("Galão", 250), FOOD("Banana", 100)],
  });
  assertEquals(r.status, 200, JSON.stringify(r.body));
  assertEquals(r.body.items.map((i: Row) => [i.name, i.quantity_grams]), [["Galão", 250], ["Banana", 100]]);
  const row = db.meals[0];
  assertEquals([db.meals.length, db.meal_items.length, row.meal_type, row.meal_time, row.photo_paths.length], [1, 2, "pequeno-almoco", "09:15", 2]);
  assertEquals([row.carol_questions[0].answer, r.body.unapplied_question_ids], ["Meio-gordo", []]);
  // As regras já somaram na primeira tentativa; na despensa entra só a banana.
  assertEquals(db.athlete_food_rules, rules);
  assertEquals(db.athlete_foods.slice(foods.length).map((f) => f.name), ["Banana"]);
});

test("a primeira tentativa atrasada não escreve o comentário dela por cima do do reenvio, nem quando o do reenvio falhou", async () => {
  // O reenvio com comentário; o reenvio sem ele (o Gemini recusa); e os dois à mão, sem prints que os distingam.
  const manual = { mode: "manual", date: "2026-12-20", kind: "treino", training_type: "continuo", name: "À mão", effort_rpe: 4, distance_km: 8, duration_seconds: 2400 };
  for (const [n, body, reply] of [[6, RUN, "comentário do reenvio"], [7, RUN, null], [8, manual, null]] as [number, Row, string | null][]) {
    const held = holdGemini(reply ? () => Promise.resolve(reply) : null);
    const first = call("analyze-run", { ...body, client_request_id: CID(n) });
    await held.waiting;
    const row = db.runs.find((x) => x.client_request_id === CID(n))!;
    row.created_at = "2026-01-01T00:00:00Z";
    const r = await call("analyze-run", { ...body, run_id: row.id, resend: true, effort_rpe: 8 });
    assertEquals([r.status, row.effort_rpe, row.coach_notes], [200, 8, reply], JSON.stringify(r.body));
    held.release("comentário de antes");
    assertEquals((await first).status, 200);
    assertEquals([row.effort_rpe, row.coach_notes], [8, reply]);
  }
  // Sem reenvio pelo meio, o comentário da primeira tentativa entra.
  geminiReply = () => Promise.resolve("comentário");
  const plain = await call("analyze-run", { ...manual, client_request_id: CID(9) });
  assertEquals(db.runs.find((x) => x.id === plain.body.run.id)!.coach_notes, "comentário");
});

test("o que a app grava a seguir ao registo não faz perder o comentário que ainda vem a caminho", async () => {
  const PROVA = { ...RUN, kind: "competicao", training_type: undefined, race_type: "estrada" };
  const MEAL = { date: "2026-12-20", meal_type: "lanche", notes: null, images: [IMG(1)], mime_type: "image/jpeg", reviewed: true, items: [FOOD("Galão", 200)], facts: [], carol_questions: [] };
  const cases: [string, string, Row, (row: Row) => Row][] = [
    // A prova: o dorsal e a classificação do diploma vão para runs.details.
    ["analyze-run", "runs", PROVA, (row) => ({ details: { ...row.details, bib_number: "123", overall_position: 40 }, race_id: "prova-1" })],
    ["analyze-run", "runs", RUN, () => ({ date: "2026-12-19", name: "Outra" })],
    ["analyze-gym", "workout_sessions", GYM, () => ({ date: "2026-12-19", name: "Outro" })],
    ["analyze-meal", "meals", MEAL, () => ({ date: "2026-12-19", meal_type: "jantar" })],
  ];
  for (const [i, [fn, table, body, change]] of cases.entries()) {
    const held = holdGemini(null);
    const first = call(fn, { ...body, client_request_id: CID(20 + i) });
    await held.waiting;
    const row = db[table].find((x) => x.client_request_id === CID(20 + i))!;
    const patch = change(row);
    Object.assign(row, patch);
    held.release("comentário da Carol");
    assertEquals([(await first).status, row.coach_notes], [200, "comentário da Carol"], `${fn} ${i}`);
    for (const [k, v] of Object.entries(patch)) assertEquals(row[k], v, `${fn} ${k}`);
  }
});

test("ginásio: o comentário atrasado não entra num reenvio que só mudou as séries", async () => {
  const body = { ...GYM, images: undefined, reviewed: undefined, mode: "manual" };
  const held = holdGemini(null);
  const first = call("analyze-gym", { ...body, client_request_id: CID(10) });
  await held.waiting;
  const row = db.workout_sessions.find((x) => x.client_request_id === CID(10))!;
  row.created_at = "2026-01-01T00:00:00Z";
  assertEquals((await call("analyze-gym", { ...body, sets: [SET("Agachamento", 95)], session_id: row.id, resend: true })).status, 200);
  held.release("comentário de antes");
  assertEquals([(await first).status, row.coach_notes], [200, null]);
});

test("ginásio: se as séries de antes não saírem, o registo volta aos valores, ao comentário e aos prints dele", async () => {
  const first = await call("analyze-gym", { ...GYM, client_request_id: CID(11) });
  const row = db.workout_sessions.find((x) => x.id === first.body.session.id)!;
  Object.assign(row, { created_at: "2026-01-01T00:00:00Z", coach_notes: "o de antes" });
  const mine = () => db.workout_session_sets.filter((x) => x.session_id === row.id);
  const [before, sets, files] = structuredClone([row, mine(), [...bucket].sort()]) as [Row, Row[], string[]];
  failNext = { table: "workout_session_sets", method: "DELETE" };
  const r = await call("analyze-gym", { ...GYM, session_id: row.id, resend: true, name: "Nova", exertion: 9, images: [IMG(4)], sets: [SET("Lunges", 20)] });
  assertEquals([r.status, row, mine(), [...bucket].sort()], [500, before, sets, files]);
});

test("se a base gravar e só a resposta se perder, o registo volta ao que era", async () => {
  const run = await call("analyze-run", { ...RUN, client_request_id: CID(30) });
  const gym = await call("analyze-gym", { ...GYM, client_request_id: CID(31) });
  const runRow = db.runs.find((x) => x.id === run.body.run.id)!;
  const gymRow = db.workout_sessions.find((x) => x.id === gym.body.session.id)!;
  for (const row of [runRow, gymRow]) Object.assign(row, { created_at: "2026-01-01T00:00:00Z", coach_notes: "o de antes" });
  const state = () => structuredClone([runRow, gymRow, db.workout_session_sets.filter((x) => x.session_id === gymRow.id), [...bucket].sort()]);
  const before = state();
  failNext = { table: "runs", method: "PATCH", lost: true };
  assertEquals((await call("analyze-run", { ...RUN, run_id: runRow.id, resend: true, name: "Nova", images: [IMG(5)] })).status, 500);
  assertEquals(state(), before);
  for (const [table, method] of [["workout_sessions", "PATCH"], ["workout_session_sets", "POST"]]) {
    failNext = { table, method, lost: true };
    const r = await call("analyze-gym", { ...GYM, session_id: gymRow.id, resend: true, name: "Nova", images: [IMG(5)], sets: [SET("Lunges", 20)] });
    assertEquals([r.status, state()], [500, before], `${table} ${method}`);
  }
});

test("se nem a reposição se conseguir gravar, as fotos do registo ficam, e repetir acerta tudo", async () => {
  const first = await call("analyze-gym", { ...GYM, client_request_id: CID(32) });
  const row = db.workout_sessions.find((x) => x.id === first.body.session.id)!;
  row.created_at = "2026-01-01T00:00:00Z";
  const old: string[] = [...row.photo_paths];
  const resend = () => call("analyze-gym", { ...GYM, session_id: row.id, resend: true, name: "Nova", images: [IMG(6)], sets: [SET("Lunges", 20)] });
  failNext = { table: "workout_session_sets", method: "DELETE", down: true };
  assertEquals((await resend()).status, 500);
  assert(row.photo_paths[0] !== old[0], "o registo ficou a apontar para as fotos novas");
  assert([...row.photo_paths, ...old].every((p) => bucket.has(p)), "nenhuma foto sai");
  isDown = false;
  assertEquals((await resend()).status, 200);
  assertEquals([row.name, db.workout_session_sets.filter((x) => x.session_id === row.id).map((x) => x.exercise_name)], ["Nova", ["Lunges"]]);
  assert(row.photo_paths.every((p: string) => bucket.has(p)));
});

test("dois reenvios em paralelo: o que leu o registo antes de o outro o trocar não grava, e pede para repetir", async () => {
  // Sem grupos musculares, a função pergunta-os ao Gemini antes de gravar: fica aí à espera.
  for (const [n, olderFirst] of [[12, false], [14, true]] as [number, boolean][]) {
    const first = await call("analyze-gym", { ...GYM, client_request_id: CID(n) });
    const row = db.workout_sessions.find((x) => x.id === first.body.session.id)!;
    row.created_at = "2026-01-01T00:00:00Z";
    const others = new Set([...bucket].filter((p) => !row.photo_paths.includes(p)));
    const resend = (name: string, weight: number, categories: string[] = []) =>
      call("analyze-gym", { ...GYM, categories, session_id: row.id, resend: true, name, sets: [SET("Agachamento", weight), SET("Prensa", weight)] });
    const heldA = holdGemini(null);
    const a = resend("A, o antigo", 81);
    await heldA.waiting;
    let late, ok;
    if (olderFirst) {
      const heldB = holdGemini(null);
      const b = resend("B, o novo", 82);
      await heldB.waiting;
      heldA.release("nada");
      ok = await a;
      heldB.release("nada");
      late = await b;
    } else {
      ok = await resend("B, o novo", 82, ["Pernas"]);
      heldA.release("nada");
      late = await a;
    }
    assertEquals([ok.status, late.status, late.body.retry], [200, 409, true]);
    const now = () => [row.name, db.workout_session_sets.filter((x) => x.session_id === row.id).map((x) => x.weight), [...bucket].filter((p) => !others.has(p))];
    assertEquals(now(), olderFirst ? ["A, o antigo", [81, 81], row.photo_paths] : ["B, o novo", [82, 82], row.photo_paths]);
    // Repetir o pedido do atleta grava-o por cima.
    assertEquals((await resend("B, o novo", 82, ["Pernas"])).status, 200);
    assertEquals(now(), ["B, o novo", [82, 82], row.photo_paths]);
  }
});

test("as quatro funções devolvem 409 com retry se o registo mudou desde que o reenvio o leu, sem gravar nada", async () => {
  const MEAL = { date: "2026-12-20", meal_type: "lanche", notes: null, images: [IMG(1)], mime_type: "image/jpeg", reviewed: true, items: [FOOD("Galão", 200)], facts: [], carol_questions: [] };
  const BODY = { date: "2026-12-20", notes: null, images: [IMG(1)], mime_type: "image/jpeg", reviewed: true, metrics: { weight_kg: 70 }, typed: { weight_kg: 70 } };
  const cases: [string, string, string, string, Row, Row][] = [
    ["analyze-run", "runs", "run_id", "run", RUN, { details: { bib_number: "9" } }],
    ["analyze-gym", "workout_sessions", "session_id", "session", GYM, { exertion: 2 }],
    ["analyze-meal", "meals", "meal_id", "meal", MEAL, { meal_type: "jantar" }],
    ["analyze-body", "body_assessments", "assessment_id", "assessment", BODY, { notes: "outra" }],
  ];
  for (const [i, [fn, table, idKey, key, body, change]] of cases.entries()) {
    const first = await call(fn, { ...body, client_request_id: CID(40 + i) });
    assertEquals(first.status, 200, JSON.stringify(first.body));
    const row = db[table].find((x) => x.id === first.body[key].id)!;
    row.created_at = "2026-01-01T00:00:00Z";
    const files = [...bucket].sort();
    const before = structuredClone({ ...row, ...change });
    onUpload = () => Object.assign(row, change);
    const r = await call(fn, { ...body, [idKey]: row.id, resend: true });
    assertEquals([r.status, r.body], [409, { error: "Esta gravação ainda não ficou feita. Tenta outra vez.", retry: true }], fn);
    assertEquals([row, [...bucket].sort()], [before, files], fn);
    // Repetido, relê o registo e grava.
    assertEquals((await call(fn, { ...body, [idKey]: row.id, resend: true })).status, 200, fn);
  }
});

test("o comentário e as respostas de um reenvio não entram por cima dos do reenvio seguinte", async () => {
  const run = await call("analyze-run", { ...RUN, client_request_id: CID(50) });
  const row = db.runs.find((x) => x.id === run.body.run.id)!;
  row.created_at = "2026-01-01T00:00:00Z";
  const held = holdGemini(() => Promise.resolve("comentário de B"));
  const a = call("analyze-run", { ...RUN, run_id: row.id, resend: true, name: "A" });
  await held.waiting;
  assertEquals((await call("analyze-run", { ...RUN, run_id: row.id, resend: true, name: "B" })).status, 200);
  held.release("comentário de A");
  assertEquals([(await a).status, row.name, row.coach_notes], [200, "B", "comentário de B"]);

  const q = { id: "q1", kind: "preparacao", topic: "leite do galão", item_name: "Galão", question: "Que leite levou?", options: ["Magro", "Meio-gordo"], assumed: "Meio-gordo", impact_kcal: 20, impact_protein_g: 0 };
  const MEAL = { date: "2026-12-20", meal_type: "lanche", notes: null, images: [IMG(1)], mime_type: "image/jpeg", reviewed: true, items: [FOOD("Galão", 200)], facts: [] };
  const meal = await call("analyze-meal", { ...MEAL, carol_questions: [q], client_request_id: CID(51) });
  const mealRow = db.meals.find((x) => x.id === meal.body.meal.id)!;
  mealRow.created_at = "2026-01-01T00:00:00Z";
  const resend = (answer: string) => call("analyze-meal", { ...MEAL, carol_questions: [{ ...q, answer }], meal_id: mealRow.id, resend: true });
  const heldMeal = holdGemini(null);
  const older = resend("Magro");
  await heldMeal.waiting;
  assertEquals([(await resend("Meio-gordo")).status, mealRow.carol_questions[0].answer], [200, "Meio-gordo"]);
  const saved = structuredClone(mealRow);
  heldMeal.release("nada");
  assertEquals([(await older).status, mealRow], [200, saved]);
});

test("refeição: as respostas atrasadas da primeira tentativa não entram por cima das do reenvio", async () => {
  const q = { id: "q1", kind: "preparacao", topic: "leite de aveia", item_name: "Galão", question: "Que leite levou?", options: ["Magro", "Meio-gordo"], assumed: "Meio-gordo", impact_kcal: 20, impact_protein_g: 0 };
  const MEAL = {
    date: "2026-12-20", meal_type: "lanche", meal_time: "16:00", notes: null, images: [IMG(1)], mime_type: "image/jpeg", reviewed: true, items: [FOOD("Galão", 200)], facts: [],
  };
  // A resposta que muda o alimento volta a estimá-lo: a primeira tentativa fica à espera do Gemini.
  const held = holdGemini(null);
  const first = call("analyze-meal", { ...MEAL, carol_questions: [{ ...q, answer: "Magro" }], client_request_id: CID(13) });
  await held.waiting;
  const row = db.meals.find((x) => x.client_request_id === CID(13))!;
  row.created_at = "2026-01-01T00:00:00Z";
  const r = await call("analyze-meal", { ...MEAL, items: [FOOD("Galão", 250)], carol_questions: [{ ...q, answer: "Meio-gordo" }], meal_id: row.id, resend: true });
  assertEquals([r.status, row.carol_questions[0].answer], [200, "Meio-gordo"], JSON.stringify(r.body));
  const saved = structuredClone(row);
  const rules = structuredClone(db.athlete_food_rules);
  held.release("nada");
  assertEquals((await first).status, 200);
  assertEquals([row, db.athlete_food_rules], [saved, rules]);
  assertEquals(db.meal_items.filter((x) => x.meal_id === row.id).map((x) => x.quantity_grams), [250]);
});

test("replaceSaved: 250 séries saem em lotes, e uma falha no segundo lote repõe as que já tinham saído", async () => {
  const sb = createClient(ENV.SUPABASE_URL, ENV.SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  db.muitas = [{ id: "s1", user_id: USER, name: "antes", coach_notes: "c" }];
  db.filhas = Array.from({ length: 250 }, () => ({ id: crypto.randomUUID(), fk: "s1", user_id: USER, n: 1 }));
  const before = structuredClone([db.muitas, db.filhas]);
  const replace = () =>
    replaceSaved(sb, "muitas", USER, structuredClone({ row: db.muitas[0], children: db.filhas }), { user_id: USER, name: "depois", coach_notes: null }, { table: "filhas", fk: "fk", rows: [{ n: 2 }] });
  longestUrl = 0;
  failNext = { table: "filhas", method: "DELETE", skip: 1 };
  assert((await replace()).error);
  const byId = (list: Row[]) => list.toSorted((x, y) => x.id < y.id ? -1 : 1);
  assertEquals([db.muitas, byId(db.filhas).map((x) => [x.id, x.fk, x.n])], [before[0], byId(before[1]).map((x) => [x.id, x.fk, x.n])]);
  assertEquals((await replace()).error, undefined);
  assertEquals([db.muitas[0].name, db.filhas.map((x) => x.n)], ["depois", [2]]);
  assert(longestUrl < 5000, String(longestUrl));
});

test("sem resend, a edição com id é a de sempre; o guarda do comentário está nas três", async () => {
  // Sem modo e sem resend, um session_id sem prints guardados continua a ser a reanálise.
  const r = await call("analyze-gym", { ...GYM, session_id: db.workout_sessions[0].id });
  assertEquals([r.status, String(r.body.error).includes("não tem imagens guardadas")], [400, true]);
  for (const f of ["analyze-run", "analyze-gym", "analyze-meal"]) {
    const src = await Deno.readTextFile(new URL(`../${f}/index.ts`, import.meta.url));
    assert(src.includes('await (ctx.fresh ? write.is("coach_notes", null) : write);'), f);
  }
  assert(geminiCalls > 0);
});

Deno.test("no fim, o ambiente fica como estava (não liga o disjuntor nos ficheiros seguintes)", () => {
  assert(!Object.entries(ENV).some(([k, v]) => Deno.env.get(k) === v));
});
