import React from 'react';
import { CalendarCheck } from 'lucide-react';
import { v2Accent } from './v2Accent';
import '../../../styles/v2-components.css';
import '../../../styles/v2-registo-partilhado.css';

/* "Do plano" — o treino que a Carol marcou para este dia, no topo do registo
   (registo unificado, F3 — specs/plano-registo-plano-coach.md §3):
     · 0 itens pendentes → não se mostra nada (quem usa não o renderiza);
     · 1 → "Usar o plano" ou "Treino livre";
     · vários → escolhe-se qual;
   Escolhido o plano, fica uma linha com "Mudar"; mudar a data desfaz a escolha. "Treino livre" deixa os
   campos vazios — e, ao gravar, o treino do dia é riscado na mesma, como
   automático. Só apresentação: quem o usa decide o que cada escolha faz.
   `labels` troca os textos (a Refeição fala de sugestões, não de treinos);
   sem ele, ficam os do treino. */
const TRAINING_LABELS = {
  region: 'Treino do plano',
  single: (day) => `Tens este treino marcado para ${day}.`,
  multi: (day) => `Tens estes treinos marcados para ${day}. Qual vais registar?`,
  use: 'Usar o plano',
  free: 'Treino livre',
  chosen: 'A usar o plano',
  freeMode: (day, countsAs) => `Treino livre: conto-o como o treino do plano ${day === 'hoje' ? 'de hoje' : `de ${day}`}${countsAs ? ` («${countsAs}»)` : ''}.`,
};

/* v2 (lote 3): sem caixa (vive dentro de um passo, que já é o painel): a barra da cor do módulo à
   esquerda, o texto nas tintas do v2 e os botões discretos com o filete. */
export default function PlanPrefillBanner({ items, describe, chosenId, onUse, onFree, onChange, mode = null, dayLabel = 'hoje', freeCountsAs = null, accent = 'var(--gym)', labels = null }) {
  const L = { ...TRAINING_LABELS, ...(labels || {}) };
  const chosen = chosenId ? items.find(i => i.id === chosenId) || null : null;
  const change = onChange ? (
    <button type="button" onClick={onChange} className="v2-act">Mudar</button>
  ) : null;

  return (
    <div className="v2-regsh-plan mb-4" style={{ '--v2-regsh-acc': v2Accent(accent) }} role="region" aria-label={L.region}>
      <i aria-hidden="true" />
      <div className="min-w-0">
        <p className="v2-regsh-plan-h">
          <CalendarCheck size={16} aria-hidden="true" /> Do plano
        </p>

        {chosen ? (
          <div className="v2-regsh-plan-row">
            <p className="v2-regsh-plan-t">{L.chosen}: {describe(chosen)}</p>
            {change}
          </div>
        ) : mode === 'livre' ? (
          <div className="v2-regsh-plan-row">
            <p className="v2-regsh-plan-t">{L.freeMode(dayLabel, freeCountsAs)}</p>
            {change}
          </div>
        ) : (
          <>
            <p className="v2-regsh-plan-t">
              {items.length === 1 ? L.single(dayLabel) : L.multi(dayLabel)}
            </p>
            <ul className="v2-regsh-plan-list">
              {items.map(item => (
                <li key={item.id}>
                  <span className="v2-regsh-plan-it">{describe(item)}</span>
                  <button type="button" onClick={() => onUse(item)} aria-label={`${L.use}: ${describe(item)}`} className="v2-regsh-plan-btn">
                    {L.use}
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" onClick={onFree} className="v2-regsh-plan-btn is-wide">
              {L.free}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
