import { useMemo } from 'react';
import { useAppStore } from '../../store';
import { goalsResolver } from '../../utils/goalHistory';
import { freshSlices, silencesNow } from '../../utils/insightState';

/* Os «Percebi» da energia e da carga, contados até hoje (utils/insightFamilies.js), para o botão da Carol e para o
   banner da Evolução · Geral lerem o mesmo. `active`: os avisos que se aplicam agora (detectCoachInsights). */
export default function useInsightSilences(data, active, profile, today) {
  const insightSilences = useAppStore((s) => s.insightSilences);
  const sliceDays = useAppStore((s) => s.sliceDays);
  const failedSlices = useAppStore((s) => s.failedSlices);
  const goalHistory = useAppStore((s) => s.goalHistory);
  return useMemo(() => silencesNow(data, active.map((i) => i.id), insightSilences, {
    loaded: freshSlices(sliceDays, failedSlices, today), today, goalsFor: goalsResolver(goalHistory, profile, today),
  }), [data, active, insightSilences, sliceDays, failedSlices, goalHistory, profile, today]);
}
