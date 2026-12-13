/* O «Anular» das ações de um toque que se desfazem (8.ª crítica, P2): o aviso diz o que ficou feito e
   traz o «Anular», à vista 8 s (TOAST_ACTION_MS). `undo` devolve true quando ficou desfeito; se
   falhar, diz-se, com o «Anular» outra vez à mão: o aviso do erro traz o mesmo botão. Apagar um registo não passa por aqui: continua a pedir confirmação. */
export function showUndoToast(showToast, message, undo, options = {}) {
  const action = {
    label: 'Anular',
    onClick: async () => {
      let ok = false;
      try { ok = await undo(); } catch { ok = false; }
      if (ok) showToast('Anulado.');
      else showToast('Não consegui anular. Tenta outra vez.', { type: 'error', action });
    },
  };
  showToast(message, { type: 'success', ...options, action });
}
