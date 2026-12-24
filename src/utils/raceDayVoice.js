import { useEffect, useMemo, useState } from 'react';
import { computeRaceEve } from '@formulas/raceEve.ts';
import { buildRacePacingPlan } from '@formulas/racePacing.ts';
import { runsOnly } from '@formulas/runKinds.ts';
import { useAppStore } from '../store';
import { addDaysISO } from '../lib/utils';
import { getRacePrediction } from './biEngine';
import { formatPace, parseDurationToSeconds, findRaceRun } from './run';
import { findScheduledRace, raceDayPhase, withoutRaceDoneToday } from './raceDayPhase';
import { pacingRouteInput } from './coursePacing';
import { lisbonParts } from './carolWelcome';
import { useDesignV2 } from './designV2';
import { linhaDaProvaDeHoje, linhaDaVespera, kmFalado } from '../components/Home/carolCardLines';

/* A fala da Carol sobre a prova, uma só para todo o Design v2 (3.ª crítica, 2026-11-30, P1: «a Carol
   contradiz-se no dia da prova»). Às 22:35 do dia da prova, o Início dizia «Já cortaste a meta?», as
   Leituras e o hub «Parte com calma», o Calendário «Se passares dos 75…» cortado, e o «Hoje» do
   Início «Hoje, o que conta é a prova.». Cada sítio tinha a sua régua do tempo. Aqui há uma: dado o
   momento, a fase e a frase, com a ação.

   As fases:
   · 'antes': até à partida (sem hora marcada, até às 9h);
   · 'aCorrer': da partida até à meta prevista (o objetivo, senão 7 min/km, senão 3 h) mais a margem;
   · 'porRegistar': depois disso, sem a prova registada;
   · 'registada': com a corrida da prova registada (ou a prova concluída);
   · 'vespera': a prova é amanhã.
   Só o v2 usa isto; a v1 continua com as frases de sempre. */

/* A régua do tempo (as fases, o «já acabou») vive em raceDayPhase.js, sem React, para o biEngine e o
   cartão da prontidão a lerem também. */
export { RACE_MARGIN_MIN, findScheduledRace, raceDayPhase, raceDoneToday, raceMoment, raceStarted } from './raceDayPhase';

const day = (e) => String(e?.date || '').slice(0, 10);

/** A véspera/manhã calculadas para uma prova, pela régua partilhada (@formulas/raceEve.ts). */
export function buildEve(race, profile) {
  if (!race) return null;
  return computeRaceEve({
    startTime: race.start_time,
    weightKg: profile?.weight_kg,
    plannedFinishSeconds: Number(race.target_time_seconds) > 0 ? Number(race.target_time_seconds) : null,
    distanceKm: race.distance_km ?? null,
  });
}

/** O ritmo do primeiro km do plano da prova (o do hub), ou null sem objetivo nem previsão. */
export function firstKmPaceLabelOf(race, profile, runs) {
  if (!race) return null;
  const targetSeconds = Number(race.target_time_seconds) > 0
    ? Number(race.target_time_seconds)
    : parseDurationToSeconds(race.target_time);
  const prediction = getRacePrediction(race, profile, runs || []);
  const plan = buildRacePacingPlan({
    distanceKm: race.distance_km,
    raceType: race.race_type,
    elevationGainM: race.elevation_gain_m,
    targetSeconds: targetSeconds > 0 ? targetSeconds : null,
    predictedSeconds: Number(prediction?.predictedSeconds) > 0 ? Math.round(prediction.predictedSeconds) : null,
    experienceLevel: race.experience_level,
    ...pacingRouteInput(race),
  });
  return plan ? formatPace(plan.firstKmPaceSecPerKm) : null;
}

export const VOICE_TEXT = {
  aCorrer: 'Quando cortares a meta, regista a prova. Quero fazer o balanço contigo.',
  porRegistar: 'A prova de hoje já passou. Regista-a e fazemos o balanço.',
  porRegistarNoite: 'A prova de hoje já passou. Regista-a amanhã, com calma; agora, descansa.',
  comCorrida: (k) => `Vi ${k} km registados hoje. Quero saber como correu a prova.`,
  registada: 'A prova está registada. Agora é recuperar: come, bebe água e descansa.',
};

/**
 * A fala e a ação para uma prova, no momento `agora`: { phase, text, action } ou null (a prova não é
 * hoje nem amanhã). `action`: { label, raceId, registar? }, a mesma forma das ações do cartão da
 * Carol (`registar` abre o registo da prova; sem ele, o hub).
 */
export function raceDayVoice({ race, agora = new Date(), registered = false, kmHoje = 0, eve = null, firstKmPaceLabel = null, inHub = false }) {
  if (!race) return null;
  const { date: hoje, hour } = lisbonParts(agora);
  const raceId = race.id;
  const abrir = { kind: 'openRace', label: 'Abrir a prova', raceId };
  const registar = { label: 'Registar a prova', raceId, registar: true };

  if (day(race) === addDaysISO(hoje, 1)) {
    return { phase: 'vespera', text: linhaDaVespera({ race, eve, agora }), action: abrir };
  }
  if (day(race) !== hoje) return null;

  const phase = raceDayPhase(race, { agora, registered });
  if (phase === 'registada') return { phase, text: VOICE_TEXT.registada, action: abrir };
  if (phase === 'antes') {
    // Sem hora marcada é 'antes' o dia todo: os km de hoje chegam à fala (revisão da 20.ª, ponto 5).
    const { text, action, secondary } = linhaDaProvaDeHoje({ race, eve, firstKmPaceLabel, agora, inHub, kmHoje });
    return { phase, text, action, ...(secondary ? { secondary } : {}) };
  }
  if (phase === 'aCorrer') return { phase, text: VOICE_TEXT.aCorrer, action: registar };
  // Com uma corrida registada hoje, a prova pode ter sido ela, gravada como corrida normal.
  const k = kmFalado(kmHoje);
  if (k) return { phase, text: VOICE_TEXT.comCorrida(k), action: abrir };
  return { phase, text: hour >= 23 ? VOICE_TEXT.porRegistarNoite : VOICE_TEXT.porRegistar, action: registar };
}

/** O relógio ao minuto, para a fase mudar sem recarregar. Só corre quando `enabled` (revisão de
 *  b2a904c3: na v1, e no v2 sem prova hoje nem amanhã, nenhum intervalo arranca). Desligado, não
 *  fica parado na hora da montagem: cada render lê o minuto de agora (revisão de 14b6cb64). */
export function useMinuteClock(enabled) {
  const [minuto, setMinuto] = useState(() => Math.floor(Date.now() / 60000));
  useEffect(() => {
    if (!enabled) return undefined;
    setMinuto(Math.floor(Date.now() / 60000));
    const id = setInterval(() => setMinuto(Math.floor(Date.now() / 60000)), 30000);
    return () => clearInterval(id);
  }, [enabled]);
  const atual = enabled ? minuto : Math.floor(Date.now() / 60000);
  return useMemo(() => new Date(atual * 60000), [atual]);
}

/** A fala de uma prova (`race`), ou, sem ela, a da prova de hoje e, sem essa, a de amanhã. Só no v2:
 *  com ele desligado devolve sempre null, sem relógio (a v1 não se redesenha a cada minuto). */
/** `inHub`: a fala dita dentro do hub da prova, que não manda para o hub. */
export function useRaceDayVoice(race = undefined, { inHub = false } = {}) {
  const v2 = useDesignV2();
  const raceEvents = useAppStore((s) => s.raceEvents);
  const runs = useAppStore((s) => s.runs);
  const profile = useAppStore((s) => s.profile);
  // A prova que interessa, vista com o relógio de agora: hoje, ou amanhã (a véspera).
  const hojeAgora = lisbonParts(new Date()).date;
  const amanhaAgora = addDaysISO(hojeAgora, 1);
  /* Sem prova pedida: a de hoje; mas, acabada a de hoje e com outra amanhã, a véspera da de amanhã
     (4.ª crítica, P2). */
  const lista = !v2 || race !== undefined ? null : withoutRaceDoneToday(raceEvents, runs);
  const deHoje = lista ? findScheduledRace(lista, hojeAgora) : null;
  const deAmanha = lista ? findScheduledRace(lista, amanhaAgora, runs) : null;
  const candidata = !v2 ? null : race !== undefined ? race : (deHoje || deAmanha);
  const ativa = !!candidata && (day(candidata) === hojeAgora || day(candidata) === amanhaAgora);
  const agora = useMinuteClock(ativa);
  const hoje = lisbonParts(agora).date;
  const alvo = ativa ? candidata : null;
  const eve = useMemo(() => buildEve(alvo, profile), [alvo, profile]);
  const firstKm = useMemo(() => (alvo && day(alvo) === hoje ? firstKmPaceLabelOf(alvo, profile, runs) : null), [alvo, profile, runs, hoje]);
  return useMemo(() => {
    if (!alvo) return null;
    const registered = !!findRaceRun(runs, alvo);
    const kmHoje = runsOnly(runs).filter((r) => day(r) === hoje).reduce((s, r) => s + (Number(r.distance_km) || 0), 0);
    return raceDayVoice({ race: alvo, agora, registered, kmHoje, eve, firstKmPaceLabel: firstKm, inHub });
  }, [alvo, runs, agora, hoje, eve, firstKm, inHub]);
}

/** As leituras sem a do dia da prova quando há a fala única (4.ª crítica, P2: a fala do dia vive no
 *  Início e no hub; nas Leituras e no Geral era a mesma frase outra vez). Também na véspera: uma
 *  leitura do dia da prova na véspera só pode ser a da prova de hoje já acabada, com outra amanhã, e
 *  dizia «Parte com calma» depois da meta (5.ª crítica, P1). */
export function withoutRaceDayInsight(insights, voice) {
  if (!voice || !Array.isArray(insights)) return insights;
  return insights.filter((i) => !String(i?.id || '').startsWith('race_day_'));
}

/** As leituras (biEngine) com a fala do dia da prova no lugar do «Parte com calma» fixo. */
export function withRaceDayVoice(insights, voice) {
  if (!voice || voice.phase === 'vespera' || !Array.isArray(insights)) return insights;
  return insights.map((i) => (String(i?.id || '').startsWith('race_day_')
    // E o título com maiúsculas à portuguesa (3.ª crítica): «Dia da prova».
    ? { ...i, message: voice.text, ...(i.title ? { title: String(i.title).replace(/^Dia da Prova/, 'Dia da prova') } : {}) }
    : i));
}

/** As sugestões do chat pela fase da prova (3.ª crítica): no dia, depois da partida, «Como correu a
 *  prova?» e «O que como depois?» em vez das genéricas. Sem prova hoje nem amanhã, []. */
export function raceDaySuggestions(phase) {
  if (phase === 'vespera') return ['O que janto hoje?', 'Como divido o ritmo amanhã?'];
  if (phase === 'antes') return ['O que como antes da partida?', 'Como divido o ritmo?'];
  if (phase === 'aCorrer' || phase === 'porRegistar' || phase === 'registada') return ['Como correu a prova?', 'O que como depois?'];
  return [];
}

/** As sugestões da fase primeiro, e depois as do servidor que não as repitam, até três. */
export function mergeSuggestions(phaseList = [], serverList = [], max = 3) {
  const out = [...phaseList];
  for (const s of serverList || []) if (out.length < max && !out.includes(s)) out.push(s);
  return out.slice(0, Math.max(max, phaseList.length));
}
