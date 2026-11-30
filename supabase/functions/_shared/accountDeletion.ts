// Apagar a conta (M6 da 2.ª auditoria, 2026-11-30;
// migration 20261130220214_account_deletion.sql).
//
// O atleta pede (request_account_deletion), e 14 dias depois o
// purge-deleted-accounts apaga tudo. Enquanto o pedido está pendente:
//   - o login continua a funcionar, para ele poder cancelar;
//   - a Carol não fala com ele (coach-chat e coach-daily-summary respondem 409
//     com o código abaixo) e não há notificações (coach-proactive-tick e
//     send-water-reminders saltam o perfil).

/** Os dias entre o pedido e a purga — o mesmo intervalo da migration. */
export const ACCOUNT_DELETION_GRACE_DAYS = 14;

/** O `code` da resposta 409 do coach-chat e do coach-daily-summary. */
export const ACCOUNT_DELETION_PENDING_CODE = "account_deletion_pending";

/** Os 7 buckets com ficheiros do atleta (pasta = uid). */
export const ACCOUNT_BUCKETS = [
  "body-photos",
  "bug-report-photos",
  "gym-photos",
  "meal-photos",
  "race-memories",
  "run-photos",
  "unknown-app-photos",
] as const;

/** A data em que a conta é apagada: o pedido + 14 dias. */
export function accountDeletionDate(requestedAt: string | Date): Date {
  const t = new Date(requestedAt).getTime();
  return new Date(t + ACCOUNT_DELETION_GRACE_DAYS * 24 * 3600 * 1000);
}

/** O corpo do 409 enquanto a conta está para ser apagada. */
export function accountDeletionPendingBody(): { error: string; code: string } {
  return {
    error: "A tua conta está marcada para ser apagada. Se mudaste de ideias, cancela o pedido no Perfil.",
    code: ACCOUNT_DELETION_PENDING_CODE,
  };
}

/** O perfil tem um pedido de apagar a conta por cumprir?
 *  Falha aberta: um erro na leitura (rede, ou a coluna ainda não existir)
 *  devolve false — mais vale a Carol responder a quem pediu do que calar
 *  toda a gente por um erro passageiro. */
// deno-lint-ignore no-explicit-any
export async function isAccountDeletionPending(sb: any, userId: string): Promise<boolean> {
  try {
    const { data, error } = await sb.from("profiles").select("deletion_requested_at").eq("id", userId).maybeSingle();
    if (error) return false;
    return !!data?.deletion_requested_at;
  } catch {
    return false;
  }
}
