import React from 'react';
import { useAppStore } from '../../store';
import { weekDoneLine, weekDoneMomentKey, wasWeekCelebrated, markWeekCelebrated } from './weekDone';
import useMomentOnce from '../../utils/useMomentOnce';
import '../../styles/v2-inicio-pecas.css';

/* A semana cumprida (weekDone.js), por cima de "O que faço hoje": a frase
   dela, sozinha: os sete dias estão logo acima, na faixa da semana, e
   repetiam-se aqui (11.ª crítica, P3).

   Na primeira vez que o atleta a vê, é o momento: ela respira. Depois fica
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
  // Um painel plano com o ponto verde e a frase (v2-inicio-pecas.css).
  return (
    <div data-testid="week-done" data-celebrate={celebrate ? 'true' : undefined} className="v2-inp-week">
      <p className={`v2-inp-week-line${celebrate ? ' week-done-line' : ''}`}>
        <i className="v2-dot" aria-hidden="true" />
        <span className="min-w-0">{line}</span>
      </p>
    </div>
  );
}
