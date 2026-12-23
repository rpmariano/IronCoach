import { pickRaceOfDay } from '@formulas/mainRace.ts';
import { parseDurationToSeconds, findRaceRun } from './run';
import { lisbonParts } from './carolWelcome';
import { addDaysISO } from '../lib/utils';
import { liveItems, trainingItems, isRacePlanItem } from './homeModels';
import { isWalk, isWalkPlanItem } from '@formulas/runKinds.ts';

/* A régua do tempo da prova de hoje, sem React nem o biEngine: a fala da Carol (raceDayVoice.js), as
   leituras (biEngine.js) e o cartão da prontidão (RaceReadinessCard.jsx) leem daqui o mesmo «já
   acabou». Fases: 'antes', 'aCorrer', 'porRegistar' e 'registada' (ver raceDayVoice.js). */

/** A margem depois da meta prevista: o abastecimento, a medalha, o caminho até ao telemóvel. */
export const RACE_MARGIN_MIN = 30;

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

/** A prova tem hora de partida marcada. */
export const raceHasStartTime = (race) => minutosDe(race?.start_time) != null;

/** A fase da prova de hoje à hora `hour`:`minute` (Lisboa), sem o registo: 'antes', 'aCorrer' ou
 *  'porRegistar'. Sem hora marcada nunca se diz que passou (20.ª crítica, P1 9: partida contada às 9:00,
 *  uma prova ao fim do dia perdia o plano à vista): fica 'antes' o dia todo, e no dia seguinte está por
 *  registar (raceMoment). É a régua de todos: as falas do cartão e das boas-vindas, os tópicos da Carol,
 *  o hub, as Provas, o Início, o cartão da prontidão e o biEngine. */
export function raceDayPhaseAt(race, { hour, minute }) {
  const inicio = minutosDe(race?.start_time);
  if (inicio == null) return 'antes';
  const agoraMin = hour * 60 + minute;
  if (agoraMin < inicio) return 'antes';
  if (agoraMin < inicio + duracaoPrevista(race) + RACE_MARGIN_MIN) return 'aCorrer';
  return 'porRegistar';
}

/** A fase da prova de hoje: 'antes', 'aCorrer', 'porRegistar' ou 'registada'. */
export function raceDayPhase(race, { agora = new Date(), registered = false } = {}) {
  if (registered || race?.status === 'concluida') return 'registada';
  return raceDayPhaseAt(race, lisbonParts(agora));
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

/** Os treinos do plano deste dia ainda sem registo (9.ª crítica, P2): pendentes, sem a prova, e sem um
 *  registo do mesmo tipo nesse dia (cada registo serve um só treino; uma caminhada só serve outra). É a
 *  mesma lista na faixa, no «Hoje», n'O plano e no Calendário, e é ela que leva o «Registar». */
export function openPlanItems(iso, { items = [], runs = [], gym = [] } = {}) {
  const treinos = trainingItems(liveItems(items)).filter((i) => i.status !== 'cancelado' && !isRacePlanItem(i) && !i.isRace);
  const ligados = new Set(treinos.flatMap((i) => [i.completed_run_id, i.completed_session_id]).filter(Boolean));
  const doDia = (rows) => (rows || []).filter((r) => r?.date === iso && !ligados.has(r.id));
  const livres = {
    corrida: doDia(runs).filter((r) => !isWalk(r)).length,
    caminhada: doDia(runs).filter((r) => isWalk(r)).length,
    ginasio: doDia(gym).length,
  };
  // Sem ligação guardada, um treino feito também gasta o registo do tipo dele.
  const tipo = (i) => (i.kind === 'corrida' && isWalkPlanItem(i) ? 'caminhada' : i.kind);
  treinos.forEach((i) => { if (i.status === 'concluido' && !i.completed_run_id && !i.completed_session_id && livres[tipo(i)] > 0) livres[tipo(i)] -= 1; });
  return treinos.filter((i) => {
    if (i.status !== 'pendente') return false;
    if (livres[tipo(i)] > 0) { livres[tipo(i)] -= 1; return false; }
    return true;
  });
}

/** O estado de um dia (7.ª crítica, P1): o mesmo na faixa da semana, no dia escolhido do Início, no
 *  Calendário e nas Provas. A faixa dizia «prova, feito» com qualquer corrida do dia e as Provas
 *  «Por registar»; e a faixa mostrava o plano onde o Calendário mostrava os registos.
 *
 *  Devolve `{ kind, state, race }`:
 *  · kind: 'prova', 'corrida', 'ginasio', 'descanso' ou 'livre';
 *  · state: 'planeado', 'feito', 'porRegistar' (um treino do plano num dia que já passou, sem registo;
 *    8.ª crítica, P2), 'parcial' (um feito e outro por registar; 9.ª crítica, P2: com `done`, `total` e
 *    `open`, os que faltam), 'provaPorRegistar' ou 'provaRegistada';
 *  · race: a prova da agenda desse dia, ou null.
 *
 *  As regras:
 *  · Num dia de prova, o estado é o da prova (raceMoment): registada com a corrida ligada (ou
 *    concluída); por registar depois da meta prevista ou num dia que passou; antes disso, planeada.
 *    Uma corrida qualquer desse dia não a regista: o losango fica oco, nunca «feito».
 *  · O que foi feito dá o tipo ao dia (a regra da faixa e do Calendário): um dia com uma corrida
 *    registada é de corrida. Só está feito quando não falta nenhum treino do plano: senão é parcial. Uma caminhada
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
  const ginasio = (gym || []).some((g) => g?.date === iso);
  const abertos = openPlanItems(iso, { items, runs, gym });
  const feitos = treinos.length - abertos.length;
  if (abertos.length && (corridas.length || ginasio || feitos > 0)) {
    const doneKind = corridas.length ? 'corrida' : ginasio ? 'ginasio' : treinos.find((i) => !abertos.includes(i)).kind;
    const done = Math.max(1, feitos);
    // `planDone`/`planTotal`: só os do plano, como o cabeçalho d'O plano conta (18.ª crítica, P2).
    return { kind: doneKind, state: 'parcial', race: null, done, total: done + abertos.length, open: abertos, planDone: feitos, planTotal: treinos.length };
  }
  if (corridas.length) return { kind: 'corrida', state: 'feito', race: null };
  if (ginasio) return { kind: 'ginasio', state: 'feito', race: null };
  const kind = treinos.some((i) => i.kind === 'corrida') ? 'corrida'
    : treinos.some((i) => i.kind === 'ginasio') ? 'ginasio'
      : vivos.length ? 'descanso' : 'livre';
  const feito = treinos.length > 0 && !abertos.length;
  // Um dia que passou com um treino pendente: o tipo é o desse treino, não o de outro já feito.
  const pendente = !!today && iso < today ? abertos : [];
  if (pendente.length) return { kind: pendente.some((i) => i.kind === 'corrida') ? 'corrida' : pendente[0].kind, state: 'porRegistar', race: null };
  return { kind, state: feito ? 'feito' : 'planeado', race: null };
}

/** O que falta num dia parcial, por extenso: «ginásio por registar» (ou «por fazer», hoje e depois). */
export function partialDayText(status, iso, today) {
  const nomes = [...new Set(status.open.map((i) => (i.kind === 'ginasio' ? 'ginásio' : isWalkPlanItem(i) ? 'caminhada' : 'corrida')))];
  return `${status.done} de ${status.total} feitos, ${nomes.join(' e ')} ${iso < today ? 'por registar' : 'por fazer'}`;
}

/** Já partiu e falta registar: a ação é «Registar a prova», não o plano de ritmos. */
export const raceStarted = (moment) => moment === 'aCorrer' || moment === 'porRegistar';

/** Há o que registar: nunca antes da partida. Sem hora marcada não se sabe quando parte, e no próprio
 *  dia pode registar-se (a regra do hub, 9.ª crítica; 10.ª: também no cartão das Provas). */
export function raceRegisterable(race, { runs = [], agora = new Date(), today = null } = {}) {
  const m = raceMoment(race, { runs, agora, today });
  return raceStarted(m) || (m === 'antes' && !race.start_time);
}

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
