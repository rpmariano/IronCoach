import { SAVE_NETWORK_TEXT, SAVE_RETRY_SAFE_TEXT, KEPT_OLD_TEXT, NO_ANSWER_TEXT, QUOTA_KEPT_OLD_TEXT } from '../../utils/clientRequestId';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import LogoLoader from './LogoLoader';
import CarolCena, { cenaAreaOf } from './CarolCena';
import { prefersReducedMotion } from '../../utils/coachBubbles';
import { useAppStore } from '../../store';
import { todayISO } from '../../lib/utils';
import { classifyAnalysisFailure } from '../../utils/saveFailure';
import { isFocusLost } from '../../utils/usefulFocus';

export { classifyAnalysisFailure };

/* A espera com a Carol a dizer o que está a ler (2026-09-19). Cada registo
   por foto são 5 a 15 s de espera; um esqueleto mudo não diz se está a
   andar. Estas frases descrevem o trabalho que a análise faz de facto
   (analyze-meal/run/gym/body) — não são progresso inventado: sucedem-se a
   um ritmo fixo e param na última até a resposta chegar, sem voltar ao
   início (um ciclo lê-se como "está preso"). Passados 12 s, ela diz que
   está a demorar — que é verdade. */
const PASSOS = {
  meal: ['A olhar para o prato…', 'A separar os alimentos…', 'A estimar as quantidades…', 'A fazer as contas às calorias e às macros…'],
  run: ['A ler o print…', 'A tirar a distância, o tempo e o ritmo…', 'A ver os parciais e a frequência cardíaca…', 'A comparar com o que o plano pedia…'],
  gym: ['A ler o treino…', 'A contar séries, repetições e cargas…', 'A juntar ao teu histórico…'],
  body: ['A ler a avaliação…', 'A tirar o peso e a composição…', 'A comparar com a última avaliação…'],
};
/* Sem plano aceite não há o que o plano pedia, e na primeira avaliação não há
   avaliação anterior: a última frase dizia uma comparação que não acontece
   (revisão de 2026-09-26). Listas fixas, não montadas a cada render — o
   useSteps recomeça os passos sempre que a lista muda. */
const PASSOS_SEM_REFERENCIA = {
  run: [...PASSOS.run.slice(0, -1), 'A ver onde encaixa na tua semana…'],
  body: [...PASSOS.body.slice(0, -1), 'A guardar como ponto de partida…'],
};
/* Escrito à mão, ou a editar um registo (bug #49): não há print nem prato
   para ler — "A ler o print…" seria trabalho que não acontece. */
const PASSOS_MANUAL = {
  meal: ['A ler os alimentos…', 'A estimar as quantidades…', 'A fazer as contas às calorias e às macros…'],
  run: ['A ler os teus números…', 'A ver os parciais e a frequência cardíaca…', 'A comparar com o que o plano pedia…'],
  gym: ['A ler o treino…', 'A juntar ao teu histórico…'],
  body: ['A ler a avaliação…', 'A comparar com a última avaliação…'],
};
const PASSOS_MANUAL_SEM_REFERENCIA = {
  run: [...PASSOS_MANUAL.run.slice(0, -1), 'A ver onde encaixa na tua semana…'],
  body: [...PASSOS_MANUAL.body.slice(0, -1), 'A guardar como ponto de partida…'],
};
/* As cores do texto na camada escura (20.ª crítica, P1 10): fixas, como a camada. Pior caso: a camada a 74 %
   sobre um ecrã branco (Claro), #474B51; todas passam 4,5:1 aí e no escuro. */
export const ANALYSIS_INK = { label: '#CBD5E1', step: '#DDD3FF', note: '#E2E8F0' };
export const ANALYSIS_SCRIM = [7, 12, 20, 0.74];

const PASSO_MS = 2400;
const DEMORA_MS = 12000;

export function analysisSteps(kind, semReferencia = false, manual = false) {
  const [base, semRef] = manual ? [PASSOS_MANUAL, PASSOS_MANUAL_SEM_REFERENCIA] : [PASSOS, PASSOS_SEM_REFERENCIA];
  return (semReferencia && semRef[kind]) || base[kind] || null;
}

/** Se a análise deste tipo não tem com que comparar: corrida sem plano aceite
 *  em curso com corridas, ou a primeira avaliação corporal. */
export function analysisLacksReference(kind, { coachPlans, coachPlanItems, bodyAssessments, today = todayISO() } = {}) {
  if (kind === 'run') {
    // Um plano acabado continua 'aceite', e o analyze-run só compara com o
    // que cobre a data (period_start <= data <= period_end).
    const dia = (v) => String(v || '').slice(0, 10);
    const aceites = new Set((coachPlans || [])
      .filter((p) => p?.status === 'aceite' && dia(p.period_start) <= today && today <= dia(p.period_end))
      .map((p) => p.id));
    return !(coachPlanItems || []).some((i) => i && aceites.has(i.plan_id) && i.kind === 'corrida' && i.status !== 'cancelado');
  }
  if (kind === 'body') return !(bodyAssessments || []).length;
  return false;
}

const CAUSA = {
  offline: { title: 'Estás sem rede', lead: 'Sem rede, as imagens não chegam a sair do telemóvel.' },
  network: { title: 'A ligação falhou', lead: null },
  timeout: { title: 'A análise demorou demais', lead: 'A rede está lenta, ou o servidor está ocupado.' },
  session: { title: 'A tua sessão expirou', lead: 'Volta a entrar na app; o que tens aqui não se perde.' },
  other: { title: 'Não consegui analisar', lead: null },
};

function useSteps(steps) {
  const reduced = prefersReducedMotion();
  const [i, setI] = useState(0);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!steps) return undefined;
    const timers = [];
    if (!reduced) {
      for (let k = 1; k < steps.length; k++) timers.push(setTimeout(() => setI(k), k * PASSO_MS));
    }
    timers.push(setTimeout(() => setSlow(true), DEMORA_MS));
    return () => timers.forEach(clearTimeout);
  }, [steps, reduced]);
  return { text: steps ? steps[reduced ? steps.length - 1 : i] : null, slow };
}

/* Os dois estados que faltavam aos registos que dependem da IA (ponto 7 do
   redesenho 6c; auditoria, achado 10: "nenhum estado de espera ou de erro").
   Vivem juntos porque são o mesmo momento visto de dois lados: a espera e a
   espera que falhou. Usados por MealRegistration, RunRegistration,
   GymRegistration e BodyRegistration, sempre com useAnalysis (ver
   src/utils/useAnalysis.js). */

/**
 * AnalysisSkeleton — a espera de uma análise: uma CAMADA FIXA centrada no ecrã
 * visível (portal para o body), com a cena da Carol da área, a linha «A Carol está a
 * analisar», as frases do que ela lê e a nota. Por cima do formulário, que fica
 * visível e esbatido por baixo (para o atleta ver o que escreveu) e não se mexe a meio
 * da análise (bloqueia os toques; o foco não fica preso). Sai com a análise; o erro é
 * AnalysisFailure, na barra.
 *
 * Camadas: abaixo da confirmação do registo (z 95) e dos modais (z 100), acima do
 * formulário e da navegação.
 *
 * Props:
 *   note   string  — a linha por baixo ("Isto leva uns segundos…")
 *   label  string  — rótulo acessível da região em espera
 *   kind   'meal' | 'run' | 'gym' | 'body' — o que se analisa: escolhe as frases e a cena
 *   manual bool    — escrito à mão (sem foto para ler): frases sem «a ler o print»
 */
/** A altura da cena: 30 % do ecrã, entre 96 e 200 px (landscape de telemóvel não corta). */
export const alturaDaCena = () => (typeof window === 'undefined' ? 200 : Math.max(96, Math.min(200, Math.round(window.innerHeight * 0.3))));

export function AnalysisSkeleton({
  // Não há aviso nenhum no fim da análise: prometê-lo deixava o atleta à
  // espera de uma coisa que não vem (revisão de 2026-09-26).
  note = 'Isto leva uns segundos. O que escreveste não se perde.',
  label = 'A analisar',
  kind = null,
  manual = false,
}) {
  const coachPlans = useAppStore((s) => s.coachPlans);
  const coachPlanItems = useAppStore((s) => s.coachPlanItems);
  const bodyAssessments = useAppStore((s) => s.bodyAssessments);
  const steps = analysisSteps(kind, analysisLacksReference(kind, { coachPlans, coachPlanItems, bodyAssessments }), manual);
  const step = useSteps(steps);
  const [semCena, setSemCena] = useState(false);
  /* A espera é uma CAMADA FIXA centrada no ecrã visível (pedido do Rui, 2026-10-26): inline,
     no topo do formulário, o atleta no telemóvel tinha de subir para a ver — e o bug #49
     ("não aparece o logotipo", 2026-10-06) tinha-se resolvido fazendo o ecrã subir até ela
     quando a análise começava. Fixa e centrada, fica à vista seja qual for o scroll, e esse
     scroll deixou de ser preciso (sai). Vai para o document.body (um portal): um antepassado com
     transform (as animações de entrada dos ecrãs) prendia o position:fixed ao antepassado.
     Bloqueia os toques (pointer-events: auto): o formulário não se mexe a meio da análise
     (decisão do Rui). O FOCO é que não fica preso: sem aria-modal, sem tabindex nem
     elementos focáveis — o teclado e os leitores de ecrã seguem como estão. Fica abaixo da
     confirmação do registo (RecordConfirmation, z 95) e dos modais (z 100) — o «Registo
     Guardado» do fim nunca fica tapado — e sai quando a análise acaba; o erro de análise (AnalysisFailure) fica na barra. */
  // A altura da cena acompanha o ecrã: um resize ou a rotação (portrait → landscape) recalculam-na.
  const [alturaCena, setAlturaCena] = useState(alturaDaCena);
  useEffect(() => {
    const recalcular = () => setAlturaCena(alturaDaCena());
    window.addEventListener('resize', recalcular);
    window.addEventListener('orientationchange', recalcular);
    return () => {
      window.removeEventListener('resize', recalcular);
      window.removeEventListener('orientationchange', recalcular);
    };
  }, []);
  /* A região role="status" monta-se VAZIA e preenche-se a seguir: um leitor de ecrã só anuncia
     o que muda numa região que já existia — montada com o conteúdo, a primeira frase perdia-se. */
  const [preenchida, setPreenchida] = useState(false);
  // Com um pequeno atraso: o VoiceOver no iOS só anuncia de forma fiável o que muda depois de a região existir há um instante.
  useEffect(() => {
    const t = setTimeout(() => setPreenchida(true), 150);
    return () => clearTimeout(t);
  }, []);
  const camada = (
    <div
      data-testid="analysis-skeleton"
      className="analysis-camada"
      role="status"
      aria-live="polite"
      aria-label={label}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 90,
        display: 'flex',
        // Centrada com margin:auto no conteúdo (e não align/justify center): se o conteúdo for
        // mais alto que o ecrã, começa no topo e a camada faz scroll, em vez de lhe cortar a cabeça.
        overflowY: 'auto',
        background: 'rgba(7,12,20,.74)',
        backdropFilter: 'blur(3px)',
        WebkitBackdropFilter: 'blur(3px)',
        pointerEvents: 'auto',
      }}
    >
      {preenchida && (
      <div data-testid="analysis-conteudo" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, maxWidth: 320, margin: 'auto', textAlign: 'center' }}>
        {/* O logotipo durante a análise (bug #49): desenha-se uma vez e fica a respirar até a
            resposta chegar — não recomeça, que um desenho em loop lê-se como "está preso" (ver
            LogoLoader). Decorativo: quem anuncia a espera é o role="status" desta camada. */}
        <div data-testid="analysis-logo" className="flex flex-col items-center" style={{ gap: 10, paddingTop: 4 }}>
          {/* A cena tem a altura reservada enquanto pode vir (sem salto de layout). */}
          <div className="flex items-center justify-center" style={{ minHeight: cenaAreaOf(kind) && !semCena ? alturaCena : undefined }}>
            <CarolCena kind={kind} size={alturaCena} fallback={<LogoLoader size={64} label={null} />} onFalhou={() => setSemCena(true)} />
          </div>
          {/* A Carol a trabalhar: a linha fixa por cima das frases (que descrevem o que a análise faz). */}
          {/* Cores claras fixas sobre a camada escura fixa (20.ª crítica, P1 10): as do tema ficavam escuras
              no Claro (1,25 a 1,6:1). ANALYSIS_INK, abaixo: ≥ 4,5:1 nos três temas, mesmo sobre um ecrã branco. */}
          <span data-testid="analysis-carol-line" style={{ fontSize: 12, fontWeight: 800, letterSpacing: 'var(--tracking-label)', textTransform: 'uppercase', color: ANALYSIS_INK.label }}>
            A Carol está a analisar
          </span>
          {steps && (
            <div data-testid="analysis-step" className="flex items-center justify-center" style={{ gap: 10 }}>
              <span className="min-w-0 text-center" style={{ fontSize: 13, fontWeight: 700, color: ANALYSIS_INK.step }}>
                <span key={step.text} className="fade-in" style={{ display: 'inline-block' }}>{step.slow ? 'Está a demorar mais do que o costume. Continuo.' : step.text}</span>
              </span>
              <span className="inline-flex items-center" style={{ gap: 4 }} aria-hidden="true">
                <span className="coach-typing-dot" />
                <span className="coach-typing-dot" style={{ animationDelay: '150ms' }} />
                <span className="coach-typing-dot" style={{ animationDelay: '300ms' }} />
              </span>
            </div>
          )}
        </div>
        {note && (
          <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55, color: ANALYSIS_INK.note }}>
            {note}
          </p>
        )}
      </div>
      )}
    </div>
  );
  return typeof document !== 'undefined' ? createPortal(camada, document.body) : camada;
}

/**
 * AnalysisFailure — a análise que falhou, na barra fixa do registo (RegistrationShell `failure`), por
 * cima do botão, que passa a «Tentar de novo» (11.ª crítica, P2). Era um cartão no topo do formulário,
 * enquanto outras falhas se diziam na barra. A regra da Carol mantém-se (CAROL.md, «O que evitar»):
 * diz o que aconteceu, e que nada se perdeu.
 *
 * Props:
 *   children     o que fazer, dito por quem monta
 *   detail       a mensagem da Edge Function: distingue «tenta outra vez» de «isto não se resolve sozinho»
 *   onManual     alternativa manual (rótulo: manualLabel)
 *   keptOld      o registo já existe (um reenvio que falhou): a quota não diz «ainda não ficou»
 *   quota        false | true | 'hour' | 'day' | 'final' — a quota (429) ou uma recusa final: a frase é a
 *                do servidor, sem causa técnica. «Por hoje chega» só no limite diário.
 */
export const QUOTA_KEPT_TEXT = 'Ainda não ficou guardado. O que escreveste fica aqui.';

export function AnalysisFailure({ title, children, detail, onManual, manualLabel = 'Seguir sem os prints', quota = false, keptOld = false }) {
  const cause = quota === 'final' ? 'final' : quota ? 'quota' : classifyAnalysisFailure(detail);
  const causa = quota
    ? { title: quota === 'day' ? 'Por hoje chega' : quota === 'final' ? 'Não consegui usar esta imagem' : 'Uma pausa', lead: null }
    : CAUSA[cause];
  // O botão que lançou a análise desativou-se e perdeu o foco: vem para o aviso, não para o topo.
  const ref = useRef(null);
  useEffect(() => {
    if (isFocusLost()) ref.current?.focus({ preventScroll: true });
  }, []);
  /* Foi a gravação que falhou, não a leitura: só essa frase (12.ª crítica, P2). Com o que quem monta diz
     («As fotos ficaram guardadas.») ficava a dizer que guardou e que não guardou. */
  /* A ligação que falhou ao guardar já diz tudo (19.ª crítica, A3-6): por cima, «A ligação falhou… podes
     seguir sem os prints» e, por baixo, «Pode já ter ficado guardado», duas coisas na mesma caixa. */
  // O reenvio que falhou (saveResend) também diz tudo sozinho (revisão da 20.ª).
  if (!quota && (/^Não consegui guardar/.test(String(detail || '')) || [SAVE_NETWORK_TEXT, SAVE_RETRY_SAFE_TEXT, KEPT_OLD_TEXT, NO_ANSWER_TEXT].includes(detail))) {
    return (
      <div ref={ref} tabIndex={-1} role="alert" data-testid="analysis-failure" data-cause="save" className="v2-fail">
        <p>{detail}</p>
        {onManual && <button type="button" className="v2-btn is-quiet is-sm is-auto mt-0" onClick={onManual}>{manualLabel}</button>}
      </div>
    );
  }
  /* A quota ao guardar (19.ª crítica, A4-9): diz-se que o registo ainda não ficou, e o que fica. A frase do
     servidor que já começa por «Por hoje» dispensa o título «Por hoje chega» (dizia-o duas vezes). */
  const repeteTitulo = quota === 'day' && /^Por hoje/.test(String(detail || ''));
  return (
    <div ref={ref} tabIndex={-1} role="alert" data-testid="analysis-failure" data-cause={cause} className="v2-fail">
      <p>
        {!repeteTitulo && <><b>{title || causa.title}.</b>{' '}</>}
        {quota ? (detail || null) : <>{causa.lead && <>{causa.lead} </>}{children}</>}
      </p>
      {quota && quota !== 'final' && <p data-testid="analysis-failure-kept" className="v2-fail-why">{keptOld ? QUOTA_KEPT_OLD_TEXT : QUOTA_KEPT_TEXT}</p>}
      {detail && !quota && <p data-testid="analysis-failure-detail" className="v2-fail-why">{detail}</p>}
      {onManual && <button type="button" className="v2-btn is-quiet is-sm is-auto mt-0" onClick={onManual}>{manualLabel}</button>}
    </div>
  );
}

export default AnalysisFailure;
