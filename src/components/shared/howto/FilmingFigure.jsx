import React from 'react';

/* Onde se põe o telemóvel, sem texto: a pessoa vista de frente e o telemóvel ao lado dela, apoiado e à altura da anca,
   a apanhá-la da cabeça aos pés; dentro do ecrã dele, a pessoa de perfil, inteira. A frase vem por baixo. */
export default function FilmingFigure() {
  return (
    <svg className="v2-tec-fig" viewBox="0 0 340 190" role="img" aria-label="Filma de lado, com o corpo inteiro.">
      <path className="is-view" d="M124 96 296 14v154Z" />
      <path className="is-floor" d="M14 168h312" />
      {/* O telemóvel, com a pessoa de perfil no ecrã */}
      <path className="is-stand" d="M58 168v-14h44v14" />
      <rect className="is-phone" x="42" y="34" width="76" height="120" rx="9" />
      <g className="is-body">
        <circle cx="80" cy="52" r="6.5" />
        <path d="M80 63v36l1 22-1 21h8M80 68l-1 17 15-5" />
      </g>
      {/* A pessoa, de frente: o telemóvel fica ao lado dela */}
      <g className="is-body is-big">
        <circle cx="262" cy="33" r="11" />
        <path d="M244 56h36M262 56v52M249 108h26M249 108 247 164M275 108 277 164M244 56 238 84 240 108M280 56 286 84 284 108" />
      </g>
    </svg>
  );
}
