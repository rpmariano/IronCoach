import React from 'react';
import { Check } from 'lucide-react';
import '../../../styles/v2-partilhadas.css';
import '../../../styles/v2-registo-partilhado.css';

/* Um passo do registo (solução B do canvas "Registo — contraste e
   hierarquia", 2026-10-20): cada grupo de campos é o seu próprio cartão, com
   o número do passo, o título e, se for o caso, "opcional". O que separa os
   blocos é o cartão e o espaço, não uma linha.

   · `step`: o número que aparece no círculo (omitir = sem círculo);
   · `done`: o círculo vira visto verde — o passo tem o que precisa;
   · `optional`: a etiqueta "opcional" e o cartão um degrau mais apagado;
   · `aside`: o que mais vai à direita do título (um botão, uma contagem).
   O bloco onde se está a escrever acende-se sozinho (CSS :focus-within). */
export default function RegistrationSection({ step, title, done = false, optional = false, aside = null, className = '', children, ...rest }) {
  return (
    <section className={`reg-section ${optional ? 'reg-section--quiet' : ''} flex flex-col gap-3.5 ${className}`.trim()} {...rest}>
      <div className="flex items-center gap-2.5">
        {step != null && (done ? (
          <span className="v2-regsh-step is-done" role="img" aria-label={`Passo ${step}, preenchido`}>
            <Check size={14} strokeWidth={3} aria-hidden="true" />
          </span>
        ) : (
          <span className="v2-regsh-step v2-num" aria-hidden="true">
            {step}
          </span>
        ))}
        <h3 className="flex-1 min-w-0 m-0 text-base font-bold text-[var(--text-1)]">{title}</h3>
        {aside}
        {optional && (
          <span className="v2-sh-optional">opcional</span>
        )}
      </div>
      {children}
    </section>
  );
}
