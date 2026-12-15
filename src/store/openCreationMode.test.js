import { describe, it, expect } from 'vitest';
import { useAppStore } from './index';

// Revisão pré-deploy de 5ce5f31: o "+" a abrir outro registo por cima de uma
// corrida em edição deixava o editingRunId preso — e a app "ocupada" para
// sempre aos olhos da atualização automática.
describe('setOpenCreationMode', () => {
  it('trocar para outro ecrã de topo larga a corrida em edição; o registo de corrida mantém-na', () => {
    useAppStore.setState({ openCreationMode: 'run', editingRunId: 'run-1' });
    useAppStore.getState().setOpenCreationMode('meal');
    expect(useAppStore.getState().editingRunId).toBeNull();

    useAppStore.setState({ openCreationMode: null, editingRunId: 'run-2' });
    useAppStore.getState().setOpenCreationMode('run');
    expect(useAppStore.getState().editingRunId).toBe('run-2');
    useAppStore.setState({ openCreationMode: null, editingRunId: null });
  });
});

describe('18.ª crítica (P2): o voltar de um registo aberto n\'O plano volta a O plano', () => {
  it('registerPlanItem a partir d\'O plano e depois o voltar: fica O plano, e diz stay', async () => {
    const { setDesignV2 } = await import('../utils/designV2');
    setDesignV2(true);
    try {
      useAppStore.setState({ openCreationMode: 'plano', editingRaceId: null, navGuard: null, runRegistrationReturn: null });
      useAppStore.getState().registerPlanItem({ id: 'i1', kind: 'corrida' });
      expect(useAppStore.getState().openCreationMode).toBe('run');
      expect(useAppStore.getState().backFromRegistrationV2()).toBe('stay');
      expect(useAppStore.getState().openCreationMode).toBe('plano');
      expect(useAppStore.getState().backFromRegistrationV2()).toBeNull();
    } finally { setDesignV2(false); }
  });
});
