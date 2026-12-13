import { supabase } from '../lib/supabase';
import { useAppStore } from '../store';
import { rescueFocus } from './usefulFocus';

/* Eliminar um registo com «Anular» (9.ª crítica, 2026-12-13). Depois da confirmação o registo sai das
   listas, mas no servidor só se elimina quando o aviso acabar. Se a app fechar antes, o registo fica:
   na dúvida, nunca se perde nada. Se a eliminação falhar, o registo volta, com «Tentar de novo». */

export const RECORD_KINDS = {
  run: { table: 'runs', list: 'runs', done: 'Corrida eliminada.', what: 'a corrida', undoes: true },
  gym: { table: 'workout_sessions', list: 'gymSessions', done: 'Treino eliminado.', what: 'o treino', undoes: true },
  meal: { table: 'meals', list: 'meals', done: 'Refeição eliminada.', what: 'a refeição' },
  body: { table: 'body_assessments', list: 'bodyAssessments', done: 'Avaliação eliminada.', what: 'a avaliação' },
};

const hidden = new Map(); // `${kind}:${id}` -> { kind, record, at }
let watching = false;

const currentUserId = () => {
  const s = useAppStore.getState();
  return s.session?.user?.id || s.profile?.id || null;
};

// Um carregamento a meio trazia o registo de volta: enquanto estiver escondido, sai de cada lista nova.
function strip() {
  if (!hidden.size) return;
  const state = useAppStore.getState();
  const patch = {};
  for (const [key, entry] of hidden) {
    const { list } = RECORD_KINDS[entry.kind];
    const rows = patch[list] || state[list] || [];
    const at = rows.findIndex((r) => `${entry.kind}:${r.id}` === key);
    if (at < 0) continue;
    entry.record = rows[at];
    entry.at = at;
    patch[list] = rows.filter((_, i) => i !== at);
  }
  if (Object.keys(patch).length) useAppStore.setState(patch);
}

function hide(kind, record) {
  if (!watching) { useAppStore.subscribe(strip); watching = true; }
  hidden.set(`${kind}:${record.id}`, { kind, record, at: 0 });
  strip();
}

function restore(kind, id) {
  const key = `${kind}:${id}`;
  const entry = hidden.get(key);
  if (!entry) return;
  hidden.delete(key);
  const { list } = RECORD_KINDS[kind];
  const rows = useAppStore.getState()[list] || [];
  if (rows.some((r) => r.id === id)) return;
  useAppStore.setState({ [list]: [...rows.slice(0, entry.at), entry.record, ...rows.slice(entry.at)] });
}

async function commit(kind, id, userId, showToast) {
  const { table, undoes, what } = RECORD_KINDS[kind];
  // Entrou outra conta entretanto: não se elimina nada, e o registo não volta para a lista dela.
  if (currentUserId() !== userId) { hidden.delete(`${kind}:${id}`); return false; }
  try {
    const { error } = await supabase.from(table).delete().eq('id', id).eq('user_id', userId);
    if (error) throw error;
  } catch (err) {
    console.error(`Erro a eliminar (${table}):`, err);
    if (currentUserId() !== userId) { hidden.delete(`${kind}:${id}`); return false; }
    const record = hidden.get(`${kind}:${id}`)?.record;
    restore(kind, id);
    showToast(`Não consegui eliminar ${what}. Voltou para a lista.`, {
      type: 'error',
      action: { label: 'Tentar de novo', onClick: () => { if (record) { hide(kind, record); commit(kind, id, userId, showToast); } } },
    });
    return false;
  }
  // Uma corrida ou um treino soltam o item do plano (e a prova) na BD: relê-os.
  if (undoes) await Promise.resolve(useAppStore.getState().reloadAfterRunDeleted?.()).catch(() => {});
  return true;
}

export function deleteRecordWithUndo(kind, record, showToast) {
  const userId = currentUserId();
  if (!RECORD_KINDS[kind] || !record?.id || !userId) return;
  hide(kind, record);
  showToast(RECORD_KINDS[kind].done, {
    type: 'success',
    action: { label: 'Anular', onClick: () => { restore(kind, record.id); showToast('Anulado.'); } },
    onExpire: () => commit(kind, record.id, userId, showToast),
  });
  // O cartão e o botão de onde veio já não existem.
  setTimeout(() => rescueFocus(), 400);
}

/** Para os testes: esquece o que está escondido. */
export const __resetDeletionsForTests = () => hidden.clear();
