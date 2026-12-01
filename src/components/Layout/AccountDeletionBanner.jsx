import React, { useLayoutEffect, useRef, useState } from 'react';
import { useAppStore } from '../../store';
import { useToast } from '../shared/ToastProvider';
import { pendingDeletionDay, deletionDayLabel, cancelAccountDeletion } from '../../utils/accountDeletion';

/* O aviso fixo no topo, em todo o lado, enquanto o pedido para apagar a conta está de pé (decisão
   do Rui, 2026-11-30): a data e «Cancelar e manter a conta». v1 e v2. Sem pedido, nada. */
export default function AccountDeletionBanner() {
  const profile = useAppStore((s) => s.profile);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const day = pendingDeletionDay(profile);
  const ref = useRef(null);
  // A altura do aviso vai para --deletion-banner-h: o <main> do Layout desce o mesmo.
  // Mede-se outra vez quando muda de tamanho (o texto quebra noutra linha ao rodar o ecrã).
  useLayoutEffect(() => {
    const root = typeof document !== 'undefined' ? document.documentElement : null;
    const el = ref.current;
    if (!root || !day || !el) return undefined;
    const measure = () => root.style.setProperty('--deletion-banner-h', `${el.offsetHeight || 56}px`);
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      root.style.removeProperty('--deletion-banner-h');
    };
  }, [day]);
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
    <div
      ref={ref}
      role="status"
      data-testid="account-deletion-banner"
      className="flex items-center justify-between gap-3 px-4 py-2"
      style={{ background: 'var(--tint-danger-bg)', borderTop: '1px solid var(--tint-danger-bd)', borderBottom: '1px solid var(--tint-danger-bd)' }}
    >
      <p className="m-0 text-[13px] font-semibold" style={{ color: 'var(--text-1)' }}>A tua conta vai ser apagada a {deletionDayLabel(day)}.</p>
      <button
        type="button"
        onClick={cancelar}
        disabled={busy}
        aria-busy={busy || undefined}
        className="shrink-0 min-h-[44px] px-3 rounded-lg text-[13px] font-semibold disabled:opacity-60"
        style={{ color: 'var(--text-1)', border: '1px solid var(--tint-danger-bd)', background: 'transparent' }}
      >
        {busy ? 'A cancelar…' : 'Cancelar e manter a conta'}
      </button>
    </div>
  );
}
