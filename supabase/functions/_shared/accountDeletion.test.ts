import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import {
  ACCOUNT_BUCKETS,
  ACCOUNT_DELETION_GRACE_DAYS,
  ACCOUNT_DELETION_PENDING_CODE,
  accountDeletionDate,
  accountDeletionPendingBody,
  isAccountDeletionPending,
} from "./accountDeletion.ts";

const MIGRATION = new URL("../../migrations/20261130120000_account_deletion.sql", import.meta.url);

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

Deno.test("a migration: a coluna, o guard, as RPCs do próprio e nada a anon", async () => {
  const sql = await Deno.readTextFile(MIGRATION);
  assertStringIncludes(sql, "add column if not exists deletion_requested_at timestamptz;");
  // O guard: num INSERT fica null, num UPDATE fica a que estava.
  assertStringIncludes(sql, "    new.deletion_requested_at := null;");
  assertStringIncludes(sql, "    new.deletion_requested_at := old.deletion_requested_at;");
  // As RPCs: só auth.uid(), devolvem a data (pedido + 14 dias), repetir não muda.
  assertStringIncludes(sql, "set deletion_requested_at = coalesce(deletion_requested_at, now())");
  assertStringIncludes(sql, "return v_at + interval '14 days';");
  for (const fn of ["request_account_deletion()", "cancel_account_deletion()"]) {
    assertStringIncludes(sql, `revoke all on function public.${fn} from public, anon;`);
    assertStringIncludes(sql, `grant execute on function public.${fn} to authenticated;`);
  }
  // As da purga: só o service role.
  for (const fn of ["account_deletion_due()", "account_storage_objects(uuid)", "purge_account_rows(uuid)"]) {
    assertStringIncludes(sql, `revoke all on function public.${fn} from public, anon, authenticated;`);
    assertStringIncludes(sql, `grant execute on function public.${fn} to service_role;`);
  }
  assert(!/grant[^;]*\bto\s+anon\b/i.test(sql), "nada a anon");
});

Deno.test("a migration: a purga apaga as tabelas SET NULL e os 7 buckets, e o cron lê o segredo do vault", async () => {
  const sql = await Deno.readTextFile(MIGRATION);
  for (const t of ["push_subscriptions", "water_logs", "ai_usage", "app_logs", "unknown_app_image_logs", "bug_reports"]) {
    assertStringIncludes(sql, `delete from public.${t}`);
  }
  assertStringIncludes(sql, "or (v_email is not null and lower(user_email) = lower(v_email))");
  // O prazo confirma-se outra vez, com o perfil trancado.
  assertStringIncludes(sql, "and deletion_requested_at <= now() - interval '14 days'\n      for update;");
  for (const b of ACCOUNT_BUCKETS) assertStringIncludes(sql, `'${b}'`);
  assertEquals(ACCOUNT_BUCKETS.length, 7);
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
