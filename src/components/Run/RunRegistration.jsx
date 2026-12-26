import React, { useState, useEffect, useMemo, useRef } from 'react';
import { saveNewRecord } from '../../utils/saveResend';
import { focusAfterRemove, focusFirstField, focusUseful } from '../../utils/usefulFocus';
import { ImagePlus, X, PencilLine, Footprints, Trophy, AlertTriangle, PersonStanding } from 'lucide-react';
import { dayLabel as formatDay } from '../../utils/dayLabel';
import { useAppStore } from '../../store';
import { opensSavedAnalysis, reanalisou } from '../../utils/savedAnalysis';
import { tirarPedidoMaisDados } from '../../utils/runMoreData';
import { scopedDraftKey } from '../../utils/draftScope';
import { useDraftUserId } from '../../utils/useDraftUserId';
import { supabase, invokeEdgeFunctionWithTimeout } from '../../lib/supabase';
import { ANALYZE_TIMEOUT_MS } from '../../lib/edgeTimeouts';
import { compressImage } from '../../lib/image';
import RaceMemoriesFields from './RaceMemoriesFields';
import { pickDiploma, pickMedal, pickPhotos, signRaceMemories, persistRaceMemories as persistRaceMemoriesShared, MAX_RACE_PHOTOS } from '../../utils/raceMemories';
import { diplomaFormValues } from '../../utils/diplomaReading';
import DiplomaReadingCard, { useDiplomaReading } from './DiplomaReadingCard';
import SaveRecordButton from '../shared/registration/SaveRecordButton';
import { AnalysisSkeleton, AnalysisFailure } from '../shared/AnalysisState';
import useAnalysis from '../../utils/useAnalysis';
import useQuotaHit, { leaveQuota } from '../../utils/useQuotaHit';
import SectionLabel from '../shared/SectionLabel';
import GlassCard from '../shared/GlassCard';
import Warning, { WarningAction } from '../shared/Warning';
import {
  parseDurationToSeconds, formatDuration, parsePaceToSeconds, formatPace,
  raceDistanceLabel, raceTerrainLabel, formatTargetTimeLabel,
} from '../../utils/run';
import { shoeLabel } from '../../utils/shoes';
import { formatDatePTShort } from '../../utils/racePlanEngine';
import { achievementsForRace } from '../../utils/achievements';
import { isFeatureOn, useFeature } from '../../utils/features';
import { raceResultSeconds, gpsMatchesOfficialDistance, raceTargetSeconds, racePredictionSeconds } from '../../utils/raceOutcome';
import { format, parseISO } from 'date-fns';
import { pt } from 'date-fns/locale';
import { todayISO } from '../../lib/utils';
import MissingMetricsBottomSheet from './MissingMetricsBottomSheet';
import ConfirmDeleteModal from '../shared/ConfirmDeleteModal';
import { useToast } from '../shared/ToastProvider';
import { showUndoToast, useUndoToastChain } from '../shared/undoToast';
import { ecrasQueSePerdem } from '../../../supabase/functions/_shared/sourceApps.ts';
import PremiumModal from '../shared/PremiumModal';
import { firstRecordMoment } from '../../utils/firstRecord';
import { runRecordMoment } from '@formulas/runRecord.ts';
import { checkRaceTime } from '@formulas/raceTimeSanity.ts';
import { zeroTimeProblem, clockProblem, slowTimeProblem, splitOverRunProblem, splitPaceProblem, splitsSumProblem, splitsTimeSumProblem, splitOverTimeProblem, heartRateOrderProblem, paceProblem, raceDistanceProblem, recordDateProblem, recordTimeProblem, runTimeProblem, valueProblem, positionProblem, splitSeconds, splitTimeProblem } from '../../utils/plausibleValues';
import RaceRemoveDialog from './RaceRemoveDialog';
import { WALK_TRAINING_TYPE, isWalk, runMatchesPlanItem } from '@formulas/runKinds.ts';
import RunTrainingTypeHelp from '../shared/RunTrainingTypeHelp';
import Chip from '../shared/Chip';
import DurationInput from '../shared/DurationInput';
import AddButton from '../shared/AddButton';
import Button from '../shared/Button';
import { usePersistedFormDraft, restorePersistedFormDraft, clearPersistedFormDraft, dayDraftKey, planItemDraftKey, raceDraftKey } from '../../utils/formDraftPersistence';
import { usePersistedDraftMedia } from '../../utils/draftMediaPersistence';
import { normalizeStartTime, startTimeInputValue } from '../../utils/startTime';
import { isRacePlanItem, planItemTitle, planItemWithDay } from '../../utils/homeModels';
import RegistrationShell, { focusMissingField } from '../shared/registration/RegistrationShell';
import useRegistrationExit from '../shared/registration/useRegistrationExit';
import useSavedLock from '../shared/registration/useSavedLock';
import { origemDe, abertoALeitura, podar, marcar, largarLidos, trocarAlvos, alvosParaEscritos } from '../../utils/fieldOrigins';
import PhotoReadSection from '../shared/registration/PhotoReadSection';
import { DraftResumedNote, withDraftRestart } from '../shared/registration/DraftResumed';
import PlanPrefillBanner from '../shared/registration/PlanPrefillBanner';
import RegistrationSection from '../shared/registration/RegistrationSection';
import { findPendingPlanItems } from '../../utils/planPrefill';
import CarolInterventionActions from '../shared/CarolInterventionActions';
import { FieldInput, FieldSelect, FieldTextarea, WithFieldError, FieldRow, DraftTextsContext, useDraftTexts, useRowKeys, shiftDraftTexts, rowDraftTexts, insertDraftTexts, badFieldIn } from '../shared/registration/Field';
import { useClientRequestId, readErrorText, READ_FALLBACK_TEXT } from '../../utils/clientRequestId';
import { saveError, saveRefusal, reportSaveFailure, saveFailureMessage, isNoRetryError } from '../../utils/saveFailure';
import { printsNeedRead, AwaitingReadAction, BlockedAction, NOTHING_CHANGED_TEXT } from '../shared/registration/printsGate';
import { PrintQuestions, questionsPayload, readQuestions } from '../shared/CarolQuestionsForm';
import ReadDateQuestion from './ReadDateQuestion';
import { useDesignV2, isDesignV2 } from '../../utils/designV2';
import { RunShotV2, RunReadOutV2, readOutRows } from './RunRegistrationV2Parts';
import '../../styles/v2-runreg.css';
import { sameAccount } from '../../utils/accountScope';
import { printsFull, printsLeftOut } from '../../utils/printsText';

// -------------------------------------
// ICONS & UTILS
// -------------------------------------
const SneakerIcon = ({ className, style, ...rest }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} style={style} {...rest}>
    <path d="M14.1 7.9 12.5 10" />
    <path d="M17.4 10.1 16 12" />
    <path d="M2 16a2 2 0 0 0 2 2h13c2.8 0 5-2.2 5-5a2 2 0 0 0-2-2c-.8 0-1.6-.2-2.2-.7l-6.2-4.2c-.4-.3-.9-.2-1.3.1 0 0-.6.8-1.2 1.1a3.5 3.5 0 0 1-4.2.1C4.4 7 3.7 6.3 3.7 6.3A.92.92 0 0 0 2 7Z" />
    <path d="M2 11c0 1.7 1.3 3 3 3h7" />
  </svg>
);

/* Espelha TRAINING_TYPE_KEYS/LABELS em supabase/functions/analyze-run —
   têm de bater certo com o enum fixo do schema que o Gemini usa. O conjunto
   anterior (intervalado/progressivo/series) não existia nesse enum: a
   função descartava-o em silêncio e gravava training_type: null. */
const RUN_TRAINING_TYPES = [
  { key: 'continuo', label: 'Corrida contínua', group: 'Corrida solta' },
  { key: 'longo', label: 'Rodagem longa', group: 'Corrida solta' },
  { key: 'recuperacao', label: 'Recuperação', group: 'Corrida solta' },
  { key: 'tempo', label: 'Ritmo (Tempo)', group: 'Estruturado' },
  { key: 'fartlek', label: 'Fartlek', group: 'Estruturado' },
  { key: 'intervalos', label: 'Intervalos', group: 'Estruturado' },
  { key: 'ativacao', label: 'Ativação pré-prova', group: 'Estruturado' },
  { key: 'subidas', label: 'Subidas', group: 'Trilho' },
  { key: 'trail', label: 'Trail', group: 'Trilho' },
  { key: 'tecnico', label: 'Técnico (trilho)', group: 'Trilho' },
  // Caminhada (2026-10-05): escolhe-se pelo chip "Caminhada" ao lado de
  // Treino/Prova, não por este select — mas é um training_type como os outros
  // (runs.training_type = 'caminhada', ver _shared/formulas/runKinds.ts).
  { key: 'caminhada', label: 'Caminhada', group: 'Caminhada' },
];

const DEFAULT_RUN_NAME_V1 = 'Corrida de Hoje';
const DEFAULT_WALK_NAME_V1 = 'Caminhada de Hoje';
/* No v2 (4.ª crítica), maiúscula só no início: «Corrida de hoje». As comparações aceitam os dois (um
   rascunho de antes pode trazer o outro). */
const defaultRunName = () => (isDesignV2() ? 'Corrida de hoje' : DEFAULT_RUN_NAME_V1);
const defaultWalkName = () => (isDesignV2() ? 'Caminhada de hoje' : DEFAULT_WALK_NAME_V1);
/* «de hoje» só quando é hoje (10.ª crítica, P2): de outro dia, a data. Uma prova fora da agenda fica
   «Prova»: o servidor conhece esse nome como «sem nome próprio» (nomeProprio). */
const DATED_NAME = /^(Corrida|Caminhada) de \d{1,2} de [a-zç]+$/;
const isDefaultRunName = (n) => n === DEFAULT_RUN_NAME_V1 || n === 'Corrida de hoje' || (DATED_NAME.test(n) && n.startsWith('Corrida'));
const isDefaultWalkName = (n) => n === DEFAULT_WALK_NAME_V1 || n === 'Caminhada de hoje' || (DATED_NAME.test(n) && n.startsWith('Caminhada'));
const defaultNameFor = (dateISO, { walk = false, race = false } = {}) => {
  const base = walk ? defaultWalkName() : defaultRunName();
  if (!isDesignV2() || !/^\d{4}-\d{2}-\d{2}$/.test(dateISO || '') || dateISO === todayISO()) return base;
  if (race) return 'Prova';
  return `${walk ? 'Caminhada' : 'Corrida'} de ${format(parseISO(dateISO), "d 'de' MMMM", { locale: pt })}`;
};
/** O nome de um registo que vem do plano: o título do plano. */
const planRunName = (item) => item?.title || (isDesignV2() ? planItemTitle(item) : '')
  || (item?.training_type === WALK_TRAINING_TYPE ? defaultWalkName() : defaultRunName());
/* Design v2: depois de registar a prova, o que acontece a seguir (na confirmação). */
const RACE_NEXT_STEP_V2 = 'A seguir analiso a prova e escrevo o balanço.';

const RUN_REPEAT_TRAINING_TYPES = new Set(['intervalos', 'subidas']);

/* Só o detalhe de competição de uma corrida já feita (runs.details.race_type)
   — não confundir com o tipo de prova da Agenda (tabela race_events, editada
   em RunAgenda.jsx), que é um conceito diferente e sem ligação a esta lista. */
const COMPLETED_RACE_TYPES = [
  { key: 'estrada', label: 'Estrada' },
  { key: 'trail', label: 'Trail' },
  { key: 'ultra', label: 'Ultra' },
  { key: '5k', label: '5 km' },
  { key: '10k', label: '10 km' },
  { key: '21k', label: 'Meia maratona' },
  { key: '42k', label: 'Maratona' },
  { key: 'outro', label: 'Outro' },
];

// Convert "43m" or "37:57" or "1:11:26" to seconds
const MAX_PHOTOS = 6; // espelha MAX_PHOTOS em supabase/functions/analyze-run

// ── Modo prova (specs/prova-concluida.md) ───────────────────────────────────
// As memórias (diploma, medalha, fotografias do dia) vivem na prova, não na
// corrida, e a sua lógica está em utils/raceMemories.js — partilhada com a
// persiana do hub, onde também se juntam depois de a prova estar concluída.
// Provas a ±7 dias entram no seletor "Qual prova?" — o registo faz-se no dia
// ou nos dias seguintes, e às vezes a data da agenda ficou um dia ao lado.
const RACE_PICKER_WINDOW_DAYS = 7;

function daysBetweenIso(a, b) {
  return Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000);
}

/* A disciplina do REGISTO (runs.details.race_type, a lista COMPLETED_RACE_TYPES
   acima) a partir da prova da AGENDA: race_events.race_type só distingue o
   piso (estrada/trail) e guarda a distância num campo à parte. São dois enums
   diferentes de propósito — isto é a ponte entre eles. */
function raceTypeFromRaceEvent(ev) {
  if (!ev) return null;
  if (ev.race_type === 'trail') return 'trail';
  const km = Number(ev.distance_km || 0);
  if (Math.abs(km - 5) < 0.3) return '5k';
  if (Math.abs(km - 10) < 0.3) return '10k';
  if (Math.abs(km - 21.0975) < 0.6) return '21k';
  if (Math.abs(km - 42.195) < 0.6) return '42k';
  return 'estrada';
}

// A Agenda de Provas (raceEvents) tem o próprio formulário dedicado em
// RunAgenda.jsx — este componente só regista corridas (tabela runs).
// Campos de runs.details que a análise da Carol não lê (ver analyticalSignature).
// Tempo oficial e posição: o formulário reconstrói-os — contam só se existem.
const RESULT_ONLY_DETAIL_KEYS = new Set(['official_time_seconds', 'position']);
// A classificação da prova: vive em runs.details mas o formulário não a
// reconstrói (grava-se à parte, persistRaceResultDetails, em todos os caminhos)
// — fica fora da assinatura, senão uma prova com dorsal abria já a pedir
// reanálise sem nada mudado.
const RACE_CLASSIFICATION_KEYS = new Set([
  'bib_number', 'age_group', 'age_group_position', 'gender_position',
  'participants', 'gun_time_seconds', 'official_splits',
]);
// O que só vem dos prints e o formulário não edita (espelha IMAGE_ONLY_DETAILS
// em analyze-run, menos source_app, que o formulário transporta): a Carol lê a
// temperatura, mas o atleta não a pode mudar aqui e a analyze-run guarda-a em
// cada gravação (keepImageOnlyDetails) — na assinatura só dava falsos
// positivos (qualquer corrida com temperatura abria a pedir reanálise).
const IMAGE_ONLY_DETAIL_KEYS = new Set(['regularity_score', 'recommended_hydration_ml', 'temperature_c']);

/* A leitura dos prints ("Ler os prints e preencher", analyze-run mode preview):
   o que ela devolve → o campo do formulário. Só se enchem os campos vazios —
   o que o atleta escreveu ganha (registo unificado, decisão 6). */
const TIPO_OMISSAO = 'continuo';
const PREVIEW_FIELDS = [
  ['distance_km', 'runDistance', (v) => String(v)],
  ['duration_seconds', 'runDuration', (v) => formatDuration(v)],
  ['official_time_seconds', 'officialTime', (v) => formatDuration(v)],
  ['position', 'position', (v) => String(v)],
  ['elevation_gain_m', 'elevationGain', (v) => String(v)],
  ['elevation_loss_m', 'elevationLoss', (v) => String(v)],
  ['cadence_spm', 'cadence', (v) => String(v)],
  ['max_cadence_spm', 'maxCadence', (v) => String(v)],
  ['calories_kcal', 'calories', (v) => String(v)],
  ['vo2_max', 'vo2Max', (v) => String(v)],
  ['avg_heart_rate_bpm', 'avgHeartRate', (v) => String(v)],
  ['max_heart_rate_bpm', 'maxHeartRate', (v) => String(v)],
  ['sweat_loss_ml', 'sweatLossMl', (v) => String(v)],
  ['total_steps', 'totalSteps', (v) => String(v)],
  ['max_pace_seconds_per_km', 'maxPace', (v) => formatPace(v)],
  ['aerobic_threshold_bpm', 'aerobicThreshold', (v) => String(v)],
  ['anaerobic_threshold_bpm', 'anaerobicThreshold', (v) => String(v)],
  ['hr_recovery_bpm', 'hrRecovery', (v) => String(v)],
  ['ground_contact_time_ms', 'groundContactTime', (v) => String(v)],
  ['flight_time_ms', 'flightTime', (v) => String(v)],
  ['vertical_oscillation_cm', 'verticalOscillation', (v) => String(v)],
  ['asymmetry_pct', 'asymmetryPct', (v) => String(v)],
  ['leg_stiffness_kn_m', 'legStiffness', (v) => String(v)],
  ['warmup_minutes', 'warmupMinutes', (v) => String(v)],
  ['recovery_seconds', 'recoverySeconds', (v) => String(v)],
];

/** O que só os prints sabem (a app, a regularidade, a hidratação, a temperatura) — vai com o registo revisto. */
const READ_ONLY_KEYS = ['source_app', 'regularity_score', 'recommended_hydration_ml', 'temperature_c'];

/* Design v2 (P2a): quantos dados a leitura trouxe para «Mais dados do relógio» (tudo menos a
   distância, o tempo, o tempo oficial e a posição, que ficam à vista para confirmar). */
const CONFIRM_KEYS_V2 = new Set(['distance_km', 'duration_seconds', 'official_time_seconds', 'position']);
const countMoreReadV2 = (read) => {
  if (!read) return 0;
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;
  let n = PREVIEW_FIELDS.filter(([k]) => !CONFIRM_KEYS_V2.has(k) && isNum(read[k])).length;
  if (Array.isArray(read.splits) && read.splits.length) n += 1;
  if (Array.isArray(read.hr_zones) && read.hr_zones.length) n += 1;
  return n;
};

/* Design v2 (3.ª crítica): o que a folha das métricas em falta pede e vive no passo 5 (fechado por
   omissão) → o campo onde «Escrever à mão» leva o foco. */
const STEP5_FOCUS_IDS = {
  avg_heart_rate_bpm: 'rr-fc-media-bpm',
  cadence_spm: 'rr-cadencia-media-spm',
  elevation_gain_m: 'rr-desnivel-subida-m',
  sweat_loss_ml: 'rr-perda-transpiracao-ml',
  biomechanics: 'rr-contacto-solo-ms',
  thresholds: 'rr-fc-limiar-aerobio-bpm',
  // O título do grupo das zonas: o foco vai para o primeiro controlo dele («Adicionar zona»).
  hr_zones: 'rr-zonas-titulo',
};

/** Um rascunho com a corrida gravada mas sem a fotografia das métricas: nunca bate com nada. */
const RASCUNHO_SEM_ASSINATURA = '__rascunho-sem-assinatura__';

/** O treino de corrida do plano como o registo o pré-preenche (o mesmo do "Registar sessão" do Início). */
function planRunPrefill(item) {
  return {
    trainingType: item?.training_type || 'continuo',
    name: planRunName(item),
    distance: item?.target_distance_km ? String(item.target_distance_km) : '',
    duration: item?.target_duration ? formatDuration(item.target_duration) : '',
    elevation: item?.elevation_gain_m ? String(item.elevation_gain_m) : '',
  };
}

/** Os campos que o formulário grava em inteiros (parseInt, em buildDetailsFromForm). */
const INTEGER_DETAIL_KEYS = new Set([
  'elevation_gain_m', 'elevation_loss_m', 'cadence_spm', 'max_cadence_spm', 'calories_kcal', 'avg_heart_rate_bpm', 'max_heart_rate_bpm',
  'sweat_loss_ml', 'total_steps', 'aerobic_threshold_bpm', 'anaerobic_threshold_bpm', 'hr_recovery_bpm', 'ground_contact_time_ms',
  'flight_time_ms', 'warmup_minutes', 'recovery_seconds',
]);

/* As parciais no formulário e de volta. O desnível de cada uma só vem dos prints e não tem campo: segue com
   ela (`climb`, com os km a que se refere) e grava-se enquanto a distância for a mesma. Sem isto, editar uma
   corrida lida dos prints apagava-o, e só abri-la já pedia reanálise (revisão da 12.ª crítica). */
const splitToForm = (s) => ({
  distance_km: s.distance_km || '',
  minutes: s.time_seconds ? formatDuration(s.time_seconds) : '',
  ...(s.elevation_gain_m != null ? { climb: { m: s.elevation_gain_m, km: s.distance_km || null } } : {}),
});
const splitsFromForm = (list) => list
  .map((s) => {
    const km = parseFloat(s.distance_km) || null;
    return {
      distance_km: km,
      time_seconds: splitSeconds(s.minutes),
      ...(s.climb && s.climb.km === km ? { elevation_gain_m: s.climb.m } : {}),
    };
  })
  .filter((s) => s.distance_km || s.time_seconds);

/* As métricas de uma corrida gravada, como os campos do formulário as mostram. A edição abre com elas,
   e é com elas que se vê o que o atleta mudou (editedTypedFields). */
const runFormValues = (r) => {
  const d = r.details || {};
  return {
    runDistance: r.distance_km || '',
    runDuration: r.duration_seconds ? formatDuration(r.duration_seconds) : '',
    elevationGain: d.elevation_gain_m || '',
    cadence: d.cadence_spm || '',
    maxCadence: d.max_cadence_spm || '',
    calories: d.calories_kcal || '',
    vo2Max: d.vo2_max || '',
    avgHeartRate: d.avg_heart_rate_bpm || '',
    maxHeartRate: d.max_heart_rate_bpm || '',
    sweatLossMl: d.sweat_loss_ml || '',
    totalSteps: d.total_steps || '',
    maxPace: d.max_pace_seconds_per_km ? formatPace(d.max_pace_seconds_per_km) : '',
    elevationLoss: d.elevation_loss_m || '',
    aerobicThreshold: d.aerobic_threshold_bpm || '',
    anaerobicThreshold: d.anaerobic_threshold_bpm || '',
    hrRecovery: d.hr_recovery_bpm || '',
    groundContactTime: d.ground_contact_time_ms || '',
    flightTime: d.flight_time_ms || '',
    verticalOscillation: d.vertical_oscillation_cm || '',
    asymmetryPct: d.asymmetry_pct || '',
    legStiffness: d.leg_stiffness_kn_m || '',
    warmupMinutes: d.warmup_minutes || '',
    recoverySeconds: d.recovery_seconds || '',
    officialTime: d.official_time_seconds ? formatDuration(d.official_time_seconds) : '',
    position: d.position || '',
    ageGroupPosition: d.age_group_position || '',
    genderPosition: d.gender_position || '',
    participants: d.participants || '',
    // `from`: a parcial gravada de que esta veio; tirar ou juntar outras muda-lhe o lugar, e não a origem.
    splits: d.splits ? d.splits.map((s, from) => ({ ...splitToForm(s), from })) : [],
    hrZones: d.hr_zones ? d.hr_zones.map(z => ({ zone: z.zone || '', minutes: z.minutes || '' })) : [],
  };
};

const zonasAssinatura = (zonas) => JSON.stringify((zonas || []).map((z) => [String(z.zone), String(z.minutes)]));
const parciaisAssinatura = (parciais) => JSON.stringify((parciais || []).map((s) => [String(s.distance_km ?? ''), String(s.minutes ?? '')]));

const PRINTS_FALHARAM = 'Não consegui carregar os prints.';
const PRINTS_A_CARREGAR = 'Os prints ainda estão a carregar.';

function RunRegistration({ onClose, dateIso = null, runIdToEdit = null, onRestart = null }) {
  const { profile, runs, setRuns, setNavGuard, shoes, raceEvents, coachPlans, coachPlanItems } = useAppStore();
  // Idempotência (2026-11-01): o mesmo id em todas as tentativas de gravar este registo novo.

  

  // Item do plano que esta corrida vai concluir, se veio do botão "Concluir"
  // no Início (ver Home.jsx e specs/plano-de-treino.md §5.2). Consumido uma
  // única vez no mount seguinte; guardado num ref para o handler de gravação
  // saber a que item ligar o registo, sem precisar de o repetir no estado.
  // A última gravação foi um «Guardar à parte»: o treino do plano não se tira ao primeiro registo (revisão de 58a521d7, 5).
  const savedApartRef = useRef(false);
  const completingPlanItemRef = useRef(
    !runIdToEdit ? useAppStore.getState().planItemPrefill : null
  );
  const planItem = completingPlanItemRef.current?.kind === 'corrida' ? completingPlanItemRef.current : null;
  /* O id da ligação que o rascunho trouxe antes de o plano carregar (revisão da ligação ao plano, 1): procurá-lo logo dava
     null e a ligação perdia-se de vez. Guarda-se e resolve-se quando o plano chega, ou ao gravar. */
  const pendingPlanLinkIdRef = useRef(null);
  const resolverLigacaoPendente = () => {
    const id = pendingPlanLinkIdRef.current;
    if (!id || completingPlanItemRef.current) return;
    const items = useAppStore.getState().coachPlanItems || [];
    const item = items.find((i) => i.id === id);
    if (!item) return; // o plano ainda não chegou
    pendingPlanLinkIdRef.current = null;
    if (item.status === 'pendente') completingPlanItemRef.current = item;
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { resolverLigacaoPendente(); }, [coachPlanItems]);
  /* Uma corrida registada como prova só conclui um dia de prova do plano, nunca um treino (regra fechada pelo
     coordenador): gravar como prova desfaz a ligação a um treino (o botão «Prova» não, revisão de 8fd41e9c, 1). */
  const desligarTreinoDoPlano = () => {
    if (completingPlanItemRef.current && !isRacePlanItem(completingPlanItemRef.current)) completingPlanItemRef.current = null;
    pendingPlanLinkIdRef.current = null;
  };
  // Veio do "Registar sessão" do Início (fixo ao abrir) — o banner "Do plano"
  // não aparece; escolher no banner também enche o ref, mas não é isto.
  const [cameFromHomePlan] = useState(!!planItem);

  /* ── MODO PROVA (specs/prova-concluida.md §3) ──────────────────────────────
     A prova que esta corrida vem concluir. Chega de três sítios — o hub, o
     cartão do Início e o cartão da agenda — sempre pelo mesmo campo do store
     (runRacePrefill, posto por openRaceRun), consumido UMA vez ao montar. A
     editar uma corrida já gravada vem do próprio registo (runs.race_id), mais
     abaixo; e o seletor "Qual prova?" do FAB escreve diretamente no estado. */
  const runRacePrefillRef = useRef(
    !runIdToEdit ? useAppStore.getState().runRacePrefill : null
  );
  /* A editar pelo "Editar o registo" do hub: a corrida pode estar ligada à
     prova só pela DATA (findRaceRun: competição do mesmo dia sem race_id,
     registada antes de haver ligação). Sem isto abria o formulário de
     sempre, sem modo prova (revisão pré-deploy 2026-09-13). O id da prova
     que o hub mandou serve de recurso quando o registo não tem race_id — e
     ao gravar, linkRunToRace deixa-a ligada de vez. */
  const editPrefillRaceIdRef = useRef(
    runIdToEdit ? (useAppStore.getState().runRacePrefill?.raceId || null) : null
  );
  const initialRace = runRacePrefillRef.current?.raceId
    ? (useAppStore.getState().raceEvents || []).find(e => e.id === runRacePrefillRef.current.raceId) || null
    : null;
  const [raceId, setRaceId] = useState(initialRace?.id || null);
  const raceEvent = raceId ? (raceEvents || []).find(e => e.id === raceId) || null : null;
  // O modo prova exige a prova: sem ela em memória, isto é uma competição
  // fora da agenda e o ecrã é o de sempre.
  const isRaceMode = !!raceEvent;
  const memoriesOn = useFeature('race_memories');
  const shoesOn = useFeature('shoes');

  /* Tempo impossível não se aceita (bug de 2026-11-15: «1:23» lido como 1 min 23 s numa prova de
     10 km com objetivo 56:40). A regra é a partilhada com o servidor (@formulas/raceTimeSanity.ts):
     mais rápido do que 2:40/km, ou menos de metade do objetivo — ou da previsão, sem objetivo. Vale
     no tempo oficial e na duração, ao sair do campo e ao gravar. */
  // A mesma referência do veredicto da prova e do servidor (classifyRaceOutcome, predicted_seconds):
  // o objetivo; sem ele, a previsão do treino anterior à prova, sem a própria corrida.
  const raceTimeReference = () => {
    if (!raceEvent) return null;
    const editing = runIdToEdit ? (runs || []).find(r => r.id === runIdToEdit) : null;
    const target = raceTargetSeconds(raceEvent, editing?.duration_seconds);
    if (target) return target;
    try { return racePredictionSeconds(raceEvent, runs, profile, runIdToEdit); } catch { return null; }
  };
  const raceTimeProblem = (text, distanceKm, { official = false } = {}) => {
    if (!text) return null;
    // A editar, os números que já estavam gravados não travam (só mudar o nome, por exemplo), na prova também:
    // o tempo oficial compara-se com a distância dela, que aqui não se muda.
    const saved = runIdToEdit ? (runs || []).find(r => r.id === runIdToEdit) : null;
    const secs = parseDurationToSeconds(text);
    // Só um tempo a sério: «0:00» batia com um tempo oficial que não havia (null vira 0) e passava (21.ª crítica, n.º 8).
    if (secs > 0 && saved && (official || Number(saved.distance_km) === Number(distanceKm))
      && [saved.duration_seconds, saved.details?.official_time_seconds].some((t) => Math.round(Number(t)) === secs)) return null;
    // Fora da prova: a mesma regra, sem objetivo a comparar (8.ª crítica).
    if (!isRaceMode) return runTimeProblem({ text, distanceKm, walk: runKind === 'treino' && runTrainingType === WALK_TRAINING_TYPE });
    const clock = zeroTimeProblem(text) || clockProblem(text) || slowTimeProblem({ text, distanceKm: Number(distanceKm) || Number(raceEvent?.distance_km) });
    if (clock) return clock;
    const res = checkRaceTime({ text, distanceKm: Number(distanceKm) || Number(raceEvent?.distance_km) || null, referenceSeconds: raceTimeReference() });
    return res.ok ? null : res;
  };
  // O erro só aparece depois de o atleta sair do campo (ou tentar gravar): a escrever, «0:05» é a meio.
  const [timeTouched, setTimeTouched] = useState({ official: false, duration: false });
  // Ao guardar, o foco vai ao primeiro campo errado, que lê a frase: não se anuncia também sozinha.
  const showTimeProblems = () => setTimeTouched({ official: true, duration: true, saving: true });
  const [showRemoveRecord, setShowRemoveRecord] = useState(false);
  const officialTimeProblem = () => (isRaceMode ? raceTimeProblem(officialTime, raceEvent?.distance_km, { official: true })
    : runKind === 'competicao' ? raceTimeProblem(officialTime, runDistance) : null);
  const durationProblem = () => raceTimeProblem(runDuration, runDistance);
  // A primeira das duas, para o diálogo de gravar.
  /* O ✓ d'«O resultado» usa os mesmos erros que travam o «Guardar resultado» (Geral, curtos, 2): os campos errados
     dentro do passo (badFieldIn, o travão do guardar) e o tempo. Era uma lista à parte, só com as posições: com a
     cadência 9999, a FC média 999 ou o ritmo 99:99 dava ✓. */
  const resultadoRef = useRef(null);
  const [resultadoComErro, setResultadoComErro] = useState(false);
  useEffect(() => {
    const mau = !!badFieldIn(resultadoRef.current);
    if (mau !== resultadoComErro) setResultadoComErro(mau);
  });
  const raceTimeBlock = () => {
    const off = officialTimeProblem();
    if (off) return `Tempo oficial: ${off.message}`;
    const dur = durationProblem();
    if (dur) return `Tempo pessoal: ${dur.message}`;
    return null;
  };

  // Identifica este rascunho de forma única para sobreviver a um
  // recarregamento (ver formDraftPersistence.js) — nunca partilhado entre
  // corridas diferentes nem entre uma edição e uma criação nova a seguir.
  // Por conta (auditoria B2): num telemóvel partilhado, o atleta seguinte não vê o rascunho do anterior.
  const draftUserId = useDraftUserId();
  const freeDraftKey = scopedDraftKey(runIdToEdit ? `ironcoach:corrida-rascunho:${runIdToEdit}` : 'ironcoach:corrida-rascunho:nova', draftUserId);
  // O treino com que se abriu: escolher outro em «Do plano» não muda de rascunho.
  const [openedPlanItemId] = useState(planItem?.id || null);
  // Aberta num dia escolhido (Calendário), o rascunho também é desse dia.
  const [openedDay] = useState(runIdToEdit ? null : dateIso);
  /* O tipo da corrida ao abrir uma edição: guardar só liga ou cria uma prova quando a pessoa diz agora que é uma
     (mudou de treino para competição). Uma competição que já o era fica como está (depois de «Eliminar só o resultado»
     a prova voltava a ficar concluída; depois de «Eliminar a prova» nascia outra). */
  const [kindAoAbrir] = useState(() => (runIdToEdit ? (useAppStore.getState().runs || []).find((r) => r.id === runIdToEdit)?.kind ?? null : null));
  // «Registar a prova»: o rascunho é dela. Com a chave livre abria o de um treino de outro dia (13.ª crítica, P1).
  const [openedRaceId] = useState(initialRace?.id || null);
  const draftStorageKey = useMemo(
    () => (openedRaceId ? raceDraftKey(freeDraftKey, openedRaceId)
      : openedDay && !openedPlanItemId ? dayDraftKey(freeDraftKey, openedDay) : planItemDraftKey(freeDraftKey, openedPlanItemId)),
    [freeDraftKey, openedDay, openedPlanItemId, openedRaceId],
  );
  // O id do pedido vive no rascunho (revisão da 20.ª, ponto 3): recarregar não cria outro registo.
  const requestId = useClientRequestId(draftStorageKey);
  // Só tenta restaurar UMA VEZ por sessão de edição/criação — sem isto, o
  // efeito de carregamento reporia o rascunho guardado por cima de
  // alterações mais recentes ainda não persistidas.
  const restoredForKeyRef = useRef(null);
  // O texto dos números que não se leem, para o rascunho (Field.jsx, DraftTextsContext).
  const draftTexts = useDraftTexts();
  // A chave de cada parcial e zona de FC (useRowKeys): pelo índice, remover uma linha trocava os textos.
  const rowKey = useRowKeys();
  const [resumed, setResumed] = useState(null); // o rascunho que voltou: { savedAt }

  // --- RUNS STATE ---
  const [runKind, setRunKind] = useState(planItem?.isRace || initialRace ? 'competicao' : 'treino'); // 'treino' | 'competicao'
  const [runTrainingType, setRunTrainingType] = useState(planItem?.training_type || 'continuo');
  /* Numa caminhada, as palavras são dela (18.ª crítica, P2): o título, os prints, a data, o nome, o botão
     e a confirmação diziam «corrida». */
  const walkWords = runKind === 'treino' && runTrainingType === WALK_TRAINING_TYPE;
  const nomeReg = walkWords ? 'caminhada' : 'corrida';
  const NomeReg = walkWords ? 'Caminhada' : 'Corrida';
  const [runDate, setRunDate] = useState(initialRace?.date || planItem?.planned_date || dateIso || todayISO());
  /* Hora de início ('HH:MM', hora local) — opcional, e sem valor por omissão:
     inventar "agora" enchia a coluna de horas que ninguém confirmou. O que a
     pré-preenche é uma hora que já foi decidida noutro sítio: a partida da
     prova, no modo prova, ou o item do plano quando o vier a trazer (hoje o
     plano ainda não tem hora — ver coach_plan_items). Ver
     specs/plano-de-prova.md, "A véspera e a hora". */
  const [runStartTime, setRunStartTime] = useState(
    startTimeInputValue(initialRace?.start_time || planItem?.start_time)
  );
  const [runName, setRunName] = useState(initialRace?.name || (planItem ? planRunName(planItem) : defaultNameFor(runDate)));
  // Par usado nesta corrida — é daqui que sai o acumulado de km do armário
  // (Perfil → Equipamento). Fica fora da analyticalSignature de propósito:
  // trocar o par não muda a análise do Coach, por isso não deve custar uma
  // reanálise (ver needsReanalysis, mais abaixo).
  const [shoeId, setShoeId] = useState(null);
  /* Só pares ativos entram na lista — um par aposentado já não se calça. A
     exceção é o par que ESTA corrida já tem: se foi aposentado depois de a
     corrida ter sido registada, tem de continuar a aparecer, senão editar a
     corrida perdia silenciosamente a associação. */
  const activeShoes = (shoes || []).filter(s => s.status !== 'aposentada' || s.id === shoeId);
  
  // Basic metrics
  const [runDistance, setRunDistance] = useState(
    initialRace?.distance_km ? String(initialRace.distance_km)
      : planItem?.target_distance_km ? String(planItem.target_distance_km) : ''
  );
  const [runDuration, setRunDuration] = useState(planItem?.target_duration ? formatDuration(planItem.target_duration) : '');
  const [runEffortRpe, setRunEffortRpe] = useState(0); // 0-10
  const [runNotes, setRunNotes] = useState('');
  
  // Detailed metrics
  const [elevationGain, setElevationGain] = useState(
    initialRace?.elevation_gain_m ? String(initialRace.elevation_gain_m)
      : planItem?.elevation_gain_m ? String(planItem.elevation_gain_m) : ''
  );
  const [cadence, setCadence] = useState('');
  const [maxCadence, setMaxCadence] = useState('');
  const [calories, setCalories] = useState('');
  const [vo2Max, setVo2Max] = useState('');
  const [avgHeartRate, setAvgHeartRate] = useState('');
  const [maxHeartRate, setMaxHeartRate] = useState('');

  // Advanced metrics (Samsung Health / Garmin / Apple)
  const [sweatLossMl, setSweatLossMl] = useState('');
  const [totalSteps, setTotalSteps] = useState('');
  const [maxPace, setMaxPace] = useState('');
  const [elevationLoss, setElevationLoss] = useState('');
  const [aerobicThreshold, setAerobicThreshold] = useState('');
  const [anaerobicThreshold, setAnaerobicThreshold] = useState('');
  const [hrRecovery, setHrRecovery] = useState('');
  const [groundContactTime, setGroundContactTime] = useState('');
  const [flightTime, setFlightTime] = useState('');
  const [verticalOscillation, setVerticalOscillation] = useState('');
  const [asymmetryPct, setAsymmetryPct] = useState('');
  const [legStiffness, setLegStiffness] = useState('');
  
  // Training structure
  const [warmupMinutes, setWarmupMinutes] = useState('');
  const [recoverySeconds, setRecoverySeconds] = useState('');
  const [splits, setSplits] = useState([]); // { distance_km, minutes, climb? }: splitToForm
  const [hrZones, setHrZones] = useState([]); // { zone, minutes }
  // As zonas como a leitura as trouxe: enquanto ficarem assim, a soma acima da duração só avisa.
  const zonasLidasRef = useRef(null);
  // As parciais como a leitura as trouxe (4.ª revisão): o mesmo das zonas, a soma dos tempos só avisa.
  const parciaisLidasRef = useRef(null);
  /* Cada campo sabe se veio da leitura (revisão do bloco A, 2; a regra da avaliação): `{ campo: texto lido }`.
     Lia um print errado, tirava-o, lia o certo e ficavam os valores do errado, com «Já tinhas escrito esses
     valores. Ficaram os teus.», que era falso. Reler substitui os lidos que ninguém mudou; tirar o último
     print lido larga-os; o que ele escreveu ou mexeu nunca se perde. `readPhotosRef`: os prints que a
     leitura leu; `readGoneRef`: saiu um deles e ficaram outros (a leitura seguinte substitui os lidos
     intactos, mesmo os que não trouxer); `readSeqRef` sobe a cada leitura e a cada print tirado (uma
     leitura ultrapassada é ignorada). */
  const readPhotosRef = useRef(null);
  const pendingReadIdxRef = useRef(null);
  const readGoneRef = useRef(false);
  const readSeqRef = useRef(0);
  
  // Competition specifics (when runKind === 'competicao')
  // Em modo prova o tempo oficial começa VAZIO — é o resultado, e pré-enchê-lo
  // com o objetivo da prova seria pôr na boca do atleta um número que ele
  // ainda não disse.
  /* O tempo oficial nunca recebe o alvo do plano, com ou sem prova escolhida (revisão do print trocado, 2): é o
     resultado. Um treino do plano com 1:30:00 de alvo gravava 5400 como tempo oficial. */
  const [officialTime, setOfficialTime] = useState('');
  const [position, setPosition] = useState('');
  // O que o diploma traz e a app não calcula (utils/run.js,
  // RACE_RESULT_FIELDS): grava-se em runs.details por update à parte.
  const [bibNumber, setBibNumber] = useState('');
  const [ageGroup, setAgeGroup] = useState('');
  const [ageGroupPosition, setAgeGroupPosition] = useState('');
  const [genderPosition, setGenderPosition] = useState('');
  const [participants, setParticipants] = useState('');
  // O que só o diploma dá e não tem campo: o tempo bruto (o oficial é o de
  // chip) e os parciais oficiais. Vêm da leitura da Carol e gravam-se em
  // runs.details com o resto.
  const [gunTimeSeconds, setGunTimeSeconds] = useState(null);
  const [officialSplits, setOfficialSplits] = useState([]);
  // A leitura do diploma pela Carol (DiplomaReadingCard): o cartão vive nas
  // Memórias, mesmo por baixo do diploma; "Aplicar" preenche os campos de
  // "O resultado".
  const diplomaReading = useDiplomaReading();
  const diplomaPromiseRef = useRef(null);
  /* Revisão do bloco A, 3: a promessa do diploma nasce antes da compressão (guardar enquanto a imagem era
     comprimida gravava sem ele). `diplomaSeqRef` ignora uma escolha ultrapassada (outro diploma, ou
     removido); `memoryPicksRef`, as medalhas e fotografias ainda a comprimir, pelas quais o «Guardar» também espera. */
  const diplomaSeqRef = useRef(0);
  const memoryPicksRef = useRef(new Set());
  const [completedRaceType, setCompletedRaceType] = useState(
    raceTypeFromRaceEvent(initialRace) || planItem?.race_type || '10k'
  );

  /* Memórias da prova — vivem em race_events, não em runs (specs §2). Cada
     uma é { dataUrl?, blob?, url?, path?, isPdf?, name? }: `blob` só existe
     enquanto o ficheiro é novo e está por enviar; `path`/`url` são o que já
     está no bucket (e a sua signed URL) ao editar. */
  const [diploma, setDiploma] = useState(null);
  const [medal, setMedal] = useState(null);
  const [racePhotos, setRacePhotos] = useState([]);
  // Recusa na ESCOLHA do ficheiro (tamanho, formato ilegível) — imediata.
  const [memoryError, setMemoryError] = useState('');
  // Falha no ENVIO, já com a corrida gravada: aí não se perde nada, mostra-se
  // o aviso com "Tentar de novo" (mesmo padrão do useAnalysis).
  const [memoriesFailed, setMemoriesFailed] = useState(false);
  const [savingMemories, setSavingMemories] = useState(false);
  const savedRaceRunRef = useRef(null);
  const savedRaceLabelRef = useRef(null); // o rótulo do registo da prova, para o título da folha da análise

  // Photos
  const [runPhotos, setRunPhotos] = useState([]); // [{ base64?, dataUrl, url?, path? }] — path só nos já guardados
  // Os prints à vista, para o «Anular» contar o limite e repor dois seguidos no mesmo toque (bloco C, revisão, 1 e 2).
  const runPhotosRef = useRef(runPhotos);
  runPhotosRef.current = runPhotos;
  // Os caminhos que a corrida tinha ao abrir para editar: é contra eles que
  // se sabe se os prints mudaram (removidos ou novos) e a corrida se
  // reanalisa pelas imagens ao guardar (pedido 2026-09-13).
  const originalPhotoPathsRef = useRef([]);
  // Os prints do servidor chegam por signed URLs, de forma assíncrona: até
  // chegarem (ou se falharem) não há prints "removidos" — sem isto, guardar
  // com a lista ainda vazia apagava os prints da corrida (revisão
  // pré-deploy 2026-09-13). Carregam-se UMA vez por sessão de edição: o
  // efeito de carga re-corre quando `runs` muda e repunha a lista por cima
  // de prints juntados/removidos por gravar.
  const [serverPhotosLoaded, setServerPhotosLoaded] = useState(false);
  /* Os prints que não carregavam a editar deixavam «A carregar os prints…» para sempre (21.ª crítica, n.º 25): agora
     o indicador para, e «Tentar de novo» volta a pedir. Uma rejeição (sem rede) também conta como falha. */
  const [serverPhotosFailed, setServerPhotosFailed] = useState(false);
  const loadServerPhotos = (paths) => {
    setServerPhotosLoaded(false);
    setServerPhotosFailed(false);
    const falhou = (error) => {
      console.warn('Prints da corrida não carregados', error);
      setServerPhotosFailed(true);
    };
    Promise.resolve().then(() => supabase.storage.from('run-photos').createSignedUrls(paths, 3600)).then(({ data, error }) => {
      if (!error && Array.isArray(data)) {
        // Um ficheiro que já não exista no bucket não conta como print
        // da corrida: não se mostra nem se "remove".
        const loaded = data.map((d, i) => ({ url: d.signedUrl, dataUrl: d.signedUrl, path: paths[i] })).filter(p => p.url && p.path);
        originalPhotoPathsRef.current = loaded.map(p => p.path);
        setRunPhotos((prev) => [...loaded, ...prev.filter(p => p.base64)]);
        setServerPhotosLoaded(true);
      } else falhou(error);
    }, falhou);
  };
  const photosLoadedForKeyRef = useRef(null);
  // "Mais prints" no aviso das métricas em falta abre o seletor daqui.
  const editPhotoInputRef = useRef(null);
  // ...e, a criar, o seletor do bloco de prints.
  const addPhotoInputRef = useRef(null);
  /* A corrida que a análise por foto JÁ gravou, quando a seguir aparece o
     aviso das métricas em falta — { run, photosShown }. Com isto, "Mais
     prints" junta os prints novos a ESSA corrida (reanálise com run_id) em
     vez de criar outra: antes, a análise seguinte gravava uma segunda
     corrida igual (relatado 2026-09-24). Os prints que foram com ela passam
     a ser dela, como a editar ({ path }): saem do rascunho de fotos novas e
     a reanálise mantém-nos por caminho. `photosShown`: estão no formulário
     (falso num rascunho reaberto enquanto não carregam — aí mantêm-se todos). */
  const createdRunRef = useRef(null);
  /* Ponto 7 do redesenho: o mesmo par espera/erro da Refeição
     (src/utils/useAnalysis.js). Só a análise por foto passa por aqui — o
     registo manual (handleSaveCorrida) é uma gravação, não uma leitura de
     print, e fica com o `errorMsg` de sempre. */
  const analysis = useAnalysis({ kind: 'run' });
  // O limite (429) a guardar à mão, a editar ou a ler os prints: o aviso de saída oferece o rascunho.
  const quotaHit = useQuotaHit();
  const analyzingRun = analysis.isAnalyzing;
  /* Formulário único (registo unificado, decisões 2 e 6): já não há
     "Foto | Manual". Os prints são opcionais e os campos estão sempre à
     vista. "Ler os prints e preencher" (analyze-run, mode preview) enche os
     campos vazios SEM gravar; `readState` guarda quantos prints havia quando
     a leitura correu e o que só eles sabem — com os mesmos prints, gravar não
     os volta a ler (reviewed). */
  const [reading, setReading] = useState(false);
  const [readNote, setReadNote] = useState(null);
  const [readState, setReadState] = useState(null); // { count, details } | null
  // #106: quantos prints havia na última tentativa de leitura (correu bem ou não).
  const [readAttempt, setReadAttempt] = useState(null);
  /* #106: as perguntas da Carol sobre o que leu nos prints (no máximo 3) e as respostas; seguem
     com o registo em carol_questions ao gravar. Uma leitura nova substitui-as. */
  const [printQuestions, setPrintQuestions] = useState([]);
  const [printAnswers, setPrintAnswers] = useState({});
  /* O Design v2 (utils/designV2.js): o print primeiro e, por baixo, o que a Carol leu (readOut,
     o que a última leitura devolveu; só para mostrar, não vai no rascunho). A lógica é esta. */
  const v2 = useDesignV2();
  const [readOut, setReadOut] = useState(null);
  // A data lida diferente da do registo (v1 e v2): pergunta-se, não se troca sozinha.
  const [readDateAsk, setReadDateAsk] = useState(null);
  /* Design v2 (P2a): o print primeiro e sozinho no ecrã; o formulário inteiro só com «Preencher à
     mão» (ou um rascunho reaberto, ou o «Escrever à mão» do aviso das métricas em falta). */
  const [manualOpenV2, setManualOpenV2] = useState(false);
  // O passo 5 no v2: null = segue os dados (aberto se houver); depois, o que o atleta escolheu.
  const [step5OpenV2, setStep5OpenV2] = useState(null);
  const [moreOpenV2, setMoreOpenV2] = useState(null);
  /* Depois de o formulário inteiro abrir, fica aberto até fechar o registo (revisão de fbad03ca, b): apagar o único
     valor para o reescrever voltava ao passo do print, e o que se escrevia a seguir perdia-se. */
  const [cheioV2, setCheioV2] = useState(false);
  // O tipo e a data que o atleta escolheu à mão não se trocam pelo que a leitura trouxer.
  const dateTouchedRef = useRef(false);
  /* "Do plano": o treino de corrida que a Carol marcou para o dia, escolhido
     no banner — { id, mode: 'plano' | 'livre' } | null. O "Registar sessão"
     do Início já vem com ele (planItem) e não mostra o banner. */
  const [planChoice, setPlanChoice] = useState(null);
  /* A origem de cada campo: vazio, alvo, lido ou escrito (utils/fieldOrigins.js; revisão do bloco A, print
     trocado, 2.ª ronda). Uma regra só no lugar do fromRead, dos alvos do plano e dos extras da leitura. Os alvos
     em vigor (do treino do plano ou da prova) ficam em `alvosRef`; os dois vão no rascunho. O tipo de treino
     nunca está em branco: o alvo dele é o do plano, ou o de omissão. */
  const alvosRef = useRef({
    // A distância e o D+ da agenda da prova são o percurso, não o que o relógio mediu.
    runDistance: initialRace?.distance_km ? String(initialRace.distance_km) : planItem?.target_distance_km ? String(planItem.target_distance_km) : '',
    runDuration: planItem?.target_duration ? formatDuration(planItem.target_duration) : '',
    elevationGain: initialRace?.elevation_gain_m ? String(initialRace.elevation_gain_m) : planItem?.elevation_gain_m ? String(planItem.elevation_gain_m) : '',
    runStartTime: startTimeInputValue(initialRace?.start_time || planItem?.start_time) || '',
    runTrainingType: planItem?.training_type || TIPO_OMISSAO,
  });
  const [origens, setOrigensState] = useState(() => Object.fromEntries(Object.entries(alvosRef.current).filter(([, v]) => v).map(([k, v]) => [k, { o: 'alvo', v }])));
  const origensRef = useRef(origens);
  const setOrigens = (m) => { origensRef.current = m; setOrigensState(m); };
  const VAZIOS = { runTrainingType: TIPO_OMISSAO };
  // De onde veio o aviso das métricas em falta: da corrida que os prints
  // gravaram ('photo') ou do formulário ('form') — decide o "Prosseguir".
  const sheetFromRef = useRef(null);
  /* As métricas do formulário quando a corrida gravada pelos prints passou a
     ser a deste ecrã (ver o efeito mais abaixo) e, reaberto de um rascunho,
     a que veio com ele (undefined = nenhuma por repor). */
  const createdFormSigRef = useRef(null);
  const restoredFormSigRef = useRef(undefined);
  // O mesmo valor em estado, só para o rascunho o apanhar (o ref muda depois do render).
  const [createdFormSigForDraft, setCreatedFormSigForDraft] = useState(null);
  
  const [isSubmitting, setIsSubmitting] = useState(false);
  /* Uma gravação ou um fecho de cada vez. O ref é a guarda síncrona: um segundo toque antes de a rede
     responder não pode gravar outra corrida (revisão de 2026-12-13). `finishing` é só para o botão. */
  const savingRef = useRef(false);
  const [finishing, setFinishing] = useState(false);
  /* Bug #49: a gravação escrita (ou a edição que reanalisa) também espera
     pela Carol — 'manual' | 'foto' (a reanálise de prints trocados) | null.
     Decide-se no handleSubmit, que é onde se sabe se vai haver chamada. */
  const [savingWithCarol, setSavingWithCarol] = useState(null);
  const showAnalysis = analyzingRun || !!savingWithCarol;
  const [errorMsg, setErrorMsg] = useState('');
  /* A frase dos prints na barra sai quando deixa de ser verdade (revisão de f2d2c0f5): depois do «Tentar de novo»,
     «Não consegui carregar os prints.» ficava com eles à vista; e «ainda estão a carregar» ficava depois de chegarem. */
  useEffect(() => {
    setErrorMsg((m) => {
      if (m === PRINTS_FALHARAM && !serverPhotosFailed) return '';
      if (m === PRINTS_A_CARREGAR && (serverPhotosLoaded || serverPhotosFailed)) return '';
      return m;
    });
  }, [serverPhotosLoaded, serverPhotosFailed]);
  // #116: a gravação que falhou, para o «Tentar de novo» ao lado da mensagem dela.
  const [failedSave, setFailedSave] = useState(null);
  /* Um campo obrigatório em falta ao gravar era só uma linha vermelha no fundo
     do formulário, fora do ecrã quando se carrega em "Guardar" a meio de uma
     página longa — foi o que aconteceu com o tempo oficial da prova
     (relatado pelo utilizador: "a mensagem de alerta deve ser mais visível").
     Passa a parar o ecrã com o mesmo diálogo "Dados Incompletos" que o
     formulário da prova já usa, e a linha inline fica como estava para quem
     volte a olhar para o campo. Os erros ASSÍNCRONOS (falha a gravar, limite
     de imagens) continuam só inline: não são um passo em falta do atleta. */
  const [validationError, setValidationError] = useState(null);
  /* Design v2 (4.ª crítica, P2): sem o modal «Dados Incompletos». A mensagem fica junto ao campo que
     falta (FieldErrorV2) e o foco vai para ele; uma só vez (sem a linha do erro no fundo). */
  const [fieldErrorV2, setFieldErrorV2] = useState(null);
  const fieldOfMessageV2 = (msg) => {
    // Os tempos impossíveis (raceTimeBlock) já se dizem por baixo do campo (renderTimeProblem).
    if (/^Tempo pessoal:/.test(msg)) return 'rr-duracao';
    if (/^Tempo oficial:/.test(msg)) return 'rr-tempo-oficial';
    if (/nome da (corrida|caminhada)/.test(msg)) return 'rr-nome-da-corrida';
    if (/tipo de treino/.test(msg)) return 'rr-tipo-de-treino';
    if (/disciplina/.test(msg)) return 'rr-disciplina';
    if (/tempo oficial|oficial/i.test(msg)) return 'rr-tempo-oficial';
    if (/distância/.test(msg)) return 'rr-distancia';
    if (/tempo/.test(msg)) return (isRaceMode || runKind === 'competicao') && document.getElementById('rr-tempo-oficial') ? 'rr-tempo-oficial' : 'rr-duracao';
    return null;
  };
  const failValidation = (msg) => {
    if (v2) {
      const field = fieldOfMessageV2(msg);
      // Só com o campo à vista: sem ele (outro passo, outro modo), o caminho de sempre.
      if (field && document.getElementById(field)) {
        // O tempo impossível já tem a frase por baixo do campo: aqui só o foco.
        const jaDito = /^Tempo (pessoal|oficial):/.test(msg);
        // `n` muda a cada falha: a mesma mensagem duas vezes volta a ser anunciada (a frase remonta).
        setFieldErrorV2((prev) => (jaDito ? null : { field, msg, n: (prev?.n || 0) + 1 }));
        setErrorMsg('');
        if (exit.showUnsaved) exit.cancelLeave(); // «Gravar e sair»: o aviso tapava o campo
        focusMissingField(field);
        return;
      }
    }
    setErrorMsg(msg);
    setValidationError(msg);
  };
  // O erro junto ao campo some-se quando ele muda (o atleta já está a corrigir).
  const renderFieldErrorV2 = (fields) => (v2 && fieldErrorV2 && fields.includes(fieldErrorV2.field) ? (
    // Sem role="alert": o foco vai para o campo, que a lê; com ele ouvia-se duas vezes (13.ª crítica, P2).
    <p key={fieldErrorV2.n} id="rr-v2-erro" className="text-[13px] mt-1.5" style={{ color: 'var(--danger)' }} data-testid="rr-v2-field-error" data-n={fieldErrorV2.n}>
      {fieldErrorV2.msg}
    </p>
  ) : null);
  /* Design v2: o que falta para se poder gravar uma corrida NOVA (a distância e o tempo), ou null.
     Só a criar (editar uma corrida que já existe nunca se trava aqui). Na prova (ou numa competição)
     o tempo oficial conta como tempo; nos treinos de repetições a distância é opcional. */
  const missingCoreV2 = () => {
    /* A editar (19.ª crítica, P2): pede-se o que a corrida já tinha. Apagar a distância e o tempo e guardar
       levava null aos dois, sem erro, e o cartão ficava sem números. */
    const saved = runIdToEdit ? (runs || []).find((r) => r.id === runIdToEdit) : null;
    if (runIdToEdit && !saved) return null;
    const hadDist = !saved || Number(saved.distance_km) > 0;
    const hadTime = !saved || Number(saved.duration_seconds) > 0 || Number(saved.official_time_seconds) > 0;
    const official = (isRaceMode || runKind === 'competicao') ? parseDurationToSeconds(officialTime) : 0;
    const distOptional = runKind === 'treino' && RUN_REPEAT_TRAINING_TYPES.has(runTrainingType);
    // Escrita e fora do possível («-3») não falta: é um valor errado, que o campo diz (15.ª crítica, P3).
    const distRaw = String(liveForm.current?.runDistance ?? runDistance ?? '').trim();
    const noDist = hadDist && !distOptional && !distRaw;
    // Escrito e ilegível («99:99») também não falta: é um erro de formato, que o campo diz (18.ª crítica, P2).
    const timeRaw = String(liveForm.current?.runDuration ?? runDuration ?? '').trim();
    const officialRaw = (isRaceMode || runKind === 'competicao') ? String(officialTime ?? '').trim() : '';
    const noTime = hadTime && !timeRaw && !officialRaw && !(parseDurationToSeconds(timeRaw) > 0) && !(official > 0);
    if (noDist && noTime) return 'Para guardar, faltam a distância e o tempo.';
    if (noDist) return 'Para guardar, falta a distância.';
    if (noTime) return 'Para guardar, falta o tempo.';
    return null;
  };
  const [originalSnapshot, setOriginalSnapshot] = useState(null);
  const [isFormDirty, setIsFormDirty] = useState(false);
  // Sair do registo (aviso, navGuard, beforeunload, destino pendente): RegistrationShell.
  /* Design v2 (revisão da 2.ª crítica, 2026-11-25): pelo caminho do print, a análise cria a corrida
     antes da folha das métricas. Se ficou sem distância e sem tempo e o atleta sai (fecha a folha
     ou o registo), pergunta-se se a apaga. Só se apaga se ele confirmar; senão fica e sai-se. */
  const [emptyRunPrompt, setEmptyRunPrompt] = useState(null);
  const [deletingEmptyRun, setDeletingEmptyRun] = useState(false);
  // O aviso «Corrida eliminada», como no cartão e no Calendário (fora do ToastProvider, nada).
  const toast = useToast();
  const mostrarAnular = useUndoToastChain(toast?.showToast);
  /* O «Anular» de uma parcial ou de uma zona tirada (textos do bloco C, aprovados a 2026-12-25): repõe a linha no lugar
     dela, com os valores que tinha (uma linha lida continua lida, uma escrita continua escrita). Tirar outra substitui o
     aviso; sai ao fechar o formulário ou ao começar uma leitura dos prints. Um aviso à parte do dos prints. */
  const anularLinha = useUndoToastChain(toast?.showToast);
  const draftTextsRef = useRef(null);
  draftTextsRef.current = draftTexts;
  /* Todos os «Anular» do registo saem de uma vez (revisão de b6fe3542; bloqueava): quando se começa a guardar («Guardar
     e sair» também), quando começa uma leitura, quando os valores de uma leitura entram e quando o formulário fecha (o
     useUndoToastChain tira-os ao desmontar). Por cima do ecrã de análise, o «Anular» dizia «Anulado.» e o registo
     ficava sem a linha; depois de uma leitura entrar, repunha a linha por cima das lidas. */
  const tirarAvisos = () => { mostrarAnular.tirarTodos(); anularLinha.tirarTodos(); };
  const linhaTirada = (mensagem, repor) => { anularLinha.tirarTodos(); anularLinha(mensagem, () => { repor(); return true; }, { encadear: false }); };
  /* A mesma regra do missingCoreV2: o tempo oficial (details.official_time_seconds) conta como
     tempo. Uma prova só com o tempo oficial não é uma corrida vazia. */
  const emptyCreatedRunV2 = () => {
    const r = createdRunRef.current?.run;
    if (!v2 || !r) return null;
    const hasTime = Number(r.duration_seconds) > 0 || Number(r.details?.official_time_seconds) > 0;
    return !(Number(r.distance_km) > 0) && !hasTime ? r : null;
  };
  const closeOrAskEmptyRun = (opts) => {
    /* O «Sair sem guardar?» sai antes: ficavam dois diálogos empilhados (18.ª crítica, P2). */
    if (emptyCreatedRunV2()) { exit.hideUnsaved(); setEmptyRunPrompt({ kind: 'exit', opts }); return; }
    onClose?.(opts);
  };
  const finishEmptyRunPrompt = (prompt) => {
    setEmptyRunPrompt(null);
    if (prompt?.kind === 'exit') onClose?.(prompt.opts);
  };
  const deleteEmptyRun = async () => {
    const run = emptyCreatedRunV2();
    const prompt = emptyRunPrompt;
    if (!run) { finishEmptyRunPrompt(prompt); return; }
    setDeletingEmptyRun(true);
    try {
      const store = useAppStore.getState();
      const { error } = await sameAccount(supabase.from('runs').delete().eq('id', run.id).eq('user_id', (store.session?.user?.id || profile?.id)));
      if (error) throw error;
      store.setRuns((store.runs || []).filter((r) => r.id !== run.id));
      /* Os mesmos efeitos do eliminar do cartão e do Calendário: o item do plano que a corrida tinha
         riscado e o balanço da prova em cache voltam ao que eram. */
      Promise.resolve(useAppStore.getState().reloadAfterRunDeleted?.()).catch(() => {});
      toast?.showToast?.('Corrida eliminada');
      forgetCreatedRun();
      if (prompt?.kind === 'sheet') {
        // A sair pela folha, o rascunho também vai (o nome, a data, os prints): como no fecho do registo.
        clearPersistedFormDraft(draftStorageKey);
        setEmptyRunPrompt(null);
        onClose?.();
        return;
      }
      finishEmptyRunPrompt(prompt);
    } catch (err) {
      console.error('Error deleting empty run:', err);
      setEmptyRunPrompt(null);
      setErrorMsg('Não deu para eliminar a corrida. Tenta outra vez.');
    } finally {
      setDeletingEmptyRun(false);
    }
  };
  const exit = useRegistrationExit({ isDirty: isFormDirty, onClose: closeOrAskEmptyRun, draftKey: draftStorageKey });
  const savedLock = useSavedLock();
  /* Acertos do «Guardar e sair», 3: uma prova gravada com as memórias por guardar, a caminho de outro sítio. O
     aviso de saída ficava por cima de «Memórias por guardar». Sai (sem perder o destino: o «Tentar de novo» que
     corre bem leva-o lá) e a frase fica à vista. */
  const memoriesWarnRef = useRef(null);
  useEffect(() => {
    if (!memoriesFailed || !exit.showUnsaved) return;
    exit.hideUnsaved();
    setTimeout(() => memoriesWarnRef.current?.scrollIntoView?.({ block: 'center' }), 0);
  }, [memoriesFailed, exit]);

  // Ao gravar uma corrida NOVA (foto ou manual), vai sempre para o
  // Calendário, aberto no dia da corrida — mesmo padrão de RunAgenda.jsx
  // (Prova) via pendingCalendarDate no store. Se isto veio de "Gravar e
  // sair" a caminho de outro separador (navGuard intercetado), respeita
  // esse destino em vez de o substituir — por isso o alvo pendente é lido
  // ANTES de exit.close() o consumir.
  /* Ponto 9, animação 6 ("Registo confirmado"): o check com impulso
     elástico corre PRIMEIRO e só depois é que o ecrã fecha e leva ao
     destino de sempre. O CreatedRecordModal continua lá — traz o cartão
     analisado e o "Falar com a Carol", que o atleta precisa de ver. */
  const [confirmation, setConfirmation] = useState(null);

  /* Guardar grava logo; o que falta oferece-se na confirmação (8.ª crítica, PRD 3.2). Uma vez por
     registo, e só num treino: uma prova tem o hub para isso. `missing`: as métricas em falta. */
  const offeredMoreRef = useRef(false);
  const firstMomentShownRef = useRef(false);
  const addMoreToSavedRun = (run, missing) => {
    setConfirmation(null);
    // «Juntar mais dados» continua a atualizar a mesma corrida: a trava de gravado abre (adoptCreatedRun faz o resto).
    savedLock.unlock();
    // A corrida gravada passa a ser a deste ecrã: o que se juntar atualiza-a, nunca cria outra.
    adoptCreatedRun(run, { manual: true });
    // Gravada: o que está no ecrã é a corrida. Sair sem mexer não pergunta por alterações (19.ª crítica, P2).
    setIsFormDirty(false);
    sheetFromRef.current = 'photo';
    setMissingKeysList(missing);
    setShowMissingMetricsSheet(true);
  };

  const finishCreateAndGoToCalendar = (createdRecord, label = 'Corrida registada', missing = []) => {
    savedLock.lock(); // gravado: o aviso de saída fecha-se e nada volta a enviar
    // Fechada: deixa de ser a corrida deste ecrã. Antes de apagar o rascunho, e antes da confirmação.
    forgetCreatedRun();
    const hadPendingNav = exit.hasPendingNav();
    // O primeiro registo deste tipo, ou um recorde de treino (ritmo aos
    // 5/10/21 km, a corrida mais longa): a Carol diz o que ele quer dizer
    // (utils/firstRecord.js, @formulas/runRecord.ts). Só ao criar — editar a
    // única corrida não é "a primeira", nem um recorde novo.
    // O dia e o plano aceite dizem se o "amanhã" do recorde se aplica: uma
    // corrida de outro dia, ou um treino duro amanhã no plano, mudam a frase.
    const st = useAppStore.getState();
    const aceites = new Set((st.coachPlans || []).filter((p) => p?.status === 'aceite').map((p) => p.id));
    const first = !runIdToEdit && !firstMomentShownRef.current && (firstRecordMoment('run', st, createdRecord)
      || runRecordMoment(createdRecord, st.runs, {
        todayISO: todayISO(),
        planItems: (st.coachPlanItems || []).filter((i) => aceites.has(i?.plan_id)),
      }));
    // Gravado: o rascunho apaga-se JÁ, não só ao dispensar a confirmação —
    // se o Android matasse a app com ela à vista, o registo reabria cheio e
    // gravar outra vez duplicava-o (revisão pré-deploy de 5ce5f31).
    clearPersistedFormDraft(draftStorageKey);
    if (first) firstMomentShownRef.current = true;
    const offerMore = missing.length > 0 && !offeredMoreRef.current && !hadPendingNav && createdRecord?.id && runKind === 'treino';
    if (offerMore) offeredMoreRef.current = true;
    /* A análise ao guardar: com a análise da Carol, a folha dela é a confirmação (o RegistrationShell salta o
       visto) e abre no destino. A caminho de outro separador, não (regra 7); numa edição, só se passou pela Carol. */
    const analysis = !hadPendingNav && isDesignV2() && opensSavedAnalysis('run', createdRecord, { editing: !!runIdToEdit, reanalyzed: /reanalisad/.test(label) });
    /* Com a análise, «Juntar mais dados» vai na folha dela, discreto, e o visto não aparece (revisão do 52a8f006, 4:
       a corrida, por print ou à mão, passava sempre pelo visto com «Continuar · Juntar mais dados» antes da folha). */
    const maisNaFolha = offerMore && analysis;
    const action = offerMore && !analysis ? { label: 'Juntar mais dados', onClick: () => addMoreToSavedRun(createdRecord, missing) } : null;
    setConfirmation({ label, first, analysis, action, done: () => {
      exit.close({ saved: true });
      if (!hadPendingNav) {
        setNavGuard(null);
        if (createdRecord && (!runIdToEdit || analysis)) {
          useAppStore.getState().setNewlyCreatedRecord({ type: 'run', record: createdRecord, ...(analysis ? { analysis: true, label } : {}), ...(maisNaFolha ? { more: { missing } } : {}) });
        }
        useAppStore.getState().setPendingCalendarDate(runDate);
        useAppStore.getState().setActiveTab('calendario');
      }
    } });
  };

  // Estado do Bottom Sheet de métricas em falta
  const [showMissingMetricsSheet, setShowMissingMetricsSheet] = useState(false);
  const [missingKeysList, setMissingKeysList] = useState([]);
  /* «Juntar mais dados» da folha da análise (revisão do 52a8f006, 4): a corrida abre-se aqui, em edição, com a folha das
     métricas em falta. «Prosseguir sem estas métricas» fecha, sem gravar outra vez. */
  const maisDadosRef = useRef(null);
  useEffect(() => {
    const pedido = tirarPedidoMaisDados(runIdToEdit);
    if (!pedido) return;
    maisDadosRef.current = pedido;
    setMissingKeysList(pedido.missing || []);
    setShowMissingMetricsSheet(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* A app de onde vieram os prints (details.source_app, gravado pela
     extração — ver supabase/functions/_shared/sourceApps.ts). Serve duas
     coisas: dizer ao painel de métricas em falta QUE ecrã traz o que falta, e
     não a perder quando se grava uma edição manual (buildDetailsFromForm
     reconstrói `details` de raiz e apagaria a fonte sem isto). */
  const [runSourceApp, setRunSourceApp] = useState(null);
  const [userBypassedMissingSheet, setUserBypassedMissingSheet] = useState(false);
  const [pendingCreatedRun, setPendingCreatedRun] = useState(null);
  const [pendingForceReanalyze, setPendingForceReanalyze] = useState(false);

  // Helper para identificar métricas recomendadas em falta
  /* Numa caminhada só se pede o que a Carol usa: distância, duração e FC
     média. Cadência, biomecânica, limiares, splits e zonas são métricas de
     corrida — pedi-las a quem está a recuperar de uma lesão era ruído. */
  const detectMissingRunMetrics = (detailsObj = {}, distance = null, duration = null, walk = false) => {
    const missing = [];
    if (distance === null || distance === undefined || distance === '' || Number(distance) === 0) {
      missing.push('distance_km');
    }
    if (!duration) {
      missing.push('duration_seconds');
    }
    if (!detailsObj.avg_heart_rate_bpm) missing.push('avg_heart_rate_bpm');
    if (walk) return missing;
    if (!detailsObj.cadence_spm) missing.push('cadence_spm');
    // 0 m de subida é um valor (uma corrida plana), não uma falta (21.ª crítica, n.º 5).
    if (detailsObj.elevation_gain_m === null || detailsObj.elevation_gain_m === undefined || detailsObj.elevation_gain_m === '') missing.push('elevation_gain_m');
    if (!detailsObj.sweat_loss_ml) missing.push('sweat_loss_ml');
    if (!detailsObj.ground_contact_time_ms && !detailsObj.vertical_oscillation_cm && !detailsObj.asymmetry_pct) {
      missing.push('biomechanics');
    }
    if (!detailsObj.aerobic_threshold_bpm && !detailsObj.anaerobic_threshold_bpm) {
      missing.push('thresholds');
    }
    if (!detailsObj.splits || !Array.isArray(detailsObj.splits) || detailsObj.splits.length === 0) {
      missing.push('splits');
    }
    if (!detailsObj.hr_zones || !Array.isArray(detailsObj.hr_zones) || detailsObj.hr_zones.length === 0) {
      missing.push('hr_zones');
    }
    return missing;
  };

  // Limpa o item do plano do store assim que foi consumido para os estados
  // iniciais acima — nunca deve reaparecer numa próxima abertura "Nova Corrida".
  // Os chips e o esforço não passam pelo onChange da moldura: o erro de gravação antigo sai na mesma.
  useEffect(() => { if (failedSave) setErrorMsg((m) => (m === failedSave.message ? '' : m)); }, [runKind, runTrainingType, runEffortRpe, runDate]); // eslint-disable-line react-hooks/exhaustive-deps

  // O nome por omissão acompanha o dia escolhido; um nome escrito pelo atleta (ou gravado) não muda.
  const runNameWasRaceRef = useRef(false);
  useEffect(() => {
    if (runIdToEdit) return;
    const race = runKind === 'competicao';
    setRunName((n) => {
      if (!(isDefaultRunName(n) || isDefaultWalkName(n) || (n === 'Prova' && runNameWasRaceRef.current))) return n;
      return defaultNameFor(runDate, { walk: isDefaultWalkName(n), race });
    });
    runNameWasRaceRef.current = race;
  }, [runDate, runKind]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (fieldErrorV2) setFieldErrorV2(null); }, [runName, runDistance, runDuration, officialTime, runTrainingType, completedRaceType]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const store = useAppStore.getState();
    if (completingPlanItemRef.current) store.clearPlanItemPrefill();
    // Limpa-se SEMPRE que exista, não só quando foi consumido: a editar uma
    // corrida já gravada (o hub a reabrir o registo para as memórias) o ref
    // fica a null de propósito, mas o store ficava com o prefill — e o
    // "Nova corrida" seguinte abria em modo prova dessa prova e gravava uma
    // segunda corrida ligada a ela (apanhado na revisão pré-deploy).
    if (store.runRacePrefill) store.clearRunRacePrefill();
  }, []);

  /* Seletor "Qual prova?" do FAB → chip "Competição": as provas agendadas até 7 dias atrás e até
     hoje, mais "Prova fora da agenda". Fora desta janela a resposta certa é a agenda, não este ecrã.
     A de amanhã já não entra (17.ª crítica, P1): gravava o resultado de uma prova por correr. */
  const racePickerOptions = useMemo(() => {
    const hoje = todayISO();
    return (raceEvents || [])
      .filter(e => e?.date && e.status === 'agendada' && e.date <= hoje && Math.abs(daysBetweenIso(e.date, hoje)) <= RACE_PICKER_WINDOW_DAYS)
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [raceEvents]);

  /* Escolher uma prova entra no modo prova e traz o que a prova já sabe — o
     que aqui não se edita (nome, data, distância, piso) tem mesmo de vir
     dela, senão o cabeçalho do bloco "A prova" e o registo divergiam. */
  // A prova escolhida aqui (no «Qual prova?»), e não vinda do hub: pode trocar-se (18.ª crítica, P2).
  const [racePickedHere, setRacePickedHere] = useState(false);
  /* O nome e a hora que a prova escolhida trouxe (19.ª crítica): ao trocar de prova saem com ela, se ninguém
     os mudou. Ficavam os da prova anterior. A distância e a subida também (4.ª revisão): trocar da meia para
     a milha deixava 21,1 km. */
  const NADA_TRAZIDO = { name: null };
  const trazidoDaProvaRef = useRef(NADA_TRAZIDO);
  const largarOQueAProvaTrouxe = () => {
    const { name } = trazidoDaProvaRef.current;
    if (name) setRunName((n) => (n === name ? defaultNameFor(runDate, { race: true }) : n));
    // Sem prova, sem os alvos dela: os campos alvo ficam vazios.
    aplicarAlvos({ runDistance: '', elevationGain: '', runStartTime: '' });
    trazidoDaProvaRef.current = NADA_TRAZIDO;
  };
  const applyRaceSelection = (id) => {
    const ev = id ? (raceEvents || []).find(e => e.id === id) || null : null;
    setRaceId(ev?.id || null);
    setRacePickedHere(!!ev);
    setIsFormDirty(true);
    if (!ev) return;
    setRunKind('competicao');
    const nome = ev.name || defaultRunName();
    setRunName(nome);
    setRunDate(ev.date);
    setCompletedRaceType(raceTypeFromRaceEvent(ev));
    /* A distância, o D+ e a hora da agenda são os alvos (revisão do bloco A, print trocado, 2.ª ronda): os campos
       alvo e os vazios passam para os da prova nova; os lidos e os escritos ficam. Os alvos da prova substituem
       todos os de um treino do plano escolhido antes, a duração incluída, que fica vazia (3.ª ronda, 5). */
    aplicarAlvos({
      runDistance: ev.distance_km ? String(ev.distance_km) : '',
      runDuration: '',
      elevationGain: ev.elevation_gain_m ? String(ev.elevation_gain_m) : '',
      runStartTime: ev.start_time ? startTimeInputValue(ev.start_time) || '' : '',
      runTrainingType: TIPO_OMISSAO,
    });
    /* Um treino nunca passa para a corrida de uma prova (specs/plano-de-treino.md §5.4): o treino do plano escolhido
       antes só fica ligado se for o item dessa prova; senão a ligação sai, e é o item da prova que se conclui. */
    const ligado = completingPlanItemRef.current;
    const daProva = ligado && isRacePlanItem(ligado) && String(ligado.planned_date || '').slice(0, 10) === String(ev.date || '').slice(0, 10);
    if (ligado && !daProva) {
      completingPlanItemRef.current = null;
      if (planChoice?.mode === 'plano') setPlanChoice(null);
    }
    trazidoDaProvaRef.current = { name: nome };
  };

  // Assinatura do que é analítico. Normaliza (descarta vazios, ordena
  // chaves) para que o objeto vindo da BD e o construído a partir do
  // formulário sejam comparáveis campo a campo.
  // Os tempos ao segundo, como os campos os mostram: com décimos gravados, a edição abria já a pedir reanálise.
  const roundTime = (s) => (s == null || s === '' ? null : Math.round(Number(s)));
  const analyticalSignature = (v) => JSON.stringify({
    date: v.date,
    kind: v.kind,
    trainingType: v.trainingType || null,
    distance: v.distance === '' || v.distance == null ? null : Number(v.distance),
    duration: roundTime(v.duration),
    rpe: v.rpe || 0,
    notes: v.notes?.trim() || null,
    details: Object.fromEntries(
      Object.entries(v.details || {})
        .filter(([key, val]) => val !== null && val !== undefined && val !== '' && !RACE_CLASSIFICATION_KEYS.has(key) && !IMAGE_ONLY_DETAIL_KEYS.has(key))
        // O tempo oficial e a posição: a Carol não os lê (2026-09-28: só
        // reanalisa o que ela lê) — mudar o valor grava-se por
        // persistRaceResultDetails, sem Gemini. Conta só se EXISTEM: apagá-los
        // tem de continuar a ir pelo caminho manual, o único que grava o null.
        .map(([key, val]) => {
          if (RESULT_ONLY_DETAIL_KEYS.has(key)) return [key, true];
          if (key === 'max_pace_seconds_per_km') return [key, roundTime(val)];
          // Como o formulário os grava: um 450.4 vindo dos prints não é uma mudança do atleta.
          if (INTEGER_DETAIL_KEYS.has(key)) return [key, parseInt(val) || undefined];
          if (key === 'splits' && Array.isArray(val)) return [key, splitsFromForm(val.map(splitToForm))];
          return [key, val];
        })
        .sort(([a], [b]) => a.localeCompare(b)),
    ),
  });

  // Métricas do formulário na mesma forma com que são gravadas em runs.details.
  const buildDetailsFromForm = () => {
    const parsedSplits = splitsFromForm(splits);
    const parsedHrZones = hrZones
      .map(z => ({ zone: parseInt(z.zone) || null, minutes: parseFloat(z.minutes) || null }))
      .filter(z => z.zone && z.minutes);

    const details = {
      elevation_gain_m: parseInt(elevationGain) || null,
      cadence_spm: parseInt(cadence) || null,
      max_cadence_spm: parseInt(maxCadence) || null,
      calories_kcal: parseInt(calories) || null,
      vo2_max: parseFloat(vo2Max) || null,
      avg_heart_rate_bpm: parseInt(avgHeartRate) || null,
      max_heart_rate_bpm: parseInt(maxHeartRate) || null,
      // Advanced metrics
      sweat_loss_ml: parseInt(sweatLossMl) || null,
      total_steps: parseInt(totalSteps) || null,
      max_pace_seconds_per_km: parsePaceToSeconds(maxPace) || null,
      elevation_loss_m: parseInt(elevationLoss) || null,
      aerobic_threshold_bpm: parseInt(aerobicThreshold) || null,
      anaerobic_threshold_bpm: parseInt(anaerobicThreshold) || null,
      hr_recovery_bpm: parseInt(hrRecovery) || null,
      ground_contact_time_ms: parseInt(groundContactTime) || null,
      flight_time_ms: parseInt(flightTime) || null,
      vertical_oscillation_cm: parseFloat(verticalOscillation) || null,
      asymmetry_pct: parseFloat(asymmetryPct) || null,
      leg_stiffness_kn_m: parseFloat(legStiffness) || null,
    };
    if (parsedHrZones.length > 0) details.hr_zones = parsedHrZones;
    if (runSourceApp) details.source_app = runSourceApp;
    // Os parciais em qualquer tipo de corrida, como a analyze-run os grava
    // (detailsFromExtraction): só no treino, uma prova com parciais dos prints
    // abria sempre a pedir reanálise sem nada mudado (revisão de 2026-09-28).
    if (parsedSplits.length) details.splits = parsedSplits;
    if (runKind === 'treino') {
      if (warmupMinutes) details.warmup_minutes = parseInt(warmupMinutes);
      if (recoverySeconds) details.recovery_seconds = parseInt(recoverySeconds);
    } else {
      details.race_type = completedRaceType;
      if (officialTime) details.official_time_seconds = parseDurationToSeconds(officialTime);
      if (position) details.position = parseInt(position);
    }
    return { details, parsedSplits, parsedHrZones };
  };

  // Load existing data if editing
  useEffect(() => {
    if (runIdToEdit) {
      const r = runs.find(r => r.id === runIdToEdit);
      if (r) {
        // Rascunho por gravar guardado localmente (ver
        // formDraftPersistence.js) sobrepõe-se ao valor canónico vindo do
        // servidor — restaura-se UMA VEZ por sessão de edição
        // (restoredForKeyRef), senão este efeito repunha-o a cada vez que
        // voltasse a correr (ex.: `runs` muda por uma reanálise em paralelo).
        const alreadyRestored = restoredForKeyRef.current === draftStorageKey;
        const persisted = alreadyRestored ? null : restorePersistedFormDraft(draftStorageKey);
        restoredForKeyRef.current = draftStorageKey;
        if (persisted) setResumed({ savedAt: persisted.savedAt });
        if (persisted?.numberTexts) draftTexts.restore(persisted.numberTexts);
        // As perguntas da Carol sobre os prints, as respostas e a nota da leitura (20.ª crítica, P2).
        if (Array.isArray(persisted?.printQuestions)) setPrintQuestions(persisted.printQuestions);
        if (persisted?.printAnswers && typeof persisted.printAnswers === 'object') setPrintAnswers(persisted.printAnswers);
        if (persisted?.readNote) setReadNote(persisted.readNote);

        const d = r.details || {};
        const saved = runFormValues(r);
        /* A disciplina de uma prova gravada sem ela (17.ª crítica, P1): era sempre «10k», e uma meia aberta
           e gravada sem mudanças ia reanalisada como 10 km. Vem da prova ligada, ou da distância. */
        const linkedRace = (raceEvents || []).find((e) => e.id === (r.race_id || editPrefillRaceIdRef.current));
        const savedRaceType = d.race_type || raceTypeFromRaceEvent(linkedRace) || (Number(r.distance_km) > 0 ? raceTypeFromRaceEvent({ distance_km: r.distance_km }) : '10k');

        setRunKind(persisted?.runKind ?? (r.kind || 'treino'));
        setRunTrainingType(persisted?.runTrainingType ?? (r.training_type || 'continuo'));
        setRunDate(persisted?.runDate ?? (r.date || todayISO()));
        // A BD devolve 'HH:MM:SS'; o input só fala 'HH:MM' (ver startTime.js).
        setRunStartTime(persisted?.runStartTime ?? startTimeInputValue(r.start_time));
        setRunName(persisted?.runName ?? (r.name || ''));
        setRunDistance(persisted?.runDistance ?? saved.runDistance);
        setRunDuration(persisted?.runDuration ?? saved.runDuration);
        setRunEffortRpe(persisted?.runEffortRpe ?? (r.effort_rpe || 0));
        setRunNotes(persisted?.runNotes ?? (r.notes || ''));
        setShoeId(persisted?.shoeId ?? (r.shoe_id || null));
        /* A fonte não é editável no formulário — só se transporta, para não
           se perder no próximo `update` de `details`. Sem rascunho: nada no
           formulário a muda. */
        setRunSourceApp(d.source_app || null);

        setElevationGain(persisted?.elevationGain ?? saved.elevationGain);
        setCadence(persisted?.cadence ?? saved.cadence);
        setMaxCadence(persisted?.maxCadence ?? saved.maxCadence);
        setCalories(persisted?.calories ?? saved.calories);
        setVo2Max(persisted?.vo2Max ?? saved.vo2Max);
        setAvgHeartRate(persisted?.avgHeartRate ?? saved.avgHeartRate);
        setMaxHeartRate(persisted?.maxHeartRate ?? saved.maxHeartRate);

        setSweatLossMl(persisted?.sweatLossMl ?? saved.sweatLossMl);
        setTotalSteps(persisted?.totalSteps ?? saved.totalSteps);
        setMaxPace(persisted?.maxPace ?? saved.maxPace);
        setElevationLoss(persisted?.elevationLoss ?? saved.elevationLoss);
        setAerobicThreshold(persisted?.aerobicThreshold ?? saved.aerobicThreshold);
        setAnaerobicThreshold(persisted?.anaerobicThreshold ?? saved.anaerobicThreshold);
        setHrRecovery(persisted?.hrRecovery ?? saved.hrRecovery);
        setGroundContactTime(persisted?.groundContactTime ?? saved.groundContactTime);
        setFlightTime(persisted?.flightTime ?? saved.flightTime);
        setVerticalOscillation(persisted?.verticalOscillation ?? saved.verticalOscillation);
        setAsymmetryPct(persisted?.asymmetryPct ?? saved.asymmetryPct);
        setLegStiffness(persisted?.legStiffness ?? saved.legStiffness);

        setWarmupMinutes(persisted?.warmupMinutes ?? saved.warmupMinutes);
        setRecoverySeconds(persisted?.recoverySeconds ?? saved.recoverySeconds);
        setSplits(persisted?.splits ?? saved.splits);
        setHrZones(persisted?.hrZones ?? saved.hrZones);
        if (persisted?.hrZonesRead) zonasLidasRef.current = persisted.hrZonesRead;
        if (persisted?.splitsRead) parciaisLidasRef.current = persisted.splitsRead;

        setOfficialTime(persisted?.officialTime ?? saved.officialTime);
        setPosition(persisted?.position ?? saved.position);
        setBibNumber(persisted?.bibNumber ?? (d.bib_number != null ? String(d.bib_number) : ''));
        setAgeGroup(persisted?.ageGroup ?? (d.age_group || ''));
        setAgeGroupPosition(persisted?.ageGroupPosition ?? saved.ageGroupPosition);
        setGenderPosition(persisted?.genderPosition ?? saved.genderPosition);
        setParticipants(persisted?.participants ?? saved.participants);
        setGunTimeSeconds(persisted?.gunTimeSeconds ?? (d.gun_time_seconds || null));
        setOfficialSplits(persisted?.officialSplits ?? (Array.isArray(d.official_splits) ? d.official_splits : []));
        setCompletedRaceType(persisted?.completedRaceType ?? savedRaceType);
        // Uma corrida já ligada a uma prova reabre SEMPRE em modo prova — é
        // assim que se voltam a ver (e a corrigir) as memórias já guardadas.
        setRaceId(persisted?.raceId ?? (r.race_id || editPrefillRaceIdRef.current || null));

        // Distância, duração, RPE, tipo e métricas são dados ANALÍTICOS:
        // mudá-los muda a análise, e guardar passa pelo Coach para a
        // regenerar — a data também (a Carol compara com o plano e as
        // atividades desse dia). Mudar só o nome, as sapatilhas, a hora ou o
        // valor do tempo oficial/posição é update direto, sem custo de API
        // (regra de 2026-09-28: reanalisa o que a Carol lê — ver PRD 3.2). A
        // assinatura de partida compara sempre contra o valor CANÓNICO (do
        // servidor), nunca contra o rascunho restaurado — é assim que um
        // rascunho com métricas diferentes das gravadas dispara "Reanalisar"
        // já na primeira renderização.
        setOriginalSnapshot(analyticalSignature({
          date: r.date,
          kind: r.kind || 'treino',
          // Como o formulário: numa prova o tipo de treino é null. Com
          // 'continuo' aqui, qualquer prova abria já com "Guardar e
          // reanalisar" sem nada mudado (apanhado em 2026-09-28).
          trainingType: (r.kind || 'treino') === 'treino' ? (r.training_type || 'continuo') : null,
          distance: r.distance_km,
          duration: r.duration_seconds,
          rpe: r.effort_rpe,
          notes: r.notes || null,
          // Sem disciplina gravada, a que o formulário mostra não é uma mudança.
          details: (r.kind === 'competicao' && !d.race_type) ? { ...d, race_type: savedRaceType } : r.details,
        }));
        /* Ligada só pela data, aberta pelo hub: guardar liga-a à prova (linkRunToRace). É uma alteração, e
           «Guardar alterações» não pode ficar desativado (revisão do 16.º lote, B3). */
        if (persisted || (!r.race_id && editPrefillRaceIdRef.current)) setIsFormDirty(true);

        // Load photos (são privadas, precisamos de signed URLs) — nunca
        // vindas do rascunho persistido (ver usePersistedFormDraft abaixo).
        if (photosLoadedForKeyRef.current !== draftStorageKey) {
          photosLoadedForKeyRef.current = draftStorageKey;
          const paths = Array.isArray(r.photo_paths) ? r.photo_paths : [];
          originalPhotoPathsRef.current = paths;
          if (paths.length > 0) {
            loadServerPhotos(paths);
          } else {
            setServerPhotosLoaded(true);
          }
        }
      }
    }
  }, [runIdToEdit, runs]);

  /* Memórias JÁ guardadas nesta prova — o bucket race-memories é privado, por
     isso assinam-se na hora, como os prints acima. Depende dos CAMINHOS (não
     do objeto da prova, que muda de identidade a cada render do store) e
     nunca pisa um ficheiro novo ainda por enviar (`blob`). */
  const memoryPathsKey = raceEvent
    ? JSON.stringify([raceEvent.diploma_path || null, raceEvent.medal_path || null, raceEvent.photo_paths || []])
    : '';
  useEffect(() => {
    const ev = raceEvent;
    if (!ev || (!ev.diploma_path && !ev.medal_path && !(ev.photo_paths || []).length)) return undefined;
    let cancelled = false;
    (async () => {
      const current = await sameAccount(signRaceMemories(ev));
      if (cancelled) return;
      if (current.diploma) setDiploma(prev => (prev?.blob ? prev : current.diploma));
      if (current.medal) setMedal(prev => (prev?.blob ? prev : current.medal));
      // Juntam-se às novas, nunca se escolhe uma das listas: com o restauro
      // do rascunho (IndexedDB, local e rápido) as fotos novas chegam quase
      // sempre antes das assinaturas, e descartar as do servidor fazia-as sair
      // do bucket ao gravar (revisão pré-deploy 2026-09-13).
      if (current.photos.length) {
        setRacePhotos(prev => [...current.photos, ...prev.filter(p => p.blob)].slice(0, MAX_RACE_PHOTOS));
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memoryPathsKey]);

  // Restaura um rascunho de corrida NOVA por gravar (ver
  // formDraftPersistence.js) — o caminho de edição está no efeito acima.
  // Corre uma única vez por sessão de criação (restoredForKeyRef), sem
  // depender de `runs`, para não repor o rascunho por cima de alterações
  // recentes sempre que outra corrida é gravada em paralelo.
  useEffect(() => {
    if (runIdToEdit) return;
    if (restoredForKeyRef.current === draftStorageKey) return;
    restoredForKeyRef.current = draftStorageKey;
    const persisted = restorePersistedFormDraft(draftStorageKey);
    if (!persisted) return;
    setResumed({ savedAt: persisted.savedAt });
    // Design v2: um rascunho reaberto volta ao formulário inteiro (o que já lá estava fica à vista).
    setManualOpenV2(true);
    // Os números que não se liam voltam como estavam escritos (20.ª crítica, P2).
    if (persisted.numberTexts) draftTexts.restore(persisted.numberTexts);
    // As perguntas da Carol sobre os prints, as respostas e a nota da leitura (20.ª crítica, P2).
    if (Array.isArray(persisted.printQuestions)) setPrintQuestions(persisted.printQuestions);
    if (persisted.printAnswers && typeof persisted.printAnswers === 'object') setPrintAnswers(persisted.printAnswers);
    if (persisted.readNote) setReadNote(persisted.readNote);
    if (persisted.readState) setReadState(persisted.readState);
    // Um rascunho antigo, sem marcas, conta tudo como escrito.
    setOrigens(persisted.origens && typeof persisted.origens === 'object' ? persisted.origens : {});
    if (persisted.alvos && typeof persisted.alvos === 'object') alvosRef.current = persisted.alvos;
    if (Array.isArray(persisted.readIdx)) pendingReadIdxRef.current = persisted.readIdx;
    if (persisted.readGone) readGoneRef.current = true;
    if (persisted.planChoice) {
      setPlanChoice(persisted.planChoice);
      // A escolha do banner volta a ligar o registo ao treino (se ainda estiver pendente).
      const chosen = persisted.planChoice.mode === 'plano'
        ? (useAppStore.getState().coachPlanItems || []).find((i) => i.id === persisted.planChoice.id && i.status === 'pendente')
        : null;
      if (chosen && !completingPlanItemRef.current) completingPlanItemRef.current = chosen;
    }
    // A ligação volta como ficou no rascunho: desligada fica desligada, mesmo com o pedido do Início no store.
    if (Object.prototype.hasOwnProperty.call(persisted, 'planLinkId')) {
      const id = persisted.planLinkId;
      if (!id) completingPlanItemRef.current = null;
      else if (completingPlanItemRef.current?.id !== id) {
        const items = useAppStore.getState().coachPlanItems || [];
        const item = items.find((i) => i.id === id);
        completingPlanItemRef.current = item?.status === 'pendente' ? item : null;
        // O plano ainda não carregou: o id fica à espera (resolverLigacaoPendente).
        if (!item) pendingPlanLinkIdRef.current = id;
      }
    } else if (persisted.raceId && completingPlanItemRef.current && !isRacePlanItem(completingPlanItemRef.current)) {
      /* Um rascunho antigo, sem o campo, já com uma prova escolhida (revisão da ligação ao plano, 2): a prova tinha
         desligado o treino; o pedido do Início não o volta a ligar. */
      completingPlanItemRef.current = null;
    }
    if (persisted.runKind) setRunKind(persisted.runKind);
    if (persisted.runTrainingType) setRunTrainingType(persisted.runTrainingType);
    if (persisted.runDate) setRunDate(persisted.runDate);
    if (persisted.runStartTime !== undefined) setRunStartTime(persisted.runStartTime);
    if (persisted.runName !== undefined) setRunName(persisted.runName);
    if (persisted.shoeId !== undefined) setShoeId(persisted.shoeId);
    if (persisted.runDistance !== undefined) setRunDistance(persisted.runDistance);
    if (persisted.runDuration !== undefined) setRunDuration(persisted.runDuration);
    if (persisted.runEffortRpe !== undefined) setRunEffortRpe(persisted.runEffortRpe);
    if (persisted.runNotes !== undefined) setRunNotes(persisted.runNotes);
    if (persisted.elevationGain !== undefined) setElevationGain(persisted.elevationGain);
    if (persisted.cadence !== undefined) setCadence(persisted.cadence);
    if (persisted.maxCadence !== undefined) setMaxCadence(persisted.maxCadence);
    if (persisted.calories !== undefined) setCalories(persisted.calories);
    if (persisted.vo2Max !== undefined) setVo2Max(persisted.vo2Max);
    if (persisted.avgHeartRate !== undefined) setAvgHeartRate(persisted.avgHeartRate);
    if (persisted.maxHeartRate !== undefined) setMaxHeartRate(persisted.maxHeartRate);
    if (persisted.sweatLossMl !== undefined) setSweatLossMl(persisted.sweatLossMl);
    if (persisted.totalSteps !== undefined) setTotalSteps(persisted.totalSteps);
    if (persisted.maxPace !== undefined) setMaxPace(persisted.maxPace);
    if (persisted.elevationLoss !== undefined) setElevationLoss(persisted.elevationLoss);
    if (persisted.aerobicThreshold !== undefined) setAerobicThreshold(persisted.aerobicThreshold);
    if (persisted.anaerobicThreshold !== undefined) setAnaerobicThreshold(persisted.anaerobicThreshold);
    if (persisted.hrRecovery !== undefined) setHrRecovery(persisted.hrRecovery);
    if (persisted.groundContactTime !== undefined) setGroundContactTime(persisted.groundContactTime);
    if (persisted.flightTime !== undefined) setFlightTime(persisted.flightTime);
    if (persisted.verticalOscillation !== undefined) setVerticalOscillation(persisted.verticalOscillation);
    if (persisted.asymmetryPct !== undefined) setAsymmetryPct(persisted.asymmetryPct);
    if (persisted.legStiffness !== undefined) setLegStiffness(persisted.legStiffness);
    if (persisted.warmupMinutes !== undefined) setWarmupMinutes(persisted.warmupMinutes);
    if (persisted.recoverySeconds !== undefined) setRecoverySeconds(persisted.recoverySeconds);
    if (persisted.splits) setSplits(persisted.splits);
    if (persisted.hrZones) setHrZones(persisted.hrZones);
    if (persisted.hrZonesRead) zonasLidasRef.current = persisted.hrZonesRead;
    if (persisted.splitsRead) parciaisLidasRef.current = persisted.splitsRead;
    // Um rascunho de antes ainda com o alvo do plano no tempo oficial (officialFromPlan): esse alvo não volta.
    if (persisted.officialTime !== undefined) {
      setOfficialTime(persisted.officialFromPlan && persisted.officialTime === persisted.officialFromPlan ? '' : persisted.officialTime);
    }
    if (persisted.position !== undefined) setPosition(persisted.position);
    if (persisted.bibNumber !== undefined) setBibNumber(persisted.bibNumber);
    if (persisted.ageGroup !== undefined) setAgeGroup(persisted.ageGroup);
    if (persisted.ageGroupPosition !== undefined) setAgeGroupPosition(persisted.ageGroupPosition);
    if (persisted.genderPosition !== undefined) setGenderPosition(persisted.genderPosition);
    if (persisted.participants !== undefined) setParticipants(persisted.participants);
    if (persisted.gunTimeSeconds !== undefined) setGunTimeSeconds(persisted.gunTimeSeconds);
    if (persisted.officialSplits) setOfficialSplits(persisted.officialSplits);
    if (persisted.completedRaceType) setCompletedRaceType(persisted.completedRaceType);
    if (persisted.raceId !== undefined) setRaceId(persisted.raceId);
    /* A prova escolhida aqui (revisão do print trocado, 3.ª ronda, 6): sem isto, depois de recarregar o «Trocar de
       prova» desaparecia, e o nome que a prova trouxe ficava ao trocar. */
    if (persisted.racePickedHere === true && persisted.raceId) {
      setRacePickedHere(true);
      if (typeof persisted.raceBroughtName === 'string') trazidoDaProvaRef.current = { name: persisted.raceBroughtName };
    }
    if (persisted.createdRun?.id) {
      // A corrida já estava gravada: tudo o que se fizer a seguir é sobre
      // ela. Os prints dela voltam do servidor; até lá mantêm-se todos.
      const run = persisted.createdRun;
      createdRunRef.current = { run, photosShown: false, manual: persisted.createdManual === true };
      // Gravados com ela, os alvos passam a valores dele (ver adoptCreatedRun).
      setOrigens(alvosParaEscritos(persisted.origens || {}));
      // A fotografia das métricas de quando ela foi gravada. Um rascunho sem
      // ela (de antes desta versão) conta como mexido: grava-se pelos campos,
      // que fazem bem a ida-e-volta — perder o que ele escreveu era pior.
      restoredFormSigRef.current = typeof persisted.createdFormSig === 'string' ? persisted.createdFormSig : RASCUNHO_SEM_ASSINATURA;
      setPendingCreatedRun(run);
      const paths = Array.isArray(run.photo_paths) ? run.photo_paths : [];
      if (paths.length) {
        const failed = () => {
          if (createdRunRef.current?.run.id === run.id) {
            setErrorMsg('Os prints desta corrida não carregaram. Ficam na corrida; os que juntares somam-se a eles.');
          }
        };
        supabase.storage.from('run-photos').createSignedUrls(paths, 3600).then(({ data, error }) => {
          if (createdRunRef.current?.run.id !== run.id) return;
          if (error || !Array.isArray(data)) { failed(); return; }
          const loaded = data.map((d, i) => ({ url: d.signedUrl, dataUrl: d.signedUrl, path: paths[i] })).filter((p) => p.url && p.path);
          setRunPhotos((prev) => [...loaded, ...prev.filter((p) => !p.path)].slice(0, MAX_PHOTOS));
          if (loaded.length === paths.length) createdRunRef.current.photosShown = true;
          else failed();
        }).catch(failed);
      }
    }
    setIsFormDirty(true);
  }, [runIdToEdit, draftStorageKey]);

  // Grava o rascunho (com debounce) enquanto houver alterações por gravar —
  // sobrevive a um recarregamento da página (ver formDraftPersistence.js).
  // Fotos ficam de fora de propósito: são grandes, a seleção do ficheiro/
  // picker não é restaurável depois de recarregar, e não são tipicamente o
  // que se está a meio de escrever quando se é interrompido. Isso vale
  // igualmente para as memórias da prova (diploma, medalha, fotografias):
  // seis imagens em dataUrl estouravam a quota do localStorage, e o que o
  // rascunho tem mesmo de guardar é a PROVA escolhida — sem ela, recarregar
  // a página caía no formulário de competição genérico.
  const runDraft = {
    // A corrida que a análise por foto já gravou (aviso das métricas em
    // falta): sem ela, um rascunho reaberto — o Android mata a app com o
    // seletor de prints aberto — voltava a criar a corrida.
    createdRun: pendingCreatedRun,
    createdManual: !!(pendingCreatedRun && createdRunRef.current?.manual),
    // E as métricas do formulário quando ela ficou gravada (createdFormSigRef):
    // reaberto, compara-se com isto e não com o próprio rascunho.
    createdFormSig: pendingCreatedRun ? createdFormSigForDraft : null,
    raceId, racePickedHere, raceBroughtName: trazidoDaProvaRef.current.name,
    /* A ligação ao treino do plano como ficou (revisão do print trocado, bloqueia): escolher uma prova desliga-a, e
       recarregar voltava a ligá-la pelo planItemPrefill; o treino ficava concluído com a corrida da prova. */
    planLinkId: completingPlanItemRef.current?.id ?? pendingPlanLinkIdRef.current ?? null,
    readState, planChoice, origens, alvos: alvosRef.current, runKind, runTrainingType, runDate, runStartTime, runName, shoeId,
    runDistance, runDuration, runEffortRpe, runNotes,
    elevationGain, cadence, maxCadence, calories, vo2Max, avgHeartRate, maxHeartRate,
    sweatLossMl, totalSteps, maxPace, elevationLoss, aerobicThreshold, anaerobicThreshold,
    hrRecovery, groundContactTime, flightTime, verticalOscillation, asymmetryPct, legStiffness,
    warmupMinutes, recoverySeconds, splits, hrZones,
    // A assinatura das zonas lidas (revisão 2 da 19.ª, médio 9): sem ela, depois de recarregar as mesmas
    // zonas passavam por escritas à mão e travavam acima dos 10 %.
    hrZonesRead: zonasLidasRef.current,
    splitsRead: parciaisLidasRef.current,
    officialTime, position, completedRaceType,
    bibNumber, ageGroup, ageGroupPosition, genderPosition, participants, gunTimeSeconds, officialSplits,
    // O texto dos números que não se leem («10,5,»), por id do campo (20.ª crítica, P2).
    numberTexts: draftTexts.texts,
    // As perguntas da Carol sobre os prints, as respostas e a nota da leitura (20.ª crítica, P2).
    printQuestions, printAnswers, readNote,
    // De onde veio cada campo e que prints foram lidos (pela posição), para depois de reabrir (revisão do bloco A, 2).
    readIdx: readPhotosRef.current ? readPhotosRef.current.map((p) => runPhotos.indexOf(p)).filter((i) => i >= 0) : null,
    readGone: readGoneRef.current,
  };
  // Com a confirmação à vista o registo está gravado: o rascunho já foi
  // apagado e não volta a guardar-se (revisão pré-deploy de 6e92d67).
  usePersistedFormDraft(draftStorageKey, runDraft, { isDirty: isFormDirty && !confirmation });

  /* As fotos do rascunho guardam-se à parte, em IndexedDB
     (draftMediaPersistence.js), para sobreviverem a sair da app e voltar
     (relatado 2026-09-13). Só num registo novo: a editar, as fotos já
     gravadas voltam do servidor. Restaurá-las marca o formulário como
     alterado, para o aviso de saída as proteger. */
  const draftMediaKey = runIdToEdit ? null : draftStorageKey;
  // Só o que é NOVO (ainda por enviar) se guarda: as memórias que já estão no
  // bucket ({ path, url }) voltam do servidor, e guardá-las punha os caminhos
  // de uma prova no registo de outra — que, ao gravar e depois trocar as
  // memórias, podia apagar os ficheiros da primeira (revisão pré-deploy
  // 2026-09-13). As memórias levam o id da prova na chave pela mesma razão.
  const memorySlot = (name) => `${name}:${raceId || 'sem-prova'}`;
  const newRunPhotos = useMemo(() => runPhotos.filter((p) => p.base64), [runPhotos]);
  const keptPhotoPaths = useMemo(() => runPhotos.filter((p) => p.path).map((p) => p.path), [runPhotos]);
  // A editar: prints removidos ou novos → a corrida reanalisa-se pelas imagens.
  const photosChanged = !!runIdToEdit && serverPhotosLoaded
    && (newRunPhotos.length > 0 || keptPhotoPaths.length !== (originalPhotoPathsRef.current || []).length);
  const newRacePhotos = useMemo(() => racePhotos.filter((p) => p.blob), [racePhotos]);
  const newDiploma = diploma?.blob ? diploma : null;
  const newMedal = medal?.blob ? medal : null;
  usePersistedDraftMedia(draftMediaKey, 'runPhotos', newRunPhotos, (v) => {
    if (pendingReadIdxRef.current && Array.isArray(v)) {
      readPhotosRef.current = pendingReadIdxRef.current.map((i) => v[i]).filter(Boolean);
      pendingReadIdxRef.current = null;
    }
    setRunPhotos((prev) => [...prev.filter((p) => !p.base64), ...v].slice(0, MAX_PHOTOS));
    setIsFormDirty(true);
  });
  usePersistedDraftMedia(draftMediaKey, memorySlot('racePhotos'), newRacePhotos, (v) => {
    setRacePhotos((prev) => [...prev.filter((p) => !p.blob), ...v].slice(0, MAX_RACE_PHOTOS));
    setIsFormDirty(true);
  });
  usePersistedDraftMedia(draftMediaKey, memorySlot('diploma'), newDiploma, (v) => { setDiploma(v); setIsFormDirty(true); });
  usePersistedDraftMedia(draftMediaKey, memorySlot('medal'), newMedal, (v) => { setMedal(v); setIsFormDirty(true); });

  // Só regenera a análise se os dados analíticos mudaram (incluindo data, tipo, distância, etc.)
  const needsReanalysis = photosChanged || (!!runIdToEdit
    && originalSnapshot !== null
    && analyticalSignature({
      date: runDate,
      kind: runKind,
      trainingType: runKind === 'treino' ? runTrainingType : null,
      distance: runDistance,
      duration: parseDurationToSeconds(runDuration),
      rpe: runEffortRpe,
      notes: runNotes.trim() ? runNotes.trim() : null,
      details: buildDetailsFromForm().details,
    }) !== originalSnapshot);

  // Handle Photo Selection — comprime e normaliza para JPEG antes de guardar
  // (ver src/lib/image.js); o .base64 resultante é o que vai no pedido de
  // análise por IA.
  const handlePhotoSelected = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    // Os prints da corrida já gravada que não estão à vista (rascunho
    // reaberto e ainda por carregar) contam para o limite: a reanálise
    // mantém-nos, e o servidor recusa mais de MAX_PHOTOS no total.
    const created = createdRunRef.current;
    const shown = new Set(runPhotos.filter((p) => p.path).map((p) => p.path));
    const hiddenKept = created && !created.photosShown
      ? (created.run.photo_paths || []).filter((p) => !shown.has(p)).length
      : 0;
    const remaining = MAX_PHOTOS - runPhotos.length - hiddenKept;
    if (remaining <= 0) {
      setErrorMsg(printsFull(MAX_PHOTOS, 'prints'));
      return;
    }

    // O 7.º não se descarta em silêncio (18.ª crítica, P2).
    if (files.length > remaining) setErrorMsg(printsLeftOut(files.length - remaining, MAX_PHOTOS, 'prints'));
    for (const file of files.slice(0, remaining)) {
      try {
        const { dataUrl, base64 } = await compressImage(file);
        /* O limite conta quando a imagem entra, depois de comprimir (revisão de 7674f3f8, 4): enquanto comprimia, os
           prints podiam ter mudado. */
        if (runPhotosRef.current.length + hiddenKept >= MAX_PHOTOS) { setErrorMsg(printsFull(MAX_PHOTOS, 'prints')); break; }
        /* A imagem entra: o «Anular» dos prints sai, na mesma atualização que a junta (revisão de b3283fdb; bloqueava).
           Saía ao escolher o ficheiro, e um aviso nascido durante a compressão repunha por cima do que entrou. Uma
           imagem que não se lê, ou que o limite recusa, não muda nada: o aviso fica. */
        mostrarAnular.tirarTodos();
        runPhotosRef.current = [...runPhotosRef.current, { dataUrl, base64 }];
        setRunPhotos(runPhotosRef.current);
        // Prints novos: a leitura anterior (bem ou mal sucedida) deixa de valer (#106).
        setReadState(null);
        setReadAttempt(null); setPrintQuestions([]); setPrintAnswers({});
        setIsFormDirty(true);
      } catch (err) {
        console.warn('Falha a processar imagem', err);
      }
    }
    clearStaleMissingMetrics();
  };

  /* Os valores lidos que ninguém mudou voltam ao alvo em vigor, se houver, ou a vazios (a hora e o tipo também);
     as parciais e as zonas lidas intactas saem; a pergunta «Foi a …?» sobre a data também. Devolve o que saiu e
     com que valor ficou, para o «Anular» do «Seguir sem os prints». */
  const largarOsLidos = () => {
    const agora = valoresAgora();
    const { marks, sets } = largarLidos(origensRef.current, agora, alvosRef.current, { vazios: VAZIOS });
    for (const [k, v] of Object.entries(sets)) SETTERS[k](v);
    setOrigens(marks);
    let parciais = null; let zonas = null;
    if (parciaisLidasRef.current && parciaisLidasRef.current === parciaisAssinatura(agora.splits)) { parciais = { lista: agora.splits, sig: parciaisLidasRef.current }; setSplits([]); parciaisLidasRef.current = null; }
    if (zonasLidasRef.current && zonasLidasRef.current === zonasAssinatura(agora.hrZones)) { zonas = { lista: agora.hrZones, sig: zonasLidasRef.current }; setHrZones([]); zonasLidasRef.current = null; }
    readPhotosRef.current = null; readGoneRef.current = false; setReadNote(null);
    setReadDateAsk(null);
    return { sets, parciais, zonas };
  };
  /* «Seguir sem os prints» (revisão do print trocado, 3.ª ronda, 4): os prints novos saem, e o que só veio deles
     também, como no ginásio. O «Anular» devolve só o que saiu e continua como ficou: o que ele escreveu
     entretanto fica. */
  const seguirSemOsPrints = () => {
    // O «Anular» de um print tirado sai: os prints mudam (revisão de 7674f3f8).
    mostrarAnular.tirarTodos();
    const novos = runPhotos.filter((p) => p.base64);
    const antes = { fotos: runPhotos, origens: origensRef.current, valores: valoresAgora(), readState, readPhotos: readPhotosRef.current, readGone: readGoneRef.current, readNote, readDateAsk, printQuestions, printAnswers };
    readSeqRef.current += 1;
    if (reading) setReading(false);
    const levados = largarOsLidos();
    analysis.reset(); setRunPhotos((prev) => prev.filter((p) => !p.base64)); setReadState(null); setManualOpenV2(true); setIsFormDirty(true);
    if (!novos.length || !toast?.showToast) return;
    /* O «Anular» vale só enquanto nada mudou nos prints (revisão de 7674f3f8): juntar um print ou começar uma leitura
       tira-o. Repõe exatamente o que havia: os prints, os valores lidos, a leitura e as perguntas; o que ele escreveu
       entretanto fica. */
    mostrarAnular(novos.length === 1 ? 'Print retirado.' : 'Prints retirados.', () => {
      runPhotosRef.current = antes.fotos; setRunPhotos(antes.fotos);
      const agora = valoresAgora();
      let marks = origensRef.current;
      for (const [k, ficou] of Object.entries(levados.sets)) {
        if (String(agora[k] ?? '') !== String(ficou ?? '')) continue; // mexeu nele entretanto: fica o dele
        SETTERS[k](antes.valores[k]);
        if (antes.origens[k]) marks = { ...marks, [k]: antes.origens[k] };
      }
      setOrigens(marks);
      if (levados.parciais && !(agora.splits || []).length) { setSplits(levados.parciais.lista); parciaisLidasRef.current = levados.parciais.sig; }
      if (levados.zonas && !(agora.hrZones || []).length) { setHrZones(levados.zonas.lista); zonasLidasRef.current = levados.zonas.sig; }
      setReadState(antes.readState); readPhotosRef.current = antes.readPhotos; readGoneRef.current = antes.readGone;
      setPrintQuestions(antes.printQuestions); setPrintAnswers(antes.printAnswers);
      setReadNote(antes.readNote); setReadDateAsk(antes.readDateAsk);
      return true;
    }, { encadear: false });
  };

  const removePhoto = (index) => {
    /* Tirar um print lido (revisão do bloco A, 2): os valores que vieram da leitura e ninguém mudou saem com ele,
       mesmo com outros prints lidos a ficar (revisão do print trocado, 3.ª ronda, 3: esperavam pela nova leitura,
       e uma releitura que falhava, vinha vazia, ou guardar sem reler gravava o valor do print que saiu). Voltam
       ao alvo ou a vazios; os prints que ficam passam a estar por ler; os escritos ficam. Uma leitura a meio fica
       ultrapassada. */
    const removido = runPhotos[index];
    const restantes = runPhotos.filter((_, i) => i !== index);
    const lida = readState && readState.count === runPhotos.length;
    const foiLido = readPhotosRef.current ? readPhotosRef.current.includes(removido) : !!lida;
    const antes = { origens: origensRef.current, valores: valoresAgora(), readState, readAttempt, printQuestions, printAnswers, readPhotos: readPhotosRef.current, readGone: readGoneRef.current, readNote, readDateAsk, readOut };
    readSeqRef.current += 1;
    if (reading) setReading(false);
    const levados = foiLido ? largarOsLidos() : null;
    if (!restantes.length) setReadNote(null);
    setRunPhotos(prev => prev.filter((_, i) => i !== index));
    /* «Anular» (bloco C da 20.ª: também no print, como na avaliação): o print volta ao lugar dele. Sem nada a meio
       (outra leitura, outro print tirado), volta também a leitura e o que saiu com ele e continua igual; o que ele
       escreveu entretanto fica. */
    /* «Anular» (bloco C da 20.ª: também no print, como na avaliação). Vale só enquanto nada mudou nos prints (revisão de
       7674f3f8): começar uma leitura, juntar um print, «Seguir sem os prints» ou fechar tiram-no. Repõe exatamente o
       que havia: o print no lugar dele, os valores lidos, a leitura no ecrã e as perguntas; o que ele escreveu
       entretanto fica. Dois tirados seguidos dão um só aviso, que repõe os dois. */
    mostrarAnular('Print removido.', () => {
      const agoraFotos = runPhotosRef.current;
      runPhotosRef.current = [...agoraFotos.slice(0, index), removido, ...agoraFotos.slice(index)];
      setRunPhotos(runPhotosRef.current);
      if (levados) {
        const agora = valoresAgora();
        let marks = origensRef.current;
        for (const [k, ficou] of Object.entries(levados.sets)) {
          if (String(agora[k] ?? '') !== String(ficou ?? '')) continue; // mexeu nele entretanto: fica o dele
          SETTERS[k](antes.valores[k]);
          if (antes.origens[k]) marks = { ...marks, [k]: antes.origens[k] };
        }
        setOrigens(marks);
        if (levados.parciais && !(agora.splits || []).length) { setSplits(levados.parciais.lista); parciaisLidasRef.current = levados.parciais.sig; }
        if (levados.zonas && !(agora.hrZones || []).length) { setHrZones(levados.zonas.lista); zonasLidasRef.current = levados.zonas.sig; }
      }
      setReadState(antes.readState); setReadAttempt(antes.readAttempt); setPrintQuestions(antes.printQuestions); setPrintAnswers(antes.printAnswers);
      readPhotosRef.current = antes.readPhotos; readGoneRef.current = antes.readGone; setReadNote(antes.readNote); setReadDateAsk(antes.readDateAsk);
      setReadOut(antes.readOut);
      return true;
    });
    /* O foco (14.ª crítica, P3): o «Remover» do print seguinte (ou do anterior, se era o último); sem
       prints, o «Carregar/Juntar». Antes caía no topo da página. */
    setTimeout(() => {
      const root = document.querySelector('[data-testid="v2-reg-shot"], [data-testid="edit-run-photos"]')?.parentElement || document;
      const botoes = [...root.querySelectorAll('button[aria-label^="Remover print "]')];
      const alvo = botoes[Math.min(index, botoes.length - 1)] || root.querySelector('input[type="file"]');
      alvo?.focus?.();
    }, 0);
    setReadState(null);
    setReadAttempt(null); setPrintQuestions([]); setPrintAnswers({});
    setIsFormDirty(true);
    clearStaleMissingMetrics();
  };

  // Com a corrida já gravada, mexer nos prints torna velho o aviso das
  // métricas em falta — era sobre os prints de antes; a próxima análise diz
  // o que falta.
  const clearStaleMissingMetrics = () => {
    if (!createdRunRef.current) return;
    setMissingKeysList([]);
  };

  /* Reanálise pelos prints (a editar, com prints removidos ou novos): sem
     `mode`, a analyze-run lê o conjunto final — os que ficaram (keep_paths)
     e os novos (images) — e regrava distância, duração e métricas a partir
     deles. O que não vem da imagem (nome, data, RPE, sapatilhas, notas) vai
     junto para não se perder, e o que ele mudou nas métricas vai em `typed`. */
  const reanalysisBody = () => ({
    run_id: runIdToEdit,
    keep_paths: keptPhotoPaths,
    images: newRunPhotos.map((p) => p.base64),
    mime_type: 'image/jpeg',
    // O tipo é escolha do atleta, não vem da imagem — se o mudou nesta
    // edição, vai junto (a função valida contra os enums).
    kind: runKind,
    training_type: runKind === 'treino' ? runTrainingType : null,
    race_type: runKind === 'competicao' ? completedRaceType : null,
    date: runDate,
    name: runName.trim(),
    effort_rpe: runEffortRpe || null,
    shoe_id: shoeId,
    notes: runNotes.trim() ? runNotes.trim() : null,
    ...editedTypedFields(),
  });

  // ----------------------------------
  // MEMÓRIAS DA PROVA (diploma, medalha, fotografias)
  // ----------------------------------
  // A leitura dos ficheiros (compressão, limite do PDF, teto de fotos) é a
  // do módulo partilhado; aqui só se guarda o resultado e se marca o
  // formulário como alterado.
  const handleDiplomaFile = (file) => {
    /* Guardar a meio espera pela compressão e pela leitura (revisão da 20.ª, ponto 1; revisão do bloco A, 3:
       a promessa nascia só depois de comprimir, e guardar antes disso gravava sem o diploma). */
    const seq = ++diplomaSeqRef.current;
    const p = (async () => {
      const { memory, error } = await pickDiploma(file);
      if (seq !== diplomaSeqRef.current) return;
      setMemoryError(error);
      if (!memory) return;
      setDiploma(memory);
      setIsFormDirty(true);
      /* Em modo prova a Carol lê o diploma logo (analyze-diploma) e o que ele
         diz entra SOZINHO nos campos do resultado, por cima do que lá
         estiver: o diploma é o documento oficial da prova e ganha ao que foi
         escrito à mão (pedido do utilizador). Nada fica gravado sem ele
         guardar o registo, por isso continua a poder corrigir qualquer campo
         antes disso. Um PDF não se lê (o hook ignora-o). */
      if (isRaceMode) {
        const reading = await sameAccount(diplomaReading.ask(memory)).catch(() => null);
        if (seq !== diplomaSeqRef.current) return;
        if (reading) applyDiplomaReading(reading);
      }
    })().finally(() => { if (diplomaPromiseRef.current === p) diplomaPromiseRef.current = null; });
    diplomaPromiseRef.current = p;
    return p;
  };
  // A medalha e as fotografias a comprimir: o «Guardar» espera por elas (revisão do bloco A, 3).
  const trackMemoryPick = (p) => {
    memoryPicksRef.current.add(p);
    p.finally(() => memoryPicksRef.current.delete(p));
    return p;
  };

  const applyDiplomaReading = (reading) => {
    const values = diplomaFormValues(reading || diplomaReading.state?.reading);
    if (values.officialTime) setOfficialTime(values.officialTime);
    if (values.position) setPosition(values.position);
    if (values.ageGroup) setAgeGroup(values.ageGroup);
    if (values.ageGroupPosition) setAgeGroupPosition(values.ageGroupPosition);
    if (values.genderPosition) setGenderPosition(values.genderPosition);
    if (values.participants) setParticipants(values.participants);
    if (values.bibNumber) setBibNumber(values.bibNumber);
    if (values.gunTimeSeconds) setGunTimeSeconds(values.gunTimeSeconds);
    if (values.officialSplits) setOfficialSplits(values.officialSplits);
    /* O que o diploma deu deixa de ser do print (revisão do bloco A, print trocado, 4): com o mesmo valor nos
       dois, tirar o print apagava o tempo oficial e o lugar que o diploma também tinha dado. */
    const doDiploma = ['officialTime', 'position'].filter((k) => values[k]);
    if (doDiploma.some((k) => origensRef.current[k])) {
      const next = { ...origensRef.current };
      for (const k of doDiploma) delete next[k];
      setOrigens(next);
    }
    setIsFormDirty(true);
    diplomaReading.markApplied();
  };

  const handleMedalFile = (file) => trackMemoryPick((async () => {
    const { memory, error } = await pickMedal(file);
    setMemoryError(error);
    if (memory) { setMedal(memory); setIsFormDirty(true); }
  })());

  const handleRacePhotoFiles = (files) => trackMemoryPick((async () => {
    const { added, error } = await pickPhotos(files, racePhotos.length);
    setMemoryError(error);
    // O teto aplica-se outra vez aqui: duas seleções seguidas, antes de a
    // compressão da primeira acabar, contavam ambas com o mesmo `length`.
    if (added.length) { setRacePhotos(prev => [...prev, ...added].slice(0, MAX_RACE_PHOTOS)); setIsFormDirty(true); }
  })());

  /* A corrida é gravada pela Edge Function analyze-run, que insere a linha em
     `runs` e não sabe nada de provas. Passar-lhe race_id obrigava a mexer numa
     função que faz deploy em produção a cada push a `dev` (ver CLAUDE.md), e a
     spec põe isso fora de âmbito — por isso a ligação faz-se AQUI, logo a
     seguir, com o id que ela devolve: um update de uma coluna, sob a mesma
     RLS "own rows" da tabela. */
  const linkRunToRace = async (run) => {
    if (!run?.id || !raceId) return run;
    const { error } = await sameAccount(supabase.from('runs').update({ race_id: raceId }).eq('id', run.id));
    if (error) throw error;
    return { ...run, race_id: raceId };
  };

  /* "Prova fora da agenda" deixou de deixar a competição por ligar (pedido
     2026-09-21: "quero que todas as competições sejam provas, não há razão
     para serem diferentes"). Quando não se escolhe nada em "Qual prova?", a
     prova cria-se aqui, com o que o próprio registo já sabe — sem ecrã
     extra, sem pedir mais nada ao atleta.

     O objetivo é o próprio resultado (delta zero): não havia meta definida
     antes desta prova, e a tabela não admite "sem meta" —
     target_time_seconds e target_pace_seconds_per_km são NOT NULL e > 0.
     Mesma convenção da migração das provas antigas sem prova (2026-09-21).

     Sem distância ou duração não há prova válida (distance_km também exige
     > 0) — fica por ligar, como acontecia antes; é o mesmo caminho que uma
     "Prova fora da agenda" sem race_id sempre teve para este caso raro.

     2026-09-26 (Fase 0 do Troféu): dois ajustes.
     1) `race_priority` ia por omissão (fica 'a', principal, ver
        utils/run.js RACE_PRIORITIES) — uma prova que o próprio atleta nunca
        marcou como principal passava a mandar no taper das outras (e a
        "roubar" a Reta Final/prontidão a uma principal de verdade, ver
        biEngine.js). Grava-se 'b' (secundária) explicitamente, como uma
        prova "fora da agenda" sempre foi: importante, mas não o objetivo
        da época.
     2) Antes de criar, tenta-se ligar à prova AGENDADA desse dia — se o
        atleta já a tinha na agenda mas não a escolheu em "Qual prova?"
        (agenda desatualizada, prova esquecida no momento), criar outra
        duplicava-a.

     Revisão da Fase 0 (2026-09-26): esta ligação dispara precisamente quando
     o atleta deixou "Prova fora da agenda" — uma escolha explícita. Por
     isso só se liga com uma correspondência FORTE: status 'agendada' (a
     mesma régua do seletor), a distância do registo a bater com a oficial
     da prova (gpsMatchesOfficialDistance: -2%/+5%, o GPS mede a mais) e UMA
     só candidata. Um parkrun de 5 km no dia de uma meia agendada já não
     fecha a meia; com duas provas possíveis não se adivinha — cria-se, como
     antes. A ordem é a do modo prova: primeiro liga-se a corrida, depois
     conclui-se a prova; se concluir falhar, desfaz-se a ligação, para nunca
     ficar uma prova "concluída" sem corrida nem uma corrida ligada a uma
     prova ainda agendada. E o item de prova do plano nesse dia conclui-se
     também, como em completeRacePlanItem. (As memórias — diploma, medalha,
     fotos — só existem no modo prova; aqui não há nada a gravar.) */
  const findScheduledRaceForCompetition = (run) => {
    const store = useAppStore.getState();
    const day = String(run?.date || '').slice(0, 10);
    const candidates = (store.raceEvents || []).filter((r) =>
      r?.id && String(r.date || '').slice(0, 10) === day && r.status === 'agendada'
      && gpsMatchesOfficialDistance(run?.distance_km, r.distance_km));
    return candidates.length === 1 ? candidates[0] : null;
  };

  const completeRacePlanItemForDate = async (raceDate, savedRun) => {
    const store = useAppStore.getState();
    const acceptedIds = new Set((store.coachPlans || []).filter(p => p.status === 'aceite').map(p => p.id));
    const item = (store.coachPlanItems || []).find(
      i => acceptedIds.has(i.plan_id) && i.status === 'pendente' && i.planned_date === raceDate && isRacePlanItem(i),
    );
    if (!item) return;
    try {
      await sameAccount(store.completePlanItem(item.id, { actualDate: runDate, runId: savedRun?.id || null }));
    } catch (err) {
      console.warn('Item de prova do plano não marcado como concluído', err);
    }
  };

  const autoCreateRaceForCompetition = async (run) => {
    const seconds = Math.round(Number(run?.duration_seconds) || 0);
    const km = Number(run?.distance_km) || 0;
    // Já ligada (uma edição, ou um «Tentar de novo» com a ligação feita): não se cria outra prova no mesmo dia.
    if (!run?.id || run.race_id || !seconds || !km) return run;

    const existing = findScheduledRaceForCompetition(run);
    if (existing) {
      const { error: linkError } = await sameAccount(supabase.from('runs').update({ race_id: existing.id }).eq('id', run.id));
      if (linkError) {
        console.warn('Corrida não ligada à prova agendada do dia', linkError);
        return run;
      }
      const { error: patchError } = await sameAccount(supabase
        .from('race_events')
        .update({ status: 'concluida' })
        .eq('id', existing.id));
      if (patchError) {
        console.warn('Prova agendada não marcada como concluída — desfaz-se a ligação', patchError);
        const { error: undoError } = await sameAccount(supabase.from('runs').update({ race_id: null }).eq('id', run.id));
        if (undoError) console.warn('Ligação da corrida à prova não desfeita', undoError);
        return run;
      }
      const store = useAppStore.getState();
      store.setRaceEvents((store.raceEvents || []).map((e) => (e.id === existing.id ? { ...e, status: 'concluida' } : e)));
      const linked = { ...run, race_id: existing.id };
      await completeRacePlanItemForDate(String(existing.date).slice(0, 10), linked);
      return linked;
    }

    const pace = Math.round(seconds / km);
    const { data: newRace, error } = await sameAccount(supabase
      .from('race_events')
      .insert({
        user_id: profile?.id,
        name: run.name || 'Prova',
        date: run.date,
        race_type: completedRaceType === 'trail' ? 'trail' : 'estrada',
        location: '',
        target_time: formatDuration(seconds),
        target_time_seconds: seconds,
        target_pace_seconds_per_km: pace,
        distance_km: km,
        status: 'concluida',
        race_priority: 'b',
      })
      .select()
      .single());
    if (error || !newRace) {
      console.warn('Prova automática não criada — a corrida fica por ligar', error);
      return run;
    }
    const { error: linkError } = await sameAccount(supabase.from('runs').update({ race_id: newRace.id }).eq('id', run.id));
    if (linkError) {
      console.warn('Corrida não ligada à prova automática', linkError);
      return run;
    }
    const store = useAppStore.getState();
    store.setRaceEvents([...(store.raceEvents || []), newRace]);
    return { ...run, race_id: newRace.id };
  };

  /* A hora de início toma o mesmo caminho do race_id acima, e pela mesma
     razão: quem escreve a linha em `runs` é a analyze-run, e acrescentar-lhe
     um campo obriga a mexer numa função que faz deploy em produção a cada
     push a `dev` (ver CLAUDE.md). É uma coluna só, sob a mesma RLS "own
     rows" — grava-se aqui, no ponto comum aos quatro caminhos de gravação
     (finishSavedRun). Não vai na analyticalSignature de propósito: mudar a
     hora não muda análise nenhuma, logo não custa uma reanálise. */
  const persistRunStartTime = async (run) => {
    if (!run?.id) return run;
    const value = normalizeStartTime(runStartTime);
    if (value === normalizeStartTime(run.start_time)) return run;
    const { error } = await sameAccount(supabase.from('runs').update({ start_time: value }).eq('id', run.id));
    if (error) throw error;
    return { ...run, start_time: value };
  };

  /* A classificação da prova (dorsal, escalão, posições, participantes) toma
     o caminho da hora, pela mesma razão: vive em runs.details e a
     analyze-run não a conhece. Só em competição; só o que mudou; e sem
     entrar na analyticalSignature — não muda análise nenhuma.

     O tempo oficial e a posição vão aqui também: o caminho por fotos (os
     prints do relógio) não os mandava à analyze-run e o que o atleta tinha
     escrito — ou aplicado do diploma — perdia-se (relatado 2026-09-13). No
     caminho manual já vão no pedido. Mas SÓ quando têm valor: em competição
     a analyze-run lê-os dos prints e devolve-os em details, e um `null`
     aqui apagava essa leitura (revisão pré-deploy 2026-09-13); apagar de
     propósito faz-se pelo caminho manual, onde o null vai no pedido. */
  const raceResultPatch = () => {
    const int = (v) => { const n = parseInt(String(v ?? '').trim(), 10); return Number.isFinite(n) && n > 0 ? n : null; };
    const officialSeconds = officialTime ? (parseDurationToSeconds(officialTime) || null) : null;
    return {
      ...(officialSeconds ? { official_time_seconds: officialSeconds } : {}),
      ...(int(position) ? { position: int(position) } : {}),
      bib_number: String(bibNumber || '').trim() || null,
      age_group: String(ageGroup || '').trim() || null,
      age_group_position: int(ageGroupPosition),
      gender_position: int(genderPosition),
      participants: int(participants),
      gun_time_seconds: int(gunTimeSeconds),
      official_splits: Array.isArray(officialSplits) && officialSplits.length ? officialSplits : null,
    };
  };
  const persistRaceResultDetails = async (run) => {
    if (!run?.id || runKind !== 'competicao') return run;
    const patch = raceResultPatch();
    const current = run.details || {};
    const changed = Object.entries(patch).some(([k, v]) => JSON.stringify(current[k] ?? null) !== JSON.stringify(v));
    if (!changed) return run;
    const details = { ...current };
    Object.entries(patch).forEach(([k, v]) => { if (v === null) delete details[k]; else details[k] = v; });
    const { error } = await sameAccount(supabase.from('runs').update({ details }).eq('id', run.id));
    if (error) throw error;
    return { ...run, details };
  };

  /* Envia o que é novo para o bucket e grava os caminhos na prova, junto
     com o status "concluida" — pelo módulo partilhado com a persiana do hub
     (utils/raceMemories.js), que é quem sabe dos nomes, do upsert e da
     limpeza do que deixou de ser referenciado. */
  const persistRaceMemories = () => persistRaceMemoriesShared({
    userId: profile?.id,
    raceId,
    current: (useAppStore.getState().raceEvents || []).find(e => e.id === raceId),
    diploma,
    medal,
    photos: racePhotos,
    extraPatch: { status: 'concluida' },
  });

  /* O dia da prova no plano (specs/plano-de-prova.md, "O plano tem de saber
     da prova"): o plano aceite tem nesse dia um item `corrida` com
     `training_type = 'prova'`, e é REGISTAR A PROVA que o conclui — o botão
     "Registar sessão" nem sequer aparece nesse dia, porque o registo que
     conta é este, em modo prova. Procura-se o item pela data DA PROVA (não
     pela do formulário: a corrida pode ter sido gravada noutro dia), e a
     data de conclusão é a do registo, como no caminho normal do plano.

     Falhar aqui não desfaz nada nem trava o fecho: a corrida e a prova já
     estão gravadas, e um item por marcar é muito menos mau do que perder o
     registo por causa dele. */
  const completeRacePlanItem = async () => {
    // Com prefill do plano, o caminho de sempre já marcou o item.
    if (!isRaceMode || !raceEvent?.date || completingPlanItemRef.current) return;
    const store = useAppStore.getState();
    const raceDate = String(raceEvent.date).slice(0, 10);
    const acceptedIds = new Set((store.coachPlans || []).filter(p => p.status === 'aceite').map(p => p.id));
    const item = (store.coachPlanItems || []).find(
      i => acceptedIds.has(i.plan_id) && i.status === 'pendente' && i.planned_date === raceDate && isRacePlanItem(i),
    );
    if (!item) return;
    try {
      await sameAccount(store.completePlanItem(item.id, { actualDate: runDate, runId: savedRaceRunRef.current?.id || null }));
    } catch (err) {
      console.warn('Item de prova do plano não marcado como concluído', err);
    }
  };

  /* Mesma ideia que completeRacePlanItem acima, para o dia normal (não é a
     prova): registar uma corrida "fria" — sem vir do botão "Registar sessão"
     de um item específico (pedido 2026-09-14) — também risca o treino de
     CORRIDA pendente desse dia, encontrado pela data em vez de pedido
     explicitamente. Só corrida: um treino de ginásio no mesmo dia fica na
     mesma pendente — tem de bater o TIPO, não só o dia, senão "Registar
     sessão" desaparecia sem o treino planeado ter sido feito. Nunca a prova
     (isRacePlanItem): essa conclui-se pelo registo da prova — em modo prova
     (completeRacePlanItem) ou pela "Prova fora da agenda" que bate com a
     prova agendada (completeRacePlanItemForDate). */
  const completeMatchingPlanItem = async (savedRun) => {
    if (completingPlanItemRef.current) return;
    const store = useAppStore.getState();
    /* Já ligada a um treino (ao ser gravada, antes do aviso das métricas em
       falta). Com a mesma data, está feito. Com a data corrigida depois
       disso (os prints eram de ontem), ou passando a prova, esse treino não
       foi feito por ela: volta a pendente, e a procura faz-se pelo dia novo
       — como se a ligação só se fizesse agora. Sem isto, o treino de hoje
       ficava riscado por uma corrida de ontem (revisão pré-deploy). */
    const linked = savedRun?.id && (store.coachPlanItems || []).find(i => i.completed_run_id === savedRun.id && !isRacePlanItem(i));
    /* Como prova (escolhida ou não), o treino ligado volta a pendente (revisão da ligação ao plano, 1b): o
       «Prosseguir» depois de mudar para «Prova» deixava-o concluído, porque saía aqui antes da regra. */
    const comoProva = isRaceMode || runKind === 'competicao';
    if (linked) {
      if (!comoProva && linked.actual_date === runDate) return;
      try {
        if (!comoProva && linked.planned_date === runDate) {
          await sameAccount(store.completePlanItem(linked.id, { actualDate: runDate, runId: savedRun.id }));
          return;
        }
        // Sem a ligação desfeita, a procura pelo dia novo punha a corrida em dois.
        if (!(await sameAccount(store.reopenPlanItem(linked.id)))) return;
      } catch (err) {
        console.warn('Item do plano não atualizado', err);
        return;
      }
    }
    /* Uma prova fora da agenda (sem prova escolhida) também não risca o treino do dia (achado pela prova ao acaso,
       semente 5197): concluía o longo com 'auto', como antes do 3e725994 com a prova escolhida. */
    if (isRaceMode || runKind === 'competicao') return;
    const acceptedIds = new Set((store.coachPlans || []).filter(p => p.status === 'aceite').map(p => p.id));
    /* Caminhada só risca a caminhada do plano, corrida só a corrida
       (runMatchesPlanItem, runKinds.ts — 2026-10-05): andar 5 km não é ter
       feito o contínuo de 8, e correr não é o que se pediu num dia de
       caminhada de recuperação. */
    const kindForMatch = { kind: runKind, training_type: runKind === 'treino' ? runTrainingType : null };
    const item = (useAppStore.getState().coachPlanItems || []).find(
      i => acceptedIds.has(i.plan_id) && i.status === 'pendente' && i.planned_date === runDate && i.kind === 'corrida' && !isRacePlanItem(i)
        && runMatchesPlanItem(kindForMatch, i),
    );
    if (!item) return;
    try {
      // Um treino livre que riscou o do dia (decisão 3): completion_source 'auto'.
      await sameAccount(store.completePlanItem(item.id, { actualDate: runDate, runId: savedRun?.id || null, source: 'auto', onlyIfFree: savedApartRef.current }));
    } catch (err) {
      console.warn('Item do plano não marcado como concluído', err);
    }
  };

  /* Ponto único chamado pelos três caminhos que podem criar uma corrida
     normal (manual, por foto, e o "Continuar assim mesmo" da persiana de
     métricas em falta — analyzeRunTask devolve-se cedo demais para chegar
     ao fim de si própria quando essa persiana aparece) — sem isto, registar
     por foto (o método por omissão quando não se vem do botão "Registar
     sessão") nunca fazia desaparecer o botão, só o registo manual. */
  const completePlanItemForRun = (savedRun) => {
    resolverLigacaoPendente();
    // Como prova, um treino ligado não se conclui (regra fechada): a ligação desfaz-se.
    if (runKind === 'competicao' && !isRaceMode) desligarTreinoDoPlano();
    return completingPlanItemRef.current
      // Escolhido ("Registar sessão" no Início ou "Usar o plano" no banner): 'plano'.
      ? useAppStore.getState().completePlanItem(completingPlanItemRef.current.id, { actualDate: runDate, runId: savedRun.id, source: 'plano', onlyIfFree: savedApartRef.current })
      : completeMatchingPlanItem(savedRun);
  };

  // A corrida está gravada: o item do plano não a pode impedir de fechar.
  const completePlanItemSafely = async (run) => {
    try {
      await completePlanItemForRun(run);
    } catch (err) {
      console.warn('Item do plano não marcado como concluído', err);
    }
  };

  const persistRaceLinkAndMemories = async () => {
    const store = useAppStore.getState();
    const linked = await linkRunToRace(savedRaceRunRef.current);
    savedRaceRunRef.current = linked;
    if (linked?.id) {
      store.setRuns(store.runs.map(r => (r.id === linked.id ? { ...r, ...linked } : r)));
    }
    await completeRacePlanItem();
    const patch = await sameAccount(persistRaceMemories());
    store.setRaceEvents(store.raceEvents.map(e => (e.id === raceId ? { ...e, ...patch } : e)));
  };

  /* A conquista que ESTA prova acabou de dar (specs/gamificacao-provas.md
     §1). Corre depois de a corrida estar gravada, ligada à prova e a prova
     concluída — por isso lê o store, que já tem as três coisas, em vez de
     recalcular com os dados do formulário. Havendo mais do que uma, mostra-se
     a primeira e conta-se o resto; a lista completa fica no hub, para onde o
     atleta vai a seguir. */
  const novaConquistaDaProva = () => {
    const store = useAppStore.getState();
    // A que se mostra é a mais rara: "Prova concluída" toda a prova dá — se
    // esta também deu o objetivo ou um recorde, é isso que vai à frente.
    /* "Acima do treino" entra antes de "Prova concluída" e depois de tudo o
       resto: é a menos rara das que dizem alguma coisa (basta 2% abaixo de
       uma extrapolação sobre treinos, que quase toda a prova bate). Fora da
       lista, o indexOf devolvia -1 e punha-a à frente de "objetivo batido" e
       do recorde pessoal — o contrário da regra (revisão pré-deploy). */
    const prioridade = ['objetivo_batido', 'recorde_pessoal', 'primeira_trail', 'sequencia', 'acima_do_treino', 'prova_concluida'];
    // As conquistas têm interruptor (v1 lite): desligadas, o fecho não mostra nenhuma.
    if (!isFeatureOn('badges')) return null;
    const novas = achievementsForRace({ raceEvents: store.raceEvents, runs: store.runs, profile, today: todayISO() }, raceId)
      .filter((a) => a.isNew)
      .sort((a, b) => prioridade.indexOf(a.key) - prioridade.indexOf(b.key));
    if (!novas.length) return null;
    const resto = novas.length - 1;
    return { ...novas[0], extra: resto > 0 ? `+${resto} conquista${resto > 1 ? 's' : ''}` : null };
  };

  /* Modo prova: a confirmação é a da prova (âmbar, troféu, o nome dela) e o
     destino é o HUB, não o Calendário — é lá que estão o tempo final ao lado
     do objetivo, o balanço da Carol e a galeria das memórias. */
  const finishRaceAndGoToHub = () => {
    savedLock.lock();
    const hadPendingNav = exit.hasPendingNav();
    // Ligada e com as memórias: a corrida deixa de estar "por fechar".
    forgetCreatedRun();
    // "Meia de Lisboa concluída · 1:53:42" — o nome dela e o tempo que conta.
    const finalSeconds = raceResultSeconds(savedRaceRunRef.current);
    // Gravado: o rascunho apaga-se JÁ, não só ao dispensar a confirmação —
    // se o Android matasse a app com ela à vista, o registo reabria cheio e
    // gravar outra vez duplicava-o (revisão pré-deploy de 5ce5f31).
    clearPersistedFormDraft(draftStorageKey);
    /* A análise ao guardar: na prova, os parabéns primeiro, com «Continuar», e a folha da análise a seguir, no
       ecrã da prova (regras 2 e 4). O título da folha é o do registo («Corrida registada»). */
    const raceRun = savedRaceRunRef.current;
    const raceLabel = savedRaceLabelRef.current || `${NomeReg} registada`;
    const analysis = !hadPendingNav && v2 && opensSavedAnalysis('run', raceRun, { editing: !!runIdToEdit, reanalyzed: /reanalisad/.test(raceLabel) });
    // Design v2: a confirmação diz também o que acontece a seguir.
    setConfirmation({
      label: `${raceEvent?.name || 'Prova'} concluída${finalSeconds ? ` · ${formatDuration(finalSeconds)}` : ''}${v2 ? `. ${RACE_NEXT_STEP_V2}` : ''}`,
      tone: 'race',
      achievement: novaConquistaDaProva(),
      done: () => {
        exit.close({ saved: true }); // gravada: a partir d'O plano, o hub da prova fica à vista
        if (!hadPendingNav) {
          setNavGuard(null);
          useAppStore.getState().setEditingRaceId(raceId);
          if (analysis) useAppStore.getState().setNewlyCreatedRecord({ type: 'run', record: raceRun, analysis: true, label: raceLabel });
        }
      },
    });
  };

  /* Fecho comum dos quatro caminhos de gravação (foto/IA e manual, criar e
     editar). Fora do modo prova nada muda. Em modo prova, a corrida JÁ está
     gravada quando isto corre: se a ligação ou as memórias falharem, não se
     desfaz nada — fica o aviso com "Tentar de novo" e o atleta não perde o
     registo por causa de uma foto. */
  /* Acertos do «Guardar e sair»: uma exceção depois de a trava fechar prendia-o («Tentar de novo» nada; o ✕ e os
     separadores sem aviso). Rebentou: a trava abre, e a corrida gravada volta a ser a deste ecrã (se o fecho já a
     tinha esquecido), para a nova tentativa a atualizar em vez de criar outra. A editar, atualiza a mesma. */
  const finishSavedRun = async (savedRun, label, missing = []) => {
    const manual = createdRunRef.current?.manual === true;
    try {
      await finishSavedRunSteps(savedRun, label, missing);
    } catch (err) {
      savedLock.unlock();
      if (!runIdToEdit && savedRun?.id && !createdRunRef.current) adoptCreatedRun(savedRun, { manual });
      throw err;
    }
  };
  const finishSavedRunSteps = async (savedRun, label, missing = []) => {
    /* Gravada: trava já, antes da hora e da classificação (useSavedLock). Em modo prova só no fim, porque uma
       ligação ou memórias que falhem ainda se repetem sobre esta corrida. */
    if (!isRaceMode) savedLock.lock();
    /* A hora é a primeira coisa a assentar, porque é comum aos quatro
       caminhos. Se falhar não se desfaz nada nem se bloqueia o fecho: é um
       campo opcional, e perder a corrida inteira por causa dele seria pior
       do que ficar sem a hora. */
    let run = savedRun;
    try {
      run = await persistRunStartTime(savedRun);
      if (run !== savedRun && run?.id) {
        const store = useAppStore.getState();
        store.setRuns(store.runs.map(r => (r.id === run.id ? { ...r, start_time: run.start_time } : r)));
      }
    } catch (err) {
      console.warn('Hora de início da corrida não gravada', err);
    }
    try {
      const withResult = await persistRaceResultDetails(run);
      if (withResult !== run && withResult?.id) {
        const store = useAppStore.getState();
        store.setRuns(store.runs.map(r => (r.id === withResult.id ? { ...r, details: withResult.details } : r)));
        run = withResult;
      }
    } catch (err) {
      // `run` fica como está: já leva a hora gravada no passo anterior.
      console.warn('Classificação da prova não gravada', err);
    }

    if (!isRaceMode) {
      // "Prova fora da agenda": kind='competicao' sem raceId escolhido —
      // a prova cria-se aqui, sozinha (ver autoCreateRaceForCompetition).
      // Só num registo novo (o «Tentar de novo» e o rascunho dele contam), ou numa edição que passou a competição.
      const disseAgoraQueEProva = !runIdToEdit || (!!kindAoAbrir && kindAoAbrir !== 'competicao');
      if (runKind === 'competicao' && !raceId && disseAgoraQueEProva) {
        run = await autoCreateRaceForCompetition(run);
        /* O race_id que ficou no servidor passa também à corrida do ecrã (lendo a lista de agora): sem ele, editar a
           corrida pelo Calendário criava outra prova concluída no mesmo dia e passava a corrida para ela. */
        if (run?.race_id) {
          const store = useAppStore.getState();
          store.setRuns((store.runs || []).map((r) => (r.id === run.id ? { ...r, race_id: run.race_id } : r)));
        }
      }
      finishCreateAndGoToCalendar(run, label, missing);
      return;
    }
    savedRaceRunRef.current = run;
    savedRaceLabelRef.current = label;
    try {
      await persistRaceLinkAndMemories();
    } catch (err) {
      console.error('Falha a ligar a corrida à prova ou a guardar as memórias', err);
      // A corrida está gravada; falta a ligação ou as memórias. Fica como a
      // corrida deste ecrã (e no rascunho): se o Android matar a app agora,
      // reabrir e gravar outra vez retoma ESTA, não cria uma segunda ligada
      // à mesma prova (revisão pré-deploy de 79c0bf9).
      // Gravada à mão, continua a sê-lo: o que ele escreveu ganha a um print junto depois.
      adoptCreatedRun(run, { manual: createdRunRef.current?.manual === true });
      // Uma recusa do bucket (tamanho, tipo) diz-se como é, sem «Tentar de novo» — como no
      // RaceMemoriesSheet: repetir com a mesma imagem dava o mesmo.
      setMemoriesFailed(err?.noRetry ? { text: err.message, final: true } : true);
      setIsSubmitting(false);
      return;
    }
    setMemoriesFailed(false);
    finishRaceAndGoToHub();
  };

  const retryRaceMemories = async () => {
    if (savingMemories || isSubmitting) return; // um guardar a correr já as está a subir
    setSavingMemories(true);
    try {
      await persistRaceLinkAndMemories();
      setMemoriesFailed(false);
      finishRaceAndGoToHub();
    } catch (err) {
      savedLock.unlock(); // o fecho rebentou depois de trancar: «Tentar de novo» volta
      console.error('Falha a guardar as memórias da prova (nova tentativa)', err);
      setMemoriesFailed(err?.noRetry ? { text: err.message, final: true } : true);
    } finally {
      setSavingMemories(false);
    }
  };

  // ----------------------------------
  // ANALISAR CORRIDA (IA — analyze-run)
  // ----------------------------------
  // Fotos são só para este caminho: o registo manual (handleSaveCorrida)
  // nunca teve anexos de foto, no vanilla nem aqui — evita duas rotas a
  // gravar a mesma corrida de formas diferentes (uma comprimida e analisada
  // pela IA, outra crua e sem análise nenhuma).
  const handleAnalyzeRun = async () => {
    if (!runPhotos.length || analyzingRun || savingRef.current) return;

    if (!runName.trim()) {
      failValidation(`Preenche o nome da ${nomeReg}.`);
      return;
    }
    if (dateBlock()) {
      failValidation(dateBlock());
      return;
    }
    /* Com os prints lidos, a distância e o tempo que a leitura não trouxe, ou que se apagaram em «Confirma os números»,
       faltam como à mão (21.ª crítica, P1): «Guardar corrida» gravava sem eles e só depois avisava. A mesma guarda
       (missingCoreV2), com o erro e o foco no campo. Só com a leitura dos prints de agora feita: com ela falhada,
       a Carol lê-os ao guardar. A editar, pede-se só o que a corrida já tinha (missingCoreV2). */
    const leuOsPrints = !!readState && readState.count === runPhotos.length;
    const coreMissing = v2 && leuOsPrints ? missingCoreV2() : null;
    if (coreMissing) {
      failValidation(coreMissing);
      return;
    }
    if (runKind === 'treino' && !runTrainingType) {
      failValidation('Escolhe o tipo de treino.');
      return;
    }
    if (runKind === 'competicao' && !completedRaceType) {
      failValidation('Escolhe a disciplina.');
      return;
    }
    // O tempo oficial é o resultado da prova — sem ele não há o que comparar
    // com o objetivo no hub, e o registo do dia fica pela metade.
    if (isRaceMode && !parseDurationToSeconds(officialTime)) {
      failValidation('Indica o tempo oficial da prova.');
      return;
    }
    if (raceTimeBlock()) {
      showTimeProblems();
      failValidation(raceTimeBlock());
      return;
    }

    setErrorMsg('');
    tirarAvisos();
    analysis.run(analyzeRunTask);
  };

  // Põe a corrida no store, ou substitui-a se já lá estiver (pelo id): a
  // corrida criada entra logo que é gravada, e volta a entrar reanalisada.
  const upsertRunInStore = (run) => {
    const store = useAppStore.getState();
    const exists = store.runs.some((r) => r.id === run.id);
    store.setRuns(exists ? store.runs.map((r) => (r.id === run.id ? run : r)) : [...store.runs, run]);
  };

  /* Esta corrida, já gravada, passa a ser a deste ecrã: os prints que foram
     com ela passam a ser dela ({ path }, como a editar) e ela vai para o
     rascunho (createdRun). Tudo o que se fizer a seguir é sobre ela — mais
     prints, "Manual", ou reabrir depois de o Android matar a app. */
  const adoptCreatedRun = (run, { manual = false } = {}) => {
    const paths = run.photo_paths || [];
    // Os prints novos (ainda em base64) são os últimos de photo_paths: a
    // analyze-run grava [...os que ficaram, ...os novos]. Casar por índice
    // com o formulário inteiro dava a um print novo o caminho de um antigo,
    // quando os antigos não estão à vista (revisão pré-deploy de 6e92d67).
    const fresh = runPhotos.filter((p) => p.base64);
    // Só se os novos foram mesmo enviados com ela: gravar em manual com
    // run_id não mexe em photo_paths, e aí a cauda são prints antigos, já à
    // vista (revisão pré-deploy de d3988d2) — os novos ficam por enviar.
    const known = new Set(runPhotos.filter((p) => p.path).map((p) => p.path));
    const tail = paths.length >= fresh.length ? paths.slice(paths.length - fresh.length) : [];
    const freshPaths = tail.every((p) => !known.has(p)) ? tail : [];
    setRunPhotos((prev) => prev.map((p) => {
      const i = fresh.indexOf(p);
      return i >= 0 && freshPaths[i] ? { dataUrl: p.dataUrl, path: freshPaths[i] } : p;
    }));
    // À vista estão todos os prints da corrida? Senão, a reanálise mantém
    // os que faltam (photosShown falso) em vez de os deitar fora.
    const shown = new Set([...runPhotos.filter((p) => p.path).map((p) => p.path), ...freshPaths]);
    // `manual`: gravada pelos campos. O que lá está é dele, e ganha à leitura de um print junto depois.
    createdRunRef.current = { run, photosShown: paths.every((p) => shown.has(p)), manual };
    // Gravados, os alvos do plano por mexer passam a ser valores dele: sem isto iam como vazios (typed)
    // e a leitura de um print apagava-os (revisão de 2026-12-13; PRD: o que foi escrito ganha).
    setOrigens(alvosParaEscritos(origensRef.current));
    setPendingCreatedRun(run);
  };

  /* O rascunho com a corrida gravada à mão, escrito na hora: o hook grava com espera, e só o que foi
     mexido. As métricas do formulário são as que acabaram de ir para o servidor. */
  const writeCreatedRunDraft = (run) => {
    try {
      localStorage.setItem(draftStorageKey, JSON.stringify({
        ...runDraft, origens: alvosParaEscritos(origensRef.current), createdRun: run, createdManual: true, createdFormSig: formMetricsSignature(), savedAt: Date.now(),
      }));
    } catch { /* sem storage: fica o que a próxima gravação do rascunho puser */ }
  };

  /* A corrida deixa de estar "por fechar": sai do ref, do estado e do
     rascunho JÁ. O rascunho grava com espera e só se apaga ao fechar o ecrã
     (depois da confirmação); se a app morresse entretanto, o próximo registo
     novo reabria sobre esta corrida e podia gravar-lhe por cima (revisão
     pré-deploy de 7afdb01). */
  const forgetCreatedRun = () => {
    createdRunRef.current = null;
    setPendingCreatedRun(null);
    try {
      const raw = localStorage.getItem(draftStorageKey);
      const draft = raw ? JSON.parse(raw) : null;
      if (draft?.createdRun) {
        delete draft.createdRun;
        localStorage.setItem(draftStorageKey, JSON.stringify(draft));
      }
    } catch { /* sem storage: fica o que a próxima gravação do rascunho puser */ }
  };

  // O fecho da corrida criada pela análise por foto (logo, ou depois do
  // aviso das métricas em falta).
  const finishCreatedRun = async (run, missing = []) => {
    if (savingRef.current) return;
    savingRef.current = true;
    tirarAvisos();
    setFinishing(true);
    try {
      upsertRunInStore(run);
      await completePlanItemSafely(run);
      // Só se esquece no fim (finishCreateAndGoToCalendar, finishRaceAndGoToHub): esquecida antes de
      // a rede responder, outro toque gravava uma segunda corrida.
      await finishSavedRun(run, `${NomeReg} registada`, missing);
    } finally {
      savingRef.current = false;
      setFinishing(false);
    }
  };

  /* O formulário ainda diz o mesmo que a corrida gravada, no que não vem da
     imagem (nome, data, RPE, notas, sapatilhas, tipo)? Se o atleta mudou
     alguma coisa depois do aviso, a corrida não pode fechar como estava —
     essas mudanças perdiam-se sem aviso. */
  /* O que não mexe na análise (nome, sapatilhas) — update direto, como a
     editar. A data vai junto no payload mas, desde 2026-09-28, mudá-la pede
     reanálise (analysisMatchesRun): a Carol compara com o plano e com as
     outras atividades DESSE dia. `fallback`: o que já estava gravado, se o campo ficou
     vazio (o "Prosseguir" não passa pelas validações do "Analisar", e a
     analyze-run ignorava um nome vazio ou uma data inválida). */
  const plainFieldsPayload = (fallback = {}) => ({
    date: runDate || fallback.date,
    name: runName.trim() || fallback.name,
    shoe_id: shoeId,
  });

  // Um campo que a corrida não traz (undefined) não se compara: não há
  // nada a dizer que mudou. O servidor devolve a linha inteira.
  const sameAsRun = (fromRun, norm, fromForm) => fromRun === undefined || norm(fromRun) === fromForm;
  const trimmed = (v) => (v || '').trim();
  // O que mexe na análise (RPE, notas, tipo, data) — mudar isto pede reanálise.
  const analysisMatchesRun = (run) => (
    sameAsRun(run.date, (v) => v, runDate)
    && sameAsRun(run.effort_rpe, (v) => Number(v || 0), Number(runEffortRpe || 0))
    && sameAsRun(run.notes, trimmed, runNotes.trim())
    && sameAsRun(run.kind, (v) => v, runKind)
    && (runKind !== 'treino' || sameAsRun(run.training_type, (v) => v ?? null, runTrainingType))
    && (runKind !== 'competicao' || sameAsRun(run.details?.race_type, (v) => v ?? null, completedRaceType))
  );
  const formMatchesRun = (run) => (
    analysisMatchesRun(run)
    && sameAsRun(run.name, trimmed, runName.trim())
    && sameAsRun(run.shoe_id, (v) => v ?? null, shoeId ?? null)
  );

  /* Os prints novos depois de a corrida já estar gravada: reanálise dela,
     com os prints que já lá estavam e ainda estão no formulário (keep_paths)
     e os que se juntaram (images). O que não vem da imagem vai junto, como
     na edição (reanalysisBody). Sem mudanças nos prints, fecha-se como está. */
  const reanalyzeCreatedRunTask = async (created) => {
    const runPaths = created.run.photo_paths || [];
    const keep = created.photosShown ? runPhotos.filter((p) => p.path).map((p) => p.path) : runPaths;
    const fresh = runPhotos.filter((p) => p.base64);
    const samePhotos = !fresh.length && keep.length === runPaths.length && keep.every((p) => runPaths.includes(p));
    if (samePhotos && formMatchesRun(created.run)) {
      await finishCreatedRun(created.run);
      return;
    }
    // Só o nome ou as sapatilhas mudaram: não mexem na análise —
    // update direto, sem voltar a ler os prints (como a editar, PRD 3.2).
    if (samePhotos && analysisMatchesRun(created.run)) {
      const payload = plainFieldsPayload(created.run);
      const { error } = await sameAccount(supabase.from('runs').update(payload).eq('id', created.run.id));
      if (error) throw new Error(error.message || 'Falha a guardar a corrida.');
      await finishCreatedRun({ ...created.run, ...payload });
      return;
    }
    const typed = created.manual ? typedFormFields() : editedTypedSinceCreated();
    const editRes = await sameAccount(invokeEdgeFunctionWithTimeout('analyze-run', {
      body: {
        run_id: created.run.id,
        keep_paths: keep,
        images: fresh.map((p) => p.base64),
        mime_type: 'image/jpeg',
        kind: runKind,
        training_type: runKind === 'treino' ? runTrainingType : null,
        race_type: runKind === 'competicao' ? completedRaceType : null,
        date: runDate,
        name: runName.trim(),
        effort_rpe: runEffortRpe || null,
        shoe_id: shoeId,
        notes: runNotes.trim() ? runNotes.trim() : null,
        // O que ele escreveu depois do aviso ganha à releitura dos prints.
        ...(typed ? { typed } : {}),
      },
    }, ANALYZE_TIMEOUT_MS));
    const { data, error } = editRes;
    if (error) throw saveError(editRes);
    if (data?.error) throw saveRefusal(data.error);
    applyExtractedRun(data.run);
    // Não se volta a insistir nas métricas: o atleta já juntou o que tinha.
    await finishCreatedRun(data.run);
  };

  // A tarefa, separada das validações e do gesto: é ela que o "Tentar de
  // novo" repete, com os mesmos prints e os mesmos campos.
  const analyzeRunTask = async () => {
    if (createdRunRef.current) {
      await reanalyzeCreatedRunTask(createdRunRef.current);
      return;
    }
    {
      /* O que o atleta escreveu vai junto e ganha à leitura (typed); com os
         prints já lidos e os mesmos, não se voltam a ler (reviewed) e segue o
         que só eles sabem (read_details). */
      const typed = typedFormFields();
      const hasTyped = Object.values(typed).some((v) => v !== null && !(Array.isArray(v) && v.length === 0));
      const reviewed = hasTyped && readState?.count === runPhotos.length;
      const saveRes = await sameAccount(saveNewRecord('analyze-run', {
        body: {
          client_request_id: requestId.get(),
          images: runPhotos.map(p => p.base64),
          mime_type: 'image/jpeg',
          date: runDate,
          kind: runKind,
          name: runName.trim(),
          name_is_auto: false,
          effort_rpe: runEffortRpe || null,
          notes: runNotes.trim() ? runNotes.trim() : null,
          training_type: runKind === 'treino' ? runTrainingType : null,
          race_type: runKind === 'competicao' ? completedRaceType : null,
          shoe_id: shoeId,
          ...(hasTyped ? { typed } : {}),
          ...(reviewed ? { reviewed: true, read_details: readState.details || null } : {}),
          ...(runPhotos.length ? questionsPayload(printQuestions, printAnswers) : {}),
        },
      }, ANALYZE_TIMEOUT_MS));
      const { data, error } = saveRes;
      if (error) throw saveError(saveRes);
      if (data?.error) throw saveRefusal(data.error);

      const createdRun = data.run;
      savedApartRef.current = !!saveRes.apart;
      // Gravada: a próxima gravação é sobre ela (run_id); um registo novo terá outro id.
      requestId.renew();
      const extractedDetails = applyExtractedRun(createdRun);

      const missing = detectMissingRunMetrics(extractedDetails, createdRun.distance_km, createdRun.duration_seconds, isWalk(createdRun));
      /* Design v2 (21.ª crítica, n.º 5, decisão do Rui): por print, como à mão, a análise abre logo a seguir a guardar,
         e «Juntar mais dados» vai na folha dela (finishCreateAndGoToCalendar). A folha «Métricas em falta» fica só
         para a corrida que voltou sem a distância ou sem o tempo. */
      const semNucleo = missing.includes('distance_km') || missing.includes('duration_seconds');
      if (v2 && missing.length > 0 && !semNucleo) {
        adoptCreatedRun(createdRun);
        await finishCreatedRun(createdRun, missing);
        return;
      }
      if (missing.length > 0 && !userBypassedMissingSheet) {
        // A corrida JÁ está gravada: entra já no store (sair daqui não a
        // esconde até recarregar), e fica como a corrida deste ecrã.
        adoptCreatedRun(createdRun);
        upsertRunInStore(createdRun);
        /* E o treino do plano desse dia risca-se já, não só no fecho: sair
           no aviso (ou depois de uma reanálise falhada) deixava-o
           "pendente" com a corrida gravada — o 24/09 do balanço de
           2026-09-28, que o plano e o Início davam por fazer. A prova
           fecha o item dela no fim, com a prova (completeRacePlanItem). */
        if (!isRaceMode) {
          await completePlanItemSafely(createdRun);
        }
        sheetFromRef.current = 'photo';
        setMissingKeysList(missing);
        setShowMissingMetricsSheet(true);
        return;
      }

      // Fica como a corrida deste ecrã (e no rascunho) até fechar, como na gravação à mão.
      adoptCreatedRun(createdRun);
      await finishCreatedRun(createdRun);
    }
  };

  // Pré-preenche o formulário com o que a analyze-run leu (a criar ou a
  // reanalisar), para o atleta rever ou editar depois. Devolve os details.
  const applyExtractedRun = (createdRun) => {
    {
      const extractedDetails = createdRun.details || {};

      // Pré-preencher campos manuais para o caso de o atleta querer rever ou editar depois
      if (createdRun.distance_km) setRunDistance(createdRun.distance_km);
      if (createdRun.duration_seconds) setRunDuration(formatDuration(createdRun.duration_seconds));
      if (createdRun.effort_rpe) setRunEffortRpe(createdRun.effort_rpe);
      if (createdRun.notes) setRunNotes(createdRun.notes);
      if (createdRun.name) setRunName(createdRun.name);

      // Em competição a analyze-run lê o tempo oficial e a posição dos prints
      // (quando lá estão): ficam no formulário como os outros, para rever.
      if (extractedDetails.official_time_seconds && !officialTime) setOfficialTime(formatDuration(extractedDetails.official_time_seconds));
      if (extractedDetails.position && !position) setPosition(String(extractedDetails.position));
      if (extractedDetails.elevation_gain_m) setElevationGain(extractedDetails.elevation_gain_m);
      if (extractedDetails.cadence_spm) setCadence(extractedDetails.cadence_spm);
      if (extractedDetails.max_cadence_spm) setMaxCadence(extractedDetails.max_cadence_spm);
      if (extractedDetails.calories_kcal) setCalories(extractedDetails.calories_kcal);
      if (extractedDetails.vo2_max) setVo2Max(extractedDetails.vo2_max);
      if (extractedDetails.avg_heart_rate_bpm) setAvgHeartRate(extractedDetails.avg_heart_rate_bpm);
      if (extractedDetails.max_heart_rate_bpm) setMaxHeartRate(extractedDetails.max_heart_rate_bpm);
      if (extractedDetails.sweat_loss_ml) setSweatLossMl(extractedDetails.sweat_loss_ml);
      if (extractedDetails.total_steps) setTotalSteps(extractedDetails.total_steps);
      if (extractedDetails.max_pace_seconds_per_km) setMaxPace(formatPace(extractedDetails.max_pace_seconds_per_km));
      if (extractedDetails.elevation_loss_m) setElevationLoss(extractedDetails.elevation_loss_m);
      if (extractedDetails.aerobic_threshold_bpm) setAerobicThreshold(extractedDetails.aerobic_threshold_bpm);
      if (extractedDetails.anaerobic_threshold_bpm) setAnaerobicThreshold(extractedDetails.anaerobic_threshold_bpm);
      if (extractedDetails.hr_recovery_bpm) setHrRecovery(extractedDetails.hr_recovery_bpm);
      if (extractedDetails.ground_contact_time_ms) setGroundContactTime(extractedDetails.ground_contact_time_ms);
      if (extractedDetails.flight_time_ms) setFlightTime(extractedDetails.flight_time_ms);
      if (extractedDetails.vertical_oscillation_cm) setVerticalOscillation(extractedDetails.vertical_oscillation_cm);
      if (extractedDetails.asymmetry_pct) setAsymmetryPct(extractedDetails.asymmetry_pct);
      if (extractedDetails.leg_stiffness_kn_m) setLegStiffness(extractedDetails.leg_stiffness_kn_m);
      if (extractedDetails.warmup_minutes) setWarmupMinutes(extractedDetails.warmup_minutes);
      if (extractedDetails.recovery_seconds) setRecoverySeconds(extractedDetails.recovery_seconds);

      if (extractedDetails.splits) {
        const lidas = extractedDetails.splits.map(splitToForm);
        parciaisLidasRef.current = parciaisAssinatura(lidas);
        setSplits(lidas);
      }
      if (extractedDetails.hr_zones) {
        const lidas = extractedDetails.hr_zones.map(z => ({
          zone: z.zone || '',
          minutes: z.minutes || ''
        }));
        zonasLidasRef.current = zonasAssinatura(lidas);
        setHrZones(lidas);
      }

      setRunSourceApp(extractedDetails.source_app || null);
      return extractedDetails;
    }
  };

  // Callback ao decidir prosseguir no Bottom Sheet sem adicionar mais métricas
  const handleProceedAnyway = async () => {
    if (savingRef.current) return;
    setShowMissingMetricsSheet(false);
    // Vindo da folha da análise, a corrida já está gravada: sem nada mexido, fecha.
    if (maisDadosRef.current && !isFormDirty) { exit.close({ saved: true }); return; }
    setUserBypassedMissingSheet(true);
    // Vindo do formulário (o aviso também aparece aí), o que o atleta
    // escreveu grava-se — em cima da corrida já criada, se a houver.
    if (pendingCreatedRun && sheetFromRef.current === 'photo') {
      const run = createdRunRef.current?.run || pendingCreatedRun;
      // Os campos estão à vista (formulário único): o que ele escreveu nas
      // métricas depois do aviso grava-se pelo formulário, sem voltar a
      // perguntar o que falta.
      if (createdRunRef.current && metricsEditedSinceCreated()) {
        handleSaveCorrida(true);
        return;
      }
      // Mudou o nome, a data, o RPE, as notas, as sapatilhas ou o tipo
      // depois do aviso: vai numa reanálise, que os grava (e não volta a
      // mostrar o aviso). Fechar como estava perdia-os sem aviso.
      if (createdRunRef.current && !formMatchesRun(run)) {
        tirarAvisos();
        analysis.run(analyzeRunTask);
        return;
      }
      await fecharCriadaComErro(run);
    } else {
      handleSaveCorrida(true, pendingForceReanalyze);
    }
  };
  /* O fecho da corrida já criada fora da análise (o «Prosseguir sem estas métricas», o guardar sem nada de novo):
     se rebentar, diz-se o erro de sempre, com «Tentar de novo» (revisão do print trocado, 3). Ficava calado. */
  const fecharCriadaComErro = async (run) => {
    try {
      await finishCreatedRun(run);
    } catch (err) {
      console.error(err);
      reportSaveFailure('run', err, { step: 'finish' });
      const message = saveFailureMessage(err, 'Não consegui guardar a corrida agora. Tenta de novo. Não fica repetida.');
      setErrorMsg(message);
      setFailedSave(isNoRetryError(err) ? null : { message, retry: () => fecharCriadaComErro(run) });
    }
  };

  // ----------------------------------
  // SAVE CORRIDA (Runs Table) — registo manual
  // ----------------------------------
  // A criar uma corrida nova, passa pelo mesmo Coach que o caminho de fotos
  // — modo "manual" da analyze-run: sem imagens, gera só o comentário a
  // partir dos números que o próprio formulário já tem. A editar uma
  // corrida existente mantém-se o update direto (sem reanálise — essa é a
  // ação dedicada "Reanalisar" no cartão da corrida).
  /* «Tentar de novo» envia sempre o formulário de agora (20.ª crítica, P1 5a): a função guardada na falha
     ficava presa ao formulário desse momento, e uma escolha por botão ou uma remoção depois dela perdia-se. */
  const latestSaveRef = useRef({});
  const handleSaveCorrida = async (forceBypassMissing = false, forceReanalyze = false) => {
    if (savedLock.isLocked()) return; // gravado: nenhum guardar volta a enviar (useSavedLock)
    if (savingMemories) return; // as memórias a subir pelo «Tentar de novo»: não as sobe outra vez
    const isBypass = forceBypassMissing === true;
    const isForceReanalyze = forceReanalyze === true;
    if (savingRef.current) return;
    /* Revisão da 20.ª, ponto 1: guardar a meio da leitura do diploma perdia-a (o tempo oficial ficava de
       fora). Espera por ela, em «A guardar…», e guarda com os campos já preenchidos por ela. */
    if (diplomaPromiseRef.current || memoryPicksRef.current.size) {
      savingRef.current = true;
      tirarAvisos();
      setIsSubmitting(true);
      // Também a compressão do diploma, da medalha e das fotografias (revisão do bloco A, 3).
      await Promise.all([diplomaPromiseRef.current, ...memoryPicksRef.current].filter(Boolean).map((x) => x.catch(() => {})));
      // Um render para os campos da leitura chegarem ao guardar de agora.
      await new Promise((r) => setTimeout(r, 0));
      await new Promise((r) => setTimeout(r, 0));
      savingRef.current = false;
      setIsSubmitting(false);
      return latestSaveRef.current.handleSaveCorrida(forceBypassMissing, forceReanalyze);
    }

    if (!runName.trim()) {
      failValidation(`Preenche o nome da ${nomeReg}.`);
      return;
    }
    if (dateBlock()) {
      failValidation(dateBlock());
      return;
    }
    /* Design v2 (2.ª crítica, 2026-11-25): uma corrida sem distância nem tempo não se grava, nem
       pelo «Prosseguir» da folha das métricas. A mensagem diz o que falta. */
    const coreMissing = v2 ? missingCoreV2() : null;
    if (coreMissing) {
      failValidation(coreMissing);
      return;
    }
    if (runKind === 'treino' && !runTrainingType) {
      failValidation('Escolhe o tipo de treino.');
      return;
    }
    if (runKind === 'competicao' && !completedRaceType) {
      failValidation('Escolhe a disciplina.');
      return;
    }
    if (isRaceMode && !parseDurationToSeconds(officialTime)) {
      failValidation('Indica o tempo oficial da prova.');
      return;
    }
    if (raceTimeBlock()) {
      showTimeProblems();
      failValidation(raceTimeBlock());
      return;
    }

    const { details } = buildDetailsFromForm();

    // Update vs. Reanalisar?
    // Se a "assinatura analítica" mudou, é preciso reanalisar no Coach.
    let signatureChanged = false;
    if (runIdToEdit && originalSnapshot !== null) {
      const newSig = analyticalSignature({
        date: runDate,
        kind: runKind,
        trainingType: runKind === 'treino' ? runTrainingType : null,
        distance: runDistance,
        duration: parseDurationToSeconds(runDuration),
        rpe: runEffortRpe,
        notes: runNotes.trim() ? runNotes.trim() : null,
        details,
      });
      signatureChanged = originalSnapshot !== newSig || isForceReanalyze || photosChanged;
    }

    const missing = detectMissingRunMetrics(details, runDistance, runDuration, isWalkSelected);
    /* Guardar grava, não pergunta (8.ª crítica, 2026-12-12): as métricas em falta oferecem-se na
       confirmação, com «Juntar mais dados». Sem a distância e o tempo não há corrida: no v2 trava o
       missingCoreV2 (acima), na v1 a folha. */
    const coreGone = missing.some((k) => k === 'distance_km' || k === 'duration_seconds');
    const shouldNag = !v2 && coreGone && !userBypassedMissingSheet && !isBypass && !photosChanged && (!runIdToEdit || signatureChanged);

    if (shouldNag) {
      sheetFromRef.current = 'form';
      setPendingForceReanalyze(isForceReanalyze);
      setMissingKeysList(missing);
      setShowMissingMetricsSheet(true);
      return;
    }

    savingRef.current = true;
    tirarAvisos();
    setIsSubmitting(true);
    setErrorMsg('');

    try {
      const distVal = parseFloat(runDistance);
      const durSecs = parseDurationToSeconds(runDuration);

      const parsedSplits = splitsFromForm(splits);

      const parsedHrZones = hrZones
        .map(z => ({ zone: parseInt(z.zone) || null, minutes: parseFloat(z.minutes) || null }))
        .filter(z => z.zone && z.minutes);

      let newlySavedRun = null;
      // Editar: dois caminhos. Se os dados analíticos mudaram (distância,
      // duração, RPE, tipo ou métricas), passa pelo Coach e regenera a
      // análise; se só mudou a data ou o nome, é update direto sem custo
      // de API. Mesmo padrão da Nutrição/Ginásio/Corpo (PRD 3.2).
      if (runIdToEdit) {
        if (signatureChanged) {
          setSavingWithCarol(photosChanged && runPhotos.length > 0 ? 'foto' : 'manual');
          const editRes = await sameAccount(invokeEdgeFunctionWithTimeout('analyze-run', {
            body: photosChanged && runPhotos.length > 0 ? reanalysisBody() : {
              mode: 'manual',
              run_id: runIdToEdit,
              // Todos os prints retirados: o servidor larga o que só eles sabiam e a app não mostra (a temperatura).
              ...(photosChanged && runPhotos.length === 0 && originalPhotoPathsRef.current.length ? { keep_paths: [] } : {}),
              date: runDate,
              kind: runKind,
              name: runName.trim(),
              effort_rpe: runEffortRpe || null,
              notes: runNotes.trim() ? runNotes.trim() : null,
              training_type: runKind === 'treino' ? runTrainingType : null,
              race_type: runKind === 'competicao' ? completedRaceType : null,
              shoe_id: shoeId,
              distance_km: !isNaN(distVal) ? distVal : null,
              duration_seconds: durSecs,
              elevation_gain_m: parseInt(elevationGain) || null,
              cadence_spm: parseInt(cadence) || null,
              max_cadence_spm: parseInt(maxCadence) || null,
              calories_kcal: parseInt(calories) || null,
              vo2_max: parseFloat(vo2Max) || null,
              avg_heart_rate_bpm: parseInt(avgHeartRate) || null,
              max_heart_rate_bpm: parseInt(maxHeartRate) || null,
              hr_zones: parsedHrZones.length ? parsedHrZones : null,
              warmup_minutes: warmupMinutes ? parseInt(warmupMinutes) : null,
              recovery_seconds: recoverySeconds ? parseInt(recoverySeconds) : null,
              splits: parsedSplits.length ? parsedSplits : null,
              official_time_seconds: officialTime ? parseDurationToSeconds(officialTime) : null,
              position: position ? parseInt(position) : null,
              sweat_loss_ml: parseInt(sweatLossMl) || null,
              total_steps: parseInt(totalSteps) || null,
              max_pace_seconds_per_km: parsePaceToSeconds(maxPace) || null,
              elevation_loss_m: parseInt(elevationLoss) || null,
              aerobic_threshold_bpm: parseInt(aerobicThreshold) || null,
              anaerobic_threshold_bpm: parseInt(anaerobicThreshold) || null,
              hr_recovery_bpm: parseInt(hrRecovery) || null,
              ground_contact_time_ms: parseInt(groundContactTime) || null,
              flight_time_ms: parseInt(flightTime) || null,
              vertical_oscillation_cm: parseFloat(verticalOscillation) || null,
              asymmetry_pct: parseFloat(asymmetryPct) || null,
              leg_stiffness_kn_m: parseFloat(legStiffness) || null,
            },
          }, ANALYZE_TIMEOUT_MS));
          const { data, error } = editRes;
          if (error) throw saveError(editRes);
          const updatedRun = data.run;
          if (photosChanged && runPhotos.length === 0 && originalPhotoPathsRef.current.length) {
            // Todos os prints removidos: a corrida fica sem imagens (os
            // ficheiros saem do bucket se a política deixar; senão ficam
            // órfãos, sem efeito na app).
            try {
              const { error: photosError } = await sameAccount(supabase.from('runs').update({ photo_paths: [] }).eq('id', runIdToEdit));
              if (photosError) throw photosError;
              updatedRun.photo_paths = [];
              await sameAccount(supabase.storage.from('run-photos').remove(originalPhotoPathsRef.current));
            } catch (err) {
              console.warn('Prints não removidos da corrida', err);
            }
          }
          /* A lista de agora, não a do desenho (21.ª crítica, n.º 4): a resposta chega depois e repunha a antiga. */
          setRuns((useAppStore.getState().runs || []).map(r => (r.id === runIdToEdit ? updatedRun : r)));
          useAppStore.getState().clearDismissedIntervention(runIdToEdit);
          // A Carol falhou e veio a análise de antes: não houve reanálise (revisão da análise ao guardar, 5).
          await finishSavedRun(updatedRun, reanalisou('run', runs.find(r => r.id === runIdToEdit), updatedRun) ? `${NomeReg} reanalisada pela Carol` : `${NomeReg} atualizada`);
        } else {
          const payload = plainFieldsPayload(runs.find(r => r.id === runIdToEdit));
          const { error } = await sameAccount(supabase.from('runs').update(payload).eq('id', runIdToEdit));
          if (error) throw error;
          const currentRun = runs.find(r => r.id === runIdToEdit);
          const updatedRun = currentRun ? { ...currentRun, ...payload } : payload;
          setRuns((useAppStore.getState().runs || []).map(r => r.id === runIdToEdit ? { ...r, ...payload } : r));
          await finishSavedRun(updatedRun, `${NomeReg} atualizada`);
        }
        return;
      }

      // Se a análise por foto já gravou esta corrida (aviso das métricas em
      // falta → "Preencher à mão", ou "Escrever" depois de uma falha), o
      // manual atualiza-a em vez de criar uma segunda.
      const created = createdRunRef.current;
      setSavingWithCarol('manual');
      const saveRes = await sameAccount(saveNewRecord('analyze-run', {
        body: {
          ...(created ? {} : { client_request_id: requestId.get() }),
          mode: 'manual',
          ...(created ? { run_id: created.run.id } : {}),
          date: runDate,
          kind: runKind,
          name: runName.trim(),
          effort_rpe: runEffortRpe || null,
          notes: runNotes.trim() ? runNotes.trim() : null,
          training_type: runKind === 'treino' ? runTrainingType : null,
          race_type: runKind === 'competicao' ? completedRaceType : null,
          shoe_id: shoeId,
          distance_km: !isNaN(distVal) ? distVal : null,
          duration_seconds: durSecs,
          elevation_gain_m: parseInt(elevationGain) || null,
          cadence_spm: parseInt(cadence) || null,
          max_cadence_spm: parseInt(maxCadence) || null,
          calories_kcal: parseInt(calories) || null,
          vo2_max: parseFloat(vo2Max) || null,
          avg_heart_rate_bpm: parseInt(avgHeartRate) || null,
          max_heart_rate_bpm: parseInt(maxHeartRate) || null,
          hr_zones: parsedHrZones.length ? parsedHrZones : null,
          warmup_minutes: warmupMinutes ? parseInt(warmupMinutes) : null,
          recovery_seconds: recoverySeconds ? parseInt(recoverySeconds) : null,
          splits: parsedSplits.length ? parsedSplits : null,
          official_time_seconds: officialTime ? parseDurationToSeconds(officialTime) : null,
          position: position ? parseInt(position) : null,
          sweat_loss_ml: parseInt(sweatLossMl) || null,
          total_steps: parseInt(totalSteps) || null,
          max_pace_seconds_per_km: parsePaceToSeconds(maxPace) || null,
          elevation_loss_m: parseInt(elevationLoss) || null,
          aerobic_threshold_bpm: parseInt(aerobicThreshold) || null,
          anaerobic_threshold_bpm: parseInt(anaerobicThreshold) || null,
          hr_recovery_bpm: parseInt(hrRecovery) || null,
          ground_contact_time_ms: parseInt(groundContactTime) || null,
          flight_time_ms: parseInt(flightTime) || null,
          vertical_oscillation_cm: parseFloat(verticalOscillation) || null,
          asymmetry_pct: parseFloat(asymmetryPct) || null,
          leg_stiffness_kn_m: parseFloat(legStiffness) || null,
        },
      }, ANALYZE_TIMEOUT_MS));
      const { data, error } = saveRes;
      if (error) throw saveError(saveRes);
      if (data?.error) throw saveRefusal(data.error);

      newlySavedRun = data.run;
      savedApartRef.current = !!saveRes.apart;
      if (!created) requestId.renew();
      /* Gravada: passa a ser a corrida deste ecrã, e vai JÁ para o rascunho. Se a app fechar antes de
         o resto responder, reabrir retoma esta em vez de gravar outra. Esquece-se no fim
         (finishCreateAndGoToCalendar, finishRaceAndGoToHub), como no finishCreatedRun. */
      adoptCreatedRun(newlySavedRun, { manual: true });
      writeCreatedRunDraft(newlySavedRun);
      upsertRunInStore(newlySavedRun);

      // Se esta corrida vem do plano (ou bate com um treino de corrida
      // pendente nesse dia), marca o item como concluído — a data usada é a
      // que ficou no formulário (runDate), que pode ter sido alterada face
      // ao planned_date; é essa divergência que corrige os objetivos de
      // nutrição dos dois dias (ver specs/plano-de-treino.md §4).
      await completePlanItemSafely(newlySavedRun);

      await finishSavedRun(newlySavedRun, `${NomeReg} registada`, created ? [] : missing);
    } catch (err) {
      // Fechou «É o mesmo registo?»: nada se gravou, o rascunho e o pedido ficam; nada a dizer.
      if (err?.silent) return;
      console.error(err);
      reportSaveFailure('run', err, { step: 'manual' });
      quotaHit.note(err);
      const message = saveFailureMessage(err, 'Não consegui guardar a corrida agora. Tenta de novo. Não fica repetida.');
      setErrorMsg(message);
      setFailedSave(isNoRetryError(err) ? null : { message, retry: () => latestSaveRef.current.handleSaveCorrida(forceBypassMissing, forceReanalyze) });
    } finally {
      savingRef.current = false;
      setIsSubmitting(false);
      setSavingWithCarol(null);
    }
  };

  /* As métricas do formulário tal como ficaram quando a corrida (gravada pelos
     prints) passou a ser a deste ecrã — tiradas no render a seguir, já com o
     que applyExtractedRun pôs. Comparar com run.details dava falsos
     "mudou" (zonas decimais, campos que o formulário não tem). */
  useEffect(() => {
    // Reaberto de um rascunho: a fotografia é a que veio com ele.
    if (pendingCreatedRun && restoredFormSigRef.current !== undefined) {
      createdFormSigRef.current = restoredFormSigRef.current;
      restoredFormSigRef.current = undefined;
    } else {
      createdFormSigRef.current = pendingCreatedRun ? formMetricsSignature() : null;
    }
    setCreatedFormSigForDraft(createdFormSigRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingCreatedRun]);
  const metricsEditedSinceCreated = () => createdFormSigRef.current !== null && formMetricsSignature() !== createdFormSigRef.current;
  /* Na reanálise da corrida criada (prints novos depois do aviso), só o que o
     atleta mudou desde então vai como escrito (typed) — o resto do formulário
     é a leitura antiga e não pode ganhar à leitura nova. */
  const editedTypedSinceCreated = () => {
    const snap = createdFormSigRef.current;
    if (!snap || snap === RASCUNHO_SEM_ASSINATURA) return null;
    let before;
    let now;
    try { before = JSON.parse(snap); now = JSON.parse(formMetricsSignature()); } catch { return null; }
    const all = typedFormFields();
    const out = {};
    const differs = (a, b) => JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);
    if (differs(before.distance, now.distance)) out.distance_km = all.distance_km;
    if (differs(before.duration, now.duration)) out.duration_seconds = all.duration_seconds;
    const keys = new Set([...Object.keys(before.details || {}), ...Object.keys(now.details || {})]);
    for (const k of keys) {
      if (k in all && differs(before.details?.[k], now.details?.[k])) out[k] = all[k];
    }
    return Object.values(out).some((v) => v !== null && v !== undefined) ? out : null;
  };

  // ----------------------------------
  // FORMULÁRIO ÚNICO — ler os prints, o que foi escrito, o plano
  // ----------------------------------
  // O formulário de agora, para a leitura (que demora) se juntar ao que ele
  // escreveu entretanto e não ao que havia quando carregou em "Ler".
  const liveForm = useRef({});
  // A hora e o tipo de agora (uma leitura usa o valor de quando acaba, não o de quando se carregou em «Ler»).
  const extrasAgoraRef = useRef({});
  extrasAgoraRef.current = { runStartTime, runTrainingType };
  /* O plano e o tipo de registo de agora, para a leitura que chega depois (achado do teste ao acaso): mudar de
     treino do plano com a leitura a correr fazia o tipo lido seguir o plano de quando ela foi pedida. */
  const escolhaAgoraRef = useRef({});
  escolhaAgoraRef.current = { planChoice, runKind };
  liveForm.current = {
    runDistance, runDuration, officialTime, position, elevationGain, elevationLoss, cadence, maxCadence, calories,
    vo2Max, avgHeartRate, maxHeartRate, sweatLossMl, totalSteps, maxPace, aerobicThreshold, anaerobicThreshold,
    hrRecovery, groundContactTime, flightTime, verticalOscillation, asymmetryPct, legStiffness, warmupMinutes,
    recoverySeconds, splits, hrZones,
  };
  /** Os valores de agora, com a hora e o tipo. */
  const valoresAgora = () => ({ ...liveForm.current, ...extrasAgoraRef.current });
  // Ele mexeu num campo marcado: passa a escrito, e voltar ao valor de antes não lhe devolve a marca.
  /* Só com as marcas e os valores do mesmo render (revisão do print trocado, 3.ª ronda, 1): a reposição do rascunho
     muda as marcas no mesmo commit em que os campos ainda estão vazios, e podar aí apagava-as todas (um plano de
     15 km recarregado deixava de ser alvo, e um print com 14,2 ficava de fora). Com marcas à espera do próximo
     render, espera-se por ele. */
  useEffect(() => {
    if (origensRef.current !== origens) return;
    const p = podar(origens, valoresAgora());
    if (p !== origens) setOrigens(p);
  });
  /* Os alvos novos (outro treino do plano, outra prova, nenhum): os campos alvo e os vazios passam para eles; os
     lidos e os escritos ficam. */
  const aplicarAlvos = (novos) => {
    const keys = Object.keys(novos);
    const { marks, sets } = trocarAlvos(origensRef.current, valoresAgora(), novos, keys, { vazios: VAZIOS });
    for (const [k, v] of Object.entries(sets)) SETTERS[k](v);
    setOrigens(marks);
    alvosRef.current = { ...alvosRef.current, ...novos };
  };
  const SETTERS = {
    runStartTime: setRunStartTime, runTrainingType: setRunTrainingType,
    runDistance: setRunDistance, runDuration: setRunDuration, officialTime: setOfficialTime, position: setPosition,
    elevationGain: setElevationGain, elevationLoss: setElevationLoss, cadence: setCadence, maxCadence: setMaxCadence,
    calories: setCalories, vo2Max: setVo2Max, avgHeartRate: setAvgHeartRate, maxHeartRate: setMaxHeartRate,
    sweatLossMl: setSweatLossMl, totalSteps: setTotalSteps, maxPace: setMaxPace, aerobicThreshold: setAerobicThreshold,
    anaerobicThreshold: setAnaerobicThreshold, hrRecovery: setHrRecovery, groundContactTime: setGroundContactTime,
    flightTime: setFlightTime, verticalOscillation: setVerticalOscillation, asymmetryPct: setAsymmetryPct,
    legStiffness: setLegStiffness, warmupMinutes: setWarmupMinutes, recoverySeconds: setRecoverySeconds,
  };
  const isBlankValue = (v) => v === '' || v === null || v === undefined;
  // Um campo é «aberto à leitura» se for vazio, alvo ou lido (utils/fieldOrigins.js).
  const isOpenForRead = (key, value) => abertoALeitura(origensRef.current, key, value);

  /** "Ler os prints e preencher": a Carol lê os prints SEM gravar; os campos vazios enchem-se. */
  const handleReadRunPrints = async () => {
    if (!runPhotos.length || reading) return;
    const seq = ++readSeqRef.current;
    const lidasAgora = [...runPhotos];
    // Começa uma leitura: os «Anular» saem (revisão de 7674f3f8 e de b6fe3542).
    tirarAvisos();
    // Reler por cima de uma leitura (a regra das refeições): se falhar, a leitura, as correções, a pergunta e a resposta ficam.
    const haviaLeitura = !!readState;
    setReading(true);
    setReadNote(null);
    setErrorMsg('');
    try {
      const res = await sameAccount(invokeEdgeFunctionWithTimeout('analyze-run', {
        body: {
          mode: 'preview',
          images: runPhotos.map((p) => p.base64).filter(Boolean),
          mime_type: 'image/jpeg',
          kind: runKind,
          training_type: runKind === 'treino' ? runTrainingType : null,
          race_type: runKind === 'competicao' ? completedRaceType : null,
          notes: runNotes.trim() || null,
        },
      }, ANALYZE_TIMEOUT_MS));
      if (seq !== readSeqRef.current) return; // ultrapassada: um print saiu entretanto
      const { data, error, isQuota, quotaScope, status } = res;
      // A quota do dia (429): a frase da Carol, sem «Tentar de novo» nem save_failed.
      if (error) throw (isQuota || status === 413) ? saveError({ isQuota, quotaScope, status, serverText: error }) : Object.assign(new Error(readErrorText(res)), { retry: true }); // #119: em PT, com «Tentar outra vez»
      if (data?.error) throw saveRefusal(data.error);
      // Os valores da leitura entram: os «Anular» saem (um tirado agora repunha-se por cima dos lidos).
      tirarAvisos();
      const read = data?.preview || {};
      const now = valoresAgora();
      /* Revisão do bloco A, 2: os lidos que ninguém mudou estão abertos a esta leitura, como os vazios; só os
         escritos contam como «ficaram os teus». Um lido intacto que esta leitura não traz fica, a não ser que
         um print da leitura de onde veio já tenha saído. Uma leitura sem nada não mexe em nada. */
      const lidoValido = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;
      const trazidos = new Set(PREVIEW_FIELDS.filter(([rk]) => lidoValido(read[rk])).map(([, fk]) => fk));
      const trazParciais = Array.isArray(read.splits) && read.splits.length > 0;
      const trazZonas = Array.isArray(read.hr_zones) && read.hr_zones.length > 0;
      const algumNumero = trazidos.size > 0 || trazParciais || trazZonas;
      const gone = readGoneRef.current;
      /* O tipo de treino e a hora, quando a leitura os trouxer (a analyze-run devolve-os no preview, Backend,
         2026-11-30; qualquer um pode vir a null): campos como os outros, só no Design v2 (com ele desligado a
         leitura faz o que fazia). O tipo nunca quando o plano ou o «Registar sessão» o deram. */
      const readTime = normalizeStartTime(read.start_time);
      const escolha = escolhaAgoraRef.current;
      const tipoLido = v2 && typeof read.training_type === 'string' && escolha.runKind === 'treino' && read.training_type !== WALK_TRAINING_TYPE
        && now.runTrainingType !== WALK_TRAINING_TYPE && !escolha.planChoice && !cameFromHomePlan
        && RUN_TRAINING_TYPES.some((t) => t.key === read.training_type) ? read.training_type : null;
      const horaLida = v2 && readTime ? readTime : null;
      if (tipoLido) trazidos.add('runTrainingType');
      if (horaLida) trazidos.add('runStartTime');
      // A hora e o tipo contam como os outros valores: uma leitura só com a hora é uma leitura (o print dela é lido).
      const algumValor = algumNumero || !!tipoLido || !!horaLida;
      let marks = origensRef.current;
      /* Com um print da leitura anterior saído, os lidos que esta não traz saem (voltam ao alvo ou a vazios).
         Uma leitura sem nada não mexe em nada. */
      if (gone && algumValor) {
        const naoTrazidos = Object.keys(marks).filter((k) => !trazidos.has(k));
        const r = largarLidos(marks, now, alvosRef.current, { keys: naoTrazidos, vazios: VAZIOS });
        for (const [k, v] of Object.entries(r.sets)) SETTERS[k](v);
        Object.assign(now, r.sets);
        marks = r.marks;
      }
      const parciaisIntactas = !!parciaisLidasRef.current && parciaisLidasRef.current === parciaisAssinatura(now.splits);
      const zonasIntactas = !!zonasLidasRef.current && zonasLidasRef.current === zonasAssinatura(now.hrZones);
      if (gone && algumValor && parciaisIntactas && !trazParciais) { setSplits([]); parciaisLidasRef.current = null; }
      if (gone && algumValor && zonasIntactas && !trazZonas) { setHrZones([]); zonasLidasRef.current = null; }
      let filled = 0;
      let kept = 0;
      // A leitura preenche vazios, alvos e lidos (passam a lidos); um escrito nunca.
      for (const [readKey, formKey, fmt] of PREVIEW_FIELDS) {
        const v = read[readKey];
        if (!lidoValido(v)) continue;
        if (abertoALeitura(marks, formKey, now[formKey])) { SETTERS[formKey](fmt(v)); marks = marcar(marks, formKey, 'lido', fmt(v)); filled += 1; }
        else kept += 1;
      }
      if (trazParciais && (!(now.splits || []).length || parciaisIntactas)) {
        const lidas = read.splits.map(splitToForm);
        parciaisLidasRef.current = parciaisAssinatura(lidas);
        setSplits(lidas);
        filled += 1;
      }
      if (trazZonas && (!(now.hrZones || []).length || zonasIntactas)) {
        const lidas = read.hr_zones.map((z) => ({ zone: z.zone || '', minutes: z.minutes || '' }));
        zonasLidasRef.current = zonasAssinatura(lidas);
        setHrZones(lidas);
        filled += 1;
      }
      const readExtra = {};
      if (tipoLido && abertoALeitura(marks, 'runTrainingType', now.runTrainingType)) {
        setRunTrainingType(tipoLido);
        marks = marcar(marks, 'runTrainingType', 'lido', tipoLido);
        readExtra.training_type = tipoLido;
      }
      if (horaLida && abertoALeitura(marks, 'runStartTime', now.runStartTime)) {
        setRunStartTime(horaLida);
        marks = marcar(marks, 'runStartTime', 'lido', horaLida);
        readExtra.start_time = horaLida;
      }
      if (marks !== origensRef.current) setOrigens(marks);
      if (algumValor) {
        readPhotosRef.current = lidasAgora;
        readGoneRef.current = false;
      }
      /* A data lida (2026-11-30, v1 e v2): só uma data plausível (nunca no futuro, no máximo um ano
         para trás) e nunca a de uma prova marcada nem a de um registo a editar. Igual à do registo,
         confirma-a; diferente, não a troca sozinha: pergunta «Foi a DD mmm?». */
      const umAnoAtras = (() => { const d = new Date(`${todayISO()}T12:00:00Z`); d.setUTCFullYear(d.getUTCFullYear() - 1); return d.toISOString().slice(0, 10); })();
      const readDate = typeof read.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(read.date) && read.date <= todayISO() && read.date >= umAnoAtras
        && !raceId && !runIdToEdit ? read.date : null;
      if (readDate && readDate === runDate) readExtra.date = readDate;
      setReadDateAsk(readDate && readDate !== runDate ? readDate : null);
      setReadOut({ ...read, training_type: readExtra.training_type || null, date: readExtra.date || null, start_time: readExtra.start_time || null });
      // O que só os prints sabem segue com o registo revisto.
      const details = Object.fromEntries(READ_ONLY_KEYS.filter((k) => read[k] !== null && read[k] !== undefined).map((k) => [k, read[k]]));
      setReadState({ count: runPhotos.length, details });
      // A mesma pergunta que volta numa releitura (o mesmo id e o mesmo texto) fica com a resposta que tinha.
      const novas = readQuestions(data);
      setPrintQuestions(novas);
      setPrintAnswers((prev) => Object.fromEntries(Object.entries(prev || {}).filter(([id]) => novas.some((q) => q.id === id && printQuestions.some((p) => p.id === id && p.question === q.question)))));
      setRunSourceApp(read.source_app || null);
      setReadNote(filled > 0
        ? { text: `Li ${filled === 1 ? '1 valor' : `${filled} valores`}. ${filled === 1 ? 'Revê-o' : 'Revê-os'} e carrega em «${isRaceMode ? 'Guardar resultado' : `Guardar ${nomeReg}`}».${kept > 0 ? (kept === 1 ? ' O que já tinhas escrito ficou.' : ` Os ${kept} que já tinhas escrito ficaram.`) : ''}`, tone: 'ok' }
        : kept > 0
          ? { text: 'Já tinhas escrito esses valores. Ficaram os teus.', tone: 'ok' }
          : { text: `Não consegui ler valores nestes prints. Confirma que são do resumo da ${nomeReg} e estão nítidos, ou escreve-os abaixo.`, tone: 'warn' });
      setIsFormDirty(true);
      quotaHit.clear();
    } catch (err) {
      if (seq !== readSeqRef.current) return;
      quotaHit.note(err);
      /* Reler que falha (429, rede) mantém o que estava lido, as correções, a pergunta e a resposta, como nas
         refeições (revisão da ligação ao plano, 3): os números saíam do ecrã e «Guardar corrida» enviava-os sem se verem. */
      if (haviaLeitura) {
        setReadNote({ text: `${err.message || READ_FALLBACK_TEXT} Fica a leitura de antes.`, tone: 'warn', retry: !!err.retry });
        return;
      }
      setPrintQuestions([]); setPrintAnswers({});
      setReadOut(null);
      setReadDateAsk(null);
      setReadNote({ text: err.message || READ_FALLBACK_TEXT, tone: 'warn', retry: !!err.retry });
    } finally {
      if (seq === readSeqRef.current) {
        setReadAttempt(runPhotos.length);
        setReading(false);
      }
    }
  };
  // #106: com prints novos por ler, o primeiro passo é lê-los; o «Analisar» vem depois.
  const needsRead = !runIdToEdit && !createdRunRef.current
    && printsNeedRead({ photosCount: runPhotos.length, readCount: readState?.count ?? null, attemptedCount: readAttempt });

  /** Os campos do formulário (os de runFormValues) na forma do modo manual e do `typed`. */
  const typedFrom = (v) => {
    const distVal = parseFloat(v.runDistance);
    const parsedSplits = splitsFromForm(v.splits);
    const parsedHrZones = v.hrZones
      .map((z) => ({ zone: parseInt(z.zone) || null, minutes: parseFloat(z.minutes) || null }))
      .filter((z) => z.zone && z.minutes);
    const official = v.officialTime;
    return {
      distance_km: !isNaN(distVal) ? distVal : null,
      duration_seconds: parseDurationToSeconds(v.runDuration) || null,
      elevation_gain_m: parseInt(v.elevationGain) || null,
      cadence_spm: parseInt(v.cadence) || null,
      max_cadence_spm: parseInt(v.maxCadence) || null,
      calories_kcal: parseInt(v.calories) || null,
      vo2_max: parseFloat(v.vo2Max) || null,
      avg_heart_rate_bpm: parseInt(v.avgHeartRate) || null,
      max_heart_rate_bpm: parseInt(v.maxHeartRate) || null,
      hr_zones: parsedHrZones.length ? parsedHrZones : null,
      warmup_minutes: v.warmupMinutes ? parseInt(v.warmupMinutes) : null,
      recovery_seconds: v.recoverySeconds ? parseInt(v.recoverySeconds) : null,
      splits: parsedSplits.length ? parsedSplits : null,
      official_time_seconds: official ? parseDurationToSeconds(official) : null,
      position: v.position ? parseInt(v.position) : null,
      sweat_loss_ml: parseInt(v.sweatLossMl) || null,
      total_steps: parseInt(v.totalSteps) || null,
      max_pace_seconds_per_km: parsePaceToSeconds(v.maxPace) || null,
      elevation_loss_m: parseInt(v.elevationLoss) || null,
      aerobic_threshold_bpm: parseInt(v.aerobicThreshold) || null,
      anaerobic_threshold_bpm: parseInt(v.anaerobicThreshold) || null,
      hr_recovery_bpm: parseInt(v.hrRecovery) || null,
      ground_contact_time_ms: parseInt(v.groundContactTime) || null,
      flight_time_ms: parseInt(v.flightTime) || null,
      vertical_oscillation_cm: parseFloat(v.verticalOscillation) || null,
      asymmetry_pct: parseFloat(v.asymmetryPct) || null,
      leg_stiffness_kn_m: parseFloat(v.legStiffness) || null,
    };
  };
  /** O que o atleta escreveu, sem os alvos do plano por mexer. */
  const typedFormFields = () => {
    const form = liveForm.current;
    /* Um alvo por confirmar não vai como escrito enquanto os prints estiverem por ler (a leitura do servidor
       ganha-lhe); lidos os prints, grava-se o que está no ecrã, incluindo um alvo que eles não trouxeram. */
    const lidos = !!readState && readState.count === runPhotos.length;
    const own = (key) => (origemDe(origensRef.current, key, form[key]) === 'alvo' && !lidos ? '' : form[key]);
    return typedFrom({
      ...form, runDistance: own('runDistance'), runDuration: own('runDuration'),
      elevationGain: own('elevationGain'), officialTime: own('officialTime'),
    });
  };
  /* A editar com prints novos ou removidos: só o que o atleta mudou nesta edição vai como escrito e
     ganha à leitura. O que não mexeu não vai, para a leitura nova o poder corrigir. O gravado passa
     pelo formulário antes de se comparar, senão um arredondamento (o ritmo) contava como mudança.
     Um campo apagado vai a null, que o servidor trata como «não escrito». */
  const editedTypedFields = () => {
    const run = runs.find((r) => r.id === runIdToEdit);
    if (!run) return {};
    const before = typedFrom(runFormValues(run));
    const now = typedFormFields();
    const changed = Object.entries(now).filter(([k, val]) => JSON.stringify(val) !== JSON.stringify(before[k]));
    return changed.some(([, val]) => val !== null) ? { typed: Object.fromEntries(changed) } : {};
  };

  /* As MÉTRICAS do formulário e as de uma corrida gravada, na régua da edição
     (analyticalSignature): o resto (data, tipo, RPE, notas) fica igual dos
     dois lados — essas mudanças continuam a ir pela reanálise dos prints. */
  // Só as métricas que o formulário escreve (a disciplina é classificação, e o
  // que só o servidor calcula não se compara).
  const SAME = { date: '-', kind: '-', trainingType: null, rpe: 0, notes: null };
  const FORM_METRIC_KEYS = [
    'elevation_gain_m', 'cadence_spm', 'max_cadence_spm', 'calories_kcal', 'vo2_max', 'avg_heart_rate_bpm',
    'max_heart_rate_bpm', 'sweat_loss_ml', 'total_steps', 'max_pace_seconds_per_km', 'elevation_loss_m',
    'aerobic_threshold_bpm', 'anaerobic_threshold_bpm', 'hr_recovery_bpm', 'ground_contact_time_ms', 'flight_time_ms',
    'vertical_oscillation_cm', 'asymmetry_pct', 'leg_stiffness_kn_m', 'hr_zones', 'splits', 'warmup_minutes',
    'recovery_seconds', 'official_time_seconds', 'position',
  ];
  const pickMetrics = (details) => Object.fromEntries(FORM_METRIC_KEYS.map((k) => [k, details?.[k] ?? null]));
  const formMetricsSignature = () => analyticalSignature({
    ...SAME, distance: runDistance, duration: parseDurationToSeconds(runDuration), details: pickMetrics(buildDetailsFromForm().details),
  });

  /* "Guardar corrida" (ou "Guardar resultado"), a criar:
     · com prints novos → a Carol lê-os (o que ele escreveu ganha; já lidos, não relê);
     · sem prints → o registo pelos campos (mode manual);
     · com a corrida que os prints já gravaram (aviso das métricas em falta):
       métricas mudadas no formulário gravam-se por ele; prints novos (ou
       data, notas, tipo mudados) reanalisam; sem mudanças fecha como estava. */
  const handleAnalyze = () => {
    if (savedLock.isLocked()) return; // gravado: nenhum guardar volta a enviar (useSavedLock)
    // As memórias a subir (o «Tentar de novo» delas): guardar agora subia-as outra vez (acertos do «Guardar e sair», 2).
    if (savingRef.current || isSubmitting || analyzingRun || reading || savingMemories) return;
    if (needsRead) { handleReadRunPrints(); return; }
    const fresh = runPhotos.some((p) => p.base64);
    const created = createdRunRef.current;
    // Sem prints à vista (removidos, ou não carregaram) não há o que reler: pelos campos.
    if (created && !runPhotos.length) { handleSaveCorrida(); return; }
    if (created && !fresh && metricsEditedSinceCreated()) { handleSaveCorrida(); return; }
    if (fresh || created) { handleAnalyzeRun(); return; }
    handleSaveCorrida();
  };

  // ── "Do plano": o treino de corrida marcado para o dia ─────────────────
  const pendingRunItems = (runIdToEdit || isRaceMode || cameFromHomePlan)
    ? []
    : findPendingPlanItems('corrida', runDate, coachPlans, coachPlanItems).filter((i) => !isRacePlanItem(i));
  const describeRunItem = (item) => [planItemTitle(item), item?.notes?.trim() || null].filter(Boolean).join(': ');
  const handleUseRunPlan = (item) => {
    const pre = planRunPrefill(item);
    completingPlanItemRef.current = item;
    setRunKind('treino');
    setRunName((name) => (isDefaultRunName(name) || isDefaultWalkName(name) || !name.trim() ? pre.name : name));
    // Os alvos do treino escolhido: entram nos campos vazios e nos que ainda tinham outro alvo; os lidos e os escritos ficam.
    aplicarAlvos({ runDistance: pre.distance || '', runDuration: pre.duration || '', elevationGain: pre.elevation || '', runTrainingType: pre.trainingType || TIPO_OMISSAO });
    setPlanChoice({ id: item.id, mode: 'plano' });
    setIsFormDirty(true);
  };
  // "Treino livre": nada se pré-preenche; ao gravar, o treino do dia risca-se na mesma (completeMatchingPlanItem).
  const handleFreeRun = () => {
    if (planChoice?.mode === 'plano') completingPlanItemRef.current = null;
    setPlanChoice({ id: null, mode: 'livre' });
  };
  const handleChangeRunPlan = () => {
    if (planChoice?.mode === 'plano') {
      const doPlano = planRunName(completingPlanItemRef.current);
      setRunName((n) => (n === doPlano ? defaultNameFor(runDate) : n));
      completingPlanItemRef.current = null;
      // O que o plano pôs e ninguém mexeu sai com ele (os campos alvo ficam vazios; o tipo volta ao de omissão).
      aplicarAlvos({ runDistance: '', runDuration: '', elevationGain: '', runTrainingType: TIPO_OMISSAO });
    }
    setPlanChoice(null);
  };

  // ----------------------------------
  // RENDER CORRIDA (Runs)
  // ----------------------------------
  const showToggle = !runIdToEdit;
  /* Design v2 (P2a), a criar: 'shot' = só o print (e «Preencher à mão»); 'confirm' = depois da
     leitura, os números grandes para confirmar e o resto fechado em «Mais dados do relógio»;
     'full' = o formulário inteiro (à mão, a editar, ou com o v2 desligado). */
  /* Com algum valor, lido ou escrito, os campos ficam à vista (revisão de 27eda745, 1), como no ginásio e na avaliação:
     juntar ou tirar um print e a releitura falhar voltava ao passo do print, e «Guardar corrida» enviava o que não se via. */
  // Só o que foi lido ou escrito: os alvos do plano e da prova não contam (abre-se no passo do print, como antes).
  /* A hora, o tipo, as notas, o esforço, o nome e as sapatilhas contam também, lidos ou escritos (revisão de e3847db8,
     2; bloqueava): só os números contavam, e o que ele escreveu nesses ia no pedido com os campos escondidos. A hora e
     o tipo de omissão não contam, nem o nome de omissão, o do plano ou o da prova. */
  const nomeDeOmissao = (n) => {
    const s = String(n || '').trim();
    return !s || isDefaultRunName(s) || isDefaultWalkName(s) || s === 'Prova' || s === initialRace?.name
      || s === trazidoDaProvaRef.current.name || (planItem && s === planRunName(planItem))
      || (completingPlanItemRef.current && s === planRunName(completingPlanItemRef.current));
  };
  const tipoContaV2 = ['lido', 'escrito'].includes(origemDe(origens, 'runTrainingType', runTrainingType))
    && !(runTrainingType === TIPO_OMISSAO && !origens.runTrainingType);
  const temValoresV2 = Object.entries(liveForm.current).some(([k, v]) => (Array.isArray(v)
    ? v.some((x) => x && Object.values(x).some((y) => String(y ?? '').trim() !== ''))
    : ['lido', 'escrito'].includes(origemDe(origens, k, v))))
    || ['lido', 'escrito'].includes(origemDe(origens, 'runStartTime', runStartTime)) || tipoContaV2
    || !!String(runNotes || '').trim() || runEffortRpe > 0 || !nomeDeOmissao(runName) || !!shoeId;
  const v2StageAgora = !v2 || !showToggle || manualOpenV2 || (!readOut && temValoresV2) ? 'full' : (readOut ? 'confirm' : 'shot');
  const v2Stage = cheioV2 ? 'full' : v2StageAgora;
  useEffect(() => { if (v2 && showToggle && v2StageAgora === 'full') setCheioV2(true); }, [v2, showToggle, v2StageAgora]);
  /* Um alvo novo no D+ (o plano ou a prova) abre outra vez «Mais dados do relógio» (revisão de fbad03ca, a; bloqueava):
     aberta e fechada à mão, o D+ que chegava a seguir ia no pedido sem se ver. Se ele a fechar depois, é escolha dele. */
  const alvoDplus = origemDe(origens, 'elevationGain', elevationGain) === 'alvo' ? String(elevationGain ?? '') : null;
  /* O formulário inteiro tem a secção dele («Mais dados (frequência cardíaca, cadência, desnível…)», step5OpenV2): um
     alvo novo abre-a também (revisão de 1a2d781f, 8d). «1 preenchido» não chega: um alvo do plano tem de estar à vista. */
  useEffect(() => { if (alvoDplus) { setMoreOpenV2(null); setStep5OpenV2(null); } }, [alvoDplus]);
  /* Mudar de ecrã sem o fechar (19.ª crítica, P2): depois de «Ler e preencher», ou ao escolher uma prova
     da agenda, o foco caía no body e o ecrã ficava a meio. Sobe-se ao topo e o foco vai ao título, a
     menos que já esteja num campo. */
  const screenKey = `${v2Stage}|${isRaceMode ? raceEvent?.id ?? 'prova' : ''}`;
  const prevScreenKey = useRef(screenKey);
  useEffect(() => {
    if (prevScreenKey.current === screenKey) return undefined;
    prevScreenKey.current = screenKey;
    const t = setTimeout(() => {
      // Só com o foco perdido (no body, ou já no título pela rede de usefulFocus); quem o pôs num
      // sítio («Preencher à mão» no primeiro campo, ou nas zonas) fica com ele.
      const at = document.activeElement;
      if (at && at !== document.body && at.isConnected && !at.matches?.('h1')) return;
      try { window.scrollTo({ top: 0, behavior: 'instant' }); } catch { /* jsdom */ }
      focusUseful();
    }, 0);
    return () => clearTimeout(t);
  }, [screenKey]);
  /* Design v2 (2.ª crítica): no passo do print, sem imagem nenhuma não há o que analisar; o caminho
     sem print é «Preencher à mão». Antes, «Analisar» gravava uma corrida vazia. */
  const shotWithoutPhotoV2 = v2Stage === 'shot' && !runPhotos.length;
  /* Design v2 (3.ª crítica): sem imagem nenhuma (e fora da prova), o botão é «Guardar corrida» e grava
     pelos campos (handleSaveCorrida, com o mesmo guard da distância e do tempo). No passo do print,
     abre o formulário para se ver o que falta. Com print, o mesmo «Guardar corrida»; na prova, «Guardar resultado». */
  const saveManualV2 = v2 && !runIdToEdit && !isRaceMode && !runPhotos.length;
  /* Nunca se envia o que não se vê (revisão de e3847db8, 1; bloqueava): no passo do print, sem campos à vista, o
     «Guardar» fica inativo, com o motivo de quando nada está preenchido. Do «Registar» do Início, um treino de 15 km
     e 1:30:00 gravava 15 km e 5400 s sem se tocar em nada. Na prova sem print já estava inativo, com a frase dela. */
  const shotBlockedV2 = v2Stage === 'shot' && !runIdToEdit && !(isRaceMode && !runPhotos.length);
  // O que falta (4.ª crítica, P2), dito por cima do botão, como nos outros registos (8.ª crítica, P2).
  const saveMissingLabelV2 = (() => {
    if (!saveManualV2) return null;
    const m = missingCoreV2();
    if (!m) return null;
    if (/distância e o tempo/.test(m)) return 'Falta a distância e o tempo.';
    if (/distância/.test(m)) return 'Falta a distância.';
    return 'Falta o tempo.';
  })();
  const handleSaveManualV2 = () => {
    if (savingRef.current || isSubmitting || analyzingRun || reading || savingMemories) return;
    if (v2Stage === 'shot') setManualOpenV2(true);
    // Já gravada e sem nada de novo: fecha, sem a voltar a analisar.
    const created = createdRunRef.current;
    if (created && !metricsEditedSinceCreated() && formMatchesRun(created.run)) { fecharCriadaComErro(created.run); return; }
    handleSaveCorrida();
  };
  /* O aviso de saída (3.ª crítica): sem imagem, se falta o essencial para gravar, «Gravar e sair»
     não ia dar; diz-se o que falta. Com print, gravar é a leitura, e pode trazer o que falta. */
  // O «Guardar e sair» também não envia o que não se vê (o mesmo caminho que o botão).
  const leaveMissingV2 = shotBlockedV2 && !needsRead ? 'Para guardar, faltam a distância e o tempo.'
    : saveManualV2
      ? (!runName.trim() ? `Para guardar, falta o nome da ${nomeReg}.` : missingCoreV2())
      : null;
  // As etiquetas do v2 (unidades por extenso, vírgula decimal); com o v2 desligado, as de sempre.
  const lbl = (v1Text, v2Text) => (v2 ? v2Text : v1Text);

  /* Ação primária do ecrã — vive na ActionBar fixa (ponto 2 do handoff), não
     no fim do formulário: num ecrã de registo com este comprimento ficava
     sempre abaixo da dobra. O rótulo é o mesmo de antes (os testes e o
     atleta conhecem-no): "Guardar corrida" a criar, "Guardar alterações"
     a editar; a análise que se segue diz-se por cima (SaveRecordButton). */
  // Sem quota: com ela, repetir agora não resolve, e o aviso já o diz.
  const analysisFailed = analysis.hasFailed && !analysis.quota;
  const saveLabel = isRaceMode ? 'Guardar resultado' : `Guardar ${nomeReg}`;
  /* O tempo oficial em falta diz-se logo, e não só ao guardar (20.ª crítica, P2): a leitura enche o tempo
     pessoal, o botão ficava ativo com «A análise vem logo a seguir.» e só ao guardar vinha «Indica o tempo
     oficial da prova.». Com o tempo pessoal escrito ou lido, oferece-o: «Usar 50:12». */
  const personalSecs = parseDurationToSeconds(runDuration);
  /* Só com o campo vazio (revisão do bloco B, pequenos): com um tempo que não se lê («50:1x»), «Usar 50:12»
     escrevia por cima do que ele escreveu; aí fala o aviso do próprio campo. */
  const officialMissing = isRaceMode && !runIdToEdit && !needsRead && !isSubmitting
    && !String(officialTime || '').trim() && !!personalSecs;
  const useMissingOfficial = () => {
    setOfficialTime(formatDuration(personalSecs));
    setIsFormDirty(true);
    // O botão sai: o foco vai ao campo, que mostra o tempo que ficou.
    setTimeout(() => document.getElementById('rr-tempo-oficial')?.focus({ preventScroll: false }), 0);
  };
  const primaryActionBase = runIdToEdit && !isFormDirty && !isSubmitting && !analysisFailed && !needsReanalysis ? (
    <BlockedAction label="Guardar alterações" reason={NOTHING_CHANGED_TEXT} />
  ) : runIdToEdit ? (
    <SaveRecordButton
      onClick={() => handleSaveCorrida(false, needsReanalysis)}
      busy={isSubmitting}
      retry={analysisFailed}
      label="Guardar alterações"
      note={needsReanalysis}
    />
  ) : needsRead ? (
    <AwaitingReadAction label={saveLabel} />
  ) : shotBlockedV2 && !isSubmitting ? (
    <BlockedAction label={saveLabel} reason="Falta a distância e o tempo." testId="v2-runreg-save" />
  ) : saveManualV2 && saveMissingLabelV2 && !isSubmitting ? (
    <BlockedAction label={`Guardar ${nomeReg}`} reason={saveMissingLabelV2} testId="v2-runreg-save" />
  ) : saveManualV2 ? (
    /* Gravar pelos campos não é a Carol a analisar: o botão primário neutro do v2 (4.ª crítica, P1).
       Com a distância ou o tempo em falta, o botão é o BlockedAction de cima. */
    <SaveRecordButton
      data-testid="v2-runreg-save"
      onClick={handleSaveManualV2}
      disabled={analyzingRun || reading}
      busy={isSubmitting || finishing}
      retry={analysisFailed}
      label={saveLabel}
      note={!officialMissing}
    />
  ) : (
    // Uma só ação: com prints a Carol lê-os; sem eles, conta pelos campos.
    // No modo prova o botão nomeia o que está mesmo a acontecer.
    <SaveRecordButton
      onClick={handleAnalyze}
      disabled={reading || shotWithoutPhotoV2}
      busy={isSubmitting || finishing || analyzingRun}
      retry={analysisFailed}
      label={saveLabel}
      note={!officialMissing}
      aria-describedby={shotWithoutPhotoV2 ? 'v2-reg-shot-hint' : undefined}
    />
  );
  /* Design v2: na ActionBar o --mod-prova passa a neutro; o «Registar a prova» é a ação da prova e
     fica âmbar (o invólucro é display: contents, só serve para o CSS lhe acertar). */
  const primaryActionGo = v2 && isRaceMode && !runIdToEdit
    ? <div className="v2-runreg-go" data-testid="v2-runreg-go">{primaryActionBase}</div>
    : primaryActionBase;
  // Fora do invólucro âmbar: é a frase da barra, não o botão da prova.
  const primaryActionRace = officialMissing ? (
    <div className="w-full flex flex-col gap-1.5">
      <p role="status" data-testid="rr-official-missing" className="text-[13px] leading-snug text-center text-[var(--v2-ink2)]">
        Falta o tempo oficial.
      </p>
      <button type="button" className="v2-link" style={{ marginTop: 0 }} data-testid="rr-official-use" data-bar-aside onClick={useMissingOfficial}>
        Usar {formatDuration(personalSecs)}
      </button>
      {primaryActionGo}
    </div>
  ) : primaryActionGo;
  /* A corrida já está gravada e ele está a juntar o que falta: di-lo por cima do botão. Antes era um
     botão flutuante, por cima do formulário, a reabrir a folha das métricas. */
  const primaryAction = pendingCreatedRun && !showMissingMetricsSheet ? (
    <div className="w-full flex flex-col gap-1.5">
      <p role="status" data-testid="run-already-saved" className="text-[13px] leading-snug text-center text-[var(--v2-ink2)]">
        A {nomeReg} já está guardada. O que juntares atualiza-a.
      </p>
      {primaryActionRace}
    </div>
  ) : primaryActionRace;

  const isRepeatType = runKind === 'treino' && RUN_REPEAT_TRAINING_TYPES.has(runTrainingType);
  const isWalkSelected = runKind === 'treino' && runTrainingType === WALK_TRAINING_TYPE;
  /* Trocar entre corrida e caminhada leva o nome por omissão consigo — só se
     o atleta não o mudou ("Corrida de Hoje" ↔ "Caminhada de Hoje"). */
  const chooseTrainingType = (next) => {
    setRunTrainingType(next);
    const toWalk = next === WALK_TRAINING_TYPE;
    setRunName((name) => {
      if (toWalk && isDefaultRunName(name)) return defaultNameFor(runDate, { walk: true });
      if (!toWalk && isDefaultWalkName(name)) return defaultNameFor(runDate);
      return name;
    });
  };

  /* As peças partilhadas pelos dois layouts (treino e modo prova) vivem aqui
     em cima, para não haver duas versões do mesmo bloco a divergir com o
     tempo. O que muda entre os dois é a ORDEM e o enquadramento, não os
     campos. */
  const closeButton = (
    <button
      onClick={exit.requestClose}
      // O circulo continua a desenhar-se com 32px; o que cresce para
      // 44 (--tap) e a area tocavel a volta dele - ponto 2 do handoff.
      type="button"
      className="v2-act is-icon shrink-0"
      title="Fechar"
      aria-label="Fechar"
    >
      <X size={20} aria-hidden="true" />
    </button>
  );

  /* Ponto 7 — espera e erro (ver MealRegistration para o padrão):
     esqueleto no sítio do resultado, formulário bloqueado mas visível, e
     aviso coral com "Tentar de novo" e a alternativa manual quando a leitura
     do print falha. */
  // A falha da análise, na barra: a causa e o que fazer; o botão passa a «Tentar de novo».
  const failure = analysis.hasFailed ? (
    <AnalysisFailure
          detail={analysis.error}
            quota={analysis.quota}
            keptOld={analysis.keptOld}
          onManual={showToggle && runPhotos.some((p) => p.base64) && !createdRunRef.current
            ? seguirSemOsPrints
            : undefined}
          manualLabel="Seguir sem os prints"
        >
          Podes tentar outra vez, ou seguir sem os prints e escrever os dados da corrida: eu faço as contas na mesma.
        </AnalysisFailure>
  ) : null;

  const renderAnalysisStates = () => (
    <>
      {showAnalysis && <AnalysisSkeleton kind="run" manual={!analyzingRun && savingWithCarol === 'manual'} />}

    </>
  );

  /* `spaced`: no modo prova os campos empilham-se num só cartão e a margem
     separa-os; no treino cada passo é um RegistrationSection, que já põe o
     espaço entre os filhos (gap) — aí a margem só o duplicava. */
  const renderEffortField = (spaced = true) => (v2 ? (
    /* Design v2 (3.ª crítica): duas linhas de 5, cada botão com 44×44 px no mínimo (eram dez numa
       linha, 25,5 px de largura a 375 px); o grupo tem nome e cada botão diz se está escolhido. */
    <div className={spaced ? 'mb-4' : undefined}>
      {/* Dentro de uma secção «opcional» (spaced=false), o «opcional» não se repete (16.ª crítica, P3). */}
      <p id="rr-esforco-t" className="text-[11px] text-[var(--text-3)] mb-1.5">{spaced ? 'Esforço (1 a 10, opcional)' : 'Esforço (1 a 10)'}</p>
      <div role="group" aria-labelledby="rr-esforco-t" className="v2-runreg-effort" data-testid="v2-runreg-effort">
        {Array.from({ length: 10 }).map((_, i) => (
          <button
            key={i}
            type="button"
            aria-pressed={runEffortRpe === i + 1}
            onClick={() => { setRunEffortRpe(runEffortRpe === i + 1 ? 0 : i + 1); setIsFormDirty(true); }}
            className="v2-btn is-quiet is-pick is-area-run is-sm v2-num"
          >
            {i + 1}
          </button>
        ))}
      </div>
    </div>
  ) : (
    <div className={spaced ? 'mb-4' : undefined}>
      <label className="text-[11px] text-[var(--text-3)] mb-1.5 block">{lbl('Nível de esforço (RPE, opcional)', 'Esforço (1 a 10, opcional)')}</label>
      <div className="flex gap-1.5">
        {Array.from({ length: 10 }).map((_, i) => (
          <button
            key={i}
            type="button"
            onClick={() => { setRunEffortRpe(runEffortRpe === i + 1 ? 0 : i + 1); setIsFormDirty(true); }}
            // min-h-[44px] em vez de aspect-square: ver a mesma nota em
            // GymRegistration - dez celulas de 44px de largura nao cabem.
            aria-pressed={runEffortRpe === i + 1}
            className="v2-btn is-quiet is-sm v2-num flex-1 px-0"
          >
            {i + 1}
          </button>
        ))}
      </div>
    </div>
  ));

  /* Sapatilhas usadas — alimenta o acumulado de km do armário
     (Perfil → Equipamento). Só aparece se houver pares ativos: sem
     armário montado seria um campo vazio a ocupar espaço. */
  // As sapatilhas têm interruptor (v1 lite): desligadas, o campo não aparece.
  const renderShoesField = (spaced = true) => (shoesOn && activeShoes.length > 0 ? (
    <div className={spaced ? 'mb-4' : undefined}>
      <label htmlFor="rr-sapatilhas-opcional" className="text-[11px] text-[var(--text-3)] mb-1.5 flex items-center gap-1.5">
        <Footprints size={14} /> {spaced ? 'Sapatilhas (opcional)' : 'Sapatilhas'}
      </label>
      <FieldSelect id="rr-sapatilhas-opcional"
        value={shoeId || ''}
        onChange={e => { setShoeId(e.target.value || null); setIsFormDirty(true); }}
      >
        <option value="">Não indicar</option>
        {activeShoes.map(s => (
          <option key={s.id} value={s.id}>{shoeLabel(s)}</option>
        ))}
      </FieldSelect>
      <p className="text-[11px] text-[var(--text-3)] mt-1.5">
        Os km desta corrida somam-se ao par escolhido.
      </p>
    </div>
  ) : null);

  const renderNotesField = (spaced = true) => (
    <div className={spaced ? 'mb-4' : undefined}>
      <label htmlFor="rr-observacoes-opcional" className="text-[11px] text-[var(--text-3)] mb-1.5 flex items-center gap-1.5">
        <PencilLine size={14} /> {`${isRaceMode ? 'Notas da prova' : 'Observações'}${spaced ? ' (opcional)' : ''}`}
      </label>
      <FieldTextarea id="rr-observacoes-opcional"
        className="resize-y"
        placeholder={isRaceMode ? 'O percurso, o tempo que esteve, como te sentiste...' : 'Como te sentiste, dores, condições atmosféricas...'}
        value={runNotes}
        onChange={e => { setRunNotes(e.target.value); setIsFormDirty(true); }}
      />
    </div>
  );

  /* Distância e duração do relógio. Em competição a duração é o "tempo
     pessoal" (runs.duration_seconds) — distinto do tempo oficial, que é o
     do cronómetro da organização e vai em details.official_time_seconds. */
  const metricsAnchorRef = useRef(null);
  const manualPace = (() => {
    const km = parseFloat(runDistance);
    const secs = parseDurationToSeconds(runDuration);
    return km > 0 && secs > 0 ? `${formatPace(secs / km)} /km` : null;
  })();
  /* Os limites das métricas (11.ª crítica), os mesmos do ginásio e da avaliação: FC 999 e cadência −5
     gravavam-se. A editar, o que já estava gravado e ninguém mexeu não trava. */
  const savedRun = runIdToEdit ? (runs || []).find((r) => r.id === runIdToEdit) : null;
  const savedForm = savedRun ? runFormValues(savedRun) : null;
  const hrOrderProblem = savedForm && Number(savedForm.avgHeartRate) === Number(avgHeartRate) && Number(savedForm.maxHeartRate) === Number(maxHeartRate) ? null : heartRateOrderProblem(avgHeartRate, maxHeartRate);
  const runDateProblem = recordDateProblem(runDate, { saved: savedRun?.date });
  /* As zonas de FC (19.ª crítica, P2): minutos sem zona desapareciam ao guardar, a mesma zona podia vir
     duas vezes e a soma passar a duração. Diz-se nos minutos da linha. As zonas gravadas, tal e qual, não
     travam. */
  const hrZonesUntouched = !!savedForm && JSON.stringify((savedForm.hrZones || []).map((z) => [String(z.zone), String(z.minutes)]))
    === JSON.stringify(hrZones.map((z) => [String(z.zone), String(z.minutes)]));
  /* A soma acima da duração (revisão da 19.ª, médio 19): as zonas em tempo total com a duração em
     movimento são um caso legítimo. Vindas da leitura, só se avisa; escritas à mão, trava só acima da
     duração mais uma folga (10 %, pelo menos 5 min), e entre uma e outra avisa-se. */
  const zonasSoma = hrZones.reduce((t, o) => t + (parseFloat(String(o.minutes ?? '').replace(',', '.')) || 0), 0);
  const zonasTotal = Math.round((parseDurationToSeconds(runDuration) || 0) / 60);
  const zonasLidas = !!zonasLidasRef.current && zonasLidasRef.current === zonasAssinatura(hrZones);
  const zonasAcima = !hrZonesUntouched && zonasTotal > 0 && zonasSoma > zonasTotal + 1;
  const zonasTrava = zonasAcima && !zonasLidas && zonasSoma > zonasTotal + Math.max(5, zonasTotal * 0.1);
  const zonasAviso = zonasAcima && !zonasTrava
    ? `As zonas somam ${Math.round(zonasSoma)} min, mais do que a ${nomeReg} (${zonasTotal} min). Se o relógio conta o tempo total e a duração é em movimento, está certo.`
    : null;
  /* As parciais lidas e intocadas (4.ª revisão, médio 3): com os tempos acima da duração, uma paragem com
     a duração em movimento é legítima, como nas zonas. Só se avisa; escritas à mão, travam. */
  const parciaisLidas = !!parciaisLidasRef.current && parciaisLidasRef.current === parciaisAssinatura(splits);
  const parciaisSomaProblema = splitsTimeSumProblem({ splits, runSeconds: parseDurationToSeconds(runDuration) });
  const parciaisAviso = parciaisLidas && parciaisSomaProblema
    ? `${parciaisSomaProblema.replace(/ Confirma os tempos\.$/, '')} Se o relógio conta o tempo total e a duração é em movimento, está certo.`
    : null;
  const hrZoneRowProblem = (idx) => {
    if (hrZonesUntouched) return null;
    const z = hrZones[idx];
    const min = parseFloat(String(z?.minutes ?? '').replace(',', '.'));
    if (!(min > 0)) return null;
    if (!z.zone) return 'Escolhe a zona destes minutos.';
    if (hrZones.slice(0, idx).some((o) => String(o.zone) === String(z.zone))) return `A Z${z.zone} já está noutra linha.`;
    if (zonasTrava && idx === hrZones.length - 1) return `As zonas somam ${Math.round(zonasSoma)} min, mais do que a ${nomeReg} (${zonasTotal} min).`;
    return null;
  };
  // Uma hora de hoje que ainda não chegou (19.ª crítica, P2), como na refeição e no corpo.
  const runHourProblem = recordTimeProblem(runDate, runStartTime, { saved: savedRun?.start_time });
  /* A data trava também no envio (17.ª crítica, P1): no modo prova a data vem da prova e o campo não
     chegava a dizer nada; o resultado de uma prova de amanhã gravava-se. */
  function dateBlock() {
    if (!runDateProblem) return null;
    return isRaceMode && runDate > todayISO() ? 'Esta prova ainda não chegou: o resultado regista-se no dia dela ou depois.' : runDateProblem;
  }
  // A distância impossível (a da corrida já gravada, em que ninguém mexeu, não trava).
  const savedDistance = runIdToEdit ? Number((runs || []).find((r) => r.id === runIdToEdit)?.distance_km) : null;
  const distanceProblemV2 = savedDistance && Number(runDistance) === savedDistance ? null : raceDistanceProblem(runDistance);
  const renderCoreMetrics = (spaced = true) => (
    <>
      <div className={spaced ? 'mb-3' : undefined} ref={metricsAnchorRef}>
        <label htmlFor="rr-distancia" className="text-[11px] font-semibold text-[var(--text-3)] block mb-1">
          {isRepeatType ? 'Distância total (km, opcional)' : 'Distância (km)'}
        </label>
        <WithFieldError id="rr-distancia">{(onProblem) => (
        <div className="relative">
          <FieldInput
            number="decimal"
            id="rr-distancia"
            problem={distanceProblemV2}
            onProblem={onProblem}
            placeholder={lbl('0.00', '0,00')}
            value={runDistance} onChange={e => { setRunDistance(e.target.value); setIsFormDirty(true); }}
            className="pr-10"
          />
          <span className="absolute right-4 top-1/2 -translate-y-1/2 text-[12px] font-medium text-[var(--text-3)] pointer-events-none">km</span>
        </div>
        )}</WithFieldError>
      </div>

      <div className={spaced ? 'mb-4' : undefined}>
        <label htmlFor="rr-duracao" className="text-[11px] font-semibold text-[var(--text-3)] block mb-1">
          {isRepeatType ? 'Duração total (h:mm:ss)' : (runKind === 'competicao' ? 'Tempo pessoal (h:mm:ss)' : 'Duração (h:mm:ss)')}
        </label>
        {/* Só dígitos, os ":" nascem sozinhos (DurationInput): o teclado
            numérico do telemóvel não tem ":". */}
        <DurationInput id="rr-duracao"
          placeholder="00:00"
          value={runDuration} onChange={(v) => { setRunDuration(v); setIsFormDirty(true); }}
          onBlur={() => setTimeTouched(t => ({ ...t, duration: true, saving: false }))}
          data-problem={durationProblem()?.message} aria-invalid={timeTouched.duration && !!durationProblem() ? true : undefined}
          aria-describedby={timeTouched.duration && durationProblem() ? 'rr-duracao-erro' : undefined}
        />
        {timeTouched.duration && renderTimeProblem(durationProblem(), 'rr-duracao-erro', (v) => { setRunDuration(v); setIsFormDirty(true); })}
        {renderFieldErrorV2(['rr-distancia', 'rr-duracao'])}
        {/* O ritmo que sai dos dois números: é o que denuncia um tempo mal escrito. */}
        {manualPace && !durationProblem() && (
          <p className="text-[13px] mt-1.5 text-[var(--v2-ink2)]">
            Ritmo médio: <output htmlFor="rr-distancia rr-duracao" data-testid="v2-reg-pace" className="v2-num font-semibold text-[var(--v2-ink)]">{manualPace}</output>
          </p>
        )}
      </div>
    </>
  );

  /* O erro de um tempo impossível, por baixo do campo, com o valor provável a um toque. */
  function renderTimeProblem(problem, id, apply, className = 'mt-1.5') {
    if (!problem) return null;
    return (
      <div id={id} role={timeTouched.saving ? undefined : 'alert'} data-testid={id} className={`${className} text-[12px] leading-[1.45] flex flex-wrap items-center gap-x-2 gap-y-1`} style={{ color: 'var(--danger)' }}>
        <span>{problem.message}</span>
        {problem.suggestion && (
          <button
            type="button"
            onClick={() => {
              // O botão sai com o erro: o foco volta ao campo do tempo, não ao título (18.ª crítica, P2).
              const campo = document.querySelector(`[aria-describedby~="${id}"]`);
              apply(problem.suggestion.text);
              setTimeout(() => campo?.isConnected && campo.focus(), 0);
            }}
            // O âmbar é da prova; num treino, a cor da corrida (16.ª crítica, P3).
            className={`v2-act ${isRaceMode ? 'is-race' : 'is-acc'}`}
          >
            Usar {problem.suggestion.text}
          </button>
        )}
      </div>
    );
  }

  /* «Eliminar registo» — só a editar o registo de uma prova. Apaga a corrida, ou só o resultado
     (a corrida fica como treino); a prova NUNCA (bug de 2026-11-15: quem queria refazer o tempo
     apagava a prova inteira). A prova volta a agendada e o registo fecha. */
  const handleRecordRemoved = () => {
    clearPersistedFormDraft(draftStorageKey);
    setIsFormDirty(false);
    setNavGuard(null);
    onClose?.();
  };

  /* Design v2 (P2a): o caminho para o formulário inteiro, discreto, por baixo do print. */
  const renderManualLinkV2 = () => (
    <>
      {shotWithoutPhotoV2 && (
        <p id="v2-reg-shot-hint" className="v2-runreg-hint" data-testid="v2-reg-shot-hint">
          {/* Fora da prova o botão é «Guardar corrida» (3.ª crítica): a frase diz as duas vias. */}
          {isRaceMode
            ? 'Para guardar, junta o print do relógio. Sem print, preenche à mão.'
            : 'Com o print do relógio, eu leio os números. Sem print, preenche à mão e guarda.'}
        </p>
      )}
      <button type="button" className="v2-reg-manual" data-testid="v2-reg-manual" onClick={() => { setManualOpenV2(true); focusFirstField(); }}>
        Preencher à mão
      </button>
    </>
  );

  /* Design v2 (P2a): o que a leitura trouxe, em grande, para confirmar ou corrigir. Os mesmos
     campos (ids, estado e validação) do formulário inteiro; o ritmo calcula-se dos dois. */
  const renderConfirmV2 = () => {
    const distKm = parseFloat(runDistance);
    const durS = parseDurationToSeconds(runDuration);
    const pace = distKm > 0 && durS > 0 && !durationProblem() ? `${formatPace(durS / distKm)} /km` : null;
    const showResult = isRaceMode || runKind === 'competicao';
    return (
      <section className="v2-runreg-confirm" data-testid="v2-reg-confirm" aria-labelledby="v2-reg-confirm-t">
        <h2 id="v2-reg-confirm-t" className="v2-label v2-runreg-t">Confirma os números</h2>
        <div className="v2-runreg-big" ref={metricsAnchorRef}>
          <div className="v2-runreg-bigf">
            <label htmlFor="rr-distancia">{isRepeatType ? 'Distância total' : 'Distância'}</label>
            <WithFieldError id="rr-distancia">{(onProblem) => (
            <span className="v2-runreg-bigin">
              <FieldInput
                problem={distanceProblemV2} onProblem={onProblem}
                id="rr-distancia" number="decimal" placeholder="0,00"
                className="v2-num" value={runDistance}
                onChange={e => { setRunDistance(e.target.value); setIsFormDirty(true); }}
              />
              <span className="v2-runreg-unit" aria-hidden="true">km</span>
            </span>
            )}</WithFieldError>
          </div>
          <div className="v2-runreg-bigf">
            <label htmlFor="rr-duracao">{runKind === 'competicao' ? 'Tempo pessoal' : 'Tempo'}</label>
            <DurationInput
              id="rr-duracao" placeholder="00:00" className="v2-num"
              value={runDuration} onChange={(v) => { setRunDuration(v); setIsFormDirty(true); }}
              onBlur={() => setTimeTouched(t => ({ ...t, duration: true, saving: false }))}
              data-problem={durationProblem()?.message} aria-invalid={timeTouched.duration && !!durationProblem() ? true : undefined}
              aria-describedby={timeTouched.duration && durationProblem() ? 'rr-duracao-erro' : undefined}
            />
          </div>
          <div className="v2-runreg-bigf">
            <span id="v2-reg-ritmo-t" className="v2-runreg-biglbl">Ritmo médio</span>
            <output aria-labelledby="v2-reg-ritmo-t" data-testid="v2-reg-pace" className={`v2-num v2-runreg-pace${pace ? '' : ' is-empty'}`}>
              {pace || '0:00 /km'}
            </output>
          </div>
        </div>
        {timeTouched.duration && renderTimeProblem(durationProblem(), 'rr-duracao-erro', (v) => { setRunDuration(v); setIsFormDirty(true); })}
        {renderFieldErrorV2(['rr-distancia', 'rr-duracao'])}
        {showResult && (
          <div className="v2-runreg-big">
            <div className="v2-runreg-bigf">
              <label htmlFor="rr-tempo-oficial">
                Tempo oficial
              </label>
              <DurationInput
                id="rr-tempo-oficial" placeholder="ex.: 1:45:00" className="v2-num"
                value={officialTime} onChange={(v) => { setOfficialTime(v); setIsFormDirty(true); }}
                onBlur={() => setTimeTouched(t => ({ ...t, official: true, saving: false }))}
                data-problem={officialTimeProblem()?.message} aria-invalid={timeTouched.official && !!officialTimeProblem() ? true : undefined}
                aria-describedby={timeTouched.official && officialTimeProblem() ? 'rr-tempo-oficial-erro' : undefined}
              />
              {renderFieldErrorV2(['rr-tempo-oficial'])}
            </div>
            <div className="v2-runreg-bigf">
              <label htmlFor="rr-posicao">Posição (opcional)</label>
              <FieldInput
                id="rr-posicao" problem={positionProblem(position, isRaceMode ? participants : null, savedForm)} type="number" min="1" placeholder="ex.: 12" className="v2-num"
                value={position} onChange={e => { setPosition(e.target.value); setIsFormDirty(true); }}
              />
            </div>
          </div>
        )}
        {timeTouched.official && renderTimeProblem(officialTimeProblem(), 'rr-tempo-oficial-erro', (v) => { setOfficialTime(v); setIsFormDirty(true); })}
      </section>
    );
  };

  /* Design v2 (3.ª crítica): o passo 5 do registo à mão começa fechado, com a contagem do que já
     está preenchido; abre sozinho se houver valores (lidos do print, ou guardados a editar). Depois,
     abre e fecha como o atleta quiser. */
  const step5FilledV2 = [
    elevationGain, elevationLoss, cadence, maxCadence, calories, vo2Max, avgHeartRate, maxHeartRate, maxPace,
    aerobicThreshold, anaerobicThreshold, groundContactTime, verticalOscillation, flightTime, legStiffness,
    asymmetryPct, sweatLossMl, totalSteps,
  ].filter((v) => !isBlankValue(v)).length
    + (hrZones || []).filter((z) => !isBlankValue(z?.zone) || !isBlankValue(z?.minutes)).length;
  const renderStep5MoreV2 = (children) => {
    const open = step5OpenV2 ?? step5FilledV2 > 0;
    return (
      <details
        className="v2-runreg-more"
        data-testid="v2-reg-step5"
        open={open}
        onToggle={(e) => setStep5OpenV2(e.currentTarget.open)}
      >
        <summary>
          <span>
            Mais dados (frequência cardíaca, cadência, desnível…)
            {step5FilledV2 > 0 && <span className="v2-runreg-more-n">{` · ${step5FilledV2} ${step5FilledV2 === 1 ? 'preenchido' : 'preenchidos'}`}</span>}
          </span>
        </summary>
        <div className="v2-runreg-more-in">{children}</div>
      </details>
    );
  };

  /* Design v2 (P2a): o resto do que o relógio dá, fechado por omissão (mesmo quando a leitura o
     encheu). O resumo diz quantos desses dados vieram do print. */
  /* Abre se tiver um alvo do plano que vai no pedido (revisão de e3847db8, 3; bloqueava): o D+ do plano ia escondido
     num «1 dado lido do relógio» fechado. Depois, abre e fecha como ele quiser. */
  const renderMoreV2 = (children) => {
    const n = countMoreReadV2(readOut);
    const alvoDentro = origemDe(origens, 'elevationGain', elevationGain) === 'alvo';
    return (
      <details
        className="v2-runreg-more"
        data-testid="v2-reg-more"
        open={moreOpenV2 ?? alvoDentro}
        onToggle={(e) => setMoreOpenV2(e.currentTarget.open)}
      >
        <summary>{n > 0 ? `${n} ${n === 1 ? 'dado lido' : 'dados lidos'} do relógio` : 'Mais dados do relógio'}</summary>
        <div className="v2-runreg-more-in">{children}</div>
      </details>
    );
  };

  // Com uma corrida já gravada por fechar (createdRun), recomeçar deixava-a a meio: só se diz.
  const resumedNote = <DraftResumedNote resumed={resumed} onRestart={onRestart && !pendingCreatedRun ? () => onRestart(draftStorageKey) : null} />;

  const renderProvaForm = () => {
    const objetivo = [
      raceEvent?.target_time ? `Tempo ${formatTargetTimeLabel(raceEvent.target_time)}` : null,
      raceEvent?.target_pace_seconds_per_km ? `Ritmo ${formatPace(raceEvent.target_pace_seconds_per_km)} /km` : null,
    ].filter(Boolean).join(' · ');

    const pill = {
      fontSize: 11,
      fontWeight: 800,
      padding: '3px 9px',
      borderRadius: 'var(--radius-pill)',
      background: 'var(--tint-race-bg)',
      border: '1px solid var(--tint-race-bd)',
      color: 'var(--race)',
    };

    /* Design v2: títulos em texto simples (não a etiqueta em maiúsculas) e secções lisas. */
    const sectionTitle = (text) => (v2
      ? <h2 className="v2-label v2-runreg-t">{text}</h2>
      : <SectionLabel tone="race">{text}</SectionLabel>);
    /* No v2, cada secção é um passo numerado com o ✓, como na corrida, no ginásio e na avaliação (20.ª crítica,
       área 3, P3 10: o modo prova era o único sem número nem ✓). Fora do v2, o título e a secção de sempre. */
    const secao = (step, title, { done = false, optional = false, ...rest } = {}, children) => (v2
      ? <RegistrationSection step={step} title={title} done={done} optional={optional} {...rest}>{children}</RegistrationSection>
      : <>{sectionTitle(title)}<section className="reg-section" {...rest}>{children}</section></>);

    const raceStartTimeField = (
      <>
      {/* Hora de partida — vem preenchida da agenda, mas é a desta
          corrida (runs.start_time): a partida real pode não ser a
          anunciada. Até aqui a herança era invisível e o atleta não a
          via nem a corrigia (relatado 2026-09-13). É ela que ordena o
          dia no Calendário e que a Carol usa na véspera e no balanço. */}
      <div className="grid grid-cols-2 gap-2.5 mb-4 items-end">
        <div>
          <label htmlFor="rr-hora-da-prova" className="text-[11px] text-[var(--text-3)] block mb-1.5">Hora de partida</label>
          <FieldInput
            id="rr-hora-da-prova"
            type="time"
            value={runStartTime}
            onChange={e => { setRunStartTime(e.target.value); setIsFormDirty(true); }}
          />
        </div>
        <p className="text-[11px] leading-[1.45] pb-2.5" style={{ color: 'var(--text-4)' }}>
          A hora a que partiste. Ordena o dia no Calendário e entra na análise da Carol.
        </p>
      </div>
      </>
    );

    const raceDiplomaFields = (
      <>
      {/* O que o diploma traz (pedido 2026-09-13): dorsal, escalão e
          posição nele, posição por género, participantes. Tudo
          opcional; o ritmo médio calcula-se e o clube é do perfil. A
          leitura da Carol preenche-os a partir do diploma, em baixo —
          nas Memórias ou, com elas desligadas (v1 lite), na secção
          «Diploma». */}
      <div data-testid="race-result-fields" className="mb-4">
        {v2
          ? <h3 className="v2-runreg-sub">Do diploma (opcional)</h3>
          : <p className="text-[11px] font-extrabold uppercase mb-2" style={{ letterSpacing: 'var(--tracking-label)', color: 'var(--text-3)' }}>Do diploma (opcional)</p>}
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label htmlFor="rr-dorsal" className="text-[11px] text-[var(--text-3)] block mb-1.5">Dorsal</label>
            <FieldInput id="rr-dorsal" type="text" inputMode="numeric" placeholder="ex.: 1234" value={bibNumber} onChange={e => { setBibNumber(e.target.value); setIsFormDirty(true); }}  />
          </div>
          <div>
            <label htmlFor="rr-escalao" className="text-[11px] text-[var(--text-3)] block mb-1.5">Escalão</label>
            <FieldInput id="rr-escalao" type="text" placeholder="ex.: M40" value={ageGroup} onChange={e => { setAgeGroup(e.target.value); setIsFormDirty(true); }}  />
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2.5 mt-2.5">
          <div>
            <label htmlFor="rr-pos-escalao" className="text-[11px] text-[var(--text-3)] block mb-1.5">Pos. escalão</label>
            <FieldInput className="px-2!" id="rr-pos-escalao" problem={positionProblem(ageGroupPosition, participants, { position: savedForm?.ageGroupPosition, participants: savedForm?.participants })} type="number" min="1" placeholder="ex.: 41" value={ageGroupPosition} onChange={e => { setAgeGroupPosition(e.target.value); setIsFormDirty(true); }}  />
          </div>
          <div>
            <label htmlFor="rr-pos-genero" className="text-[11px] text-[var(--text-3)] block mb-1.5">Pos. género</label>
            <FieldInput className="px-2!" id="rr-pos-genero" problem={positionProblem(genderPosition, participants, { position: savedForm?.genderPosition, participants: savedForm?.participants })} type="number" min="1" placeholder="ex.: 280" value={genderPosition} onChange={e => { setGenderPosition(e.target.value); setIsFormDirty(true); }}  />
          </div>
          <div>
            <label htmlFor="rr-participantes" className="text-[11px] text-[var(--text-3)] block mb-1.5">Participantes</label>
            <FieldInput className="px-2!" id="rr-participantes" problem={valueProblem('position', participants, savedForm?.participants)} type="number" min="1" placeholder="ex.: 1850" value={participants} onChange={e => { setParticipants(e.target.value); setIsFormDirty(true); }}  />
          </div>
        </div>
      </div>
      </>
    );

    return (
      <div className={v2 ? 'v2-screen v2-reg v2-runreg fade-in pb-10' : 'space-y-2.5 fade-in pb-10'} data-testid="run-race-mode">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Trophy size={16} style={{ color: 'var(--race)' }} className="shrink-0" />
            <h1 className={v2 ? 'v2-regsh-title min-w-0' : 'm-0 text-[14px] font-extrabold truncate'} style={v2 ? undefined : { color: 'var(--text-1)' }}>
              {runIdToEdit ? 'Editar o registo da prova' : 'Registar a prova'}
            </h1>
          </div>
          {closeButton}
        </div>
        {resumedNote}

        {/* ── 1. A PROVA — o que a agenda já sabe. Não se edita aqui: a prova
            vive em race_events e o sítio de lhe mexer é a Agenda. ───────── */}
        {!v2 && <SectionLabel tone="race">A prova</SectionLabel>}
        {v2 ? (
          <section className="v2-runreg-sum" data-testid="race-mode-header" aria-labelledby="v2-runreg-prova-t">
            <h2 id="v2-runreg-prova-t" className="v2-label v2-runreg-t">A prova</h2>
            <p className="v2-runreg-name">{raceEvent.name}</p>
            <p className="v2-runreg-meta">{[formatDatePTShort(raceEvent.date), raceEvent.location].filter(Boolean).join(' · ')}</p>
            <dl className="v2-runreg-facts">
              <div><dt>Distância</dt><dd className="v2-num">{raceDistanceLabel(raceEvent.distance_km)}</dd></div>
              <div><dt>Terreno</dt><dd>{raceTerrainLabel(raceEvent.race_type)}</dd></div>
              {raceEvent.elevation_gain_m ? <div><dt>Subida total</dt><dd className="v2-num">{`${raceEvent.elevation_gain_m} m`}</dd></div> : null}
              {objetivo && <div data-testid="v2-runreg-objetivo"><dt>Objetivo</dt><dd className="v2-num">{objetivo}</dd></div>}
            </dl>
            <p className="v2-runreg-hint">Estes dados vêm da agenda, e é lá que se mudam.</p>
            {/* Escolhida no «Qual prova?», só se saía pelo ✕, e o escrito perdia-se (18.ª crítica, P2). */}
            {racePickedHere && !runIdToEdit && (
              <button
                type="button"
                className="v2-act is-race"
                data-testid="rr-trocar-prova"
                onClick={() => {
                  setRaceId(null);
                  setRacePickedHere(false);
                  largarOQueAProvaTrouxe();
                  setTimeout(() => document.getElementById('rr-qual-prova')?.focus(), 0);
                }}
              >
                Trocar de prova
              </button>
            )}
          </section>
        ) : (
        <GlassCard tone="race" glow data-testid="race-mode-header">
          <div className="text-[17px] font-black leading-[1.15]" style={{ color: 'var(--race)', letterSpacing: 'var(--tracking-tight)' }}>
            {raceEvent.name}
          </div>
          <div className="text-[12.5px] mt-1.5" style={{ color: 'var(--text-3)' }}>
            {[formatDatePTShort(raceEvent.date), raceEvent.location].filter(Boolean).join(' · ')}
          </div>
          <div className="flex flex-wrap gap-1.5 mt-3">
            <span style={pill}>{raceDistanceLabel(raceEvent.distance_km)}</span>
            <span style={pill}>{raceTerrainLabel(raceEvent.race_type)}</span>
            {raceEvent.elevation_gain_m ? <span style={pill}>{`${raceEvent.elevation_gain_m} m de subida`}</span> : null}
          </div>
          {objetivo && (
            <div
              className="flex items-center justify-between gap-2 mt-3"
              style={{ padding: '10px 12px', borderRadius: 'var(--radius-md)', background: 'rgba(255,255,255,.05)', border: '1px solid var(--border-glass)' }}
            >
              <span className="text-[11px]" style={{ color: 'var(--text-4)' }}>Objetivo</span>
              <span className="text-[12.5px] font-extrabold" style={{ color: 'var(--text-1)' }}>{objetivo}</span>
            </div>
          )}
          <p className="text-[11px] mt-2.5" style={{ color: 'var(--text-4)' }}>
            Estes dados vêm da agenda. É lá que se mudam.
          </p>
        </GlassCard>
        )}

        {/* ── 2. O RESULTADO ─────────────────────────────────────────────── */}
        {/* O ✓ só com o passo todo sem erros (bloco C, revisão): o tempo pessoal e as posições também, como no guardar. */}
        {secao(1, 'O resultado', { done: parseDurationToSeconds(officialTime) > 0 && !raceTimeBlock() && !resultadoComErro }, <>
          {renderAnalysisStates()}
          <div
            ref={resultadoRef}
            aria-busy={showAnalysis || undefined}
            style={showAnalysis ? { opacity: 0.45, pointerEvents: 'none' } : undefined}
          >
            {/* Design v2: também na prova, o print primeiro (e o que a Carol leu dele). */}
            {v2 && showToggle && <div className="v2-screen v2-reg v2-reg-race">{renderPhotoBlockV2()}</div>}
            {/* Design v2 (P2a): antes da leitura, só o print e o «Preencher à mão»; depois dela,
                os números grandes e o resto fechado em «Mais dados do relógio». */}
            {v2Stage === 'shot' && renderManualLinkV2()}
            {v2Stage === 'confirm' && (
              <>
                {renderConfirmV2()}
                {raceStartTimeField}
                {renderMoreV2(
                  <>
                    {raceDiplomaFields}
                    {renderManualDetails()}
                  </>,
                )}
              </>
            )}
            {v2Stage === 'full' && (<>
            <div className="grid grid-cols-2 gap-2.5 mb-4">
              <div>
                <label htmlFor="rr-tempo-oficial" className="text-[11px] text-[var(--text-3)] block mb-1.5">
                  Tempo oficial
                </label>
                <DurationInput
                  id="rr-tempo-oficial"
                  placeholder="ex.: 1:45:00"
                  value={officialTime}
                  onChange={(v) => { setOfficialTime(v); setIsFormDirty(true); }}
                  onBlur={() => setTimeTouched(t => ({ ...t, official: true, saving: false }))}
                  data-problem={officialTimeProblem()?.message} aria-invalid={timeTouched.official && !!officialTimeProblem() ? true : undefined}
                  aria-describedby={timeTouched.official && officialTimeProblem() ? 'rr-tempo-oficial-erro' : undefined}
                />
                {renderFieldErrorV2(['rr-tempo-oficial'])}
              </div>
              <div>
                <label htmlFor="rr-posicao" className="text-[11px] text-[var(--text-3)] block mb-1.5">Posição geral (opcional)</label>
                <FieldInput
                  id="rr-posicao" problem={positionProblem(position, isRaceMode ? participants : null, savedForm)}
                  type="number"
                  placeholder="ex.: 12"
                  value={position}
                  onChange={e => { setPosition(e.target.value); setIsFormDirty(true); }}
                />
              </div>
            </div>

            {timeTouched.official && renderTimeProblem(officialTimeProblem(), 'rr-tempo-oficial-erro', (v) => { setOfficialTime(v); setIsFormDirty(true); }, 'mb-4 -mt-2')}

            {raceStartTimeField}

            {raceDiplomaFields}

            {showToggle && !v2 && renderPhotoBlock()}
            {renderCoreMetrics()}
            {renderManualDetails()}
            </>)}
          </div>
        </>)}

        {/* Design v2 (P2a): antes da leitura do print, o «Como correu» e as memórias esperam. */}
        {v2Stage !== 'shot' && (<>
        {/* ── 3. COMO CORREU ─────────────────────────────────────────────── */}
        {/* No v2 a secção já diz «opcional»: os campos não o repetem (como em «Como te sentiste»). */}
        {secao(2, 'Como correu', { optional: true }, <>
          {renderEffortField(!v2)}
          {renderNotesField(!v2)}
          {renderShoesField(!v2)}
        </>)}

        {/* ── 4. MEMÓRIAS — vivem na prova, não na corrida (spec §2). São uma
            oferta, não uma condição: a prova conclui-se com a corrida, e o
            diploma, a medalha e as fotos juntam-se aqui ou, mais tarde, na
            persiana "Memórias" do hub (pedido 2026-09-13). ─────────────── */}
        {/* As memórias têm interruptor (v1 lite): desligadas, a secção passa a «Diploma» — só o
            diploma e a leitura da Carol, que é resultado (preenche «O resultado», lá em cima); a
            medalha e as fotos saem. */}
        {secao(3, memoriesOn ? 'Memórias' : 'Diploma', { optional: true, done: !!diploma || !!medal || racePhotos.length > 0, 'data-testid': memoriesOn ? 'race-memories' : 'race-diploma' }, <>
          <p className="text-[12px] leading-[1.5] mb-4" style={{ color: 'var(--text-3)' }}>
            {/* No v2 a secção já diz «opcional»: o texto não o repete (bloco C, revisão, extra). */}
            {v2 ? '' : 'Opcional. '}
            {memoriesOn
              ? 'Se o diploma ou as fotografias ainda não chegaram, regista a prova na mesma: juntas tudo depois, no hub da prova.'
              : 'Junta o diploma e eu leio-o: o tempo e a classificação vão para «O resultado», lá em cima. Se ainda não chegou, juntas depois, no hub da prova.'}
          </p>
          <RaceMemoriesFields
            diplomaOnly={!memoriesOn}
            diploma={diploma}
            medal={medal}
            photos={racePhotos}
            onDiplomaFile={handleDiplomaFile}
            onMedalFile={handleMedalFile}
            onPhotoFiles={handleRacePhotoFiles}
            onRemoveDiploma={() => { diplomaSeqRef.current += 1; setDiploma(null); diplomaReading.clear(); diplomaPromiseRef.current = null; setIsFormDirty(true); }}
            onRemoveMedal={() => { setMedal(null); setIsFormDirty(true); }}
            onRemovePhoto={(i) => { setRacePhotos(prev => prev.filter((_, idx) => idx !== i)); setIsFormDirty(true); }}
            error={memoryError}
            afterDiploma={(
              <DiplomaReadingCard
                state={diplomaReading.state}
                appliedLabel="Aplicado ao registo"
                appliedHint="O que o diploma diz ficou em “O resultado”, lá em cima, por cima do que estava. Confere antes de guardar."
                manualHint="Podes preencher à mão em “O resultado”, lá em cima."
              />
            )}
          />

          {memoriesFailed && (
            <div ref={memoriesWarnRef}>
            <Warning
              title={memoriesOn ? 'Memórias por guardar' : 'Diploma por guardar'}
              className="mt-3"
              actions={memoriesFailed?.final ? null : (
                <WarningAction onClick={retryRaceMemories} disabled={savingMemories}>
                  {savingMemories ? 'A guardar…' : 'Tentar de novo'}
                </WarningAction>
              )}
            >
              {memoriesFailed?.final
                ? `A corrida ficou guardada. ${memoriesFailed.text} Troca a imagem e guarda outra vez.`
                : `A corrida ficou guardada. O que não consegui foi guardar ${memoriesOn ? 'as memórias da prova' : 'o diploma'}. Podes tentar outra vez sem perder nada.`}
            </Warning>
            </div>
          )}
        </>)}
        </>)}

        {runIdToEdit && (
          <div className="pt-1 pb-2">
            <Button
              type="button"
              variant="light-danger"
              className="w-full text-xs"
              onClick={() => setShowRemoveRecord(true)}
              disabled={isSubmitting}
              data-testid="race-record-remove-button"
            >
              Eliminar registo
            </Button>
            <p className="text-[11px] mt-1.5 text-center" style={{ color: 'var(--text-4)' }}>
              A prova fica na agenda, por registar.
            </p>
          </div>
        )}
        <RaceRemoveDialog
          mode="registo"
          isOpen={showRemoveRecord}
          race={raceEvent}
          runId={runIdToEdit}
          onClose={() => setShowRemoveRecord(false)}
          onCleared={handleRecordRemoved}
        />
      </div>
    );
  };

  const renderCorridaForm = () => {

    // O cabeçalho, a espera e o erro da análise e o formulário bloqueado são
    // do RegistrationShell; aqui ficam os campos do treino, um cartão por
    // passo (RegistrationSection — soluções A + B, 2026-10-20). O que separa
    // os blocos é o cartão e o espaço, não uma linha.
    // As peças em constantes: o v2 muda a ordem (o print primeiro), não os campos.
    const planBanner = pendingRunItems.length > 0 && (
            <PlanPrefillBanner
              items={pendingRunItems}
              describe={describeRunItem}
              chosenId={planChoice?.mode === 'plano' ? planChoice.id : null}
              mode={planChoice?.mode || null}
              onUse={handleUseRunPlan}
              onFree={handleFreeRun}
              onChange={handleChangeRunPlan}
              dayLabel={runDate === todayISO() ? 'hoje' : formatDay(runDate)}
              accent="var(--mod-corrida-to)"
              // Na corrida o treino livre só risca o do dia se for do mesmo tipo
              // (runMatchesPlanItem): uma caminhada não é o contínuo de 8 km.
              labels={{ freeMode: () => 'Treino livre: se for do tipo do plano, conto-o como o treino do dia.' }}
            />
    );

    // Os prints são o passo 1, como no ginásio (12.ª crítica, P2); a editar não os há, e conta-se daqui.
    const stepOf = (n) => (v2 && showToggle ? n + 1 : n);
    const kindSection = (
          <RegistrationSection step={stepOf(1)} title={`Que ${nomeReg} foi`} done={Boolean(runDate) && (!v2 || isFormDirty) /* no v2, o ✓ só depois de uma ação do atleta (4.ª crítica) */}>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Tipo de registo">
              {/* Cor via style, não pela classe: nestes botões o fundo é escuro ou
                  colorido e o texto tem de ficar branco a valer, não o --text-1
                  do resto da app. (O override global que reescrevia text-white
                  saiu no impeccable colorize — ver a tabela em globals.css.) */}
              <Chip
                active={runKind === 'treino' && !isWalkSelected}
                aria-pressed={runKind === 'treino' && !isWalkSelected}
                variant="run"
                // Pelo tipo e não por isWalkSelected: vindo de «Prova», a caminhada de antes ainda lá podia estar.
                onClick={() => { setRunKind('treino'); if (runTrainingType === WALK_TRAINING_TYPE) chooseTrainingType('continuo'); setIsFormDirty(true); }}
                className="px-3 py-1.5"
                type="button"
              >
                Treino
              </Chip>
              <Chip
                active={runKind === 'competicao'}
                aria-pressed={runKind === 'competicao'}
                variant="run"
                // Não desliga o treino do plano (revisão de 8fd41e9c, 1): voltar a «Treino» concluía o errado. Desliga-se ao gravar como prova.
                onClick={() => { setRunKind('competicao'); if (isWalkSelected) chooseTrainingType('continuo'); setIsFormDirty(true); }}
                className="px-3 py-1.5"
                type="button"
              >
                Prova
              </Chip>
              {/* Caminhada (2026-10-05): recuperação de lesão ou cirurgia, pós-prova,
                  ou quem não pode correr. Grava training_type 'caminhada' e fica
                  fora da carga de corrida (runKinds.ts). */}
              <Chip
                active={isWalkSelected}
                aria-pressed={isWalkSelected}
                variant="run"
                onClick={() => { setRunKind('treino'); chooseTrainingType(WALK_TRAINING_TYPE); setIsFormDirty(true); }}
                className="px-3 py-1.5"
                type="button"
                aria-label="Caminhada"
              >
                <span className="inline-flex items-center gap-1"><PersonStanding size={13} aria-hidden="true" /> Caminhada</span>
              </Chip>
            </div>

            {isWalkSelected ? (
              <p data-testid="nota-caminhada" className="text-[11px] text-[var(--text-3)]">
                Uma caminhada fica à parte das corridas: não conta para os km, o ritmo nem a carga de corrida. Olho para ela como recuperação.
              </p>
            ) : runKind === 'treino' ? (
              <div>
                <RunTrainingTypeHelp label="Tipo de treino" fieldId="rr-tipo-de-treino">
                  <FieldSelect
                    id="rr-tipo-de-treino"
                    value={runTrainingType}
                    onChange={e => { setRunTrainingType(e.target.value); setIsFormDirty(true); }}
                  >
                    <optgroup label="Corrida solta">
                      <option value="continuo">Corrida contínua</option>
                      <option value="longo">Rodagem longa</option>
                      <option value="recuperacao">Recuperação</option>
                    </optgroup>
                    <optgroup label="Estruturado">
                      <option value="tempo">Ritmo (Tempo)</option>
                      <option value="fartlek">Fartlek</option>
                      <option value="intervalos">Intervalos</option>
                      <option value="ativacao">Ativação pré-prova</option>
                    </optgroup>
                    <optgroup label="Trilho">
                      <option value="subidas">Subidas</option>
                      <option value="trail">Trail</option>
                      <option value="tecnico">Técnico (trilho)</option>
                    </optgroup>
                  </FieldSelect>
                  <p className="text-[11px] text-[var(--text-3)] mt-1.5">{v2 ? 'A maioria das corridas é «Corrida contínua». Só muda se for um treino estruturado.' : 'A maioria das corridas é «Corrida contínua». Só muda se for um treino estruturado.'}</p>
                  {renderFieldErrorV2(['rr-tipo-de-treino'])}
                </RunTrainingTypeHelp>
              </div>
            ) : (
              <>
                {/* "Qual prova?" — uma competição quase sempre é uma prova que
                    já está na agenda. Escolhê-la entra no modo prova (spec §3);
                    "fora da agenda" é o comportamento de sempre, para a corrida
                    de rua que ninguém marcou. Só a criar: a editar, a ligação
                    já vem de runs.race_id. */}
                {showToggle && racePickerOptions.length > 0 && (
                  <div>
                    <label htmlFor="rr-qual-prova" className="text-[11px] text-[var(--text-3)] mb-1.5 block">Qual prova?</label>
                    <FieldSelect id="rr-qual-prova"
                      value={raceId || ''}
                      onChange={e => applyRaceSelection(e.target.value || null)}
                    >
                      <option value="">Prova fora da agenda</option>
                      {racePickerOptions.map(ev => (
                        <option key={ev.id} value={ev.id}>{`${ev.name} · ${formatDatePTShort(ev.date)}`}</option>
                      ))}
                    </FieldSelect>
                  </div>
                )}

                <div>
                  <label htmlFor="rr-disciplina" className="text-[11px] text-[var(--text-3)] mb-1.5 block">Disciplina</label>
                  <FieldSelect id="rr-disciplina"
                    value={completedRaceType}
                    onChange={e => { setCompletedRaceType(e.target.value); setIsFormDirty(true); }}
                  >
                    {COMPLETED_RACE_TYPES.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
                  </FieldSelect>
                  {renderFieldErrorV2(['rr-disciplina'])}
                </div>
              </>
            )}

            {/* Data · Hora — a hora ao lado da data, opcional. É ela que diz à
                Carol que se treinou às 22:30 (sono) ou à hora da prova na
                última semana (specs/plano-de-prova.md, "A véspera e a hora"). */}
            <div className="grid grid-cols-2 gap-2">
              <div className="min-w-0">
                <label htmlFor="rr-data-da-corrida" className="text-[11px] text-[var(--text-3)] mb-1.5 block">{`Data da ${nomeReg}`}</label>
                <FieldInput id="rr-data-da-corrida" problem={runDateProblem}
                  type="date"
                  value={runDate}
                  max={todayISO()}
                  onChange={e => { dateTouchedRef.current = true; setRunDate(e.target.value); setReadDateAsk(null); if (planChoice) handleChangeRunPlan(); setIsFormDirty(true); }}
                />
              </div>
              <div className="min-w-0">
                <label htmlFor="rr-hora-da-corrida" className="text-[11px] text-[var(--text-3)] mb-1.5 block">Hora</label>
                <FieldInput id="rr-hora-da-corrida"
                  type="time"
                  problem={runHourProblem}
                  value={runStartTime}
                  onChange={e => { setRunStartTime(e.target.value); setIsFormDirty(true); }}
                />
              </div>
            </div>
          </RegistrationSection>
    );

    const nameField = (
          <div>
            <label htmlFor="rr-nome-da-corrida" className="text-[11px] text-[var(--text-3)] mb-1.5 block">{`Nome da ${nomeReg}`}</label>
            <FieldInput id="rr-nome-da-corrida"
              type="text"
              value={runName}
              onChange={e => { setRunName(e.target.value); setIsFormDirty(true); }}
            />
            <p className="text-[11px] text-[var(--text-3)] mt-1.5">Sugestão automática, muda se quiseres.</p>
            {renderFieldErrorV2(['rr-nome-da-corrida'])}
          </div>
    );

    const numbersSection = (
          /* Os números: os prints (opcionais) e logo a seguir os campos,
              sempre à vista — "Ler os prints" enche os que estiverem vazios.
              No v2 os prints saem daqui: vão para o topo do ecrã. */
          <RegistrationSection step={stepOf(2)} title="Os números" done={Number(runDistance) > 0 && !distanceProblemV2 && parseDurationToSeconds(runDuration) > 0 && !raceTimeBlock()}>
            {showToggle && !v2 && renderPhotoBlock()}
            {renderEditPhotos(false)}
            {renderCoreMetrics(false)}
            {/* Competition Specifics */}
            {runKind === 'competicao' && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="rr-tempo-oficial" className="text-[11px] text-[var(--text-3)] block mb-1">{'Tempo oficial'}</label>
                  <DurationInput id="rr-tempo-oficial" placeholder="ex: 1:45:00" value={officialTime} onChange={(v) => { setOfficialTime(v); setIsFormDirty(true); }}
                    onBlur={() => setTimeTouched(t => ({ ...t, official: true, saving: false }))}
                    data-problem={officialTimeProblem()?.message} aria-invalid={timeTouched.official && !!officialTimeProblem() ? true : undefined}
                    aria-describedby={timeTouched.official && officialTimeProblem() ? 'rr-tempo-oficial-erro' : undefined} />
                  {timeTouched.official && renderTimeProblem(officialTimeProblem(), 'rr-tempo-oficial-erro', (v) => { setOfficialTime(v); setIsFormDirty(true); })}
                  {renderFieldErrorV2(['rr-tempo-oficial'])}
                </div>
                <div>
                  <label htmlFor="rr-posicao" className="text-[11px] text-[var(--text-3)] block mb-1">Posição</label>
                  <FieldInput id="rr-posicao" problem={positionProblem(position, isRaceMode ? participants : null, savedForm)} type="number" placeholder="ex: 12" value={position} onChange={e => { setPosition(e.target.value); setIsFormDirty(true); }}  />
                </div>
              </div>
            )}

            {nameField}
          </RegistrationSection>
    );

    const restSections = (
      <>
          <RegistrationSection step={stepOf(3)} title="Como te sentiste" optional>
            {renderEffortField(false)}
            {renderShoesField(false)}
            {renderNotesField(false)}
          </RegistrationSection>

          {/* Voltas e estrutura: os parciais em qualquer corrida; a estrutura
              da sessão só nos treinos de repetições. */}
          <RegistrationSection step={stepOf(4)} title="Parciais e estrutura" optional>
            {renderRepeatStructure(false)}
            {renderSplits(false)}
          </RegistrationSection>

          <RegistrationSection step={stepOf(5)} title="Fisiologia e relógio" optional>
            {v2 ? renderStep5MoreV2(
              <>
                {renderWatchMetrics(false)}
                {renderHrZones(false)}
              </>,
            ) : (
              <>
                {renderWatchMetrics(false)}
                {renderHrZones(false)}
              </>
            )}
          </RegistrationSection>

          {renderCarolIntervention()}
      </>
    );

    // Design v2: o print do relógio primeiro (o atalho), o que a Carol leu, e só depois o
    // tipo, a data e a hora (já preenchidos pela leitura) e o resto do formulário de sempre.
    /* Design v2 (P2a): antes da leitura, só o print (o ecrã é dele) e o «Preencher à mão». */
    if (v2Stage === 'shot') {
      return (
        <div className="v2-screen v2-reg v2-runreg-shotstage" data-testid="run-registration-v2">
          {renderPhotoBlockV2()}
          {renderManualLinkV2()}
        </div>
      );
    }
    /* Depois da leitura: a distância, o tempo e o ritmo em grande para confirmar, o tipo, a data e
       a hora, e o que é do relógio fechado em «Mais dados do relógio». Os mesmos campos e estado. */
    if (v2Stage === 'confirm') {
      return (
        <div className="v2-screen v2-reg" data-testid="run-registration-v2">
          {renderPhotoBlockV2()}
          {renderConfirmV2()}
          {/* O nome é obrigatório: fica à vista, nunca dentro do «Mais dados do relógio» fechado
             (o aviso de nome em falta apontava para um campo escondido). */}
          <div className="v2-runreg-name" data-testid="v2-reg-name">{nameField}</div>
          {kindSection}
          {planBanner}
          <RegistrationSection step={3} title="Como te sentiste" optional>
            {renderEffortField(false)}
            {renderShoesField(false)}
            {renderNotesField(false)}
          </RegistrationSection>
          {renderMoreV2(
            <>
              <RegistrationSection step={4} title="Parciais e estrutura" optional>
                {renderRepeatStructure(false)}
                {renderSplits(false)}
              </RegistrationSection>
              <RegistrationSection step={5} title="Fisiologia e relógio" optional>
                {renderWatchMetrics(false)}
                {renderHrZones(false)}
              </RegistrationSection>
            </>,
          )}
        </div>
      );
    }
    if (v2) {
      return (
        <div className="v2-screen v2-reg" data-testid="run-registration-v2">
          {showToggle && renderPhotoBlockV2()}
          {planBanner}
          {kindSection}
          {numbersSection}
          {restSections}
        </div>
      );
    }

    return (
      <>
        {planBanner}
        {kindSection}
        {numbersSection}
        {restSections}
      </>
    );
  };

  /* Design v2: o print grande, as perguntas da Carol e o painel com o que ela leu. As mesmas
     fotos, o mesmo handler de leitura e o mesmo input (addPhotoInputRef) do renderPhotoBlock. */
  function renderPhotoBlockV2() {
    const showReadOut = readOut && readState && readState.count === runPhotos.length;
    const typeLabel = readOut?.training_type
      ? RUN_TRAINING_TYPES.find((t) => t.key === readOut.training_type)?.label || null
      : null;
    const block = (
      <div className="v2-reg-lead" data-testid="v2-reg-lead">
        <RunShotV2
          photos={runPhotos}
          maxPhotos={MAX_PHOTOS}
          onSelect={handlePhotoSelected}
          onRemove={removePhoto}
          onRead={handleReadRunPrints}
          readDone={!!runPhotos.length && readState?.count === runPhotos.length}
          reading={reading}
          note={readNote}
          inputRef={addPhotoInputRef}
          race={isRaceMode}
        />
        <PrintQuestions questions={printQuestions} answers={printAnswers} onChange={(a) => { setPrintAnswers(a); setIsFormDirty(true); }} />
        {renderReadDateQuestion()}
        {showReadOut && v2Stage !== 'confirm' && <RunReadOutV2 rows={readOutRows(readOut, { trainingTypeLabel: typeLabel })} />}
      </div>
    );
    if (isRaceMode || v2Stage === 'shot') return block;
    return <RegistrationSection step={1} title={`Prints da ${nomeReg}`} optional done={runPhotos.length > 0}>{block}</RegistrationSection>;
  }

  /* Os prints do relógio (foto/IA) — a matéria-prima da análise da Carol.
     Não confundir com as memórias da prova, que não passam pela IA. */
  function renderPhotoBlock() {
    return (
      <>
      <PhotoReadSection
        photos={runPhotos}
        maxPhotos={MAX_PHOTOS}
        onSelect={handlePhotoSelected}
        onRemove={removePhoto}
        // #110: a leitura faz-se sempre aqui, junto das fotos (por ler, o «Analisar» da barra fica desativado); depois de lidos, este deixa reler.
        onRead={handleReadRunPrints}
        readDone={!!runPhotos.length && readState?.count === runPhotos.length}
        reading={reading}
        note={readNote}
        inputRef={addPhotoInputRef}
        accent={isRaceMode ? 'var(--race)' : 'var(--mod-corrida-to)'}
        emptyTitle="Prints da app de corrida (opcional)"
        emptyHint="Strava, Garmin… Eu leio a distância, a duração e os splits e preencho os campos abaixo para reveres."
        // Uma linha por app conhecida, com os ecrãs que um print do resumo
        // sozinho deixa de fora — vem do catálogo (_shared/sourceApps.ts).
        emptyExtra={ecrasQueSePerdem('corrida').length ? (
          <>
            {ecrasQueSePerdem('corrida').map(({ app, ecras }) => (
              <span key={app.nome} className="block">
                No <span className="font-bold">{app.nome}</span>, junta {ecras.map((e) => e.nome).join(' e ')}: só o resumo deixa essas métricas de fora
              </span>
            ))}
          </>
        ) : null}
      />
      <PrintQuestions questions={printQuestions} answers={printAnswers} onChange={(a) => { setPrintAnswers(a); setIsFormDirty(true); }} />
      {renderReadDateQuestion()}
      </>
    );
  }

  /* «Foi a DD mmm?»: o «Sim» faz o mesmo que escolher a data à mão no campo. */
  function renderReadDateQuestion() {
    return (
      <ReadDateQuestion
        readDate={readDateAsk}
        currentDate={runDate}
        onAccept={(d) => {
          dateTouchedRef.current = true;
          setRunDate(d);
          setReadDateAsk(null);
          setReadOut((r) => (r ? { ...r, date: d } : r));
          if (planChoice) handleChangeRunPlan();
          setIsFormDirty(true);
        }}
        onKeep={() => setReadDateAsk(null)}
      />
    );
  }

  /* Tudo o que o registo manual acrescenta: os prints já carregados (a
     editar), as grelhas de métricas do relógio, as zonas de FC, a estrutura
     da sessão (só treinos de repetições) e o atalho para a Carol. Partilhado
     pelos dois layouts — em modo prova entra dentro de "O resultado".
     No modo prova entra tudo junto, cada grupo na sua caixa; no treino cada
     peça vai para o passo (RegistrationSection) a que pertence, e aí a caixa
     interior sai — o cartão do passo já é a moldura. `boxed` escolhe. */
  function renderManualDetails() {
    return (
      <>
        {renderEditPhotos()}
        {/* Design v2: sem caixas dentro do cartão do resultado; cada grupo só com o título. No
            formulário inteiro da prova, a fisiologia e o relógio (umas 30 caixas) ficam fechados
            por omissão, como no treino e nas «Outras medidas» da Avaliação (15.ª crítica, P2). */}
        {v2 && v2Stage === 'full' ? renderStep5MoreV2(
          <>
            <div className="space-y-3 mb-4">{renderWatchMetrics(false, true)}</div>
            {renderHrZones(false)}
          </>,
        ) : (
          <>
            <div className="space-y-3 mb-4">
              {renderWatchMetrics(!v2, v2)}
            </div>
            {renderHrZones(!v2)}
          </>
        )}
        {renderRepeatStructure(!v2)}
        {renderSplits(!v2)}
        {renderCarolIntervention()}
      </>
    );
  }

  /* A editar, os prints do relógio removem-se e juntam-se (pedido
     2026-09-13: um print errado, ou a tabela dos km que faltava);
     guardar reanalisa a corrida pelo conjunto final. */
  function renderEditPhotos(spaced = true) {
    if (!runIdToEdit) return null;
    return (
            <div className={spaced ? 'mb-4' : undefined} data-testid="edit-run-photos">
              <label className="text-[11px] text-[var(--text-3)] mb-1.5 block">Prints do relógio</label>
              {runPhotos.length > 0 && (
                <div className="grid grid-cols-3 gap-2 mb-2">
                  {runPhotos.map((p, i) => (
                    <div key={p.path || `novo-${i}`} className="relative aspect-square">
                      <img src={p.url || p.dataUrl} className="w-full h-full object-cover rounded-xl border border-[var(--border-glass)]" alt={`Print ${i+1}`} />
                      {serverPhotosLoaded && (
                        <button type="button" onClick={() => removePhoto(i)} aria-label={`Remover print ${i + 1}`} className="v2-act is-icon is-over">
                          <X size={18} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {!serverPhotosLoaded && !serverPhotosFailed && originalPhotoPathsRef.current.length > 0 && (
                <p className="text-[11px] mb-2" style={{ color: 'var(--text-4)' }}>A carregar os prints…</p>
              )}
              {!serverPhotosLoaded && serverPhotosFailed && (
                <div role="alert" data-testid="run-edit-prints-failed" className="flex items-center gap-2 mb-2">
                  <p className="text-[11px] flex-1" style={{ color: 'var(--danger)' }}>Não consegui carregar os prints.</p>
                  <button type="button" className="v2-btn is-quiet is-sm is-auto mt-0 shrink-0" onClick={() => loadServerPhotos(originalPhotoPathsRef.current)}>
                    Tentar de novo
                  </button>
                </div>
              )}
              {serverPhotosLoaded && runPhotos.length < MAX_PHOTOS && (
                // Neutro (19.ª crítica, P2): na corrida nova o mesmo botão já o era.
                <label data-testid="run-edit-add-prints" className="flex items-center justify-center gap-2 border-2 border-dashed border-[var(--v2-ctl-bd)] rounded-xl py-3 text-center cursor-pointer hover:bg-[var(--surface-glass-hover)] transition min-h-[44px] focus-within:ring-2 focus-within:ring-[var(--v2-focus)]">
                  <input ref={editPhotoInputRef} type="file" accept="image/*" multiple className="sr-only" onChange={handlePhotoSelected} />
                  <ImagePlus className="w-4 h-4" style={{ color: 'var(--v2-ink)' }} aria-hidden="true" />
                  <span className="text-[12px] font-bold" style={{ color: 'var(--v2-ink)' }}>{runPhotos.length ? 'Juntar outro print' : 'Juntar prints'}</span>
                </label>
              )}
              <p className="text-[11px] mt-1.5" style={{ color: 'var(--text-4)' }}>
                Remover ou juntar prints reanalisa a corrida pelas imagens ao guardar.
              </p>
            </div>
    );
  }

  /* Um grupo de métricas do relógio: em caixa (modo prova) ou só com o
     subtítulo (treino, dentro do passo "Fisiologia e relógio"). Sem título,
     o grupo é o primeiro do passo e o título do passo já o nomeia. */
  function metricGroup(title, grid, boxed) {
    if (boxed) {
      return (
            <div className="rounded-xl border border-[var(--border-glass)] bg-[var(--surface-glass)] text-white p-3">
              <p className="text-[12px] font-bold text-[var(--text-3)] mb-2.5 flex items-center justify-between">
                <span>{title}</span>
                <span className="text-[11px] font-normal text-[var(--text-3)]">opcional</span>
              </p>
              {grid}
            </div>
      );
    }
    return (
      <div>
        {title && <p className="text-[12px] font-bold text-[var(--text-3)] mb-2.5">{title}</p>}
        {grid}
      </div>
    );
  }

  function renderWatchMetrics(boxed, flatTitled = false) {
    return (
      <>
        {metricGroup(boxed ? 'Fisiologia & Relógio' : (flatTitled ? 'Fisiologia e relógio' : null), (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="rr-desnivel-subida-m" className="text-[11px] font-semibold text-[var(--text-3)] block mb-1">{lbl('Subida total (m)', 'Subida total (metros)')}</label>
                  <FieldInput id="rr-desnivel-subida-m" problem={valueProblem('elevation_m', elevationGain, savedForm?.elevationGain)} 
                    number="metros" placeholder={lbl('ex.: 120', 'ex.: 120')} 
                    value={elevationGain} onChange={e=>{setElevationGain(e.target.value); setIsFormDirty(true);}} 
                  />
                </div>
                <div>
                  <label htmlFor="rr-desnivel-descida-m" className="text-[11px] font-semibold text-[var(--text-3)] block mb-1">{lbl('Descida total (m)', 'Descida total (metros)')}</label>
                  <FieldInput id="rr-desnivel-descida-m" problem={valueProblem('elevation_m', elevationLoss, savedForm?.elevationLoss)} 
                    number="metros" placeholder={lbl('ex.: 80', 'ex.: 80')} 
                    value={elevationLoss} onChange={e=>{setElevationLoss(e.target.value); setIsFormDirty(true);}} 
                  />
                </div>
                <div>
                  <label htmlFor="rr-cadencia-media-spm" className="text-[11px] font-semibold text-[var(--text-3)] block mb-1">{lbl('Cadência média (spm)', 'Cadência média (passos por minuto)')}</label>
                  <FieldInput id="rr-cadencia-media-spm" problem={valueProblem('cadence_spm', cadence, savedForm?.cadence)}
                    type="number" placeholder={lbl('ex.: 158', 'ex.: 158')}
                    value={cadence} onChange={e=>{setCadence(e.target.value); setIsFormDirty(true);}}
                  />
                </div>
                <div>
                  <label htmlFor="rr-cadencia-max-spm" className="text-[11px] font-semibold text-[var(--text-3)] block mb-1">{lbl('Cadência máx (spm)', 'Cadência máxima (passos por minuto)')}</label>
                  <FieldInput id="rr-cadencia-max-spm" problem={valueProblem('cadence_spm', maxCadence, savedForm?.maxCadence)}
                    type="number" placeholder={lbl('ex.: 175', 'ex.: 175')}
                    value={maxCadence} onChange={e=>{setMaxCadence(e.target.value); setIsFormDirty(true);}}
                  />
                </div>
                <div>
                  <label htmlFor="rr-calorias-kcal" className="text-[11px] font-semibold text-[var(--text-3)] block mb-1">{lbl('Calorias (kcal)', 'Calorias (quilocalorias)')}</label>
                  <FieldInput id="rr-calorias-kcal" problem={valueProblem('calories_kcal', calories, savedForm?.calories)}
                    number="metros" placeholder={lbl('ex.: 450', 'ex.: 450')}
                    value={calories} onChange={e=>{setCalories(e.target.value); setIsFormDirty(true);}} 
                  />
                </div>
                <div>
                  <label htmlFor="rr-vo2-max" className="text-[11px] font-semibold text-[var(--text-3)] block mb-1">{lbl('VO2 máx', 'VO2 máximo')}</label>
                  <FieldInput id="rr-vo2-max" problem={valueProblem('vo2_max', vo2Max, savedForm?.vo2Max)} 
                    number="decimal" placeholder={lbl('ex.: 48.5', 'ex.: 48,5')} 
                    value={vo2Max} onChange={e=>{setVo2Max(e.target.value); setIsFormDirty(true);}} 
                  />
                </div>
                <div>
                  <label htmlFor="rr-fc-media-bpm" className="text-[11px] font-semibold text-[var(--text-3)] block mb-1">{lbl('FC média (bpm)', 'Frequência cardíaca média (batimentos por minuto)')}</label>
                  <FieldInput id="rr-fc-media-bpm" problem={valueProblem('heart_rate_bpm', avgHeartRate, savedForm?.avgHeartRate)} 
                    type="number" placeholder={lbl('ex.: 142', 'ex.: 142')} 
                    value={avgHeartRate} onChange={e=>{setAvgHeartRate(e.target.value); setIsFormDirty(true);}} 
                  />
                </div>
                <div>
                  <label htmlFor="rr-fc-maxima-bpm" className="text-[11px] font-semibold text-[var(--text-3)] block mb-1">{lbl('FC máxima (bpm)', 'Frequência cardíaca máxima (batimentos por minuto)')}</label>
                  <FieldInput id="rr-fc-maxima-bpm" problem={valueProblem('heart_rate_bpm', maxHeartRate, savedForm?.maxHeartRate) || hrOrderProblem} 
                    type="number" placeholder={lbl('ex.: 172', 'ex.: 172')} 
                    value={maxHeartRate} onChange={e=>{setMaxHeartRate(e.target.value); setIsFormDirty(true);}} 
                  />
                </div>
                <div>
                  <label htmlFor="rr-fc-limiar-aerobio-bpm" className="text-[11px] font-semibold text-[var(--text-3)] block mb-1">{lbl('FC Limiar Aeróbio (bpm)', 'Limiar aeróbio (batimentos por minuto)')}</label>
                  <FieldInput id="rr-fc-limiar-aerobio-bpm" problem={valueProblem('heart_rate_bpm', aerobicThreshold, savedForm?.aerobicThreshold)} 
                    type="number" placeholder={lbl('ex.: 145', 'ex.: 145')} 
                    value={aerobicThreshold} onChange={e=>{setAerobicThreshold(e.target.value); setIsFormDirty(true);}} 
                  />
                </div>
                <div>
                  <label htmlFor="rr-fc-limiar-anaerobio-bpm" className="text-[11px] font-semibold text-[var(--text-3)] block mb-1">{lbl('FC Limiar Anaeróbio (bpm)', 'Limiar anaeróbio (batimentos por minuto)')}</label>
                  <FieldInput id="rr-fc-limiar-anaerobio-bpm" problem={valueProblem('heart_rate_bpm', anaerobicThreshold, savedForm?.anaerobicThreshold)} 
                    type="number" placeholder={lbl('ex.: 165', 'ex.: 165')} 
                    value={anaerobicThreshold} onChange={e=>{setAnaerobicThreshold(e.target.value); setIsFormDirty(true);}} 
                  />
                </div>
              </div>
        ), boxed)}
        {metricGroup(boxed ? 'Biomecânica de Corrida' : 'Biomecânica', (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="rr-contacto-solo-ms" className="text-[11px] font-semibold text-[var(--text-3)] block mb-1">{lbl('Contacto Solo (ms)', 'Contacto com o solo (milissegundos)')}</label>
                  <FieldInput id="rr-contacto-solo-ms" problem={valueProblem('ground_contact_ms', groundContactTime, savedForm?.groundContactTime)} 
                    type="number" placeholder={lbl('ex.: 215', 'ex.: 215')} 
                    value={groundContactTime} onChange={e=>{setGroundContactTime(e.target.value); setIsFormDirty(true);}} 
                  />
                </div>
                <div>
                  <label htmlFor="rr-tempo-de-voo-ms" className="text-[11px] font-semibold text-[var(--text-3)] block mb-1">{lbl('Tempo de Voo (ms)', 'Tempo de voo (milissegundos)')}</label>
                  <FieldInput id="rr-tempo-de-voo-ms" problem={valueProblem('flight_time_ms', flightTime, savedForm?.flightTime)} 
                    type="number" placeholder={lbl('ex.: 190', 'ex.: 190')} 
                    value={flightTime} onChange={e=>{setFlightTime(e.target.value); setIsFormDirty(true);}} 
                  />
                </div>
                <div>
                  <label htmlFor="rr-oscilacao-vertical-cm" className="text-[11px] font-semibold text-[var(--text-3)] block mb-1">{lbl('Oscilação Vertical (cm)', 'Oscilação vertical (centímetros)')}</label>
                  <FieldInput id="rr-oscilacao-vertical-cm" problem={valueProblem('vertical_oscillation_cm', verticalOscillation, savedForm?.verticalOscillation)} 
                    number="decimal" placeholder={lbl('ex.: 8.5', 'ex.: 8,5')} 
                    value={verticalOscillation} onChange={e=>{setVerticalOscillation(e.target.value); setIsFormDirty(true);}} 
                  />
                </div>
                <div>
                  <label htmlFor="rr-assimetria" className="text-[11px] font-semibold text-[var(--text-3)] block mb-1">{lbl('Assimetria (%)', 'Assimetria (percentagem)')}</label>
                  <FieldInput id="rr-assimetria" problem={valueProblem('asymmetry_pct', asymmetryPct, savedForm?.asymmetryPct)} 
                    number="decimal" placeholder={lbl('ex.: 48.2', 'ex.: 48,2')} 
                    value={asymmetryPct} onChange={e=>{setAsymmetryPct(e.target.value); setIsFormDirty(true);}} 
                  />
                </div>
                <div>
                  <label htmlFor="rr-rigidez-perna-kn-m" className="text-[11px] font-semibold text-[var(--text-3)] block mb-1">{lbl('Rigidez Perna (kN/m)', 'Rigidez da perna (quilonewtons por metro)')}</label>
                  <FieldInput id="rr-rigidez-perna-kn-m" problem={valueProblem('leg_stiffness', legStiffness, savedForm?.legStiffness)} 
                    number="decimal" placeholder={lbl('ex.: 11.5', 'ex.: 11,5')} 
                    value={legStiffness} onChange={e=>{setLegStiffness(e.target.value); setIsFormDirty(true);}} 
                  />
                </div>
                <div>
                  <label htmlFor="rr-pace-max-min-km" className="text-[11px] font-semibold text-[var(--text-3)] block mb-1">{lbl('Pace máx (min/km)', 'Ritmo máximo (minutos por quilómetro)')}</label>
                  <FieldInput id="rr-pace-max-min-km" problem={paceProblem(maxPace, parsePaceToSeconds(savedForm?.maxPace))} 
                    type="text" placeholder={lbl('ex.: 4:15', 'ex.: 4:15')} 
                    value={maxPace} onChange={e=>{setMaxPace(e.target.value); setIsFormDirty(true);}} 
                  />
                </div>
              </div>
        ), boxed)}
        {metricGroup(boxed ? 'Hidratação & Atividade' : 'Hidratação e atividade', (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="rr-perda-transpiracao-ml" className="text-[11px] font-semibold text-[var(--text-3)] block mb-1">{lbl('Perda transpiração (ml)', 'Perda por transpiração (mililitros)')}</label>
                  <FieldInput id="rr-perda-transpiracao-ml" problem={valueProblem('sweat_loss_ml', sweatLossMl, savedForm?.sweatLossMl)} 
                    number="metros" placeholder={lbl('ex.: 850', 'ex.: 850')} 
                    value={sweatLossMl} onChange={e=>{setSweatLossMl(e.target.value); setIsFormDirty(true);}} 
                  />
                </div>
                <div>
                  <label htmlFor="rr-passos-totais" className="text-[11px] font-semibold text-[var(--text-3)] block mb-1">Passos totais</label>
                  <FieldInput id="rr-passos-totais" problem={valueProblem('total_steps', totalSteps, savedForm?.totalSteps)} 
                    number="metros" placeholder={lbl('ex.: 12500', 'ex.: 12500')} 
                    value={totalSteps} onChange={e=>{setTotalSteps(e.target.value); setIsFormDirty(true);}} 
                  />
                </div>
              </div>
        ), boxed)}
      </>
    );
  }

  function renderHrZones(boxed) {
    return (
            <div role="group" aria-labelledby="rr-zonas-titulo" className={boxed ? 'rounded-xl border border-[var(--border-glass)] bg-[var(--surface-glass)] text-white p-3 mb-4' : undefined}>
              <div className="flex items-center justify-between mb-2">
                <p id="rr-zonas-titulo" className="text-[12px] font-bold text-[var(--text-3)]">{lbl('Zonas de FC (tempo em cada zona)', 'Zonas de frequência cardíaca (tempo em cada zona)')}</p>
                <AddButton
                  onClick={() => {
                    const i = hrZones.length;
                    setHrZones([...hrZones, { zone: '', minutes: '' }]); setIsFormDirty(true);
                    // O foco vai à zona nova, como nas parciais (19.ª crítica).
                    setTimeout(() => document.getElementById(`rr-zona-z-${i}`)?.focus(), 0);
                  }}
                  variant="run"
                  type="button"
                  // Design v2: em texto normal, não em maiúsculas.
                  className={v2 ? 'normal-case tracking-normal' : undefined}
                >
                  Adicionar zona
                </AddButton>
              </div>
              {hrZones.length === 0 ? (
                <p className="text-[11px] text-[var(--text-3)]">Sem zonas ainda: usa «Adicionar zona» para cada uma que o relógio mostrar.</p>
              ) : (
                hrZones.map((z, idx) => (
                  <FieldRow key={rowKey(z)} ids={[`rr-zona-min-${idx}`]} className="flex items-center gap-1.5">{(report) => (<>
                    <FieldSelect 
                      id={`rr-zona-z-${idx}`}
                      aria-label={`Zona de FC na linha ${idx + 1}`}
                      value={z.zone} 
                      onChange={e => { const copy = [...hrZones]; copy[idx].zone = e.target.value; setHrZones(copy); setIsFormDirty(true); }} 
                    >
                      <option value="">Zona</option>
                      {[1,2,3,4,5].map(n => <option key={n} value={n}>Z{n}</option>)}
                    </FieldSelect>
                    <FieldInput 
                      id={`rr-zona-min-${idx}`} onProblem={report(`rr-zona-min-${idx}`)}
                      type="number" placeholder="Minutos" 
                      aria-label={`Minutos na linha ${idx + 1}`}
                      problem={valueProblem('zone_minutes', z.minutes, savedForm?.hrZones?.[idx]?.minutes) || hrZoneRowProblem(idx)}
                      value={z.minutes} 
                      onChange={e => { const copy = [...hrZones]; copy[idx].minutes = e.target.value; setHrZones(copy); setIsFormDirty(true); }} 
                    />
                    <button 
                      onClick={(e) => {
                        const grupo = e.currentTarget.closest('[role="group"]');
                        const tirada = hrZones[idx]; const textos = rowDraftTexts(draftTexts, ['rr-zona-min-'], idx);
                        setHrZones(hrZones.filter((_, i) => i !== idx)); setIsFormDirty(true);
                        shiftDraftTexts(draftTexts, ['rr-zona-min-'], idx, hrZones.length);
                        linhaTirada('Zona removida.', () => {
                          const agora = liveForm.current.hrZones || [];
                          insertDraftTexts(draftTextsRef.current, ['rr-zona-min-'], idx, agora.length, textos);
                          setHrZones([...agora.slice(0, idx), tirada, ...agora.slice(idx)]); setIsFormDirty(true);
                        });
                        focusAfterRemove({ scope: grupo, prefix: 'Remover zona ', index: idx, fallback: () => grupo?.querySelector('button') });
                      }} 
                      type="button" 
                      aria-label={`Remover zona ${idx + 1}`}
                      className="v2-act is-icon"
                    >
                      <X size={18} aria-hidden="true" />
                    </button>
                  </>)}</FieldRow>
                ))
              )}
              {zonasAviso && <p data-testid="rr-zonas-aviso" className="text-[12px] text-[var(--text-2)] mt-1.5">{zonasAviso}</p>}
            </div>
    );
  }

  function renderRepeatStructure(boxed) {
    if (!(runKind === 'treino' && isRepeatType)) return null;
    return (
            <div className={boxed ? 'bg-[var(--surface-glass)] rounded-xl p-3 border border-[var(--border-glass)] text-white mb-4' : undefined}>
              <p className="text-[12px] font-semibold text-[var(--text-3)] mb-2">Estrutura da sessão</p>
              <div className="grid grid-cols-2 gap-2 mb-3">
                <div>
                  <label htmlFor="rr-aquecimento-min" className="text-[11px] text-[var(--text-3)] block mb-1">Aquecimento (min)</label>
                  <FieldInput id="rr-aquecimento-min" problem={valueProblem('warmup_min', warmupMinutes, savedForm?.warmupMinutes)} type="number" value={warmupMinutes} onChange={e => { setWarmupMinutes(e.target.value); setIsFormDirty(true); }}  />
                </div>
                <div>
                  <label htmlFor="rr-recuperacao-seg" className="text-[11px] text-[var(--text-3)] block mb-1">Recuperação (seg)</label>
                  <FieldInput id="rr-recuperacao-seg" problem={valueProblem('recovery_s', recoverySeconds, savedForm?.recoverySeconds)} type="number" value={recoverySeconds} onChange={e => { setRecoverySeconds(e.target.value); setIsFormDirty(true); }}  />
                </div>
              </div>
            </div>
    );
  }

  /* Parciais — em qualquer corrida (2026-09-29): a analyze-run lê-os
     dos prints em qualquer tipo e o aviso de métricas em falta pede-os,
     mas o editor só aparecia nos treinos de repetições. Mesmo desenho
     das Zonas de FC: título a 12px em negrito, grupo com nome para
     leitores de ecrã e frase de ajuda quando vazio. */
  // Uma parcial já gravada em que ninguém mexeu não trava.
  // Num rascunho antigo, sem `from`, vale a gravada com os mesmos números.
  const parcialGravada = (s) => (s.from != null ? savedForm?.splits?.[s.from]
    : savedForm?.splits?.find((g) => Number(g.distance_km) === Number(s.distance_km) && g.minutes === s.minutes)) || null;
  const kmIgual = (s) => !!parcialGravada(s) && Number(parcialGravada(s).distance_km) === Number(s.distance_km);
  const tempoIgual = (s) => !!parcialGravada(s) && parcialGravada(s).minutes === s.minutes;
  // A soma das parciais diz-se na última com distância (18.ª crítica, P2); as gravadas iguais não travam.
  const ultimaParcialComKm = splits.every(kmIgual) ? -1 : splits.reduce((u, s, i) => (String(s.distance_km ?? '').trim() ? i : u), -1);
  // E a soma dos tempos, na última com tempo (19.ª crítica, como a das distâncias).
  const ultimaParcialComTempo = splits.every(tempoIgual) ? -1 : splits.reduce((u, s, i) => (String(s.minutes ?? '').trim() ? i : u), -1);
  function renderSplits(boxed) {
    return (
          <div role="group" aria-labelledby="rr-parciais-titulo" className={boxed ? 'bg-[var(--surface-glass)] rounded-xl p-3 border border-[var(--border-glass)] text-white mb-4' : undefined}>
            <div className="flex items-center justify-between mb-2">
              <p id="rr-parciais-titulo" className="text-[12px] font-bold text-[var(--text-3)]">Parciais (voltas)</p>
              <AddButton
                onClick={() => {
                  const i = splits.length;
                  setSplits([...splits, { distance_km: '', minutes: '' }]);
                  setIsFormDirty(true);
                  // O foco vai à parcial nova, e não fica no botão (18.ª crítica).
                  setTimeout(() => document.getElementById(`rr-parcial-km-${i}`)?.focus(), 0);
                }}
                variant="run"
                type="button"
                // Design v2: em texto normal, não em maiúsculas.
                className={v2 ? 'normal-case tracking-normal' : undefined}
              >
                Adicionar parcial
              </AddButton>
            </div>
            {splits.length === 0 ? (
              <p className="text-[11px] text-[var(--text-3)]">{v2 ? 'Sem parciais ainda: usa «Adicionar parcial» para cada volta que o relógio mostrar.' : 'Sem parciais ainda: usa «Adicionar parcial» para cada volta que o relógio mostrar.'}</p>
            ) : splits.map((s, i) => (
              <FieldRow key={rowKey(s)} ids={[`rr-parcial-km-${i}`, `rr-parcial-tempo-${i}`]} className="flex gap-1 items-center">{(report) => (<>
                <span className="text-[11px] text-[var(--text-3)] w-3">{i+1}.</span>
                <FieldInput id={`rr-parcial-km-${i}`} onProblem={report(`rr-parcial-km-${i}`)} number="decimal" placeholder="km" aria-label={`Distância da parcial ${i + 1} (km)`} problem={valueProblem('split_km', s.distance_km, parcialGravada(s)?.distance_km) || (kmIgual(s) ? null : splitOverRunProblem({ splitKm: s.distance_km, runKm: runDistance }) || (i === ultimaParcialComKm ? splitsSumProblem({ splits, runKm: runDistance }) : null))} value={s.distance_km} onChange={e => { const newSplits = [...splits]; newSplits[i].distance_km = e.target.value; setSplits(newSplits); setIsFormDirty(true); }} className="w-20! shrink-0" />
                <FieldInput id={`rr-parcial-tempo-${i}`} onProblem={report(`rr-parcial-tempo-${i}`)} type="text" placeholder="Tempo" aria-label={`Tempo da parcial ${i + 1}`} problem={splitTimeProblem(s.minutes, parcialGravada(s)?.minutes) || (tempoIgual(s) && kmIgual(s) ? null : splitOverTimeProblem({ splitText: s.minutes, runSeconds: parseDurationToSeconds(runDuration) }) || splitPaceProblem({ splitText: s.minutes, splitKm: s.distance_km }) || (i === ultimaParcialComTempo && !parciaisLidas ? parciaisSomaProblema : null))} value={s.minutes} onChange={e => { const newSplits = [...splits]; newSplits[i].minutes = e.target.value; setSplits(newSplits); setIsFormDirty(true); }} className="flex-1 min-w-0" />
                <button onClick={(e) => {
                  const grupo = e.currentTarget.closest('[role="group"]');
                  const tirada = splits[i]; const textos = rowDraftTexts(draftTexts, ['rr-parcial-km-', 'rr-parcial-tempo-'], i);
                  setSplits(splits.filter((_, idx) => idx !== i)); setIsFormDirty(true);
                  shiftDraftTexts(draftTexts, ['rr-parcial-km-', 'rr-parcial-tempo-'], i, splits.length);
                  linhaTirada('Parcial removida.', () => {
                    const agora = liveForm.current.splits || [];
                    insertDraftTexts(draftTextsRef.current, ['rr-parcial-km-', 'rr-parcial-tempo-'], i, agora.length, textos);
                    setSplits([...agora.slice(0, i), tirada, ...agora.slice(i)]); setIsFormDirty(true);
                  });
                  focusAfterRemove({ scope: grupo, prefix: 'Remover parcial ', index: i, fallback: () => grupo?.querySelector('button') });
                }} type="button"
                  aria-label={`Remover parcial ${i + 1}`}
                  className="v2-act is-icon shrink-0"><X size={18} aria-hidden="true" /></button>
              </>)}</FieldRow>
            ))}
            {parciaisAviso && <p data-testid="rr-parciais-aviso" className="text-[12px] text-[var(--text-2)] mt-1.5">{parciaisAviso}</p>}
          </div>
    );
  }

  /* A intervenção da Carol neste registo — o mesmo componente do cartão
     e do "Registo Guardado" (2026-10-05): "Falar com a Carol" não
     dispensa e só fecha o formulário se o separador mudar de facto;
     "Dispensar" usa a chave única do tipo (utils/recordIntervention.js) —
     antes este formulário lia coach_notes || coach_analysis e o cartão
     outro campo, e a dispensa num não valia no outro. */
  function renderCarolIntervention() {
    return (
      <>
          {runIdToEdit && (
            <CarolInterventionActions
              record={runs.find(r => r.id === runIdToEdit)}
              type="run"
              onTalked={() => exit.close({ navigating: true })}
              className="mb-2"
            />
          )}
      </>
    );
  }

  latestSaveRef.current = { handleSaveCorrida };
  return (
    // --focus-ring: anel de teclado na cor do módulo (handoff, "Fidelity").
    // No modo prova o módulo é a prova, e o âmbar é dela — o anel acompanha:
    // aí o shell é só a moldura (bare), porque a prova tem o seu desenho.
    <DraftTextsContext.Provider value={draftTexts.value}>
    <RegistrationShell
      savedLock={savedLock}
      bare={isRaceMode}
      containerClassName={isRaceMode ? 'w-full max-w-lg mx-auto' : 'w-full max-w-lg mx-auto space-y-4 fade-in'}
      cardClassName="mb-10"
      accent={isRaceMode ? 'var(--race)' : 'var(--mod-corrida-to)'}
      icon={SneakerIcon}
      title={walkWords ? (runIdToEdit ? 'Editar caminhada' : 'Nova caminhada') : (runIdToEdit ? 'Editar Corrida' : 'Nova Corrida')}
      titleNote={cameFromHomePlan && planItem ? planItemWithDay(planItem) : null}
      exit={exit}
      // O limite do dia (429): o aviso de saída deixa sair e guardar o rascunho (20.ª crítica, P2).
      quota={leaveQuota(analysis.quota, quotaHit.hit)}
      stickyHeader={v2 && !isRaceMode}
      leaveMissing={leaveMissingV2}
      onBlocked={showTimeProblems}
      status={<>{resumedNote}{renderAnalysisStates()}</>}
      busy={showAnalysis}
      onSaveAndLeave={runIdToEdit ? () => handleSaveCorrida() : () => {
        if (reading) { exit.cancelLeave(); setErrorMsg('Espera que eu acabe de ler os prints.'); return; }
        handleAnalyze();
      }}
      // Com as memórias a subir pelo «Tentar de novo» também (acertos do «Guardar e sair», 2): senão o «Guardar
      // resultado» ao mesmo tempo subia o diploma, a medalha e as fotos outra vez.
      isSaving={isSubmitting || finishing || analyzingRun || savingMemories}
      confirmation={confirmation}
      primaryAction={primaryAction}
      failure={failure}
      error={{ message: errorMsg, field: fieldErrorV2?.field, fieldErrorId: 'rr-v2-erro', onClear: () => setErrorMsg(''), onRetry: failedSave && failedSave.message === errorMsg ? failedSave.retry : null, retrying: isSubmitting }}
      overlays={(
        <>
      {/* Modal Bottom Sheet para métricas em falta */}
      <MissingMetricsBottomSheet
        isOpen={showMissingMetricsSheet}
        saved={!!createdRunRef.current?.run}
        missingKeys={missingKeysList}
        sourceApp={runSourceApp}
        walk={isWalkSelected}
        onAddPhotos={() => {
          setShowMissingMetricsSheet(false);
          // Abre-se logo o seletor de ficheiros dos prints — a editar
          // (relatado 2026-09-13) e a criar (relatado 2026-09-24: antes, o
          // botão só fechava o aviso e o atleta tinha de procurar onde
          // juntar os prints).
          const input = runIdToEdit ? editPhotoInputRef.current : addPhotoInputRef.current;
          if (input) input.click();
          // Os prints que falharam não estão «a carregar» (revisão de a06a3804): diz-se o mesmo que o aviso deles.
          else if (runIdToEdit) setErrorMsg(serverPhotosLoaded ? printsFull(MAX_PHOTOS) : serverPhotosFailed ? PRINTS_FALHARAM : PRINTS_A_CARREGAR);
          else if (runPhotos.length >= MAX_PHOTOS) setErrorMsg(printsFull(MAX_PHOTOS));
        }}
        onGoManual={() => {
          setShowMissingMetricsSheet(false);
          // Design v2: o formulário inteiro abre-se primeiro (no v1 já está sempre à vista).
          setManualOpenV2(true);
          /* Design v2: se o que falta é do passo 5 (fechado por omissão), abre-o e leva o foco ao
             primeiro campo em falta, depois de o React o abrir. A distância e o tempo vão primeiro. */
          const coreEmFalta = missingKeysList.some((k) => k === 'distance_km' || k === 'duration_seconds');
          const passo5 = v2 && !coreEmFalta ? missingKeysList.map((k) => STEP5_FOCUS_IDS[k]).find(Boolean) : null;
          if (passo5) {
            setStep5OpenV2(true);
            setTimeout(() => {
              const alvo = document.getElementById(passo5);
              // Um título não leva o foco: vai para o primeiro campo ou botão do grupo dele.
              const el = alvo && !alvo.matches('input, select, textarea, button')
                ? (alvo.closest('[role="group"]')?.querySelector('input, select, textarea, button') || alvo)
                : alvo;
              el?.scrollIntoView?.({ block: 'center' });
              el?.focus?.();
            }, 0);
            return;
          }
          // Os campos já estão à vista (formulário único): leva-o até eles.
          metricsAnchorRef.current?.scrollIntoView?.({ block: 'center' });
          metricsAnchorRef.current?.querySelector?.('input')?.focus?.();
        }}
        onProceedAnyway={handleProceedAnyway}
        onClose={() => {
          setShowMissingMetricsSheet(false);
          if (emptyCreatedRunV2()) setEmptyRunPrompt({ kind: 'sheet' });
        }}
      />
      <ConfirmDeleteModal
        isOpen={!!emptyRunPrompt}
        onClose={() => finishEmptyRunPrompt(emptyRunPrompt)}
        onConfirm={deleteEmptyRun}
        isDeleting={deletingEmptyRun}
        title="Eliminar a corrida?"
        confirmLabel="Eliminar corrida"
        cancelLabel={emptyRunPrompt?.kind === 'exit' ? 'Manter e sair' : 'Manter'}
        message="A corrida ficou guardada sem distância e sem tempo. Se a mantiveres, podes completá-la depois. Eliminar não se desfaz."
      />

      {/* O mesmo diálogo do formulário da prova (RunAgenda), pela mesma razão:
          um campo obrigatório em falta tem de parar o ecrã, não ficar numa
          linha no fundo da página. */}
      {validationError && (
      <PremiumModal
        isOpen={!!validationError}
        onClose={() => setValidationError(null)}
        title="Dados Incompletos"
        subtitle="Por favor, corrige os seguintes erros:"
        icon={AlertTriangle}
        theme="warning"
        variant="dialog"
      >
        <div className="p-6 space-y-6">
          <p data-testid="run-validation-error" className="text-sm text-[var(--text-3)] leading-relaxed text-center">
            {validationError}
          </p>
          <div className="flex justify-center">
            {/* "Percebi" (era "Entendido", 2026-10-05): o mesmo nome do botão que
                fecha um aviso informativo nos cartões da Carol (convenção única). */}
            <Button
              variant="module"
              moduleColor="var(--mod-prova)"
              onClick={() => setValidationError(null)}
              className="w-full"
            >
              Percebi
            </Button>
          </div>
        </div>
      </PremiumModal>
      )}
        </>
      )}
    >
      {isRaceMode ? renderProvaForm() : renderCorridaForm()}
    </RegistrationShell>
    </DraftTextsContext.Provider>
  );
}

export default withDraftRestart(RunRegistration);
