import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import {
  EXPORTS_PER_DAY,
  exportLogRow,
  exportQuotaBody,
  exportResponse,
  parseExportData,
  reservationId,
  SIGN_BATCH,
  SIGNED_URL_SECONDS,
  signFiles,
} from "./export.ts";

const U = "11111111-1111-1111-1111-111111111111";
const MIGRATION = new URL("../../migrations/20261130234234_export_my_data.sql", import.meta.url);

Deno.test("parseExportData: a forma do jsonb, e o que não a tiver fica de fora", () => {
  const d = parseExportData({
    tables: { runs: [{ id: "r1" }], profiles: [{ id: U }], estranha: "não é lista" },
    files: [{ bucket: "run-photos", path: `${U}/a.jpg` }, { bucket: 1, path: "x" }, null],
    truncated: { tables: { app_logs: 812, x: "y" }, files: null },
  });
  assertEquals(Object.keys(d.tables), ["runs", "profiles"]);
  assertEquals(d.files, [{ bucket: "run-photos", path: `${U}/a.jpg` }]);
  assertEquals(d.truncated, { tables: { app_logs: 812 }, files: null });
  assertEquals(parseExportData(null), { tables: {}, files: [], truncated: { tables: {}, files: null } });
});

Deno.test("signFiles: por bucket e em lotes, 7 dias; um lote que falhe fica com url null", async () => {
  assertEquals(SIGNED_URL_SECONDS, 604800);
  const calls: string[] = [];
  const files = [
    ...Array.from({ length: SIGN_BATCH + 3 }, (_, i) => ({ bucket: "meal-photos", path: `${U}/${i}.jpg` })),
    { bucket: "run-photos", path: `${U}/r.jpg` },
  ];
  const out = await signFiles(files, (bucket, paths) => {
    calls.push(`${bucket}:${paths.length}`);
    if (bucket === "run-photos") return Promise.reject(new Error("x"));
    return Promise.resolve(paths.map((p) => ({ path: p, signedUrl: `https://s/${bucket}/${p}?t=1` })));
  });
  assertEquals(calls, [`meal-photos:${SIGN_BATCH}`, "meal-photos:3", "run-photos:1"]);
  assertEquals(out.length, files.length);
  assertEquals(out[0], { bucket: "meal-photos", path: `${U}/0.jpg`, url: `https://s/meal-photos/${U}/0.jpg?t=1` });
  assertEquals(out.at(-1), { bucket: "run-photos", path: `${U}/r.jpg`, url: null });
});

Deno.test("exportResponse: o contrato — exported_at, user {id, email}, tables, files, truncated", () => {
  const data = parseExportData({ tables: { runs: [] }, files: [], truncated: { tables: {}, files: null } });
  const res = exportResponse({ id: U, email: "a@b.pt" }, data, [], new Date("2026-11-30T23:00:00Z"));
  assertEquals(Object.keys(res), ["exported_at", "user", "tables", "files", "truncated"]);
  assertEquals(res.exported_at, "2026-11-30T23:00:00.000Z");
  assertEquals(res.user, { id: U, email: "a@b.pt" });
  assertEquals(res.truncated, { tables: {}, files: null });
});

Deno.test("exportLogRow: só contagens — sem user_id, emails, ids nem caminhos", () => {
  const data = parseExportData({ tables: { runs: [{ id: "r1" }, { id: "r2" }], profiles: [{ id: U, display_name: "Rui" }] }, files: [], truncated: { tables: { app_logs: 900 } } });
  const files = [{ bucket: "run-photos", path: `${U}/a.jpg`, url: "https://s/x" }, { bucket: "run-photos", path: `${U}/b.jpg`, url: null }];
  const row = exportLogRow(data, files);
  assertEquals(row, {
    user_id: null,
    level: "error",
    event: "export_my_data",
    message: "Exportação de dados: 2 tabelas, 3 linhas, 2 ficheiros (1 sem URL)",
    meta: { tables: 2, rows: 3, files: 2, unsigned: 1, truncated_tables: 1 },
  });
  const s = JSON.stringify(row);
  assert(!s.includes(U) && !s.includes("@") && !s.includes("Rui") && !s.includes(".jpg"));
});

Deno.test("a quota: 3 por 24 horas, 429 com o texto pronto a mostrar", () => {
  assertEquals(EXPORTS_PER_DAY, 3);
  assertEquals(exportQuotaBody(), {
    error: "Já descarregaste os teus dados 3 vezes nas últimas 24 horas. Tenta mais tarde.",
    code: "export_quota",
  });
});

Deno.test("reservationId: o id da reserva, ou null (sem quota)", () => {
  assertEquals(reservationId(42), 42);
  assertEquals(reservationId(null), null);
  assertEquals(reservationId(true), null);
  assertEquals(reservationId(0), null);
  assertEquals(reservationId("42"), null);
});

Deno.test("a função: OPTIONS, só POST, e sem Authorization é 401", async () => {
  const { handler } = await import("./index.ts");
  const opt = await handler(new Request("http://x", { method: "OPTIONS" }));
  assertEquals(opt.status, 200);
  await opt.body?.cancel();
  const get = await handler(new Request("http://x", { method: "GET" }));
  assertEquals(get.status, 405);
  await get.body?.cancel();
  // Um id no corpo não muda nada: sem JWT, 401.
  const res = await handler(new Request("http://x", { method: "POST", body: JSON.stringify({ user_id: U }) }));
  assertEquals(res.status, 401);
  await res.body?.cancel();
});

Deno.test("a função: o uid vem do JWT e o corpo nunca se lê; a quota antes dos dados", async () => {
  const src = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  assert(!/req\.(json|text|formData|arrayBuffer)\(/.test(src), "o corpo não se lê");
  assertStringIncludes(src, "const user = { id: userData.user.id, email: userData.user.email ?? null };");
  assertStringIncludes(src, 'admin.rpc("reserve_data_export", { p_user: user.id })');
  assertStringIncludes(src, 'admin.rpc("export_user_data", { p_user: user.id })');
  assert(src.indexOf('"reserve_data_export"') < src.indexOf('"export_user_data"'));
  assertStringIncludes(src, "if (reservation === null) return jsonResponse(exportQuotaBody(), 429);");
  // Concluída conta; uma falha liberta a reserva (no catch) e não gasta a quota.
  assertStringIncludes(src, 'admin.rpc("complete_data_export", { p_id: reservation })');
  const katch = src.slice(src.indexOf("} catch (e) {"));
  assertStringIncludes(katch, 'await admin.rpc("release_data_export", { p_id: reservation });');
  // Um erro nos dados vai para o catch (liberta), não sai antes.
  assertStringIncludes(src, 'if (dataErr) throw new Error("export_user_data");');
  const toml = await Deno.readTextFile(new URL("../../config.toml", import.meta.url));
  assert(/\[functions\.export-my-data\]\r?\nverify_jwt = true/.test(toml));
});

Deno.test("a migration: a quota com lock por atleta, 3 CONCLUÍDAS em 24 h (mais as em curso há < 5 min); tudo só do service role", async () => {
  const sql = await Deno.readTextFile(MIGRATION);
  assertStringIncludes(sql, "user_id      uuid not null references auth.users(id) on delete cascade,");
  assertStringIncludes(sql, "completed_at timestamptz\n);");
  assertStringIncludes(sql, "perform pg_advisory_xact_lock(hashtextextended('data_export:' || p_user::text, 0));");
  assertStringIncludes(
    sql,
    "and exported_at > now() - interval '24 hours'\n     and (completed_at is not null or exported_at > now() - interval '5 minutes');\n  if v_n >= 3 then\n    return null;",
  );
  assertStringIncludes(sql, "insert into public.data_exports (user_id) values (p_user) returning id into v_id;");
  assertStringIncludes(sql, "update public.data_exports set completed_at = now() where id = p_id and completed_at is null");
  assertStringIncludes(sql, "delete from public.data_exports where id = p_id and completed_at is null");
  for (const fn of ["reserve_data_export(uuid)", "complete_data_export(bigint)", "release_data_export(bigint)", "export_user_data(uuid)"]) {
    assertStringIncludes(sql, `revoke all on function public.${fn} from public, anon, authenticated;`);
    assertStringIncludes(sql, `grant execute on function public.${fn} to service_role;`);
  }
  assertStringIncludes(sql, "revoke all on public.data_exports from public, anon, authenticated;");
  assert(!/grant[^;]*\bto\s+(anon|authenticated)\b/i.test(sql));
});

Deno.test("a migration: as tabelas vêm das FKs (user_id → auth.users, ou o perfil), sem as internas", async () => {
  const sql = await Deno.readTextFile(MIGRATION);
  const fn = sql.slice(sql.indexOf("create or replace function public.export_user_data"), sql.indexOf("revoke all on function public.reserve_data_export"));
  assertStringIncludes(fn, "from pg_constraint c");
  assertStringIncludes(fn, "(c.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass) and a.attname = 'user_id')");
  assertStringIncludes(fn, "or (cl.relname = 'profiles' and a.attname = 'id' and c.confrelid = 'auth.users'::regclass)");
  for (const t of ["account_purge_failures", "ai_request_reservations", "ai_usage", "assistant_access_log", "assistant_tokens", "data_exports", "push_subscriptions"]) {
    assertStringIncludes(fn, `'${t}'`);
  }
  assertStringIncludes(fn, "and cl.relname <> all (c_skip_tables)");
  // Sempre do próprio: a coluna da FK = p_user, em SQL dinâmico com parâmetro.
  assertStringIncludes(fn, "'select count(*) from public.%I where %I = $1', r.tbl, r.col)");
  assertStringIncludes(fn, "from (select * from public.%I where %I = $1 %s limit %s) t");
});

Deno.test("a migration: nunca saem segredos, colunas de admin nem ids de outros", async () => {
  const sql = await Deno.readTextFile(MIGRATION);
  const fn = sql.slice(sql.indexOf("create or replace function public.export_user_data"), sql.indexOf("revoke all on function public.reserve_data_export"));
  assertStringIncludes(fn, "and (at.attname ~ '(token|secret|password|hash|p256dh|endpoint)'\n            or at.attname = 'auth'");
  for (const c of [
    "profiles.is_admin", "profiles.bug_reviewer", "profiles.coach_chat_busy_since", "profiles.deletion_purging_at",
    "bug_reports.resolved_by", "unknown_app_image_logs.admin_notes", "cup_results.bib_key",
    "cup_enrollments.entry_by", "cup_enrollments.match_refused_key", "cup_enrollments.standings_refused_keys",
  ]) assertStringIncludes(fn, `'${c}'`);
  assertStringIncludes(fn, "jsonb_agg(to_jsonb(t) - $2)");
});

Deno.test("a migration: o tamanho — 5000 por tabela, 500 em app_logs, 2000 ficheiros, e o que se cortar vai em truncated", async () => {
  const sql = await Deno.readTextFile(MIGRATION);
  assertStringIncludes(sql, "c_max_rows      constant integer := 5000;");
  assertStringIncludes(sql, "c_max_app_logs  constant integer := 500;");
  assertStringIncludes(sql, "c_max_files     constant integer := 2000;");
  assertStringIncludes(sql, "v_truncated := v_truncated || jsonb_build_object(r.tbl, v_total);");
  // Sem created_at, o corte é pela chave primária (estável).
  assertStringIncludes(sql, "v_order := 'order by created_at desc nulls last';");
  assertStringIncludes(sql, "select 'order by ' || string_agg(quote_ident(at.attname), ', ' order by k.ord)");
  assertStringIncludes(sql, "and ix.indisprimary;");
  assertStringIncludes(sql, "and (storage.foldername(o.name))[1] = p_user::text");
});
