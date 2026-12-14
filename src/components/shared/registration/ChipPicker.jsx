import React, { useState } from 'react';
import Chip from '../Chip';
import '../../../styles/v2-registo-partilhado.css';

const VISIBLE_BY_DEFAULT = 6;

/* Um grupo de chips de escolha múltipla, com "+N mais" quando a lista é
   longa. Mostra sempre os escolhidos, mesmo os que não estão na lista (texto
   livre vindo da Carol ou de um registo antigo). Extraído de
   Gym/GymRegistration.jsx (registo unificado, F1-pré) para os outros
   módulos o poderem usar. */
export default function ChipPicker({ id, label, hint, options, selected, onToggle, variant = 'gym', labelOf = (c) => c }) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? options : options.filter((c, i) => i < VISIBLE_BY_DEFAULT || selected.includes(c));
  const hiddenCount = options.length - visible.length;
  return (
    <div className="mb-4">
      <p id={`${id}-label`} className="v2-regsh-lbl">{label}</p>
      <div
        role="group"
        aria-labelledby={`${id}-label`}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className="flex flex-wrap gap-1.5 mb-2"
      >
        {visible.map(c => (
          <Chip key={c} active={selected.includes(c)} aria-pressed={selected.includes(c)} variant={variant} onClick={() => onToggle(c)} type="button">
            {labelOf(c)}
          </Chip>
        ))}
        {hiddenCount > 0 && !expanded && (
          <button
            onClick={() => setExpanded(true)}
            type="button"
            className="v2-regsh-more"
          >
            +{hiddenCount} mais
          </button>
        )}
        {expanded && options.length > VISIBLE_BY_DEFAULT && (
          <button
            onClick={() => setExpanded(false)}
            type="button"
            className="v2-regsh-more"
          >
            Mostrar menos
          </button>
        )}
        {selected.filter(c => !options.includes(c)).map(c => (
          <Chip key={c} active aria-pressed variant={variant} onClick={() => onToggle(c)} type="button">
            {labelOf(c)}
          </Chip>
        ))}
      </div>
      {hint && <p id={`${id}-hint`} className="v2-regsh-hint -mt-1">{hint}</p>}
    </div>
  );
}
