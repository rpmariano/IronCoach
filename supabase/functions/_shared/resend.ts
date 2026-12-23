// Gravar por cima do registo que uma tentativa anterior já gravou (20.ª
// crítica, P1 5). O primeiro pedido gravou, a resposta perdeu-se, o atleta
// mudou valores e tocou em «Tentar de novo»: a função devolve o registo antigo
// com `replayed: true` (_shared/idempotency.ts). Se o formulário já não é o do
// primeiro envio, a app manda o MESMO corpo de um registo novo, com o id
// devolvido e `resend: true`.
//
// As edições de sempre não servem para isto: em modo manual perdem os
// alimentos revistos, as respostas à Carol e as fotos novas; sem modo voltam a
// ler as fotos guardadas. Com `resend`, o pedido segue o caminho do registo
// novo, campo por campo, e só a gravação muda: em vez de inserir, substitui.
// O que a app grava à parte (race_id, hora de início) não se toca.
// Sem `resend`, tudo como antes.
import { SETTLE_STEP_MS, SETTLE_YOUNG_MS } from "./idempotency.ts";

/** O pedido substitui um registo já gravado: `resend: true` e o id dele. */
// deno-lint-ignore no-explicit-any
export function isResend(body: any, idField: string): boolean {
  return body?.resend === true && (body.mode == null || body.mode === "manual") &&
    typeof body[idField] === "string" && body[idField] !== "";
}

// deno-lint-ignore no-explicit-any
export type SavedRecord = { row: any; children: any[] };

/** A primeira tentativa pode ainda estar a responder: as respostas à Carol e o
 *  comentário gravam-se depois do registo. Espera-se por ela até isto. */
export const FIRST_ATTEMPT_MAX_WAIT_MS = 8_000;

/** O registo a substituir, só se for deste atleta. `waitForNotes`: numa linha
 *  recente ainda sem comentário, espera pelo fim da primeira tentativa. */
export async function loadSaved(
  // deno-lint-ignore no-explicit-any
  sb: any, table: string, userId: string, id: string,
  opts: {
    child?: { table: string; fk: string }; waitForNotes?: boolean; notFound: string;
    nowMs?: () => number; sleep?: (ms: number) => Promise<unknown>;
  },
): Promise<{ saved: SavedRecord } | { error: string; status: number }> {
  const now = opts.nowMs ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const start = now();
  for (;;) {
    const { data: row, error } = await sb.from(table).select("*").eq("id", id).eq("user_id", userId).maybeSingle();
    if (error) return { error: `Falha a procurar o registo: ${error.message}`, status: 500 };
    if (!row) return { error: opts.notFound, status: 404 };
    const age = now() - Date.parse(String(row.created_at ?? ""));
    if (opts.waitForNotes && !row.coach_notes && age < SETTLE_YOUNG_MS && now() - start < FIRST_ATTEMPT_MAX_WAIT_MS) {
      await sleep(SETTLE_STEP_MS);
      continue;
    }
    if (!opts.child) return { saved: { row, children: [] } };
    const { data: children, error: childError } = await sb.from(opts.child.table).select("*").eq(opts.child.fk, id);
    if (childError) return { error: `Falha a procurar o registo: ${childError.message}`, status: 500 };
    return { saved: { row, children: children ?? [] } };
  }
}

/**
 * Substitui o registo e as linhas-filhas. As novas entram primeiro e as velhas
 * só saem no fim: uma falha a meio deixa o registo como estava, em vez de o
 * deixar sem séries ou sem alimentos.
 */
export async function replaceSaved(
  // deno-lint-ignore no-explicit-any
  sb: any, table: string, userId: string, saved: SavedRecord, row: Record<string, unknown>,
  child?: { table: string; fk: string; rows: Record<string, unknown>[] },
  // deno-lint-ignore no-explicit-any
): Promise<{ data: any; children: any[]; error?: undefined } | { data?: undefined; children?: undefined; error: any }> {
  const id = saved.row.id;
  // deno-lint-ignore no-explicit-any
  let children: any[] = [];
  if (child?.rows.length) {
    const { data, error } = await sb.from(child.table)
      .insert(child.rows.map((r) => ({ ...r, [child.fk]: id, user_id: userId }))).select();
    if (error) return { error };
    children = data ?? [];
  }
  const undo = async () => {
    if (child && children.length) await sb.from(child.table).delete().in("id", children.map((c) => c.id));
  };
  const { user_id: _owner, ...patch } = row;
  const { data, error } = await sb.from(table).update(patch).eq("id", id).eq("user_id", userId).select().single();
  if (error) {
    await undo();
    return { error };
  }
  if (child && saved.children.length) {
    const { error: deleteError } = await sb.from(child.table).delete().in("id", saved.children.map((c) => c.id));
    if (deleteError) {
      await undo();
      return { error: deleteError };
    }
  }
  return { data, children };
}

/** Os ficheiros do registo substituído saem do bucket (best-effort). */
// deno-lint-ignore no-explicit-any
export async function removeReplacedFiles(sb: any, bucket: string, saved: SavedRecord | null): Promise<void> {
  const paths: string[] = Array.isArray(saved?.row?.photo_paths) ? saved!.row.photo_paths.filter(Boolean) : [];
  if (!paths.length) return;
  const { error } = await sb.storage.from(bucket).remove(paths);
  if (error) console.warn(`Ficheiros substituídos por remover de ${bucket}:`, error.message);
}
