import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft } from 'lucide-react';

/* A moldura de ecrã do Design v2 (r32 §2, lote 6, 2026-12-08): o título de 30 px, o voltar
   opcional à esquerda e o subtítulo opcional por baixo. Uma só em toda a parte: o Calendário, o
   Perfil, o Admin, o plano, as Provas, o hub da prova, a Evolução, a Carol, os ecrãs do Perfil
   (PfsScreenV2) e os do Troféu.

   Um só h1 por ecrã: nos ecrãs da barra o título é o h1 (`level` 1, por omissão). Os ecrãs que
   abrem por cima de outro, num diálogo modal (PfsScreenV2, o Troféu), passam `level={2}`: o ecrã
   de baixo continua com o seu h1, e o diálogo tem o nome pelo título (`titleId`). O aspeto é o
   mesmo nos dois.

   Com voltar (lote 7), a linha fica presa no topo do que rola (v2.css, .has-back): o voltar está
   sempre ao alcance. O filete só aparece quando o conteúdo já passa por baixo (.is-stuck). */

/* O contentor que rola (o corpo do PfsScreenV2), ou null quando é a janela (os ecrãs da barra).
   Conta o overflow, não a altura: um PfsScreenV2 curto (sem nada para rolar) continua a ser o
   contentor dele, e não a janela do ecrã de baixo, que pode estar rolada (nota do hook, lote 7). */
function scrollParent(el) {
  for (let p = el?.parentElement; p && p !== document.body; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if (oy === 'auto' || oy === 'scroll') return p;
  }
  return null;
}

function useStuck(ref, on) {
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!on || !el) return undefined;
    const check = () => {
      const sp = scrollParent(el);
      const scrolled = sp ? sp.scrollTop : (window.scrollY || document.documentElement.scrollTop);
      const top = parseFloat(getComputedStyle(el).top) || 0;
      const base = sp ? sp.getBoundingClientRect().top : 0;
      setStuck(scrolled > 0 && el.getBoundingClientRect().top - base <= top + 0.5);
    };
    check();
    // Um só cálculo por fotograma: o scroll dispara muitas vezes entre dois desenhos, e o
    // getComputedStyle/getBoundingClientRect força o layout (lote 7, nota do revisor).
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => { frame = 0; check(); });
    };
    // Em captura: apanha o scroll de qualquer contentor, e o da janela.
    document.addEventListener('scroll', schedule, { capture: true, passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      document.removeEventListener('scroll', schedule, { capture: true });
      window.removeEventListener('resize', schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [ref, on]);
  return stuck;
}

export default function ScreenTitleV2({
  title, subtitle = null, onBack = null, backLabel = 'Voltar', backRef = null, backTestId,
  level = 1, titleId, titleRef = null, titleTestId, testId, children = null,
}) {
  const H = level === 2 ? 'h2' : 'h1';
  const ref = useRef(null);
  const stuck = useStuck(ref, !!onBack);
  return (
    <header ref={ref} className={`v2-screen-title${onBack ? ' has-back' : ''}${onBack && stuck ? ' is-stuck' : ''}`} data-testid={testId}>
      {onBack && (
        <button ref={backRef} type="button" className="v2-screen-back" aria-label={backLabel} onClick={onBack} data-testid={backTestId}>
          <ChevronLeft size={22} aria-hidden="true" />
        </button>
      )}
      <div className="v2-screen-title-txt">
        {children}
        <H ref={titleRef} id={titleId} tabIndex={titleRef ? -1 : undefined} data-testid={titleTestId} className="v2-title">{title}</H>
        {subtitle != null && subtitle !== false && <p className="v2-sub">{subtitle}</p>}
      </div>
    </header>
  );
}
