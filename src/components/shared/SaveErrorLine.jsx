import React from 'react';
import { RefreshCw } from 'lucide-react';

/* #116 (2026-11-07): a linha de erro dos registos (errorMsg), agora com «Tentar de novo» quando o
   erro é de uma gravação que falhou. Repetir não duplica: a gravação nova leva sempre o mesmo
   client_request_id, e uma edição volta a escrever o mesmo registo. Sem `onRetry`, é a linha de
   sempre (as validações do formulário). */
export default function SaveErrorLine({ message, onRetry = null, retrying = false, center = true, className = 'mt-3', id = undefined }) {
  if (!message) return null;
  return (
    <div className={`${className} ${center ? 'text-center' : ''}`} data-testid="save-error-line">
      <p id={id} role="alert" className="text-[13px] font-medium" style={{ color: 'var(--danger)' }}>{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          disabled={retrying}
          className="v2-btn is-quiet is-sm is-auto is-ic mt-2"
        >
          <RefreshCw size={14} /> Tentar de novo
        </button>
      )}
    </div>
  );
}
