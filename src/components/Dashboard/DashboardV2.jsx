import React, { useId } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import '../../styles/v2-components.css';
import '../../styles/v2-evolucao.css';
import ScreenTitleV2 from '../shared/ScreenTitleV2';
import { useAppStore, sliceReady, EVOLUTION_TAB_SLICES } from '../../store';
import ACarregar from '../shared/ACarregar';
import { useEvolutionView } from '../../store/evolution/useEvolutionView';
import '../../store/evolution/views/run';
import '../../store/evolution/views/gym';
import '../../store/evolution/views/nutrition';
import '../../store/evolution/views/body';
import { useCalendarPeriod } from '../../utils/useCalendarPeriod';
import { TabReadyContext } from '../../utils/settledTab';
import { CORRIDA, GINASIO, NUTRICAO, CORPO } from '../BI/TimeFilterBar';
import { fmtNumber, spellFem } from '../../utils/verdicts/shared';
import { formatPace } from '../../utils/run';
import { BODY_METRIC_BY_KEY, fmtMetric, fmtDayShort } from '../../utils/body';
import CoachInsightsDock from '../BI/CoachInsightsDock';
import Run from '../Run/Run';
import Gym from '../Gym/Gym';
import Nutrition from '../Nutrition/Nutrition';
import Body from '../Body/Body';
import OverviewDashboard from './OverviewDashboard';

/* A Evolução no Design v2 (direção C · Painel, fase 2; utils/designV2.js). Só com o v2 ligado: o
   Dashboard.jsx escolhe-a. Um só nível de separadores (Corrida, Ginásio, Nutrição, Corpo) e o
   período num seletor compacto (o mesmo periodStore dos dashboards de sempre: mudar aqui muda lá).
   Em cada área, de cima para baixo:
   · o número herói do período (km, treinos, kcal por dia, peso);
   · a Carol numa linha, com o traço ciano, sem siglas (plainVerdict);
   · os blocos de sempre (os dashboards do v1 lite, com os gráficos, as entradas animadas e o
     botão de explicar de cada ChartFrame), vestidos pelo v2-evolucao.css: sem a barra de pílulas,
     sem o navegador ‹ › (sobe para o cabeçalho) e sem a frase do veredicto (já dita em cima).
   O Geral é o 1.º separador (revisão de 2026-11-25): o resumo dos quatro pilares de sempre
   (OverviewDashboard), sem número herói nem seletor de período, que ele já traz por pilar. */

export const AREAS = [
  { key: 'hub', label: 'Geral', options: null, Body: null },
  { key: 'corrida', label: 'Corrida', options: CORRIDA, Body: Run },
  { key: 'ginasio', label: 'Ginásio', options: GINASIO, Body: Gym },
  { key: 'nutricao', label: 'Nutrição', options: NUTRICAO, Body: Nutrition },
  { key: 'corpo', label: 'Corpo', options: CORPO, Body: Body },
];
const AREA_BY_KEY = Object.fromEntries(AREAS.map((a) => [a.key, a]));
const ALIASES = { holistica: 'hub' };

const plural = (n, one, many) => (n === 1 ? one : many);

// O estado vazio de cada área (o dado principal a zero) e a ação que o resolve.
const EMPTY_TEXT = {
  corrida: 'Ainda sem corridas neste período',
  ginasio: 'Ainda sem treinos neste período',
  nutricao: 'Ainda sem refeições neste período',
  corpo: 'Ainda sem avaliações',
};
const REGISTAR = {
  corrida: { tab: 'corrida', mode: 'run', label: 'Registar uma corrida' },
  ginasio: { tab: 'ginasio', mode: 'workout', label: 'Registar um treino' },
  nutricao: { tab: 'nutricao', mode: 'meal', label: 'Registar uma refeição' },
  corpo: { tab: 'corpo', mode: 'assessment', label: 'Registar uma avaliação' },
};

/* As siglas saem do texto visível do v2 (a fórmula partilhada não muda: só a frase mostrada).
   A ordem conta: «Z3+» antes de «Z3». Os travessões também saem (direção C). */
const PLAIN = [
  [/\bem Z3\+/g, 'acima do ritmo fácil'],
  [/\bZ3\+/g, 'acima do ritmo fácil'],
  [/\bem Z[12]\b/g, 'no ritmo fácil'],
  [/\bZ[12]\b/g, 'ritmo fácil'],
  [/\bZ3\b/g, 'ritmo moderado'],
  [/\bZ[45]\+?/g, 'ritmo forte'],
  [/\bO VDOT médio\b/g, 'A forma pelo treino'],
  [/\bo VDOT médio\b/g, 'a forma pelo treino'],
  [/\bVDOT\b/g, 'forma pelo treino'],
  [/\bACWR\b/g, 'carga'],
  [/\s*—,/g, ','],
  [/\s+—\s+/g, ': '],
  [/—/g, ', '],
];
export function plainVerdict(text) {
  if (!text) return '';
  return PLAIN.reduce((t, [re, to]) => t.replace(re, to), String(text));
}

const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** «2 corridas» ou «duas corridas» (`fem`), «2 treinos» ou «dois treinos»: a contagem do herói,
 *  dita com algarismos ou por extenso. `nounRe`: o nome já como expressão (plurais irregulares,
 *  «avaliação»/«avaliações»), em vez de `noun` + «s». */
export function countPattern(n, noun, { fem = true, nounRe = null } = {}) {
  const k = Number(n);
  if (!Number.isInteger(k) || k <= 0) return null;
  const extenso = !fem && k === 1 ? 'um' : !fem && k === 2 ? 'dois' : spellFem(k);
  const nome = nounRe ? `(?:${nounRe})(?![\\p{L}])` : `${escapeRe(noun)}s?(?![\\p{L}])`;
  return new RegExp(`(^|[^\\d])(${k}|${escapeRe(extenso)})\\s+${nome}`, 'iu');
}

/* Os padrões do que repete o herói. Um número com casas ou milhares («24,5», «2 150») apanha-se à
   letra. Um inteiro sem separador («3», «850») não se apanha solto, que apanhava qualquer «3»
   («em 3 das últimas 4 semanas»): só com a unidade do herói a seguir («850 kcal») e com a contagem
   com o nome (`hero.also`). */
function heroPatterns(hero) {
  const n = hero?.n != null ? String(hero.n).trim() : '';
  if (!n) return [];
  const also = (hero.also || []).filter(Boolean);
  if (/^\d+$/.test(n)) {
    const u = hero.u ? String(hero.u).trim() : '';
    return u ? [new RegExp(`(^|[^\\d.,])${n}\\s*${escapeRe(u)}(?![\\p{L}])`, 'iu'), ...also] : also;
  }
  return [new RegExp(`(^|[^\\d.,])${escapeRe(n)}(?![\\d]|[.,]\\d)`), ...also];
}

/** Parte uma frase pelas vírgulas, pontos e vírgulas e dois pontos fora de parênteses:
 *  [{ t: 'troço', sep: ', ' }], o separador que vem a seguir a cada troço. */
function troços(frase) {
  const out = [];
  let depth = 0; let cur = '';
  for (let i = 0; i < frase.length; i += 1) {
    const c = frase[i];
    if (c === '(') depth += 1;
    if (c === ')') depth = Math.max(0, depth - 1);
    // A vírgula decimal («24,5») e os dois pontos das horas («10:40») não partem a frase.
    const decimal = (c === ',' || c === ':') && /\d/.test(frase[i - 1] || '') && /\d/.test(frase[i + 1] || '');
    if (depth === 0 && !decimal && (c === ',' || c === ';' || c === ':')) {
      let sep = c;
      while (frase[i + 1] === ' ') { sep += ' '; i += 1; }
      out.push({ t: cur, sep });
      cur = '';
    } else cur += c;
  }
  out.push({ t: cur, sep: '' });
  return out;
}

const maiuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/* As palavras do âmbito (o período, o mês, «esta semana», «até agora») e os conectores: o que sobra
   de uma frase sem o número, quando ela não diz mais nada. Um veredito curto («Bom ritmo») não é
   âmbito e fica. */
const AMBITO = new Set([
  'esta', 'este', 'nesta', 'neste', 'essa', 'esse', 'nessa', 'nesse', 'em', 'no', 'na', 'nos', 'nas', 'de', 'do', 'da',
  'dos', 'das', 'ao', 'aos', 'pelo', 'pela', 'num', 'numa', 'por', 'desde', 'até', 'agora', 'já', 'hoje', 'ontem', 'e',
  'o', 'a', 'os', 'as', 'semana', 'semanas', 'mês', 'meses', 'trimestre', 'trimestres', 'ano', 'anos', 'período',
  'períodos', 'dia', 'dias', 'passada', 'passado', 'passadas', 'passados', 'anterior', 'anteriores', 'último',
  'últimos', 'última', 'últimas', 'fechada', 'fechado', 'fechadas', 'fechados', 'total', 'média', 'º', 'ª',
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro',
  'dezembro', 'jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez',
]);
const palavrasDe = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
// Um verbo conjugado (as formas que os vereditos usam): com ele, o resto já diz alguma coisa.
const VERBO = /^(?:é|são|está|estás|estão|esteve|foi|foram|há|houve|tens|tem|têm|vais|vai|fica|ficas|ficou|falta|faltam)$|(?:ou|aste|este|iste|eu|iu|ei|ámos|emos)$/;
/* O que sobra de uma frase sem o trecho do herói não diz nada: só âmbito («Na semana passada»), ou —
   a rede, para o que a lista não tenha — até duas palavras sem verbo, das quais no máximo uma fora da
   lista («Em média», «Desde 3 set»). «Bom ritmo» e «Com calma» (duas palavras fora da lista) ficam. */
function naoDizNada(s) {
  const w = palavrasDe(s);
  const fora = w.filter((p) => !AMBITO.has(p) && !/^\d+$/.test(p));
  if (fora.length === 0) return true;
  return w.length <= 2 && fora.length <= 1 && !w.some((p) => VERBO.test(p));
}
// O conector que abria o troço seguinte ao que saiu («…, e o ritmo subiu» → «O ritmo subiu»).
const semConector = (s) => s.replace(/^(?:e|mas|com|porém)\s+/i, '');

/** Uma frase sem o trecho que repete o herói, ou '' quando ela não é mais do que isso. */
function semOTrecho(frase, res) {
  const repete = (s) => res.some((re) => re.test(s));
  if (!repete(frase)) return frase;
  const fim = /[.!?]$/.test(frase) ? frase.slice(-1) : '';
  let corpo = fim ? frase.slice(0, -1) : frase;
  // 1. Entre parênteses («(23,1 vs 17,6 km)»): sai o parêntese, a frase fica inteira.
  corpo = corpo.replace(/\s*\([^()]*\)/g, (p) => (repete(p) ? '' : p));
  if (!repete(corpo)) return `${corpo}${fim}`;
  // 2. Num troço da frase («3 corridas e 24,5 km, acima do habitual»): sai o troço, fica o resto.
  const partes = troços(corpo).map((p) => ({ ...p, sai: repete(p.t) }));
  // O conector só sai do troço logo a seguir a um que saiu («3 corridas e 24,5 km, e o ritmo subiu»):
  // o da própria frase fica («Mas o ritmo caiu, 24,5 km.» → «Mas o ritmo caiu.»).
  // Os dois pontos que apresentavam o troço que saiu saem com ele (19.ª crítica, P2: «o peso quase não
  // mexeu: em 14 dias.»): fica o separador do troço que saiu («…quase não mexeu, em 14 dias.»).
  const sepDe = (p, i) => (p.sep.trim() === ':' && partes[i + 1]?.sai && partes[i + 1].sep ? partes[i + 1].sep : p.sep);
  const ficam = partes
    .map((p, i) => (p.sai ? null : { ...p, sep: sepDe(p, i), t: i > 0 && partes[i - 1].sai ? semConector(p.t.trim()) : p.t }))
    .filter(Boolean);
  // 3. Sem nada além do âmbito («Na semana passada: 1 corrida e 5,0 km»): a frase sai inteira. Um
  //    veredito curto («Bom ritmo, 3 treinos.») fica.
  if (naoDizNada(ficam.map((p) => p.t).join(' '))) return '';
  const texto = ficam.map((p, i) => (i < ficam.length - 1 ? p.t + p.sep : p.t)).join('').trim();
  return `${maiuscula(texto)}${fim}`;
}

/** A frase da Carol sem repetir o número do herói (5.ª crítica, P2). Sai só o trecho que o repete
 *  (o parêntese ou o troço da frase), para o veredito ficar; a frase inteira só quando não é mais do
 *  que a repetição (com o âmbito). Sem nada que fique, ''. */
export function withoutHeroNumber(text, hero) {
  if (!text) return '';
  const res = heroPatterns(hero);
  if (!res.length) return text;
  const frases = String(text).split(/(?<=[.!?])\s+/);
  return frases.map((f) => semOTrecho(f, res)).filter(Boolean).join(' ').trim();
}

/** O número herói de cada área, a partir da vista pré-calculada (a mesma dos dashboards). */
/* O título do período a meio da frase, com minúscula (19.ª crítica, P3: «0 aulas, Esta semana»). */
const aMeio = (t) => (t ? t.charAt(0).toLowerCase() + t.slice(1) : t);

function heroOf(area, view, title) {
  if (!view) return null;
  if (area === 'corrida') {
    const cur = view.cur || {};
    if (!view.hasRuns) return { n: '0', u: 'km', l: 'ainda sem corridas registadas' };
    const pace = cur.paceSec > 0 ? { v: `${formatPace(cur.paceSec)} /km`, l: 'ritmo médio' } : null;
    return {
      n: fmtNumber(cur.km || 0, 1),
      u: 'km',
      l: `em ${cur.count || 0} ${plural(cur.count, 'corrida', 'corridas')}, ${aMeio(title)}`,
      right: pace,
      also: [countPattern(cur.count, 'corrida')],
    };
  }
  if (area === 'ginasio') {
    const cur = view.cur || {};
    if (!view.hasSessions) return { n: '0', u: 'treinos', l: 'ainda sem treinos registados' };
    const total = cur.total || 0;
    const per = view.weeks?.perWeekStrength;
    return {
      n: String(total),
      u: plural(total, 'treino', 'treinos'),
      l: `${cur.strength || 0} de força e ${cur.classes || 0} ${plural(cur.classes, 'aula', 'aulas')}, ${aMeio(title)}`,
      right: per != null ? { v: fmtNumber(per, 1), l: 'força por semana' } : null,
      also: [countPattern(total, 'treino', { fem: false })],
    };
  }
  if (area === 'nutricao') {
    if (view.kind === 'dia') return null; // o cartão do dia, logo abaixo, já é o número do dia
    const cal = view.summary?.byKey?.calories;
    const prot = view.summary?.byKey?.protein;
    if (!cal || cal.avg == null) return { n: '0', u: 'kcal', l: `sem refeições registadas, ${aMeio(title)}` };
    return {
      n: fmtNumber(Math.round(cal.avg), 0),
      u: 'kcal',
      l: `por dia, em ${cal.nDays} ${plural(cal.nDays, 'dia', 'dias')} com registo`,
      right: prot?.avg != null ? { v: `${fmtNumber(Math.round(prot.avg), 0)} g`, l: 'proteína por dia' } : null,
    };
  }
  if (area === 'corpo') {
    if (!view.hasAny) return { n: '0', u: 'avaliações', l: 'ainda sem avaliações registadas' };
    if (view.kind === 'dia' || !Array.isArray(view.rows)) return null;
    const row = view.rows.find((r) => r.key === 'weight_kg') || view.rows[0];
    if (!row) return null;
    const metric = BODY_METRIC_BY_KEY[row.key];
    const reading = row.last || row.lastBefore;
    if (!metric || !reading) {
      const n = view.count || 0;
      return { n: String(n), u: plural(n, 'avaliação', 'avaliações'), l: title, also: [countPattern(n, null, { nounRe: 'avalia(?:ção|ções)' })] };
    }
    const [num, ...unit] = fmtMetric(metric, reading.value).split(' ');
    return {
      n: num,
      u: unit.join(' '),
      l: `${metric.label ? `${metric.label.toLowerCase()}, ` : ''}${row.last ? 'última leitura' : 'a leitura anterior'} a ${fmtDayShort(reading.date, view.period?.end)}`,
      right: row.goal != null ? { v: fmtMetric(metric, row.goal), l: 'objetivo' } : null,
    };
  }
  return null;
}

function PeriodBar({ area, cal }) {
  const id = useId();
  const { options } = AREA_BY_KEY[area];
  const title = cal.label?.title || '';
  const sub = cal.kind === 'semana' ? cal.label?.range : null;
  // Na vista Dia, o cartão do dia (Nutrição) e a avaliação (Corpo) trazem o seu próprio navegador.
  const isDay = cal.kind === 'dia';
  return (
    <div className="v2-evo-period" data-testid="evo-v2-period">
      {isDay ? <p className="v2-evo-when" data-testid="evo-v2-period-title"><b>Dia</b></p> : (
      <div className="v2-evo-nav">
        <button type="button" className="v2-evo-arrow" onClick={cal.prev} aria-label="Período anterior">
          <ChevronLeft size={20} aria-hidden="true" />
        </button>
        <p className="v2-evo-when" aria-live="polite" data-testid="evo-v2-period-title">
          <b>{title}</b>
          {sub && <span>{sub}</span>}
        </p>
        <button type="button" className="v2-evo-arrow" onClick={cal.next} disabled={!cal.canGoNext} aria-label="Período seguinte" aria-describedby={cal.canGoNext ? undefined : `${id}-fim`}>
          <ChevronRight size={20} aria-hidden="true" />
        </button>
        {/* Porque está desativada (6.ª crítica, P2). */}
        {!cal.canGoNext && <span id={`${id}-fim`} className="sr-only">Ainda não chegou: este é o período atual.</span>}
      </div>
      )}
      <label className="v2-evo-select" htmlFor={id}>
        <span className="sr-only">Período</span>
        <select id={id} value={cal.kind} onChange={(e) => cal.setKind(e.target.value)} data-testid="evo-v2-kind">
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
      {!isDay && cal.offset < 0 && (
        <button type="button" className="v2-evo-back" onClick={() => cal.setKind(cal.kind)}>
          Voltar ao período atual
        </button>
      )}
      {cal.note && <p className="v2-evo-note" data-testid="evo-v2-period-note">{cal.note}</p>}
    </div>
  );
}

/* O Geral: o resumo de sempre, com a navegação para cada área pelo mesmo setActiveTab. */
function GeralArea({ onGo }) {
  const ready = useAppStore((s) => sliceReady(s, EVOLUTION_TAB_SLICES.hub || []));
  return (
    <div className="v2-evo-area" role="tabpanel" id="evo-v2-panel-hub" aria-labelledby="evo-v2-tab-hub" data-testid="evo-v2-area-hub">
      {/* Até as fatias chegarem, «A carregar…» em vez dos vazios e dos convites (21.ª crítica, n.º 1 e 12). */}
      {!ready ? <ACarregar testId="evo-v2-loading" /> : (
      <div className="v2-evo-body" data-testid="evo-v2-body">
        <TabReadyContext.Provider value={ready}>
          <OverviewDashboard scrollToTab={onGo} />
        </TabReadyContext.Provider>
      </div>
      )}
    </div>
  );
}

function Area({ area }) {
  const view = useEvolutionView(area);
  const cal = useCalendarPeriod(area, { dataStartISO: view?.dataStartISO });
  const ready = useAppStore((s) => sliceReady(s, EVOLUTION_TAB_SLICES[area] || []));
  const { Body: AreaBody, label } = AREA_BY_KEY[area];
  const title = cal.label?.title || '';
  // A vista do Corpo ainda pode vir do tipo anterior durante a troca: só vale a do tipo atual.
  const v = view && view.kind === cal.kind ? view : null;
  const hero = heroOf(area, v, title);
  /* Zero não é herói (crítica de design de 2026-11-25): «0 kcal», «0 avaliações» davam um número
     enorme a dizer nada. Com o dado principal a zero, um estado vazio que diz o que fazer. */
  const heroVazio = hero && Number(String(hero.n).replace(/\s/g, '').replace(',', '.')) === 0;
  const registar = REGISTAR[area];
  /* Um só estado vazio por ecrã (4.ª crítica, P2): sem registo nenhum na área, fala só o cartão vazio
     dela (EmptyModuleState, com a ação); sem o painel vazio nem a frase da Carol. As mesmas regras dos
     dashboards (hasRuns, hasSessions, hasAnyMeals + água, hasAny). */
  const waterLogs = useAppStore((s) => s.waterLogs);
  const semNada = !!v && (
    (area === 'nutricao' && !v.hasAnyMeals && !(waterLogs || []).length)
    || (area === 'corpo' && !v.hasAny)
    || (area === 'ginasio' && !v.hasSessions)
    || (area === 'corrida' && !v.hasRuns));
  // Sem repetir o número do herói (5.ª crítica, P2): a frase que o diz sai, fica o resto.
  const say = semNada ? null : withoutHeroNumber(plainVerdict(v?.verdict?.text), heroVazio ? null : hero);
  /* Até as fatias da área chegarem, «A carregar…»: nem «Ainda sem corridas», nem o convite a registar, nem um
     herói a zero (21.ª crítica, n.º 1 e 12). */
  if (!ready) {
    return (
      <div className="v2-evo-area" role="tabpanel" id={`evo-v2-panel-${area}`} aria-labelledby={`evo-v2-tab-${area}`} data-testid={`evo-v2-area-${area}`}>
        <PeriodBar area={area} cal={cal} />
        <ACarregar testId="evo-v2-loading" />
      </div>
    );
  }

  return (
    <div className="v2-evo-area" role="tabpanel" id={`evo-v2-panel-${area}`} aria-labelledby={`evo-v2-tab-${area}`} data-testid={`evo-v2-area-${area}`}>
      <PeriodBar area={area} cal={cal} />
      <div className="v2-evo-top v2-enter">
        {heroVazio && !semNada && (
          <section className="v2-panel v2-empty" data-testid="evo-v2-empty">
            <span>{EMPTY_TEXT[area]}{title ? ` (${title})` : ''}.</span>
            {registar && (
              <button type="button" className="v2-act is-acc" onClick={() => { const st = useAppStore.getState(); if (st.setActiveTab?.(registar.tab) !== false) st.setOpenCreationMode?.(registar.mode); }}>
                {registar.label}
              </button>
            )}
          </section>
        )}
        {hero && !heroVazio && (
          <section className="v2-hero" data-fill={area} data-testid="evo-v2-hero" aria-label={`${label}, ${title}`}>
            <div className="min-w-0">
              <div className="v2-evo-hero-n">
                <span className="v2-hero-n v2-num" data-testid="evo-v2-hero-n">{hero.n}</span>
                {hero.u && <span className="v2-evo-hero-u">{hero.u}</span>}
              </div>
              <div className="v2-hero-l">
                {hero.l}
              </div>
            </div>
            {hero.right && (
              <div className="v2-hero-r">
                <b className="v2-num">{hero.right.v}</b>
                <span>{hero.right.l}</span>
              </div>
            )}
          </section>
        )}
        {say && (
          <div className="v2-say" data-testid="evo-v2-say">
            <i aria-hidden="true" />
            <p><span className="v2-who">Carol.</span> {say}</p>
          </div>
        )}
      </div>
      {/* Os blocos de sempre (v1 lite): gráficos, entradas e o «Carol explica» de cada um. */}
      <div className="v2-evo-body" data-testid="evo-v2-body">
        <TabReadyContext.Provider value={ready}>
          <AreaBody heroShown={!!hero && !heroVazio} emptyShown={heroVazio && !semNada} />
        </TabReadyContext.Provider>
      </div>
    </div>
  );
}

export default function DashboardV2({ activeModule }) {
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const key = ALIASES[activeModule] || activeModule;
  const area = AREA_BY_KEY[key] ? key : 'corrida';

  const go = (k) => { if (k !== area) setActiveTab?.(k); };
  const onKey = (e) => {
    const i = AREAS.findIndex((a) => a.key === area);
    let j = null;
    if (e.key === 'ArrowRight') j = (i + 1) % AREAS.length;
    else if (e.key === 'ArrowLeft') j = (i - 1 + AREAS.length) % AREAS.length;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = AREAS.length - 1;
    if (j == null) return;
    e.preventDefault();
    go(AREAS[j].key);
    // O foco segue o separador escolhido (padrão de separadores com ativação automática).
    requestAnimationFrame(() => document.getElementById(`evo-v2-tab-${AREAS[j].key}`)?.focus());
  };

  return (
    <div className="v2-screen v2-evo pb-2 tab-enter-fade" data-testid="evolucao-v2">
      {/* Lote 6 (r32 §2): o título do ecrã é o h1, na moldura comum. */}
      <ScreenTitleV2 title="Evolução" testId="evolucao-title" />
      <div className="v2-evo-tabs" role="tablist" aria-label="Área" data-testid="evo-v2-tabs" onKeyDown={onKey}>
        {AREAS.map((a) => {
          const on = a.key === area;
          return (
            <button
              key={a.key}
              type="button"
              role="tab"
              id={`evo-v2-tab-${a.key}`}
              aria-selected={on}
              // Só o separador ativo tem painel montado: os outros não apontam para nada.
              aria-controls={on ? `evo-v2-panel-${a.key}` : undefined}
              tabIndex={on ? 0 : -1}
              className={on ? 'is-on' : undefined}
              // O separador ativo cheio na cor da área; o Geral não tem cor (v2.css, data-fill).
              data-fill={on && a.key !== 'hub' ? a.key : undefined}
              onClick={() => go(a.key)}
            >
              {a.label}
            </button>
          );
        })}
      </div>
      {/* key: trocar de área remonta-a, e as entradas dos gráficos voltam a correr. */}
      {area === 'hub' ? <GeralArea key="hub" onGo={go} /> : <Area key={area} area={area} />}
      <CoachInsightsDock />
    </div>
  );
}
