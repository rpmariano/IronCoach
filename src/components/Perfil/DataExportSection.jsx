import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { useToast } from '../shared/ToastProvider';
import { exportMyData, EXPORT_TRUNCATED_TEXT } from '../../utils/dataExport';
import '../../styles/v2-perfil-seccoes.css';

/* «Os teus dados» (RGPD, 2026-11-30): um ficheiro JSON com tudo, por cima de «Apagar a conta».
   Design v2 (lote 2, 2026-12-07): a secção plana do Perfil, o botão secundário neutro. */
export default function DataExportSection({ className = 'v2-perfil-sec' }) {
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
      <h2 id="perfil-os-teus-dados-t" className="v2-sec-h">Os teus dados</h2>
      <p className="v2-pfs-p">Um ficheiro com os teus registos, provas e a conversa com a Carol. As fotos vêm como ligações válidas durante 7 dias.</p>
      <button
        type="button"
        onClick={descarregar}
        disabled={busy}
        aria-busy={busy || undefined}
        className="v2-pfs-btn"
      >
        <Download size={16} aria-hidden="true" /> {busy ? 'A preparar…' : 'Descarregar os meus dados'}
      </button>
    </section>
  );
}
