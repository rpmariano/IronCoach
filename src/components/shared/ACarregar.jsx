import React from 'react';
import { useAppStore, sliceReady } from '../../store';

/* 21.ª crítica, n.º 1 e 12 (padrão A): enquanto os dados de um ecrã não chegam, os ecrãs diziam «vazio» e
   convidavam a registar. Até a fatia estar lida, este bloco: ocupado, sem convites nem frases de vazio. A demo e o
   fim do carregamento (dataPending desligado) contam como lidos (sliceReady), por isso a conta nova vê os vazios
   certos logo que o carregamento acaba. */
export function useSlicesReady(slices) {
  return useAppStore((s) => sliceReady(s, slices));
}

export default function ACarregar({ className = 'v2-panel v2-empty', testId = 'a-carregar', style }) {
  return (
    <div className={className} role="status" aria-busy="true" data-testid={testId} style={style}>
      <span>A carregar…</span>
    </div>
  );
}
