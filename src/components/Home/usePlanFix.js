import { useEffect, useRef, useState } from 'react';
import { useAppStore } from '../../store';
import { useToast } from '../shared/ToastProvider';
import { showUndoToast } from '../shared/undoToast';

/* O conserto de um toque (7.ª crítica, P1; decisão do Rui): «Tirar a rodagem do dia da prova» tira o
   item do plano aceite (cancelPlanItem, fica no histórico), sem mandar para o chat. O mesmo no
   Início e no ecrã do plano (8.ª crítica, P2). `consertando` é o item que está a gravar. */
export default function usePlanFix() {
  const { showToast } = useToast();
  const [consertando, setConsertando] = useState(null);
  // Se o ecrã sair enquanto o plano grava, a resposta não mexe no estado nem mostra o erro
  // (aviso do hook do push de 8b78ed08).
  const montado = useRef(true);
  useEffect(() => { montado.current = true; return () => { montado.current = false; }; }, []);
  const consertar = async (fix) => {
    if (consertando) return;
    setConsertando(fix.itemId);
    let ok = false;
    const store = useAppStore.getState();
    try {
      if (fix.kind === 'leve') {
        // A corrida da véspera passa a leve (14.ª crítica, P1); o «Anular» repõe a que lá estava.
        const antes = await store.easePlanItem(fix.itemId);
        ok = !!antes;
        if (ok) showUndoToast(showToast, 'Treino trocado por corrida leve.', () => useAppStore.getState().updatePlanItem(fix.itemId, antes));
      } else {
        ok = await store.cancelPlanItem(fix.itemId);
        // O «Anular» vive no aviso: aparece mesmo que o ecrã já tenha saído (8.ª crítica, P2).
        if (ok) showUndoToast(showToast, 'Treino tirado do plano.', () => useAppStore.getState().restorePlanItem(fix.itemId));
      }
    } catch { ok = false; }
    if (!montado.current) return;
    setConsertando(null);
    if (!ok) showToast('Não consegui mudar o plano. Tenta outra vez.', 'error');
  };
  return { consertando, consertar };
}
