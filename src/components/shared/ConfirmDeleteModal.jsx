import React from 'react';
import { Trash2 } from 'lucide-react';
import PremiumModal from './PremiumModal';
import { useHapticOnOpen } from '../../utils/haptics';
import '../../styles/v2-folhas.css';

/* Design v2 (lote 2, 2026-12-07): o texto e os botões do v2. O botão destrutivo é o vermelho do tema
   com a tinta própria (--danger / --danger-ink, AA nos três temas); quem monta diz o que se apaga
   (`confirmLabel`, ex.: «Eliminar corrida»), e o título pergunta o mesmo (10.ª crítica). */
/* `keepScrollOnBack` (revisão do reporScroll): o «voltar» fecha o diálogo como «Cancelar», e o ecrã fica onde estava
   (no Calendário ia ao topo). Confirmar não passa pelo «voltar». */
export default function ConfirmDeleteModal({ isOpen, onClose, onConfirm, title, message, isDeleting, confirmLabel = 'Eliminar', busyLabel = 'A eliminar…', cancelLabel = 'Cancelar', keepScrollOnBack = true }) {
  useHapticOnOpen(isOpen, 'warn');
  return (
    <PremiumModal
      isOpen={isOpen}
      onClose={onClose}
      title={title || (confirmLabel === 'Eliminar' ? 'Eliminar este registo?' : `${confirmLabel}?`)}
      icon={Trash2}
      theme="danger"
      variant="dialog"
      maxWidth="max-w-sm"
      keepScrollOnBack={keepScrollOnBack}
    >
      <div className="v2-fol">
        <p className="v2-fol-p">
          {message || 'Tens a certeza de que queres eliminar este registo? Esta ação não pode ser desfeita.'}
        </p>
        <div className="v2-fol-actions">
          <button
            type="button"
            onClick={onConfirm}
            disabled={isDeleting}
            aria-busy={isDeleting ? 'true' : undefined}
            className="v2-fol-btn is-danger"
          >
            {isDeleting ? busyLabel : confirmLabel}
          </button>
          <button
            type="button"
            onClick={onClose}
            disabled={isDeleting}
            className="v2-fol-btn is-quiet"
          >
            {cancelLabel}
          </button>
        </div>
      </div>
    </PremiumModal>
  );
}
