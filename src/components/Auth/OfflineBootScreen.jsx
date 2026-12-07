import React from 'react';
import LogoLoader from '../shared/LogoLoader';
import '../../styles/v2-components.css';
import '../../styles/v2-arranque.css';

/* Sem rede no arranque, com a sessão guardada (2026-11-09, a Patty): nunca o login. O logo, a
   frase, e a app volta a tentar sozinha quando a rede voltar (evento online e de 15 em 15 s), ou
   já, no botão. utils/authNetwork.js explica a causa. Saiu de App.jsx no lote 2 da migração v2;
   os estilos estão em v2-arranque.css (.v2-arr-off*). */
export default function OfflineBootScreen({ onRetry, retrying = false, reason = 'network' }) {
  const server = reason === 'server';
  // «slow»: o arranque passou do prazo à espera da sessão (a rede respondia, mas não a tempo).
  const slow = reason === 'slow';
  return (
    <div className="v2-arr v2-arr-off" data-testid="boot-offline" data-reason={reason}>
      <LogoLoader size={96} label={null} still />
      <div className="v2-arr-off-text">
        <p role="status" aria-live="polite" className="v2-arr-off-t">
          {retrying ? 'A ligar…' : server ? 'O servidor não está a responder' : slow ? 'A ligação está lenta' : 'Sem ligação à internet'}
        </p>
        <p className="v2-arr-off-d">
          {server
            ? 'A tua sessão está guardada. Tenta daqui a pouco. Eu também volto a tentar.'
            : slow
              ? 'A tua sessão está guardada. Continuo a tentar e entro assim que a rede responder.'
              : 'A tua sessão está guardada. Entro assim que a rede voltar.'}
        </p>
      </div>
      <button type="button" className="v2-btn is-quiet" onClick={onRetry} disabled={retrying}>
        {retrying ? 'A tentar…' : 'Tentar agora'}
      </button>
    </div>
  );
}
