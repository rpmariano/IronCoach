// O miolo do export-my-data, sem rede (export.test.ts). O que entra numa
// exportação decide-o o SQL (export_user_data, migration
// 20261130230000_export_my_data.sql); aqui só se dá forma à resposta, se
// assinam os ficheiros e se escreve o registo.

/** Os URLs dos ficheiros valem 7 dias. */
export const SIGNED_URL_SECONDS = 7 * 24 * 3600;
/** A quota: exportações por atleta nas últimas 24 horas (reserve_data_export). */
export const EXPORTS_PER_DAY = 3;
/** Quantos caminhos se assinam de cada vez (createSignedUrls). */
export const SIGN_BATCH = 500;

export type ExportFileRef = { bucket: string; path: string };
export type ExportData = {
  tables: Record<string, unknown[]>;
  files: ExportFileRef[];
  truncated: { tables: Record<string, number>; files: number | null };
};
export type ExportFile = { bucket: string; path: string; url: string | null };
export type Signer = (bucket: string, paths: string[]) => Promise<Array<{ path: string | null; signedUrl: string | null }>>;

/** O jsonb do export_user_data, validado: o que não tiver a forma esperada fica de fora. */
export function parseExportData(raw: unknown): ExportData {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const tablesIn = (o.tables && typeof o.tables === "object" ? o.tables : {}) as Record<string, unknown>;
  const tables: Record<string, unknown[]> = {};
  for (const [k, v] of Object.entries(tablesIn)) if (Array.isArray(v)) tables[k] = v;
  const files = (Array.isArray(o.files) ? o.files : [])
    .filter((f): f is ExportFileRef => !!f && typeof (f as ExportFileRef).bucket === "string" && typeof (f as ExportFileRef).path === "string")
    .map((f) => ({ bucket: f.bucket, path: f.path }));
  const tr = (o.truncated && typeof o.truncated === "object" ? o.truncated : {}) as Record<string, unknown>;
  const trTablesIn = (tr.tables && typeof tr.tables === "object" ? tr.tables : {}) as Record<string, unknown>;
  const trTables: Record<string, number> = {};
  for (const [k, v] of Object.entries(trTablesIn)) if (typeof v === "number") trTables[k] = v;
  return { tables, files, truncated: { tables: trTables, files: typeof tr.files === "number" ? tr.files : null } };
}

/** Assina os ficheiros (7 dias), por bucket e em lotes; um que não se assine
 *  fica com url null — não deita a exportação abaixo. */
export async function signFiles(files: ExportFileRef[], sign: Signer): Promise<ExportFile[]> {
  const byBucket = new Map<string, string[]>();
  for (const f of files) byBucket.set(f.bucket, [...(byBucket.get(f.bucket) || []), f.path]);
  const urls = new Map<string, string | null>();
  for (const [bucket, paths] of byBucket) {
    for (let i = 0; i < paths.length; i += SIGN_BATCH) {
      const batch = paths.slice(i, i + SIGN_BATCH);
      try {
        const signed = await sign(bucket, batch);
        for (const s of signed) if (s.path) urls.set(`${bucket}/${s.path}`, s.signedUrl || null);
      } catch {
        // O lote fica sem URL; os outros seguem.
      }
    }
  }
  return files.map((f) => ({ bucket: f.bucket, path: f.path, url: urls.get(`${f.bucket}/${f.path}`) ?? null }));
}

export type ExportUser = { id: string; email: string | null };

/** A resposta: o contrato com o Frontend. */
export function exportResponse(user: ExportUser, data: ExportData, files: ExportFile[], now: Date) {
  return {
    exported_at: now.toISOString(),
    user: { id: user.id, email: user.email },
    tables: data.tables,
    files,
    truncated: data.truncated,
  };
}

/** O registo em app_logs: só contagens — sem user_id, ids, emails, nomes ou caminhos. */
export function exportLogRow(data: ExportData, files: ExportFile[]) {
  const rows = Object.values(data.tables).reduce((n, t) => n + t.length, 0);
  const tables = Object.keys(data.tables).length;
  const unsigned = files.filter((f) => !f.url).length;
  return {
    user_id: null,
    level: unsigned > 0 ? "error" : "info",
    event: "export_my_data",
    message: `Exportação de dados: ${tables} tabelas, ${rows} linhas, ${files.length} ficheiros` +
      (unsigned ? ` (${unsigned} sem URL)` : ""),
    meta: { tables, rows, files: files.length, unsigned, truncated_tables: Object.keys(data.truncated.tables).length },
  };
}

/** O 429 da quota: o texto vem pronto a mostrar. */
export function exportQuotaBody() {
  return {
    error: `Já descarregaste os teus dados ${EXPORTS_PER_DAY} vezes nas últimas 24 horas. Tenta mais tarde.`,
    code: "export_quota",
  };
}

/** O id da reserva (reserve_data_export devolve bigint ou null), ou null. */
export function reservationId(v: unknown): number | null {
  return typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null;
}
