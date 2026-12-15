import React, { useState } from 'react';
import UnsavedChangesModal from './UnsavedChangesModal';

/* Fechar uma folha com alterações por gravar avisa, como o Perfil (17.ª crítica, P2): o ✕ das folhas do
   Exercício e da Despensa deitava fora o que se tinha escrito. `dirty`: há o que perder; `onSave`: grava
   (e fecha, se correr bem); `missing`: o que falta para gravar, sem «Guardar e sair». */
export function useCloseGuard({ dirty, onClose, onSave, missing = null, busy = false }) {
  const [asking, setAsking] = useState(false);
  const requestClose = () => { if (dirty) setAsking(true); else onClose(); };
  const guardModal = (
    <UnsavedChangesModal
      isOpen={asking}
      isSaving={busy}
      missing={missing}
      onSaveAndLeave={() => { setAsking(false); onSave(); }}
      onDiscardAndLeave={() => { setAsking(false); onClose(); }}
      onCancel={() => setAsking(false)}
    />
  );
  return { requestClose, guardModal };
}
