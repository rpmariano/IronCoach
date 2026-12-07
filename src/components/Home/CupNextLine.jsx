import React from 'react';
import { ChevronRight } from 'lucide-react';
import { CupStatus } from '../Run/CupBits';
import { baseStatusOf, courseLine } from '../Run/CupListBlock';
import { intentLabel, roundDateText } from '../../utils/cupCalendar';
import { daysUntil } from '../../utils/raceList';
import '../../styles/v2-inicio-pecas.css';

/* A próxima jornada do Troféu no Início (specs/trofeu.md §4.3 — Fase 3,
   2026-09-27). As jornadas que não foram promovidas não contam como "a
   próxima prova" (onze provas secundárias a passar à frente da principal não
   diziam para onde ele vai); no lugar delas, uma linha — "Troféu · próxima
   jornada" — ou, quando não há outra prova nenhuma, o cartão inteiro é a
   próxima jornada.

   A linha não é âmbar: o âmbar é da prova. O cartão da jornada, quando o
   cartão é ela, tem o âmbar no rótulo, como o nome de uma prova.

   Em v2 desde o lote 2 (2026-12-07): classes .v2-inp-cup-* (v2-inicio-pecas.css),
   só tokens, rótulos em frase e os números em Barlow (.v2-num).

   Nada disto aparece sem inscrição: quem monta (Home/RaceCard.jsx) só o
   desenha com o `listing` de useCupListing. */

const plural = (label) => `${label}s`;

/** A frase do leitor de ecrã: "Troféu de Cascais, próxima jornada: Jornada
 *  3, Corrida CCD, domingo, 24 de janeiro. Próxima: Vou, controlar, daqui a
 *  4 dias." */
function ariaOf(view, round) {
  const l = (view.roundLabel || 'Jornada').toLowerCase();
  return `${view.shortName}, próxima ${l}: ${round.status?.ariaLabel || ''}`.trim();
}

// "✓ Vou · controlar · 7,4 km às 9h30": o estado (sem o "Próxima", que o
// rótulo já diz), o papel só com "Vou", e o percurso.
function statusLine(view, round) {
  const base = baseStatusOf(round, view);
  const rest = [base?.key === 'vou' ? intentLabel(round.intent) : null, courseLine(round)].filter(Boolean).join(' · ');
  return (
    <>
      <CupStatus status={base} showDetail={false} />
      {rest ? <span className="v2-inp-cup-rest">{` · ${rest}`}</span> : null}
    </>
  );
}

/** A linha do Troféu, acima de "Todas as provas".
 *  `round`: a jornada a mostrar — a próxima que ainda não está dita
 *  (quem monta escolhe-a, nextRoundApart); null quando não há nenhuma.
 *  `loading`: há pista de inscrição e a vista ainda está a chegar.
 *  `onOpen(round | null)`: com a jornada abre-a (o hub, ou o Troféu sem
 *  prova); sem ela, o ecrã do Troféu. */
export default function CupNextLine({ view, round = null, loading = false, onOpen }) {
  const shortName = view?.shortName || 'Troféu';
  const ready = !!view?.catalogReady;

  // A ler: a linha diz-o, sem ser botão (ainda não há para onde ir). É um
  // estado: role="status" (revisão da Fase 3, aviso [e]) — o leitor de
  // ecrã ouve-o sem o foco lá ir.
  if (!view || (loading && !ready)) {
    return (
      <div role="status" data-testid="race-card-cup-line" data-state="loading" className="v2-inp-cup-line is-loading">
        {`${shortName} · a ler o calendário…`}
      </div>
    );
  }

  if (!ready || !round) {
    // Há jornadas pela frente, mas todas já estão ditas (a do próprio dia,
    // uma promovida a principal): a linha não as repete.
    if (ready && view.nextRound) return null;
    const l = plural((view.roundLabel || 'Jornada').toLowerCase());
    const count = (view.rounds || []).filter((r) => r.date_status !== 'cancelada').length;
    const texto = view.catalogStatus === 'erro'
      ? `${shortName} · não consegui ler o calendário`
      : count > 0 ? `${shortName} · sem mais ${l} esta época` : `${shortName} · calendário por sair`;
    return (
      <button
        type="button"
        data-testid="race-card-cup-line"
        data-state="sem-proxima"
        onClick={(e) => { e.stopPropagation(); onOpen?.(null); }}
        className="v2-inp-cup-line"
      >
        <span className="v2-inp-cup-txt">{texto}</span>
        <ChevronRight size={16} aria-hidden="true" className="v2-inp-cup-go" />
      </button>
    );
  }

  const l = (view.roundLabel || 'Jornada').toLowerCase();
  // A mudança de data não se vê nesta linha curta, e o aria-label tapava-a:
  // vai para a descrição do botão (revisão da Fase 3, aviso [e]).
  const mudancaId = round.dateChange?.label ? `race-card-cup-line-${round.id}-mudanca` : undefined;
  return (
    <button
      type="button"
      data-testid="race-card-cup-line"
      data-state="proxima"
      aria-label={ariaOf(view, round)}
      aria-describedby={mudancaId}
      onClick={(e) => { e.stopPropagation(); onOpen?.(round); }}
      className="v2-inp-cup-line is-next"
    >
      {mudancaId && <span id={mudancaId} className="sr-only">{round.dateChange.label}</span>}
      <span className="v2-inp-cup-txt">
        <span className="v2-inp-cup-k">{`${shortName} · próxima ${l}`}</span>
        <span className="v2-inp-cup-t">{`${round.chip} ${round.name || ''} · ${roundDateText(round, view.today)}`}</span>
        <span className="v2-inp-cup-s">{statusLine(view, round)}</span>
      </span>
      <ChevronRight size={16} aria-hidden="true" className="v2-inp-cup-go" />
    </button>
  );
}

/** O cartão quando não há outra prova: a próxima jornada (`round`, a mesma
 *  régua da linha) é o "para onde vou". O mesmo toque da linha; "Todas as
 *  provas" continua (`footer`). */
export function CupNextCard({ view, round = null, onOpen, footer = null }) {
  if (!view || !round) return null;
  const l = (view.roundLabel || 'Jornada').toLowerCase();
  const day = round.date_status !== 'adiada' && typeof round.date === 'string' ? round.date.slice(0, 10) : null;
  const days = day && view.today ? Math.max(0, daysUntil(day, view.today)) : null;
  const sub = [roundDateText(round, view.today), courseLine(round)].filter(Boolean).join(' · ');
  const base = baseStatusOf(round, view);
  // A mudança de data vê-se no cartão, mas o aria-label tapava-a: entra na
  // descrição do botão (revisão da Fase 3, aviso [e]).
  const mudancaId = round.dateChange?.label ? `race-card-cup-${round.id}-mudanca` : undefined;
  return (
    <section className="v2-inp-cupcard" data-testid="race-card-cup">
      <button
        type="button"
        data-testid="race-card-cup-body"
        aria-label={ariaOf(view, round)}
        aria-describedby={mudancaId}
        onClick={() => onOpen?.(round)}
        className="v2-inp-cupcard-body"
      >
        <span className="v2-inp-cupcard-head">
          <span className="v2-inp-cupcard-main">
            <span className="v2-inp-cupcard-k">{`${view.shortName} · próxima ${l}`}</span>
            <span className="v2-inp-cupcard-t">{`${round.chip} · ${round.name || ''}`}</span>
            {sub && <span className="v2-inp-cupcard-s">{sub}</span>}
          </span>
          {days != null ? (
            <span className="v2-inp-cupcard-days" data-testid="race-card-cup-days">
              <b className="v2-num">{days}</b>
              <span>{days === 1 ? 'dia' : 'dias'}</span>
            </span>
          ) : (
            <ChevronRight size={20} aria-hidden="true" className="v2-inp-cup-go" />
          )}
        </span>
        <span className="v2-inp-cupcard-status">
          <CupStatus status={base} />
        </span>
        {mudancaId && (
          <span id={mudancaId} className="v2-inp-cupcard-change">{round.dateChange.label}</span>
        )}
      </button>
      {footer}
    </section>
  );
}
