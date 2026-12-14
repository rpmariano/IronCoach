import React from 'react';
import { Check } from 'lucide-react';
import '../../styles/v2-day-legend.css';

/* Uma só legenda dos estados do dia (13.ª crítica, P2): a faixa do Início e o Calendário usam os mesmos
   sinais. Antes, o ponto cheio era «no plano» num e «feito» no outro. O estado lê-se pela forma, sem
   depender da cor: o visto é feito, o anel é por registar, o ponto cheio é no plano, e o losango oco é a
   prova por correr (corrida, o losango leva o visto). O leitor de ecrã já o ouve em cada dia. */
export default function DayStateLegend({ testId }) {
  return (
    <p className="v2-day-legend" aria-hidden="true" data-testid={testId}>
      <span><i className="is-done"><Check size={8} strokeWidth={4} /></i>feito</span>
      <span><i className="is-open" />por registar</span>
      <span><i className="is-plan" />no plano</span>
      <span><i className="is-race" />prova por correr</span>
    </p>
  );
}
