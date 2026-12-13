import React from 'react';
import { Check } from 'lucide-react';
import { useAppStore } from '../../store';
import { weekDoneLine, weekDoneMomentKey, wasWeekCelebrated, markWeekCelebrated } from './weekDone';
import useMomentOnce from '../../utils/useMomentOnce';
import '../../styles/v2-inicio-pecas.css';

// O nome do dia para o leitor de ecrã: a letra («S») não diz se é segunda, sexta ou sábado.
const DIAS_LONGOS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const diaLongo = (iso) => DIAS_LONGOS[new Date(`${iso}T00:00:00Z`).getUTCDay()];

/* A semana cumprida (weekDone.js), por cima de "O que faço hoje": a frase
   dela e os sete dias da semana do plano, com os treinos feitos marcados.

   Na primeira vez que o atleta a vê, é o momento: ela respira e os dias
   enchem-se um a um, da segunda ao domingo da semana do plano. Depois fica
   só lá, parada, até a semana acabar — é um estado, não uma notificação, e
   CAROL.md pede uma frase, não uma festa por cada visita à Home. */
export default function WeekDoneRibbon({ done }) {
  const userId = useAppStore((s) => s.session?.user?.id || s.profile?.id);
  const logImpression = useAppStore((s) => s.logImpression);
  const impressionShown = useAppStore((s) => s.impressionShown);
  // A chave deste momento em coach_impressions (kind 'moment', ação 5.1):
  // sem título, porque o servidor já tem os treinos; serve para o outro
  // telemóvel saber que esta semana já foi celebrada — e, na leitura, para
  // este saber se foi o outro que a celebrou primeiro.
  const momentKey = weekDoneMomentKey(done.weekStart);
  // Só quando se vê: nunca por baixo das boas-vindas (utils/useMomentOnce).
  const celebrate = useMomentOnce(
    true,
    () => wasWeekCelebrated(userId, done.weekStart, impressionShown),
    () => {
      markWeekCelebrated(userId, done.weekStart);
      logImpression({ kind: 'moment', key: momentKey, title: null });
    },
  );

  const line = weekDoneLine(done);
  // Em v2 (lote 2, 2026-12-07): um painel plano com o ponto verde e a frase, e os sete dias por
  // baixo; o «hoje» com um contorno em vez da sombra (v2-inicio-pecas.css). O momento é o mesmo.
  return (
    <div data-testid="week-done" data-celebrate={celebrate ? 'true' : undefined} className="v2-inp-week">
      <p className={`v2-inp-week-line${celebrate ? ' week-done-line' : ''}`}>
        <i className="v2-dot" aria-hidden="true" />
        <span className="min-w-0">{line}</span>
      </p>
      <ol aria-label={`Os sete dias da semana ${done.week}`} className="v2-inp-week-days">
        {done.days.map((d, i) => (
          <li key={d.dateISO} aria-label={`${diaLongo(d.dateISO)}${d.isToday ? ', hoje' : ''}: ${d.state === 'done' ? 'treino feito' : 'descanso'}`}>
            <span
              aria-hidden="true"
              className={`v2-inp-week-dot${d.state === 'done' ? ' is-done' : ''}${d.isToday ? ' is-today' : ''}${celebrate && d.state === 'done' ? ' week-done-dot' : ''}`}
              style={celebrate ? { animationDelay: `${250 + i * 90}ms` } : undefined}
            >
              {d.state === 'done' && <Check size={12} strokeWidth={3.2} />}
            </span>
            <span aria-hidden="true" className={`v2-inp-week-d${d.isToday ? ' is-today' : ''}`}>{d.initial}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
