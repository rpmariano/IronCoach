import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useAppStore } from '../../store';
import { useToast } from '../shared/ToastProvider';
import ConfirmDeleteModal from '../shared/ConfirmDeleteModal';
import {
  DELETION_GRACE_DAYS, deletionDayISO, deletionDayLabel, pendingDeletionDay, requestAccountDeletion, cancelAccountDeletion,
} from '../../utils/accountDeletion';

/* «Apagar a conta», no fundo do Perfil (decisão do Rui, 2026-11-30). O botão abre a confirmação,
   que diz o que se apaga, quando, e que até lá se pode cancelar. Com o pedido feito, o estado
   (a data e «Cancelar e manter a conta») fica no lugar do botão. v1 e v2. */
export default function AccountDeletionSection({ className = '' }) {
  const profile = useAppStore((s) => s.profile);
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const pendingDay = pendingDeletionDay(profile);
  const previewDay = deletionDayISO(new Date().toISOString());

  const pedir = async () => {
    setBusy(true);
    try {
      const day = await requestAccountDeletion();
      setConfirm(false);
      toast?.showToast?.(`Pedido feito. A conta vai ser apagada a ${deletionDayLabel(day)}.`, 'success');
    } catch (err) {
      console.error('request_account_deletion falhou', err);
      toast?.showToast?.('Não consegui pedir para apagar a conta. Tenta outra vez daqui a pouco.', 'error');
    } finally {
      setBusy(false);
    }
  };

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
    <section className={className} aria-labelledby="perfil-apagar-conta-t" data-testid="account-deletion">
      <h2 id="perfil-apagar-conta-t" className="text-sm font-bold text-[var(--text-1)] mb-1">Apagar a conta</h2>
      {pendingDay ? (
        <div data-testid="account-deletion-pending">
          <p className="text-[13px] text-[var(--text-2)] mb-3">A tua conta vai ser apagada a {deletionDayLabel(pendingDay)}. Até lá, podes cancelar.</p>
          <button
            type="button"
            onClick={cancelar}
            disabled={busy}
            aria-busy={busy || undefined}
            className="w-full min-h-[44px] border border-[var(--border-glass)] text-[var(--text-1)] text-xs font-semibold rounded-xl py-2.5 disabled:opacity-60"
          >
            {busy ? 'A cancelar…' : 'Cancelar e manter a conta'}
          </button>
        </div>
      ) : (
        <>
          <p className="text-[13px] text-[var(--text-3)] mb-3">Apaga tudo o que está na app. Tens {DELETION_GRACE_DAYS} dias para mudar de ideias.</p>
          <button
            type="button"
            onClick={() => setConfirm(true)}
            className="w-full min-h-[44px] border border-[var(--tint-danger-bd)] text-[var(--danger)] text-xs font-semibold rounded-xl py-2.5 flex items-center justify-center gap-1.5 hover:bg-[var(--tint-danger-bg)] transition"
          >
            <Trash2 size={14} aria-hidden="true" /> Apagar a conta
          </button>
        </>
      )}
      <ConfirmDeleteModal
        isOpen={confirm}
        onClose={() => { if (!busy) setConfirm(false); }}
        onConfirm={pedir}
        isDeleting={busy}
        title="Apagar a conta?"
        confirmLabel="Apagar a conta"
        busyLabel="A pedir…"
        message={`Apaga tudo o que está na app: os registos, as fotos, a conversa com a Carol e as provas. Não acontece já: a conta só é apagada ao fim de ${DELETION_GRACE_DAYS} dias, a ${deletionDayLabel(previewDay)}. Até lá, se mudares de ideias, entra na app e cancela.`}
      />
    </section>
  );
}
