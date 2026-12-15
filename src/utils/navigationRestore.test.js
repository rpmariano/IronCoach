import { describe, it, expect, vi } from 'vitest';
import { create } from 'zustand';
import { isScreenOpen, startNavigationPersistence, readRecentNavigation, applyNavigation, clearNavigation, dropMissingScreen, shouldRestoreNavigation, RESTORE_WINDOW_MS } from './navigationRestore';

// Relatado 2026-09-24: sair para outra app a meio de um registo e voltar
// deixava a app no Início — o Android matava-a e o ecrã perdia-se.
function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
}
function makeStore(extra = {}) {
  return create((set) => ({
    activeTab: 'home', openCreationMode: null, editingRaceId: null, editingRunId: null, onboardingOpen: false, navGuard: null,
    planItemPrefill: null, runRacePrefill: null, racePrefill: null, recordSaved: false, runs: [], raceEvents: [],
    setActiveTab: (tab) => { set({ activeTab: tab }); return true; },
    ...extra,
  }));
}
function fakeDoc() {
  const listeners = {};
  return {
    visibilityState: 'visible',
    addEventListener: (e, f) => { listeners[e] = f; },
    removeEventListener: () => {},
    hide() { this.visibilityState = 'hidden'; listeners.visibilitychange?.(); },
  };
}

describe('isScreenOpen', () => {
  it('um registo, uma edição, o arranque ou um formulário por gravar contam', () => {
    expect(isScreenOpen({ openCreationMode: 'meal' })).toBe(true);
    expect(isScreenOpen({ editingRaceId: 'r1' })).toBe(true);
    expect(isScreenOpen({ onboardingOpen: true })).toBe(true);
    expect(isScreenOpen({ navGuard: () => true })).toBe(true);
    expect(isScreenOpen({ activeTab: 'coach' })).toBe(false);
  });
});

describe('guardar e repor o ecrã onde se estava', () => {
  it('abrir um registo guarda-o com o prefill que ele leu ao abrir; sair da app atualiza a hora', () => {
    const storage = memoryStorage();
    let t = 1000;
    const store = makeStore();
    const doc = fakeDoc();
    startNavigationPersistence(store, { storage, now: () => t, doc, win: null });
    store.setState({ activeTab: 'corrida', planItemPrefill: { id: 'p1', kind: 'corrida' } });
    store.setState({ openCreationMode: 'run' });
    // O registo consome o prefill ao montar — o guardado não o perde.
    store.setState({ planItemPrefill: null });
    t = 5000;
    doc.hide();
    const saved = readRecentNavigation({ storage, now: () => 6000 });
    expect(saved.activeTab).toBe('corrida');
    expect(saved.screen).toEqual({ openCreationMode: 'run', editingRaceId: null, editingRunId: null, planItemPrefill: { id: 'p1', kind: 'corrida' } });
    expect(saved.savedAt).toBe(5000);
  });

  it('fechar o registo esquece-o (continua o separador)', () => {
    const storage = memoryStorage();
    const store = makeStore();
    startNavigationPersistence(store, { storage, now: () => 1, doc: fakeDoc(), win: null });
    store.setState({ openCreationMode: 'meal' });
    store.setState({ openCreationMode: null });
    expect(readRecentNavigation({ storage, now: () => 2 }).screen).toBeNull();
  });

  it('passada a janela, não repõe nada', () => {
    const storage = memoryStorage();
    const store = makeStore();
    startNavigationPersistence(store, { storage, now: () => 0, doc: fakeDoc(), win: null });
    store.setState({ openCreationMode: 'meal' });
    expect(readRecentNavigation({ storage, now: () => RESTORE_WINDOW_MS + 1 })).toBeNull();
    expect(readRecentNavigation({ storage, now: () => RESTORE_WINDOW_MS })).not.toBeNull();
  });

  it('repor: o separador, os prefills e o ecrã, por esta ordem', () => {
    const store = makeStore();
    const setActiveTab = vi.spyOn(store.getState(), 'setActiveTab');
    applyNavigation(store, { activeTab: 'corrida', screen: { openCreationMode: 'run', editingRaceId: null, editingRunId: 'run-1', runRacePrefill: { raceId: 'race-1' } } });
    const s = store.getState();
    expect(setActiveTab).toHaveBeenCalledWith('corrida');
    expect(s.openCreationMode).toBe('run');
    expect(s.editingRunId).toBe('run-1');
    expect(s.runRacePrefill).toEqual({ raceId: 'race-1' });
  });

  it('terminar a sessão esquece o ecrã guardado', () => {
    const storage = memoryStorage();
    const store = makeStore();
    startNavigationPersistence(store, { storage, now: () => 1, doc: fakeDoc(), win: null });
    store.setState({ openCreationMode: 'meal' });
    clearNavigation(storage);
    expect(readRecentNavigation({ storage, now: () => 2 })).toBeNull();
  });
});

describe('o que não se repõe (revisão pré-deploy de 5ce5f31)', () => {
  it('um registo já gravado, com a confirmação à vista, conta como fechado', () => {
    const storage = memoryStorage();
    const store = makeStore();
    startNavigationPersistence(store, { storage, now: () => 1, doc: fakeDoc(), win: null });
    store.setState({ openCreationMode: 'meal' });
    expect(readRecentNavigation({ storage, now: () => 2 }).screen).not.toBeNull();
    store.setState({ recordSaved: true });
    expect(readRecentNavigation({ storage, now: () => 3 }).screen).toBeNull();
  });

  it('a corrida em edição só conta dentro do registo de corrida', () => {
    const storage = memoryStorage();
    const store = makeStore();
    startNavigationPersistence(store, { storage, now: () => 1, doc: fakeDoc(), win: null });
    store.setState({ openCreationMode: 'meal', editingRunId: 'run-1' });
    expect(readRecentNavigation({ storage, now: () => 2 }).screen.editingRunId).toBeNull();
    expect(isScreenOpen({ editingRunId: 'run-1' })).toBe(false);
  });

  it('uma corrida ou prova que já não existe (ou não carregou) fecha o ecrã reposto', () => {
    const store = makeStore({ openCreationMode: 'run', editingRunId: 'run-apagada', runs: [{ id: 'run-1' }] });
    dropMissingScreen(store);
    expect(store.getState().openCreationMode).toBeNull();
    const race = makeStore({ openCreationMode: 'race', editingRaceId: 'prova-apagada', raceEvents: [] });
    dropMissingScreen(race);
    expect(race.getState().editingRaceId).toBeNull();
    const ok = makeStore({ openCreationMode: 'run', editingRunId: 'run-1', runs: [{ id: 'run-1' }] });
    dropMissingScreen(ok);
    expect(ok.getState().openCreationMode).toBe('run');
  });

  it('as bancadas de teste não se repõem', () => {
    const store = makeStore();
    applyNavigation(store, { activeTab: 'design-system', screen: null });
    expect(store.getState().activeTab).toBe('home');
  });
});

describe('shouldRestoreNavigation — quando manda o URL (revisão pré-deploy de 79c0bf9)', () => {
  const comEcra = { activeTab: 'corrida', screen: { openCreationMode: 'run' } };
  const semEcra = { activeTab: 'corrida', screen: null };
  it('sem nada guardado, ou com uma notificação acabada de tocar, não', () => {
    expect(shouldRestoreNavigation({ saved: null })).toBe(false);
    expect(shouldRestoreNavigation({ tabParam: 'coach', carolParam: 'k1', saved: comEcra })).toBe(false);
  });
  it('uma bancada pedida por URL, não', () => {
    expect(shouldRestoreNavigation({ tabParam: 'design-system', saved: comEcra })).toBe(false);
  });
  it('um ?tab= sem nada a meio: manda o URL; com um registo a meio: repõe', () => {
    expect(shouldRestoreNavigation({ tabParam: 'perfil', saved: semEcra })).toBe(false);
    expect(shouldRestoreNavigation({ tabParam: 'coach', saved: comEcra })).toBe(true);
  });
  it('sem nada no URL: se tinha registo a meio repõe, se era só navegação de separador abre Início', () => {
    expect(shouldRestoreNavigation({ saved: semEcra })).toBe(false);
    expect(shouldRestoreNavigation({ saved: comEcra })).toBe(true);
  });
});

/* 15.ª crítica, P3: no demo, o ecrã reposto de outra variante abria um hub de uma prova que aqui não existe. */
describe('applyDemoNavigation', () => {
  it('repõe o ecrã, e fecha-o se a prova ou a corrida não existe nesta variante', async () => {
    const { applyDemoNavigation } = await import('./navigationRestore');
    const fantasma = makeStore({ raceEvents: [{ id: 'outra' }] });
    applyDemoNavigation(fantasma, { activeTab: 'corrida', screen: { openCreationMode: null, editingRaceId: 'prova-de-provas1', editingRunId: null } });
    expect(fantasma.getState().editingRaceId).toBeNull();
    const existe = makeStore({ raceEvents: [{ id: 'p1' }] });
    applyDemoNavigation(existe, { activeTab: 'corrida', screen: { openCreationMode: null, editingRaceId: 'p1', editingRunId: null } });
    expect(existe.getState().editingRaceId).toBe('p1');
  });
});
