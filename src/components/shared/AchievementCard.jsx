import React from 'react';
import { Lock } from 'lucide-react';
import { formatDatePTShort } from '../../utils/racePlanEngine';
import '../../styles/v2-momentos.css';

/* O cartão de uma conquista (specs/gamificacao-provas.md, canvas "Palmarés
   da IronCoach"). O mesmo cartão no hub da prova, no Palmarés do Perfil e no
   momento do desbloqueio — se fossem três desenhos, a mesma conquista lia-se
   de três maneiras.

   Desbloqueada: ícone redondo de 44px na cor do significado (âmbar a prova,
   verde o objetivo, ciano o recorde), nome, o que aconteceu e a data.
   Bloqueada: neutra e com cadeado, com a frase do que falta — nunca uma
   repreensão, só o caminho ("Precisa de duas provas na mesma distância").

   Sem emojis e sem pontos de exclamação: a conquista é o número, não o
   entusiasmo à volta dele.

   Design v2 (lote 2, 2026-12-07): a conquista é uma linha plana (sem a caixa de vidro, que ficava
   um cartão dentro do painel de quem a mostra), a data em Barlow, a pílula com raio 8 e o rótulo
   em frase. A cor do significado fica só no glifo (e na tinta do ícone desbloqueado). */

const TAP = 44;

export function AchievementIcon({ achievement, size = TAP }) {
  const { unlocked, tone, Icon } = achievement;
  const glyph = size >= 40 ? 20 : Math.max(12, Math.round(size * 0.45));
  return (
    <span
      aria-hidden="true"
      className="v2-mom-ico"
      style={{
        width: size,
        height: size,
        ...(unlocked ? {
          background: `var(--tint-${tone}-bg)`,
          borderColor: `var(--tint-${tone}-bd)`,
          color: `var(--${tone})`,
        } : null),
      }}
    >
      {unlocked ? <Icon size={glyph} /> : <Lock size={glyph} />}
    </span>
  );
}

export default function AchievementCard({ achievement, showDate = true, style }) {
  if (!achievement) return null;
  const { key, name, detail, date, unlocked } = achievement;
  return (
    <div
      data-testid={`achievement-card-${key}`}
      data-unlocked={unlocked ? 'true' : 'false'}
      className={`v2-mom-ach ${unlocked ? '' : 'is-locked'}`}
      style={style}
    >
      <AchievementIcon achievement={achievement} />
      <div className="v2-mom-ach-txt">
        <div className="v2-mom-ach-t">{name}</div>
        {detail && <div className="v2-mom-ach-d">{detail}</div>}
        {showDate && unlocked && date && (
          <div className="v2-mom-ach-date">{formatDatePTShort(date)}</div>
        )}
      </div>
    </div>
  );
}
