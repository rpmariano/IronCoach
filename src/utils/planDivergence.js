/* Quando a realidade se afastou do plano — specs/plano-de-prova.md,
   "O plano tem de saber da prova" (Alerta de ajuste).

   Sem tabela nova e sem servidor: isto é uma leitura do que já está no
   store. Quatro motivos, todos coisas que o atleta vê e a Carol não sabe
   que ela própria devia corrigir:

   1. prova_sem_item          — há uma prova dentro do período de um plano
                                aceite e o plano não tem lá o dia da prova
                                (menos as jornadas de uma competição: essas
                                vão ao mapa da época, utils/cupMap.js);
   2. treino_no_dia_da_prova  — o plano marcou um treino no dia da prova;
   3. treino_forte_na_vespera — trabalho duro (ou ginásio) a um ou dois dias
                                da prova, quando só cabe recuperação;
   4. sessoes_falhadas        — duas ou mais sessões pendentes que já
                                passaram e não têm registo nenhum, planeadas
                                DEPOIS da última reescrita do plano (ver
                                lastRewriteDay, missedTrainings.js). A frase diz também
                                as corridas (ou o ginásio) que viu a um ou
                                dois dias delas, e pergunta se trocou os dias.

   Só planos ACEITES com período a cobrir hoje ou o futuro entram: um plano
   que já terminou não se ajusta, revê-se.

   A `signature` é o que impede a Carol de chamar pela mesma coisa todos os
   dias — leva o(s) plano(s) e o motivo com a data a que se refere, por isso
   muda assim que o plano mudar (ou a prova sair, ou a sessão for
   registada), e só então ela volta a falar. Guarda-se em localStorage por
   utilizador, como em coachProactive.js. */

import { todayISO } from '../lib/utils';
import { formatDayMonth, isRacePlanItem } from './homeModels';
import { treinoFalado } from '../components/Home/carolCardLines';
import { PRE_RACE_HARD_RUN_TYPES, PRE_RACE_EASY_DAYS } from '@formulas/vocabulary.ts';
import { missedTrainings } from './missedTrainings';
import { isWalk, isWalkPlanItem } from '@formulas/runKinds.ts';
import { openPlanItems } from './raceDayPhase';

/** Trabalho duro que não tem lugar nos dois dias antes de uma prova — a
 *  MESMA lista que o servidor recusa no runProposeTrainingPlan
 *  (specs/plano-de-prova.md). */
export const HARD_RUN_TYPES = PRE_RACE_HARD_RUN_TYPES;
/** Quantos dias antes da prova é que já só cabe recuperação ou descanso. */
export const RACE_EVE_DAYS = PRE_RACE_EASY_DAYS;
/** A janela das sessões falhadas, e quantas são precisas para valer aviso. */
export const MISSED_LOOKBACK_DAYS = 7;
export const MISSED_MIN = 2;

const STORAGE_PREFIX = 'ironcoach:plano-ajuste:';

const dayOf = (v) => (typeof v === 'string' && v.length >= 10 ? v.slice(0, 10) : null);

function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const EVE_LABEL = { 1: 'Na véspera', 2: 'A dois dias' };

/* Mobilidade, alongamentos, ioga ou pilates não pesam nas pernas da prova —
   a doutrina tira a mobilidade leve da interferência (03-ginasio.md #4).
   20 minutos de mobilidade a dois dias da prova contavam como treino duro
   (revisão de 2026-09-26). Sem categorias, ou com outra qualquer, não se
   sabe se é leve e conta como antes. */
const GINASIO_LEVE = /mobilidade|alongament|yoga|ioga|pilates/i;
const ginasioLeve = (item) => {
  const cats = (item.categories || []).map((c) => String(c).trim()).filter(Boolean);
  return cats.length > 0 && cats.every((c) => GINASIO_LEVE.test(c));
};

/** A quantos dias de uma sessão falhada um registo do mesmo tipo pode ser
 *  essa sessão feita noutro dia. */
export const SWAP_WINDOW_DAYS = 2;

const juntar = (xs) => (xs.length <= 1 ? (xs[0] || '') : `${xs.slice(0, -1).join(', ')} e ${xs[xs.length - 1]}`);

/** "12 e 14 set", "30 set e 2 out" — os dias como se dizem, com o mês uma
 *  vez por mês e não uma vez por dia. */
export function listaDias(datesISO) {
  const partes = [...new Set(datesISO)].sort().map((d) => formatDayMonth(d).split(' '));
  return juntar(partes.map(([dia, mes], k) => (k === partes.length - 1 || partes[k + 1][1] !== mes ? `${dia} ${mes}` : dia)));
}

const diasEntre = (a, b) => Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000);

/** O que o coach-chat guarda de cada motivo (coach-chat, plan_divergence:
 *  `.slice(0, 200)`). Uma frase maior chega-lhe cortada a meio. */
const MOTIVO_MAX = 200;

/* Os registos e os treinos ditos pelo que são (revisão de 2026-09-26): a
   corrida como corrida, o ginásio como ginásio. «Vi treinos a 9 e 11 set»
   ao lado de «não vi os treinos de 8 e 10 set» dizia duas vezes a mesma
   palavra e nada sobre o que ela viu. */
const REGISTO_DITO = {
  corrida: (n) => (n === 1 ? 'uma corrida' : 'corridas'),
  ginasio: (n) => (n === 1 ? 'uma sessão de ginásio' : 'sessões de ginásio'),
};
const TREINO_DITO = {
  corrida: (n) => (n === 1 ? 'da corrida' : 'das corridas'),
  ginasio: (n) => (n === 1 ? 'do ginásio' : 'das sessões de ginásio'),
};
const porTipo = (xs) => ['corrida', 'ginasio'].map((kind) => xs.filter((x) => x.kind === kind)).filter((g) => g.length);

/* A frase das sessões falhadas (pedido 2026-09-26). Era «2 sessões do plano
   ficaram por registar nos últimos 7 dias (9 set, 11 set).» — a abrir com um
   número, em registo de sistema, e cega ao resto: os treinos de terça e
   quinta feitos na quarta e na sexta, registados pelo separador Corrida,
   apareciam no calendário e o aviso dizia que nada tinha sido registado.
   A data continua a contar pelo calendário (o treino de terça feito à
   quarta não fecha o de terça), mas ela diz o que viu e pergunta, como
   CAROL.md §3 pede antes de reagendar: «Aconteceu alguma coisa?».
   `trocas` são as falhadas com um registo do mesmo tipo por perto;
   `semRegisto`, as outras.

   Um dia com corrida e ginásio no plano pode ter um explicado e o outro
   não (revisão de 2026-09-26): «Não vi o treino de 8 set nesse dia, mas vi
   uma sessão de ginásio a 7 set. (…) E do treino de 8 set não vi registo
   nenhum.» punha o mesmo dia dos dois lados, e lia-se como contradição.
   Quando isso acontece, o resto diz-se pelo tipo: «E da corrida de 8 set
   não vi registo nenhum.» */
function frasesSessoesFalhadas(trocas, semRegisto) {
  const dosTreinos = (n) => (n === 1 ? 'do treino' : 'dos treinos');
  if (trocas.length === 0) {
    return `Não vi registo ${dosTreinos(semRegisto.length)} de ${listaDias(semRegisto.map((m) => m.date))}. Aconteceu alguma coisa?`;
  }
  const n = trocas.length;
  const diasTrocados = new Set(trocas.map((t) => t.date));
  const oQueVi = juntar(porTipo(trocas.map((t) => t.registo))
    .map((g) => `${REGISTO_DITO[g[0].kind](g.length)} a ${listaDias(g.map((r) => r.date))}`));
  const texto = `Não vi ${n === 1 ? 'o treino' : 'os treinos'} de ${listaDias([...diasTrocados])} ${diasTrocados.size === 1 ? 'nesse dia' : 'nesses dias'}, mas vi ${oQueVi}. Trocaste os dias?`;
  if (!semRegisto.length) return texto;
  const partilhaDia = semRegisto.some((m) => diasTrocados.has(m.date));
  const deQue = partilhaDia
    ? juntar(porTipo(semRegisto).map((g) => `${TREINO_DITO[g[0].kind](g.length)} de ${listaDias(g.map((m) => m.date))}`))
    : `${dosTreinos(semRegisto.length)} de ${listaDias(semRegisto.map((m) => m.date))}`;
  const completo = `${texto} E ${deQue} não vi registo nenhum.`;
  // Com muitos dias, os do fim cabem numa palavra: a pergunta que importa
  // (trocaste os dias?) já ficou dita, com as datas.
  return completo.length <= MOTIVO_MAX ? completo : `${texto} E dos outros não vi registo nenhum.`;
}

/** O botão que tira um treino do dia da prova (7.ª crítica, P1; a frase é do Rui): «Tirar a rodagem
 *  do dia da prova». Uma corrida de ritmo (tempo, fartlek, intervalos, subidas) não é uma rodagem, e o
 *  ginásio diz-se ginásio. A rodagem longa é rodagem. */
const QUALIDADE = ['tempo', 'fartlek', 'intervalos', 'subidas'];
export function dayOfRaceFixLabel(item) {
  const o = item?.kind === 'ginasio' ? 'o ginásio'
    : item?.kind === 'corrida' && !QUALIDADE.includes(item.training_type) ? 'a rodagem'
      : 'o treino';
  return `Tirar ${o} do dia da prova`;
}

/** O conserto do treino forte na véspera ou na antevéspera (14.ª crítica, P1): a corrida passa a
 *  corrida leve (ativação, como a véspera pede); o ginásio sai do plano. */
export function eveFix(item, gap) {
  // O nome do plano (homeModels: «Ativação pré-prova»), o mesmo no botão, no aviso e no plano.
  if (item?.kind === 'corrida') return { itemId: item.id, kind: 'leve', label: 'Trocar por ativação pré-prova' };
  return { itemId: item.id, label: `Tirar o ginásio ${gap === 1 ? 'da véspera' : 'da antevéspera'}` };
}

/** Todos os motivos se consertam com um toque (o `fixesAll` do aviso do plano). Sem motivos, nada se
 *  conserta: o every de uma lista vazia dava true (aviso do hook do push de 8b78ed08). */
export function allReasonsFixable(reasons) {
  return Array.isArray(reasons) && reasons.length > 0 && reasons.every((r) => r?.fix);
}

/** "Corrida do Tejo (13 set)" — o nome e o dia, como a Carol os diria. */
export function raceLabel(race) {
  return `${race.name || 'a prova'} (${formatDayMonth(dayOf(race.date))})`;
}

/* O mesmo a abrir a frase, sem artigo à frente (revisão de 2026-09-26):
   «A Trail do Sico (13 set)» não se diz, e sem nome dava «A a prova». */
/* Os motivos no v2 (4.ª crítica, P2): os da mesma prova numa frase só, com o nome dela uma vez
   («Corrida do Tejo (2 dez): não está no plano; no dia da prova o plano ainda tem 18 km.»). */
export function divergenceTextV2(reasons = []) {
  const out = [];
  for (const r of reasons) {
    const last = out[out.length - 1];
    if (r.race && last && last.race === r.race) last.rests.push(r.rest);
    else out.push(r.race ? { race: r.race, rests: [r.rest] } : { text: r.text });
  }
  return out.map((g) => (g.race ? `${g.race}: ${g.rests.join('; ')}.` : g.text)).join(' ');
}

/** O aviso de ajuste no v2, uma linha por motivo (14.ª crítica, P2): cada uma com o nome da prova e o
 *  seu conserto. Juntos numa frase, o conserto não dizia a que treino servia. */
export function divergenceLinesV2(reasons = []) {
  return reasons.map((r) => ({ key: r.key, text: r.race ? `${r.race}: ${r.rest}.` : r.text, fix: r.fix || null }));
}

function raceLabelAAbrir(race) {
  const s = raceLabel(race);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * O que se afastou do plano, agora.
 * @returns {{ reasons: {key: string, text: string}[], signature: string|null }}
 */
export function detectPlanDivergence({
  coachPlans = [], coachPlanItems = [], raceEvents = [], runs = [], gymSessions = [], today = todayISO(),
} = {}) {
  const empty = { reasons: [], signature: null };

  const plans = (coachPlans || []).filter(
    (p) => p && p.status === 'aceite' && dayOf(p.period_start) && dayOf(p.period_end) && dayOf(p.period_end) >= today,
  );
  if (plans.length === 0) return empty;

  const planIds = new Set(plans.map((p) => p.id));
  const items = (coachPlanItems || []).filter(
    (i) => i && planIds.has(i.plan_id) && i.status !== 'cancelado' && dayOf(i.planned_date),
  );
  const inPlanPeriod = (dateISO) => plans.some((p) => dateISO >= dayOf(p.period_start) && dateISO <= dayOf(p.period_end));

  // As provas por correr que caem dentro do período de um plano aceite. Uma
  // prova já concluída não se planeia; uma prova fora do período do plano é
  // assunto do próximo plano, não deste.
  // Só provas por correr (hoje ou depois): uma prova de ontem por marcar
  // como concluída já não se ajusta — é para registar, não para planear.
  // Provas cujo conflito com o plano o atleta já decidiu ficam de fora de
  // tudo: a Carol tentou, ele decidiu, não se insiste
  // (specs/plano-vinculado-a-prova.md §2.5). A decisão vive na prova, na BD,
  // e não no localStorage das divergências — muda de dispositivo com ele.
  const races = (raceEvents || [])
    .filter((r) => r && r.status !== 'concluida' && !r.conflict_acknowledged_at
      && dayOf(r.date) && dayOf(r.date) >= today && inPlanPeriod(dayOf(r.date)))
    .sort((a, b) => dayOf(a.date).localeCompare(dayOf(b.date)));
  // Uma principal a meio de um plano para outra prova não é uma divergência
  // dispensável — é um conflito que exige decisão, e sai pelo canal da
  // intervenção (detectRaceConflict, abaixo). Aqui ignora-se para o atleta
  // não receber o mesmo assunto duas vezes, em dois tons diferentes.
  const conflicting = new Set(
    (detectRaceConflict({ coachPlans, raceEvents, today })?.races || []).map((r) => r.id),
  );
  // Para os motivos ligados à prova só contam itens pendentes e por
  // acontecer: os intervalos feitos anteontem já não se mudam.
  // Um treino de hoje registado sem ligação ao plano já está feito (openPlanItems, o mesmo do botão
  // do Início): nem motivo nem conserto, que trocava um treino feito (revisão de 1087aa58).
  const abertosHoje = new Set(openPlanItems(today, { items, runs, gym: gymSessions }).map((i) => i.id));
  const upcoming = items.filter((i) => i.status === 'pendente' && dayOf(i.planned_date) >= today
    && (dayOf(i.planned_date) !== today || abertosHoje.has(i.id) || isRacePlanItem(i) || i.kind === 'descanso'));

  const reasons = [];
  const parts = [];
  // `race` e `rest` (opcionais): a prova e o resto da frase, para o v2 juntar os motivos da mesma
  // prova numa frase só (divergenceTextV2). O `text` é o de sempre.
  // `fix` (opcional): o conserto de um toque, quando o há (7.ª crítica, P1: tirar o treino do dia da
  // prova sem abrir uma conversa). `{ itemId, label }`.
  const push = (key, ref, text, race = null, rest = null, fix = null) => {
    const reason = race ? { key, text, race, rest } : { key, text };
    // `raceLabel` no conserto: com duas provas, dois botões iguais distinguem-se pelo nome dela (16.ª crítica, P3).
    reasons.push(fix ? { ...reason, fix: race ? { ...fix, raceLabel: race } : fix } : reason);
    parts.push(`${key}:${ref}`);
  };

  // 0. O plano perdeu a prova-objetivo — foi apagada, ou passou para antes do
  //    início do plano. Lê-se de race_lost_at e não da ausência da prova: a
  //    FK é `on delete set null`, por isso depois de apagar a prova o race_id
  //    já é null, que é o mesmo estado de um plano de base que nunca teve
  //    prova. A versão anterior procurava um race_id sem prova na agenda, um
  //    estado que a base de dados não consegue produzir — o aviso nunca
  //    disparava (achado M1 da revisão pré-deploy de 2026-09-18). O
  //    race_lost_at é gravado por trigger no momento em que acontece
  //    (migration 20260918074705).
  for (const plan of plans) {
    if (plan.race_id || !plan.race_lost_at) continue;
    push('plano_sem_prova', `${plan.id}:${String(plan.race_lost_at).slice(0, 10)}`, 'O plano ficou sem a prova que preparava.');
  }

  // 0b. A prova-objetivo foi antecipada e o plano encurtou até ela, com
  //     treinos cancelados pelo caminho. Sem isto o atleta via "a prova não
  //     está no plano" (o item de prova do dia antigo também é cancelado) —
  //     o quê, mas não o porquê, nem que perdeu treinos. trimmed_at só é
  //     marcado quando algum treino foi mesmo cancelado (trigger, migration
  //     20260918081148), e limpa-se quando a Carol ajusta o plano. Vem antes
  //     dos motivos por prova porque é a causa deles: é por aqui que a
  //     conversa começa.
  for (const plan of plans) {
    if (!plan.race_id || !plan.trimmed_at) continue;
    const race = (raceEvents || []).find((r) => r && r.id === plan.race_id);
    // «passou para mais cedo» e «até lá» não pedem género: «Trail do Sico
    // foi antecipada» não concordava com o nome.
    push(
      'plano_encurtou',
      `${plan.id}:${String(plan.trimmed_at).slice(0, 10)}`,
      race
        ? `${raceLabelAAbrir(race)} passou para mais cedo e o plano encurtou até lá: os treinos que ficavam depois foram cancelados.`
        : `A prova foi antecipada para ${formatDayMonth(dayOf(plan.period_end))} e o plano encurtou até lá: os treinos que ficavam depois foram cancelados.`,
    );
  }

  // O mesmo treino na véspera de uma prova e na antevéspera de outra: um motivo só, o da mais perto
  // (revisão de 1087aa58: saíam dois botões iguais). itemId → { raceId, gap } da mais perto.
  const naVespera = new Map();
  for (const race of races) {
    if (conflicting.has(race.id) || race.race_priority === 'c') continue;
    for (let gap = 1; gap <= RACE_EVE_DAYS; gap += 1) {
      const eve = addDays(dayOf(race.date), -gap);
      for (const item of upcoming.filter((i) => dayOf(i.planned_date) === eve)) {
        const antes = naVespera.get(item.id);
        if (!antes || gap < antes.gap) naVespera.set(item.id, { raceId: race.id, gap });
      }
    }
  }
  for (const race of races) {
    if (conflicting.has(race.id)) continue;
    const date = dayOf(race.date);
    const onDay = upcoming.filter((i) => dayOf(i.planned_date) === date);

    // 1. A prova não está no plano. Menos numa jornada de uma competição
    //    (cup_round_id — specs/trofeu.md §5, Fase 2): encaixá-las no plano é
    //    a conversa do mapa da época, numa só, e não um aviso por jornada. O
    //    treino no dia e o trabalho forte na véspera continuam a valer para
    //    elas — isso é segurança. Sem inscrição não há provas por correr com
    //    cup_round_id, por isso para os outros nada muda. Uma jornada
    //    PROMOVIDA a principal ('a') volta a ser uma principal como as outras:
    //    fora do plano, avisa (revisão da Fase 2).
    if (!onDay.some(isRacePlanItem) && !(race.cup_round_id && race.race_priority !== 'a')) {
      push('prova_sem_item', `${race.id}:${date}`, `${raceLabelAAbrir(race)} não está no plano.`, raceLabelAAbrir(race), 'não está no plano');
    }

    // 2. E o que lá está no dia dela é um treino. O treino dito numa frase
    //    (treinoFalado), e não o rótulo do chip a meio dela.
    for (const item of onDay) {
      if (isRacePlanItem(item) || item.kind === 'descanso') continue;
      push(
        'treino_no_dia_da_prova',
        `${race.id}:${item.id}`,
        `${raceLabelAAbrir(race)}: no dia da prova o plano ainda tem ${treinoFalado([item], date)}.`,
        raceLabelAAbrir(race),
        `no dia da prova o plano ainda tem ${treinoFalado([item], date)}`,
        // `raceId`: no dia da prova, o Início mostra antes da partida só o conserto desta (15.ª crítica).
        { itemId: item.id, label: dayOfRaceFixLabel(item), raceId: race.id },
      );
    }

    // 3. Trabalho duro na véspera e na antevéspera. Não antes de uma prova
    //    de treino (c): entra no plano como treino de qualidade, com taper
    //    curto (02-corrida-prova.md), e não se guarda como uma principal.
    if (race.race_priority === 'c') continue;
    for (let gap = 1; gap <= RACE_EVE_DAYS; gap += 1) {
      const eve = addDays(date, -gap);
      for (const item of upcoming.filter((i) => dayOf(i.planned_date) === eve)) {
        const hardRun = item.kind === 'corrida' && HARD_RUN_TYPES.includes(item.training_type);
        const ginasio = item.kind === 'ginasio' && !ginasioLeve(item);
        if (!hardRun && !ginasio) continue;
        const maisPerto = naVespera.get(item.id);
        if (maisPerto && (maisPerto.raceId !== race.id || maisPerto.gap !== gap)) continue;
        // O treino de hoje diz-se «hoje» (frase aprovada pelo Rui, 2026-12-22), e não «a 22 dez».
        const quando = eve === today ? 'hoje' : `a ${formatDayMonth(eve)}`;
        push(
          'treino_forte_na_vespera',
          `${race.id}:${item.id}`,
          `${raceLabelAAbrir(race)}: ${quando} tens ${treinoFalado([item], eve)}. ${EVE_LABEL[gap]} da prova só cabe corrida leve.`,
          raceLabelAAbrir(race),
          `${quando} tens ${treinoFalado([item], eve)} (${EVE_LABEL[gap].toLowerCase()} da prova só cabe corrida leve)`,
          eveFix(item, gap),
        );
      }
    }
  }

  // 4. Sessões que passaram e não têm registo nenhum. A data conta pelo
  //    calendário: um treino de terça registado à quarta não é o de terça.
  //    Só contam as planeadas desde a última reescrita do plano: as de antes
  //    a Carol já as viu quando o ajustou. A prova do plano não é uma
  //    sessão: uma prova passada por registar é para registar (o cartão da
  //    prova pede-o), não para reorganizar — e a frase fala de treinos.
  const missed = missedTrainings({ coachPlans, coachPlanItems, raceEvents, runs, gymSessions, today, lookbackDays: MISSED_LOOKBACK_DAYS });

  if (missed.length >= MISSED_MIN) {
    const dates = missed.map((i) => dayOf(i.planned_date));
    // Os registos que podem ser uma destas sessões feita noutro dia: do
    // mesmo tipo, a um ou dois dias, e num dia que não tinha treino seu no
    // plano — a corrida de quarta num dia com treino marcado é o treino de
    // quarta, não o de terça mudado. Um registo já ligado a um item
    // (completed_run_id, completed_session_id) também é de outro treino.
    // Cada registo explica uma sessão, no máximo: a mais próxima. Os pares
    // escolhem-se do mais perto para o mais longe, e não pela ordem das
    // falhadas (revisão de 2026-09-26): com treinos a 8 e 9 e uma corrida a
    // 10, a de 10 é a de 9 feita um dia depois, não a de 8 feita dois.
    const trainingDays = new Set(items.filter((i) => i.kind === 'corrida' || i.kind === 'ginasio').map((i) => dayOf(i.planned_date)));
    const linked = new Set(items.flatMap((i) => [i.completed_run_id, i.completed_session_id]).filter(Boolean));
    const records = [
      // Caminhada só explica caminhada; corrida só corrida (runKinds.ts, 2026-10-05).
      ...(runs || []).map((r) => ({ id: r?.id, date: dayOf(r?.date), kind: 'corrida', walk: isWalk(r) })),
      ...(gymSessions || []).map((g) => ({ id: g?.id, date: dayOf(g?.date), kind: 'ginasio' })),
    ].filter((r) => r.date && r.date <= today && !trainingDays.has(r.date) && !(r.id && linked.has(r.id)));
    const pares = [];
    missed.forEach((item, k) => {
      const date = dayOf(item.planned_date);
      records.forEach((r, idx) => {
        const gap = Math.abs(diasEntre(date, r.date));
        if (r.kind === item.kind && !!r.walk === isWalkPlanItem(item) && gap >= 1 && gap <= SWAP_WINDOW_DAYS) pares.push({ k, idx, gap, date, r });
      });
    });
    pares.sort((a, b) => a.gap - b.gap || a.date.localeCompare(b.date) || a.r.date.localeCompare(b.r.date));
    const explicada = new Map();
    const usados = new Set();
    for (const p of pares) {
      if (explicada.has(p.k) || usados.has(p.idx)) continue;
      explicada.set(p.k, p.r);
      usados.add(p.idx);
    }
    const trocas = [];
    const semRegisto = [];
    missed.forEach((item, k) => {
      const date = dayOf(item.planned_date);
      if (explicada.has(k)) trocas.push({ date, kind: item.kind, registo: explicada.get(k) });
      else semRegisto.push({ date, kind: item.kind });
    });
    push('sessoes_falhadas', dates.join('+'), frasesSessoesFalhadas(trocas, semRegisto));
  }

  if (reasons.length === 0) return empty;
  const ids = [...planIds].map(String).sort().join('+');
  return { reasons, signature: `${ids}|${[...parts].sort().join(',')}` };
}

/**
 * Uma prova PRINCIPAL a meio de um plano que prepara outra prova — o conflito
 * que obriga a decidir (specs/plano-vinculado-a-prova.md §2.4).
 *
 * Porque é que isto não é uma divergência como as outras: o taper de uma prova
 * principal são 10-21 dias de polimento. Duas seguidas dentro do mesmo bloco
 * pedem dois polimentos incompatíveis — treinar para uma é sabotar a outra.
 * Não há plano correto enquanto as duas forem principais, por isso o aviso não
 * se dispensa: sai pelo canal da intervenção ("A Carol precisa de falar
 * contigo"), sem botão de dispensar, até o atleta decidir. A decisão dele —
 * qualquer uma das três, incluindo "fica como está" — grava-se na prova
 * (conflict_acknowledged_at) e cala isto para sempre nessa prova.
 *
 * @returns {{ plan: object, target: object|null, races: object[] }|null}
 */
export function detectRaceConflict({ coachPlans = [], raceEvents = [], today = todayISO() } = {}) {
  const plans = (coachPlans || []).filter(
    (p) => p && p.status === 'aceite' && p.race_id
      && dayOf(p.period_start) && dayOf(p.period_end) && dayOf(p.period_end) >= today,
  );
  if (plans.length === 0) return null;

  for (const plan of plans) {
    const start = dayOf(plan.period_start);
    const end = dayOf(plan.period_end);
    const races = (raceEvents || []).filter((r) => {
      if (!r || r.id === plan.race_id) return false;
      if (r.status === 'concluida' || r.conflict_acknowledged_at) return false;
      const d = dayOf(r.date);
      // A partir de hoje: uma principal que já passou sem ser registada é
      // assunto de registo, não de planeamento. O intervalo é FECHADO nos
      // dois extremos, como no servidor (racesInPeriod em
      // runProposeTrainingPlan): uma segunda principal no próprio dia do
      // objetivo também é conflito. Com `d < end` o servidor recusava o
      // plano e o cliente não avisava de nada (achado M5 da revisão
      // pré-deploy de 2026-09-18).
      return d && d >= today && d >= start && d <= end && (r.race_priority || 'a') === 'a';
    }).sort((a, b) => dayOf(a.date).localeCompare(dayOf(b.date)));
    if (races.length > 0) {
      return { plan, target: (raceEvents || []).find((r) => r && r.id === plan.race_id) || null, races };
    }
  }
  return null;
}

function storageKey(userId) {
  return `${STORAGE_PREFIX}${userId || 'anon'}`;
}

/** True se esta mesma divergência já foi levada à Carol neste dispositivo.
 *  Guarda-se só a última: mal o plano (ou a realidade) mude, a assinatura
 *  muda e ela volta a poder falar. */
export function wasDivergenceHandled(userId, signature) {
  if (!signature) return false;
  try {
    return window.localStorage.getItem(storageKey(userId)) === signature;
  } catch {
    return false;
  }
}

export function markDivergenceHandled(userId, signature) {
  if (!signature) return;
  try {
    window.localStorage.setItem(storageKey(userId), signature);
  } catch {
    // sem storage (modo privado, quota) — o pior caso é ela voltar a propor
    // o mesmo ajuste amanhã, não é perder nada.
  }
}

/** Tira o «Baixa adesão ao plano» quando «O plano precisa de um ajuste» já fala disso (revisão de
 *  2026-12-13: dois avisos sobre os mesmos treinos, com conselhos diferentes). Sai com qualquer ajuste
 *  por tratar; e, com treinos falhados no ajuste, também depois de levado à Carol: senão o conselho
 *  contrário aparecia mal ele falasse com ela. Serve os avisos, o banner da Evolução e o chat. */
export function withoutCoveredAdherence(insights, data, userId, today = todayISO()) {
  if (!insights.some((i) => i.id === 'low_adherence')) return insights;
  const { reasons, signature } = detectPlanDivergence({ ...data, today });
  const covered = reasons.some((r) => r.key === 'sessoes_falhadas') || (reasons.length > 0 && !wasDivergenceHandled(userId, signature));
  return covered ? insights.filter((i) => i.id !== 'low_adherence') : insights;
}

/** O que vai no body do check-in: no máximo 6 textos, que é o que o
 *  coach-chat aceita em `plan_divergence`. */
export const MAX_DIVERGENCE_TEXTS = 6;
