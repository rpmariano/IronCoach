import { useEffect, useRef } from 'react';
import { clearDraftMedia } from './draftMediaPersistence';
import { clearRequestState } from './clientRequestId';

// Faz um rascunho de formulário sobreviver a um recarregamento da página —
// comum em Android quando a app volta a primeiro plano depois de ter
// estado em segundo plano: o sistema operativo descarta a página para
// libertar memória e recarrega-a do zero ao voltar a mostrar-se, apagando
// TODO o estado em memória (React/Zustand). Sem persistência nenhuma, um
// formulário a meio de preenchimento perdia-se por completo ao trocar de
// app e voltar — bug relatado 2026-08-30.
//
// localStorage (não sessionStorage): sobrevive mesmo que o Android mate o
// processo por completo, não só quando descarta a página — o cenário mais
// agressivo é exatamente o que mais precisa da rede de segurança.

const DEBOUNCE_MS = 600;

// Regista o timer de debounce pendente de cada `key`, para que
// clearPersistedFormDraft() o consiga cancelar mesmo vindo de fora do
// componente que o agendou (handleClose() não tem acesso ao timerRef do
// hook). Sem isto há uma corrida real: editar um campo e gravar com
// sucesso em menos de DEBOUNCE_MS deixa o timer do último keystroke por
// disparar — se disparar DEPOIS de clearPersistedFormDraft() (ex.: o
// componente ainda não desmontou, ou desmontou mas o timer já tinha
// dado a volta ao event loop), o rascunho "gravado com sucesso"
// ressuscita em localStorage. Reproduzido nos testes de
// RunRegistration/RunAgenda sob carga (suite completa) — a mesma janela
// existe em produção num telemóvel lento.
const pendingTimers = new Map();
// O rascunho que cada write pendente vai gravar (flushPendingFormDraft).
const pendingDrafts = new Map();

/* Guarda o rascunho com a data (`savedAt`) em que foi escrito: ao retomá-lo diz-se de quando é. O
   mesmo conteúdo não se volta a guardar: retomá-lo hoje não o torna de hoje. */
function writeDraft(key, draft) {
  const text = JSON.stringify(draft);
  const prev = restorePersistedFormDraft(key);
  if (prev?.savedAt) {
    const { savedAt: _, ...rest } = prev;
    if (JSON.stringify(rest) === text) return;
  }
  localStorage.setItem(key, JSON.stringify({ ...draft, savedAt: Date.now() }));
}

/**
 * Persiste `draft` em localStorage (com debounce) enquanto houver
 * alterações por gravar. Chamar em conjunto com `restorePersistedFormDraft`
 * (uma vez, na inicialização do formulário) e `clearPersistedFormDraft`
 * (ao gravar com sucesso ou ao descartar explicitamente).
 *
 * `key`: identifica este rascunho de forma única — tem de incluir o id do
 * registo em edição quando aplicável, para nunca vazar entre registos
 * diferentes nem para uma criação nova a seguir.
 * `isDirty`: só persiste havendo alterações por gravar — um rascunho
 * intocado (igual ao valor "canónico" já gravado ou vazio) não vale a
 * pena guardar.
 * `isEnabled`: liga/desliga — false enquanto a inicialização do formulário
 * ainda não restaurou um rascunho anterior, para não gravar por cima dele
 * o valor vazio/de partida momentâneo do primeiro render.
 */
export function usePersistedFormDraft(key, draft, { isDirty = true, isEnabled = true } = {}) {
  const timerRef = useRef(null);
  const latestRef = useRef(null);
  latestRef.current = { key, draft };

  /* #125 (o telemóvel bloqueia entre séries): a app sai para segundo plano e o Android pode matá-la.
     O write com debounce ainda pendente perdia-se — a última série marcada, por exemplo. Ao sair
     (visibilitychange → hidden, pagehide), grava-se JÁ. Só com um write pendente para esta key: um
     rascunho apagado (clearPersistedFormDraft cancela o pendente) não ressuscita. */
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const flush = () => {
      const { key: k, draft: d } = latestRef.current || {};
      if (!k || !pendingTimers.has(k)) return;
      clearTimeout(pendingTimers.get(k));
      pendingTimers.delete(k);
      try { writeDraft(k, d); } catch (_) { /* sem storage */ }
    };
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flush);
    };
  }, []);

  useEffect(() => {
    if (!isEnabled || !isDirty || !key) return undefined;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      pendingTimers.delete(key);
      pendingDrafts.delete(key);
      try {
        writeDraft(key, draft);
      } catch (_) {
        // Quota excedida ou localStorage indisponível (modo privado, por
        // exemplo) — o pior caso é o mesmo de antes desta correção, não
        // piora nada.
      }
    }, DEBOUNCE_MS);
    pendingTimers.set(key, timerRef.current);
    pendingDrafts.set(key, draft);
    return () => {
      clearTimeout(timerRef.current);
      if (pendingTimers.get(key) === timerRef.current) { pendingTimers.delete(key); pendingDrafts.delete(key); }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, JSON.stringify(draft), isDirty, isEnabled]);
}

/** Grava já o write que está à espera para `key`, se houver (20.ª crítica, P2): «Sair e guardar o rascunho»
 *  logo depois de escrever perdia a última alteração, porque o formulário desmonta antes do debounce. */
export function flushPendingFormDraft(key) {
  if (!key || !pendingTimers.has(key)) return;
  const draft = pendingDrafts.get(key);
  clearTimeout(pendingTimers.get(key));
  pendingTimers.delete(key);
  pendingDrafts.delete(key);
  try { writeDraft(key, draft); } catch (_) { /* sem storage */ }
}

/** Grava já o rascunho de `key`, sem esperar pelo debounce (e cancela o que estava à espera). Para
 *  quem sai do formulário sem o fechar: o «Voltar» da reentrada perdia a última alteração (3.ª revisão). */
export function flushPersistedFormDraft(key, draft) {
  if (!key) return;
  if (pendingTimers.has(key)) { clearTimeout(pendingTimers.get(key)); pendingTimers.delete(key); }
  try { writeDraft(key, draft); } catch (_) { /* sem storage */ }
}

/** Lê o rascunho guardado para `key`, ou null se não existir/for inválido. */
export function restorePersistedFormDraft(key) {
  if (!key) return null;
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

/** A chave do rascunho de um treino novo. Aberto por «Registar» num treino do plano, tem a sua própria
 *  (`:nova:<item>`): o rascunho do registo livre, de outro dia, não se aplica nem se apaga. Se esse já
 *  era deste treino (escolhido em «Do plano»), continua-se nele. Calcula-se uma vez, ao abrir.
 *  Uma corrida já gravada que ficou por fechar (`createdRun`: a app morreu antes de riscar o item) tem
 *  registo, por isso o treino já não mostra «Registar»: sem rascunho livre, o registo livre retoma-a. */
export function planItemDraftKey(freeKey, itemId) {
  if (!itemId) {
    if (restorePersistedFormDraft(freeKey)) return freeKey;
    try {
      const open = Object.keys(localStorage).find((k) => k.startsWith(`${freeKey}:`) && restorePersistedFormDraft(k)?.createdRun?.id);
      return open || freeKey;
    } catch { return freeKey; }
  }
  const own = `${freeKey}:${itemId}`;
  if (restorePersistedFormDraft(own)) return own;
  const choice = restorePersistedFormDraft(freeKey)?.planChoice;
  return choice?.mode === 'plano' && choice.id === itemId ? freeKey : own;
}

/** A chave do rascunho de um registo aberto para um dia escolhido («Registar neste dia», no Calendário):
 *  a mesma regra dos treinos do plano. Cada dia tem a sua (`:nova:dia-<data>`), e o rascunho livre, de
 *  outro dia, não se aplica nem se apaga. Se esse já era desse dia, continua-se nele. */
export function dayDraftKey(freeKey, day) {
  const own = `${freeKey}:dia-${day}`;
  if (restorePersistedFormDraft(own)) return own;
  const free = restorePersistedFormDraft(freeKey);
  return free && (free.date || free.runDate) === day ? freeKey : own;
}

/** A chave do rascunho do registo de uma prova («Registar a prova»): a mesma regra. O rascunho livre, de
 *  um treino ou de outra prova, não se aplica nem se apaga; se já era desta prova, continua-se nele. */
export function raceDraftKey(freeKey, raceId) {
  const own = `${freeKey}:prova-${raceId}`;
  if (restorePersistedFormDraft(own)) return own;
  return restorePersistedFormDraft(freeKey)?.raceId === raceId ? freeKey : own;
}

/** Cancela todos os writes de debounce pendentes (logout, troca de conta — draftScope.js): um
 *  rascunho do atleta que saiu não pode voltar a escrever-se depois de limpo. */
export function cancelAllPendingFormDrafts() {
  for (const timer of pendingTimers.values()) clearTimeout(timer);
  pendingTimers.clear();
  pendingDrafts.clear();
}

/** Remove o rascunho guardado — chamar ao gravar com sucesso ou ao descartar. */
/* `keepRequest`: o rascunho que ficou vazio apaga-se, mas o pedido fica (revisão de 2629a2da): a refeição já
   enviada sem resposta, com a foto trocada, saía com outro client_request_id e podia ficar a dobrar. */
export function clearPersistedFormDraft(key, { keepRequest = false } = {}) {
  if (!key) return;
  // Cancela um write de debounce ainda pendente para esta key ANTES de
  // limpar — senão ele pode disparar a seguir e "ressuscitar" o rascunho
  // que acabámos de descartar (ver comentário em pendingTimers acima).
  const timer = pendingTimers.get(key);
  if (timer) {
    clearTimeout(timer);
    pendingTimers.delete(key);
    pendingDrafts.delete(key);
  }
  // As fotos do mesmo rascunho vivem à parte, em IndexedDB
  // (draftMediaPersistence.js) — vão juntas.
  clearDraftMedia(key);
  // E o pedido dele (o id e os resumos do reenvio, clientRequestId.js).
  if (!keepRequest) clearRequestState(key);
  try {
    localStorage.removeItem(key);
  } catch (_) {
    // Indisponível — nada a limpar.
  }
}

/** Um rascunho que fica sem nada apaga-se, a mesma regra nos quatro registos (revisão da ligação ao plano, 2): juntar
 *  uma foto e tirá-la, também depois de recarregar, deixava um rascunho vazio, que no dia seguinte abria com «Retomei
 *  o que tinhas escrito» e a data da véspera. Só na passagem de «com alguma coisa» para «sem nada»; o pedido fica
 *  (keepRequest), e `onEsvaziou` deixa o formulário sem alterações, para o rascunho não se gravar outra vez. */
export function useClearDraftWhenEmpty(key, temConteudo, onEsvaziou) {
  const teveRef = useRef(false);
  const cbRef = useRef(onEsvaziou);
  cbRef.current = onEsvaziou;
  useEffect(() => {
    if (!key) return;
    if (temConteudo) { teveRef.current = true; return; }
    if (!teveRef.current) return;
    teveRef.current = false;
    clearPersistedFormDraft(key, { keepRequest: true });
    cbRef.current?.();
  }, [key, temConteudo]);
}
