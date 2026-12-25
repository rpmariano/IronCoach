import { useAppStore } from '../store';

/* «Juntar mais dados» na folha da análise ao guardar (revisão do 52a8f006, 4): a corrida gravada reabre-se no registo,
   em edição, com a folha das métricas em falta. O pedido vai no store (runMoreData) e o registo consome-o ao abrir.
   Fechar volta ao ecrã de onde se veio, como o «+». */
export function abrirMaisDados(run, missing = []) {
  if (!run?.id) return;
  const s = useAppStore.getState();
  useAppStore.setState({
    runMoreData: { runId: run.id, missing },
    runRegistrationReturn: { openCreationMode: s.openCreationMode, editingRaceId: s.editingRaceId },
    editingRunId: run.id, editingRaceId: null, runRacePrefill: null, openCreationMode: 'run',
  });
}

/* O registo aberto para esta corrida leva o pedido (uma vez). */
export function tirarPedidoMaisDados(runId) {
  const pedido = useAppStore.getState().runMoreData;
  if (!runId || pedido?.runId !== runId) return null;
  useAppStore.setState({ runMoreData: null });
  return pedido;
}
