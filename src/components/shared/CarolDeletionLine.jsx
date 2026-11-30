import React, { useState } from 'react';
import { useAppStore } from '../../store';
import { useToast } from './ToastProvider';
import { pendingDeletionDay, deletionDayLabel, cancelAccountDeletion } from '../../utils/accountDeletion';

/* Com o pedido para apagar a conta, o servidor responde 409 { code: "account_deletion_pending" }
   ao chat e ao resumo do dia (contrato do Backend, 2026-11-30). Em vez do erro genérico, esta linha:
   a data e o botão de cancelar. Sem pedido, nada. v1 e v2. */
export default function CarolDeletionLine({ className = '', testId = 'carol-deletion-line' }) {
  const profile = useAppStore((s) => s.profile);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const day = pendingDeletionDay(profile);
  if (!day) return null;

  const cancelar = async () => {
    setBusy(true);
    try {
      await cancelAccountDeletion();
      toast?.showToast?.('Pedido cancelado. A tua conta fica.', 'success');
    } catch (err) {
      console.error('cancel_account_deletion falhou', err);
      toast?.showToast?.('Não consegui cancelar o pedido. Tenta outra vez daqui a pouco.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div role="status" data-testid={testId} className={className} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
      <p style={{ margin: 0, flex: '1 1 200px', fontSize: 14, lineHeight: 1.45, color: 'var(--text-2)' }}>
        A tua conta vai ser apagada a {deletionDayLabel(day)}. Cancela para voltares a falar com a Carol.
      </p>
      <button
        type="button"
        onClick={cancelar}
        disabled={busy}
        aria-busy={busy || undefined}
        style={{ minHeight: 44, padding: '0 12px', borderRadius: 8, border: '1px solid var(--border-glass)', background: 'transparent', color: 'var(--text-1)', fontWeight: 600, fontSize: 13 }}
      >
        {busy ? 'A cancelar…' : 'Cancelar e manter a conta'}
      </button>
    </div>
  );
}
