import React from 'react';
import { AlertTriangle } from 'lucide-react';
import Button from './Button';
import PremiumModal from './PremiumModal';

export function UnsavedChangesModal({
  isOpen,
  isSaving = false,
  onSaveAndLeave,
  onDiscardAndLeave,
  onCancel,
  title = "Tens alterações por gravar",
  message = "Se saíres agora, as alterações que fizeste não ficam guardadas.",
  // O que falta para gravar (ex.: «Para gravar, falta o tempo.»). Com ele não há «Gravar e sair»:
  // gravar não ia dar; diz-se o que falta, e fica «Sair sem gravar» e «Continuar».
  missing = null,
}) {
  return (
    <PremiumModal
      isOpen={isOpen}
      onClose={onCancel}
      title={title}
      icon={AlertTriangle}
      theme="warning"
      variant="dialog"
      maxWidth="max-w-[320px]"
    >
      <div className="p-6">
        <p className="text-[13px] text-[var(--text-3)] mb-6 leading-relaxed">
          {message}
          {missing && <span className="block mt-2 text-[var(--text-2)]" data-testid="unsaved-missing">{missing}</span>}
        </p>

        <div className="space-y-3">
          {!missing && (
          <Button
            type="button"
            variant="primary"
            onClick={onSaveAndLeave}
            disabled={isSaving}
            isLoading={isSaving}
            className="w-full"
          >
            {isSaving ? 'A guardar…' : 'Gravar e sair'}
          </Button>
          )}

          <Button
            type="button"
            variant="danger-ghost"
            onClick={onDiscardAndLeave}
            disabled={isSaving}
            className="w-full"
          >
            Sair sem gravar
          </Button>

          <Button
            type="button"
            variant="ghost"
            onClick={onCancel}
            disabled={isSaving}
            className="w-full"
          >
            {missing ? 'Continuar' : 'Cancelar'}
          </Button>
        </div>
      </div>
    </PremiumModal>
  );
}

export default UnsavedChangesModal;
