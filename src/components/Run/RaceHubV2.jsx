import React, { useState } from 'react';
import { ChevronDown, Info, TrendingUp } from 'lucide-react';
import { useToast } from '../shared/ToastProvider';
import '../../styles/v2-components.css';
import { semTravessao } from '../../utils/noDash';
import { formatDuration, formatPace } from '../../utils/run';
import { FUEL_LABEL, renderRacePlanFile, downloadFile, shareOrDownload, canShareFiles } from '../../utils/racePlanImage';
import { clockText } from '../../utils/startTime';
import { pacingRouteInput } from '../../utils/coursePacing';
import { runRaceAction } from '../../utils/raceActions';

/* O hub da prova no Design v2 (direção C · Painel, 2026-11-24; utils/designV2.js), antes da prova.
   Só a forma: o RaceHubView continua a calcular tudo (o momento, o plano, a previsão, o plano para
   o dia) e passa-o já feito. Os mesmos três momentos:
   · longe: o herói é a contagem (âmbar, é a prova), com o objetivo ou a previsão à direita;
   · última semana e dia: o herói é a chegada planeada (a soma dos troços), e os troços todos à
     vista; no dia, «Registar a prova» a âmbar logo a seguir ao herói.
   A Carol numa linha, com o traço ciano. O resto (o parecer da Carol inteiro, o macrociclo, o GPX,
   o site) fica recolhido por baixo, nas mesmas secções do hub de sempre. */

const nf1 = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 1 });
const kmN = (v) => nf1.format(Math.round(Number(v) * 10) / 10);
/** O abastecimento por tipo, pela ordem em que aparece: [{ label: 'Água', kms: ['5', '10'] }]. */
export function fuelLines(fuel) {
  const porTipo = new Map();
  for (const f of fuel || []) {
    const label = String(FUEL_LABEL[f.what] || f.what);
    if (!porTipo.has(label)) porTipo.set(label, []);
    porTipo.get(label).push(kmN(f.km));
  }
  return [...porTipo].map(([label, kms]) => ({ label: label.charAt(0).toUpperCase() + label.slice(1), kms }));
}

function Say({ text, testId }) {
  if (!text) return null;
  return (
    <div className="v2-say" data-testid={testId}>
      <i aria-hidden="true" />
      <p><span className="v2-who">Carol.</span> {semTravessao(text)}</p>
    </div>
  );
}

/* A etiqueta curta de cada troço (2 a 4 palavras), para caberem 6 a 8 no ecrã: o nome do troço do
   percurso, quando o plano o conhece; senão, a fase do plano. A instrução inteira do motor
   (racePacing.ts) fica a um toque na linha. */
/* O ponto de decisão vê-se na linha sem toque (o motor de ritmos, dev-back 5ca6e3a3/45afe760): numa
   subida ou descida do GPX a decisão junta-se à instrução dela («Ponto de decisão: …»), e num troço do site
   com nome a linha mostrava só o nome («Marginal»). Nos dois, «Decide aqui» junta-se ao nome. */
export function splitShortLabel(row) {
  const base = splitBaseLabel(row);
  const decide = row?.label === 'decidir' || /^Ponto de decisão/.test(String(row?.instruction || ''));
  return decide && base !== 'Decide aqui' ? `${base} · Decide aqui` : base;
}

function splitBaseLabel(row) {
  if (row?.route) return semTravessao(row.route);
  const ins = String(row?.instruction || '');
  if (row?.label === 'subida') return 'Subida';
  if (row?.label === 'descida') return 'Descida';
  if (row?.label === 'decidir') return 'Decide aqui';
  if (/^Arranque/.test(ins)) return 'Arranque controlado';
  if (/^Ainda a controlar/.test(ins)) return 'Ainda a controlar';
  if (/^Ritmo alvo/.test(ins)) return 'Ritmo do plano'; // o ritmo é o do plano, não o do objetivo (8.ª crítica)
  if (/^Aguentar/.test(ins)) return 'Aguentar';
  if (/^Se decidiste/.test(ins)) return 'Acelera, se decidiste';
  if (/^Final/.test(ins)) return 'Final';
  return semTravessao(ins.split(/[:.]/)[0]);
}

function Split({ row, effort }) {
  const [open, setOpen] = useState(false);
  const id = `v2-sp-${row.fromKm}-${row.toKm}`;
  return (
    <div className={`v2-sp-wrap${row.label === 'subida' ? ' is-up' : ''}`} data-testid="race-hub-v2-split">
      {/* O nome diz as unidades (17.ª crítica, P2): era «6 a 7 5:00 Decide aqui 35:14». */}
      <button type="button" className="v2-sp" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}
        aria-label={`Do km ${kmN(row.fromKm)} ao ${kmN(row.toKm)}: ${formatPace(row.paceSecPerKm)} por km, ${splitShortLabel(row)}. Ao fim deste troço, ${formatDuration(row.cumulativeSeconds)}.`}>
        <span className="v2-km">{kmN(row.fromKm)} a {kmN(row.toKm)}</span>
        <span className="min-w-0">
          <span className="v2-pace" style={effort ? { color: 'var(--v2-ink2)' } : undefined}>
            {formatPace(row.paceSecPerKm)}
            {/* A subida: a tinta de sempre e um ícone (4.ª crítica, P1: o ciano é da Carol). */}
            {row.label === 'subida' && <TrendingUp size={14} className="v2-sp-up" aria-hidden="true" data-testid="race-hub-v2-split-up" />}
          </span>
          <span className="v2-w" data-testid="race-hub-v2-split-label">{splitShortLabel(row)}<ChevronDown size={13} className={`v2-sp-chev${open ? ' is-open' : ''}`} aria-hidden="true" /></span>
        </span>
        <span className="v2-cum">{formatDuration(row.cumulativeSeconds)}</span>
      </button>
      <p id={id} hidden={!open} className="v2-sp-more" data-testid="race-hub-v2-split-more">{semTravessao(row.instruction)}</p>
    </div>
  );
}

function Splits({ plan }) {
  const effort = plan.effortMode;
  return (
    <div className="v2-splits" data-testid="race-hub-v2-splits">
      <div className="v2-sp is-head" aria-hidden="true" data-testid="race-hub-v2-splits-head"><span>Km</span><span>Ritmo /km</span><span>Acumulado</span></div>
      {plan.rows.map((row) => <Split key={`${row.fromKm}-${row.toKm}`} row={row} effort={effort} />)}
      {plan.fuel?.length > 0 && (
        <div className="v2-sp is-stop" data-testid="race-hub-v2-fuel">
          <span className="v2-km">Abastecer</span>
          {/* Por tipo, uma linha cada, a quebrar (19.ª crítica, P1): numa só linha cortava-se no km 14 de 13 abastecimentos. */}
          <span className="v2-w v2-fuel">
            {fuelLines(plan.fuel).map(({ label, kms }) => (
              <span key={label} className="v2-fuel-l" data-testid="race-hub-v2-fuel-line">{label}: km {kms.join(', ')}</span>
            ))}
          </span>
        </div>
      )}
    </div>
  );
}

/* O resto do Plano para o dia (revisão de 2026-11-25): o que o cartão de sempre tinha além dos
   troços e o v2 tinha perdido. A hora de partida (ou o atalho para a marcar), a indicação «por
   esforço» no trail, as notas do plano além da primeira, «Buscar o percurso» e guardar ou partilhar
   o plano como imagem, que é o que serve na manhã da prova sem rede. */
function PlanTools({ plan, race, moment, onGoToEdit, onFetchWebInfo, fetchingWebInfo }) {
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState('');
  const { showToast } = useToast();
  const startTime = clockText(race?.start_time);
  // Como a v1: com o GPX carregado o percurso já é conhecido, e «Buscar o percurso» não aparece.
  const canFetchRoute = !!onFetchWebInfo && !race?.web_info && !pacingRouteInput(race).hasCourse && !!race?.website?.toString().trim();
  const notas = plan ? (plan.ambitious ? plan.notes.slice(1) : plan.notes) : [];
  const guardar = async ({ viaShare = false } = {}) => {
    setErro('');
    setBusy(true);
    try {
      const file = await renderRacePlanFile(plan, race);
      if (viaShare) await shareOrDownload(file, race?.name ? `Plano · ${race.name}` : 'O meu plano de prova');
      else {
        downloadFile(file);
        // Confirma no fim, com o aviso de sempre (19.ª crítica): o botão voltava ao normal sem dizer nada.
        showToast('Imagem guardada.', 'success', { haptic: 'success' });
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setErro(viaShare
          ? 'Não consegui abrir a partilha. Guarda a imagem e abre-a a partir da galeria.'
          : 'Não consegui guardar a imagem. Tenta outra vez.');
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="v2-plan-tools" data-testid="race-hub-v2-plan-tools">
      {startTime ? (
        <p className="v2-sub" data-testid="race-pacing-start-time">Partida às {startTime}</p>
      ) : (
        <div className="v2-plan-row">
          <p className="v2-sub" data-testid="race-pacing-start-time-missing">{moment === 'dia' ? 'A hora de partida está por marcar.' : 'Sem hora de partida: marca-a para eu planear a véspera.'}</p>
          {/* Um só «Marcar a hora» no hub (revisão da 20.ª), com o destino do Início: os Detalhes, com o foco na hora. */}
          {(onGoToEdit || race?.id) && <button type="button" className="v2-link v2-link-inline" data-testid="race-pacing-edit" onClick={() => (race?.id ? runRaceAction({ kind: 'openRaceTime', label: 'Marcar a hora', raceId: race.id }) : onGoToEdit())}>Marcar a hora</button>}
        </div>
      )}
      {plan?.effortMode && (
        <p className="v2-sub" data-testid="race-pacing-effort">Por esforço: no trail o ritmo é só referência, o que manda é o esforço.</p>
      )}
      {notas.length > 0 && (
        <div data-testid="race-pacing-notes">
          {notas.map((n) => <p key={n} className="v2-sub v2-plan-note">{semTravessao(n)}</p>)}
        </div>
      )}
      {canFetchRoute && (
        <>
          <p className="v2-sub v2-plan-note">Sem o percurso o plano não ajusta subidas e descidas.</p>
          <button type="button" className="v2-btn is-quiet" data-testid="race-pacing-fetch-route" disabled={fetchingWebInfo} onClick={onFetchWebInfo}>
            {fetchingWebInfo ? 'A buscar o percurso…' : 'Buscar o percurso'}
          </button>
        </>
      )}
      {plan && (
        <div className="v2-plan-img">
          <button type="button" className="v2-btn is-quiet" data-testid="race-pacing-save-image" aria-disabled={busy || undefined} onClick={() => { if (!busy) guardar(); }}>
            {busy ? 'A preparar a imagem…' : 'Guardar como imagem'}
          </button>
          {canShareFiles() && (
            <button type="button" className="v2-btn is-quiet" data-testid="race-pacing-share-image" aria-disabled={busy || undefined} onClick={() => { if (!busy) guardar({ viaShare: true }); }}>
              Partilhar
            </button>
          )}
        </div>
      )}
      {erro && <p role="alert" className="v2-sub" style={{ color: 'var(--warn)' }}>{erro}</p>}
    </div>
  );
}

export default function RaceHubV2({
  race, moment, dateLine, meta, countdown, phaseLine, forecast, plan, daysToRace,
  overviewText, canRegister, onRegister, onGoToEdit, onFetchWebInfo = null, fetchingWebInfo = false,
  extras, carolSection, macro, course, site, modal, framed = false, racePhase = null,
}) {
  /* Depois da partida (6.ª crítica, P1; a fase de utils/raceDayPhase.js, a do Início e das Provas):
     às 10:33 de uma prova das 09:00 o hub ainda abria com «Parte a 5:09 /km e decide ao km 7», e o
     «regista-a» ficava no fundo. Agora abre com «Registar a prova» e a fala pós-prova; o plano de
     ritmos fica recolhido. */
  const partiu = moment === 'dia' && (racePhase === 'aCorrer' || racePhase === 'porRegistar');
  const target = forecast?.target || null;
  const predicted = forecast?.predicted || null;

  let hero;
  let leitura = null;
  if (moment === 'longe' || !plan) {
    // Longe, com os dois, eles vão para a grelha de baixo: à direita do herói não se repetem.
    const right = target && predicted && moment === 'longe' ? null
      : target ? { v: target.timeLabel, l: 'objetivo' } : predicted ? { v: predicted.timeLabel, l: 'previsão' } : null;
    hero = { n: moment === 'dia' ? 'Hoje' : countdown, l: phaseLine, right, race: true };
  } else if (target) {
    /* Com objetivo (decisão do Rui, 2.ª crítica, 2026-11-26): o número grande é o objetivo. A chegada
       planeada (a soma dos troços) contradizia-o quando era outra; fica numa linha secundária, só
       quando difere do objetivo em mais de 5 s. À direita, o que o treino aponta. */
    const plannedS = Math.round(plan.plannedFinishSeconds);
    const differs = Number.isFinite(plannedS) && plannedS > 0 && Math.abs(plannedS - target.seconds) > 5;
    /* Num objetivo ambicioso o plano monta-se sobre a previsão: a chegada dele É o que o treino aponta.
       Dita uma vez (7.ª crítica, P2: «50:40» aparecia à direita, na linha do plano e na leitura). */
    const planoEhOTreino = differs && predicted && Math.abs(plannedS - predicted.seconds) <= 5;
    /* A leitura da Carol quando o objetivo e o plano diferem (4.ª crítica, P2): o ritmo que o objetivo
       pede e o ritmo de partida. Num objetivo ambicioso não há ponto de decisão (Rui, 2026-12-14): a
       frase, aprovada por ele palavra por palavra, diz o que o treino aponta e para acelerar só no fim. */
    const km = Number(race?.distance_km);
    leitura = differs && !plan.effortMode && km > 0 && plan.firstKmPaceSecPerKm > 0
      ? (plan.ambitious && predicted
        ? `Os ${target.timeLabel} pedem ${formatPace(target.seconds / km)} /km, e o treino aponta ${predicted.timeLabel}. Parte a ${formatPace(plan.firstKmPaceSecPerKm)} /km e, se no fim sobrar força, acelera.`
        : `Os ${target.timeLabel} pedem ${formatPace(target.seconds / km)} /km. Parte a ${formatPace(plan.firstKmPaceSecPerKm)} /km.`)
      : null;
    hero = {
      n: target.timeLabel,
      l: `${moment === 'dia' ? 'Objetivo' : `Objetivo, ${daysToRace === 1 ? 'amanhã' : `daqui a ${daysToRace} dias`}`}${plan.effortMode ? ', por esforço' : ''}`,
      plano: differs ? `Plano de ritmos: ${formatDuration(plannedS)}${planoEhOTreino ? ', a previsão' : ''}` : null,
      right: predicted && !planoEhOTreino ? { v: predicted.timeLabel, l: 'previsão' } : null,
      race: false,
      testId: 'race-hub-target-hero',
    };
  } else {
    // Sem objetivo: a chegada planeada é a soma dos troços (racePacing.ts), como sempre.
    const finish = formatDuration(Math.round(plan.plannedFinishSeconds));
    // À direita, o número que não é a chegada: num objetivo ambicioso o plano monta-se sobre a
    // previsão (a chegada é ela), e o que fica a ver é o objetivo.
    const right = plan.basis === 'previsao'
      ? (target ? { v: target.timeLabel, l: 'objetivo' } : null)
      : (predicted ? { v: predicted.timeLabel, l: 'previsão' } : null);
    hero = {
      n: finish,
      l: `${moment === 'dia' ? 'chegada planeada' : `chegada planeada, ${daysToRace === 1 ? 'amanhã' : `daqui a ${daysToRace} dias`}`}${plan.effortMode ? ', por esforço' : ''}`,
      right,
      race: false,
    };
  }
  const ambitious = plan?.ambitious ? plan.notes?.[0] : null;
  const [showWhy, setShowWhy] = useState(false);
  const longeComDois = moment === 'longe' && target && predicted;
  // O ⓘ do objetivo ambicioso: na linha do plano, quando o herói é o objetivo.
  const whyToggle = (
    <button
      type="button"
      className="v2-info"
      data-testid="race-pacing-ambitious-toggle"
      aria-label="Porque é que o objetivo é ambicioso"
      aria-expanded={showWhy}
      aria-controls="race-pacing-ambitious"
      onClick={() => setShowWhy((v) => !v)}
    >
      <Info size={15} aria-hidden="true" />
    </button>
  );

  return (
    <div className="v2-screen" data-testid="race-hub-prerace" data-moment={moment} data-design="v2">
      <div className="v2-enter" data-testid="race-hub-v2-main">
        {/* Na moldura do ecrã (lote 6) o nome já é o título dela: aqui fica só a data e o resto. */}
        <header data-testid="race-hub-header" style={{ padding: framed ? '0 0 10px' : '2px 4px 10px' }}>
          {!framed && <h1 className="v2-title">{race?.name || 'Prova'}</h1>}
          <p className="v2-sub" data-testid="race-hub-meta"><span data-testid="race-hub-date">{dateLine}</span>, {meta}</p>
          {/* Sem distância, os quilómetros não se inventam, e o toque leva ao campo (21.ª crítica, n.º 29). */}
          {!(Number(race?.distance_km) > 0) && race?.id && (
            <button type="button" className="v2-link v2-link-inline" data-testid="race-hub-no-distance" onClick={() => runRaceAction({ kind: 'openRaceDistance', raceId: race.id })}>
              Falta a distância da prova.
            </button>
          )}
        </header>

        {partiu && (
          <>
            {canRegister && <button type="button" className="v2-btn is-race" data-testid="race-hub-register" onClick={onRegister}>Registar a prova</button>}
            <Say text={overviewText} testId="race-hub-day-line" />
          </>
        )}

        <section className="v2-hero" data-testid="race-hub-v2-hero">
          <div className="min-w-0">
            <div className={`v2-hero-n v2-num${hero.race ? ' is-race' : ''}`} data-testid={hero.testId || (plan && moment !== 'longe' ? 'race-pacing-finish' : 'race-hub-countdown')}>{hero.n}</div>
            <div className="v2-hero-l" data-testid="race-hub-phase">{hero.l}</div>
            {hero.plano && (
              <div className="v2-hero-l" data-testid="race-hub-plan-finish">
                {hero.plano}
                {ambitious && moment !== 'longe' && whyToggle}
              </div>
            )}
          </div>
          {hero.right && (
            <div className="v2-hero-r">
              <b className="v2-num">{hero.right.v}</b>
              <span>
                {hero.right.l}
                {ambitious && moment !== 'longe' && !hero.plano && whyToggle}
              </span>
            </div>
          )}
          {ambitious && moment !== 'longe' && (
            <p id="race-pacing-ambitious" hidden={!showWhy} className="v2-hero-why" data-testid="race-pacing-ambitious">{semTravessao(ambitious)}</p>
          )}
        </section>

        {leitura && moment !== 'longe' && !partiu && <Say text={leitura} testId="race-hub-plan-reading" />}

        {/* Com hora marcada, só depois da partida (9.ª crítica, P2: às 7h não há nada para registar); sem
            hora, não se sabe quando parte, e fica. */}
        {moment === 'dia' && canRegister && !partiu && !(race?.start_time && racePhase === 'antes') && (
          <button type="button" className="v2-btn is-race" data-testid="race-hub-register" onClick={onRegister}>Registar a prova</button>
        )}

        {/* Longe, com os dois: a diferença em número e a leitura, numa grelha de dois. */}
        {longeComDois && (
          <div className="v2-grid" data-testid="race-hub-v2-forecast">
            <div className="v2-cell"><b className="v2-num">{target.timeLabel}</b><span>objetivo{target.paceLabel ? `, ${target.paceLabel}` : ''}</span></div>
            <div className="v2-cell"><b className="v2-num">{predicted.timeLabel}</b><span>previsão{predicted.paceLabel ? `, ${predicted.paceLabel}` : ''}</span></div>
          </div>
        )}
        {moment === 'longe' && forecast?.line && <p className="v2-sub" style={{ marginTop: 10 }} data-testid="race-forecast-line">{semTravessao(forecast.line)}</p>}
        {moment === 'longe' && !target && onGoToEdit && (
          <button type="button" className="v2-btn is-quiet" data-testid="race-forecast-set-target" onClick={onGoToEdit}>Marcar o objetivo de tempo</button>
        )}


        {moment !== 'longe' && !partiu && (plan ? <Splits plan={plan} /> : (
          <div className="v2-splits" data-testid="race-pacing-card">
            <p className="v2-sub" style={{ padding: '8px 0' }}>Marca um objetivo de tempo para eu montar o plano.</p>
            {onGoToEdit && <button type="button" className="v2-btn is-quiet" style={{ marginBottom: 8 }} onClick={onGoToEdit}>Marcar o objetivo de tempo</button>}
          </div>
        ))}
        {moment !== 'longe' && !partiu && <PlanTools plan={plan} race={race} moment={moment} onGoToEdit={onGoToEdit} onFetchWebInfo={onFetchWebInfo} fetchingWebInfo={fetchingWebInfo} />}
        {partiu && plan && (
          <details className="v2-metodo" data-testid="race-hub-plan-collapsed">
            <summary>O plano dos ritmos</summary>
            {leitura && <Say text={leitura} testId="race-hub-plan-reading" />}
            <Splits plan={plan} />
          </details>
        )}

        {!partiu && <Say text={overviewText} testId={moment === 'dia' ? 'race-hub-day-line' : 'race-hub-v2-carol'} />}
      </div>

      <div className="v2-more">
        {extras}
        {carolSection}
        {macro}
        {modal}
        {course}
        {site}
      </div>
    </div>
  );
}

/* ── Depois da prova (fase 2, 2026-11-25) ─────────────────────────────────────────────────────
   O tempo oficial gigante; a comparação numa frase; a posição numa linha de três (geral, escalão,
   ritmo). Um só ritmo: o OFICIAL, o tempo oficial a dividir pela distância da PROVA (o hub de
   sempre mostrava o da corrida no topo e o da prova na comparação, e não batiam). O balanço da
   Carol numa linha com o traço ciano, que expande. «E agora?» e o «Editar o registo» discreto. */

const curto = (s) => {
  const a = Math.abs(Math.round(Number(s) || 0));
  if (a < 60) return `${a} s`;
  return formatDuration(a);
};
const ordinal = (n) => `${n}.º`;

/** A comparação com o que o treino apontava, numa frase. '' sem previsão. A diferença ao objetivo
 *  não entra: diz-se uma vez, no herói («objetivo 47:00, −0:54»; 7.ª crítica, P2, estava ×3). A
 *  direção em palavras de tempo: «mais rápido / mais lento» (era «abaixo» aqui e «Acima» na Carol,
 *  para a mesma coisa). */
export function doneSentence(breakdown) {
  const prev = breakdown?.rows?.find((r) => r.key === 'previsao');
  if (!prev) return '';
  return prev.delta === 0
    ? 'Exatamente a previsão.'
    : `${curto(prev.delta)} ${prev.delta < 0 ? 'mais rápido' : 'mais lento'} do que a previsão.`;
}

export function RaceDoneV2({
  race, finalSeconds, runDistanceKm = null, breakdown, details, carolText, onEditRun, onRegister, onNext, onTalk,
  markCompleted, extras, sections, sheets, framed = false, dateLine = null, meta = null,
}) {
  const [aberto, setAberto] = useState(false);
  /* «Oficial» só quando o tempo é o da organização (details.official_time_seconds); sem ele é a
     duração do relógio, e diz-se «Tempo da corrida». O ritmo divide pela distância da prova;
     sem ela, pela da corrida (como o hub de sempre). */
  const oficial = Number(details?.official_time_seconds) > 0;
  const raceKm = Number(race?.distance_km) || null;
  const km = raceKm || Number(runDistanceKm) || null;
  const pace = finalSeconds > 0 && km ? formatPace(Math.round(finalSeconds / km)) : null;
  const paceNote = !pace ? null
    : oficial && raceKm ? `O ritmo oficial é o tempo oficial a dividir pelos ${kmN(raceKm)} km da prova.`
    : raceKm ? `O ritmo é o tempo da corrida a dividir pelos ${kmN(raceKm)} km da prova.`
    : `O ritmo é sobre os ${kmN(km)} km da corrida.`;
  const n = (v) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? x : null; };
  const pos = n(details?.position);
  const participantes = n(details?.participants);
  const escalaoPos = n(details?.age_group_position);
  const escalao = typeof details?.age_group === 'string' ? details.age_group.trim() : '';
  const frase = doneSentence(breakdown);
  /* O tempo feito contra o objetivo, numa linha (2.ª crítica, 2026-11-26): «objetivo 47:00, +1:12».
     O delta é o real menos o objetivo (raceTimesBreakdown): + mais lento, − mais rápido. */
  const objRow = breakdown?.rows?.find((r) => r.key === 'objetivo');
  const vsTarget = objRow && finalSeconds > 0
    ? `objetivo ${objRow.timeLabel}, ${objRow.delta === 0 ? 'no segundo' : `${objRow.delta > 0 ? '+' : '−'}${formatDuration(Math.abs(objRow.delta))}`}`
    : null;
  const texto = carolText ? semTravessao(carolText) : null;
  // Mais lento que o objetivo a coral, mais rápido a verde (como no «Os tempos»).
  const vsTone = !objRow || objRow.delta === 0 ? '' : objRow.delta > 0 ? ' is-worse' : ' is-better';

  return (
    <div className="v2-screen" data-testid="race-hub-completed" data-design="v2">
      <div className="v2-enter" data-testid="race-done-v2-main">
        <header style={{ padding: framed ? '0 0 10px' : '2px 4px 10px' }}>
          {!framed && <h1 className="v2-title">{race?.name || 'Prova'}</h1>}
          {/* Um estado de cada vez (P2 da 2.ª crítica): «Concluída» só com o tempo, ou marcada à mão;
              por registar, o estado é o número grande, em baixo. */}
          {(finalSeconds > 0 || race?.status === 'concluida') && <p className="v2-sub" data-testid="race-done-v2-state">Concluída</p>}
          {/* A linha do hub antes da prova (20.ª crítica, bloco C): só dizia «Concluída». */}
          {dateLine && <p className="v2-sub" data-testid="race-hub-meta"><span data-testid="race-hub-date">{dateLine}</span>{meta ? `, ${meta}` : ''}</p>}
        </header>

        {finalSeconds > 0 ? (
          <section className="v2-res" data-testid="race-done-v2-hero">
            {/* A cor da prova (Proposta A, escolha do Rui, 2026-12-08): o tempo, a posição e o escalão
                a âmbar, o ritmo na cor da corrida; o bloco continua o painel. */}
            <div className="v2-res-n v2-num is-done" data-testid="race-final-time">{formatDuration(Math.round(finalSeconds))}</div>
            {vsTarget && <p className={`v2-res-vs${vsTone}`} data-testid="race-done-v2-vs-target">{vsTarget}</p>}
            <p className="v2-res-d" data-testid="race-done-v2-sentence">
              {oficial ? 'Tempo oficial.' : 'Tempo da corrida.'}{frase ? ` ${frase}` : ''}
            </p>
            <div className="v2-row3">
              <div><b className={`v2-num${pos ? ' is-race' : ''}`}>{pos ? ordinal(pos) : '–'}</b><span>{pos && participantes ? `geral, de ${new Intl.NumberFormat('pt-PT', { useGrouping: 'always' }).format(participantes)}` : 'geral'}</span></div>
              <div><b className={`v2-num${escalaoPos ? ' is-race' : ''}`}>{escalaoPos ? ordinal(escalaoPos) : '–'}</b><span>{escalao ? `escalão ${escalao}` : 'escalão'}</span></div>
              <div data-testid="race-done-v2-pace"><b className={`v2-num${pace ? ' is-run' : ''}`}>{pace || '–'}</b><span>{oficial && raceKm ? 'ritmo oficial/km' : 'ritmo/km'}</span></div>
            </div>
            {paceNote && <p className="v2-res-note" data-testid="race-done-v2-pace-note">{paceNote}</p>}
          </section>
        ) : (
          <section className="v2-res" data-testid="race-done-v2-hero">
            {race?.status === 'concluida' ? (
              <>
                <p className="v2-res-d" data-testid="race-done-v2-no-time">Sem tempo registado. Se quiseres, regista a corrida e mostro-te o tempo ao lado do objetivo.</p>
                <button type="button" className="v2-btn is-quiet" onClick={onRegister}>Registar a prova</button>
              </>
            ) : (
              <>
                <div className="v2-res-n v2-num is-race" data-testid="race-done-v2-por-registar">Por registar</div>
                <p className="v2-res-d">Não tenho a corrida desta prova. Regista-a e mostro-te o tempo final ao lado do objetivo.</p>
                <button type="button" className="v2-btn is-race" onClick={onRegister}>Registar a prova</button>
                {/* A saída secundária, para quem não quer registar. */}
                {markCompleted && <div className="v2-done-secondary" data-testid="race-done-v2-mark">{markCompleted}</div>}
              </>
            )}
          </section>
        )}

        {texto && (
          <div className="v2-say" data-testid="race-done-v2-carol">
            <i aria-hidden="true" />
            <button type="button" aria-expanded={aberto} onClick={() => setAberto((a) => !a)}>
              <p style={aberto ? undefined : { display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                <span className="v2-who">Carol.</span> {texto}
              </p>
            </button>
          </div>
        )}

        <h2 className="v2-label">E agora?</h2>
        {/* A próxima prova é a ação principal depois de uma prova: âmbar (pedido do Rui, 2026-12-08). Com a
            prova por registar, a principal é «Registar a prova», e esta fica neutra (19.ª crítica): eram
            dois botões âmbar iguais. */}
        <button type="button" className={`v2-btn ${finalSeconds > 0 || race?.status === 'concluida' ? 'is-race' : 'is-quiet'}`} data-testid="race-done-next" onClick={onNext}>Marcar a próxima prova</button>
        <button type="button" className="v2-btn is-quiet" data-testid="race-done-talk" onClick={onTalk}>Falar com a Carol</button>
        {onEditRun && (
          <button type="button" className="v2-link" data-testid="race-hub-edit-run" onClick={onEditRun}>Editar o registo</button>
        )}
      </div>

      <div className="v2-more">
        {extras}
        {sections}
      </div>
      {sheets}
    </div>
  );
}
