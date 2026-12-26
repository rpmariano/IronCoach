import { useAppStore } from '../store';

/* As ações da Carol sobre uma prova, cada uma pelo seu destino (revisão de 6e74f7a2: no dia da
   prova, antes da partida, «Abrir o plano da prova» abria só o hub). As mesmas formas de
   raceDayVoice.js e carolCardLines.js:
   · `registar`: o registo da prova (openRaceRun);
   · kind 'openRacePlan': o hub, já no plano dos ritmos;
   · kind 'openRaceGoal': os Detalhes da prova, onde se marca o objetivo;
   · kind 'openRaceTime': os Detalhes, com «Mais dados» aberto e o foco na hora de partida;
   · kind 'openRaceDistance': os Detalhes, com o foco na distância (21.ª crítica, n.º 29);
   · o resto ('openRace', ou sem kind): o hub. */

/** O foco do hub de cada kind (RunAgenda lê-o em `raceHubFocus` e limpa-o). */
export const RACE_HUB_FOCUS = { openRacePlan: 'plano', openRaceGoal: 'objetivo', openRaceTime: 'hora', openRaceDistance: 'distancia' };

/** Corre a ação. `onOpenRace(id)`: quem abre o hub (sem ele, o store). */
export function runRaceAction(action, { onOpenRace = null } = {}) {
  if (!action?.raceId) return;
  const st = useAppStore.getState();
  if (action.registar) { st.openRaceRun(action.raceId); return; }
  const focus = RACE_HUB_FOCUS[action.kind] || null;
  st.setRaceHubFocus?.(focus ? { raceId: action.raceId, focus } : null);
  (onOpenRace || st.setEditingRaceId)(action.raceId);
}
