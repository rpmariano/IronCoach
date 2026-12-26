import { supabase } from '../lib/supabase';
import { useAppStore } from '../store';
import { rescueFocus } from './usefulFocus';
import { forgetRaceLocally } from './raceResultClear';
import { hiddenRecords as hidden } from './hiddenRecords';

/* Eliminar um registo com «Anular» (9.ª crítica, 2026-12-13). Depois da confirmação o registo sai das
   listas, mas no servidor só se elimina quando o aviso acabar. Se a app fechar antes, o registo fica:
   na dúvida, nunca se perde nada. Se a eliminação falhar, o registo volta, com «Tentar de novo». */

export const RECORD_KINDS = {
  run: { table: 'runs', list: 'runs', done: 'Corrida eliminada.', what: 'a corrida', undoes: true },
  gym: { table: 'workout_sessions', list: 'gymSessions', done: 'Treino eliminado.', what: 'o treino', undoes: true },
  meal: { table: 'meals', list: 'meals', done: 'Refeição eliminada.', what: 'a refeição' },
  body: { table: 'body_assessments', list: 'bodyAssessments', done: 'Avaliação eliminada.', what: 'a avaliação' },
  /* A prova (10.ª crítica, P2). Enquanto espera pelo «Anular» nada muda no servidor, por isso o que
     depende dela também não: o resultado, as memórias e o mural vivem na linha dela; a corrida, o plano
     e as medalhas só a largam (FK SET NULL e triggers) quando a eliminação corre, no fim do aviso. */
  race: { table: 'race_events', list: 'raceEvents', done: 'Prova eliminada.', what: 'a prova', undoes: true, after: forgetRace },
};

/* A prova saiu: as corridas dela soltam-se, e também as escondidas à espera do «Anular», que ao voltar
   traziam o race_id de uma prova que já não existe. */
function forgetRace(raceId) {
  forgetRaceLocally(raceId);
  for (const e of hidden.values()) {
    if (e.kind === 'run' && e.record?.race_id === raceId) e.record = { ...e.record, race_id: null };
  }
}

let watching = false;
/* Quanto tempo um registo já eliminado ainda se tira das listas: um carregamento pedido antes da
   eliminação pode chegar depois dela, e trazia-o de volta. Passado isto, sai da memória. */
export const GONE_KEEP_MS = 60000;

const currentUserId = () => {
  const s = useAppStore.getState();
  return s.session?.user?.id || s.profile?.id || null;
};

/* Onde entra um id que saiu: antes do primeiro que o seguia e ainda lá está, ou depois do último que
   o antecedia. `order` é a lista completa de quando ele saiu, com os outros escondidos nela. */
function placeOf(ids, id, order) {
  const at = order.indexOf(id);
  for (const next of order.slice(at + 1)) if (ids.includes(next)) return ids.indexOf(next);
  for (const prev of order.slice(0, Math.max(at, 0)).reverse()) if (ids.includes(prev)) return ids.indexOf(prev) + 1;
  return ids.length;
}

// Mudou a conta (ou saiu): o que esperava pelo «Anular» era de outra pessoa. Nada se elimina.
function forgetOtherAccounts() {
  const uid = currentUserId();
  for (const [key, entry] of hidden) {
    if (entry.userId === uid) continue;
    hidden.delete(key);
    entry.close?.();
  }
}

// Um carregamento a meio trazia o registo de volta: enquanto estiver escondido, sai de cada lista nova.
function strip() {
  if (!hidden.size) return;
  forgetOtherAccounts();
  const state = useAppStore.getState();
  const patch = {};
  for (const kind of new Set([...hidden.values()].map((e) => e.kind))) {
    const { list } = RECORD_KINDS[kind];
    const rows = state[list] || [];
    const entries = [...hidden.values()].filter((e) => e.kind === kind);
    const back = entries.filter((e) => rows.some((r) => r.id === e.record.id));
    if (!back.length) continue;
    const order = rows.map((r) => r.id);
    for (const e of entries) if (!back.includes(e)) order.splice(placeOf(order, e.record.id, e.order), 0, e.record.id);
    for (const e of back) { e.record = rows.find((r) => r.id === e.record.id); e.order = order; }
    patch[list] = rows.filter((r) => !hidden.has(`${kind}:${r.id}`));
  }
  if (Object.keys(patch).length) useAppStore.setState(patch);
}

function hide(kind, record, userId) {
  if (!watching) { useAppStore.subscribe(strip); watching = true; }
  const entry = { kind, record, order: [], userId, gone: false, close: null };
  hidden.set(`${kind}:${record.id}`, entry);
  strip();
  return entry;
}

function restore(kind, id) {
  const key = `${kind}:${id}`;
  const entry = hidden.get(key);
  if (!entry) return;
  hidden.delete(key);
  if (entry.userId !== currentUserId()) return; // a lista já é de outra conta
  const { list } = RECORD_KINDS[kind];
  const rows = useAppStore.getState()[list] || [];
  if (rows.some((r) => r.id === id)) return;
  const at = placeOf(rows.map((r) => r.id), id, entry.order);
  useAppStore.setState({ [list]: [...rows.slice(0, at), entry.record, ...rows.slice(at)] });
}

async function commit(kind, id, userId, showToast) {
  const { table, list, undoes, what, after } = RECORD_KINDS[kind];
  const entry = hidden.get(`${kind}:${id}`);
  // Entrou outra conta entretanto: não se elimina nada, e o registo não volta para a lista dela.
  if (!entry || currentUserId() !== userId) { hidden.delete(`${kind}:${id}`); return false; }
  try {
    // Em demo não há servidor: sai só daqui.
    const { error } = userId === 'demo-user' ? {} : await supabase.from(table).delete().eq('id', id).eq('user_id', userId);
    if (error) throw error;
  } catch (err) {
    console.error(`Erro a eliminar (${table}):`, err);
    if (currentUserId() !== userId) { hidden.delete(`${kind}:${id}`); return false; }
    restore(kind, id);
    const { record } = entry;
    showToast(`Não consegui eliminar ${what}. Voltou para a lista.`, {
      type: 'error',
      action: { label: 'Tentar de novo', onClick: () => {
        if (currentUserId() !== userId) return;
        hide(kind, record, userId);
        commit(kind, id, userId, showToast);
      } },
    });
    return false;
  }
  /* Só agora é que o treino saiu mesmo: a lista «muda» (com os mesmos registos) para o resumo do dia
     da Carol o ver sair (utils/dailySummaryRefresh.js). Enquanto esteve só escondido, não mudou nada. */
  entry.gone = true;
  if (currentUserId() === userId) useAppStore.setState({ [list]: [...(useAppStore.getState()[list] || [])] });
  setTimeout(() => { if (hidden.get(`${kind}:${id}`) === entry) hidden.delete(`${kind}:${id}`); }, GONE_KEEP_MS);
  // Uma corrida ou um treino soltam o item do plano (e a prova) na BD: relê-os.
  after?.(id);
  if (undoes && userId !== 'demo-user') await Promise.resolve(useAppStore.getState().reloadAfterRunDeleted?.()).catch(() => {});
  return true;
}

/* Depois do «Anular», o foco vai ao registo reposto (16.ª crítica, P2): o botão do aviso sai e o foco
   caía no body. O cartão volta num render a seguir: tenta-se até ~1 s; sem ele, o título do ecrã. */
function focusRestored(kind, id) {
  const tentar = (vezes) => setTimeout(() => {
    const card = document.querySelector(`[data-record-id="${kind}:${String(id).replace(/"/g, "\\\"")}"]`);
    const alvo = card?.querySelector('button:not([disabled]), a[href]') || card;
    if (alvo) {
      if (alvo === card && !card.hasAttribute('tabindex')) card.setAttribute('tabindex', '-1');
      alvo.focus({ preventScroll: false });
    } else if (vezes > 0) tentar(vezes - 1);
    else rescueFocus();
  }, 40);
  tentar(25);
}

export function deleteRecordWithUndo(kind, record, showToast) {
  const userId = currentUserId();
  if (!RECORD_KINDS[kind] || !record?.id || !userId) return;
  const entry = hide(kind, record, userId);
  entry.close = showToast(RECORD_KINDS[kind].done, {
    type: 'success',
    action: { label: 'Anular', onClick: () => { restore(kind, record.id); showToast('Anulado.'); focusRestored(kind, record.id); } },
    onExpire: () => commit(kind, record.id, userId, showToast),
  });
  // O cartão e o botão de onde veio já não existem.
  setTimeout(() => rescueFocus(), 400);
}

/* Para quem precisa do esconder com «Anular» com um aviso seu (o «Eliminar registo» da prova, 21.ª crítica, n.º 27):
   esconde já; repõe; ou elimina no servidor (com «Tentar de novo» se falhar). */
export const hideForUndo = (kind, record, userId) => (RECORD_KINDS[kind] && record?.id && userId ? hide(kind, record, userId) : null);
export const restoreHidden = (kind, id) => restore(kind, id);
export const commitHidden = (kind, id, userId, showToast) => commit(kind, id, userId, showToast);

/** Para os testes: esquece o que está escondido. */
export const __resetDeletionsForTests = () => hidden.clear();
