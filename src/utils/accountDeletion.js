import { supabase } from '../lib/supabase';
import { useAppStore } from '../store';
import { fmtDayShort } from './body';
import { todayISO } from '../lib/utils';
import { sameAccount } from './accountScope';

/* Apagar a conta com 14 dias para se arrepender (decisão do Rui, 2026-11-30). O servidor (Backend):
   profiles.deletion_requested_at (timestamptz ou null), a RPC request_account_deletion(), que
   devolve a data em que a conta vai ser apagada, e a RPC cancel_account_deletion(). Aqui, a parte
   da app: a data dita, os dois pedidos e o perfil no store atualizado logo (sem esperar por uma
   releitura). */

export const DELETION_GRACE_DAYS = 14;

const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** O dia (YYYY-MM-DD) em que a conta é apagada: o que o servidor disse, ou o pedido mais 14 dias. */
export function deletionDayISO(requestedAt, serverDate = null) {
  if (typeof serverDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(serverDate)) {
    const d = new Date(serverDate);
    return serverDate.length > 10 && !Number.isNaN(d.getTime()) ? isoDay(d) : serverDate.slice(0, 10);
  }
  if (!requestedAt) return null;
  const d = new Date(requestedAt);
  if (Number.isNaN(d.getTime())) return null;
  d.setDate(d.getDate() + DELETION_GRACE_DAYS);
  return isoDay(d);
}

/** «14 dez» (com o ano se não for o deste ano). */
export function deletionDayLabel(dayISO, today = todayISO()) {
  return dayISO ? fmtDayShort(dayISO, today) : '';
}

/** O dia agendado da conta deste perfil, ou null. */
export function pendingDeletionDay(profile) {
  if (!profile?.deletion_requested_at) return null;
  return profile.deletion_scheduled_for ? deletionDayISO(null, profile.deletion_scheduled_for) : deletionDayISO(profile.deletion_requested_at);
}

function patchProfile(fields) {
  const st = useAppStore.getState();
  // Só a um perfil lido, com id (revisão de 3d4bf6bc, o mesmo de withProfileFields no store).
  if (st.profile?.id) useAppStore.setState({ profile: { ...st.profile, ...fields } });
}

/** O servidor disse 409 account_deletion_pending (o chat, o resumo do dia): o perfil fica com o
 *  pedido, se a app ainda não o sabia (outro dispositivo, a cache antiga). */
export function markDeletionPending() {
  const st = useAppStore.getState();
  if (st.profile && !st.profile.deletion_requested_at) patchProfile({ deletion_requested_at: new Date().toISOString() });
}

/** Pede para apagar a conta. Devolve o dia (YYYY-MM-DD) ou lança o erro do servidor. */
export async function requestAccountDeletion() {
  const { data, error } = await sameAccount(supabase.rpc('request_account_deletion'));
  if (error) throw error;
  const requestedAt = new Date().toISOString();
  const day = deletionDayISO(requestedAt, typeof data === 'string' ? data : (data?.deletion_date || data?.scheduled_for || null));
  patchProfile({ deletion_requested_at: requestedAt, deletion_scheduled_for: day });
  return day;
}

/** Cancela o pedido. Lança o erro do servidor. */
export async function cancelAccountDeletion() {
  const { error } = await sameAccount(supabase.rpc('cancel_account_deletion'));
  if (error) throw error;
  patchProfile({ deletion_requested_at: null, deletion_scheduled_for: null });
}
