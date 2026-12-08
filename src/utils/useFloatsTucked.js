import { useEffect } from 'react';

/* Os botões flutuantes (o 🐞 de reportar e a aba da Carol) não tapam o que se está a ler (5.ª crítica,
   P2): ao deslizar para baixo recolhem-se para a sua margem; voltam ao deslizar para cima e no topo
   do ecrã. Nada desaparece: um gesto para cima traz os dois de volta, e o foco pelo teclado também
   (o CSS, em v2.css). O estado vive num atributo do <html> (data-floats-tucked), para o CSS dos dois
   botões o ler sem os ligar ao Layout. Só no v2.

   O scroll pode viver na janela ou no <main> do Layout (utils/scrollToTop.js): conta o maior dos
   dois. */

/** Quanto é preciso andar (px) numa direção para mudar de estado: um tremor do dedo não conta. */
export const TUCK_DELTA_PX = 8;
/** Até aqui, a contar do topo, os botões ficam sempre à vista. */
export const TUCK_TOP_PX = 24;
export const TUCK_ATTR = 'data-floats-tucked';

/** O estado seguinte: { tucked, anchor } a partir da posição de agora e do último ponto de viragem. */
export function nextTuck({ tucked, anchor }, pos) {
  if (pos <= TUCK_TOP_PX) return { tucked: false, anchor: pos };
  if (!tucked && pos - anchor > TUCK_DELTA_PX) return { tucked: true, anchor: pos };
  if (tucked && anchor - pos > TUCK_DELTA_PX) return { tucked: false, anchor: pos };
  // Na mesma direção, o ponto de viragem acompanha: para baixo o máximo, para cima o mínimo.
  if (tucked ? pos > anchor : pos < anchor) return { tucked, anchor: pos };
  return { tucked, anchor };
}

export function useFloatsTucked(enabled, mainRef) {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return undefined;
    const root = document.documentElement;
    let state = { tucked: false, anchor: 0 };
    const posOf = () => Math.max(window.scrollY || root.scrollTop || 0, mainRef?.current?.scrollTop || 0);
    const onScroll = () => {
      const next = nextTuck(state, posOf());
      if (next.tucked !== state.tucked) root.toggleAttribute(TUCK_ATTR, next.tucked);
      state = next;
    };
    // Em captura: o scroll do <main> não sobe até à janela.
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => {
      document.removeEventListener('scroll', onScroll, { capture: true });
      root.removeAttribute(TUCK_ATTR);
    };
  }, [enabled, mainRef]);
}
