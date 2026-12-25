import { describe, it, expect, beforeEach } from 'vitest';
import { raceMoment, raceRegisterable, raceDoneToday } from './raceDayPhase';
import { runRaceAction } from './raceActions';
import { useAppStore } from '../store';

/* 20.ª crítica, P1 9: a prova de hoje sem hora de partida nunca se dá por passada no próprio dia (contava-se
   uma partida às 9:00); no dia seguinte, está por registar. raceDayPhase é a régua de todos. */
const at = (iso) => new Date(`${iso}+01:00`);
const semHora = { id: 'r1', name: 'Corrida do Tejo', date: '2026-12-20', distance_km: 10, start_time: null, status: 'agendada' };

describe('a prova de hoje sem hora', () => {
  it('no próprio dia: antes da partida, e registável; no dia seguinte, por registar', () => {
    for (const h of ['08:00', '10:45', '16:00', '23:50']) {
      expect(raceMoment(semHora, { agora: at(`2026-12-20T${h}:00`) }), h).toBe('antes');
      expect(raceRegisterable(semHora, { agora: at(`2026-12-20T${h}:00`) })).toBe(true);
      expect(raceDoneToday(semHora, [], at(`2026-12-20T${h}:00`))).toBe(false);
    }
    expect(raceMoment(semHora, { agora: at('2026-12-21T09:00:00') })).toBe('porRegistar');
    // O caminho contrário: com hora, depois da meta prevista, já está por registar.
    expect(raceMoment({ ...semHora, start_time: '09:00' }, { agora: at('2026-12-20T16:00:00') })).toBe('porRegistar');
  });
});

describe('«Marcar a hora»', () => {
  beforeEach(() => useAppStore.setState({ raceHubFocus: null, editingRaceId: null }));
  it('abre a prova com o foco na hora de partida', () => {
    runRaceAction({ kind: 'openRaceTime', label: 'Marcar a hora', raceId: 'r1' });
    expect(useAppStore.getState().raceHubFocus).toEqual({ raceId: 'r1', focus: 'hora' });
  });
});
