import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import {
  ACCOUNT_BUCKETS,
  ACCOUNT_DELETION_GRACE_DAYS,
  ACCOUNT_DELETION_PENDING_CODE,
  accountDeletionDate,
  accountDeletionPendingBody,
  isAccountDeletionPending,
} from "./accountDeletion.ts";

const MIGRATION = new URL("../../migrations/20261130220214_account_deletion.sql", import.meta.url);

// deno-lint-ignore no-explicit-any
function fakeProfiles(result: { data?: any; error?: any } | "throw") {
  return {
    from: (t: string) => {
      assertEquals(t, "profiles");
      return {
        select: (cols: string) => {
          assertEquals(cols, "deletion_requested_at");
          return {
            eq: () => ({
              maybeSingle: () => (result === "throw" ? Promise.reject(new Error("rede")) : Promise.resolve(result)),
            }),
          };
        },
      };
    },
  };
}

Deno.test("apagar a conta: a data é o pedido + 14 dias", () => {
  assertEquals(ACCOUNT_DELETION_GRACE_DAYS, 14);
  assertEquals(accountDeletionDate("2026-11-30T10:00:00Z").toISOString(), "2026-12-14T10:00:00.000Z");
});

Deno.test("apagar a conta: o 409 leva o código que o Frontend lê", () => {
  const body = accountDeletionPendingBody();
  assertEquals(body.code, ACCOUNT_DELETION_PENDING_CODE);
  assertEquals(body.code, "account_deletion_pending");
  assertStringIncludes(body.error, "cancela o pedido no Perfil");
});

Deno.test("isAccountDeletionPending: pendente só com a data; um erro falha aberto", async () => {
  assertEquals(await isAccountDeletionPending(fakeProfiles({ data: { deletion_requested_at: "2026-11-30T10:00:00Z" }, error: null }), "u"), true);
  assertEquals(await isAccountDeletionPending(fakeProfiles({ data: { deletion_requested_at: null }, error: null }), "u"), false);
  assertEquals(await isAccountDeletionPending(fakeProfiles({ data: null, error: null }), "u"), false);
  // A coluna ainda não existir (42703) ou a rede falhar não cala a Carol a toda a gente.
  assertEquals(await isAccountDeletionPending(fakeProfiles({ data: null, error: { code: "42703" } }), "u"), false);
  assertEquals(await isAccountDeletionPending(fakeProfiles("throw"), "u"), false);
});

Deno.test("a migration: as colunas, o guard, as RPCs do próprio e nada a anon", async () => {
  const sql = await Deno.readTextFile(MIGRATION);
  assertStringIncludes(sql, "add column if not exists deletion_requested_at timestamptz,\n  add column if not exists deletion_purging_at timestamptz;");
  // O guard: num INSERT ficam null, num UPDATE ficam as que estavam — as duas.
  for (const col of ["deletion_requested_at", "deletion_purging_at"]) {
    assertStringIncludes(sql, `    new.${col} := null;`);
    assertStringIncludes(sql, `    new.${col} := old.${col};`);
  }
  // As RPCs: só auth.uid(), devolvem a data (pedido + 14 dias), repetir não muda.
  assertStringIncludes(sql, "set deletion_requested_at = coalesce(deletion_requested_at, now())");
  assertStringIncludes(sql, "return v_at + interval '14 days';");
  for (const fn of ["request_account_deletion()", "cancel_account_deletion()"]) {
    assertStringIncludes(sql, `revoke all on function public.${fn} from public, anon;`);
    assertStringIncludes(sql, `grant execute on function public.${fn} to authenticated;`);
  }
  // As da purga: só o service role.
  for (const fn of ["account_deletion_due()", "claim_account_deletion(uuid)", "account_storage_objects(uuid)", "finish_account_deletion(uuid)"]) {
    assertStringIncludes(sql, `revoke all on function public.${fn} from public, anon, authenticated;`);
    assertStringIncludes(sql, `grant execute on function public.${fn} to service_role;`);
  }
  assert(!/grant[^;]*\bto\s+anon\b/i.test(sql), "nada a anon");
  assert(!sql.includes("purge_account_rows"), "a função antiga, sem reclamação, saiu");
});

Deno.test("a migration: depois de reclamada, não se cancela (com o perfil trancado)", async () => {
  const sql = await Deno.readTextFile(MIGRATION);
  const cancel = sql.slice(sql.indexOf("create or replace function public.cancel_account_deletion()"), sql.indexOf("revoke all on function public.request_account_deletion()"));
  assertStringIncludes(cancel, "select deletion_purging_at into v_purging\n    from public.profiles\n   where id = v_uid\n     for update;");
  assertStringIncludes(cancel, "raise exception 'A conta já está a ser apagada.' using errcode = '55000';");
  assert(cancel.indexOf("raise exception 'A conta já está a ser apagada.'") < cancel.indexOf("set deletion_requested_at = null"));
});

Deno.test("a migration: a reclamação decide tudo — trancada, prazo, 'busy' há menos de 30 min, retoma depois", async () => {
  const sql = await Deno.readTextFile(MIGRATION);
  const claim = sql.slice(sql.indexOf("create or replace function public.claim_account_deletion(p_user uuid)"), sql.indexOf("-- Os ficheiros do atleta"));
  assertStringIncludes(claim, "   where id = p_user\n     for update;");
  assertStringIncludes(claim, "if v_purging > now() - interval '30 minutes' then\n      return 'busy';");
  assertStringIncludes(claim, "elsif v_requested is null or v_requested > now() - interval '14 days' then\n    return 'not_due';");
  assertStringIncludes(claim, "update public.profiles set deletion_purging_at = now() where id = p_user;\n  return 'claimed';");
  // As já reclamadas voltam na execução seguinte.
  assertStringIncludes(sql, "   where p.deletion_purging_at is not null\n      or (p.deletion_requested_at is not null");
});

Deno.test("a migration: os ficheiros só pela pasta do uid, 1000 de cada vez", async () => {
  const sql = await Deno.readTextFile(MIGRATION);
  const fn = sql.slice(sql.indexOf("create or replace function public.account_storage_objects(p_user uuid)"), sql.indexOf("-- O fecho"));
  assertStringIncludes(fn, "and (storage.foldername(o.name))[1] = p_user::text\n   order by o.bucket_id, o.name\n   limit 1000");
  assert(!/o\.owner/.test(fn), "não pelo owner");
  for (const b of ACCOUNT_BUCKETS) assertStringIncludes(fn, `'${b}'`);
  assertEquals(ACCOUNT_BUCKETS.length, 7);
});

Deno.test("a migration: o fecho numa só transação — só reclamada, as SET NULL, os bugs pelo email só sem user_id, e o auth.users", async () => {
  const sql = await Deno.readTextFile(MIGRATION);
  const fin = sql.slice(sql.indexOf("create or replace function public.finish_account_deletion(p_user uuid)"), sql.indexOf("revoke all on function public.account_deletion_due()"));
  assertStringIncludes(fin, "      and deletion_purging_at is not null\n      for update;\n  if not found then\n    return false;");
  for (const t of ["push_subscriptions", "water_logs", "ai_usage", "app_logs", "unknown_app_image_logs", "bug_reports"]) {
    assertStringIncludes(fin, `delete from public.${t}`);
  }
  assertStringIncludes(fin, "or (user_id is null and v_email is not null and lower(user_email) = lower(v_email));");
  // O auth.users por último, na mesma função (a mesma transação).
  assertStringIncludes(fin, "delete from auth.users where id = p_user;\n  return true;");
  assert(fin.indexOf("delete from public.bug_reports") < fin.indexOf("delete from auth.users"));
});

Deno.test("a migration: o cron lê o segredo do vault", async () => {
  const sql = await Deno.readTextFile(MIGRATION);
  assertStringIncludes(sql, "select cron.schedule(\n  'purge-deleted-accounts',\n  '47 3 * * *',");
  assertStringIncludes(sql, "(select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')");
});

Deno.test("enquanto está pendente: sem lembretes da água, sem notificações da Carol, sem chat e sem resumo", async () => {
  const read = (p: string) => Deno.readTextFile(new URL(p, import.meta.url));
  const water = await read("../send-water-reminders/index.ts");
  assertStringIncludes(water, '.eq("water_reminder_enabled", true)\n      // Conta para apagar (M6, 2026-11-30): sem lembretes enquanto o pedido está pendente.\n      .is("deletion_requested_at", null);'.replaceAll("\n", water.includes("\r\n") ? "\r\n" : "\n"));
  const tick = await read("../coach-proactive-tick/index.ts");
  assertStringIncludes(tick, '.in("id", userIds).eq("carol_push_enabled", true).is("deletion_requested_at", null)');
  // No chat e no resumo, a verificação vem antes da quota e do Gemini.
  for (const [p, before] of [["../coach-chat/index.ts", "checkGeminiQuota(userId"], ["../coach-daily-summary/index.ts", "// ── Cache"]] as const) {
    const src = await read(p);
    const gate = src.indexOf("if (await isAccountDeletionPending(sb, userId)) return jsonResponse(accountDeletionPendingBody(), 409);");
    assert(gate > 0, p);
    assert(gate < src.indexOf(before), `${p}: a verificação tem de vir antes de ${before}`);
  }
});
