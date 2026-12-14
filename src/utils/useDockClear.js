import { useEffect, useState } from 'react';

/* A aba da Carol não tapa a faixa da semana (11.ª crítica, P2): no Início em repouso, a aba caía em cima
   da célula de domingo, que num domingo é a de hoje. Mede-se a faixa com a página no topo, e a aba fica
   logo por baixo dela; se aí já não couber acima do menu, fica por cima. Ao deslizar, a aba recolhe-se
   (useFloatsTucked). Só quando se tocam: senão fica no sítio de sempre. */
export const DOCK_BOTTOM = 100;
/** A altura da aba, com o número que sai 8 px por cima. */
const DOCK_H = 60;
const GAP = 4;
/** O mais baixo que a aba pode ir sem tocar no menu. */
const MIN_BOTTOM = 84;

/** O `bottom` (px) da aba. `top` e `bottom`: a zona a deixar livre, medida no topo da página. */
export function dockBottom({ top, bottom, viewport }) {
  const emRepouso = { top: viewport - DOCK_BOTTOM - DOCK_H, bottom: viewport - DOCK_BOTTOM };
  if (!(bottom > top) || emRepouso.bottom + GAP <= top || emRepouso.top - GAP >= bottom) return DOCK_BOTTOM;
  const porBaixo = viewport - (bottom + GAP + DOCK_H);
  return Math.round(porBaixo >= MIN_BOTTOM ? porBaixo : viewport - (top - GAP));
}

export default function useDockClear(selector) {
  const [bottom, setBottom] = useState(DOCK_BOTTOM);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return undefined;
    const mede = () => {
      const zonas = [...document.querySelectorAll(selector)].map((el) => el.getBoundingClientRect()).filter((r) => r.height > 0);
      if (!zonas.length) { setBottom(DOCK_BOTTOM); return; }
      // O scroll pode viver na janela ou no <main> do Layout (utils/scrollToTop.js).
      const y = Math.max(window.scrollY || 0, document.querySelector('main')?.scrollTop || 0);
      setBottom(dockBottom({
        top: Math.min(...zonas.map((r) => r.top)) + y,
        bottom: Math.max(...zonas.map((r) => r.bottom)) + y,
        viewport: window.innerHeight,
      }));
    };
    mede();
    window.addEventListener('resize', mede);
    // O Início enche-se aos poucos (a frase da Carol, os avisos): cada mudança de altura volta a medir.
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(mede);
    ro?.observe(document.querySelector('main') || document.body);
    const raiz = document.querySelector('main > *') || null;
    if (raiz) ro?.observe(raiz);
    return () => { window.removeEventListener('resize', mede); ro?.disconnect(); };
  }, [selector]);
  return bottom;
}
