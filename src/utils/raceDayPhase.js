import { pickRaceOfDay } from '@formulas/mainRace.ts';
import { parseDurationToSeconds, findRaceRun } from './run';
import { lisbonParts } from './carolWelcome';
import { addDaysISO } from '../lib/utils';
import { liveItems, trainingItems, isRacePlanItem } from './homeModels';
import { isWalk } from '@formulas/runKinds.ts';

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

/** A prova por correr marcada para esta data (a principal, se houver duas), ou null. Por correr é não
 *  registada (raceRegistered: concluída ou com a corrida ligada), a mesma regra do estado do dia
 *  (revisão pré-deploy de 8b78ed08). Sem `runs`, só o status decide. Uma cancelada não conta, como
 *  em raceOfDay. */
export function findScheduledRace(raceEvents, dateISO, runs = []) {
  return pickRaceOfDay(
    (raceEvents || []).filter((r) => r && typeof r.date === 'string' && r.status !== 'cancelada' && !raceRegistered(r, runs)),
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

/** A prova está registada: concluída, ou com a corrida que a registou (findRaceRun). É a régua de
 *  raceMoment ('registada'), a mesma nas Provas, no Início e no Calendário (7.ª crítica, P1). */
export const raceRegistered = (race, runs = []) => !!race && (race.status === 'concluida' || !!findRaceRun(runs, race));

/** A prova da agenda desse dia, sem as canceladas (a principal, se houver duas). */
export function raceOfDay(raceEvents, dateISO) {
  const doDia = (raceEvents || []).filter((r) => r && r.status !== 'cancelada' && day(r) === dateISO);
  if (doDia.length < 2) return doDia[0] || null;
  return pickRaceOfDay(doDia, dateISO) || doDia[0];
}

/** O estado de um dia (7.ª crítica, P1): o mesmo na faixa da semana, no dia escolhido do Início, no
 *  Calendário e nas Provas. A faixa dizia «prova, feito» com qualquer corrida do dia e as Provas
 *  «Por registar»; e a faixa mostrava o plano onde o Calendário mostrava os registos.
 *
 *  Devolve `{ kind, state, race }`:
 *  · kind: 'prova', 'corrida', 'ginasio', 'descanso' ou 'livre';
 *  · state: 'planeado', 'feito', 'porRegistar' (um treino do plano num dia que já passou, sem registo;
 *    8.ª crítica, P2), 'provaPorRegistar' ou 'provaRegistada';
 *  · race: a prova da agenda desse dia, ou null.
 *
 *  As regras:
 *  · Num dia de prova, o estado é o da prova (raceMoment): registada com a corrida ligada (ou
 *    concluída); por registar depois da meta prevista ou num dia que passou; antes disso, planeada.
 *    Uma corrida qualquer desse dia não a regista: o losango fica oco, nunca «feito».
 *  · O que foi feito ganha sobre o planeado (a regra da faixa e do Calendário): um dia com uma
 *    corrida registada é de corrida, mesmo que o plano dissesse ginásio, e está feito. Uma caminhada
 *    não conta como corrida (isWalk, como no Calendário).
 *  · Sem registos, o tipo é o do plano, e está feito quando todos os treinos do plano estão. */
export function dayStatus(iso, { today, items = [], raceEvents = [], runs = [], gym = [], agora = new Date() } = {}) {
  const race = raceOfDay(raceEvents, iso);
  if (race) {
    const m = raceMoment(race, { runs, agora, today });
    const state = m === 'registada' ? 'provaRegistada' : m === 'porRegistar' ? 'provaPorRegistar' : 'planeado';
    return { kind: 'prova', state, race };
  }
  const vivos = liveItems(items);
  const treinos = trainingItems(vivos).filter((i) => i.status !== 'cancelado');
  // Uma prova que só o plano marca: não há prova para registar, por isso conta o item do plano.
  const provaDoPlano = treinos.find((i) => isRacePlanItem(i) || i.isRace);
  if (provaDoPlano) {
    // Cancelada na agenda: o item do plano pode ter ficado pendente, mas não há prova por registar.
    const cancelada = (raceEvents || []).some((r) => r?.status === 'cancelada' && day(r) === iso);
    const passou = !!today && iso < today && !cancelada;
    return { kind: 'prova', state: provaDoPlano.status === 'concluido' ? 'feito' : passou ? 'porRegistar' : 'planeado', race: null };
  }
  const corridas = (runs || []).filter((r) => r?.date === iso && !isWalk(r));
  if (corridas.length) return { kind: 'corrida', state: 'feito', race: null };
  if ((gym || []).some((g) => g?.date === iso)) return { kind: 'ginasio', state: 'feito', race: null };
  const kind = treinos.some((i) => i.kind === 'corrida') ? 'corrida'
    : treinos.some((i) => i.kind === 'ginasio') ? 'ginasio'
      : vivos.length ? 'descanso' : 'livre';
  const feito = treinos.length > 0 && treinos.every((i) => i.status === 'concluido');
  // Um dia que passou com um treino pendente: o tipo é o desse treino, não o de outro já feito.
  const pendente = !feito && !!today && iso < today ? treinos.filter((i) => i.status === 'pendente') : [];
  if (pendente.length) return { kind: pendente.some((i) => i.kind === 'corrida') ? 'corrida' : pendente[0].kind, state: 'porRegistar', race: null };
  return { kind, state: feito ? 'feito' : 'planeado', race: null };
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
  if (!deHoje || !findScheduledRace(raceEvents, addDaysISO(hoje, 1), runs)) return raceEvents;
  if (!raceDoneToday(deHoje, runs, agora)) return raceEvents;
  return raceEvents.filter((r) => !(day(r) === hoje && raceDoneToday(r, runs, agora)));
}
