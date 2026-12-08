import React, { useState, useRef, useId } from 'react';
import { Bug, Send, Upload, X } from 'lucide-react';
import { useAppStore } from '../../store';
import { supabase, logAppEvent } from '../../lib/supabase';
import { readBootTraces } from '../../utils/bootTrace';
import { currentPageLabel } from '../../lib/utils';
import { compressImage } from '../../lib/image';
import { dataUrlToBlob } from '../../utils/raceMemories';
import { isAcceptedReportImage, REPORT_IMAGE_ACCEPT, REPORT_IMAGE_MAX_BYTES } from '../../utils/reportImages';
import { useToast } from './ToastProvider';
import PremiumModal from './PremiumModal';
import { FieldInput, FieldTextarea } from './registration/Field';
import { storageRefusalText } from '../../utils/storageErrors';
import '../../styles/v2-reportar.css';

/* O botão arrasta-se (pedido 2026-09-23: tapava a caixa de texto do Coach).
   Ao largar encosta à margem mais perto e a posição fica neste telemóvel
   (localStorage — é uma preferência do aparelho, não da conta). Um toque
   sem arrastar abre o report como sempre; o teclado e o leitor de ecrã não
   mudam nada (a posição é só onde está, não o que faz). */
const POS_KEY = 'ironcoach_bug_button_pos';
const DRAG_THRESHOLD_PX = 6;
const EDGE_GAP_PX = 12;
const SIZE_PX = 36;
export const DEFAULT_BUG_BUTTON_POS = { side: 'left', bottom: 96 };

function readPos() {
  try {
    const p = JSON.parse(window.localStorage.getItem(POS_KEY) || 'null');
    if (p && (p.side === 'left' || p.side === 'right') && Number.isFinite(p.bottom)) return p;
  } catch { /* sem armazenamento: posição de sempre */ }
  return DEFAULT_BUG_BUTTON_POS;
}

function savePos(p) {
  try { window.localStorage.setItem(POS_KEY, JSON.stringify(p)); } catch { /* fica só nesta visita */ }
}

// Entre o cabeçalho e a barra de baixo: nunca por cima de nenhum dos dois.
export function clampBottom(bottom, viewportH) {
  const min = 84; // acima da barra de baixo (76px) com folga
  const max = Math.max(min, viewportH - 85 - SIZE_PX - 8); // abaixo do cabeçalho (85px)
  return Math.min(max, Math.max(min, bottom));
}

/**
 * Botão discreto (presente em todos os ecrãs via Layout) que permite ao
 * atleta reportar um problema — descrição + ficheiros (imagens/vídeos) +
 * data/hora/utilizador/página são gravados automaticamente em bug_reports.
 */
export default function ReportIssueButton() {
  const { session, activeTab, openCreationMode, editingRaceId } = useAppStore();
  const { showToast } = useToast();

  const [isOpen, setIsOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [files, setFiles] = useState([]);
  const [uploadProgress, setUploadProgress] = useState(0);

  const [pos, setPos] = useState(readPos);
  const [dragXY, setDragXY] = useState(null); // {x, y} do canto sup. esq. a meio do arrasto
  const drag = useRef(null);
  const draggedAt = useRef(0);
  const titleId = useId();
  const descId = useId();

  const onPointerDown = (e) => {
    if (e.button != null && e.button !== 0) return;
    const r = e.currentTarget.getBoundingClientRect();
    drag.current = { startX: e.clientX, startY: e.clientY, offX: e.clientX - r.left, offY: e.clientY - r.top, moved: false };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < DRAG_THRESHOLD_PX) return;
    d.moved = true;
    const vw = window.innerWidth, vh = window.innerHeight;
    setDragXY({
      x: Math.min(vw - SIZE_PX, Math.max(0, e.clientX - d.offX)),
      y: Math.min(vh - SIZE_PX, Math.max(0, e.clientY - d.offY)),
    });
  };

  const onPointerUp = (e) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.moved) return;
    const vw = window.innerWidth, vh = window.innerHeight;
    const x = e.clientX - d.offX, y = e.clientY - d.offY;
    // A coluna da app é max-w-md centrada: a margem é a do ecrã, que num
    // telemóvel é a mesma coisa.
    const next = {
      side: x + SIZE_PX / 2 < vw / 2 ? 'left' : 'right',
      bottom: Math.round(clampBottom(vh - y - SIZE_PX, vh)),
    };
    setDragXY(null);
    setPos(next);
    savePos(next);
    draggedAt.current = Date.now();
  };

  const handleOpen = () => {
    // O click que o browser dispara no fim de um arrasto não abre o report
    // (por tempo, não por bandeira: se o click não vier, o toque seguinte
    // não pode ficar engolido).
    if (Date.now() - draggedAt.current < 400) return;
    setIsOpen(true);
  };

  const viewportH = typeof window !== 'undefined' ? window.innerHeight : 800;
  const placement = dragXY
    ? { left: dragXY.x, top: dragXY.y }
    : { [pos.side]: EDGE_GAP_PX, bottom: clampBottom(pos.bottom, viewportH) };

  const handleClose = () => {
    if (submitting) return;
    setIsOpen(false);
    setTitle('');
    setDescription('');
    setFiles([]);
    setUploadProgress(0);
  };

  const handleFileSelect = (e) => {
    const selectedFiles = Array.from(e.target.files || []);
    e.target.value = '';

    /* Auditoria M4: só imagens (JPEG, PNG, WebP, HEIC). Vão comprimidas para JPEG ao enviar,
       com o contentType forçado — nunca o ficheiro cru com o tipo que o cliente diz. */
    const filtered = selectedFiles.filter(file => {
      if (!isAcceptedReportImage(file)) {
        showToast(`Só dá para anexar imagens (JPEG, PNG, WebP ou HEIC): ${file.name}`, 'error');
        return false;
      }
      if (file.size > REPORT_IMAGE_MAX_BYTES) {
        showToast(`Imagem demasiado grande: ${file.name} (máx. 25 MB)`, 'error');
        return false;
      }
      return true;
    });

    if (files.length + filtered.length > 5) {
      showToast('Máximo 5 ficheiros por report', 'error');
      return;
    }

    setFiles([...files, ...filtered]);
  };

  const handleRemoveFile = (index) => {
    setFiles(files.filter((_, i) => i !== index));
  };

  const handleSubmit = async () => {
    const trimmedTitle = title.trim();
    const trimmed = description.trim();
    if (!trimmedTitle) {
      showToast('Dá um título ao problema antes de enviar.', 'error');
      return;
    }
    if (!trimmed) {
      showToast('Descreve o problema antes de enviar.', 'error');
      return;
    }
    const userId = session?.user?.id;
    if (!userId) {
      showToast('Sessão inválida. Inicia sessão novamente para reportar.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      // Guarda os CAMINHOS no storage, não URLs públicos — o bucket
      // 'bug-report-photos' é privado de propósito (pode conter dados
      // pessoais do atleta), por isso um getPublicUrl nunca serviria o
      // ficheiro. Quem vai ver o anexo (Admin) gera uma signed URL a
      // partir deste caminho no momento em que abre o report.
      const attachmentPaths = [];
      let failedUploads = 0;
      // A razão de uma recusa do bucket (tamanho, tipo), para o aviso dizer porquê.
      let refusalText = null;

      // Upload ficheiros se existirem.
      //
      // Uma falha a anexar NÃO cancela o report: quem está a reportar já
      // tropeçou num problema e escreveu a descrição — perder tudo isso
      // porque o anexo não subiu é o pior desfecho possível. Guarda-se o
      // report na mesma e avisa-se que os anexos ficaram por enviar.
      if (files.length > 0) {
        for (let i = 0; i < files.length; i++) {
          const file = files[i];
          // O nome é nosso (o do atleta pode trazer de tudo) e a extensão é a do que sobe: JPEG.
          const fileName = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}.jpg`;
          // A política de storage exige que a primeira pasta do caminho
          // seja o id do utilizador (ver migração 20260822180000_bug_reports.sql,
          // "authenticated insert own bug report photos") — um prefixo
          // extra antes do userId faz o upload falhar por RLS.
          const filePath = `${userId}/${fileName}`;

          let uploadError = null;
          try {
            // Comprimida como nos outros registos (JPEG, 1600 px): fica sempre muito abaixo do
            // limite do bucket, e o tipo é o nosso, não o do cliente.
            const { dataUrl } = await compressImage(file);
            ({ error: uploadError } = await supabase.storage
              .from('bug-report-photos')
              .upload(filePath, dataUrlToBlob(dataUrl), { contentType: 'image/jpeg' }));
          } catch (err) {
            // Uma imagem que o browser não lê (um HEIC fora do Safari) não chega a subir.
            uploadError = err;
          }

          if (uploadError) {
            refusalText = refusalText || storageRefusalText(uploadError);
            console.error(`[ReportIssueButton] Falha ao anexar ${file.name}:`, uploadError);
            failedUploads++;
          } else {
            attachmentPaths.push(filePath);
          }

          setUploadProgress(Math.round(((i + 1) / files.length) * 100));
        }
      }

      // O id volta (a política «user read own bug reports» deixa ler o próprio): é o que liga o rasto.
      const { data: created, error } = await supabase.from('bug_reports').insert({
        user_id: userId,
        // O email e o nome preenche-os o servidor (guarda dos bug_reports, 2026-11-14): o que o
        // cliente mandava não era de confiança (e o full_name nem existia no perfil).
        title: trimmedTitle,
        description: trimmed,
        page: currentPageLabel({ activeTab, openCreationMode, editingRaceId }),
        user_agent: navigator.userAgent,
        attachment_urls: attachmentPaths.length > 0 ? attachmentPaths : null,
      }).select('id').maybeSingle();
      if (error) throw error;
      /* O rasto dos últimos arranques vai com o report (utils/bootTrace.js), para um «fica preso no
         logo» trazer a fase onde parou. Em app_logs (boot_trace), ao lado do report: bug_reports
         não tem coluna para isto. Liga-se pelo id do report — nunca pelo título, que é texto livre
         do atleta. Uma falha aqui não estraga o report. */
      try {
        logAppEvent('info', 'boot_trace', 'Rasto do arranque junto a um report', { bugReportId: created?.id || null, traces: readBootTraces() });
      } catch { /* sem log, o report vai na mesma */ }

      showToast(
        failedUploads > 0
          ? `Report enviado, mas ${failedUploads} ficheiro(s) não foram anexados.${refusalText ? ` ${refusalText}` : ''}`
          : 'Obrigado! O teu report foi enviado à equipa.',
        failedUploads > 0 ? 'info' : 'success',
      );
      setIsOpen(false);
      setTitle('');
      setDescription('');
      setFiles([]);
      setUploadProgress(0);
    } catch (err) {
      // Mostrar o motivo real em vez de um "tenta novamente" genérico: sem
      // isto, uma falha de RLS/rede é indistinguível de qualquer outra e
      // não há como reportar o que correu mal.
      console.error('[ReportIssueButton] Falha ao submeter report:', err);
      const detail = err?.message || 'erro desconhecido';
      showToast(`Não foi possível enviar o report: ${detail}`, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => { drag.current = null; setDragXY(null); }}
        aria-label="Reportar um problema"
        title="Reportar um problema (arrasta para mudar de sítio)"
        data-testid="report-issue-button"
        // O lado diz ao CSS para onde se recolhe ao deslizar (useFloatsTucked, v2.css).
        data-side={pos.side}
        // touch-action none: arrastar o botão não faz scroll ao ecrã.
        // Sem transição durante o arrasto, senão o botão ficava atrás do dedo.
        className={`v2-rep-fab hide-when-keyboard tap-44 fixed z-30${dragXY ? ' is-dragging' : ''}`}
        style={{ ...placement, touchAction: 'none' }}
      >
        <Bug size={15} aria-hidden="true" />
      </button>

      <PremiumModal
        isOpen={isOpen}
        onClose={handleClose}
        title="Reportar um problema"
        subtitle={currentPageLabel({ activeTab, openCreationMode, editingRaceId })}
        icon={Bug}
        theme="warning"
        variant="dialog"
        maxWidth="max-w-lg"
      >
        <div className="v2-rep">
          <div className="v2-rep-field">
            <label htmlFor={titleId} className="v2-rep-label">Título<span className="is-req" aria-hidden="true">*</span></label>
            <FieldInput
              id={titleId}
              type="text"
              autoFocus
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Resume o problema numa frase curta…"
              maxLength={80}
              disabled={submitting}
            />
          </div>

          <div className="v2-rep-field">
            <label htmlFor={descId} className="v2-rep-label">O que aconteceu?</label>
            <FieldTextarea
              id={descId}
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Descreve o problema: o que fizeste e o que esperavas que acontecesse…"
              className="resize-none"
              maxLength={5000}
              disabled={submitting}
            />
          </div>

          {/* As imagens (opcional) */}
          <div className="v2-rep-field">
            <span className="v2-rep-label">Juntar imagens (opcional)</span>
            <label className="v2-rep-drop">
              <Upload size={18} aria-hidden="true" />
              <b>Escolher imagens</b>
              <span>JPEG, PNG, WebP ou HEIC, até 5</span>
              <input
                type="file"
                multiple
                accept={REPORT_IMAGE_ACCEPT}
                onChange={handleFileSelect}
                disabled={submitting}
                className="sr-only"
              />
            </label>

            {files.length > 0 && (
              <>
                <p className="v2-rep-hint">{files.length} ficheiro(s) selecionado(s)</p>
                <ul className="v2-rep-files">
                  {files.map((file, index) => (
                    <li key={index}>
                      <span>{file.name}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveFile(index)}
                        disabled={submitting}
                        aria-label={`Remover ${file.name}`}
                        className="v2-rep-x"
                      >
                        <X size={16} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}

            {submitting && uploadProgress > 0 && uploadProgress < 100 && (
              <div className="v2-rep-progress" role="progressbar" aria-label="A enviar as imagens" aria-valuenow={uploadProgress} aria-valuemin={0} aria-valuemax={100}>
                <i style={{ width: `${uploadProgress}%` }} />
              </div>
            )}
          </div>

          {/* Em linha: o que faz à esquerda, «Cancelar» à direita (convenção única dos botões). */}
          <div className="v2-rep-acts">
            <button type="button" className="v2-rep-btn" onClick={handleSubmit} disabled={submitting} aria-busy={submitting ? 'true' : undefined}>
              {submitting ? <span className="v2-rep-spin" aria-hidden="true" /> : <Send size={15} aria-hidden="true" />}
              {submitting ? 'A enviar…' : 'Enviar à equipa'}
            </button>
            <button type="button" className="v2-rep-btn is-quiet" onClick={handleClose} disabled={submitting}>
              Cancelar
            </button>
          </div>
        </div>
      </PremiumModal>
    </>
  );
}
