import { useEffect, useRef } from 'react';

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
/** O foco está perdido (revisão 2 da 19.ª, médio 5): no body, ou já no título ou no main para onde a rede
 *  do foco o levou aos 80 ms. Quem devolve o foco a um botão depois de uma falha (que quase sempre demora
 *  mais do que isso) tem de contar esses também, senão a rede ganhava sempre. */
export function isFocusLost() {
  if (typeof document === 'undefined') return false;
  const at = document.activeElement;
  return !at || at === document.body || !!at.matches?.('h1, h2, main');
}

/* A rede geral só age com o foco no body: um título focado de propósito (a «Classificação» do Troféu)
   não é foco perdido para ela. Só quem devolve o foco a um botão depois de uma falha usa isFocusLost. */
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
    else if (isFocusLost()) focusUseful(el);
  }, 30);
  tentar(10);
}

/* O botão que abriu um ecrã de topo (15.ª crítica, P3): ao fechar a edição da corrida, o «Marcar prova» ou
   sair pelo diálogo de descartar, o foco ia para o título do ecrã por baixo. O botão que o abriu saiu
   com o ecrã (o separador remonta), por isso guarda-se como se encontra outra vez: o id, o data-testid,
   ou o rótulo e o texto. O último botão tocado fica num ouvinte em captura. */
/* Revisão: com vários «Editar» iguais, procurar pelo texto ia ao primeiro. Guarda-se a referência do
   botão (o mesmo elemento, se continuar na página) e, para quando o ecrã remonta, a posição dele entre os
   botões iguais. */
let lastActivated = null;
const usable = (el) => el && el.isConnected && !el.disabled && !el.closest('[inert], [hidden]');
const sameControls = (d) => [...document.querySelectorAll(d.tag === 'A' ? 'a[href]' : 'button, [role="button"]')].filter((el) => usable(el)
  && (d.testid ? el.getAttribute('data-testid') === d.testid : true)
  && el.getAttribute('aria-label') === d.label && (el.textContent || '').trim() === d.text);
const describeControl = (el) => {
  const c = el?.closest?.('button, a[href], [role="button"]');
  if (!c) return null;
  const d = { el: c, id: c.id || null, testid: c.getAttribute('data-testid'), label: c.getAttribute('aria-label'), text: (c.textContent || '').trim(), tag: c.tagName };
  d.nth = Math.max(0, sameControls(d).indexOf(c));
  return d;
};
const findControl = (d) => {
  if (!d) return null;
  if (usable(d.el)) return d.el;
  if (d.id) { const el = document.getElementById(d.id); if (usable(el)) return el; }
  const iguais = sameControls(d);
  return iguais[d.nth] || null;
};
/* O último botão tocado e o scroll nesse instante (19.ª crítica): o regresso a um ecrã (navReturn.js) usa-o. */
let lastActivatedAt = 0;
let lastActivatedScroll = null;
const readScrollNow = () => {
  const main = document.querySelector('main');
  return { win: window.scrollY || document.documentElement?.scrollTop || 0, main: main ? main.scrollTop : 0 };
};
export const lastActivatedControl = (maxAgeMs = 2000) => (lastActivated && Date.now() - lastActivatedAt < maxAgeMs
  ? { control: lastActivated, scroll: lastActivatedScroll } : null);
export { describeControl, findControl, readScrollNow };
if (typeof document !== 'undefined') {
  const remember = (e) => {
    const d = describeControl(e.target);
    if (d) { lastActivated = d; lastActivatedAt = Date.now(); lastActivatedScroll = readScrollNow(); }
  };
  document.addEventListener('click', remember, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') remember(e); }, true);
}

/** Enquanto `open`, lembra o botão que o abriu; ao fechar, devolve-lhe o foco (se voltou a existir). */
export function useReturnFocusToOpener(open) {
  const ref = useRef(null);
  useEffect(() => {
    if (open) { ref.current = lastActivated; return undefined; }
    const opener = ref.current;
    ref.current = null;
    if (!opener) return undefined;
    // Depois de o separador remontar (pode vir de um import lazy): tenta-se até ~1 s. Só se o foco se
    // perdeu (body) ou foi parar ao título; um campo ou outro botão escolhido fica como está.
    let t = null;
    const tentar = (vezes) => {
      t = setTimeout(() => {
        const el = findControl(opener);
        const at = document.activeElement;
        const lost = !at || at === document.body || at.matches?.('h1, h2, main');
        if (el && lost) {
          el.focus({ preventScroll: true });
          /* O botão de volta chega depois de o ecrã subir ao topo (19.ª crítica, P2): ficava fora da vista,
             atrás da barra. Mostra-se: é também o sítio onde se estava. */
          const r = el.getBoundingClientRect?.();
          const alto = window.innerHeight || document.documentElement.clientHeight;
          if (r && (r.top < 0 || r.bottom > alto - 80)) el.scrollIntoView?.({ block: 'center', behavior: 'instant' });
          return;
        }
        if (!el && vezes > 0) tentar(vezes - 1);
      }, 40);
    };
    tentar(25);
    return () => clearTimeout(t);
  }, [open]);
}

/* A rede do foco perdido (19.ª crítica, P2, transversal): o foco caía no body em muitos sítios (o «voltar»
   do telemóvel a fechar um registo, um botão que sai ou se desativa ao tocar, um filtro que se tira, um
   cartão que se troca por outro). Depois de um toque, de uma tecla ou do «voltar», se o foco está no body
   E o elemento que o tinha saiu da página, ficou desativado ou escondido, vai para o sítio útil (o título
   do ecrã ou o diálogo aberto). Tocar numa zona vazia deixa o foco no body de propósito: aí o elemento de
   antes continua lá, e nada se mexe. */
let lastFocused = null;
const wasLost = () => {
  const at = document.activeElement;
  if (at && at !== document.body) return false;
  const el = lastFocused;
  return !!el && el !== document.body && (!el.isConnected || el.disabled || !!el.closest?.('[hidden], [inert]'));
};
export function rescueLostFocus() {
  if (typeof document !== 'undefined' && wasLost()) focusUseful();
}
if (typeof document !== 'undefined') {
  document.addEventListener('focusin', (e) => { lastFocused = e.target; }, true);
  const watch = () => { setTimeout(rescueLostFocus, 80); setTimeout(rescueLostFocus, 500); };
  document.addEventListener('click', watch, true);
  document.addEventListener('keydown', watch, true);
  window.addEventListener('popstate', watch);
}

/** O foco depois de tirar o item `index` de uma lista (19.ª crítica, consistência: igual em séries, parciais,
 *  prints, zonas e exercícios). Vai ao botão de remover do vizinho, o que subiu para o lugar dele ou, se era
 *  o último, o anterior; sem itens, ao `fallback` (o botão de juntar). `scope` é o elemento (ou a função que
 *  o devolve) onde procurar, e `prefix` o início do nome dos botões de remover. */
export function focusAfterRemove({ scope, prefix, index, fallback }) {
  setTimeout(() => {
    const root = (typeof scope === 'function' ? scope() : scope) || document;
    const botoes = [...root.querySelectorAll(`button[aria-label^="${prefix}"]`)];
    const alvo = botoes[Math.min(index, botoes.length - 1)] || (typeof fallback === 'function' ? fallback() : fallback);
    alvo?.focus?.();
  }, 0);
}
