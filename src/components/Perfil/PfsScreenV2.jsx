import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import ScreenTitleV2 from '../shared/ScreenTitleV2';
import '../../styles/v2-perfil-seccoes.css';

/* O ecrã inteiro v2 das secções do Perfil (lote 2, 2026-12-07): as tabelas, o consentimento,
   «Onde estás», o detalhe de um badge e «O que há para ganhar». Portal em document.body (um
   antepassado com transform tirava o `fixed` do viewport), o cabeçalho com o voltar e o nome, e o
   corpo com scroll. O Escape fica com quem monta (useEscapeClose, a pilha partilhada da Sheet).
   `after` vai fora do corpo com scroll (as persianas e o detalhe por cima). `z` é a camada: 80 nos
   ecrãs de fluxo; 55 no «Onde estás», que abre persianas (z-60/70) por cima dele.
   O foco: ao abrir vai para o voltar (o leitor de ecrã anuncia o diálogo pelo nome e o teclado
   fica logo dentro do ecrã), salvo se um filho já o puxou (autoFocus); ao fechar volta a quem o
   tinha antes, se ainda estiver na página.
   A moldura (lote 6, r32 §2): a mesma ScreenTitleV2 dos outros ecrãs (o voltar, o título de 30 px),
   no topo do corpo com scroll, em vez da barra fixa com o h2 de 22 px. O título é h2: o ecrã abre
   por cima do Perfil (diálogo modal), que continua a ter o seu h1; o diálogo tem o nome por ele. */
export default function PfsScreenV2({ title, ariaLabel, backLabel = 'Voltar', onBack, testId, z = 80, children, after }) {
  // Quem tinha o foco antes de o ecrã abrir: lido no 1.º render, antes de qualquer autoFocus de dentro.
  const [back] = useState(() => (typeof document !== 'undefined' ? document.activeElement : null));
  const screenRef = useRef(null);
  const backRef = useRef(null);
  const titleId = useId();
  useEffect(() => {
    if (!screenRef.current?.contains(document.activeElement)) backRef.current?.focus({ preventScroll: true });
    return () => {
      if (back && back !== document.body && document.contains(back)) back.focus?.({ preventScroll: true });
    };
  }, [back]);
  const conteudo = (
    <div
      ref={screenRef}
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel || undefined}
      aria-labelledby={ariaLabel ? undefined : titleId}
      data-testid={testId}
      className="v2-pfs-screen fade-in"
      style={{ zIndex: z }}
    >
      <div className="v2-pfs-body">
        <ScreenTitleV2 title={title} onBack={onBack} backLabel={backLabel} backRef={backRef} level={2} titleId={titleId} />
        {children}
      </div>
      {after}
    </div>
  );
  return typeof document !== 'undefined' ? createPortal(conteudo, document.body) : conteudo;
}
