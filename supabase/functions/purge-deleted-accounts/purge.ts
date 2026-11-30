// O miolo da purga de uma conta, sem rede: as dependências entram de fora para
// se poder testar a ordem e as paragens (purge.test.ts).
//
// Ordem, para cada conta com o prazo cumprido:
//   1. os ficheiros dele nos 7 buckets (a API do storage; o SQL não pode);
//   2. confirma que não ficou nenhum — se ficou, PÁRA: a conta fica para o dia
//      seguinte, inteira (o perfil continua lá, por isso volta a aparecer);
//   3. as linhas que a cascata não apaga (purge_account_rows, que volta a
//      confirmar o prazo com o perfil trancado — se ele cancelou entretanto,
//      não apaga nada e a conta fica);
//   4. o utilizador em auth.users (admin API), e o resto vai em cascata.
// Idempotente: uma conta a meio volta no dia seguinte e retoma; os passos já
// feitos não têm nada para fazer.

export type StorageObject = { bucket_id: string; name: string };

export interface PurgeDeps {
  listObjects(userId: string): Promise<StorageObject[]>;
  removeObjects(bucket: string, names: string[]): Promise<void>;
  purgeRows(userId: string): Promise<boolean>;
  deleteAuthUser(userId: string): Promise<void>;
}

export type PurgeOutcome = "deleted" | "cancelled" | "failed";

/** A API do storage apaga uma lista de caminhos de cada vez; em lotes de 100. */
export const REMOVE_BATCH = 100;

export async function purgeAccount(deps: PurgeDeps, userId: string): Promise<PurgeOutcome> {
  try {
    const objects = await deps.listObjects(userId);
    const byBucket = new Map<string, string[]>();
    for (const o of objects) byBucket.set(o.bucket_id, [...(byBucket.get(o.bucket_id) || []), o.name]);
    for (const [bucket, names] of byBucket) {
      for (let i = 0; i < names.length; i += REMOVE_BATCH) {
        await deps.removeObjects(bucket, names.slice(i, i + REMOVE_BATCH));
      }
    }
    if (objects.length > 0 && (await deps.listObjects(userId)).length > 0) return "failed";
    if (!(await deps.purgeRows(userId))) return "cancelled";
    await deps.deleteAuthUser(userId);
    return "deleted";
  } catch {
    return "failed";
  }
}

export type PurgeSummary = { deleted: number; cancelled: number; failed: number };

/** Só contagens: o registo da purga não leva ids, emails nem nomes. */
export function purgeSummary(outcomes: PurgeOutcome[]): PurgeSummary {
  return {
    deleted: outcomes.filter((o) => o === "deleted").length,
    cancelled: outcomes.filter((o) => o === "cancelled").length,
    failed: outcomes.filter((o) => o === "failed").length,
  };
}

/** A linha de app_logs da corrida do dia — sem user_id, sem dados pessoais. */
export function purgeLogRow(s: PurgeSummary): { user_id: null; level: "info" | "error"; event: string; message: string; meta: PurgeSummary } {
  return {
    user_id: null,
    level: s.failed > 0 ? "error" : "info",
    event: "purge_deleted_accounts",
    message: `Contas apagadas: ${s.deleted}` +
      (s.cancelled ? ` · canceladas a tempo: ${s.cancelled}` : "") +
      (s.failed ? ` · por apagar (ficam para amanhã): ${s.failed}` : ""),
    meta: s,
  };
}
