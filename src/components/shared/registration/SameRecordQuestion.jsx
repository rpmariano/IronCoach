import React, { useEffect, useRef, useState } from 'react';
import { HelpCircle } from 'lucide-react';
import PremiumModal from '../PremiumModal';
import { setSameRecordAsker } from '../../../utils/saveResend';
import { SAME_RECORD_TITLE, sameRecordText, SAME_RECORD_FIX, SAME_RECORD_APART } from '../../../utils/clientRequestId';
import '../../../styles/v2-folhas.css';

/* «É o mesmo registo?» (revisão do bloco A, 1). Um rascunho reaberto (recarregar, ou fechar e reabrir) com
   uma tentativa já gravada no servidor: guardar um registo novo por cima dele substituía o antigo sem
   aviso. O saveResend pergunta por aqui: «Corrigir esse» reenvia por cima do guardado (como antes); «Guardar
   à parte» grava com um id novo, sem resend. Fechar não grava nada: o rascunho e o pedido ficam. O diálogo
   de confirmação da app (PremiumModal, variante dialog, os botões das folhas). */
/* `onDismiss`: fechou sem responder. Vindo do «Guardar e sair», o aviso de saída fica aberto por baixo; quem
   monta fecha-o (revisão de 58a521d7, 4). */
export default function SameRecordQuestion({ onDismiss = null }) {
  const [pergunta, setPergunta] = useState(null);
  const resolverRef = useRef(null);
  useEffect(() => {
    const largar = setSameRecordAsker((info) => new Promise((resolve) => {
      resolverRef.current = resolve;
      setPergunta(info);
    }));
    return () => {
      largar();
      // Saiu do registo com a pergunta aberta: conta como fechar.
      resolverRef.current?.(null);
      resolverRef.current = null;
    };
  }, []);
  const responder = (r) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setPergunta(null);
    resolve?.(r);
    if (r == null) onDismiss?.();
  };
  return (
    <PremiumModal
      isOpen={!!pergunta}
      onClose={() => responder(null)}
      title={SAME_RECORD_TITLE}
      icon={HelpCircle}
      variant="dialog"
      maxWidth="max-w-sm"
    >
      {pergunta && (
        <div className="v2-fol" data-testid="same-record-question">
          <p className="v2-fol-p">{sameRecordText(pergunta.tipo, pergunta.data)}</p>
          <div className="v2-fol-actions">
            <button type="button" className="v2-fol-btn" data-testid="same-record-fix" onClick={() => responder('fix')}>{SAME_RECORD_FIX}</button>
            <button type="button" className="v2-fol-btn is-quiet" data-testid="same-record-apart" onClick={() => responder('apart')}>{SAME_RECORD_APART}</button>
          </div>
        </div>
      )}
    </PremiumModal>
  );
}
