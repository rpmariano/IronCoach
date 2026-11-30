// O miolo da purga de uma conta, sem rede: as dependências entram de fora para
// se poder testar a ordem e as paragens (purge.test.ts).
//
// Ordem, para cada conta (revisão do bea62069 — antes apagava-se o storage
// antes de confirmar o prazo, e um cancelamento a meio deixava a conta sem
// dados, ou apagava-a na mesma):
//   1. RECLAMAR (claim_account_deletion, com o perfil trancado). Só com
//      'claimed' se segue; 'busy' (outra execução tem-na agora) e 'not_due'
//      (cancelou, ou ainda no prazo) saltam a conta sem tocar em nada — e não
//      contam como falha. A partir da reclamação o atleta já não cancela.
//   2. Os ficheiros da pasta dele nos 7 buckets, pela API do storage: lista
//      (no máximo 1000 de cada vez), apaga, e volta a listar até vir vazio. Se
//      uma volta não apagar nada, ou passar das MAX_STORAGE_ROUNDS, pára: a
//      conta fica reclamada e retoma na execução seguinte.
//   3. O fecho (finish_account_deletion), numa só transação SQL: as linhas que
//      a cascata não apaga e o utilizador em auth.users.
// Idempotente: uma conta reclamada que falhou a meio volta no dia seguinte
// (account_deletion_due inclui-a), é reclamada outra vez e retoma; os passos
// já feitos não têm nada para fazer.

export type StorageObject = { bucket_id: string; name: string };
export type ClaimResult = "claimed" | "busy" | "not_due";

export interface PurgeDeps {
  claim(userId: string): Promise<ClaimResult>;
  listObjects(userId: string): Promise<StorageObject[]>;
  removeObjects(bucket: string, names: string[]): Promise<void>;
  finish(userId: string): Promise<boolean>;
}

export type PurgeOutcome = "deleted" | "skipped" | "failed";

/** A API do storage apaga uma lista de caminhos de cada vez; em lotes de 100. */
export const REMOVE_BATCH = 100;
/** Voltas de listar-e-apagar (até 1000 ficheiros cada) numa execução. */
export const MAX_STORAGE_ROUNDS = 50;

const objectsKey = (objects: StorageObject[]) => objects.map((o) => `${o.bucket_id}/${o.name}`).join("\n");

export async function purgeAccount(deps: PurgeDeps, userId: string): Promise<PurgeOutcome> {
  let claim: ClaimResult;
  try {
    claim = await deps.claim(userId);
  } catch {
    // Nada reclamado, nada apagado: tenta-se no dia seguinte.
    return "failed";
  }
  if (claim !== "claimed") return "skipped";

  try {
    let previous: string | null = null;
    for (let round = 0; ; round++) {
      const objects = await deps.listObjects(userId);
      if (objects.length === 0) break;
      const key = objectsKey(objects);
      // Uma volta que não apagou nada (a mesma lista outra vez), ou voltas a
      // mais: pára, reclamada, e retoma amanhã.
      if (key === previous || round >= MAX_STORAGE_ROUNDS) return "failed";
      previous = key;
      const byBucket = new Map<string, string[]>();
      for (const o of objects) byBucket.set(o.bucket_id, [...(byBucket.get(o.bucket_id) || []), o.name]);
      for (const [bucket, names] of byBucket) {
        for (let i = 0; i < names.length; i += REMOVE_BATCH) {
          await deps.removeObjects(bucket, names.slice(i, i + REMOVE_BATCH));
        }
      }
    }
    // Reclamada por nós: o fecho só devolve false se a reclamação tiver
    // desaparecido — conta como falha, e a conta volta amanhã.
    return (await deps.finish(userId)) ? "deleted" : "failed";
  } catch {
    return "failed";
  }
}

export type PurgeSummary = { deleted: number; skipped: number; failed: number };

/** Só contagens: o registo da purga não leva ids, emails nem nomes. */
export function purgeSummary(outcomes: PurgeOutcome[]): PurgeSummary {
  return {
    deleted: outcomes.filter((o) => o === "deleted").length,
    skipped: outcomes.filter((o) => o === "skipped").length,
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
      (s.skipped ? ` · saltadas (canceladas, no prazo ou noutra execução): ${s.skipped}` : "") +
      (s.failed ? ` · a meio (retomam na próxima execução): ${s.failed}` : ""),
    meta: s,
  };
}
