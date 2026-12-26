import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useAppStore, clearPendingInterventions } from '../../store';
import { useToast } from '../shared/ToastProvider';
import ConfirmDeleteModal from '../shared/ConfirmDeleteModal';
import {
  DELETION_GRACE_DAYS, deletionDayISO, deletionDayLabel, pendingDeletionDay, requestAccountDeletion, cancelAccountDeletion,
} from '../../utils/accountDeletion';
import '../../styles/v2-perfil-seccoes.css';

/* «Apagar a conta», no fundo do Perfil (decisão do Rui, 2026-11-30). O botão abre a confirmação,
   que diz o que se apaga, quando, e que até lá se pode cancelar. Com o pedido feito, o estado
   (a data e «Cancelar e manter a conta») fica no lugar do botão. Design v2 (lote 2, 2026-12-07):
   a secção plana do Perfil; o vermelho é só do botão que apaga. */
export default function AccountDeletionSection({ className = 'v2-perfil-sec' }) {
  const profile = useAppStore((s) => s.profile);
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const pendingDay = pendingDeletionDay(profile);
  /* Sem o perfil lido não se sabe se já há pedido (revisão de 3d4bf6bc): o cancelar fica à vista ao lado do apagar,
     para quem já tinha pedido. */
  const semPerfil = !profile?.id;
  const previewDay = deletionDayISO(new Date().toISOString());

  const pedir = async () => {
    setBusy(true);
    try {
      const day = await requestAccountDeletion();
      // A conta vai sair: nada fica por decidir neste aparelho (revisão de 64b1faab).
      clearPendingInterventions(useAppStore.getState().session?.user?.id);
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
      <h2 id="perfil-apagar-conta-t" className="v2-sec-h">Apagar a conta</h2>
      {pendingDay ? (
        <div data-testid="account-deletion-pending">
          <p className="v2-pfs-p is-ink">A tua conta vai ser apagada a {deletionDayLabel(pendingDay)}. Até lá, podes cancelar.</p>
          <button
            type="button"
            onClick={cancelar}
            disabled={busy}
            aria-busy={busy || undefined}
            className="v2-pfs-btn"
          >
            {busy ? 'A cancelar…' : 'Cancelar e manter a conta'}
          </button>
        </div>
      ) : (
        <>
          <p className="v2-pfs-p">Apaga tudo o que está na app. Tens {DELETION_GRACE_DAYS} dias para mudar de ideias.</p>
          <button
            type="button"
            onClick={() => setConfirm(true)}
            className="v2-pfs-btn is-danger"
          >
            <Trash2 size={16} aria-hidden="true" /> Apagar a conta
          </button>
          {semPerfil && (
            <button
              type="button"
              onClick={cancelar}
              disabled={busy}
              aria-busy={busy || undefined}
              className="v2-pfs-btn"
              data-testid="account-deletion-cancel-unknown"
            >
              {busy ? 'A cancelar…' : 'Cancelar e manter a conta'}
            </button>
          )}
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
