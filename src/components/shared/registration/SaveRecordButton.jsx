import React, { createContext, useContext } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';

/** O botão final, o mesmo nos quatro registos (11.ª crítica, P2): o verbo é sempre guardar, e a análise
    que se segue diz-se por cima. Antes era «Guardar corrida» num lado e «Analisar treino» nos outros.
    `retry`: a análise falhou; o botão repete-a e chama-se «Tentar de novo», sem um segundo ao lado. */
export const ANALYSIS_NOTE = 'A análise vem logo a seguir.';

/** Há um erro na barra: a nota da análise cala-se, senão prometia o que não vai acontecer (12.ª crítica).
    Também com o botão inativo: antes de haver dados não há análise a seguir (13.ª crítica). */
export const BarErrorContext = createContext(false);

export default function SaveRecordButton({ id, label, onClick, disabled = false, busy = false, retry = false, note = true, 'data-testid': testId, 'aria-describedby': describedBy }) {
  const barError = useContext(BarErrorContext);
  const again = retry || label === 'Tentar de novo';
  return (
    <div className="w-full flex flex-col gap-1.5">
      {note && !busy && !disabled && !again && !barError && (
        <p id="reg-analysis-note" data-testid="reg-analysis-note" className="text-[13px] leading-snug text-center text-[var(--text-2)]">{ANALYSIS_NOTE}</p>
      )}
      <button
        id={id}
        type="button"
        className="v2-btn is-ic mt-0!"
        data-testid={testId}
        onClick={onClick}
        disabled={disabled || busy}
        aria-busy={busy || undefined}
        aria-describedby={describedBy}
      >
        {busy && <Loader2 size={18} className="animate-spin" aria-hidden="true" />}
        {!busy && again && <RefreshCw size={16} aria-hidden="true" />}
        {busy ? 'A guardar…' : again ? 'Tentar de novo' : label}
      </button>
    </div>
  );
}
