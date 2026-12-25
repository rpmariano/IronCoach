import { useCallback, useEffect, useRef } from 'react';

/* O «Anular» das ações de um toque que se desfazem (8.ª crítica, P2): o aviso diz o que ficou feito e
   traz o «Anular», à vista 8 s (TOAST_ACTION_MS). `undo` devolve true quando ficou desfeito; se
   falhar, diz-se, com o «Anular» outra vez à mão: o aviso do erro traz o mesmo botão. Eliminar um registo pede confirmação e tem o «Anular» dele
   (utils/recordDeletion.js): no servidor só se elimina quando o aviso acaba. */
export function showUndoToast(showToast, message, undo, { afterUndo, ...options } = {}) {
  const action = {
    label: 'Anular',
    onClick: async () => {
      let ok = false;
      try { ok = await undo(); } catch { ok = false; }
      // O botão do aviso saiu: quem chamou diz para onde vai o foco (16.ª crítica, P2).
      afterUndo?.(ok);
      // Uma frase em vez de true/false: não há nada a anular, e diz-se porquê, sem o «Tentar outra vez».
      if (typeof ok === 'string') showToast(ok);
      else if (ok) showToast('Anulado.');
      else showToast('Não consegui anular. Tenta outra vez.', { type: 'error', action });
    },
  };
  // Devolve o que o showToast devolve (a função que tira o aviso), para quem tem de o tirar ao fechar.
  return showToast(message, { type: 'success', ...options, action });
}

/* Um só «Anular» à vista por formulário (bloco C, revisão, 2 e 3): tirar dois prints seguidos dava dois avisos, e o
   «Anular» do primeiro, depois do segundo, já não repunha os valores. O aviso novo tira o anterior, ainda à vista, e o
   «Anular» dele desfaz os dois, do último para o primeiro. Fechar o formulário tira o aviso. Se um passo devolver uma
   frase (o limite de prints), para aí e diz-a. `{ encadear: false }`: um aviso à parte, que não tira nem desfaz o
   anterior (o «Seguir sem os prints»), mas sai também ao fechar. */
/* `mostrar.tirarTodos()` (revisão de 7674f3f8; bloqueava): o «Anular» de um print vale só enquanto nada mudou nos
   prints. Quem chama tira os avisos logo que comece uma leitura, se junte um print ou se carregue em «Seguir sem os
   prints»; assim o «Anular» repõe exatamente o que havia, sem cruzamentos com o que veio depois. */
export function useUndoToastChain(showToast) {
  const pendenteRef = useRef(null);
  const aParteRef = useRef(new Set());
  const tirarTodos = useCallback(() => {
    pendenteRef.current?.tirar?.(); pendenteRef.current = null;
    aParteRef.current.forEach((tirar) => tirar?.()); aParteRef.current.clear();
  }, []);
  useEffect(() => tirarTodos, [tirarTodos]);
  const mostrar = useCallback((message, undo, { encadear = true, afterUndo } = {}) => {
    if (!showToast) return undefined;
    if (!encadear) {
      let tirar = null;
      const larga = () => aParteRef.current.delete(tirar);
      tirar = showUndoToast(showToast, message, async () => { larga(); return undo(); }, { onExpire: larga, afterUndo });
      if (tirar) aParteRef.current.add(tirar);
      return tirar;
    }
    const anterior = pendenteRef.current;
    const proprio = {};
    proprio.undo = async () => {
      if (pendenteRef.current === proprio) pendenteRef.current = null;
      const feito = await undo();
      if (feito !== true || !anterior) return feito;
      return anterior.undo();
    };
    anterior?.tirar?.();
    pendenteRef.current = proprio;
    proprio.tirar = showUndoToast(showToast, message, proprio.undo, {
      onExpire: () => { if (pendenteRef.current === proprio) pendenteRef.current = null; },
    });
    return proprio.tirar;
  }, [showToast]);
  mostrar.tirarTodos = tirarTodos;
  return mostrar;
}
