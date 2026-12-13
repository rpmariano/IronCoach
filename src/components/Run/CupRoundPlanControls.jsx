import React, { useMemo, useRef, useState } from 'react';
import { useAppStore } from '../../store';
import { Dialog } from '../shared/Sheet';
import { useToast } from '../shared/ToastProvider';
import { CupPrevisao, provaDoAtleta } from './CupBits';
import { CupLink } from './CupClassificacao';
import { intentLabel, roleReasonLabel } from '../../utils/cupCalendar';
import { cupRoundPrediction } from '../../utils/cupWeek';
import { entryDeadlineNotice } from '@formulas/cup.ts';
import '../../styles/v2-trofeu.css';

/* O papel numa jornada e o prazo de inscrição (specs/trofeu.md §4.4, Fase 3)
   — o mesmo bloco na folha da jornada (ecrã do Troféu) e no hub da prova.
   2026-09-27.

   - O papel proposto sai do mesmo cálculo da Carol (cupRoundRoles, na
     vista); o atleta aceita-o ou escolhe outro — a escolha dele manda
     (intent_source 'atleta'). "Saltar" é também "Não vou": a prova sai do
     calendário, por isso pede confirmação — também no "Aceitar: saltar".
     No hub, o salto fecha o hub: `canLeave` corre ANTES de abrir a
     confirmação (como "Não vou"/"Não fui" no CupRaceBlock — revisão da Fase
     3, aviso [c]): com os "Detalhes da prova" por gravar o navGuard pergunta
     "sair sem gravar?" e devolve false — nada abre, nada se grava. Confirmado
     o salto, `onLeave` fecha o hub antes de gravar.
   - ESCOLHER NÃO É GRAVAR (revisão da Fase 3). Nos rádios nativos as setas
     mudam a seleção e disparam `change`: gravar aí fazia de cada papel por
     onde o teclado ou o leitor de ecrã passava uma escrita com aviso, e ao
     chegar a "Saltar" abria o diálogo sem ele ter escolhido nada. Como na
     folha da jornada, o grupo só muda o rascunho e "Guardar" grava; depois
     de gravar, o foco volta ao "Mudar o papel" (o grupo fecha-se).
   - A PREVISÃO NÃO SE GRAVA (§2.6): calcula-se aqui a cada render
     (cupRoundPrediction) e mostra-se com o ícone de cálculo. Só ao lado de
     "atacar" e "controlar" — um tempo de prova ao lado de "em trote" ou
     "saltar" lia-se como um objetivo.
   - O prazo (§4.4) é a régua partilhada com o push da Fase 5
     (entryDeadlineNotice): "por jornada", "Vou", sem "Já me inscrevi", sem
     "o meu clube", data confirmada, nos próximos 7 dias.

   Os textos dizem "a jornada 3", nunca "a {nome}": o nome de uma prova não
   diz o género ("a Légua", "o Corta-mato").

   Em v2 desde o lote 3 (2026-12-07): .v2-cup-* (v2-trofeu.css), plano (vive
   dentro da folha e do bloco do hub, que já são o painel), os botões do v2. */

const INTENTS = [
  { value: 'atacar', label: 'Atacar' },
  { value: 'controlar', label: 'Controlar' },
  { value: 'trote', label: 'Em trote' },
  { value: 'saltar', label: 'Saltar' },
];

const PREDICTION_INTENTS = new Set(['atacar', 'controlar']);

const BOTAO = { minHeight: 44 };

/** "jornada 3" — o rótulo da competição e o número. */
export function jornadaDe(view, round) {
  return `${String(view?.roundLabel || 'Jornada').toLowerCase()} ${round?.round_no ?? ''}`.trim();
}

export default function CupRoundPlanControls({ view, round, canLeave, onLeave }) {
  const setCupRoundIntent = useAppStore((s) => s.setCupRoundIntent);
  const markCupEntryDone = useAppStore((s) => s.markCupEntryDone);
  const profile = useAppStore((s) => s.profile);
  const runs = useAppStore((s) => s.runs);
  const { showToast } = useToast();
  const [mudar, setMudar] = useState(false);
  // O papel escolhido no grupo e ainda por gravar (null: nada mexido).
  const [escolha, setEscolha] = useState(null);
  const [confirmarSaltar, setConfirmarSaltar] = useState(false);
  const [busy, setBusy] = useState(null); // 'papel' | 'saltar' | 'inscricao' | null
  const mudarRef = useRef(null);
  const grupoRef = useRef(null);

  const proposto = round?.role?.intent && intentLabel(round.role.intent) ? round.role.intent : null;
  const escolhido = round?.participation?.intent != null && round.participation.intent_source === 'atleta' && intentLabel(round.participation.intent)
    ? round.participation.intent
    : null;
  const efetivo = escolhido || proposto;
  const previsao = useMemo(
    () => (round && PREDICTION_INTENTS.has(efetivo) ? cupRoundPrediction(round, profile, runs) : null),
    [round, efetivo, profile, runs],
  );

  if (!view?.enrollment || !round) return null;

  const which = jornadaDe(view, round);
  const razao = roleReasonLabel(round.role, view);

  const gravarPapel = async (intent) => {
    setBusy('papel');
    const res = await setCupRoundIntent(round.id, intent);
    setBusy(null);
    if (!res?.ok) {
      showToast(res?.error?.message || 'Não foi possível guardar o papel.', 'error');
      // O "Guardar" estava a gravar (desativado): o foco volta ao grupo.
      grupoRef.current?.querySelector('input:checked')?.focus();
      return;
    }
    setMudar(false);
    setEscolha(null);
    showToast(`Papel na ${which}: ${intentLabel(intent)}.`, 'success');
    // O grupo e o botão que gravou desaparecem: o foco não cai no body.
    mudarRef.current?.focus();
  };

  // O salto (no hub) fecha o hub: pergunta-se primeiro se pode sair —
  // recusado, a confirmação nem abre.
  const pedirSaltar = () => {
    if (canLeave && canLeave() === false) return;
    setConfirmarSaltar(true);
  };

  const guardarEscolha = () => {
    if (!escolha || busy) return;
    if (escolha === 'saltar') pedirSaltar();
    else gravarPapel(escolha);
  };

  const saltar = async () => {
    setBusy('saltar');
    // No hub, a prova vai sair do calendário: fecha-se antes de gravar (já
    // se perguntou se podia, antes de abrir a confirmação).
    onLeave?.();
    const res = await setCupRoundIntent(round.id, 'saltar');
    if (!onLeave) { setBusy(null); setConfirmarSaltar(false); }
    if (!res?.ok) { showToast(res?.error?.message || 'Não foi possível guardar.', 'error'); return; }
    showToast(`A ${which} ficou como «Não vou».`, 'success');
  };

  const marcarInscricao = async (done) => {
    setBusy('inscricao');
    const res = await markCupEntryDone(round.id, done);
    setBusy(null);
    if (!res?.ok) showToast(res?.error?.message || 'Não foi possível guardar.', 'error');
  };

  // O prazo, calculado agora (o relógio real, não o dia da vista).
  const notice = entryDeadlineNotice({
    entryMode: view.edition?.entry_mode ?? null,
    entryBy: view.enrollment.entry_by ?? null,
    decision: round.participation?.decision ?? null,
    entryDoneAt: round.participation?.entry_done_at ?? null,
    dateStatus: round.date_status ?? null,
    deadlineAt: round.entry_deadline_at ?? null,
    now: new Date(),
    timeZone: view.edition?.time_zone ?? null,
  });
  const day = typeof round.date === 'string' ? round.date.slice(0, 10) : null;
  const jaInscrito = !!round.participation?.entry_done_at
    && view.edition?.entry_mode === 'por_jornada'
    && view.enrollment.entry_by !== 'clube'
    && round.participation?.decision === 'vou'
    && !!day && day >= (view.today || '');

  const numeroPrevisto = previsao ? <>{' · '}<CupPrevisao label={previsao.label} /></> : null;

  return (
    <div className="v2-cup-stack" data-testid="cup-plano">
      {escolhido ? (
        <>
          <p className="v2-cup-p is-ink" data-testid="cup-plano-papel">
            O teu papel: <b>{intentLabel(escolhido)}</b>{numeroPrevisto}
          </p>
          {proposto && proposto !== escolhido && (
            <p className="v2-cup-note">
              Pelas contas era {intentLabel(proposto)}{razao ? ` (${razao})` : ''}. A escolha é tua.
            </p>
          )}
        </>
      ) : proposto ? (
        <>
          <p className="v2-cup-p is-ink" data-testid="cup-plano-papel">
            Pelas contas: <b>{intentLabel(proposto)}</b>{numeroPrevisto}
          </p>
          {razao && (
            <p className="v2-cup-note">{razao}</p>
          )}
        </>
      ) : (
        <p className="v2-cup-p" data-testid="cup-plano-papel">
          Ainda sem papel proposto para esta {String(view.roundLabel || 'Jornada').toLowerCase()}.
        </p>
      )}

      <div className="v2-cup-row">
        {!escolhido && proposto && (
          <button
            type="button"
            className="v2-cup-btn"
            style={BOTAO}
            data-testid="cup-aceitar-papel"
            disabled={busy === 'papel' && !mudar}
            aria-busy={(busy === 'papel' && !mudar) || undefined}
            // "Saltar" é também "Não vou": aceitá-lo passa pela mesma
            // confirmação do "Mudar o papel" (revisão da Fase 3, aviso [a]).
            onClick={() => (proposto === 'saltar' ? pedirSaltar() : gravarPapel(proposto))}
          >
            Aceitar: {intentLabel(proposto)}
          </button>
        )}
        <button
          ref={mudarRef}
          type="button"
          className="v2-cup-btn is-quiet"
          style={BOTAO}
          data-testid="cup-mudar-papel"
          aria-expanded={mudar}
          onClick={() => { setMudar((m) => !m); setEscolha(null); }}
        >
          {escolhido || proposto ? 'Mudar o papel' : 'Escolher o papel'}
        </button>
      </div>

      {mudar && (
        <div className="v2-cup-stack">
          <div ref={grupoRef} role="radiogroup" aria-label={`Papel na ${which}`} className="v2-cup-seg is-grid" data-testid="cup-papeis">
            {INTENTS.map((opt) => {
              const id = `cup-papel-${round.id}-${opt.value}`;
              const checked = (escolha ?? efetivo) === opt.value;
              return (
                <label
                  key={opt.value}
                  htmlFor={id}
                  data-testid={`cup-papel-${opt.value}`}
                  className={`v2-cup-opt${checked ? ' is-on' : ''}`}
                  style={{ minHeight: 44 }}
                >
                  <input
                    id={id}
                    type="radio"
                    name={`cup-papel-${round.id}`}
                    checked={checked}
                    onChange={() => setEscolha(opt.value)}
                  />
                  <span>
                    {opt.label}{opt.value === proposto ? ' (proposto)' : ''}
                  </span>
                </label>
              );
            })}
          </div>
          {/* Só com uma escolha diferente da que está gravada. */}
          {escolha != null && escolha !== escolhido && (
            <div className="v2-cup-row">
              <button
                type="button"
                className="v2-cup-btn"
                style={BOTAO}
                data-testid="cup-papel-guardar"
                disabled={busy === 'papel'}
                aria-busy={busy === 'papel' || undefined}
                onClick={guardarEscolha}
              >
                Guardar: {intentLabel(escolha)}
              </button>
            </div>
          )}
        </div>
      )}

      {notice && (
        <div className="v2-cup-stack is-tight" data-testid="cup-prazo" style={{ marginTop: 4 }}>
          <p className="v2-cup-warn">
            A inscrição fecha {notice.whenLabel}.
          </p>
          <div className="v2-cup-row">
            {view.edition?.entry_url && (
              <CupLink href={view.edition.entry_url} label="Inscrever-me" srLabel={`Inscrever-me na ${which}`} testId="cup-inscrever-link" />
            )}
            <button
              type="button"
              className="v2-cup-btn is-quiet"
              style={BOTAO}
              data-testid="cup-ja-inscrevi"
              disabled={busy === 'inscricao'}
              aria-busy={busy === 'inscricao' || undefined}
              onClick={() => marcarInscricao(true)}
            >
              Já me inscrevi
            </button>
          </div>
        </div>
      )}
      {!notice && jaInscrito && (
        <div className="v2-cup-row" data-testid="cup-inscrito" style={{ marginTop: 4 }}>
          <span className="v2-cup-ok">
            <span aria-hidden="true">✓ </span>Já te inscreveste.
          </span>
          <button
            type="button"
            className="v2-cup-act"
            style={BOTAO}
            data-testid="cup-desfazer-inscricao"
            aria-label={`Desfazer: ainda não me inscrevi na ${which}`}
            disabled={busy === 'inscricao'}
            aria-busy={busy === 'inscricao' || undefined}
            onClick={() => marcarInscricao(false)}
          >
            Desfazer
          </button>
        </div>
      )}

      {confirmarSaltar && (
        <Dialog
          title={`Saltar a ${which}?`}
          tone="warn"
          onClose={() => setConfirmarSaltar(false)}
          testId="cup-saltar-dialog"
          actions={(
            <>
              <button type="button" className="v2-cup-btn is-danger is-grow" disabled={busy === 'saltar'} aria-busy={busy === 'saltar' || undefined} onClick={saltar} data-testid="cup-saltar-confirmar">Saltar</button>
              <button type="button" className="v2-cup-btn is-quiet is-grow" disabled={busy === 'saltar'} onClick={() => setConfirmarSaltar(false)} data-testid="cup-saltar-cancelar">Cancelar</button>
            </>
          )}
        >
          <p className="v2-cup-p">
            {provaDoAtleta(round)
              ? `Fica «Não vou». A prova já era tua antes da ${String(view.roundLabel || 'Jornada').toLowerCase()}: não sai do calendário, volta a ser uma prova normal. Podes voltar a dizer «Vou» enquanto não passar.`
              : 'Sai do calendário e fica «Não vou». Podes voltar a dizer «Vou» enquanto não passar.'}
          </p>
        </Dialog>
      )}
    </div>
  );
}
