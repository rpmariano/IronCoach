import React from 'react';
import { AlertTriangle } from 'lucide-react';
import PremiumModal from './PremiumModal';
import { rescueFocusSoon } from '../../utils/usefulFocus';
import '../../styles/v2-folhas.css';

/* Design v2 (lote 2, 2026-12-07): o texto e os botões do v2. «Gravar e sair» é o primário, «Sair sem
   gravar» diz o que se perde (a vermelho, discreto), e o terceiro volta ao registo. */
export function UnsavedChangesModal({
  isOpen,
  isSaving = false,
  onSaveAndLeave,
  onDiscardAndLeave,
  onCancel,
  title = "Tens alterações por guardar",
  message = "Se saíres agora, as alterações que fizeste não ficam guardadas.",
  // O que falta para gravar (ex.: «Para gravar, falta o tempo.»). Com ele não há «Gravar e sair»:
  // gravar não ia dar; diz-se o que falta, e fica «Sair sem gravar» e «Continuar».
  missing = null,
  /* O limite do dia (429; 20.ª crítica, P2): guardar dava outra vez o mesmo. Com esta função, o primeiro
     botão é «Sair e guardar o rascunho», que sai e deixa o rascunho para outro dia. */
  onKeepDraftAndLeave = null,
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
      <div className="v2-fol">
        <div className="grid gap-2">
          <p className="v2-fol-p">{message}</p>
          {missing && <p className="v2-fol-p is-ink" data-testid="unsaved-missing">{missing}</p>}
        </div>

        <div className="v2-fol-actions">
          {onKeepDraftAndLeave && (
            // A meio da gravação, não (revisão de 58a521d7, 1): a refeição com o limite do dia saía a meio.
            <button type="button" onClick={onKeepDraftAndLeave} className="v2-fol-btn" disabled={isSaving}>
              Sair e guardar o rascunho
            </button>
          )}
          {/* Sem onSaveAndLeave, não há o que guardar (as fotos do chat, 21.ª crítica, n.º 46): só sair ou continuar. */}
          {!missing && !onKeepDraftAndLeave && onSaveAndLeave && (
            <button
              type="button"
              onClick={onSaveAndLeave}
              disabled={isSaving}
              aria-busy={isSaving ? 'true' : undefined}
              className="v2-fol-btn"
            >
              {isSaving ? 'A guardar…' : 'Guardar e sair'}
            </button>
          )}

          <button
            type="button"
            // O ecrã e o aviso saem juntos: sem isto o foco caía no topo da página.
            onClick={() => { onDiscardAndLeave?.(); rescueFocusSoon(); }}
            disabled={isSaving}
            className="v2-fol-btn is-danger-quiet"
          >
            Sair sem guardar
          </button>

          <button
            type="button"
            onClick={onCancel}
            disabled={isSaving}
            className="v2-fol-btn is-quiet"
          >
            {/* O botão de ficar é «Continuar» em todos (19.ª crítica, consistência): era «Cancelar» quando nada faltava. */}
            Continuar
          </button>
        </div>
      </div>
    </PremiumModal>
  );
}

export default UnsavedChangesModal;
