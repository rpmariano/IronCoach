import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { pt } from 'date-fns/locale';
import { useAppStore } from '../../store';
import { Sheet, Dialog, useEscapeClose } from '../shared/Sheet';
import { useToast } from '../shared/ToastProvider';
import { CUP_CLASSIFICACAO_PRIVACIDADE, CUP_DORSAL_AJUDA, SEASON_GOALS } from './CupEnrollmentScreen';
import { distanciaLabel, editionTitle } from './CupDoorCard';
import { CupAviso, CupNaoFuiDialog, CupStatus, JornadaChip } from './CupBits';
import CupClassificacao, { CUP_CLASSIFICACAO_TITULO_ID, CupLink, clubeLabel } from './CupClassificacao';
import CupJornadaSheet from './CupJornadaSheet';
import CupMatchPrompt, { CupStandingPrompt, MATCH_ISSUE_TEXT } from './CupMatchPrompt';
import { roundDateText } from '../../utils/cupCalendar';
import { useCupDateChangeSeen } from '../../utils/useCupDateChangeSeen';
import { enrollmentChoiceError } from '@formulas/cup.ts';
import '../../styles/v2-perfil-seccoes.css';
import '../../styles/v2-trofeu.css';

/* O ecrã do Troféu (specs/trofeu.md §4.3). Fase 1 (2026-09-26): cabeçalho,
   a lista de jornadas pré-marcada onde só "Confirmar" grava, o contador dos
   70% e "Gerir inscrição". Fase 3 (2026-09-27): o calendário e a
   classificação.

   DOIS MODOS.
   - 'decidir' — a lista pré-marcada da Fase 1, tal como estava (três
     opções por jornada, só "Confirmar" grava). Abre-se aqui logo a seguir à
     inscrição e sempre que há jornadas pré-marcadas por confirmar (§4.3:
     "logo a seguir à inscrição e sempre que sai o calendário"). "Decidir
     depois", ou um "Confirmar" que não deixa nada pendente, passam ao
     calendário.
   - 'calendario' — uma linha por jornada, com o estado SEMPRE em texto e
     num de quatro ícones (✓ ▸ ✕ ⋯, nunca só cor), uma frase por linha para
     o leitor de ecrã e alvos de 56/44 px (§4.3). A régua do estado é a de
     utils/cupCalendar.js, a mesma da lista de Provas, do hub e do Início.
     Tocar numa linha abre a folha da jornada (CupJornadaSheet); nas que já
     passaram, "Registar" e "Não fui" ficam à mão, fora do botão da linha.
     Por baixo, a classificação — só a linha dele e o total do clube dele.

   `initialMode` e `focusRoundId` chegam de Provas (o "+N no calendário", a
   migalha do hub, a linha do Início): o modo com que abre e a jornada cuja
   folha abre logo. `initialMode` 'gerir' (Fase 4: o "Rever o dorsal" do
   hub) abre o calendário com o "Gerir inscrição" aberto.

   FASE 4 (2026-09-27). A 1.ª correspondência de cada edição com a
   classificação oficial pergunta-se logo a seguir ao cabeçalho ("És tu?",
   CupMatchPrompt — a mais antiga por confirmar, e quantas mais há); a linha
   da jornada diz "Resultado por confirmar — és tu?" ou a frase de falha.
   Ao abrir, o foco vai para o título (e volta, ao fechar, para onde
   estava); a mudança de data de cada linha entra na descrição do botão
   (aria-describedby), porque o aria-label da linha a tapava. A linha dele
   na classificação GERAL achada pela chave alternativa (o nome do meio)
   também se pergunta aqui ("És tu? 12.º M40 na geral · 43 pontos",
   CupStandingPrompt).

   Em v2 desde o lote 3 (2026-12-07): o ecrã inteiro do v2 (.v2-pfs-screen,
   v2-perfil-seccoes.css), as secções em painéis planos e as jornadas em
   linhas com filete dentro de um só painel (.v2-cup-*, v2-trofeu.css), os
   rótulos em frase, os números em Barlow, os botões do v2. «Sair do Troféu»
   diz o que faz também no diálogo. */

const diaLabel = (iso) => {
  try { return format(parseISO(iso), 'dd MMM', { locale: pt }).replace('.', ''); } catch { return ''; }
};

const DECISOES = [
  { value: 'vou', label: 'Vou', icon: '✓', color: 'var(--ok)' },
  { value: 'nao_vou', label: 'Não vou', icon: '✕', color: 'var(--danger)' },
  { value: 'nao_sei', label: 'Ainda não sei', icon: '?', color: 'var(--text-3)' },
];

const baseDecision = (round) => round.participation?.decision ?? round.suggestion?.decision ?? null;
// Só se decide "Vou" numa jornada com data, não cancelada e que não passou
// (depois do dia criava uma prova agendada no passado — revisão pré-deploy
// da Fase 1; o "Registar" das passadas é outra coisa, ver CalendarioRow).
const aplicavel = (round) => !!round.date && round.date_status !== 'cancelada' && round.suggestion?.reason !== 'passada';

/** As jornadas com uma escolha por gravar (rascunho ou pré-marcação). */
function pendentesDe(rounds, draft) {
  const efetiva = (r) => (r.id in draft ? draft[r.id] : baseDecision(r));
  return (rounds || []).filter((r) => aplicavel(r) && efetiva(r) !== (r.participation?.decision ?? null));
}

/* Uma jornada da lista pré-marcada. `decision` é o valor EFETIVO (rascunho
   local ou o que já está gravado) — nada aqui grava; só o "Confirmar" do
   ecrã pai o faz. */
function JornadaRow({ round, decision, onChange, roundLabel }) {
  const semData = !round.date;
  const cancelada = round.date_status === 'cancelada';
  // Já passou: não se decide "Vou" depois do dia — criava uma prova agendada
  // no passado. O "Não fui"/"Registar" chega na Fase 3 (revisão pré-deploy
  // da Fase 1, 2026-09-26).
  const passada = !cancelada && round.suggestion?.reason === 'passada';
  const distancia = distanciaLabel(round.course?.distance_m);
  const groupName = `jornada-${round.id}`;

  return (
    <div className="v2-cup-cal v2-cup-dec" data-testid={`cup-jornada-${round.id}`}>
      <span className={`v2-cup-dec-t${cancelada ? ' is-off' : ''}`}>
        {roundLabel} {round.round_no ?? ''} · {round.name || 'Jornada'}
      </span>
      <span className="v2-cup-dec-m">
        {cancelada ? 'Cancelada' : semData ? 'Data a anunciar' : `${diaLabel(round.date)}${passada ? ' (já passou)' : round.date_status === 'provavel' ? ' (provável)' : ''}`}
        {distancia ? ` · ${distancia}` : ''}
      </span>

      {round.suggestion?.reason === 'principal' && (
        <p className="v2-cup-warn">
          <span aria-hidden="true">⚠ </span>Dia da tua {round.suggestion.principal?.name || 'prova principal'} (principal)
        </p>
      )}

      {!cancelada && !semData && !passada && (
        <div role="radiogroup" aria-label={`Decisão para ${round.name || 'a jornada'} de ${diaLabel(round.date)}`} className="v2-cup-seg">
          {DECISOES.map((d) => {
            const id = `${groupName}-${d.value}`;
            const checked = decision === d.value;
            return (
              <label
                key={d.value}
                htmlFor={id}
                data-testid={`cup-jornada-${round.id}-${d.value}`}
                className={`v2-cup-opt${checked ? ' is-on' : ''}`}
                style={{ minHeight: 44 }}
              >
                <input
                  id={id}
                  type="radio"
                  name={groupName}
                  checked={checked}
                  onChange={() => onChange(round.id, d.value)}
                />
                <span aria-hidden="true" className="v2-cup-opt-i" style={{ color: d.color }}>{d.icon}</span>
                <span>{d.label}</span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* Uma linha do calendário (§4.3): um botão só (56 px) que abre a folha da
   jornada, com a frase inteira para o leitor de ecrã; o estado vai em texto
   e num dos quatro ícones — o círculo à volta é decoração. "Registar" e
   "Não fui" (só nas que já passaram) ficam numa fila à parte: nunca um
   botão dentro de outro. */
function CalendarioRow({ round, today, roundLabel, onOpen, onRegistar, onNaoFui, registando }) {
  const s = round.status;
  if (!s) return null;
  const acoes = s.actions || [];
  // "a jornada 2, Corta-mato do NAZA" — o botão fora da linha diz de qual é.
  const qual = [`${String(roundLabel || 'Jornada').toLowerCase()} ${round.round_no ?? ''}`.trim(), round.name].filter(Boolean).join(', ');
  // O que o aria-label da linha não diz: a mudança de data e a
  // correspondência com a classificação oficial (Fase 4).
  const mudancaId = round.dateChange ? `cup-cal-${round.id}-mudanca` : null;
  const correspondencia = round.proposal
    ? 'Resultado por confirmar: és tu?'
    : round.matchIssue ? MATCH_ISSUE_TEXT[round.matchIssue] || null : null;
  const correspondenciaId = correspondencia ? `cup-cal-${round.id}-correspondencia` : null;
  const describedBy = [mudancaId, correspondenciaId].filter(Boolean).join(' ') || undefined;
  return (
    <div className="v2-cup-cal" data-testid={`cup-cal-${round.id}`} data-status={s.key}>
      <button
        type="button"
        onClick={() => onOpen(round.id)}
        aria-label={s.ariaLabel}
        aria-describedby={describedBy}
        data-testid={`cup-cal-${round.id}-abrir`}
        className="v2-cup-cal-btn"
        style={{ minHeight: 56 }}
      >
        <span aria-hidden="true" className="v2-cup-cal-i" style={{ color: s.color }}>
          {s.icon}
        </span>
        <span className="v2-cup-cal-txt">
          <span className="v2-cup-cal-top">
            <JornadaChip chip={round.chip} roundNo={round.round_no} />
            <span className="v2-cup-cal-date">{roundDateText(round, today)}</span>
            <span className={`v2-cup-cal-name${s.key === 'cancelada' ? ' is-off' : ''}`}>
              {round.name || ''}
            </span>
          </span>
          <span className="v2-cup-cal-st">
            <CupStatus status={s} />
          </span>
          {round.dateChange && (
            <span id={mudancaId} className="v2-cup-cal-x">{round.dateChange.label}</span>
          )}
          {correspondencia && (
            <span
              id={correspondenciaId}
              data-testid={`cup-cal-${round.id}-correspondencia`}
              className={`v2-cup-cal-x${round.proposal ? ' is-race' : ''}`}
            >
              {correspondencia}
            </span>
          )}
        </span>
        <ChevronRight size={16} aria-hidden="true" className="v2-cup-go" />
      </button>
      {acoes.length > 0 && (
        <div className="v2-cup-cal-acts">
          {acoes.includes('registar') && (
            <button
              type="button"
              className="v2-cup-btn"
              style={{ minHeight: 44 }}
              data-testid={`cup-cal-${round.id}-registar`}
              aria-label={`Registar a ${qual}`}
              disabled={registando}
              aria-busy={registando || undefined}
              onClick={() => onRegistar(round)}
            >
              Registar
            </button>
          )}
          {acoes.includes('nao_fui') && (
            <button
              type="button"
              className="v2-cup-btn is-quiet"
              style={{ minHeight: 44 }}
              data-testid={`cup-cal-${round.id}-nao-fui`}
              aria-label={`Não fui à ${qual}`}
              onClick={() => onNaoFui(round)}
            >
              Não fui
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/* O calendário ainda não saiu: diz-se, e "Avisa-me quando sair" liga só
   esse aviso (§4.2). */
function SemCalendario({ enrollment, onToggle }) {
  return (
    <section className="v2-cup-sec v2-cup-stack" data-testid="cup-trofeu-sem-calendario">
      <p className="v2-cup-p">
        Ainda não saiu o calendário desta edição.
      </p>
      <label htmlFor="cup-notify-calendar" className="v2-cup-check" style={{ minHeight: 44 }}>
        <input
          id="cup-notify-calendar"
          type="checkbox"
          checked={!!enrollment.notify_calendar}
          onChange={(e) => onToggle(e.target.checked)}
        />
        <span>Avisa-me quando sair</span>
      </label>
    </section>
  );
}

/* "Gerir inscrição" — mudar clube/dorsal, sair com confirmação (§4.3). */
function GerirInscricaoSheet({ view, onClose, onLeft }) {
  const { updateEnrollment, leaveCup } = useAppStore();
  const { showToast } = useToast();
  const enrollment = view.enrollment;
  const teams = view.teams || [];
  const [teamId, setTeamId] = useState(enrollment.team_id || null);
  const [outroClube, setOutroClube] = useState(!!enrollment.team_other && !enrollment.team_id);
  const [teamOther, setTeamOther] = useState(enrollment.team_other || '');
  const [bib, setBib] = useState(enrollment.bib || '');
  const [aGravar, setAGravar] = useState(false);
  const [aSair, setASair] = useState(false);
  const [confirmarSaida, setConfirmarSaida] = useState(false);
  const [erro, setErro] = useState(null);

  const choice = { team_id: outroClube ? null : teamId, team_other: outroClube ? teamOther : null, is_federated: enrollment.is_federated };
  const choiceError = enrollmentChoiceError(choice, teams, view.edition?.id);

  const gravar = async () => {
    setErro(null);
    if (choiceError) return;
    setAGravar(true);
    const res = await updateEnrollment(enrollment.id, {
      ...(outroClube ? { team_other: teamOther.trim(), team_id: null } : { team_id: teamId, team_other: null }),
      bib: bib.trim() || null,
    });
    setAGravar(false);
    if (!res.ok) { setErro(res.error?.message || 'Não foi possível gravar.'); return; }
    showToast('Inscrição atualizada.', 'success', { haptic: 'success' });
    onClose();
  };

  const sair = async () => {
    setASair(true);
    const res = await leaveCup(enrollment.id);
    setASair(false);
    if (!res.ok) { setErro(res.error?.message || 'Não foi possível sair.'); return; }
    showToast('Saíste do Troféu.', 'success');
    onLeft();
  };

  return (
    <Sheet eyebrow="Troféu" eyebrowTone="race" title="Gerir inscrição" onClose={onClose} testId="cup-gerir-sheet" maxHeight="88dvh">
      <div className="v2-cup-stack" style={{ gap: 12, padding: '8px 0 4px' }}>
        <div className="v2-cup-grp">
          <h3 className="v2-cup-label" style={{ margin: 0 }}>Clube</h3>
          <div className="v2-cup-choices">
            {teams.filter((t) => !(enrollment.is_federated && t.kind === 'individual')).map((t) => (
              <label key={t.id} htmlFor={`gerir-clube-${t.id}`} className="v2-cup-choice">
                <input id={`gerir-clube-${t.id}`} type="radio" name="gerir-clube" checked={!outroClube && teamId === t.id}
                  onChange={() => { setTeamId(t.id); setOutroClube(false); }} />
                <span className="v2-cup-choice-t">{t.short_name || t.name}</span>
              </label>
            ))}
            {/* Também para federados — só o Individual lhes fica escondido
                (§4.2.2; o trigger cup_enrollments_validate aceita federado com
                um clube fora da lista). Revisão da Fase 1, 2026-09-26. */}
            <label htmlFor="gerir-clube-outro" data-testid="cup-gerir-clube-outro" className="v2-cup-choice">
              <input id="gerir-clube-outro" type="radio" name="gerir-clube" checked={outroClube}
                onChange={() => setOutroClube(true)} />
              <span className="v2-cup-choice-t">Não está na lista</span>
            </label>
          </div>
          {outroClube && <input type="text" className="v2-cup-input" aria-label="Nome do clube" placeholder="Nome do teu clube" maxLength={120} value={teamOther} onChange={(e) => setTeamOther(e.target.value)} />}
        </div>

        <div className="v2-cup-grp v2-cup-stack">
          <h3 className="v2-cup-label" style={{ margin: 0 }}>Dorsal</h3>
          <p id="cup-gerir-dorsal-ajuda" data-testid="cup-gerir-dorsal-ajuda" className="v2-cup-note">
            {CUP_DORSAL_AJUDA} {CUP_CLASSIFICACAO_PRIVACIDADE}
          </p>
          <input type="text" className="v2-cup-input" data-testid="cup-gerir-dorsal" aria-label="Dorsal" aria-describedby="cup-gerir-dorsal-ajuda" placeholder="Número do dorsal" inputMode="numeric" maxLength={20} value={bib} onChange={(e) => setBib(e.target.value)} />
        </div>

        {erro && <CupAviso tone="danger" title="Não foi possível">{erro}</CupAviso>}

        <div className="v2-cup-grp v2-cup-stack">
          <button
            type="button"
            className="v2-cup-btn is-wide"
            data-testid="cup-gerir-guardar"
            disabled={aGravar || !!choiceError}
            aria-busy={aGravar || undefined}
            onClick={gravar}
          >
            Guardar
          </button>
          <button type="button" className="v2-cup-btn is-danger-quiet is-wide" data-testid="cup-gerir-sair" onClick={() => setConfirmarSaida(true)}>
            Sair do Troféu
          </button>
        </div>
      </div>

      {confirmarSaida && (
        <Dialog title="Sair do Troféu?" tone="danger" onClose={() => setConfirmarSaida(false)} testId="cup-gerir-sair-dialog" actions={(
          <>
            {/* O que apaga diz o que apaga (lote 3, 2026-12-07). */}
            <button type="button" className="v2-cup-btn is-danger is-grow" data-testid="cup-gerir-sair-confirmar" disabled={aSair} aria-busy={aSair || undefined} onClick={sair}>Sair do Troféu</button>
            <button type="button" className="v2-cup-btn is-quiet is-grow" onClick={() => setConfirmarSaida(false)}>Cancelar</button>
          </>
        )}>
          <p className="v2-cup-p">
            As jornadas futuras por correr saem do calendário. As que já correste ficam como provas normais, não se
            perdem. Podes voltar a inscrever-te nesta época enquanto as inscrições estiverem abertas.
          </p>
        </Dialog>
      )}
    </Sheet>
  );
}

export default function CupTrofeuScreen({ view, onClose, initialMode = null, focusRoundId = null }) {
  const { updateEnrollment, setCupParticipations, registerCupRound, markCupRoundNotAttended } = useAppStore();
  const { showToast } = useToast();
  useEscapeClose(onClose);
  // 'gerir' (o "Rever o dorsal" do hub, Fase 4): o calendário, com o "Gerir
  // inscrição" já aberto.
  const [gerirAberto, setGerirAberto] = useState(initialMode === 'gerir');
  const tituloRef = useRef(null);
  const gerirRef = useRef(null);
  const [draft, setDraft] = useState({});
  const [aConfirmar, setAConfirmar] = useState(false);
  const [confirmou, setConfirmou] = useState(false);
  // O modo com que abre: o pedido de quem abriu; senão "decidir" se há
  // jornadas pré-marcadas por confirmar. Com o catálogo ainda a chegar, fica
  // por escolher (null, mostra o calendário) até ele chegar.
  const [modo, setModo] = useState(() => (
    initialMode === 'decidir' || initialMode === 'calendario'
      ? initialMode
      : initialMode === 'gerir'
        ? 'calendario'
        : view?.catalogReady ? (pendentesDe(view.rounds, {}).length > 0 ? 'decidir' : 'calendario') : null
  ));
  const [folha, setFolha] = useState(focusRoundId || null);
  const [naoFui, setNaoFui] = useState(null); // a jornada do diálogo "Não fui"
  const [aMarcarNaoFui, setAMarcarNaoFui] = useState(false);
  const [registando, setRegistando] = useState(null); // roundId

  const rounds = view?.rounds || [];
  const pendentes = pendentesDe(rounds, draft);
  // Fase 5: a mudança de data que o calendário mostra conta como vista — o
  // aviso cup_date_change já não sai (utils/useCupDateChangeSeen.js).
  useCupDateChangeSeen(view?.enrollment && view.catalogReady && (modo ?? 'calendario') === 'calendario' ? rounds : null);

  useEffect(() => {
    if (modo == null && view?.catalogReady) setModo(pendentes.length > 0 ? 'decidir' : 'calendario');
  }, [modo, view?.catalogReady, pendentes.length]);

  // Um "Confirmar" que não deixou nada pendente passa ao calendário.
  useEffect(() => {
    if (!confirmou) return;
    setConfirmou(false);
    if (pendentes.length === 0) setModo('calendario');
  }, [confirmou, pendentes.length]);

  // Um pedido novo com o ecrã já aberto: o modo e a folha que ele pede.
  useEffect(() => {
    if (initialMode === 'decidir' || initialMode === 'calendario') setModo(initialMode);
    if (initialMode === 'gerir') { setModo('calendario'); setGerirAberto(true); }
  }, [initialMode]);

  // O foco (revisão da Fase 3, aviso [e]): ao abrir, no título do ecrã — o
  // leitor de ecrã começa aqui e não no botão que ficou por baixo; ao
  // fechar, volta para onde estava, se ainda existir. Com uma folha aberta
  // logo de início (o "Gerir inscrição", ou a folha de uma jornada), o título
  // fica por baixo dela: não se lhe dá o foco.
  useEffect(() => {
    const antes = typeof document !== 'undefined' ? document.activeElement : null;
    if (initialMode !== 'gerir' && !focusRoundId) tituloRef.current?.focus();
    return () => {
      if (antes && antes !== document.body && typeof antes.focus === 'function' && document.contains(antes)) antes.focus();
    };
    // Só ao montar e desmontar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (focusRoundId) setFolha(focusRoundId);
  }, [focusRoundId]);

  if (!view?.enrollment) return null;
  const { enrollment, edition, teams, category, attendance, showCounter, catalogReady } = view;
  const nome = view.shortName || view.competition?.short_name || view.competition?.name || 'Troféu';
  const titulo = view.title || editionTitle(edition, view.competition);
  const roundLabel = view.roundLabel || view.competition?.round_label || 'Jornada';
  const rotulo = roundLabel.toLowerCase();
  const objetivo = SEASON_GOALS.find((g) => g.value === enrollment.season_goal)?.label || 'Só participar';
  const modoAtual = modo ?? 'calendario';
  const percurso = view.nextRound?.course ? (view.nextRound.course.name || view.nextRound.course.code || null) : null;

  const efetiva = (round) => (round.id in draft ? draft[round.id] : baseDecision(round));
  const contarVou = pendentes.filter((r) => efetiva(r) === 'vou').length;
  const contarNaoVou = pendentes.filter((r) => efetiva(r) === 'nao_vou').length;

  const mudarDecisao = (roundId, valor) => {
    setDraft((d) => ({ ...d, [roundId]: valor }));
  };

  /* Revisão da Fase 1 (2026-09-26): o resultado de cada jornada conta.
     - Um "Vou" que volta null/'colisao' (há uma principal nesse dia — o
       servidor manda, §2.5) não é uma jornada confirmada: diz-se quantas
       ficaram por decidir e porquê, em vez de "Jornadas confirmadas." com a
       barra a reaparecer sem explicação.
     - Num erro, só saem do rascunho as que gravaram: as escolhas das que
       falharam ficam, para o "Confirmar" as voltar a tentar. */
  const confirmar = async () => {
    setAConfirmar(true);
    const items = pendentes.map((r) => ({ roundId: r.id, patch: { decision: efetiva(r), decision_source: 'atleta' } }));
    const res = await setCupParticipations(items);
    setAConfirmar(false);
    const results = res?.results || [];
    const falhadas = new Set(items.map((i) => i.roundId));
    for (const r of results) if (r?.ok) falhadas.delete(r.roundId);
    const colisoes = results.filter((r) => r?.ok && r.collided).length;
    setDraft((d) => {
      const next = {};
      for (const id of falhadas) if (id in d) next[id] = d[id];
      return next;
    });
    if (!res?.ok) {
      showToast(falhadas.size === 1
        ? 'Uma jornada não gravou. A tua escolha ficou; tenta outra vez.'
        : `${falhadas.size} jornadas não gravaram. As tuas escolhas ficaram; tenta outra vez.`, 'error');
      return;
    }
    setConfirmou(true);
    if (colisoes > 0) {
      showToast(colisoes === 1
        ? '1 jornada ficou por decidir: é o dia de uma prova principal.'
        : `${colisoes} jornadas ficaram por decidir: é o dia de uma prova principal.`, 'info');
      return;
    }
    showToast('Jornadas confirmadas.', 'success');
  };

  const avisarCalendario = async (on) => {
    await updateEnrollment(enrollment.id, { notify_calendar: on });
  };

  /* "Registar" uma jornada que já passou (§4.5): com a prova no calendário
     abre o registo nela; sem ela, grava "Vou" e a sincronização cria-a (ou
     liga a que ele já lá tinha). O registo abre-se noutro separador, por
     isso o ecrã fecha primeiro.

     Revisão da Fase 3, aviso [b]: com a prova já feita (a "Prova fora da
     agenda" que a sincronização acabou de ligar, ou uma concluída), abre-se
     o hub dela — nunca outra vez o registo de uma prova com corrida. Sem
     prova, a frase diz a causa certa: só culpa a distância quando falta
     mesmo a distância do percurso dele nesta jornada. */
  const registar = async (round) => {
    setRegistando(round.id);
    const res = await registerCupRound(round.id);
    setRegistando(null);
    if (!res?.ok || !res.data?.raceId) {
      let msg = res?.error?.message || 'Não foi possível abrir o registo desta jornada.';
      if (res?.error?.code === 'sem_prova') {
        msg = Number(round.course?.distance_m) > 0
          ? 'Não consegui criar a prova desta jornada. Tenta outra vez daqui a pouco.'
          : 'Falta a distância do teu percurso nesta jornada. Regista a corrida como «Prova fora da agenda» e volta a carregar em «Registar» para a ligar.';
      }
      showToast(msg, 'error');
      return;
    }
    setFolha(null);
    onClose();
    if (res.data.done) {
      useAppStore.getState().setEditingRaceId(res.data.raceId);
      showToast('Ligada à jornada.', 'success');
      return;
    }
    useAppStore.getState().openRaceRun(res.data.raceId);
  };

  // Depois de "Sim, sou eu", o resultado confirmado está na Classificação;
  // depois de "Não sou eu", o sítio para rever o dorsal é o "Gerir
  // inscrição". A pergunta desaparece: o foco vai para lá (a seguir ao
  // render que a tira).
  const focarDepois = (alvo) => setTimeout(() => {
    const el = alvo === 'gerir' ? gerirRef.current : document.getElementById(CUP_CLASSIFICACAO_TITULO_ID);
    (el || tituloRef.current)?.focus?.();
  }, 0);

  const confirmarNaoFui = async () => {
    if (!naoFui) return;
    setAMarcarNaoFui(true);
    const res = await markCupRoundNotAttended(naoFui.id);
    setAMarcarNaoFui(false);
    setNaoFui(null);
    if (!res?.ok) { showToast(res?.error?.message || 'Não foi possível gravar.', 'error'); return; }
    showToast('Ficou como «Não fui».', 'success');
  };

  const abrirProva = (raceId) => {
    setFolha(null);
    onClose();
    useAppStore.getState().setEditingRaceId(raceId);
  };

  const folhaRound = folha ? rounds.find((r) => r.id === folha) || null : null;
  const porDecidir = view.undecidedCount || 0;
  const pendentesResultado = view.results?.pending || [];

  const conteudo = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`O teu ${nome}`}
      data-testid="cup-trofeu-screen"
      data-modo={modoAtual}
      // z-55: acima da nav (40) e do FAB (50), ABAIXO das persianas e popups
      // (Sheet/Dialog, z-60/70, também em portal no body) que este ecrã abre —
      // a z-80 abriam por baixo dele (revisão pré-deploy da Fase 1, 2026-09-26).
      className="v2-pfs-screen fade-in"
      style={{ zIndex: 55 }}
    >
      <header className="v2-pfs-top">
        <button type="button" onClick={onClose} aria-label="Voltar a Provas" className="v2-pfs-back">
          <ChevronLeft size={22} aria-hidden="true" />
        </button>
        <div className="v2-cup-top-txt">
          <h1 ref={tituloRef} tabIndex={-1} data-testid="cup-trofeu-titulo" className="v2-pfs-title">{titulo}</h1>
        </div>
      </header>

      <div className="v2-pfs-body v2-cup-body">
        <section className="v2-cup-sec" data-testid="cup-trofeu-cabecalho">
          <p className="v2-cup-head-club">{clubeLabel(enrollment, teams)}</p>
          <p className="v2-cup-p" data-testid="cup-trofeu-escalao" style={{ marginTop: 4 }}>
            Escalão {category?.code || 'por confirmar'}{percurso ? ` · ${percurso}` : ''}
          </p>
          <p className="v2-cup-p">Objetivo: {objetivo}</p>
          <div className="v2-cup-head-acts">
            {edition?.regulation_url
              ? <CupLink href={edition.regulation_url} label="Regulamento" testId="cup-trofeu-regulamento" />
              : <span />}
            <button
              ref={gerirRef}
              type="button"
              data-testid="cup-abrir-gerir"
              onClick={() => setGerirAberto(true)}
              className="v2-cup-act"
              style={{ minHeight: 44 }}
            >
              Gerir inscrição
            </button>
          </div>
        </section>

        {pendentesResultado.length > 0 && (
          <CupMatchPrompt
            key={pendentesResultado[0].id}
            round={pendentesResultado[0]}
            more={pendentesResultado.length - 1}
            idPrefix="cup-match-topo"
            panel
            onConfirmed={() => focarDepois('classificacao')}
            onRejected={() => focarDepois('gerir')}
          />
        )}

        {/* A geral pela chave alternativa, por confirmar (tarefa 9). Depois de
            responder, o foco vai para a Classificação (ali está o resultado). */}
        {view.results?.standingProposal && (
          <CupStandingPrompt
            standing={view.results.standingProposal}
            enrollmentId={view.enrollment?.id}
            idPrefix="cup-match-geral-topo"
            panel
            onConfirmed={() => focarDepois('classificacao')}
            onRejected={() => focarDepois('classificacao')}
          />
        )}

        {showCounter && attendance && (
          <section className="v2-cup-sec" data-testid="cup-trofeu-contador">
            <span className="v2-cup-count-l">
              {attendance.rule === 'pct_minima' ? `${edition.counting_value}%` : 'Presenças'}
              {attendance.rounding === 'a_confirmar' ? ' (a confirmar)' : ''}
            </span>
            <span className="v2-cup-count-n">
              <span className="v2-num">{attendance.required}</span> de <span className="v2-num">{attendance.total}</span>
            </span>
            <p className="v2-cup-p" style={{ marginTop: 6 }}>
              Feitas {attendance.done} · ainda podes faltar a {attendance.canMiss}
            </p>
            {attendance.reachable === false && (
              <p className="v2-cup-warn" data-testid="cup-trofeu-inalcancavel" style={{ marginTop: 4 }}>
                Já não dá para chegar ao mínimo.
              </p>
            )}
          </section>
        )}

        {modoAtual === 'decidir' ? (
          <>
            <div className="v2-cup-labelrow">
              <h2 className="v2-cup-label">As tuas jornadas</h2>
              <button
                type="button"
                data-testid="cup-ver-calendario"
                onClick={() => setModo('calendario')}
                className="v2-cup-act is-race"
                style={{ minHeight: 44 }}
              >
                Ver o calendário <ChevronRight size={16} aria-hidden="true" />
              </button>
            </div>

            {!catalogReady ? (
              <p className="v2-cup-p" style={{ margin: '0 2px' }} role="status">A ler o calendário…</p>
            ) : rounds.length === 0 ? (
              <SemCalendario enrollment={enrollment} onToggle={avisarCalendario} />
            ) : (
              <div className="v2-cup-sec is-list">
                {rounds.map((r) => (
                  <JornadaRow key={r.id} round={r} decision={efetiva(r)} onChange={mudarDecisao} roundLabel={roundLabel} />
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            {porDecidir > 0 && (
              <section className="v2-cup-sec" data-testid="cup-trofeu-por-decidir">
                <div className="v2-cup-row is-between">
                  <p className="v2-cup-p is-ink">
                    Tens {porDecidir} {porDecidir === 1 ? rotulo : `${rotulo}s`} por decidir.
                  </p>
                  <button type="button" className="v2-cup-btn" style={{ minHeight: 44, flexShrink: 0 }} data-testid="cup-decidir-agora" onClick={() => setModo('decidir')}>
                    Decidir agora
                  </button>
                </div>
              </section>
            )}

            <h2 className="v2-cup-label">Calendário</h2>

            {!catalogReady ? (
              <p className="v2-cup-p" style={{ margin: '0 2px' }} role="status">A ler o calendário…</p>
            ) : rounds.length === 0 ? (
              <SemCalendario enrollment={enrollment} onToggle={avisarCalendario} />
            ) : (
              <div className="v2-cup-sec is-list" data-testid="cup-calendario">
                {rounds.map((r) => (
                  <CalendarioRow
                    key={r.id}
                    round={r}
                    today={view.today}
                    roundLabel={roundLabel}
                    onOpen={setFolha}
                    onRegistar={registar}
                    onNaoFui={setNaoFui}
                    registando={registando === r.id}
                  />
                ))}
              </div>
            )}

            <CupClassificacao view={view} />
          </>
        )}
      </div>

      {modoAtual === 'decidir' && pendentes.length > 0 && (
        <div className="v2-cup-foot">
          <button
            type="button"
            className="v2-cup-btn is-grow"
            data-testid="cup-confirmar"
            disabled={aConfirmar}
            aria-busy={aConfirmar || undefined}
            onClick={confirmar}
          >
            Confirmar: {contarVou} vou, {contarNaoVou} não vou
          </button>
          <button type="button" className="v2-cup-btn is-quiet" data-testid="cup-decidir-depois" onClick={() => setModo('calendario')}>
            Decidir depois
          </button>
        </div>
      )}

      {folhaRound && (
        <CupJornadaSheet
          view={view}
          round={folhaRound}
          onClose={() => setFolha(null)}
          onRegistar={registar}
          onNaoFui={setNaoFui}
          onOpenRace={abrirProva}
          registando={registando === folhaRound.id}
          onMatchRejected={() => { setFolha(null); focarDepois('gerir'); }}
        />
      )}

      {naoFui && (
        <CupNaoFuiDialog
          round={naoFui}
          roundLabel={roundLabel}
          busy={aMarcarNaoFui}
          onConfirm={confirmarNaoFui}
          onClose={() => setNaoFui(null)}
        />
      )}

      {gerirAberto && (
        <GerirInscricaoSheet view={view} onClose={() => setGerirAberto(false)} onLeft={() => { setGerirAberto(false); onClose(); }} />
      )}
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(conteudo, document.body) : conteudo;
}
