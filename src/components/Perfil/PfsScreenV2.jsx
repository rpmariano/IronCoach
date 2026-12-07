import React from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft } from 'lucide-react';
import '../../styles/v2-perfil-seccoes.css';

/* O ecrã inteiro v2 das secções do Perfil (lote 2, 2026-12-07): as tabelas, o consentimento,
   «Onde estás», o detalhe de um badge e «O que há para ganhar». Portal em document.body (um
   antepassado com transform tirava o `fixed` do viewport), o cabeçalho com o voltar e o nome, e o
   corpo com scroll. O Escape fica com quem monta (useEscapeClose, a pilha partilhada da Sheet).
   `after` vai fora do corpo com scroll (as persianas e o detalhe por cima). `z` é a camada: 80 nos
   ecrãs de fluxo; 55 no «Onde estás», que abre persianas (z-60/70) por cima dele. */
export default function PfsScreenV2({ title, ariaLabel, backLabel = 'Voltar', onBack, testId, z = 80, children, after }) {
  const conteudo = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel || title}
      data-testid={testId}
      className="v2-pfs-screen fade-in"
      style={{ zIndex: z }}
    >
      <header className="v2-pfs-top">
        <button type="button" className="v2-pfs-back" onClick={onBack} aria-label={backLabel}>
          <ChevronLeft size={22} aria-hidden="true" />
        </button>
        <h2 className="v2-pfs-title">{title}</h2>
      </header>
      <div className="v2-pfs-body">{children}</div>
      {after}
    </div>
  );
  return typeof document !== 'undefined' ? createPortal(conteudo, document.body) : conteudo;
}
