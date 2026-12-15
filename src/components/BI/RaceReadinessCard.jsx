import React, { useEffect, useMemo, useState } from 'react';
import { useEscapeClose } from '../shared/Sheet';
import { READINESS_TERM } from '../../utils/insightTerms';
import { readinessTextV2, trainingTodayOf } from '../../utils/raceReadinessV2';
import { ChevronRight, Footprints, Zap, Utensils, TrendingUp, Target, Sunrise } from 'lucide-react';
import { differenceInCalendarDays, parseISO } from 'date-fns';
import { calculateReadinessIndex } from '../../utils/biEngine';
import { todayISO } from '../../lib/utils';
import { useAppStore, sliceReady } from '../../store';
import { useRevealAnimation } from '../../utils/useRevealAnimation';
import { useCountUpDisplay } from '../../utils/useCountUp';
import { DUR_COUNT_REVEAL } from '../../utils/introAnimations';
import { calculateRaceTrainingPlan } from '../../utils/racePlanEngine';
import { buildTrailModel } from '../../utils/homeModels';
import { focusRace } from '@formulas/mainRace.ts';
import { withoutRaceDoneToday } from '../../utils/raceDayPhase';
import { useMinuteClock } from '../../utils/raceDayVoice';
import { fmtNumber } from '../../utils/dashboardVerdicts';
import { PILLAR_GLOSSARY, PILLAR_QUESTION, pillarTiles, pillarVerdict } from '../../utils/glossary';
import { readinessHint } from '../../utils/readinessHints';
import { phaseLabelV2 } from '../../utils/phaseLabelsV2';
import '../../styles/v2-geral.css';

/* Ponto 3 do redesenho: os pilares tinham emoji (🏃 ⚡ 🥗 📈 🎯). Passam a
   lucide, cada um na cor do que mede — os dois de nutrição/energia no roxo
   da nutrição, os de corrida no ciano da corrida. A tática é da prova. */
const PILLAR_ICONS = {
  acwr: <Footprints size={13} style={{ color: 'var(--run)' }} />,
  ea: <Zap size={13} style={{ color: 'var(--nutrition)' }} />,
  calories: <Utensils size={13} style={{ color: 'var(--nutrition)' }} />,
  vdot: <TrendingUp size={13} style={{ color: 'var(--run)' }} />,
  tactic: <Target size={13} style={{ color: 'var(--race)' }} />,
  checkin: <Sunrise size={13} style={{ color: 'var(--coach)' }} />,
};

/* 2026-10-04 (F5, animação ao ficar visível — plano §2.1, ponto 7): o anel e
   as barras dos pilares não tinham entrada nenhuma. Passam a desenhar-se a
   partir de zero quando o cartão fica à vista com o separador assente (o
   gatilho é o do useRevealAnimation em modo separador), com o % a contar ao
   mesmo ritmo (DUR_COUNT_REVEAL, 800 ms), e a voltar a zero ao rearmar (o
   separador saiu há mais de ~3 s e o cartão já não se vê — fica à espera,
   no estado zero, da próxima visita). Com reduced-motion nada anima e tudo
   aparece já no valor final. Fora do carrossel (sem TabPageContext) o hook
   está no modo antigo, sem `active`: o cartão fica como era. */

// Fatia que o cartão lê e que o separador Geral não lista (os check-ins).
const READINESS_EXTRA_SLICES = ['checkins'];

/** «21,1», «10», «16,5»: a distância com vírgula e no máximo uma casa (a BD guarda 21.0975). */
const kmN = (km) => fmtNumber(Number(km), Number.isInteger(Math.round(Number(km) * 10) / 10) ? 0 : 1);

/** O número em %, que conta de 0 ao valor quando `animate` e se remonta com
 *  `key={playKey}` a cada reveal. Armado (`zero`) mostra "0%" — o valor real
 *  fica num texto só para o leitor de ecrã, como no BigNumber do ChartFrame. */
function CountPct({ value, animate, zero }) {
  const shown = useCountUpDisplay(value, { animate, duration: DUR_COUNT_REVEAL, decimals: 0 });
  if (zero) {
    return (
      <>
        <span aria-hidden="true">0%</span>
        <span className="sr-only">{value}%</span>
      </>
    );
  }
  return <>{shown}%</>;
}

function PillarScore({ pillar }) {
  const semDados = pillar.hasData === false;
  return (
    <span className="v2-num" style={{
      fontWeight: 700,
      fontSize: 16,
      color: semDados ? 'var(--v2-ink2)' : pillar.score >= 75 ? 'var(--ok)' : pillar.score >= 45 ? 'var(--warn)' : 'var(--danger)',
    }}>{semDados ? 'Sem dados' : `${pillar.score}%`}</span>
  );
}

export default function RaceReadinessCard({ runs, meals, bodyAssessments, gymSessions, raceEvents, profile, onClickRace, coachPlans, coachPlanItems }) {
  const [selectedPillar, setSelectedPillar] = useState(null);
  useEscapeClose(() => setSelectedPillar(null), !!selectedPillar);

  const extraReady = useAppStore((st) => sliceReady(st, READINESS_EXTRA_SLICES));
  const reveal = useRevealAnimation({ ready: extraReady });
  const reduced = !!reveal.reduced;
  // Há movimento a gerir só dentro do carrossel da Evolução e sem reduced-motion.
  const motion = reveal.active === true && !reduced;
  // Zero até ao 1.º reveal e depois de rearmar.
  const hold = motion && (reveal.seen === false || reveal.armed === true);
  // `drawn` liga num rAF DEPOIS do reveal: o cartão aparece primeiro no zero
  // e só então muda para o valor, que é o que dispara a transição CSS.
  const [drawn, setDrawn] = useState(!motion);
  useEffect(() => {
    if (!motion) { setDrawn(true); return undefined; }
    if (hold) { setDrawn(false); return undefined; }
    if (typeof requestAnimationFrame !== 'function') { setDrawn(true); return undefined; }
    const raf = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(raf);
  }, [motion, hold, reveal.playKey]);
  // Em zero: ao rearmar volta já, no mesmo render (sem um frame de valor cheio).
  const atFinal = !motion || (!hold && drawn);
  // A transição só vale a subir; a descer (rearmar) é instantânea, fora de vista.
  const animateIn = motion && atFinal;
  // O anel e os pilares ficam transparentes até ao 1.º reveal (opacity, nunca
  // visibility:hidden: o valor tem de continuar no leitor de ecrã); o texto
  // do cartão (prova, fase, dias) fica sempre à vista. O ref vai no cartão
  // todo: o critério de "à vista" é sobre ele, não só sobre o anel.
  const fadeStyle = motion ? { ...reveal.style, transition: 'opacity var(--dur-tap) var(--ease-out)' } : undefined;
  // O dia de Lisboa, como o resto da app: a data UTC ainda é ontem entre a
  // meia-noite e a 01:00, e a prova de ontem aparecia com "Faltam -1 dias"
  // (revisão de 2026-09-26).
  const today = todayISO();
  // O relógio ao minuto, só com uma prova marcada para hoje (revisão de fc12098a): sem ele o memo não
  // voltava a correr quando a prova acabava com o ecrã aberto, e ficava «É hoje» com a Carol já na
  // véspera da seguinte.
  const provaHoje = (raceEvents || []).some((r) => String(r?.date || '').slice(0, 10) === today);
  const agora = useMinuteClock(provaHoje);
  const nextRace = useMemo(() => {
    if (!raceEvents?.length) return null;
    // 2026-09-26 (Fase 0 do Troféu): igual ao ramo "Reta Final" de
    // biEngine.js detectCoachInsights — entre as provas futuras, a
    // PRINCIPAL manda sobre a mais próxima por data, senão uma prova de
    // treino marcada para amanhã "roubava" a prontidão à prova-objetivo.
    // A régua é focusRace de @formulas/mainRace.ts (revisão da Fase 0: uma
    // só régua para o cliente e o servidor, em vez de a reimplementar aqui).
    // Acabada a prova de hoje, com outra amanhã, o cartão passa à véspera dela, como a fala da
    // Carol: dizia «É hoje» depois da meta (5.ª crítica, P1).
    return focusRace(withoutRaceDoneToday(raceEvents, runs, agora), today);
  }, [raceEvents, runs, today, agora]);

  const dailyCheckins = useAppStore((s) => s.dailyCheckins);
  // Há treino previsto hoje (pedido 2026-09-26)? Para o pilar "Como
  // acordaste" não dizer "hoje o treino é mais leve" num dia de descanso.
  // Sem plano aceite em vigor hoje não se sabe se é descanso: undefined, e o
  // pilar não o afirma (revisão pré-deploy de 2026-09-26). Um plano só de
  // refeições (dias de `descanso`, save_meal_suggestions) não conta: não
  // decide descansos (segunda revisão).
  // A mesma régua do hub e do cartão da prova (utils/raceReadinessV2.js): uma só fonte.
  const trainingToday = useMemo(() => trainingTodayOf(coachPlans, coachPlanItems, today), [coachPlans, coachPlanItems, today]);
  const goalHistory = useAppStore((s) => s.goalHistory);
  const readiness = useMemo(() =>
    calculateReadinessIndex(runs, meals, bodyAssessments, gymSessions, profile, nextRace, dailyCheckins, trainingToday, goalHistory),
    [runs, meals, bodyAssessments, gymSessions, profile, nextRace, dailyCheckins, trainingToday, goalHistory]
  );

  // Em dias de calendário, com a mesma função do biEngine, para os dois não
  // discordarem: differenceInDays truncava as horas e, na véspera às 10:00,
  // já dizia "É hoje" (revisão de 2026-09-26).
  const daysLeft = nextRace ? differenceInCalendarDays(parseISO(nextRace.date), parseISO(today)) : null;

  /* Ponto 6 do redesenho: "Prontidão com o bloco da prova". O cartão dizia
     só o nome e os dias que faltam; passa a dizer também em que FASE do
     macrociclo se está e em que SEMANA — a mesma informação que o trilho do
     Início mostra. Não se recalcula nada aqui: reaproveita-se o
     calculateRaceTrainingPlan (racePlanEngine) e o buildTrailModel
     (homeModels) que o Início já usa, para os dois ecrãs não poderem
     divergir. Sem prova, `trail` é null e o bloco inteiro não aparece. */
  const trail = useMemo(() => {
    if (!nextRace) return null;
    try {
      const plan = calculateRaceTrainingPlan({ race: nextRace, profile: profile || {}, runs: runs || [] });
      return plan ? buildTrailModel(plan) : null;
    } catch (e) {
      // Uma prova com datas impossíveis não pode partir o cartão inteiro:
      // sem plano, mostra-se só o nome e os dias, como antes.
      return null;
    }
  }, [nextRace, profile, runs]);

  /* Prontidão alta/média/baixa = dentro do alvo / atenção / erro. A média
     era âmbar (#f59e0b) — o âmbar é da prova; atenção é o coral --warn. */
  const LEVEL_CONFIG = {
    high: { color: 'var(--ok)', label: 'Alta' },
    medium: { color: 'var(--warn)', label: 'Média' },
    low: { color: 'var(--danger)', label: 'Baixa' },
  };
  /* "A calibrar" (auditoria de onboarding, 2026-09-27): sem nenhum pilar de
     treino, nutrição ou prova com dados, o score não diz nada. Mostrava
     "18% · Baixa" a vermelho a quem tinha registado 2 corridas — lê-se
     "estás mal preparado" quando a verdade é "ainda não sei". O motor
     (readinessIndex.ts) já não conta os pilares sem dados; aqui só se
     deixa de pintar um número que não existe. */
  const calibrating = !!readiness.calibrating;
  const NO_DATA = { color: 'var(--v2-ink2)', label: 'a calibrar' };
  const cfg = calibrating ? NO_DATA : (LEVEL_CONFIG[readiness.level] || LEVEL_CONFIG.low);
  const hint = readinessHint(readiness);

  // SVG circle ring math
  const radius = 36;
  const circumference = 2 * Math.PI * radius;
  const progress = circumference - ((calibrating ? 0 : readiness.score) / 100) * circumference;

  const HeaderComponent = nextRace && onClickRace ? 'button' : 'div';

  /* Design v2 (direção C · Painel): uma secção plana (painel, régua, raio 8, sem vidro nem brilho).
     A prova em texto simples, com o âmbar só na contagem (a marca da prova); os pilares em linhas
     planas separadas pela régua, com o nome INTEIRO (a 375 px ficava «Disponibilidade E…»: agora
     parte em duas linhas), e cada pilar é um botão que abre a explicação. */
  const ringColor = cfg.color;
  const HeadTag = HeaderComponent;
  const headV2Props = HeadTag === 'button'
    ? { type: 'button', onClick: () => onClickRace(nextRace.id), className: 'v2-geral-ready-head' }
    : { className: 'v2-geral-ready-head' };
  const daysText = daysLeft === 0 ? 'É hoje' : daysLeft === 1 ? 'Amanhã' : `Faltam ${daysLeft} dias`;
  return (
    <section ref={motion ? reveal.ref : undefined} className="v2-geral-panel v2-geral-ready" data-testid="readiness-v2">
      <HeadTag {...headV2Props}>
        <div className="relative shrink-0 w-20 h-20" style={fadeStyle}>
          <svg viewBox="0 0 88 88" className="w-20 h-20 -rotate-90" aria-hidden="true">
            <circle cx="44" cy="44" r={radius} fill="none" stroke="var(--v2-rule)" strokeWidth="8" strokeDasharray={calibrating ? '4 6' : undefined} />
            <circle
              cx="44" cy="44" r={radius}
              fill="none"
              stroke={ringColor}
              strokeWidth="8"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={atFinal ? progress : circumference}
              style={{ transition: animateIn ? `stroke-dashoffset ${DUR_COUNT_REVEAL}ms var(--ease-out)` : 'none' }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="v2-num" style={{ color: ringColor, font: '700 22px/1 var(--v2-font-num)' }}>{calibrating ? '—' : <CountPct key={reveal.playKey} value={readiness.score} animate={motion && !!reveal.animate} zero={hold} />}</span>
            <span style={{ fontSize: 12, color: 'var(--v2-ink2)', marginTop: 2 }}>Prontidão</span>
          </div>
        </div>

        <div className="flex-1 min-w-0">
          {nextRace ? (
            <>
              <p className="v2-geral-ready-kicker">Próxima prova</p>
              <p className="v2-geral-ready-name">{nextRace.name || nextRace.race_name || 'Prova'}</p>
              <p className="v2-geral-ready-count v2-num" data-testid="readiness-race-countdown">{daysText}</p>
              {trail?.phaseName && (
                <p data-testid="readiness-race-phase" className="v2-geral-ready-phase">
                  {phaseLabelV2(trail.phaseName)}
                  {/* «É hoje» já está por cima, na contagem (11.ª crítica). */}
                  {trail.weekLabel && daysLeft !== 0 ? ` · ${trail.weekLabel}` : ''}
                </p>
              )}
            </>
          ) : (
            <>
              <p className="v2-geral-ready-kicker">Forma geral</p>
              <p className="v2-geral-ready-name">Nenhuma prova agendada</p>
              <p className="v2-geral-ready-sub">Adiciona uma prova para ver a prontidão direcionada</p>
            </>
          )}
          <div className="v2-geral-ready-level">
            <span>
              <span style={{ fontWeight: 600, color: ringColor }} data-testid="readiness-level">
                {/* Sem o número: o anel ao lado já o diz (8.ª crítica). */}
                {readinessTextV2(readiness).replace(/, \d+%$/, '')}
              </span>
              {nextRace && (
                <span style={{ color: 'var(--v2-ink2)' }}> · {nextRace.distance_km ? `${kmN(nextRace.distance_km)} km` : 'distância por indicar'}</span>
              )}
            </span>
            {HeadTag === 'button' && (
              <ChevronRight className="w-4 h-4" aria-hidden="true" style={{ color: 'var(--v2-ink2)', flexShrink: 0 }} />
            )}
          </div>
        </div>
      </HeadTag>

      {/* Com quantos temas a conta conta (15.ª crítica, P2): «100%» com 2 de 4 lia-se como tudo pronto.
          A conta não muda; diz-se só de onde vem. */}
      {!calibrating && (() => {
        const tiles = pillarTiles(readiness.pillars);
        const comDados = tiles.filter((p) => p.hasData !== false).length;
        return comDados < tiles.length ? (
          <p className="v2-geral-ready-hint" data-testid="readiness-coverage">
            {`Conta com ${comDados} de ${tiles.length} temas: ${tiles.length - comDados === 1 ? 'o outro ainda não tem dados' : 'os outros ainda não têm dados'}.`}
          </p>
        ) : null;
      })()}
      {hint && (
        <p className="v2-geral-ready-hint" data-testid="readiness-hint">{hint}</p>
      )}

      {readiness.pillars.length > 0 && (
        <div className="v2-geral-pillars" style={fadeStyle} data-testid="readiness-pillars-v2">
          {pillarTiles(readiness.pillars).map((pillar) => {
            const noData = pillar.hasData === false;
            const pCfg = noData ? NO_DATA : pillar.score >= 75 ? LEVEL_CONFIG.high : pillar.score >= 45 ? LEVEL_CONFIG.medium : LEVEL_CONFIG.low;
            return (
              <button
                type="button"
                key={pillar.key}
                className="v2-geral-pillar"
                data-testid={`readiness-pillar-${pillar.key}`}
                aria-label={`${PILLAR_QUESTION[pillar.key] || pillar.label} ${pillarVerdict(pillar)}. Ver o detalhe`}
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedPillar(pillar);
                }}
              >
                <span className={`v2-geral-pillar-head${PILLAR_QUESTION[pillar.key] ? ' is-question' : ''}`}>
                  <span className="v2-geral-pillar-name">
                    {/* A tática levava o âmbar só por decoração: no v2 o âmbar é só a marca da prova. */}
                    <span aria-hidden="true">{pillar.key === 'tactic' ? <Target size={13} style={{ color: 'var(--v2-ink2)' }} /> : PILLAR_ICONS[pillar.key]}</span>
                    {/* A frase de corredor primeiro (3.ª crítica): «Viabilidade Tática 70%» passa ao detalhe. */}
                    <span>{PILLAR_QUESTION[pillar.key] || pillar.label}</span>
                  </span>
                  <span className="v2-geral-pillar-verdict" data-testid={`readiness-pillar-verdict-${pillar.key}`} style={{ color: pCfg.color }}>{pillarVerdict(pillar)}</span>
                </span>
                <span className="v2-geral-pillar-bar" style={{ display: 'block' }}>
                  <span
                    style={{
                      display: 'block',
                      height: '100%',
                      width: '100%',
                      background: pCfg.color,
                      transform: `scaleX(${noData || !atFinal ? 0 : Math.max(0, Math.min(100, pillar.score)) / 100})`,
                      transformOrigin: 'left',
                      transition: reduced || (motion && !animateIn) ? 'none' : 'transform var(--dur-bars) var(--ease-out)',
                    }}
                  />
                </span>
              </button>
            );
          })}
        </div>
      )}

      {readiness.pillars.length > 0 && (
        <details className="v2-metodo" data-testid="readiness-term">
          <summary>O que é a prontidão</summary>
          <p className="v2-sub">{READINESS_TERM}</p>
        </details>
      )}

      {selectedPillar && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 fade-in"
          style={{ background: 'var(--bg-scrim)' }}
          onClick={(e) => {
            e.stopPropagation();
            setSelectedPillar(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="v2-geral-sheet-title"
            className="v2-geral-panel v2-geral-sheet p-6 w-full max-w-sm max-h-[85dvh] overflow-y-auto scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 mb-4">
              <h2 id="v2-geral-sheet-title" className="v2-geral-sheet-t">{PILLAR_QUESTION[selectedPillar.key] || selectedPillar.label}</h2>
              {!selectedPillar.parts && <PillarScore pillar={selectedPillar} />}
            </div>
            {/* O nome técnico (e a sigla) com o número: aqui, no detalhe. O mosaico da alimentação junta
                dois pilares, cada um com o seu. */}
            {(selectedPillar.parts || [selectedPillar]).map((pillar) => (
              <div key={pillar.key} data-testid={`pillar-part-${pillar.key}`}>
                {PILLAR_QUESTION[pillar.key] && (
                  <p data-testid="pillar-technical" className="flex items-center justify-between gap-3" style={{ margin: selectedPillar.parts ? '0 0 8px' : '-8px 0 12px', fontSize: 13, color: 'var(--v2-ink2)' }}>
                    {pillar.label}{selectedPillar.parts && <PillarScore pillar={pillar} />}
                  </p>
                )}
                <p style={{ margin: '0 0 16px', fontSize: 14.5, lineHeight: 1.5, color: 'var(--v2-ink2)' }}>
                  {pillar.desc}
                </p>
                {PILLAR_GLOSSARY[pillar.key] && (
                  <p data-testid="pillar-glossary" style={{ margin: '0 0 20px', paddingTop: 12, borderTop: '1px solid var(--v2-rule)', fontSize: 13.5, lineHeight: 1.5, color: 'var(--v2-ink2)' }}>
                    {PILLAR_GLOSSARY[pillar.key]}
                  </p>
                )}
              </div>
            ))}
            <button
              type="button"
              className="v2-btn is-quiet"
              style={{ width: '100%' }}
              onClick={(e) => {
                e.stopPropagation();
                setSelectedPillar(null);
              }}
            >
              Fechar
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
