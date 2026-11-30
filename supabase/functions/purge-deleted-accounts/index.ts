// IronCoach · purge-deleted-accounts Edge Function
// (M6 da 2.ª auditoria, 2026-11-30; migration 20261130220214_account_deletion.sql)
//
// Apaga as contas pedidas há 14 dias ou mais. Corre uma vez por dia pelo
// pg_cron (job 'purge-deleted-accounts', 03:47 UTC, criado pela migration),
// autenticada com o CRON_SECRET no cabeçalho x-cron-secret — nunca por um
// utilizador (verify_jwt = false no config.toml; a autenticação é o segredo,
// verificado em tempo constante).
//
// A ordem e as paragens estão em purge.ts: reclamar a conta (com o perfil
// trancado) antes de apagar o que quer que seja; os ficheiros; e o fecho numa
// só transação SQL (as linhas e o auth.users); e mais uma passagem pela pasta
// dele depois do fecho. O registo (app_logs, sem user_id) leva só contagens —
// nada de ids, emails ou nomes —, e uma linha de nível error
// ('purge_deleted_accounts_stuck') quando há contas que falharam em 3 dias
// diferentes ou mais.

import { createClient } from "jsr:@supabase/supabase-js@2";
import { timingSafeEqual } from "../_shared/timingSafeEqual.ts";
import { type ClaimResult, type PurgeDeps, purgeAccount, purgeLogRows, type PurgeResult, purgeSummary, type StorageObject } from "./purge.ts";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const CLAIM_RESULTS: ReadonlySet<string> = new Set(["claimed", "busy", "not_due"]);

export async function handler(req: Request): Promise<Response> {
  const cronSecret = Deno.env.get("CRON_SECRET");
  if (!cronSecret || !timingSafeEqual(req.headers.get("x-cron-secret"), cronSecret)) {
    return jsonResponse({ error: "Não autorizado" }, 401);
  }

  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const { data: due, error: dueErr } = await sb.rpc("account_deletion_due");
  if (dueErr) return jsonResponse({ error: "Não foi possível ler as contas a apagar" }, 500);
  const ids = ((due || []) as unknown[]).map((r) => (typeof r === "string" ? r : (r as { account_deletion_due?: string })?.account_deletion_due))
    .filter((id): id is string => typeof id === "string");

  const deps: PurgeDeps = {
    async claim(userId) {
      const { data, error } = await sb.rpc("claim_account_deletion", { p_user: userId });
      if (error || typeof data !== "string" || !CLAIM_RESULTS.has(data)) throw new Error("claim");
      return data as ClaimResult;
    },
    async listObjects(userId) {
      const { data, error } = await sb.rpc("account_storage_objects", { p_user: userId });
      if (error) throw new Error("storage list");
      return (data || []) as StorageObject[];
    },
    async removeObjects(bucket, names) {
      const { error } = await sb.storage.from(bucket).remove(names);
      if (error) throw new Error("storage remove");
    },
    async recordFailure(userId) {
      const { data, error } = await sb.rpc("record_account_purge_failure", { p_user: userId });
      if (error || typeof data !== "number") throw new Error("record failure");
      return data;
    },
    async finish(userId) {
      const { data, error } = await sb.rpc("finish_account_deletion", { p_user: userId });
      if (error) throw new Error("finish");
      return data === true;
    },
  };

  // Uma de cada vez: são poucas, e assim uma falha não arrasta as outras.
  const results: PurgeResult[] = [];
  for (const id of ids) results.push(await purgeAccount(deps, id));
  const summary = purgeSummary(results);

  if (ids.length > 0) {
    const { error: logErr } = await sb.from("app_logs").insert(purgeLogRows(summary));
    if (logErr) console.error("purge-deleted-accounts: o registo falhou", logErr.code);
  }
  console.log(`purge-deleted-accounts: ${JSON.stringify(summary)}`);
  return jsonResponse(summary);
}

if (import.meta.main) Deno.serve(handler);
