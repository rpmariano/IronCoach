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
//   4. Mais uma passagem pela pasta dele (revisão do e207034a): apanha uma foto
//      carregada no último instante, entre o passo 2 e o fecho. A conta já não
//      existe, por isso não há retoma: se esta passagem falhar, conta em
//      `leftovers` (sem dados pessoais) e a conta fica apagada na mesma.
// Uma conta reclamada que falha (2 ou 3) regista o dia (record_account_purge_failure)
// e volta na execução seguinte; ao 3.º dia diferente conta como `stuck`, que a
// função avisa em app_logs para o Admin ver.

export type StorageObject = { bucket_id: string; name: string };
export type ClaimResult = "claimed" | "busy" | "not_due";

export interface PurgeDeps {
  claim(userId: string): Promise<ClaimResult>;
  listObjects(userId: string): Promise<StorageObject[]>;
  removeObjects(bucket: string, names: string[]): Promise<void>;
  finish(userId: string): Promise<boolean>;
  /** Regista a falha de hoje e devolve em quantos dias diferentes já falhou. */
  recordFailure(userId: string): Promise<number>;
}

export type PurgeOutcome = "deleted" | "skipped" | "failed";
export type PurgeResult = { outcome: PurgeOutcome; stuck: boolean; leftovers: boolean };

/** A API do storage apaga uma lista de caminhos de cada vez; em lotes de 100. */
export const REMOVE_BATCH = 100;
/** Voltas de listar-e-apagar (até 1000 ficheiros cada) numa execução. */
export const MAX_STORAGE_ROUNDS = 50;
/** Dias diferentes a falhar até a conta contar como presa. */
export const STUCK_AFTER_DAYS = 3;

const objectsKey = (objects: StorageObject[]) => objects.map((o) => `${o.bucket_id}/${o.name}`).join("\n");

/** Esvazia a pasta dele nos 7 buckets. true quando fica vazia; false quando uma
 *  volta não apaga nada ou se passa das MAX_STORAGE_ROUNDS. Os erros sobem. */
export async function emptyUserStorage(deps: PurgeDeps, userId: string): Promise<boolean> {
  let previous: string | null = null;
  for (let round = 0; ; round++) {
    const objects = await deps.listObjects(userId);
    if (objects.length === 0) return true;
    const key = objectsKey(objects);
    if (key === previous || round >= MAX_STORAGE_ROUNDS) return false;
    previous = key;
    const byBucket = new Map<string, string[]>();
    for (const o of objects) byBucket.set(o.bucket_id, [...(byBucket.get(o.bucket_id) || []), o.name]);
    for (const [bucket, names] of byBucket) {
      for (let i = 0; i < names.length; i += REMOVE_BATCH) {
        await deps.removeObjects(bucket, names.slice(i, i + REMOVE_BATCH));
      }
    }
  }
}

export async function purgeAccount(deps: PurgeDeps, userId: string): Promise<PurgeResult> {
  let claim: ClaimResult;
  try {
    claim = await deps.claim(userId);
  } catch {
    // Nada reclamado, nada apagado: tenta-se no dia seguinte (não conta dias).
    return { outcome: "failed", stuck: false, leftovers: false };
  }
  if (claim !== "claimed") return { outcome: "skipped", stuck: false, leftovers: false };

  let finished = false;
  try {
    // Reclamada por nós: o fecho só devolve false se a reclamação tiver
    // desaparecido — conta como falha, e a conta volta.
    finished = (await emptyUserStorage(deps, userId)) && (await deps.finish(userId));
  } catch {
    finished = false;
  }

  if (!finished) {
    let days = 0;
    try {
      days = await deps.recordFailure(userId);
    } catch {
      // Sem a contagem, a conta volta na mesma amanhã; só não se sabe se está presa.
    }
    return { outcome: "failed", stuck: days >= STUCK_AFTER_DAYS, leftovers: false };
  }

  // A passagem final: o que tiver chegado entre os ficheiros e o fecho.
  let leftovers = false;
  try {
    leftovers = !(await emptyUserStorage(deps, userId));
  } catch {
    leftovers = true;
  }
  return { outcome: "deleted", stuck: false, leftovers };
}

export type PurgeSummary = { deleted: number; skipped: number; failed: number; stuck: number; leftovers: number };

/** Só contagens: o registo da purga não leva ids, emails nem nomes. */
export function purgeSummary(results: PurgeResult[]): PurgeSummary {
  return {
    deleted: results.filter((r) => r.outcome === "deleted").length,
    skipped: results.filter((r) => r.outcome === "skipped").length,
    failed: results.filter((r) => r.outcome === "failed").length,
    stuck: results.filter((r) => r.stuck).length,
    leftovers: results.filter((r) => r.leftovers).length,
  };
}

type LogRow = { user_id: null; level: "info" | "error"; event: string; message: string; meta: PurgeSummary };

/** As linhas de app_logs da execução — sem user_id, sem dados pessoais: a do
 *  dia e, com contas que falharam em 3 dias diferentes ou mais, uma de nível error com o
 *  marcador 'purge_deleted_accounts_stuck' para o Admin. */
export function purgeLogRows(s: PurgeSummary): LogRow[] {
  const rows: LogRow[] = [{
    user_id: null,
    level: s.failed > 0 || s.leftovers > 0 ? "error" : "info",
    event: "purge_deleted_accounts",
    message: `Contas apagadas: ${s.deleted}` +
      (s.skipped ? ` · saltadas (canceladas, no prazo ou noutra execução): ${s.skipped}` : "") +
      (s.failed ? ` · a meio (retomam na próxima execução): ${s.failed}` : "") +
      (s.leftovers ? ` · apagadas com ficheiros por apagar no storage: ${s.leftovers}` : ""),
    meta: s,
  }];
  if (s.stuck > 0) {
    rows.push({
      user_id: null,
      level: "error",
      event: "purge_deleted_accounts_stuck",
      message: `Contas presas na purga (falharam em ${STUCK_AFTER_DAYS} dias diferentes ou mais): ${s.stuck}. ` +
        "Ver account_purge_failures (failed_days >= 3) e o log da função purge-deleted-accounts.",
      meta: s,
    });
  }
  return rows;
}
