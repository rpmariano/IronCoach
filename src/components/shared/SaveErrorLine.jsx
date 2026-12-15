import React, { useRef } from 'react';
import { RefreshCw } from 'lucide-react';

/* #116 (2026-11-07): a linha de erro dos registos (errorMsg), agora com «Tentar de novo» quando o
   erro é de uma gravação que falhou. Repetir não duplica: a gravação nova leva sempre o mesmo
   client_request_id, e uma edição volta a escrever o mesmo registo. Sem `onRetry`, é a linha de
   sempre (as validações do formulário).
   `summary`: com vários campos por corrigir, quais são («Faltam tempo e distância.», utils/fieldsSummary.js),
   no lugar da frase do primeiro, que fica no campo. `quiet`: o foco vai ao campo, que lê a frase; aqui só se
   anuncia o resumo (12.ª crítica: o primeiro erro ouvia-se duas vezes). */
export default function SaveErrorLine({ message, onRetry = null, retrying = false, center = true, className = 'mt-3', id = undefined, summary = null, quiet = false }) {
  /* O «Faltam…» anuncia-se ao guardar, e não a cada campo corrigido (18.ª crítica, P2): o texto à vista
     segue o formulário, mas a região viva só a frase do momento em que se guardou. */
  const said = useRef({ message: null, text: null });
  if (said.current.message !== message) said.current = { message, text: summary || message };
  if (!message) return null;
  const live = (summary || message) === said.current.text;
  return (
    <div className={`${className} ${center ? 'text-center' : ''}`} data-testid="save-error-line">
      <p id={id} role={(quiet && !summary) || !live ? undefined : 'alert'} data-testid="save-error-text" className="text-[13px] font-medium" style={{ color: 'var(--danger)' }}>
        {summary || message}
      </p>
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
