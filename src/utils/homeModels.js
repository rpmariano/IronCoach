/* Modelos puros do Início (redesenho 2026-09, ponto 5): o que cada cartão
   mostra, calculado a partir do store, sem JSX — para se poder testar sem
   montar componentes. */
import { format, parseISO } from 'date-fns';
import { pt } from 'date-fns/locale';
import { muscleGroupLabel } from './exerciseLocker';
import { mealNutrients } from './nutrition';
import { lisbonTodayISO } from '../lib/utils';
import { dayLabel } from './dayLabel';
import { isMealOnlyItem, MEAL_ONLY_DAY_LABEL } from '@formulas/mealSuggestions.ts';
import { isWalkPlanItem, walkIntensity } from '@formulas/runKinds.ts';

// ─── Datas ──────────────────────────────────────────────────────────────────

/** "Domingo · 6 set" — dia da semana em maiúscula inicial, data curta. */
export function formatDayLabel(dateISO) {
  if (!dateISO) return '';
  const s = format(parseISO(dateISO), 'EEEE · d MMM', { locale: pt });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** "28 jul" — para as pontas do trilho da prova. */
export function formatDayMonth(dateISO) {
  if (!dateISO) return '';
  return format(parseISO(dateISO), 'd MMM', { locale: pt });
}

/** «4 a 10 jan» no mesmo mês, «28 dez a 3 jan» entre dois (14.ª crítica, P3: «4 jan a 10 jan»). */
export function formatDayRange(startISO, endISO) {
  if (!startISO || !endISO) return '';
  const mesmoMes = String(startISO).slice(0, 7) === String(endISO).slice(0, 7);
  return `${mesmoMes ? format(parseISO(startISO), 'd', { locale: pt }) : formatDayMonth(startISO)} a ${formatDayMonth(endISO)}`;
}

/** "domingo" — para o eyebrow da persiana das refeições. */
export function formatWeekday(dateISO) {
  if (!dateISO) return '';
  return format(parseISO(dateISO), 'EEEE', { locale: pt });
}

// ─── Plano do dia ───────────────────────────────────────────────────────────

const TRAINING_TYPE_LABELS = {
  longo: 'Rodagem longa',
  continuo: 'Corrida contínua',
  regenerativo: 'Regenerativo',
  // Como no registo da corrida (RunRegistration): sem estas, o chip dizia
  // "Recuperacao" e "Tecnico", sem acento.
  recuperacao: 'Recuperação',
  trail: 'Trail',
  tecnico: 'Técnico (trilho)',
  intervalos: 'Intervalos',
  tempo: 'Tempo',
  fartlek: 'Fartlek',
  subidas: 'Subidas',
  ativacao: 'Ativação pré-prova', // bug #84, 2026-10-25
  // 'prova' é o tipo que o servidor grava no dia da prova (specs/
  // plano-de-prova.md, "O plano tem de saber da prova"); 'competicao' é a
  // grafia antiga, que ainda existe em planos gravados antes disso.
  prova: 'Prova',
  competicao: 'Prova',
  caminhada: 'Caminhada',
};

function capitalize(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

/* ── O dia da prova no plano (specs/plano-de-prova.md) ──────────────────────
   O dia da prova deixou de ser um treino qualquer: é um item `corrida` com
   `training_type = 'prova'`. Duas coisas mudam onde ele aparece — o rótulo
   ("Prova", com o nome da prova desse dia quando o há) e o tom, que passa
   ao âmbar reservado à prova. O item NÃO é a prova da agenda (`isRace`,
   injetado no calendário do plano): é a linha do plano de treino que a
   prova ocupa, e é essa que o registo da corrida vem concluir. */

/** É o item do plano que representa a prova? */
export function isRacePlanItem(item) {
  return !!item && item.kind === 'corrida' && (item.training_type === 'prova' || item.training_type === 'competicao');
}

/** A prova agendada nesta data, ou null. Serve para dar nome (e destino) ao
 *  item de prova do plano — por isso não filtra por estado: uma prova já
 *  concluída continua a ser a prova daquele dia. */
export function raceForDate(raceEvents, dateISO) {
  if (!dateISO) return null;
  return (raceEvents || []).find((r) => r && typeof r.date === 'string' && r.date.slice(0, 10) === dateISO) || null;
}

/** Só o nome, para os rótulos. */
export function raceNameForDate(raceEvents, dateISO) {
  return raceForDate(raceEvents, dateISO)?.name || null;
}

/* A distância como se escreve em português (pedido 2026-09-26): no máximo
   uma casa decimal, com vírgula — "16,5 km", "21,1 km", "10 km". O título
   imprimia o valor da BD tal e qual: "21.0975 km" no dia de uma meia, e
   "16.5 km" ao lado de chips que já diziam "21,1 km". Um número (ou um
   texto que é um número com ponto, como a BD às vezes o devolve)
   formata-se; um texto que não é número passa como está — as boas-vindas
   (carolWelcome.js) já mandam "21,1" formatado, e formatá-lo outra vez
   estragava-o. Zero, negativo ou vazio: sem distância. */
function distanciaKm(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  if (Number.isFinite(n)) {
    const arredondado = Math.round(n * 10) / 10;
    return arredondado > 0 ? `${String(arredondado).replace('.', ',')} km` : null;
  }
  const texto = String(v).trim();
  return texto ? `${texto} km` : null;
}

/** Título de um item do plano, como o mock: "Rodagem longa · 16 km".
 *  `raceName` é o nome da prova desse dia, quando o item é o da prova. */
export function planItemTitle(item, raceName = null) {
  if (!item) return '';
  if (item.isRace) {
    return ['Prova', item.title, distanciaKm(item.target_distance_km)].filter(Boolean).join(' · ');
  }
  if (isRacePlanItem(item)) {
    return ['Prova', raceName, distanciaKm(item.target_distance_km)].filter(Boolean).join(' · ');
  }
  /* Caminhada do plano (2026-10-05, runKinds.ts): "Caminhada leve · 40 min".
     Minutos ou km — o que o plano tiver; a intensidade vem de categories. */
  if (isWalkPlanItem(item)) {
    const intensity = walkIntensity(item);
    return [
      intensity ? `Caminhada ${intensity}` : 'Caminhada',
      distanciaKm(item.target_distance_km),
      item.target_duration_min ? `${item.target_duration_min} min` : null,
    ].filter(Boolean).join(' · ');
  }
  if (item.kind === 'corrida') {
    const type = item.training_type ? (TRAINING_TYPE_LABELS[item.training_type] || capitalize(item.training_type)) : 'Corrida';
    return [type, distanciaKm(item.target_distance_km)].filter(Boolean).join(' · ');
  }
  if (item.kind === 'ginasio') {
    const cats = item.categories?.length ? item.categories.map(muscleGroupLabel).join('/') : 'Ginásio';
    return [cats, item.target_duration_min ? `${item.target_duration_min} min` : null].filter(Boolean).join(' · ');
  }
  // Um dia só com refeições sugeridas não é um descanso que alguém decidiu.
  if (isMealOnlyItem(item)) return MEAL_ONLY_DAY_LABEL;
  return 'Descanso';
}

/** «Rodagem · 8 km, terça, 15 dez»: o treino do plano e o dia dele, no título do registo que o conclui. */
export function planItemWithDay(item) {
  const dia = String(item?.planned_date || '').slice(0, 10);
  return [planItemTitle(item), dia && `${formatWeekday(dia).replace('-feira', '')}, ${dayLabel(dia)}`].filter(Boolean).join(', ');
}

export function trainingItems(items = []) {
  return (items || []).filter((i) => i.kind !== 'descanso');
}

/* ── Os itens que dizem o que o dia é (pedido 2026-09-26) ───────────────────
   Quando um bloco novo é aceite a meio do antigo (planAcceptance.js), os
   treinos do antigo a partir desse dia passam a `cancelado` — e o dia
   ficava com os dois: "Intervalos · 8 km + Rodagem longa · 12 km", um deles
   de um plano que já não existe. O mesmo no sentido contrário: o treino já
   feito passa para o bloco novo e o item redundante do novo é cancelado, e
   o "todos feitos" deixava de ser verdade — o dia cumprido perdia o
   "Concluído" (e o "Cumprido." do cartão de hoje). Um cancelado só conta
   quando não sobra mais nada que diga o que o dia é: sozinho, é o treino
   que o atleta cancelou, e isso diz-se. As refeições sugeridas não chegam
   para o tapar — não dizem o que o dia é, e uma corrida cancelada ao lado
   da sugestão do jantar continua a ser o dia da corrida cancelada.
   `mealsForDay` não passa por aqui de propósito: lá vale a sugestão mais
   recente, mesmo a de um item cancelado. `pendingSession` também não
   precisa: só procura pendentes, e esses nunca saem. */
export function liveItems(items = []) {
  const todos = (items || []).filter(Boolean);
  const vivos = todos.filter((i) => i.status !== 'cancelado');
  return vivos.some((i) => !isMealOnlyItem(i)) ? vivos : todos;
}

/** Um dia SEM nenhuma linha do plano. Não é descanso planeado: a Carol é
 *  instruída a não escrever linhas para dias sem nada a dizer (coach-chat:
 *  "Dias sem treino e sem nada a dizer não devem entrar de todo"), e
 *  `buildPlanDays` fabrica na mesma o dia para a lista ficar contínua.
 *  Dizer-lhe "Descanso" confundia-o com um descanso a sério (bug reportado
 *  na app, "Registo · plano"). O que ele é depende de onde cai — ver
 *  `dayTitle`. */
export function isUnplannedDay(items = []) {
  return (items || []).length === 0;
}

/* O dia vazio diz-se pelo que se sabe dele (pedido 2026-09-26). Era sempre
   "Sem plano" — e na "semana 3 de 8" de um plano aceite, uma quarta que a
   Carol deixou livre de propósito aparecia, no mesmo cartão, como um dia
   sem plano. Agora:
   - antes do último dia que o plano já decidiu (ou num plano escrito
     inteiro de uma vez): "Sem treino" — é o que ela decidiu, e é sempre
     verdade num dia vazio;
   - depois dele, de hoje em diante (`porPlanear`, calculado por
     buildPlanDays, WeeklyPlanCard.jsx): "Por planear" — o plano de uma
     prova escreve-se por tranches, e esses dias ainda estão por escrever.
   Sem essa informação, "Sem treino": na dúvida, a frase que não pode estar
   errada. */
const DIA_VAZIO = 'Sem treino';
const DIA_POR_PLANEAR = 'Por planear';

/** Título do dia inteiro: os treinos separados por " + ", "Descanso" quando o
 *  plano marcou descanso, "Sem treino planeado" quando o dia só tem
 *  refeições sugeridas, e "Sem treino" / "Por planear" quando o dia está
 *  vazio (ver acima). */
export function dayTitle(items = [], raceName = null, { porPlanear = false } = {}) {
  const vivos = liveItems(items);
  if (isUnplannedDay(vivos)) return porPlanear ? DIA_POR_PLANEAR : DIA_VAZIO;
  const t = trainingItems(vivos);
  if (t.length) return t.map((i) => planItemTitle(i, raceName)).join(' + ');
  return vivos.every(isMealOnlyItem) ? MEAL_ONLY_DAY_LABEL : 'Descanso';
}

/** Estado do dia para o badge: tom e texto. `day.porPlanear` vem de
 *  buildPlanDays. */
export function dayStatus(day, today) {
  const items = liveItems(day?.items);
  const t = trainingItems(items);
  if (items.some((i) => i.isRace && i.status !== 'concluido')) return { label: 'Prova', tone: 'race' };
  // O dia da prova no plano vale o mesmo badge âmbar que a prova da agenda.
  if (items.some((i) => isRacePlanItem(i) && i.status === 'pendente')) return { label: 'Prova', tone: 'race' };
  if (t.length === 0) {
    if (isUnplannedDay(items)) return { label: day?.porPlanear ? DIA_POR_PLANEAR : DIA_VAZIO, tone: 'neutral' };
    return { label: items.every(isMealOnlyItem) ? 'Sem treino' : 'Descanso', tone: 'neutral' };
  }
  if (t.every((i) => i.status === 'concluido')) return { label: 'Concluído', tone: 'ok' };
  if (t.every((i) => i.status === 'cancelado')) return { label: 'Cancelado', tone: 'neutral' };
  // Um treino que passou sem registo diz-se «Por registar», como na faixa e no Calendário (8.ª
  // crítica, P2: era «Falhado» no Início e «Em atraso» no plano; a app só sabe que falta o registo).
  if (day.dateISO < today && t.some((i) => i.status === 'pendente')) return { label: 'Por registar', tone: 'warn' };
  return { label: 'Plano aceite', tone: 'ok' };
}

/** O treino por registar neste dia (o botão "Registar sessão"), ou null. O
 *  dia da prova não conta: a prova regista-se em modo prova, a partir do hub
 *  ou do cartão da prova, e é esse registo que conclui o item. */
export function pendingSession(day, today) {
  if (!day || day.dateISO > today) return null;
  return trainingItems(day.items).find((i) => !i.isRace && !isRacePlanItem(i) && i.status === 'pendente') || null;
}

// ─── Refeições sugeridas ────────────────────────────────────────────────────

export const MEAL_LABEL_BY_TIPO = {
  'pequeno-almoco': 'Pequeno-almoço',
  'lanche-manha': 'Lanche da manhã',
  almoco: 'Almoço',
  lanche: 'Lanche da tarde',
  jantar: 'Jantar',
  ceia: 'Ceia',
};

const TIPO_BY_LABEL = {
  'pequeno-almoço': 'pequeno-almoco',
  'lanche da manhã': 'lanche-manha',
  'lanche pré-treino': 'lanche-manha',
  almoço: 'almoco',
  'lanche da tarde': 'lanche',
  'lanche pós-treino': 'lanche',
  lanche: 'lanche',
  jantar: 'jantar',
  ceia: 'ceia',
};
/** Onde começa cada refeição, num texto corrido. */
export const MEAL_SPLIT = /(Pequeno-almoço|Lanche da manhã|Lanche da tarde|Lanche pré-treino|Lanche pós-treino|Lanche|Almoço|Jantar|Ceia):\s*/gi;

/** Divide o texto corrido de uma sugestão pelos nomes das refeições. */
export function parseMealSuggestion(text) {
  if (!text || typeof text !== 'string') return [];
  const clean = text.replace(/^[-*]\s+/gm, '').replace(/\*\*/g, '');
  const parts = [];
  let m;
  const re = new RegExp(MEAL_SPLIT.source, 'gi');
  const matches = [];
  while ((m = re.exec(clean)) !== null) matches.push({ label: m[1], start: m.index, end: m.index + m[0].length });
  if (matches.length === 0) return [{ tipo: null, label: 'Sugestão', texto: clean.trim() }];
  matches.forEach((mt, i) => {
    const texto = clean.slice(mt.end, i + 1 < matches.length ? matches[i + 1].start : undefined).trim().replace(/[\n\r]+/g, ' ');
    const tipo = TIPO_BY_LABEL[mt.label.toLowerCase()] || null;
    parts.push({ tipo, label: tipo ? MEAL_LABEL_BY_TIPO[tipo] : mt.label, texto });
  });
  return parts.filter((p) => p.texto);
}

/** O texto livre de uma sugestão («Reforça hidratos ao longo do dia»): o que vem em `meal_suggestion`
 *  antes da primeira refeição com nome, ou o texto todo se não nomeia nenhuma. Um texto que só repete
 *  a lista de refeições não conta. */
export function freeMealText(item) {
  const text = String(item?.meal_suggestion ?? '').replace(/\*\*/g, '').replace(/^\s*[-•*]\s+/gm, '').trim();
  const at = text.search(MEAL_SPLIT);
  if (at >= 0) return text.slice(0, at).trim();
  return (item?.meal_macros?.items || []).some((r) => r?.texto && text.includes(r.texto)) ? '' : text;
}

/** As refeições sugeridas de um dia do plano: estruturadas (meal_macros)
 *  quando existem, texto corrido dividido quando não. */
export function mealsForDay(items = []) {
  /* A sugestão MAIS RECENTE do dia. Quando um bloco novo é aceite, o treino
     já feito passa do bloco antigo para o novo com a sugestão antiga, e o
     item redundante do bloco novo (que traz a sugestão nova) é cancelado —
     a primeira encontrada era a velha (revisão pré-master de 2026-09-18). */
  const byNewest = (items || []).slice().sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  const item = byNewest.find((i) => i.meal_macros?.items?.length) || byNewest.find((i) => i.meal_suggestion);
  if (!item) return null;
  const structured = item.meal_macros?.items?.length
    ? item.meal_macros.items.map((r) => ({ tipo: r.tipo, label: MEAL_LABEL_BY_TIPO[r.tipo] || r.tipo, texto: r.texto }))
    : parseMealSuggestion(item.meal_suggestion);
  if (structured.length === 0) return null;
  // `notes` só é o racional das refeições num dia de descanso — é o único
  // dia em que a nota fala do dia e não do treino. Num dia de corrida ou
  // ginásio `notes` é a instrução do treino ("8×400m a 4:15/km…", ver o
  // schema em coach-chat) e aparecia na persiana das refeições como
  // "Racional" (relatado 2026-09-15).
  const racional = item.kind === 'descanso' && typeof item.notes === 'string' && item.notes.trim() ? item.notes.trim() : null;
  return {
    kcal: item.meal_macros?.kcal ? Math.round(item.meal_macros.kcal) : null,
    meals: structured,
    // Só num dia que também tem refeições: sozinho, o texto livre já é a «Sugestão» de `meals`.
    textoLivre: structured.some((m) => m.tipo) ? freeMealText(item) || null : null,
    racional,
  };
}

/** A refeição que se mostra fechada no cartão: o almoço, senão a primeira. */
export function previewMeal(mealsModel) {
  if (!mealsModel?.meals?.length) return null;
  return mealsModel.meals.find((m) => m.tipo === 'almoco') || mealsModel.meals[0];
}

// ─── Prova ──────────────────────────────────────────────────────────────────

/** O que o trilho e o cabeçalho do cartão da prova mostram, a partir do
 *  plano calculado por calculateRaceTrainingPlan. Três fases no trilho
 *  (BASE · ESPECÍFICA · TAPER): construção e pico juntam-se na do meio. */
export function buildTrailModel(plan) {
  const byId = Object.fromEntries((plan?.phases || []).map((p) => [p.id, p]));
  const base = byId.base?.weeksCount || 0;
  const build = byId.build?.weeksCount || 0;
  const peak = byId.peak?.weeksCount || 0;
  const taper = byId.taper?.weeksCount || 0;
  const weeks = Math.max(1, plan?.totalWeeks || base + build + peak + taper);
  const phases = [
    { label: 'BASE', to: base },
    { label: 'ESPECÍFICA', to: base + build + peak },
    { label: 'TAPER', to: weeks },
  ];
  const status = plan?.trainingStatus || 'in_progress';
  const current = Math.max(0, Math.min(weeks, plan?.currentWeek || 0));
  let phaseName = plan?.currentPhase?.name || '';
  let weekLabel = `semana ${current} de ${weeks}`;
  if (status === 'not_started') {
    phaseName = 'Antes do arranque';
    weekLabel = plan.daysToStart === 1 ? 'começa amanhã' : `começa em ${plan.daysToStart} dias`;
  } else if (status === 'race_day') {
    phaseName = 'Dia da prova';
    weekLabel = 'é hoje';
  } else if (status === 'completed') {
    phaseName = 'Prova concluída';
    weekLabel = '';
  }
  return {
    weeks,
    current,
    phases,
    startLabel: formatDayMonth(plan?.effectiveStartDate || plan?.planStartDate),
    endLabel: formatDayMonth(plan?.raceDate),
    phaseName,
    weekLabel,
    days: Math.max(0, plan?.daysToRace || 0),
  };
}

// ─── Como estou ─────────────────────────────────────────────────────────────

const litres = (ml) => (Math.round((ml / 1000) * 10) / 10).toFixed(1).replace('.', ',');

/** O "Como estou" de hoje (bug #51, 2026-10-03: «um círculo por cada macro
 *  e as cores têm de ser apelativas, neon»): um anel por macro — calorias,
 *  proteína, hidratos, gordura — contra o objetivo do dia, e a água à parte,
 *  numa barra. Sem metas no perfil valem os valores por omissão de
 *  @formulas/macroAdherence.ts (nunca 0: dividia por zero nos anéis). */
export function buildNutritionGauges({ meals = [], waterLogs = [], profile = {}, today } = {}) {
  const t = today || lisbonTodayISO();
  const totals = (meals || []).filter((m) => m.date === t).reduce((acc, m) => {
    const n = mealNutrients(m);
    return {
      calories: acc.calories + (n.calories || 0),
      protein: acc.protein + (n.protein || 0),
      carbs: acc.carbs + (n.carbs || 0),
      fat: acc.fat + (n.fat || 0),
    };
  }, { calories: 0, protein: 0, carbs: 0, fat: 0 });
  const waterMl = (waterLogs || []).filter((w) => w.date === t).reduce((s, w) => s + (w.amount_ml || 0), 0);
  const goal = (key, fallback) => Number(profile?.[key]) || fallback;
  const waterGoal = goal('water_goal_ml', 2000);
  return {
    macros: [
      { key: 'calories', label: 'Calorias', value: Math.round(totals.calories), target: goal('calorie_goal', 2000), unit: 'kcal', color: 'var(--neon-kcal)' },
      { key: 'protein', label: 'Proteína', value: Math.round(totals.protein), target: goal('protein_goal', 150), unit: 'g', color: 'var(--neon-proteina)' },
      { key: 'carbs', label: 'Hidratos', value: Math.round(totals.carbs), target: goal('carbs_goal', 200), unit: 'g', color: 'var(--neon-hidratos)' },
      { key: 'fat', label: 'Gordura', value: Math.round(totals.fat), target: goal('fat_goal', 70), unit: 'g', color: 'var(--neon-gordura)' },
    ],
    water: { label: 'Água', value: waterMl / 1000, target: waterGoal / 1000, unit: 'L', display: litres(waterMl), targetDisplay: litres(waterGoal), color: 'var(--neon-agua)' },
  };
}

/** Já há algum registo, de qualquer módulo? Sem nenhum é o primeiro dia. */
export function hasAnyRecord({ runs, meals, gymSessions, bodyAssessments } = {}) {
  return [runs, meals, gymSessions, bodyAssessments].some((l) => Array.isArray(l) && l.length > 0);
}
