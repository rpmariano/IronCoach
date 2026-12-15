import React, { useMemo } from 'react';
import { isFeatureOn } from '../../utils/features';
import { ChevronRight, Medal, Plus, Trophy } from 'lucide-react';
import { todayISO } from '../../lib/utils';
import { findRaceRun, formatDuration, formatPace } from '../../utils/run';
import { classifyRaceOutcome } from '../../utils/raceOutcome';
import { achievementsForRace } from '../../utils/achievements';
import { calculateRaceTrainingPlan } from '../../utils/racePlanEngine';
import { buildTrailModel } from '../../utils/homeModels';
import { useAppStore } from '../../store';
import { raceMilestoneLine, milestoneMomentKey, wasMilestoneSeen, markMilestoneSeen } from './raceMilestone';
import useMomentOnce from '../../utils/useMomentOnce';
import { useCupListing } from '../../utils/useCup';
import { nextRoundApart } from '../../utils/cupCalendar';
import CupNextLine, { CupNextCard } from './CupNextLine';
import { upcomingRaces, diasEntre, DIAS_A_ESPERAR_PELO_REGISTO } from '../../utils/upcomingRaces';
import '../../styles/v2-inicio-pecas.css';

/* O que o cartão da prova de sempre ("Para onde vou") dizia além da próxima prova, no Início v2.
   O herói do Início v2 (HomeV2) já diz a próxima prova; daqui sai só o resto, com a mesma lógica:

   · o dia a seguir à prova (specs/gamificacao-provas.md §3): a prova mais recente já registada
     fica até se marcar a próxima ou passarem 7 dias (ProvaConcluidaV2);
   · O TROFÉU (specs/trofeu.md §4.3, Fase 3, 2026-09-27). Com inscrição (useCupListing), as
     jornadas que não foram promovidas a principal não contam como "a próxima prova" e ficam numa
     linha — "Troféu · próxima jornada" (CupNextLine.jsx); sem outra prova nenhuma, é o cartão da
     própria jornada (CupNextCard). A jornada do próprio dia e uma que passou e está por registar
     contam como qualquer prova. A linha nunca repete uma prova que já é a próxima (a do dia, uma
     promovida): mostra a jornada seguinte. Sem inscrição o `listing` é null e nada disto corre.

   Até ao lote 2 (2026-12-07) isto era o ramo `only="extras"` do cartão "Para onde vou" da v1, com
   o carrossel, o trilho, a contagem e o estado vazio. Com a v1 do Início e de Provas apagada, o
   cartão de sempre saiu e fica só este ramo (o `only` que o HomeV2 passa já não muda nada).
   A regra de quais provas contam vive em utils/upcomingRaces.js, partilhada com o HomeV2. */

function rotuloDoDia(dias) {
  if (dias <= 0) return 'hoje';
  if (dias === 1) return 'ontem';
  return `há ${dias} dias`;
}

/* "Todas as provas" — a porta do Início para o separador Provas (2026-09-13). O Palmarés mudou-se para o
   Perfil (16.ª crítica, P2: o botão prometia-o e não o abria). Só
   aparece quando quem monta passa `onOpenAllRaces`. */
function AllRacesLinkV2({ onOpen }) {
  if (!onOpen) return null;
  return (
    <button type="button" data-testid="race-card-all" className="v2-inp-all" onClick={(e) => { e.stopPropagation(); onOpen(); }}>
      Todas as provas <ChevronRight size={16} aria-hidden="true" />
    </button>
  );
}

/* O dia a seguir à prova. Com a corrida já ligada não há nada a registar nem contagem nenhuma
   para a frente: o painel olha para trás por uns dias (o tempo, a ordem da prova no palmarés, as
   conquistas que ela deu) e dá as duas saídas que fazem sentido, as memórias e a próxima prova.
   Em v2: um painel plano, números em Barlow (.v2-num), as conquistas em fichas neutras (o glifo
   guarda a cor do significado) e as saídas como as ações dos cartões v2 (v2-inicio-pecas.css). */
function ProvaConcluidaV2({ race, outcome, ordem, conquistas, dias, onOpenRace, onCreateRace, onOpenAllRaces, cupLine = null }) {
  const tempo = outcome?.officialSeconds ? formatDuration(outcome.officialSeconds) : null;
  const ritmo = outcome?.officialSeconds && outcome?.distanceKm
    ? `${formatPace(Math.round(outcome.officialSeconds / outcome.distanceKm))} /km`
    : null;
  const objetivo = outcome?.targetSeconds ? `objetivo ${formatDuration(outcome.targetSeconds)}` : null;
  const linha = [tempo, ritmo, objetivo].filter(Boolean).join(' · ');

  return (
    <section className="v2-inp-done" data-testid="race-card-completed">
      <div className="v2-inp-done-head">
        <div className="min-w-0 flex-1">
          <p className="v2-inp-done-kicker"><Trophy size={15} aria-hidden="true" />{`Prova concluída · ${rotuloDoDia(dias)}`}</p>
          {/* h2: no Início vem logo a seguir ao h1 (6.ª crítica, P2: saltava de h1 para h3). */}
          <h2 className="v2-inp-done-name">{race.name}</h2>
          {linha && <p className="v2-inp-done-line v2-num">{linha}</p>}
        </div>
        {ordem > 0 && (
          <div className="v2-inp-done-rank">
            <b className="v2-num">{`${ordem}.ª`}</b>
            <span>prova</span>
          </div>
        )}
      </div>

      {conquistas.length > 0 && (
        <div className="v2-inp-chips" data-testid="race-card-chips">
          {conquistas.map((c) => (
            <span key={c.key} className="v2-inp-chip" data-testid={`race-card-chip-${c.key}`}>
              {c.Icon && <c.Icon size={13} aria-hidden="true" style={{ color: `var(--${c.tone || 'race'})` }} />}
              {c.name}
            </span>
          ))}
        </div>
      )}

      <div className="v2-inp-done-actions">
        <button type="button" data-testid="race-card-memories" className="v2-act is-acc" onClick={() => onOpenRace?.(race.id)}>
          <Medal size={15} aria-hidden="true" /> Ver memórias
        </button>
        <button type="button" data-testid="race-card-next" className="v2-act" onClick={() => onCreateRace?.()}>
          <Plus size={15} aria-hidden="true" /> Próxima prova
        </button>
      </div>
      {cupLine}
      <AllRacesLinkV2 onOpen={onOpenAllRaces} />
    </section>
  );
}

/* O modelo da prova: o trilho, a viabilidade e o contexto do marco. Exportado (2026-11-25) para
   o Início v2 dizer o marco com as mesmas entradas que o cartão de sempre usava. */
export function useRaceCardModel({ race, profile, runs, today }) {
  const base = useMemo(() => {
    if (!race) return { model: null, flags: null, comCorridas: false };
    const plano = calculateRaceTrainingPlan({ race, profile, runs, todayISO: today });
    const inicio = plano?.effectiveStartDate || plano?.planStartDate;
    return {
      model: buildTrailModel(plano),
      flags: plano?.viability?.flags || null,
      comCorridas: !!inicio && (runs || []).some((r) => r?.date && r.date >= inicio && r.date <= today),
    };
  }, [race, profile, runs, today]);
  // "Com plano" é um plano aceite que cobre os dias daqui até à prova — um
  // plano de base que acaba no domingo não é "o que está no plano" da
  // semana da prova (raceMilestone.js).
  const coachPlans = useAppStore((s) => s.coachPlans);
  const raceDay = race ? String(race.date).slice(0, 10) : null;
  const comPlano = !!raceDay && (coachPlans || []).some((p) => p?.status === 'aceite'
    && String(p.period_start).slice(0, 10) <= today && String(p.period_end).slice(0, 10) >= raceDay);
  return { ...base, comPlano };
}

/* O marco da contagem (raceMilestone.js): nos dias que não são iguais aos outros — 100, 50, 30,
   14, 7 e 3 —, a Carol diz o que ele quer dizer. Na primeira vez que se vê nesse dia, a frase
   entra (o momento). Em v2: a frase dela com o filete da Carol, como no resto do Início v2. */
export function RaceMilestoneLine({ raceId, days, prioridade, flags, comPlano, comCorridas }) {
  // Com o contexto da prova: sem marcos de polimento numa prova B ou C, e o
  // dos 100 dias pela viabilidade (raceMilestone.js).
  const line = raceMilestoneLine(days, { prioridade, flags, comPlano, comCorridas });
  const userId = useAppStore((s) => s.session?.user?.id || s.profile?.id);
  const logImpression = useAppStore((s) => s.logImpression);
  const impressionShown = useAppStore((s) => s.impressionShown);
  // A chave deste momento em coach_impressions (kind 'moment', ação 5.1),
  // sem título: o servidor já sabe quantos dias faltam para a prova. Na
  // leitura, visto no outro telemóvel conta como visto aqui.
  const momentKey = milestoneMomentKey(raceId, days);
  // Só quando se vê: nunca por baixo das boas-vindas (utils/useMomentOnce).
  const moment = useMomentOnce(
    !!line,
    () => wasMilestoneSeen(userId, raceId, days, impressionShown),
    () => {
      markMilestoneSeen(userId, raceId, days);
      logImpression({ kind: 'moment', key: momentKey, title: null });
    },
  );
  if (!line) return null;
  return (
    <div data-testid="race-milestone" className="v2-inp-mile">
      <i aria-hidden="true" />
      <p className={moment ? 'race-milestone-line' : undefined}>{line}</p>
    </div>
  );
}

/* O que sai, por esta ordem: com uma prova pela frente (o herói já a diz), só a linha do Troféu;
   sem ela, a prova concluída do dia a seguir; sem essa, o cartão da próxima jornada; e senão, a
   linha do Troféu (ou nada). O `only="extras"` que o HomeV2 passa é o único modo que há. */
export default function RaceCard({ raceEvents = [], runs = [], profile = {}, onOpenRace, onCreateRace, onOpenAllRaces }) {
  const today = todayISO();
  // O Troféu: null sem inscrição (nem pista dela) — e então nada muda.
  const { view: cupView, listing: cupListing } = useCupListing();
  const cupFixed = cupListing ? cupListing.isFixed : null;
  // Uma prova está registada quando há uma corrida ligada a ela — por
  // race_id, ou pela data nos registos antigos (ver findRaceRun).
  const estaRegistada = useMemo(() => {
    const registadas = new Set((raceEvents || []).filter((e) => findRaceRun(runs, e)).map((e) => e.id));
    return (id) => registadas.has(id);
  }, [raceEvents, runs]);
  // A jornada de hoje conta como prova (é o dia do "Registar a prova"); só as
  // futuras saem para a linha do Troféu. A regra: utils/upcomingRaces.js.
  const upcoming = useMemo(
    () => upcomingRaces({ raceEvents, today, isRegistered: estaRegistada, cupFixed }),
    [raceEvents, today, estaRegistada, cupFixed],
  );
  const race = upcoming[0];

  /* O dia a seguir (specs/gamificacao-provas.md §3): a prova mais recente já
     registada fica aqui até se marcar a próxima ou até passarem 7 dias, o
     que vier primeiro. "Marcar a próxima" é precisamente ter de novo alguma
     coisa em `upcoming` — uma prova por correr, ou outra por registar; nesse
     caso o Início volta a olhar para a frente, que é a função dele. */
  const concluida = useMemo(() => {
    if (upcoming.length) return null;
    return (raceEvents || [])
      .filter((e) => e?.date && e.date <= today && e.status === 'concluida'
        && diasEntre(today, e.date) <= DIAS_A_ESPERAR_PELO_REGISTO && estaRegistada(e.id) && !cupFixed?.(e))
      .sort((a, b) => b.date.localeCompare(a.date))[0] || null;
  }, [raceEvents, today, estaRegistada, upcoming.length, cupFixed]);

  const concluidaModel = useMemo(() => {
    if (!concluida) return null;
    const run = findRaceRun(runs, concluida);
    const outcome = classifyRaceOutcome({ race: concluida, run, runs, profile });
    /* "Previsão batida" era um pseudo-chip acrescentado aqui. Desde 2026-09-20
       é a conquista `acima_do_treino` do palmarés, com a mesma condição. */
    // As conquistas têm interruptor (v1 lite): desligadas, a prova concluída fica sem fichas.
    const conquistas = isFeatureOn('badges') ? achievementsForRace({ raceEvents, runs, profile, today }, concluida.id) : [];
    const ordem = (raceEvents || []).filter((e) => e?.date && e.status === 'concluida'
      && e.date <= concluida.date && estaRegistada(e.id)).length;
    return { outcome, conquistas, ordem, dias: diasEntre(today, concluida.date) };
  }, [concluida, raceEvents, runs, profile, today, estaRegistada]);

  /* A jornada do Troféu: com prova, abre o hub dela (como qualquer prova);
     sem prova, a jornada no calendário do ecrã do Troféu; sem jornada
     nenhuma pela frente, o ecrã sem modo — ele decide (a lista pré-marcada
     quando há jornadas por decidir, §4.3). O ecrã vive em Provas (o pedido
     fica no store até lá chegar). */
  const openCupRound = (round) => {
    if (round?.race?.id) { onOpenRace?.(round.race.id); return; }
    const store = useAppStore.getState();
    if (store.setActiveTab('provas') === false) return;
    store.requestCupScreen({ roundId: round?.id ?? null, mode: round ? 'calendario' : null });
  };
  /* A jornada da linha (e do cartão, sem outras provas): a próxima que ainda
     não está dita. A do próprio dia e uma promovida a principal já contam
     como provas normais — a linha passa à seguinte. */
  const cupRound = useMemo(() => {
    if (!cupListing || !cupView?.catalogReady) return null;
    const jaDitas = new Set([...upcoming.map((e) => e.id), concluida?.id].filter(Boolean));
    return nextRoundApart(cupView, (r) => jaDitas.has(r.id) || !cupListing.isFixed(r));
  }, [cupListing, cupView, upcoming, concluida]);
  const cupLine = cupListing
    ? <CupNextLine view={cupView} round={cupRound} loading={cupListing.loading} onOpen={openCupRound} />
    : null;

  if (race) return cupLine;

  if (concluida) {
    return (
      <ProvaConcluidaV2
        race={concluida}
        outcome={concluidaModel.outcome}
        ordem={concluidaModel.ordem}
        conquistas={concluidaModel.conquistas}
        dias={concluidaModel.dias}
        onOpenRace={onOpenRace}
        onCreateRace={onCreateRace}
        onOpenAllRaces={onOpenAllRaces}
        cupLine={cupLine}
      />
    );
  }

  // Sem outra prova nenhuma: o cartão é a próxima jornada do Troféu.
  if (cupListing && cupView?.catalogReady && cupRound) {
    return <CupNextCard view={cupView} round={cupRound} onOpen={openCupRound} footer={<AllRacesLinkV2 onOpen={onOpenAllRaces} />} />;
  }

  return cupLine;
}
