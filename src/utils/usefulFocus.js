/* Para onde vai o foco quando o sítio onde estava desaparece (um aviso que fecha, um cartão que se
   elimina): o de antes, se ainda existir; senão o título do ecrã. Nunca o topo da página. */
export function focusUseful(preferred = null) {
  if (typeof document === 'undefined') return;
  const usable = (el) => el && el !== document.body && el.isConnected && !el.disabled && !el.closest?.('[inert], [hidden]');
  if (usable(preferred)) { preferred.focus({ preventScroll: true }); if (document.activeElement === preferred) return; }
  const dialog = [...document.querySelectorAll('[role="dialog"]')].at(-1);
  const title = dialog || ['h1', 'main h2', 'main'].flatMap((s) => [...document.querySelectorAll(s)]).find((el) => usable(el) && !el.closest('header[data-app-header]'));
  if (!title) return;
  if (!title.hasAttribute('tabindex')) title.setAttribute('tabindex', '-1');
  title.style.outline = 'none';
  title.focus({ preventScroll: true });
}

/** Só se o foco se perdeu (caiu no body). */
export function rescueFocus(preferred = null) {
  const at = typeof document === 'undefined' ? null : document.activeElement;
  if (!at || at === document.body) focusUseful(preferred);
}
