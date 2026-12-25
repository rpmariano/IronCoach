import { useEffect, useRef, useState } from 'react';
import { useAppStore } from '../../store';
import { useToast } from '../shared/ToastProvider';
import { showUndoToast } from '../shared/undoToast';
import { isFocusLost, rescueFocus, rescueFocusSoon } from '../../utils/usefulFocus';

/* Depois do conserto e do «Anular», o foco caía no body (16.ª crítica, P2): o botão do conserto sai com
   o aviso, e o do «Anular» com o toast. Vai ao conserto reposto, se voltou; senão ao título. */
/* `data-fix-item`: o item que o botão conserta, também no botão principal do Início (20.ª crítica, P2: ficava de
   fora, e o «Anular» ia ao primeiro conserto que houvesse, que podia ser de outro item). */
const SEL_CONSERTO = '[data-fix-item]';
const doItem = (itemId) => document.querySelector(`[data-fix-item="${CSS.escape(String(itemId))}"]`);
const focoDepoisDoAnular = (itemId) => {
  // O aviso volta num render a seguir: espera-se por ele (até ~1 s), só enquanto o foco está perdido.
  const tentar = (vezes) => setTimeout(() => {
    const el = doItem(itemId);
    if (!isFocusLost()) return;
    if (el) el.focus();
    else if (vezes > 0) tentar(vezes - 1);
    else rescueFocus();
  }, 40);
  tentar(25);
};

/* O conserto de um toque (7.ª crítica, P1; decisão do Rui): «Tirar a rodagem do dia da prova» tira o
   item do plano aceite (cancelPlanItem, fica no histórico), sem mandar para o chat. O mesmo no
   Início e no ecrã do plano (8.ª crítica, P2). `consertando` é o item que está a gravar. */
export default function usePlanFix() {
  const { showToast } = useToast();
  const [consertando, setConsertando] = useState(null);
  /* O conserto que falhou espera aqui que o botão reative (20.ª crítica, P2): o setTimeout(0) focava-o ainda
     desativado (o render que o reativa vinha depois), e o foco ficava no body. */
  const [focarFalhado, setFocarFalhado] = useState(null);
  useEffect(() => {
    if (!focarFalhado || consertando) return;
    setFocarFalhado(null);
    /* Só se o foco se perdeu (4.ª revisão): com rede lenta, quem já está a escrever noutro campo não o
       perde quando a falha chega. */
    if (!isFocusLost() && !document.activeElement?.matches?.(SEL_CONSERTO)) return;
    const el = doItem(focarFalhado) || document.querySelector(SEL_CONSERTO);
    el?.focus();
  }, [focarFalhado, consertando]);
  // Se o ecrã sair enquanto o plano grava, a resposta não mexe no estado nem mostra o erro
  // (aviso do hook do push de 8b78ed08).
  const montado = useRef(true);
  useEffect(() => { montado.current = true; return () => { montado.current = false; }; }, []);
  /* O erro da tentativa anterior (20.ª crítica, P3 2): «Não consegui mudar o plano» ficava ao lado de «Treino
     trocado…» quando a repetição resultava. Sai quando a repetição resulta, e um erro novo substitui o antigo. */
  const tirarErro = useRef(null);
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
          }, { afterUndo: () => focoDepoisDoAnular(fix.itemId) });
        }
      } else {
        ok = await store.cancelPlanItem(fix.itemId);
        // O «Anular» vive no aviso: aparece mesmo que o ecrã já tenha saído (8.ª crítica, P2).
        if (ok) showUndoToast(showToast, 'Treino tirado do plano.', () => useAppStore.getState().restorePlanItem(fix.itemId), { afterUndo: () => focoDepoisDoAnular(fix.itemId) });
      }
    } catch { ok = false; }
    if (ok) { tirarErro.current?.(); tirarErro.current = null; }
    if (ok) rescueFocusSoon();
    if (!montado.current) return;
    setConsertando(null);
    if (!ok) {
      tirarErro.current?.();
      tirarErro.current = showToast('Não consegui mudar o plano. Tenta outra vez.', 'error');
      /* Falhado, o foco fica no botão do conserto, para tentar outra vez (19.ª crítica): desativado durante
         a gravação, perdia-o. O efeito acima foca-o depois do render que o reativa. */
      setFocarFalhado(fix.itemId);
    }
  };
  return { consertando, consertar };
}
