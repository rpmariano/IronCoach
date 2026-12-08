import React from 'react';
import { ChevronLeft } from 'lucide-react';

/* A moldura de ecrã do Design v2 (r32 §2, lote 6, 2026-12-08): o título de 30 px, o voltar
   opcional à esquerda e o subtítulo opcional por baixo. Uma só em toda a parte: o Calendário, o
   Perfil, o Admin, o plano, as Provas, o hub da prova, a Evolução, a Carol, os ecrãs do Perfil
   (PfsScreenV2) e os do Troféu.

   Um só h1 por ecrã: nos ecrãs da barra o título é o h1 (`level` 1, por omissão). Os ecrãs que
   abrem por cima de outro, num diálogo modal (PfsScreenV2, o Troféu), passam `level={2}`: o ecrã
   de baixo continua com o seu h1, e o diálogo tem o nome pelo título (`titleId`). O aspeto é o
   mesmo nos dois. */
export default function ScreenTitleV2({
  title, subtitle = null, onBack = null, backLabel = 'Voltar', backRef = null, backTestId,
  level = 1, titleId, titleRef = null, titleTestId, testId, children = null,
}) {
  const H = level === 2 ? 'h2' : 'h1';
  return (
    <header className={`v2-screen-title${onBack ? ' has-back' : ''}`} data-testid={testId}>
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
