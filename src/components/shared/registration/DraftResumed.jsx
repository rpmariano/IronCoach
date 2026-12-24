import React, { useEffect, useRef, useState } from 'react';
import { format, subDays } from 'date-fns';
import { pt } from 'date-fns/locale';
import { useAppStore } from '../../../store';
import { clearPersistedFormDraft } from '../../../utils/formDraftPersistence';
import { useToast } from '../ToastProvider';
import { showUndoToast } from '../undoToast';
import { draftMediaStore } from '../../../utils/draftMediaPersistence';
import { requestStorageKey } from '../../../utils/clientRequestId';

/* Um rascunho retomado diz-se (13.ª crítica, P1): sem aviso, os números de outro dia pareciam ser os
   deste registo. «Começar de novo» apaga-o e reabre o mesmo formulário em branco, com o treino ou a
   prova de que se partiu; o «Anular» do aviso devolve o texto e as fotos. */

/** Quando foi escrito: «hoje», «ontem», «a 12 dez.», ou nada (um rascunho antigo, sem data). */
export function resumedText(savedAt, now = new Date()) {
  const at = savedAt ? new Date(savedAt) : null;
  if (!at || Number.isNaN(at.getTime())) return 'Retomei o que tinhas escrito antes.';
  const iso = (d) => format(d, 'yyyy-MM-dd');
  const when = iso(at) === iso(now) ? 'hoje' : iso(at) === iso(subDays(now, 1)) ? 'ontem' : `a ${format(at, 'd MMM', { locale: pt }).replace('.', '')}`;
  return `Retomei o que tinhas escrito ${when}.`;
}

/** `resumed`: undefined = nada retomado; { savedAt } = o rascunho que voltou. */
export function DraftResumedNote({ resumed, onRestart = null }) {
  if (!resumed) return null;
  return (
    <div role="status" data-testid="draft-resumed" className="v2-regsh-resumed">
      <p>{resumedText(resumed.savedAt)}</p>
      {onRestart && <button type="button" className="v2-act" onClick={onRestart}>Começar de novo</button>}
    </div>
  );
}

const VIEW_KEYS = ['aberto', 'scroll'];

/** Dá ao formulário o `onRestart(chave)`. O treino ou a prova com que se abriu vem da store, que o
 *  formulário limpa ao montar: guarda-se aqui para o repor. */
export function withDraftRestart(Form) {
  return function FormWithRestart(props) {
    const [round, setRound] = useState(0);
    const { showToast } = useToast() || {};
    const prefillsRef = useRef(null);
    if (!prefillsRef.current) {
      const { planItemPrefill = null, runRacePrefill = null, racePrefill = null } = useAppStore.getState();
      prefillsRef.current = { planItemPrefill, runRacePrefill, racePrefill };
    }
    const mountedRef = useRef(false);
    useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);
    // Já fechado, o «Anular» só devolve o rascunho: não deixa o treino ou a prova à espera na store.
    const reopen = () => { if (mountedRef.current) { useAppStore.setState(prefillsRef.current); setRound((n) => n + 1); } };
    const restart = async (key) => {
      let text = null;
      /* E o pedido (revisão do bloco A, 4): o «Anular» repunha o texto e as fotos sem o id e os envios, e o
         registo que já estava no servidor ia outra vez, a dobrar. */
      let pedido = null;
      try { text = localStorage.getItem(key); pedido = localStorage.getItem(requestStorageKey(key)); } catch { /* sem storage */ }
      const media = (await Promise.resolve(draftMediaStore.entriesFor(key)).catch(() => [])) || [];
      clearPersistedFormDraft(key);
      try { for (const k of VIEW_KEYS) localStorage.removeItem(`${key}:${k}`); } catch { /* sem storage */ }
      reopen();
      if (showToast && (text || media.length)) {
        showUndoToast(showToast, 'Rascunho apagado.', async () => {
          if (text) localStorage.setItem(key, text);
          if (pedido) localStorage.setItem(requestStorageKey(key), pedido);
          await Promise.all(media.map(([k, v]) => draftMediaStore.save(k, v)));
          reopen();
          return true;
        });
      }
    };
    return <Form key={round} {...props} onRestart={restart} />;
  };
}
