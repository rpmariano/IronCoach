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
