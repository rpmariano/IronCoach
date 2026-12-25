import React, { useEffect, useMemo, useRef, useState } from 'react';
import { isDesignV2 } from '../../../utils/designV2';
import { X } from 'lucide-react';
import { isFocusLost, rescueFocus, useFocusTitleOnOpen } from '../../../utils/usefulFocus';
import UnsavedChangesModal from '../UnsavedChangesModal';
import RecordConfirmation from '../RecordConfirmation';
import SaveRecordButton, { BarErrorContext } from './SaveRecordButton';
import ActionBar, { ACTION_BAR_SCROLL_PAD } from '../ActionBar';
import SaveErrorLine from '../SaveErrorLine';
import SameRecordQuestion from './SameRecordQuestion';
import { v2Accent } from './v2Accent';
import { FieldErrorContext, RevealContext, UnreadableContext, badFieldIn, focusMissingField, useBadFieldGuard } from './Field';
import '../../../styles/v2-registo-partilhado.css';

/* A moldura comum dos registos (registo unificado, specs/plano-registo-plano-coach.md
   §1, decisão 12 — feita com o Corpo, o registo mais pequeno, antes da
   Corrida). O que é igual em todos fica aqui; o que é de cada módulo
   (campos, leitura de prints, gravação) fica em quem a usa:

   · a cor do módulo (`accent`; no v2, o token do tema, ver v2Accent.js);
   · o cabeçalho — ícone, título, fechar (com o aviso se houver alterações);
   · `status`: a espera e a falha da análise, acima do formulário;
   · `busy`: o formulário bloqueado enquanto a Carol trabalha;
   · o aviso de saída, a confirmação do registo e a ActionBar fixa.

   O estado da saída vem de useRegistrationExit (passado em `exit`).
   `bare`: só a moldura, sem o cartão — o modo prova da Corrida tem o seu
   próprio desenho (cartões por secção) e traz cabeçalho e estado da análise.
   `overlays`: o que mais flutua por cima do registo (o aviso das métricas em
   falta da Corrida, o diálogo dos dados incompletos). */
export const REG_ERROR_ID = 'reg-save-error';
// Aprovado pelo Rui (2026-12-24, 20.ª crítica, P2): o aviso de saída com o limite do dia.
export const QUOTA_LEAVE_TEXT = 'Hoje já não dá para guardar. Se saíres, o que escreveste fica no rascunho para amanhã.';
/* Aprovado (revisão do bloco B, dados e registos, 2): o limite da hora, ou um limite sem âmbito. O do dia dizia
   «para amanhã», o que aqui é falso. */
export const QUOTA_HOUR_LEAVE_TEXT = 'Agora já não dá para guardar. Se saíres, o que escreveste fica no rascunho.';
/** A frase do aviso de saída para o limite: «para amanhã» só no do dia. */
export const quotaLeaveText = (quota) => (quota === 'day' ? QUOTA_LEAVE_TEXT : QUOTA_HOUR_LEAVE_TEXT);

export { focusMissingField };

export default function RegistrationShell({
  accent, icon: Icon, title, titleNote = null, exit, status = null, busy = false,
  onSaveAndLeave, isSaving = false, confirmation = null, primaryAction, children,
  // A Refeição: o cartão recorta o que sobe com o teclado, a barra sai com ele,
  // e os testes procuram o bloco dos campos pelo id.
  cardClassName = '', actionBarClassName = '', bodyTestId = undefined,
  bare = false, overlays = null, containerClassName = 'space-y-4 fade-in',
  // O cabeçalho fixo com o scroll, com o × sempre à mão: em todos os registos (14.ª crítica, P2; era só a
  // Corrida no v2, 3.ª crítica). Opcional, só quem o pede: o
  // que falta para gravar — com ele, o aviso de saída não oferece «Gravar e sair».
  stickyHeader = isDesignV2(), leaveMissing = null,
  /* `field`: o id do campo que o causou, que se marca sozinho (FieldErrorContext); `fieldErrorId`: a
     frase dele, se não for a da barra. `onClear`: corrigido o campo (ou, sem campo, ao mexer no
     formulário), a frase sai da barra. Também a de uma gravação que falhou (10.ª crítica): mudado o
     formulário, a frase e o «Tentar de novo» são de outros valores; o botão de gravar continua lá. */
  // O erro de gravar ou de validar ({ message, onRetry, retrying }): vive na barra fixa, por cima do
  // botão que o causou. No fim do formulário ficava fora do ecrã (8.ª crítica, 2026-12-12).
  error: formError = null,
  // O guardar foi travado por campos errados: quem tem erros próprios mostra-os também (a Corrida, os tempos).
  onBlocked = null,
  // A análise que falhou (<AnalysisFailure>): no mesmo sítio; o botão dela é o `primaryAction`.
  failure = null,
  /* O limite do dia (429) bateu ao guardar (20.ª crítica, P2): o aviso de saída troca «Guardar e sair», que
     voltava a falhar, por «Sair e guardar o rascunho». false, ou o âmbito: 'day' | 'hour' | true (a frase muda). */
  quota = false,
  /* A trava de depois de gravado (useSavedLock): gravado, o aviso de saída fecha-se sem perder o destino, e
     nenhum guardar volta a enviar (revisão do bloco A: «Guardar e sair» gravava a dobrar). */
  savedLock = null,
}) {
  // Um campo errado (um número ilegível, um valor impossível) trava o guardar do mesmo modo nos quatro
  // registos: a frase no campo e na barra, e o foco nele (11.ª crítica, P2).
  const { rootRef, badField, blockBadField: guard, unreadable, tries, onInput, onBlurCapture } = useBadFieldGuard();
  const blockBadField = () => { const bad = guard(); if (bad) onBlocked?.(); return bad; };
  const error = badField || formError;
  // v2 (lote 3): a cor do módulo pelo token do tema (as --mod-*-to antigas não mudam com o tema).
  const acc = v2Accent(accent);
  /* «Gravar e sair» que não gravou: o aviso de saída sai, senão tapava o erro da barra. Só depois de
     se tentar gravar (com um erro já à vista, o X continua a abrir o aviso). */
  const [leaveTry, setLeaveTry] = useState(false);
  /* A análise ao guardar (pedido do Rui, 2026-12-24): com a análise da Carol, a folha dela é a confirmação, sem o
     visto de 3 s antes (uma confirmação por gravação). Os parabéns (prova, primeiro registo, recorde) e a ação
     da corrida por print continuam primeiro, com «Continuar»; a folha vem a seguir. */
  const semVisto = !!(confirmation?.analysis && !confirmation.first && !confirmation.achievement
    && confirmation.tone !== 'race' && !confirmation.action);
  const semVistoFeitoRef = useRef(null);
  useEffect(() => {
    if (!semVisto || semVistoFeitoRef.current === confirmation) return;
    semVistoFeitoRef.current = confirmation;
    confirmation.done();
  }, [semVisto, confirmation]);
  // Um «Guardar e sair» a caminho: um segundo toque antes do primeiro render não envia outra vez.
  const leavingRef = useRef(false);
  const travado = () => !!savedLock?.isLocked();
  useEffect(() => {
    if (!leaveTry || isSaving) return;
    const falhou = !!(error?.message || failure);
    if (falhou && exit.showUnsaved) exit.cancelLeave();
    if (falhou || !exit.showUnsaved) { setLeaveTry(false); leavingRef.current = false; }
  }, [leaveTry, isSaving, error?.message, failure, exit]);
  /* Gravado: o aviso sai já, com hideUnsaved (o cancelLeave apagava o destino da saída, que a confirmação
     ainda vai cumprir). Ficava por cima de «Treino registado», com os botões outra vez ativos. */
  const savedNow = !!savedLock?.saved;
  useEffect(() => {
    if (!savedNow) { leavingRef.current = false; return; }
    if (exit.showUnsaved) exit.hideUnsaved();
    setLeaveTry(false);
  }, [savedNow, exit]);
  const errorField = error?.field || null;
  const errorId = error?.fieldErrorId || REG_ERROR_ID;
  const errorMessage = error?.fieldErrorId ? null : error?.message || null;
  const fieldError = useMemo(() => (errorField ? { field: errorField, errorId, message: errorMessage } : null), [errorField, errorId, errorMessage]);
  const clearOnChange = (e) => {
    if (!error?.message || !error.onClear) return;
    if (!errorField || e.target.id === errorField) error.onClear();
  };
  // O botão que gravava desativa-se enquanto espera e perde o foco: se a gravação falha, o foco vai
  // para a frase dela em vez de recomeçar no topo da página.
  const barRef = useRef(null);
  useFocusTitleOnOpen();
  useEffect(() => {
    if (!error?.message || isSaving || errorField) return;
    if (!isFocusLost()) return;
    barRef.current?.focus({ preventScroll: true });
  }, [error?.message, isSaving, errorField]);
  // Um botão que sai do ecrã com o toque (remover uma foto, um exercício, um aviso) levava o foco para o topo da página.
  const onClickCapture = (e) => {
    const btn = e.target.closest?.('button');
    if (btn) setTimeout(() => { if (!btn.isConnected) rescueFocus(); }, 60);
  };
  return (
    <FieldErrorContext.Provider value={fieldError}>
    <UnreadableContext.Provider value={unreadable}>
    <RevealContext.Provider value={tries}>
    {/* --focus-ring: anel de teclado na cor do módulo (handoff, "Fidelity").
        `.reg-form`: os campos viram poços e as etiquetas sobem (globals.css). */}
    <div ref={rootRef} onClickCapture={onClickCapture} onChangeCapture={clearOnChange} onInput={onInput} onBlurCapture={onBlurCapture} className={`reg-form ${containerClassName}`.trim()} style={{ '--focus-ring': acc, paddingBottom: error?.message || failure ? `calc(${ACTION_BAR_SCROLL_PAD} + ${failure ? 160 : 96}px)` : ACTION_BAR_SCROLL_PAD }}>
      {bare ? children : (
      // Sem cartão à volta (solução B): os blocos (RegistrationSection) são os
      // cartões, e um cartão dentro de outro voltava a fundir as zonas.
      <div className={cardClassName || undefined}>
        <div className={`flex items-center justify-between gap-2 mb-3 px-1${stickyHeader ? ' reg-head-sticky' : ''}`} data-testid={stickyHeader ? 'reg-head-sticky' : undefined}>
          <div className="flex items-center gap-2.5 min-w-0">
            {Icon && (
              // v2: o ícone na cor do módulo, sem a lavagem por trás.
              <span className="v2-regsh-icon">
                <Icon className="w-5 h-5" style={{ color: acc }} aria-hidden="true" />
              </span>
            )}
            {/* O h1 do ecrã (8.ª crítica): um registo tapa o separador. No v2, maiúscula só no início (2.ª crítica): «Nova corrida», «Editar refeição». */}
            <h1 className={isDesignV2() ? 'v2-regsh-title min-w-0' : 'm-0 text-lg font-bold text-[var(--text-1)] truncate'}>{isDesignV2() && typeof title === 'string' ? title.charAt(0) + title.slice(1).toLowerCase() : title}{titleNote && <span className="v2-regsh-title-note" data-testid="reg-title-note">{titleNote}</span>}</h1>
          </div>
          <button
            onClick={exit.requestClose}
            type="button"
            // v2: um quadrado de 44 px com o filete, raio 8 (como o fechar das persianas).
            className="v2-regsh-close"
            title="Fechar"
            aria-label="Fechar"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {status}

        <div data-testid={bodyTestId} className="flex flex-col gap-3" aria-busy={busy || undefined} style={busy ? { opacity: 0.45, pointerEvents: 'none' } : undefined}>
          {children}
        </div>
      </div>
      )}

      <UnsavedChangesModal
        isOpen={exit.showUnsaved}
        isSaving={isSaving}
        onSaveAndLeave={onSaveAndLeave ? () => {
          if (travado() || leavingRef.current) return;
          if (blockBadField()) { exit.cancelLeave(); return; }
          leavingRef.current = true;
          setLeaveTry(true);
          onSaveAndLeave();
        } : undefined}
        onDiscardAndLeave={exit.close}
        onKeepDraftAndLeave={quota ? () => exit.close({ keepDraft: true }) : null}
        onCancel={exit.cancelLeave}
        /* Um campo por corrigir: gravar não ia dar, por isso nem «Guardar e sair» (16.ª crítica, P2); diz-se
           o que há para corrigir, com a frase da barra. */
        missing={quota ? null : (exit.showUnsaved ? badFieldIn(rootRef.current)?.leaveSummary : null) || leaveMissing || null}
        message={quota ? quotaLeaveText(quota) : undefined}
      />

      {confirmation && !semVisto && <RecordConfirmation label={confirmation.label} tone={confirmation.tone} achievement={confirmation.achievement} first={confirmation.first} action={confirmation.action} onDone={confirmation.done} />}

      <BarErrorContext.Provider value={!!(error?.message || error?.field || failure)}>
      <ActionBar className={actionBarClassName || undefined}>
        {/* `data-bar-aside`: um botão da barra que não guarda (o «Usar 50:12» do tempo oficial, 20.ª crítica) não
            passa pelo travão: é ele que corrige o campo. */}
        <div className="contents" onClickCapture={(e) => { if (e.target.closest?.('button:not([data-bar-aside])') && (travado() || blockBadField())) { e.preventDefault(); e.stopPropagation(); } }}>
        {error?.message ? (
          <div ref={barRef} tabIndex={-1} className="w-full flex flex-col gap-2.5 outline-none">
            <SaveErrorLine id={REG_ERROR_ID} className="" message={error.message} summary={error.summary} quiet={!!errorField} />
            {/* Um só botão para repetir (11.ª crítica, P2): depois de uma falha, «Tentar de novo» toma o
                lugar do «Guardar», que faria o mesmo; ao mexer no formulário, o «Guardar» volta. */}
            {error.onRetry ? <SaveRecordButton label="Tentar de novo" onClick={error.onRetry} busy={!!error.retrying} note={false} /> : primaryAction}
          </div>
        ) : failure ? <div className="w-full flex flex-col gap-2.5">{failure}{primaryAction}</div> : primaryAction}
        </div>
      </ActionBar>
      </BarErrorContext.Provider>

      {overlays}
      <SameRecordQuestion onDismiss={() => { setLeaveTry(false); leavingRef.current = false; if (exit.showUnsaved) exit.cancelLeave(); }} />
    </div>
    </RevealContext.Provider>
    </UnreadableContext.Provider>
    </FieldErrorContext.Provider>
  );
}
