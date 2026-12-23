// O contrato do «Tentar de novo» com valores mudados (20.ª crítica, P1 5), nos
// handlers a sério das quatro funções: registo novo → a mesma tentativa outra
// vez (replayed) → reenvio (resend: true) com outro corpo. A rede é toda
// simulada: um PostgREST em memória, o Storage e o Gemini (que recusa — o
// comentário da Carol é best-effort).
import { assert, assertEquals } from "jsr:@std/assert@1";

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
const USER = "11111111-1111-4111-8111-111111111111";
const db: Record<string, Row[]> = {};
const bucket = new Set<string>();
let geminiCalls = 0;
/** O que o Gemini responde (null: recusa). */
let geminiReply: (() => Promise<string>) | null = null;
let failNext: { table: string; method: string } | null = null;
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
    bucket.add(decodeURIComponent(url.pathname.split("/").slice(5).join("/")));
    await req.body?.cancel();
    return json({ Key: "ok" });
  }
  if (url.pathname.startsWith("/rest/v1/rpc/")) return json({ code: "PGRST202", message: "sem rpc" }, 404);
  const table = url.pathname.replace("/rest/v1/", "");
  const rows = (db[table] ??= []);
  if (failNext && failNext.table === table && failNext.method === req.method) {
    failNext = null;
    return json({ code: "XX000", message: "falhou" }, 500);
  }
  const one = (req.headers.get("accept") ?? "").includes("vnd.pgrst.object");
  const reply = (list: Row[]) => {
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
async function loadHandlers() {
  if (handlers["analyze-run"]) return;
  Deno.env.set("GEMINI_API_KEY", "teste");
  Deno.env.set("SUPABASE_URL", "http://supabase.test");
  Deno.env.set("SUPABASE_ANON_KEY", "anon");
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "service");
  globalThis.fetch = fakeFetch as typeof fetch;
  let last: Handler | null = null;
  // deno-lint-ignore no-explicit-any
  (Deno as any).serve = (h: Handler) => { last = h; };
  await import("../analyze-run/index.ts"); handlers["analyze-run"] = last!;
  await import("../analyze-gym/index.ts"); handlers["analyze-gym"] = last!;
  await import("../analyze-body/index.ts"); handlers["analyze-body"] = last!;
  await import("../analyze-meal/index.ts"); handlers["analyze-meal"] = last!;
}
async function call(fn: string, body: Row): Promise<{ status: number; body: Row }> {
  const res = await handlers[fn](new Request(`http://edge.test/${fn}`, {
    method: "POST", headers: { Authorization: "Bearer x", "Content-Type": "application/json" }, body: JSON.stringify(body),
  }));
  return { status: res.status, body: await res.json() };
}
/** A primeira tentativa já acabou (o reenvio não tem de esperar por ela). */
const age = (table: string) => { for (const r of db[table]) r.created_at = "2026-01-01T00:00:00Z"; };
const opts = { sanitizeOps: false, sanitizeResources: false };
const IMG = (n: number) => btoa(`imagem-${n}`);
const CID = (n: number) => `22222222-2222-4222-8222-${String(n).padStart(12, "0")}`;

const RUN = {
  date: "2026-12-20", kind: "treino", training_type: "continuo", name: "Corrida", name_is_auto: false, effort_rpe: 5, notes: "ok", shoe_id: null,
  images: [IMG(1)], mime_type: "image/jpeg", reviewed: true, typed: { distance_km: 10, duration_seconds: 3000 },
  read_details: { temperature_c: 12 },
};

Deno.test({ name: "corrida: a resposta repetida traz a linha toda; o reenvio com prints substitui sem perder nada", ...opts }, async () => {
  await loadHandlers();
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

Deno.test({ name: "corrida: o reenvio à mão (tirou os prints) grava como um registo à mão; de outro atleta ou apagada é 404", ...opts }, async () => {
  await loadHandlers();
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

Deno.test({ name: "corrida: uma falha a substituir deixa o registo e os prints dele como estavam", ...opts }, async () => {
  await loadHandlers();
  const first = await call("analyze-run", { ...RUN, client_request_id: CID(2) });
  age("runs");
  const row = db.runs.find((x) => x.id === first.body.run.id)!;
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

Deno.test({ name: "ginásio: repetida traz as séries; o reenvio troca séries, prints e objetivos sem contar outra execução", ...opts }, async () => {
  await loadHandlers();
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

Deno.test({ name: "avaliação: o reenvio troca valores, prints e classificações; à mão as classificações saem", ...opts }, async () => {
  await loadHandlers();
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

Deno.test({ name: "refeição: o reenvio do registo revisto guarda alimentos, fotos e respostas, e não ensina a despensa duas vezes", ...opts }, async () => {
  await loadHandlers();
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

Deno.test({ name: "a primeira tentativa atrasada não escreve o comentário dela por cima do do reenvio", ...opts }, async () => {
  await loadHandlers();
  let release = (_: string) => {};
  let started = () => {};
  const firstAtGemini = new Promise<void>((r) => { started = r; });
  geminiReply = () => { started(); return new Promise((r) => { release = r; }); };
  const first = call("analyze-run", { ...RUN, client_request_id: CID(6) });
  await firstAtGemini;
  const row = db.runs.find((x) => x.client_request_id === CID(6))!;
  row.created_at = "2026-01-01T00:00:00Z";
  const releaseFirst = release;
  geminiReply = () => Promise.resolve("comentário do reenvio");
  const r = await call("analyze-run", { ...RUN, run_id: row.id, resend: true, name: "Nova" });
  assertEquals([r.status, r.body.run.coach_notes, row.coach_notes], [200, "comentário do reenvio", "comentário do reenvio"]);
  releaseFirst("comentário de antes");
  assertEquals((await first).status, 200);
  assertEquals([row.name, row.coach_notes], ["Nova", "comentário do reenvio"]);
  geminiReply = null;
});

Deno.test({ name: "sem resend, a edição com id é a de sempre; o guarda do comentário está nas três", ...opts }, async () => {
  await loadHandlers();
  // Sem modo e sem resend, um session_id sem prints guardados continua a ser a reanálise.
  const r = await call("analyze-gym", { ...GYM, session_id: db.workout_sessions[0].id });
  assertEquals([r.status, String(r.body.error).includes("não tem imagens guardadas")], [400, true]);
  for (const f of ["analyze-run", "analyze-gym", "analyze-meal"]) {
    const src = await Deno.readTextFile(new URL(`../${f}/index.ts`, import.meta.url));
    assert(src.includes('await (ctx.fresh ? write.is("coach_notes", null) : write);'), f);
  }
  assert(geminiCalls > 0);
});
