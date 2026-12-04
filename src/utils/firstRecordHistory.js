import { supabase } from '../lib/supabase';

/* #121 (o Rui, com 15 treinos de força, viu «O primeiro treino de ginásio»): o firstRecordMoment
   decide pelo store, e o store pode estar parcial — a app recarregou a meio (o #125), o pedido
   do treino ainda não chegou, ou chegou outra conta. Antes de dizer «o primeiro», pergunta-se ao
   histórico real: há outra sessão desta conta em workout_sessions? Na dúvida (sem conta, erro,
   demora), NÃO é o primeiro: um elogio a mais é pior do que um a menos (CAROL.md). */

const TABLE = { gym: 'workout_sessions' };
export const HISTORY_CHECK_TIMEOUT_MS = 2500;

/** true só quando a BD confirma que não há outro registo deste tipo; false em tudo o resto. */
export async function isFirstInHistory(kind, userId, recordId, { timeoutMs = HISTORY_CHECK_TIMEOUT_MS } = {}) {
  const table = TABLE[kind];
  if (!table || !userId) return false;
  if (userId === 'demo-user') return true; // em demo não há BD: fica o que o store disse
  try {
    let q = supabase.from(table).select('id', { count: 'exact', head: true }).eq('user_id', userId);
    if (recordId) q = q.neq('id', recordId);
    const timeout = new Promise((resolve) => setTimeout(() => resolve({ timedOut: true }), timeoutMs));
    const res = await Promise.race([q, timeout]);
    if (!res || res.timedOut || res.error) return false;
    return res.count === 0;
  } catch {
    return false;
  }
}
