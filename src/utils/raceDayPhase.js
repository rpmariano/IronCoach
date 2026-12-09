import { pickRaceOfDay } from '@formulas/mainRace.ts';
import { parseDurationToSeconds, findRaceRun } from './run';
import { lisbonParts } from './carolWelcome';
import { addDaysISO } from '../lib/utils';

/* A régua do tempo da prova de hoje, sem React nem o biEngine: a fala da Carol (raceDayVoice.js), as
   leituras (biEngine.js) e o cartão da prontidão (RaceReadinessCard.jsx) leem daqui o mesmo «já
   acabou». Fases: 'antes', 'aCorrer', 'porRegistar' e 'registada' (ver raceDayVoice.js). */

/** A margem depois da meta prevista: o abastecimento, a medalha, o caminho até ao telemóvel. */
export const RACE_MARGIN_MIN = 30;
/** Sem hora de partida marcada, conta-se como uma partida às 9:00. */
const PARTIDA_SEM_HORA = 9 * 60;

const day = (e) => String(e?.date || '').slice(0, 10);
const minutosDe = (hhmm) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm ?? ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** A prova por correr marcada para esta data (a principal, se houver duas), ou null. */
export function findScheduledRace(raceEvents, dateISO) {
  return pickRaceOfDay(
    (raceEvents || []).filter((r) => r && r.status !== 'concluida' && typeof r.date === 'string'),
    dateISO,
  );
}

/** A duração prevista da prova, em minutos. */
function duracaoPrevista(race) {
  if (Number(race?.target_time_seconds) > 0) return race.target_time_seconds / 60;
  const alvo = parseDurationToSeconds(race?.target_time);
  if (alvo > 0) return alvo / 60;
  if (Number(race?.distance_km) > 0) return Number(race.distance_km) * 7;
  return 180;
}

/** A fase da prova de hoje: 'antes', 'aCorrer', 'porRegistar' ou 'registada'. */
export function raceDayPhase(race, { agora = new Date(), registered = false } = {}) {
  if (registered || race?.status === 'concluida') return 'registada';
  const { hour, minute } = lisbonParts(agora);
  const agoraMin = hour * 60 + minute;
  const inicio = minutosDe(race?.start_time) ?? PARTIDA_SEM_HORA;
  if (agoraMin < inicio) return 'antes';
  if (agoraMin < inicio + duracaoPrevista(race) + RACE_MARGIN_MIN) return 'aCorrer';
  return 'porRegistar';
}

/** O momento de uma prova, o mesmo nas Provas, no Início e no hub (6.ª crítica, P1: a prova de hoje
 *  tinha três estados em três ecrãs). 'futura' (outro dia por vir), 'antes', 'aCorrer',
 *  'porRegistar' (a de hoje depois da meta prevista, ou uma de outro dia sem registo) e 'registada'.
 *  `today` só para quem já tem o dia (por omissão, o de Lisboa em `agora`). */
export function raceMoment(race, { runs = [], agora = new Date(), today = null } = {}) {
  if (!race?.date) return null;
  if (race.status === 'concluida' || findRaceRun(runs, race)) return 'registada';
  const hoje = today || lisbonParts(agora).date;
  const d = day(race);
  if (d > hoje) return 'futura';
  if (d < hoje) return 'porRegistar';
  return raceDayPhase(race, { agora });
}

/** Já partiu e falta registar: a ação é «Registar a prova», não o plano de ritmos. */
export const raceStarted = (moment) => moment === 'aCorrer' || moment === 'porRegistar';

/** A prova de hoje já acabou (por registar ou registada)? (4.ª crítica, P2: a semana da prova.) */
export function raceDoneToday(race, runs, agora = new Date()) {
  if (!race) return false;
  const { date: hoje } = lisbonParts(agora);
  if (day(race) !== hoje) return false;
  const phase = raceDayPhase(race, { agora, registered: !!findRaceRun(runs, race) });
  return phase === 'porRegistar' || phase === 'registada';
}

/** As provas sem as de hoje quando a de hoje já acabou e há outra amanhã: dali em diante é a véspera
 *  da seguinte (5.ª crítica, P1: com duas provas seguidas, as leituras e o cartão da prontidão ainda
 *  diziam «Parte com calma» e «É hoje» depois da meta). A mesma regra da fala da Carol. Sem nada a
 *  tirar, devolve a própria lista. */
export function withoutRaceDoneToday(raceEvents, runs, agora = new Date()) {
  if (!Array.isArray(raceEvents) || !raceEvents.length) return raceEvents;
  const hoje = lisbonParts(agora).date;
  const deHoje = findScheduledRace(raceEvents, hoje);
  if (!deHoje || !findScheduledRace(raceEvents, addDaysISO(hoje, 1))) return raceEvents;
  if (!raceDoneToday(deHoje, runs, agora)) return raceEvents;
  return raceEvents.filter((r) => !(day(r) === hoje && raceDoneToday(r, runs, agora)));
}
