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
// `runs.details` é substituído por inteiro: o que a app lá grava depois do
// registo (diploma, prova) tem de ser gravado outra vez a seguir ao reenvio.
// Sem `resend`, tudo como antes.
import { SETTLE_STEP_MS, SETTLE_YOUNG_MS, STILL_SAVING_MESSAGE } from "./idempotency.ts";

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

/** Os ids vão no URL do pedido: em lotes, para não passar do limite. */
const ID_BATCH = 100;

// deno-lint-ignore no-explicit-any
async function deleteByIds(sb: any, table: string, ids: string[]): Promise<{ error: any }> {
  for (let i = 0; i < ids.length; i += ID_BATCH) {
    const { error } = await sb.from(table).delete().in("id", ids.slice(i, i + ID_BATCH));
    if (error) return { error };
  }
  return { error: null };
}

/** Colunas que a tentativa anterior ainda grava depois do registo: mudarem não
 *  quer dizer que outro reenvio o tenha trocado. */
const LATE_COLUMNS = ["coach_notes", "carol_questions"];
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** O que falhou a gravar. `conflict`: o registo mudou desde que este pedido o
 *  leu, e nada se gravou. `keepFiles`: não se conseguiu repor o registo, que
 *  pode já apontar para as fotos novas — não se apagam. */
export type SaveError = { message: string; conflict?: boolean; keepFiles?: boolean };

/** O corpo e o estado da resposta a uma gravação que falhou. Um conflito é um
 *  409 a repetir, como o de uma gravação ainda a meio (settleReplay). */
export const saveFailure = (error: SaveError, prefix: string): [Record<string, unknown>, number] =>
  error.conflict ? [{ error: STILL_SAVING_MESSAGE, retry: true }, 409] : [{ error: `${prefix}: ${error.message}` }, 500];

/**
 * Substitui o registo e as linhas-filhas. As novas entram primeiro e as velhas
 * só saem no fim: uma falha a meio repõe o registo como estava, em vez de o
 * deixar sem séries ou sem alimentos.
 *
 * O que lá está relê-se aqui: entre o loadSaved e a gravação passa a leitura
 * do Gemini. Se mudou entretanto (outro reenvio, ou a app a gravar os dados da
 * prova), não se grava nada e devolve-se `conflict` — senão o pedido mais
 * antigo ganhava por acabar por último. Fica uma janela de milissegundos entre
 * reler e trocar.
 */
export async function replaceSaved(
  // deno-lint-ignore no-explicit-any
  sb: any, table: string, userId: string, saved: SavedRecord, row: Record<string, unknown>,
  child?: { table: string; fk: string; rows: Record<string, unknown>[] },
  // deno-lint-ignore no-explicit-any
): Promise<{ data: any; children: any[]; error?: undefined } | { data?: undefined; children?: undefined; error: SaveError }> {
  const id = saved.row.id;
  const { data: current, error: readError } = await sb.from(table).select("*").eq("id", id).eq("user_id", userId).maybeSingle();
  if (readError || !current) return { error: readError ?? { message: "o registo já não existe" } };
  // deno-lint-ignore no-explicit-any
  let currentChildren: any[] = [];
  if (child) {
    const { data, error } = await sb.from(child.table).select("*").eq(child.fk, id);
    if (error) return { error };
    currentChildren = data ?? [];
  }
  const { user_id: _owner, ...patch } = row;
  const columns = Object.keys(patch);
  // deno-lint-ignore no-explicit-any
  const ids = (list: any[]) => list.map((c) => c.id).sort();
  if (columns.some((k) => !LATE_COLUMNS.includes(k) && !same(saved.row[k], current[k])) || !same(ids(saved.children), ids(currentChildren))) {
    return { error: { message: "o registo mudou entretanto", conflict: true } };
  }
  [saved.row, saved.children] = [current, currentChildren];

  // Com os ids dados aqui, dá para tirar as linhas novas mesmo quando a base as
  // gravou e só a resposta se perdeu.
  const newRows = (child?.rows ?? []).map((r) => ({ ...r, id: (r.id as string | undefined) ?? crypto.randomUUID(), [child!.fk]: id, user_id: userId }));
  const undo = async () => {
    if (!newRows.length) return;
    const { error } = await deleteByIds(sb, child!.table, newRows.map((r) => r.id));
    if (error) console.warn(`Reenvio por desfazer em ${child!.table}:`, error.message);
  };
  // deno-lint-ignore no-explicit-any
  let children: any[] = [];
  if (newRows.length) {
    const { data, error } = await sb.from(child!.table).insert(newRows).select();
    if (error) {
      await undo();
      return { error };
    }
    children = data ?? [];
  }
  /** Repõe o registo e tira as linhas novas; o erro diz se ficou por repor. */
  const giveUp = async (error: SaveError): Promise<{ error: SaveError }> => {
    const restored = await restore(sb, table, userId, saved, columns, child);
    await undo();
    return { error: { message: error.message, keepFiles: !restored } };
  };
  const { data, error } = await sb.from(table).update(patch).eq("id", id).eq("user_id", userId).select().single();
  // Um erro aqui também pode ser só a resposta que se perdeu, com o registo já trocado.
  if (error) return await giveUp(error);
  if (child && saved.children.length) {
    const { error: deleteError } = await deleteByIds(sb, child.table, saved.children.map((c) => c.id));
    if (deleteError) return await giveUp(deleteError);
  }
  return { data, children };
}

/** A troca falhou a meio: as linhas velhas que já saíram voltam, e o registo
 *  fica com os valores que tinha. Devolve se o registo ficou reposto: só então
 *  é que as fotos novas podem sair (keepFiles, em quem chama). */
async function restore(
  // deno-lint-ignore no-explicit-any
  sb: any, table: string, userId: string, saved: SavedRecord, columns: string[], child?: { table: string; fk: string },
): Promise<boolean> {
  if (child && saved.children.length) {
    const { data: left, error: readError } = await sb.from(child.table).select("id").eq(child.fk, saved.row.id);
    // deno-lint-ignore no-explicit-any
    const kept = new Set((left ?? []).map((c: any) => c.id));
    const gone = readError ? [] : saved.children.filter((c) => !kept.has(c.id));
    if (gone.length) {
      const { error } = await sb.from(child.table).insert(gone);
      if (error) console.warn(`Reenvio: linhas por repor em ${child.table}:`, error.message);
    }
  }
  const before = Object.fromEntries(columns.map((k) => [k, saved.row[k] ?? null]));
  const { error } = await sb.from(table).update(before).eq("id", saved.row.id).eq("user_id", userId);
  if (error) console.warn(`Reenvio: registo por repor em ${table}:`, error.message);
  return !error;
}

/** O que um reenvio troca e mais ninguém muda logo a seguir ao registo. Fora
 *  ficam o comentário e as perguntas (a própria tentativa grava-os depois) e o
 *  que a app grava à parte, talvez ainda com o comentário a caminho: a data, o
 *  nome, o tipo de refeição e `details` (dorsal, classificação). Com eles
 *  aqui, o comentário da Carol perdia-se. */
const RECORDED_COLUMNS = [
  "photo_paths", "notes", "kind", // comuns
  "training_type", "effort_rpe", "distance_km", "duration_seconds", // corrida
  "categories", "class_types", "exercises_meta", "calories_kcal", "avg_hr", "max_hr", "exertion", "volume_kg", // ginásio
];

/**
 * A linha ainda é a que esta tentativa gravou? Um registo novo ou um reenvio
 * escreve o comentário e as respostas segundos depois da linha, e outro reenvio
 * pode tê-la substituído entretanto: aí já não escreve nada. `ids`: as
 * linhas-filhas que ela gravou (um reenvio troca-as todas). Uma leitura falhada
 * conta como sim: antes um comentário a mais do que um registo sem comentário.
 */
export async function stillRecorded(
  // deno-lint-ignore no-explicit-any
  sb: any, table: string, row: any, child?: { table: string; fk: string; ids: string[] },
): Promise<boolean> {
  try {
    const { data: now, error } = await sb.from(table).select("*").eq("id", row.id).maybeSingle();
    if (error || !now) return true;
    if (RECORDED_COLUMNS.some((k) => k in row && !same(row[k], now[k]))) return false;
    if (!child?.ids.length) return true;
    const { data: rows, error: childError } = await sb.from(child.table).select("id").eq(child.fk, row.id);
    // deno-lint-ignore no-explicit-any
    return !!childError || (rows ?? []).some((c: any) => child.ids.includes(c.id));
  } catch {
    return true;
  }
}

/** Os ficheiros do registo substituído saem do bucket (best-effort). */
// deno-lint-ignore no-explicit-any
export async function removeReplacedFiles(sb: any, bucket: string, saved: SavedRecord | null): Promise<void> {
  const paths: string[] = Array.isArray(saved?.row?.photo_paths) ? saved!.row.photo_paths.filter(Boolean) : [];
  if (!paths.length) return;
  const { error } = await sb.storage.from(bucket).remove(paths);
  if (error) console.warn(`Ficheiros substituídos por remover de ${bucket}:`, error.message);
}
