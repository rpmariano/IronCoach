import React from 'react';
import { ImagePlus, Loader2, Sparkles, X } from 'lucide-react';
import '../../../styles/v2-components.css';
import '../../../styles/v2-partilhadas.css';
import { printsCount } from '../../../utils/printsText';
import { focusAfterRemove } from '../../../utils/usefulFocus';

/* Os prints de um registo, opcionais — escolher, ver, tirar e "Ler os prints":
   a Carol lê-os e preenche o formulário SEM gravar; o atleta revê e só
   depois grava (registo unificado, F2, Opção A — specs/plano-registo-plano-coach.md
   decisão 6). Só apresentação: as fotos, a leitura e a frase de resultado
   vivem em quem a usa. Extraído do GymRegistration; `accent` é a cor do
   módulo (Ginásio por omissão, Corpo, …) e `emptyExtra` uma linha a mais no
   vazio (ex.: o ecrã da Renpho que traz tudo). */
/** O botão «Ler os prints e preencher» (#106): a Carol lê e preenche, sem gravar. Também nas
    refeições, junto das fotos (com `label`/`busyLabel` próprios).
    #119 (2026-11-10, o Rui: «tem de ter muito mais destaque»): botão principal — cheio na cor do
    módulo (`accent`), largo, 14 px e com ícone; o mesmo Button do «Analisar» da barra. */
/*  v2 (lote 2, 2026-12-07): o botão discreto do v2 (.v2-btn.is-quiet: o painel, o filete, a tinta),
    com o ícone na cor do módulo, como o Button «module» do v2 já o desenhava; na prova (accent
    --race) fica cheio de âmbar com a tinta dele, como os outros botões da prova. */
const RACE_ACCENT_RE = /--(?:race|mod-prova|grad-race)\b/;

export function ReadPrintsButton({ onRead, reading = false, label: labelIn, busyLabel = 'A ler os prints…', accent = null }) {
  const label = labelIn || 'Ler e preencher';
  const color = accent || 'var(--pr-accent)';
  const race = RACE_ACCENT_RE.test(color);
  return (
    <button
      type="button"
      // aria-disabled e não disabled (17.ª crítica, P2): um botão desativado com o foco nele atirava-o
      // para o body enquanto a Carol lia.
      onClick={reading ? undefined : onRead}
      aria-disabled={reading || undefined}
      aria-busy={reading || undefined}
      data-testid="read-prints-button"
      className={`v2-btn ${race ? 'is-race' : 'is-quiet'} v2-sh-read`}
      style={race ? undefined : { '--v2-sh-accent': color }}
    >
      <span className="v2-sh-read-icon shrink-0 flex">
        {reading ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <Sparkles size={18} aria-hidden="true" />}
      </span>
      <span>{reading ? busyLabel : label}</span>
    </button>
  );
}

export default function PhotoReadSection({
  photos, maxPhotos, onSelect, onRemove, onRead, reading = false, note = null,
  // Bloco C: lidos estes prints, o botão diz «Ler outra vez», como nas refeições.
  readDone = false,
  emptyTitle = 'Prints da app de treino (opcional)',
  emptyHint = 'Hevy, Strong… Junta os ecrãs da mesma sessão e eu leio o que não escreveres abaixo.',
  emptyExtra = null, accent = 'var(--mod-ginasio-to)', inputRef = undefined,
  // Sem onRead não há botão "Ler os prints": a leitura acontece ao gravar
  // (bug #72, 2026-10-19 — «isso deveria ser automático»). autoReadNote diz isso.
  autoReadNote = null,
}) {
  return (
    <div className="mb-4" data-photo-read="" style={{ '--pr-accent': accent }}>
      {photos.length > 0 ? (
        <>
          <div className="grid grid-cols-3 gap-2 mb-2">
            {photos.map((p, i) => (
              <div key={i} className="relative aspect-square">
                <img src={p.dataUrl} className="w-full h-full object-cover rounded-xl border border-[var(--border-glass)]" alt={`Print ${i + 1}`} />
                <button
                  type="button"
                  onClick={(e) => {
                    const secao = e.currentTarget.closest('[data-photo-read]');
                    onRemove(i);
                    // 19.ª crítica: o «Remover» do print vizinho; sem prints, o campo de juntar.
                    focusAfterRemove({ scope: secao, prefix: 'Remover print ', index: i, fallback: () => secao?.querySelector('input[type="file"]') });
                  }}
                  aria-label={`Remover print ${i + 1}`}
                  className="v2-sh-photo-x tap-44 absolute -top-1.5 -right-1.5 transition"
                >
                  <span>
                    <X size={14} />
                  </span>
                </button>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-[12px] text-[var(--text-3)] v2-num">{printsCount(photos.length, maxPhotos)}</span>
          </div>
          {photos.length < maxPhotos && (
            // Neutro (19.ª crítica, P2): os botões não levam a cor da área; na corrida nova já era assim.
            <label data-testid="photo-read-add" className="flex items-center justify-center gap-2 border-2 border-dashed border-[var(--v2-ctl-bd)] rounded-xl py-3 text-center cursor-pointer hover:bg-[var(--surface-glass-hover)] transition mb-2 min-h-[44px] focus-within:ring-2 focus-within:ring-[var(--v2-focus)]">
              <input ref={inputRef} type="file" accept="image/*" multiple className="sr-only" onChange={onSelect} />
              <ImagePlus className="w-4 h-4" style={{ color: 'var(--v2-ink)' }} aria-hidden="true" />
              <span className="text-[12px] font-bold" style={{ color: 'var(--v2-ink)' }}>Juntar outro print</span>
            </label>
          )}
          {onRead ? (
            <ReadPrintsButton onRead={onRead} reading={reading} accent={accent} label={readDone ? 'Ler outra vez' : undefined} />
          ) : autoReadNote && (
            <p className="text-[11.5px] leading-relaxed text-[var(--text-2)]" data-testid="photo-auto-read-note">{autoReadNote}</p>
          )}
        </>
      ) : (
        <label className="block border-2 border-dashed border-[var(--border-glass-strong)] rounded-xl py-4 text-center cursor-pointer hover:border-[var(--border-control)] transition bg-[var(--surface-glass)] focus-within:ring-2 focus-within:ring-[var(--pr-accent)]">
          <input ref={inputRef} type="file" accept="image/*" multiple className="sr-only" onChange={onSelect} />
          <ImagePlus className="w-6 h-6 text-[var(--text-3)] mx-auto mb-2" />
          <p className="text-xs text-[var(--text-3)] font-semibold">{emptyTitle}</p>
          <p className="text-[11px] text-[var(--text-3)] mt-1 px-4">{emptyHint}</p>
          {emptyExtra && <p className="text-[11px] text-[var(--text-3)] mt-1 px-4">{emptyExtra}</p>}
        </label>
      )}
      {/* Sem prints, a nota da leitura (só notas) mostra-se junto das observações. */}
      {photos.length > 0 && (
        <p
          role="status"
          aria-live="polite"
          className="text-[12px] mt-2"
          style={{ color: note?.tone === 'warn' ? 'var(--warn)' : 'var(--text-2)' }}
        >
          {note?.text || ''}
        </p>
      )}
      {/* #119: uma leitura que falhou (rede, demora) diz-se em PT e deixa tentar outra vez ali. */}
      {photos.length > 0 && note?.retry && onRead && !reading && (
        <button type="button" onClick={onRead} data-testid="read-prints-retry"
          className="v2-act">
          Tentar outra vez
        </button>
      )}
    </div>
  );
}
