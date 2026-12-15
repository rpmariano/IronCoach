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
        // A corrida da véspera passa a ativação (14.ª crítica, P1), com o nome que o plano lhe dá; o
        // «Anular» repõe a que lá estava, se ainda for a ativação que pusemos (revisão de 1087aa58).
        const antes = await store.easePlanItem(fix.itemId);
        ok = !!antes;
        if (ok) {
          showUndoToast(showToast, 'Treino trocado por ativação pré-prova.', async () => {
            const r = await useAppStore.getState().undoEasePlanItem(fix.itemId, antes);
            return r === 'mudou' ? 'O treino já tinha mudado: ficou como está.' : r;
          });
        }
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
