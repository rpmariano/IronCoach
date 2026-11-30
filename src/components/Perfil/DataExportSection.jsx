import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { useToast } from '../shared/ToastProvider';
import { exportMyData, EXPORT_TRUNCATED_TEXT } from '../../utils/dataExport';

/* «Os teus dados» (RGPD, 2026-11-30): um ficheiro JSON com tudo, por cima de «Apagar a conta».
   v1 e v2. */
export default function DataExportSection({ className = '' }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const descarregar = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const { result, truncated } = await exportMyData();
      const cortadas = truncated ? ` ${EXPORT_TRUNCATED_TEXT}` : '';
      if (result === 'downloaded') toast?.showToast?.(`Os teus dados estão nas transferências.${cortadas}`, 'success');
      // Partilhado, o sistema já disse que correu bem; só se avisa das tabelas cortadas.
      else if (result === 'shared' && truncated) toast?.showToast?.(EXPORT_TRUNCATED_TEXT, 'info');
    } catch (err) {
      if (!err?.isQuota) console.error('export-my-data falhou', err);
      toast?.showToast?.(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={className} aria-labelledby="perfil-os-teus-dados-t" data-testid="data-export">
      <h2 id="perfil-os-teus-dados-t" className="text-sm font-bold text-[var(--text-1)] mb-1">Os teus dados</h2>
      <p className="text-[13px] text-[var(--text-3)] mb-3">Um ficheiro com os teus registos, provas e a conversa com a Carol. As fotos vêm como ligações válidas durante 7 dias.</p>
      <button
        type="button"
        onClick={descarregar}
        disabled={busy}
        aria-busy={busy || undefined}
        className="w-full min-h-[44px] border border-[var(--border-glass)] text-[var(--text-1)] text-xs font-semibold rounded-xl py-2.5 flex items-center justify-center gap-1.5 disabled:opacity-60"
      >
        <Download size={14} aria-hidden="true" /> {busy ? 'A preparar…' : 'Descarregar os meus dados'}
      </button>
    </section>
  );
}
