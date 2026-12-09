import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useAppStore } from '../store';
import { runRaceAction } from './raceActions';

/* Revisão de 6e74f7a2: as ações da Carol sobre a prova, cada uma pelo seu destino. */

describe('setRaceHubFocus', () => {
  // Revisão de d2a09171: só o foco, sem a prova, perdia-se sem sinal.
  it('recebe { raceId, focus }; a forma antiga dá aviso e fica null', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    useAppStore.getState().setRaceHubFocus({ raceId: 'r', focus: 'plano' });
    expect(useAppStore.getState().raceHubFocus).toEqual({ raceId: 'r', focus: 'plano' });
    useAppStore.getState().setRaceHubFocus('plano');
    expect(useAppStore.getState().raceHubFocus).toBeNull();
    expect(warn).toHaveBeenCalled();
    warn.mockClear();
    useAppStore.getState().setRaceHubFocus(null);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('runRaceAction', () => {
  let openRaceRun;
  beforeEach(() => {
    openRaceRun = vi.fn();
    useAppStore.setState({ openRaceRun, raceHubFocus: null });
  });

  it('«Registar a prova» abre o registo', () => {
    const onOpenRace = vi.fn();
    runRaceAction({ label: 'Registar a prova', raceId: 'r', registar: true }, { onOpenRace });
    expect(openRaceRun).toHaveBeenCalledWith('r');
    expect(onOpenRace).not.toHaveBeenCalled();
  });

  it('«Abrir o plano da prova» abre o hub já no plano dos ritmos', () => {
    const onOpenRace = vi.fn();
    runRaceAction({ kind: 'openRacePlan', label: 'Abrir o plano da prova', raceId: 'r' }, { onOpenRace });
    expect(onOpenRace).toHaveBeenCalledWith('r');
    expect(useAppStore.getState().raceHubFocus).toEqual({ raceId: 'r', focus: 'plano' });
  });

  it('«Marcar o objetivo na prova» abre os Detalhes', () => {
    runRaceAction({ kind: 'openRaceGoal', label: 'Marcar o objetivo na prova', raceId: 'r' }, { onOpenRace: vi.fn() });
    expect(useAppStore.getState().raceHubFocus).toEqual({ raceId: 'r', focus: 'objetivo' });
  });

  it('«Abrir a prova» abre o hub sem foco', () => {
    useAppStore.setState({ raceHubFocus: { raceId: 'r', focus: 'plano' } });
    const onOpenRace = vi.fn();
    runRaceAction({ kind: 'openRace', label: 'Abrir a prova', raceId: 'r' }, { onOpenRace });
    expect(onOpenRace).toHaveBeenCalledWith('r');
    expect(useAppStore.getState().raceHubFocus).toBeNull();
  });
});
