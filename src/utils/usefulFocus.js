import { useEffect } from 'react';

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

/** Ao abrir um ecrã de registo, o foco vai para o título dele (menores da 9.ª crítica): pelo «+», ficava
 *  no «+» da barra, por baixo do formulário. Um campo já focado, ou um diálogo aberto, fica como está. */
export function useFocusTitleOnOpen() {
  useEffect(() => {
    const t = setTimeout(() => {
      const at = document.activeElement;
      if (document.querySelector('[role="dialog"]') || at?.matches?.('input, textarea, select')) return;
      focusUseful();
    }, 0);
    return () => clearTimeout(t);
  }, []);
}

/** «Preencher à mão»: o botão sai com o formulário a abrir; o foco vai para o primeiro campo (13.ª crítica, P2). */
export function focusFirstField() {
  setTimeout(() => {
    if (document.activeElement?.matches?.('input, select, textarea')) return; // já está num campo
    const el = [...document.querySelectorAll('.reg-form input, .reg-form select, .reg-form textarea')]
      .find((f) => !f.disabled && !['file', 'hidden', 'checkbox', 'radio'].includes(f.type) && !f.closest('[hidden], [inert], details:not([open])'));
    if (el) el.focus(); else rescueFocus();
  }, 0);
}

/** Só se o foco se perdeu (caiu no body). */
export function rescueFocus(preferred = null) {
  const at = typeof document === 'undefined' ? null : document.activeElement;
  if (!at || at === document.body) focusUseful(preferred);
}

/** Depois de um diálogo ou de um ecrã que fecha: já, se saiu logo; senão quando a animação de saída acabar. */
export function rescueFocusSoon() {
  setTimeout(() => { if (typeof document !== 'undefined' && !document.querySelector('[role="dialog"]')) rescueFocus(); }, 60);
  setTimeout(rescueFocus, 460);
}

/** Um botão que se desativa enquanto grava perde o foco. Se a gravação falhou, o foco volta a ele em
 *  vez de recomeçar no topo da página (10.ª crítica, P2). Com o foco noutro sítio, fica onde está. */
export function refocusIfLost(id) {
  // O botão ainda pode estar desativado quando a falha chega: espera-se que volte.
  const tentar = (vezes) => setTimeout(() => {
    const el = document.getElementById(id);
    if (el?.disabled && vezes > 0) tentar(vezes - 1);
    else rescueFocus(el);
  }, 30);
  tentar(10);
}
