import React from 'react';
import { Calculator } from 'lucide-react';
import { Dialog } from '../shared/Sheet';
import { dataLonga } from '../../utils/cupCalendar';
import '../../styles/v2-trofeu.css';

/* As peças pequenas do calendário do Troféu (specs/trofeu.md §4.3–§4.5,
   Fase 3), as mesmas em todos os ecrãs: o estado de uma jornada, a previsão
   calculada, o chip "J3" e a confirmação do "Não fui". 2026-09-27.

   Em v2 desde o lote 3 (2026-12-07): classes .v2-cup-* (v2-trofeu.css), só
   tokens, o chip em texto (sem pílula nem maiúsculas), os botões do v2.

   Acessibilidade (§4.3): o estado vai SEMPRE em texto, com o ícone ao lado
   (escondido do leitor de ecrã — o texto já o diz), nunca só pela cor; o
   chip "J3" lê-se "Jornada 3"; a previsão diz ao leitor que é calculada. */

/** O estado de uma jornada (cupRoundStatus): ícone + texto, e o detalhe. */
export function CupStatus({ status, showDetail = true, className = '', style }) {
  if (!status) return null;
  return (
    <span className={`v2-cup-status ${className}`.trim()} style={style} data-testid="cup-status" data-status={status.key}>
      <span aria-hidden="true" className="v2-cup-status-i" style={{ color: status.color }}>{status.icon}</span>
      <span className="v2-cup-status-t">
        <span className="v2-cup-status-l" style={{ color: status.color }}>{status.label}</span>
        {showDetail && status.detail ? <span className="v2-cup-status-d"> · {status.detail}</span> : null}
      </span>
    </span>
  );
}

/** A previsão de tempo, com o ícone de cálculo. Nunca se grava (§2.6). */
export function CupPrevisao({ label, className = '' }) {
  if (!label) return null;
  return (
    <span
      className={`v2-cup-prev ${className}`.trim()}
      title="Previsão calculada pelo teu treino, não fica guardada"
      data-testid="cup-previsao"
    >
      <Calculator size={13} aria-hidden="true" />
      <span><span className="sr-only">previsão calculada: </span>{label}</span>
    </span>
  );
}

/** O chip "J3" (no tom da prova). */
export function JornadaChip({ chip, roundNo, roundLabel = 'Jornada' }) {
  if (!chip) return null;
  return (
    <span className="v2-cup-chip" data-testid="cup-jornada-chip">
      <span aria-hidden="true">{chip}</span>
      <span className="sr-only">{`${roundLabel} ${roundNo ?? ''}`.trim()}</span>
    </span>
  );
}

/** Um aviso (o clube escolhido, a privacidade, um erro): o título e o texto,
 *  com o filete na cor do tom. Um erro interrompe (role="alert"); o resto é
 *  estado (role="status"), como o Warning de sempre. */
export function CupAviso({ tone = 'warn', title, children, testId, className = '' }) {
  const t = tone === 'ok' || tone === 'danger' ? tone : 'warn';
  return (
    <div role={t === 'danger' ? 'alert' : 'status'} data-testid={testId} className={`v2-cup-aviso${t === 'warn' ? '' : ` is-${t}`} ${className}`.trim()}>
      {title && <p className="v2-cup-aviso-t">{title}</p>}
      <p className="v2-cup-aviso-p">{children}</p>
    </div>
  );
}

/** A prova da jornada é do próprio atleta: já a tinha marcada nesse dia e a
 *  sincronização ligou-a à jornada (race_events.cup_link_origin, §3.5).
 *  Quando a jornada deixa de a pedir ("Não vou", "Saltar", "Não fui"), essa
 *  NÃO se apaga — desliga-se e volta a ser a prova dele, como era
 *  (cup_release_race, M1). Só a que a sincronização criou sai. Os textos
 *  das confirmações dizem o que vai mesmo acontecer. */
export function provaDoAtleta(round) {
  return round?.race?.cup_link_origin != null;
}

/** A confirmação do "Não fui" (§4.5): grava 'nao_fui' e a prova sai das
 *  provas dele — ou, se já era dele antes da jornada (provaDoAtleta), volta
 *  a ser uma prova normal. O título diz o rótulo e o número ("Não foste à
 *  jornada 2?") — o nome da prova não diz o género ("à Légua", "ao
 *  Corta-mato"); o nome e a data vão logo a seguir. */
export function CupNaoFuiDialog({ round, roundLabel = 'Jornada', busy = false, onConfirm, onClose }) {
  if (!round) return null;
  const rotulo = String(roundLabel || 'Jornada').toLowerCase();
  const which = `${rotulo} ${round.round_no ?? ''}`.trim();
  const quando = dataLonga(round.date);
  return (
    <Dialog
      title={`Não foste à ${which}?`}
      tone="danger"
      onClose={onClose}
      testId="cup-nao-fui-dialog"
      actions={(
        <>
          <button type="button" className="v2-cup-btn is-danger is-grow" disabled={busy} aria-busy={busy || undefined} onClick={onConfirm} data-testid="cup-nao-fui-confirmar">
            Não fui
          </button>
          <button type="button" className="v2-cup-btn is-quiet is-grow" disabled={busy} onClick={onClose} data-testid="cup-nao-fui-cancelar">
            Cancelar
          </button>
        </>
      )}
    >
      {(round.name || quando) && (
        <p className="v2-cup-strong">
          {[round.name, quando].filter(Boolean).join(' · ')}
        </p>
      )}
      <p className="v2-cup-p" data-testid="cup-nao-fui-texto">
        {provaDoAtleta(round)
          ? `A ${rotulo} fica como «Não fui». A prova já era tua antes da ${rotulo}: não se elimina, volta a ser uma prova normal (podes eliminá-la no hub dela). Se afinal correste, usa «Registar».`
          : `A prova sai das tuas provas e a ${rotulo} fica como «Não fui». Se afinal correste, usa «Registar».`}
      </p>
    </Dialog>
  );
}

export default CupStatus;
