import { insightTerm } from '../../utils/insightTerms';
import React, { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { detectCoachInsights } from '../../utils/biEngine';
import { withoutCoveredAdherence } from '../../utils/planDivergence';
import { useAppStore } from '../../store';
import { todayISO } from '../../lib/utils';
import { isInsightHidden } from '../../utils/insightState';
import useInsightSilences from './useInsightSilences';
import { useTabPage } from '../../utils/settledTab';
import Warning from '../shared/Warning';
import CarolActions from '../shared/CarolActions';
import { noticeSeverity, noticeTone } from './noticeTones';
import useInsightActions from './useInsightActions';
import CarolLineV2 from '../shared/CarolLineV2';
import { useDesignV2 } from '../../utils/designV2';
import { useRaceDayVoice, withoutRaceDayInsight } from '../../utils/raceDayVoice';
import '../../styles/v2-geral.css';

/* Ponto 3 do redesenho: o aviso era âmbar (bg-amber-100) — o âmbar é da
   prova. Coral para aviso, vermelho para crítico, ciano da Carol para o
   informativo (era azul genérico). Ver src/components/shared/Warning.jsx.

   Desde 2026-09-27 os símbolos são os do código único dos avisos da Carol
   (noticeTones.js) — eram o escudo e o raio, só aqui — e um insight posto
   de lado hoje ("Agora não") sai também deste banner, não só do botão. */
const WARNING_TONE = { critical: 'danger', warning: 'warn', info: 'coach' };

/* Desde 2026-10-05 cada insight do banner tem os botões da janela da Carol
   (convenção única, shared/CarolActions.jsx): "Falar com a Carol",
   "Percebi" e "Agora não", com as mesmas funções (useInsightActions.js).
   Antes era só texto — e, como o botão flutuante esconde o que o banner
   mostra (ver abaixo), um insight à vista aqui deixava de ter onde ser
   tratado. Agora o que o banner mostra continua acionável, e tratá-lo aqui
   tira-o dos dois sítios (a mesma régua, utils/insightState.js). Os botões
   vão nas ações do Warning, não no corpo: o corpo é um <p>, e um grupo de
   botões não pode viver dentro de um parágrafo. */
function InsightWarning({ insight, actions }) {
  const severity = noticeSeverity(insight.severity);
  const { Icon } = noticeTone(severity);
  const titleId = useId();
  return (
    <Warning
      tone={WARNING_TONE[severity]}
      title={<span id={titleId}>{insight.title}</span>}
      icon={<Icon size={14} />}
      data-testid={`banner-insight-${insight.id}`}
      actions={(
        <CarolActions
          className="w-full"
          labelledBy={titleId}
          severity={severity}
          talk={{ testId: `banner-insight-talk-${insight.id}`, onClick: () => actions.talk(insight) }}
          understood={{ testId: `banner-insight-understood-${insight.id}`, onClick: () => actions.understand(insight) }}
          snooze={{ testId: `banner-insight-snooze-${insight.id}`, onClick: () => actions.snooze(insight) }}
        />
      )}
    >
      {insight.message}
    </Warning>
  );
}

/* Design v2 (direção C · Painel): cada insight é uma secção plana (painel, régua, raio 8, sem a
   tinta do tom nem a etiqueta em maiúsculas). O título em texto simples com o símbolo do código
   único na cor do significado; a mensagem é a da Carol, por isso vai na linha da Carol (o traço
   ciano, «Carol.», «Ler mais» quando não cabe); os botões são os mesmos (CarolActions). */
const V2_ICON_COLOR = { critical: 'var(--danger)', warning: 'var(--warn)', info: 'var(--coach)' };
const V2_ROLE = { critical: 'alert', warning: 'status', info: 'status' };
const SEVERITY_RANK = { critical: 3, warning: 2, info: 1 };
const severityRank = (insight) => SEVERITY_RANK[noticeSeverity(insight.severity)] || 0;

/* No máximo um aviso aberto (20.ª crítica, área 5, P3 14: três avisos empilhados davam 9 ações antes de «As
   tuas áreas»). Os outros ficam recolhidos: só o título, num botão que abre esse e recolhe o que estava aberto. */
function InsightV2({ insight, actions, collapsed = false, onExpand, sectionRef }) {
  const severity = noticeSeverity(insight.severity);
  const { Icon } = noticeTone(severity);
  const titleId = useId();
  const sayId = useId();
  const [open, setOpen] = useState(false);
  // Aberto com um toque no título, o botão sai: o foco vai ao título aberto, em vez de cair no body.
  const tituloRef = useRef(null);
  const pediuAbrir = useRef(false);
  useEffect(() => {
    if (collapsed || !pediuAbrir.current) return;
    pediuAbrir.current = false;
    tituloRef.current?.focus();
  }, [collapsed]);
  return (
    <section
      role={V2_ROLE[severity] || 'status'}
      aria-labelledby={titleId}
      className="v2-geral-panel v2-geral-insight"
      data-testid={`banner-insight-${insight.id}`}
      ref={sectionRef}
    >
      <h3 className="v2-geral-insight-t">
        <span aria-hidden="true" style={{ color: V2_ICON_COLOR[severity] || 'var(--coach)' }}><Icon size={15} /></span>
        {collapsed ? (
          <button type="button" id={titleId} className="v2-geral-insight-open" aria-expanded="false" onClick={() => { pediuAbrir.current = true; onExpand?.(); }} data-testid={`banner-insight-open-${insight.id}`}>
            {insight.title}
          </button>
        ) : <span id={titleId} ref={tituloRef} tabIndex={-1} className="outline-none">{insight.title}</span>}
      </h3>
      {!collapsed && (<>
      {insightTerm(insight.id) && <p className="v2-sub" data-testid="insight-term">{insightTerm(insight.id)}</p>}
      <CarolLineV2
        text={insight.message}
        id={sayId}
        open={open}
        onToggle={() => setOpen((o) => !o)}
        testId={`banner-insight-say-${insight.id}`}
      />
      <CarolActions
        className="w-full mt-3"
        labelledBy={titleId}
        severity={severity}
        talk={{ testId: `banner-insight-talk-${insight.id}`, onClick: () => actions.talk(insight) }}
        understood={{ testId: `banner-insight-understood-${insight.id}`, onClick: () => actions.understand(insight) }}
        snooze={{ testId: `banner-insight-snooze-${insight.id}`, onClick: () => actions.snooze(insight) }}
      />
      </>)}
    </section>
  );
}

/* O que o banner está a mostrar, para o botão da Carol não o repetir
   (2026-10-04, Geral): o banner mostrava os insights à cabeça do Geral e o botão
   flutuante — montado no Dashboard, em todos os separadores — contava e listava
   os mesmos, por isso o atleta via "2 insights" no botão e os mesmos 2 por cima.
   Store externo mínimo (sem zustand, sem props atravessando o Dashboard): o
   banner publica os ids que mostra e a página do carrossel em que vive
   (`useTabPage`); o CoachInsightsDock só os esconde enquanto essa página é a
   assente — noutro separador o banner não se vê e o botão volta a dizer tudo. */
const NO_SHOWN = Object.freeze({ ids: Object.freeze([]), page: null });
let shown = NO_SHOWN;
const listeners = new Set();

function publishShown(next) {
  const same = next.page === shown.page && next.ids.length === shown.ids.length
    && next.ids.every((id, i) => id === shown.ids[i]);
  if (same) return;
  shown = next;
  [...listeners].forEach((l) => l());
}

const subscribeShown = (cb) => { listeners.add(cb); return () => listeners.delete(cb); };
const getShown = () => shown;

/** { ids, page }: os insights que o banner mostra agora e a página do carrossel
 *  (null fora dele). Sem banner montado, ids é []. */
export function useBannerShown() {
  return useSyncExternalStore(subscribeShown, getShown, getShown);
}

/** Só para testes. */
export function resetBannerShown() {
  publishShown(NO_SHOWN);
}

export default function SmartInsightsBanner({ data, profile, excludeIds = [], maxItems = 2 }) {
  const { insightStates, insightSnoozes } = useAppStore();
  const actions = useInsightActions();
  const page = useTabPage();
  const v2 = useDesignV2();
  const today = todayISO();
  // No v2, a leitura do dia da prova é a fala única da Carol (utils/raceDayVoice.js).
  const raceVoice = useRaceDayVoice();
  const active = useMemo(() => detectCoachInsights(data, profile), [data, profile, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const { silences, days } = useInsightSilences(data, active, profile, today);
  const insights = useMemo(() => {
    // Retorna todos os insights cruzados (RED-S, ACWR, etc) ordenados por severidade,
    // filtrando aqueles já percebidos, postos de lado hoje ou visíveis noutros painéis.
    const list = withoutCoveredAdherence(active, data, profile?.id, today).filter(
      // A mesma régua do botão da Carol.
      i => !isInsightHidden(i.id, { states: insightStates, snoozes: insightSnoozes, today, silences, days }) && !excludeIds.includes(i.id)
    );
    // A fala do dia vive no Início e no hub (4.ª crítica, P2): aqui sai, em vez de a repetir.
    return v2 ? withoutRaceDayInsight(list, raceVoice) : list;
  }, [active, data, profile, excludeIds, insightStates, insightSnoozes, today, v2, raceVoice, silences, days]);

  // `maxItems` (2026-10-04): o Geral pedia 3 e o banner ignorava-o (cortava
  // sempre a 2). Por omissão continua a ser 2.
  const limit = Number.isFinite(Number(maxItems)) && Number(maxItems) > 0 ? Math.floor(Number(maxItems)) : 2;
  /* O foco dentro do aviso aberto (Geral, curtos, 1; revisão de 7b979e11, b): vê-se no momento, em cada render, e não
     se guarda (guardado, ficava preso quando o aviso saía e voltava). */
  const secoesRef = useRef(new Map());
  const abertoAntesRef = useRef(null);
  const vistosAntesRef = useRef([]);
  const idAntes = abertoAntesRef.current;
  const secaoAntes = idAntes ? secoesRef.current.get(idAntes) : null;
  const focado = secaoAntes && typeof document !== 'undefined' && secaoAntes.contains(document.activeElement)
    && (insights || []).some((i) => i.id === idAntes) ? idAntes : null;
  // O aviso aberto (v2): o escolhido, enquanto está à vista; senão o primeiro.
  // Um aviso mais grave que chega depois da escolha abre-se e recolhe o escolhido (bloco C, revisão, 7); se ele
  // escolheu com o mais grave já à vista, fica a escolha dele.
  const [escolhaGuardada, setEscolha] = useState(null);
  /* A lista (revisão de 9d754cd4, c): sempre os mais graves (`limit`), mais o aviso aberto se não for um deles. Pode ter
     mais um enquanto esse estiver aberto; quando outro abre, volta ao limite. Nenhum grave sai por causa do aberto, e um
     recolhido à vista em que se toca fica na lista. O candidato a aberto fora dos mais graves: o que tem o foco, quando
     chega um novo (como abaixo), ou o escolhido; só fica se acabar aberto. O aberto já estava à vista: não conta como
     novo, por isso a novidade vê-se só nos mais graves. */
  const lista = insights || [];
  const maisGraves = lista.slice(0, limit);
  const chegouNovo = maisGraves.some((i) => !vistosAntesRef.current.includes(i.id));
  const candidatoId = (focado && chegouNovo ? focado : escolhaGuardada?.id) || null;
  const extra = candidatoId && !maisGraves.some((i) => i.id === candidatoId) ? lista.find((i) => i.id === candidatoId) : null;
  const comExtra = extra ? lista.filter((i) => maisGraves.includes(i) || i === extra) : maisGraves;
  /* Com o foco dentro do aviso aberto, os que chegam entram recolhidos, por cima, e não o recolhem (Geral, curtos, 1):
     contam como vistos, com ele escolhido. Só quando chega um novo: tocar noutro aviso abre-o sempre, esteja o foco
     onde estiver (revisão de 7b979e11, a; o Safari não dá o foco aos botões ao tocar). */
  const idsComExtra = comExtra.map((i) => i.id);
  const comFoco = focado && chegouNovo ? { id: focado, visiveis: idsComExtra } : null;
  const escolha = comFoco || escolhaGuardada;
  const escolhido = escolha ? comExtra.find((i) => i.id === escolha.id) : null;
  const maisGraveNovo = escolhido
    ? comExtra.find((i) => !escolha.visiveis.includes(i.id) && severityRank(i) > severityRank(escolhido))
    : null;
  const aberto = (escolhido && !maisGraveNovo ? escolhido.id : maisGraveNovo?.id) ?? comExtra[0]?.id;
  // O de fora dos mais graves só fica enquanto está aberto.
  const topInsights = extra && aberto !== extra.id ? maisGraves : comExtra;
  const idsAgora = topInsights.map((i) => i.id);
  const shownKey = idsAgora.join('|');
  // O que ficou à vista e aberto, para o próximo render; a escolha com o foco fica, para depois de o foco sair.
  useEffect(() => {
    abertoAntesRef.current = aberto;
    vistosAntesRef.current = idsAgora;
    if (comFoco) setEscolha(comFoco);
  });

  useEffect(() => {
    publishShown(topInsights.length ? { ids: topInsights.map((i) => i.id), page } : NO_SHOWN);
    // As dependências são `shownKey` (resume os ids) e `page`: `topInsights` muda de referência a cada render.
  }, [shownKey, page]);
  // Ao desmontar (saída da Evolução) o botão volta a dizer tudo.
  useEffect(() => () => publishShown(NO_SHOWN), []);

  if (topInsights.length === 0) {
    return null; // Nenhum insight, não mostra nada
  }

  if (v2) {
    return (
      <div className="v2-geral-insights" data-testid="banner-insights-v2">
        {topInsights.map((insight) => (
          <InsightV2
            key={insight.id}
            insight={insight}
            actions={actions}
            collapsed={insight.id !== aberto}
            onExpand={() => setEscolha({ id: insight.id, visiveis: topInsights.map((i) => i.id) })}
            sectionRef={(el) => { if (el) secoesRef.current.set(insight.id, el); else secoesRef.current.delete(insight.id); }}
          />
        ))}
        {/* O que cada resposta faz, à vista (10.ª crítica). */}
        <p className="v2-geral-insights-help" data-testid="banner-insights-help">«Percebi» tira o aviso de vez. «Agora não» guarda-o até amanhã.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {topInsights.map((insight) => <InsightWarning key={insight.id} insight={insight} actions={actions} />)}
    </div>
  );
}
