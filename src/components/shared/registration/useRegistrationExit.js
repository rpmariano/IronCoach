import { useEffect, useRef, useState } from 'react';
import { useAppStore } from '../../../store';
import { clearPersistedFormDraft, flushPendingFormDraft } from '../../../utils/formDraftPersistence';
import { rescueFocusSoon } from '../../../utils/usefulFocus';

/* Sair de um registo — a parte do RegistrationShell que tem estado
   (registo unificado, specs/plano-registo-plano-coach.md §1, decisão 12).
   Era igual, copiada, em cada formulário (Corpo, Ginásio, Refeição,
   Corrida):

   · com alterações por gravar, trocar de separador não navega: o navGuard
     guarda o destino e abre o aviso "Sair sem gravar?";
   · fechar ou recarregar o browser também avisa (beforeunload);
   · sem alterações, se o separador mudar por fora, o registo fecha-se;
   · `close()` apaga o rascunho, fecha e, se a saída veio de uma troca de
     separador, completa essa navegação — limpando primeiro o guard, que
     ainda está registado neste render e voltaria a bloqueá-la. */
export default function useRegistrationExit({ isDirty, onClose, draftKey }) {
  const setNavGuard = useAppStore(s => s.setNavGuard);
  const activeTab = useAppStore(s => s.activeTab);
  const [initialTab] = useState(activeTab);
  const [showUnsaved, setShowUnsaved] = useState(false);
  const autoCloseRef = useRef(false);
  // O destino pendente quando o navGuard interceta uma troca de separador;
  // null quando a saída foi pedida pelo X do próprio ecrã.
  const pendingNavTarget = useRef(null);

  useEffect(() => {
    if (activeTab !== initialTab && !autoCloseRef.current && !isDirty) {
      autoCloseRef.current = true;
      // Saiu-se para outro separador: quem fecha não repõe o ecrã de onde se abriu (Design v2).
      onClose?.({ navigating: true });
    }
  }, [activeTab, initialTab, onClose, isDirty]);

  useEffect(() => {
    if (!isDirty) { setNavGuard(null); return undefined; }
    setNavGuard((intendedTab) => {
      pendingNavTarget.current = intendedTab;
      setShowUnsaved(true);
      return false;
    });
    return () => setNavGuard(null);
  }, [isDirty, setNavGuard]);

  useEffect(() => {
    if (!isDirty) return undefined;
    const handler = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [isDirty]);

  /* `saved`: fecha-se porque se guardou (quem fecha decide se ainda repõe o ecrã de origem).
     `navigating`: já se mudou de separador (falar com a Carol), e o ecrã de origem tapava-o. */
  /* `keepDraft`: sai sem apagar o rascunho («Sair e guardar o rascunho», com o limite do dia). */
  const close = ({ saved = false, navigating = false, keepDraft = false } = {}) => {
    autoCloseRef.current = true;
    const target = pendingNavTarget.current;
    pendingNavTarget.current = null;
    if (draftKey && keepDraft) flushPendingFormDraft(draftKey);
    if (draftKey && !keepDraft) {
      clearPersistedFormDraft(draftKey);
      // #125: o que se via do registo (o exercício aberto, o scroll) sai com o rascunho.
      try {
        localStorage.removeItem(`${draftKey}:aberto`);
        localStorage.removeItem(`${draftKey}:scroll`);
      } catch { /* sem storage */ }
    }
    // Com um destino pendente (troca de separador), fecha sem repor o ecrã de origem (Design v2).
    onClose?.(target || navigating ? { navigating: true } : saved ? { saved: true } : undefined);
    if (target) {
      setNavGuard(null);
      useAppStore.getState().setActiveTab(target);
    }
    // O registo sai com o botão que tinha o foco: vai para o título do ecrã que fica (12.ª crítica, P2).
    rescueFocusSoon();
  };

  return {
    close,
    /** O X do ecrã: com alterações pergunta, sem elas fecha. */
    requestClose: () => { if (isDirty) setShowUnsaved(true); else close(); },
    /** Esconde o aviso mas MANTÉM o destino pendente (o Ginásio abre outro diálogo e, gravado, ainda navega). */
    hideUnsaved: () => setShowUnsaved(false),
    /** "Cancelar" no aviso: fica no formulário e esquece o destino. */
    cancelLeave: () => { pendingNavTarget.current = null; setShowUnsaved(false); },
    showUnsaved,
    /** A saída veio de uma troca de separador? (lido ANTES de close(), que o consome) */
    hasPendingNav: () => !!pendingNavTarget.current,
  };
}
