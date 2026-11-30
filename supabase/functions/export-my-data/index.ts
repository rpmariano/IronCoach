// IronCoach · export-my-data Edge Function
// (M6 da 2.ª auditoria, decisão do Rui, 2026-11-30;
//  migration 20261130234234_export_my_data.sql)
//
// O atleta descarrega os seus dados. verify_jwt (o gateway só deixa passar um
// JWT válido) e só o próprio: o uid vem do JWT (auth.getUser) — o corpo do
// pedido nem se lê, por isso nunca há um id de outra pessoa.
//
//   1. a quota (reserve_data_export): 3 concluídas nas últimas 24 horas, senão
//      429; devolve o id da reserva;
//   2. os dados (export_user_data): as tabelas geradas a partir das FKs para
//      auth.users, sem as internas nem as colunas de segredos/admin, e os
//      ficheiros da pasta dele nos 7 buckets;
//   3. os ficheiros assinados por 7 dias;
//   4. a reserva fecha: concluída (complete_data_export) — ou, se algo falhar,
//      libertada (release_data_export), e a quota não se gasta. Uma que morra
//      a meio (timeout) deixa de contar ao fim de 5 minutos (no SQL);
//   5. o registo em app_logs, só com contagens.
// O contrato da resposta está em export.ts (exportResponse).

import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  exportLogRow,
  exportQuotaBody,
  exportResponse,
  parseExportData,
  reservationId,
  SIGNED_URL_SECONDS,
  signFiles,
} from "./export.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

const FAIL_TEXT = "Não consegui exportar os teus dados. Tenta outra vez daqui a pouco.";

export async function handler(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Método não suportado" }, 405);

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return jsonResponse({ error: "Sem autorização" }, 401);

  // deno-lint-ignore no-explicit-any
  let admin: any = null;
  let reservation: number | null = null;
  try {
    const userClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !userData?.user) return jsonResponse({ error: "Sessão inválida" }, 401);
    const user = { id: userData.user.id, email: userData.user.email ?? null };

    admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const { data: reserved, error: quotaErr } = await admin.rpc("reserve_data_export", { p_user: user.id });
    if (quotaErr) return jsonResponse({ error: FAIL_TEXT }, 500);
    reservation = reservationId(reserved);
    if (reservation === null) return jsonResponse(exportQuotaBody(), 429);

    const { data: raw, error: dataErr } = await admin.rpc("export_user_data", { p_user: user.id });
    if (dataErr) throw new Error("export_user_data");
    const data = parseExportData(raw);

    const files = await signFiles(data.files, async (bucket, paths) => {
      const { data: signed, error } = await admin.storage.from(bucket).createSignedUrls(paths, SIGNED_URL_SECONDS);
      if (error) throw new Error("sign");
      return ((signed || []) as Array<{ path: string | null; signedUrl: string | null }>)
        .map((s) => ({ path: s.path ?? null, signedUrl: s.signedUrl ?? null }));
    });

    const body = exportResponse(user, data, files, new Date());
    const { error: doneErr } = await admin.rpc("complete_data_export", { p_id: reservation });
    if (doneErr) console.error("export-my-data: a reserva não fechou", doneErr.code);
    reservation = null;

    const { error: logErr } = await admin.from("app_logs").insert(exportLogRow(data, files));
    if (logErr) console.error("export-my-data: o registo falhou", logErr.code);

    return jsonResponse(body);
  } catch (e) {
    console.error("export-my-data:", e instanceof Error ? e.message : "erro");
    // A exportação falhou: a reserva sai, e a quota não se gasta.
    if (admin && reservation !== null) {
      try {
        await admin.rpc("release_data_export", { p_id: reservation });
      } catch {
        // Fica a reserva por fechar: ao fim de 5 minutos deixa de contar.
      }
    }
    return jsonResponse({ error: FAIL_TEXT }, 500);
  }
}

if (import.meta.main) Deno.serve(handler);
