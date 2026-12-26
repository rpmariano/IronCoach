import React, { useState, useEffect, useMemo, useRef } from 'react';
import { saveNewRecord } from '../../utils/saveResend';
import { focusFirstField } from '../../utils/usefulFocus';
import { useAppStore } from '../../store';
import { opensSavedAnalysis, reanalisou } from '../../utils/savedAnalysis';
import { isDesignV2 } from '../../utils/designV2';
import { scopedDraftKey } from '../../utils/draftScope';
import { useDraftUserId } from '../../utils/useDraftUserId';
import { supabase, invokeEdgeFunctionWithTimeout } from '../../lib/supabase';
import { ANALYZE_TIMEOUT_MS } from '../../lib/edgeTimeouts';
import { compressImage } from '../../lib/image';
import SaveRecordButton from '../shared/registration/SaveRecordButton';
import { AnalysisSkeleton, AnalysisFailure } from '../shared/AnalysisState';
import useAnalysis from '../../utils/useAnalysis';
import useQuotaHit, { leaveQuota } from '../../utils/useQuotaHit';
import { ChevronDown, ScanLine, ImagePlus } from 'lucide-react';
import { firstRecordMoment } from '../../utils/firstRecord';
import { bodyGoalMoment } from '../../utils/bodyGoal';
import Chip from '../shared/Chip';
import { todayISO } from '../../lib/utils';
import { usePersistedFormDraft, restorePersistedFormDraft, clearPersistedFormDraft, dayDraftKey } from '../../utils/formDraftPersistence';
import { normalizeStartTime, startTimeInputValue } from '../../utils/startTime';
import { usePersistedDraftMedia } from '../../utils/draftMediaPersistence';
import { ecraPrincipal } from '../../../supabase/functions/_shared/sourceApps.ts';
import CarolInterventionActions from '../shared/CarolInterventionActions';
import { DraftResumedNote, withDraftRestart } from '../shared/registration/DraftResumed';
import RegistrationSection from '../shared/registration/RegistrationSection';
import RegistrationShell, { REG_ERROR_ID, focusMissingField } from '../shared/registration/RegistrationShell';
import useRegistrationExit from '../shared/registration/useRegistrationExit';
import useSavedLock from '../shared/registration/useSavedLock';
import PhotoReadSection from '../shared/registration/PhotoReadSection';
import { FieldInput, FieldTextarea } from '../shared/registration/Field';
import { bodyMetricProblem, recordDateProblem, recordTimeProblem } from '../../utils/plausibleValues';
import { useToast } from '../shared/ToastProvider';
import { showUndoToast, useUndoToastChain } from '../shared/undoToast';
import { numberFromText, numberTextProblem } from '../../utils/numberText';
import { useClientRequestId, upsertById, readErrorText, READ_FALLBACK_TEXT } from '../../utils/clientRequestId';
import { saveError, saveRefusal, reportSaveFailure, saveFailureMessage, isNoRetryError } from '../../utils/saveFailure';
import { printsNeedRead, AwaitingReadAction, BlockedAction, NOTHING_CHANGED_TEXT } from '../shared/registration/printsGate';
import { PrintQuestions, questionsPayload, readQuestions } from '../shared/CarolQuestionsForm';
import '../../styles/v2-bodyreg.css';
import { sameAccount } from '../../utils/accountScope';
import { printsFull, printsLeftOut } from '../../utils/printsText';

const BODY_METRICS = [
  { key:'weight_kg',            label:'Peso',              unit:'kg',   dec:1 },
  { key:'bmi',                  label:'IMC',               unit:'',     dec:1 },
  { key:'body_fat_pct',         label:'Gordura corporal',  unit:'%',    dec:1 },
  { key:'skeletal_muscle_pct',  label:'Músculo esquelético', unit:'%',  dec:1 },
  { key:'muscle_mass_kg',       label:'Massa muscular',    unit:'kg',   dec:1 },
  { key:'body_water_pct',       label:'Água corporal',     unit:'%',    dec:1 },
  { key:'protein_pct',          label:'Proteína',          unit:'%',    dec:1 },
  { key:'bone_mass_kg',         label:'Massa óssea',       unit:'kg',   dec:1 },
  { key:'bmr_kcal',             label:'Metabolismo basal', unit:'kcal', dec:0 },
  { key:'visceral_fat',         label:'Gordura visceral',  unit:'',     dec:0 },
  { key:'subcutaneous_fat_pct', label:'Gordura subcutânea', unit:'%',   dec:1 },
  { key:'metabolic_age',        label:'Idade metabólica',  unit:'anos', dec:0 },
  { key:'lean_body_mass_kg',    label:'Massa magra',       unit:'kg',   dec:1 },
];

const MAX_PHOTOS = 6; // espelha MAX_PHOTOS em supabase/functions/analyze-body
const ACCENT = 'var(--body)';
// O motivo do botão inativo com o formulário vazio (8.ª crítica, P2).
const EMPTY_TEXT = 'Escreve pelo menos um valor, ou junta um print da balança.';
const TIME_MISSING_TEXT = 'Indica a hora da avaliação: preciso dela para ler a pesagem.';

// Segmentos "Em jejum" / "Não em jejum" (bug #60): escrevem uma frase fixa no
// início das observações — é por aí que a analyze-body já sabe do jejum
// (weighingConditions lê as observações), sem coluna nova. O estado dos
// segmentos lê-se das observações, por isso editar o texto à mão não os
// desalinha.
const FASTED_NOTE = 'Em jejum.';
const NOT_FASTED_NOTE = 'Não estava em jejum.';

function fastingFromNotes(notes) {
  const t = (notes || '').trimStart();
  if (t.startsWith(NOT_FASTED_NOTE)) return 'no';
  if (t.startsWith(FASTED_NOTE)) return 'yes';
  return null;
}

/** Bug #103: o jejum vai à Carol como campo próprio (`fasting`), em todos os pedidos de análise.
 *  Sem resposta, não se manda nada — o servidor fica como antes. Não se guarda na base de dados. */
export function fastingField(notes) {
  const v = fastingFromNotes(notes);
  return v === 'yes' ? { fasting: true } : v === 'no' ? { fasting: false } : {};
}

function withFasting(notes, choice) {
  const rest = (notes || '').trimStart().replace(NOT_FASTED_NOTE, '').replace(FASTED_NOTE, '').trimStart();
  const phrase = choice === 'yes' ? FASTED_NOTE : choice === 'no' ? NOT_FASTED_NOTE : '';
  return phrase ? (rest ? `${phrase} ${rest}` : phrase) : rest;
}

const isBlank = (v) => v === undefined || v === '' || v === null;

/** Os valores do formulário como a analyze-body os recebe (só os escritos). */
function payloadMetricsOf(metrics) {
  const out = {};
  for (const m of BODY_METRICS) {
    if (!isBlank(metrics?.[m.key])) out[m.key] = parseFloat(metrics[m.key]);
  }
  return out;
}

/** Os campos que vieram de uma leitura e ninguém mudou desde então (20.ª crítica, P1 7). `fromRead` é
 *  `{ campo: valor lido }`, só dos campos que a leitura preencheu. */
export function readUntouched(metrics, fromRead) {
  return Object.entries(fromRead || {})
    .filter(([k, v]) => !isBlank(metrics?.[k]) && Number(metrics[k]) === v)
    .map(([k]) => k);
}

const lidoValido = (v) => typeof v === 'number' && Number.isFinite(v);

/** O lido nos prints entra nos campos vazios e nos que vieram da leitura anterior sem ninguém lhes mexer
 *  (reler substitui os lidos; 20.ª crítica, P1 7). O que ele escreveu ganha, e só esses contam como
 *  «ficaram os teus». Devolve também `fromRead`, os campos que vêm de uma leitura.
 *  Revisão da 20.ª, ponto 2: uma leitura sem nenhum valor não mexe em nada; um lido intacto só muda se a
 *  leitura nova trouxer valor para ele, ou se um print da leitura de onde veio já saiu (`sourceGone`). */
export function mergeBodyPreview(metrics, previewMetrics, previousFromRead = null, { sourceGone = false } = {}) {
  const trazidos = BODY_METRICS.filter((m) => lidoValido(previewMetrics?.[m.key]));
  if (!trazidos.length) return { metrics: { ...metrics }, filled: 0, kept: 0, fromRead: { ...(previousFromRead || {}) } };
  const next = { ...metrics };
  const fromRead = {};
  for (const k of readUntouched(metrics, previousFromRead)) {
    if (lidoValido(previewMetrics?.[k]) || sourceGone) next[k] = '';
    else fromRead[k] = previousFromRead[k];
  }
  let filled = 0;
  let kept = 0;
  for (const m of trazidos) {
    const v = previewMetrics[m.key];
    if (isBlank(next[m.key])) { next[m.key] = String(v); filled += 1; fromRead[m.key] = v; }
    else if (Number(next[m.key]) !== v) kept += 1;
  }
  return { metrics: next, filled, kept, fromRead };
}

/** As etiquetas da Renpho só dos valores que ficaram como se leram — num valor
 *  corrigido (ou que ele já tinha escrito), a etiqueta era de outro número. */
export function labelsStillValid(readState, typed) {
  const labels = readState?.classifications;
  if (!labels) return null;
  const out = {};
  for (const [key, label] of Object.entries(labels)) {
    if (key === 'source_app' || readState.read?.[key] === typed?.[key]) out[key] = label;
  }
  return out;
}

/** A frase depois de ler os prints. */
export function bodyReadNote({ filled, kept }) {
  if (filled > 0) {
    const what = filled === 1 ? 'Li 1 valor' : `Li ${filled} valores`;
    // Plurais certos (19.ª crítica, P3): «Os 1 que já tinhas escrito ficaram», «Li 1 valor. Revê-os».
    const keep = kept > 0 ? (kept === 1 ? ' O que já tinhas escrito ficou.' : ` Os ${kept} que já tinhas escrito ficaram.`) : '';
    return { text: `${what}. ${filled === 1 ? 'Revê-o' : 'Revê-os'} e carrega em «Guardar avaliação».${keep}`, tone: 'ok' };
  }
  if (kept > 0) return { text: 'Já tinhas escrito esses valores. Ficaram os teus.', tone: 'ok' };
  return { text: 'Não consegui ler valores nestes prints. Confirma que são da Renpho Health e estão nítidos, ou escreve-os abaixo.', tone: 'warn' };
}

/** A hora de agora ('HH:MM', hora local). */
const agoraHM = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
/* As medidas além do peso: fechadas por omissão (10.ª crítica, P2), abertas quando têm valores. */
const READ_FIRST_TEXT = 'Primeiro leio os prints. Depois revês e guardas.';
const OTHER_METRICS = BODY_METRICS.slice(1);

/* O registo do Corpo — o primeiro no formulário único (registo unificado,
   specs/plano-registo-plano-coach.md §1, decisões 2, 6 e 12). Já não há
   "Foto | Manual": os prints são opcionais. No v2 (2026-12) o registo novo começa pelo print,
   como a Nova corrida e o Ginásio: a área dos prints e «Preencher à mão»; o formulário abre com
   um print, um rascunho ou esse botão (a editar, abre logo).
   · "Ler os prints e preencher" (analyze-body, mode "preview") enche os
     campos vazios SEM gravar; o atleta revê.
   · "Guardar avaliação" grava: com prints já lidos e os mesmos, não se
     volta a ler (reviewed); com prints por ler, a Carol lê-os e o que ele
     escreveu ganha; sem prints, é o registo pelos valores (mode "manual").
   A moldura (cabeçalho, saída, confirmação, ActionBar) é o RegistrationShell. */
function BodyRegistration({ onClose, dateIso = null, assessmentIdToEdit = null, onRestart = null }) {
  const { bodyAssessments, setBodyAssessments, profile, loadInitialData, setNavGuard } = useAppStore();
  const { showToast } = useToast();
  const mostrarAnular = useUndoToastChain(showToast);
  /* Todos os «Anular» do registo saem de uma vez (revisão de b6fe3542; bloqueava): quando se começa a guardar («Guardar
     e sair» também), quando começa uma leitura, quando os valores de uma leitura entram e quando o formulário fecha (o
     useUndoToastChain tira-os ao desmontar). Por cima do ecrã de análise, o «Anular» dizia «Anulado.» e o registo
     ficava sem a linha; depois de uma leitura entrar, repunha a linha por cima das lidas. */
  const tirarAvisos = () => { mostrarAnular.tirarTodos(); };
  // Idempotência (2026-11-01): o mesmo id em todas as tentativas de gravar este registo novo.

  const isEditing = !!assessmentIdToEdit;

  // Identifica este rascunho de forma única para sobreviver a um
  // recarregamento (ver formDraftPersistence.js) — nunca partilhado entre
  // avaliações diferentes nem entre uma edição e uma criação nova a seguir.
  // Por conta (auditoria B2): num telemóvel partilhado, o atleta seguinte não vê o rascunho do anterior.
  const draftUserId = useDraftUserId();
  const freeDraftKey = scopedDraftKey(assessmentIdToEdit ? `ironcoach:avaliacao-rascunho:${assessmentIdToEdit}` : 'ironcoach:avaliacao-rascunho:nova', draftUserId);
  // Aberta num dia escolhido (Calendário), o rascunho é desse dia: o livre, de outro dia, fica como está.
  const [openedDay] = useState(assessmentIdToEdit ? null : dateIso);
  const draftStorageKey = useMemo(() => (openedDay ? dayDraftKey(freeDraftKey, openedDay) : freeDraftKey), [freeDraftKey, openedDay]);
  // O id do pedido vive no rascunho (revisão da 20.ª, ponto 3): recarregar não cria outro registo.
  const requestId = useClientRequestId(draftStorageKey);
  // Só tenta restaurar UMA VEZ por sessão de edição/criação.
  const restoredForKeyRef = useRef(null);
  const [resumed, setResumed] = useState(null); // o rascunho que voltou: { savedAt }

  const [date, setDate] = useState(dateIso || todayISO());
  /* Hora da avaliação ('HH:MM', hora local; body_assessments.assessment_time)
     — a hora a que a pesagem foi feita, obrigatória (2026-10-01): a Carol
     precisa dela para ler a pesagem. A de hoje abre com a hora atual
     (10.ª crítica, P2); de outro dia não se adivinha, e fica por preencher. */
  const [assessmentTime, setAssessmentTime] = useState(() => (!assessmentIdToEdit && date === todayISO() ? agoraHM() : ''));
  const timeTouchedRef = useRef(false);
  const changeDate = (value) => {
    setDate(value);
    if (!isEditing && !timeTouchedRef.current) setAssessmentTime(value === todayISO() ? agoraHM() : '');
    setIsFormDirty(true);
  };
  const [notes, setNotes] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  // #116: a gravação que falhou, para o «Tentar de novo» ao lado da mensagem dela.
  const [failedSave, setFailedSave] = useState(null);

  const [photos, setPhotos] = useState([]); // [{ dataUrl, base64 }]
  // Os prints à vista, para o «Anular» contar o limite e repor dois seguidos no mesmo toque (bloco C, revisão, 1 e 2).
  const photosRef = useRef(photos);
  photosRef.current = photos;
  // A espera e a falha da análise com prints (src/utils/useAnalysis.js).
  const analysis = useAnalysis({ kind: 'body' });
  // O limite (429) a guardar à mão, a editar ou a ler os prints: o aviso de saída oferece o rascunho.
  const quotaHit = useQuotaHit();
  const isAnalyzing = analysis.isAnalyzing;
  /* "Ler os prints": `readState` guarda quantos prints havia quando a leitura
     correu e as etiquetas que a Renpho dava. Se ao gravar os prints são os
     mesmos, o servidor não volta a lê-los (reviewed). */
  const [reading, setReading] = useState(false);
  const [readNote, setReadNote] = useState(null);
  const [readState, setReadState] = useState(null); // { count, classifications } | null
  // #106: quantos prints havia na última tentativa de leitura (correu bem ou não).
  const [readAttempt, setReadAttempt] = useState(null);
  /* #106: as perguntas da Carol sobre o que leu nos prints (no máximo 3) e as respostas; seguem
     com o registo em carol_questions ao gravar. Uma leitura nova substitui-as. */
  const [printQuestions, setPrintQuestions] = useState([]);
  const [printAnswers, setPrintAnswers] = useState({});
  /* Cada campo sabe se veio da leitura (20.ª crítica, P1 7): `{ campo: valor lido }`. Tirar o print larga
     os que ninguém mudou; reler substitui-os. `readPhotosRef`: os prints que a leitura leu; `readSeqRef`
     sobe a cada leitura começada ou print tirado (uma leitura ultrapassada é ignorada). */
  const [fromRead, setFromRead] = useState({});
  const readPhotosRef = useRef(null);
  const readSeqRef = useRef(0);
  /* Revisão da 20.ª, ponto 6: saiu um print da leitura e ficam outros; eles pedem nova leitura, e nessa os
     lidos intactos que ela não trouxer saem (não se sabe de que print vinham). */
  const readGoneRef = useRef(false);
  // Os índices dos prints lidos, do rascunho, à espera de as fotos voltarem do IndexedDB.
  const pendingReadIdxRef = useRef(null);

  const [metrics, setMetrics] = useState({});
  // As métricas de agora, para a leitura (que demora) se juntar ao que ele
  // escreveu entretanto e não ao que havia quando carregou em "Ler".
  const metricsRef = useRef(metrics);
  metricsRef.current = metrics;
  const fromReadRef = useRef(fromRead);
  fromReadRef.current = fromRead;
  const [isSaving, setIsSaving] = useState(false);

  // Edição — métricas, observações e data são dados ANALÍTICOS: mudá-los muda
  // o resumo da Carol e obriga a regenerá-lo (ver analyticalSignature). Só a
  // hora é update direto, sem custo de API (ver PRD 3.2).
  const [originalSnapshot, setOriginalSnapshot] = useState(null);
  const [isFormDirty, setIsFormDirty] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  // «Preencher à mão» abre o formulário inteiro sem passar pelos prints (como no Ginásio, #120).
  const [manualOpen, setManualOpen] = useState(false);

  /* O texto de cada medida como se escreveu (16.ª crítica, P2): o rascunho guardava só o número lido, e
     «7a» voltava vazio. Ao repor, os campos montam outra vez com ele (restoreSeq). */
  const [metricTexts, setMetricTexts] = useState({});
  const [restoreSeq, setRestoreSeq] = useState(0);
  /* Sem alterações a sério, não há «com alterações»: abrir uma avaliação nova e mexer na data ou na hora
     de volta ao que eram, ou escrever e apagar, não pede para guardar (16.ª crítica, P2). */
  const initialRef = useRef(null);
  if (initialRef.current === null) initialRef.current = { date, assessmentTime };
  const changedForReal = isEditing || !!resumed || photos.length > 0
    || Object.values(metricTexts).some((t) => String(t ?? '').trim() !== '')
    || Object.values(metrics || {}).some((v) => !isBlank(v))
    || notes.trim() !== ''
    || date !== initialRef.current.date || assessmentTime !== initialRef.current.assessmentTime;
  const dirtyForReal = isFormDirty && changedForReal;
  const exit = useRegistrationExit({ isDirty: dirtyForReal, onClose, draftKey: draftStorageKey });
  const savedLock = useSavedLock();

  /* Ao gravar, o check do "Registo confirmado" corre PRIMEIRO e só depois o
     ecrã fecha e leva ao Calendário no dia da avaliação. Se isto veio de
     "Gravar e sair" a caminho de outro separador, respeita esse destino —
     por isso a saída pendente é lida ANTES de exit.close() a consumir. */
  const finishCreateAndGoToCalendar = (createdRecord, label = 'Avaliação registada') => {
    savedLock.lock(); // gravado: o aviso de saída fecha-se e nada volta a enviar
    const hadPendingNav = exit.hasPendingNav();
    /* A analyze-body pode ter mexido no perfil (o peso de uma pesagem recente,
       a intervenção a propor objetivos): relê-se sem await — é a confirmação
       que manda no tempo. */
    useAppStore.getState().refreshProfile?.();
    const st = useAppStore.getState();
    // O primeiro registo deste tipo, ou a avaliação que atravessa uma meta.
    const first = !isEditing && (firstRecordMoment('body', st, createdRecord)
      || bodyGoalMoment(createdRecord, st.bodyAssessments, st.profile));
    // Gravado: o rascunho apaga-se JÁ (revisão pré-deploy de 5ce5f31).
    clearPersistedFormDraft(draftStorageKey);
    /* A análise ao guardar: com a análise da Carol, a folha dela é a confirmação (o RegistrationShell salta o
       visto) e abre no destino. A caminho de outro separador, não (regra 7); numa edição, só se passou pela Carol. */
    const analysis = !hadPendingNav && isDesignV2() && opensSavedAnalysis('body', createdRecord, { editing: isEditing, reanalyzed: /reanalisad/.test(label) });
    setConfirmation({ label, first, analysis, done: () => {
      exit.close({ saved: true });
      if (!hadPendingNav) {
        setNavGuard(null);
        if (createdRecord && (!isEditing || analysis)) {
          useAppStore.getState().setNewlyCreatedRecord({ type: 'body', record: createdRecord, ...(analysis ? { analysis: true, label } : {}) });
        }
        useAppStore.getState().setPendingCalendarDate(date);
        useAppStore.getState().setActiveTab('calendario');
      }
    } });
  };

  // O que a Carol lê: métricas, observações e a data (a analyze-body compara
  // com o histórico ATÉ essa data). A hora não força reanálise.
  const originalDateRef = useRef(null);
  const analyticalSignature = (dateValue, notesValue, metricsValue) => JSON.stringify({
    date: dateValue,
    notes: (notesValue || '').trim(),
    metrics: BODY_METRICS.reduce((acc, m) => {
      const raw = metricsValue?.[m.key];
      acc[m.key] = isBlank(raw) ? null : Number(raw);
      return acc;
    }, {}),
  });

  useEffect(() => {
    if (!assessmentIdToEdit) return;
    const a = bodyAssessments.find(x => x.id === assessmentIdToEdit);
    if (!a) return;
    const alreadyRestored = restoredForKeyRef.current === draftStorageKey;
    const persisted = alreadyRestored ? null : restorePersistedFormDraft(draftStorageKey);
    restoredForKeyRef.current = draftStorageKey;

    const canonicalMetrics = {};
    for (const m of BODY_METRICS) {
      if (a[m.key] !== null && a[m.key] !== undefined) canonicalMetrics[m.key] = String(a[m.key]);
    }
    setDate(persisted?.date ?? (a.date || todayISO()));
    // A BD devolve 'HH:MM:SS'; o input só fala 'HH:MM' (ver startTime.js).
    setAssessmentTime(persisted?.assessmentTime ?? startTimeInputValue(a.assessment_time));
    setNotes(persisted?.notes ?? (a.notes || ''));
    setMetrics(persisted?.metrics ?? canonicalMetrics);
    /* Os textos que não eram números («7a,5»), como no rascunho de uma avaliação nova (21.ª crítica, P1): sem eles o
       campo reabria vazio e sem erro, e guardar apagava o valor que estava na base. As perguntas, as respostas e a
       nota da leitura não se repõem aqui: a edição não tem prints. */
    if (persisted?.metricTexts) { setMetricTexts(persisted.metricTexts); setRestoreSeq((n) => n + 1); }
    // A assinatura de partida compara sempre contra o valor CANÓNICO (do
    // servidor), nunca contra o rascunho restaurado.
    setOriginalSnapshot(analyticalSignature(a.date, a.notes, canonicalMetrics));
    originalDateRef.current = a.date;
    if (persisted) { setIsFormDirty(true); setResumed({ savedAt: persisted.savedAt }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assessmentIdToEdit]);

  // Restaura um rascunho de avaliação NOVA por gravar — uma vez por sessão.
  useEffect(() => {
    if (assessmentIdToEdit) return;
    if (restoredForKeyRef.current === draftStorageKey) return;
    restoredForKeyRef.current = draftStorageKey;
    const persisted = restorePersistedFormDraft(draftStorageKey);
    if (!persisted) return;
    setResumed({ savedAt: persisted.savedAt });
    if (persisted.date) setDate(persisted.date);
    if (persisted.assessmentTime) { timeTouchedRef.current = true; setAssessmentTime(persisted.assessmentTime); }
    // A hora de agora só serve à pesagem de hoje: um rascunho de outro dia sem hora fica por preencher.
    else if (persisted.date && persisted.date !== todayISO()) setAssessmentTime('');
    if (persisted.notes !== undefined) setNotes(persisted.notes);
    if (persisted.metrics) setMetrics(persisted.metrics);
    if (persisted.metricTexts) { setMetricTexts(persisted.metricTexts); setRestoreSeq((n) => n + 1); }
    if (persisted.readState) setReadState(persisted.readState);
    // As perguntas da Carol sobre os prints, as respostas e a nota da leitura (20.ª crítica, P2).
    if (Array.isArray(persisted.printQuestions)) setPrintQuestions(persisted.printQuestions);
    if (persisted.printAnswers && typeof persisted.printAnswers === 'object') setPrintAnswers(persisted.printAnswers);
    if (persisted.readNote) setReadNote(persisted.readNote);
    if (persisted.fromRead) setFromRead(persisted.fromRead);
    if (Array.isArray(persisted.readIdx)) pendingReadIdxRef.current = persisted.readIdx;
    if (persisted.readGone) readGoneRef.current = true;
    setIsFormDirty(true);
  }, [assessmentIdToEdit, draftStorageKey]);

  // O rascunho (com debounce) enquanto houver alterações por gravar; as fotos
  // à parte, em IndexedDB (draftMediaPersistence.js). Com a confirmação à
  // vista o registo está gravado: não volta a guardar-se.
  /* Os prints lidos vão no rascunho pela posição (revisão da 20.ª, menor): reaberto, sem eles, tirar o print
     lido não largava os valores dele. */
  const readIdx = readPhotosRef.current ? readPhotosRef.current.map((p) => photos.indexOf(p)).filter((i) => i >= 0) : null;
  usePersistedFormDraft(draftStorageKey, { date, assessmentTime, notes, metrics, metricTexts, readState, fromRead, readIdx, readGone: readGoneRef.current, printQuestions, printAnswers, readNote }, { isDirty: dirtyForReal && !confirmation });
  usePersistedDraftMedia(assessmentIdToEdit ? null : draftStorageKey, 'photos', photos, (v) => {
    if (pendingReadIdxRef.current && Array.isArray(v)) {
      readPhotosRef.current = pendingReadIdxRef.current.map((i) => v[i]).filter(Boolean);
      pendingReadIdxRef.current = null;
    }
    setPhotos(v); setIsFormDirty(true);
  });

  // A hora é obrigatória: sem ela a Carol não sabe em que condições foi a pesagem.
  const requireAssessmentTime = () => {
    if (normalizeStartTime(assessmentTime)) return false;
    setErrorMsg(TIME_MISSING_TEXT);
    focusMissingField('br-hora-da-avaliacao');
    return true;
  };

  // Uma medida impossível (um zero a mais) não se grava: diz-se qual é e leva-se o foco até ela.
  const [badMetric, setBadMetric] = useState(null); // { key, message }
  const [metricsTried, setMetricsTried] = useState(false);
  const blockImpossibleMetric = () => {
    const saved = assessmentIdToEdit ? (bodyAssessments || []).find(a => a.id === assessmentIdToEdit) : null;
    /* Um texto que não se lê («14.2.1», «abc») ficava vazio e guardava-se sem ele, calado, com as «Outras
       medidas» fechadas (19.ª crítica, P2): o campo fechado não está no ecrã para o guarda dos campos o ver. */
    const unreadable = BODY_METRICS.find((m) => {
      const t = String(metricTexts[m.key] ?? '').trim();
      return t !== '' && numberFromText(m.dec === 0 ? 'metros' : 'decimal', t, m.unit || null) === null;
    });
    const problem = unreadable
      ? { key: unreadable.key, message: `${unreadable.label}: ${numberTextProblem(unreadable.dec === 0 ? 'metros' : 'decimal', metricTexts[unreadable.key], unreadable.unit || null)}` }
      : bodyMetricProblem(metrics, BODY_METRICS, saved);
    setBadMetric(problem);
    if (!problem) return false;
    // Todas as que não servem, cada uma no seu campo (11.ª crítica): era uma por tentativa.
    setMetricsTried(true);
    setErrorMsg(problem.message);
    // As «Outras medidas» podem estar fechadas: abrem-se, para os erros delas se verem.
    if (OTHER_METRICS.some(metricProblem) || OTHER_METRICS.some((m) => m.key === problem.key)) setOthersOpen(true);
    focusMissingField(`br-${problem.key}`);
    return true;
  };

  /* A hora grava-se por update à parte, como a da corrida e a da refeição:
     quem insere a linha é a analyze-body. Falhar aqui não desfaz a avaliação. */
  const persistAssessmentTime = async (assessment) => {
    if (!assessment?.id) return assessment;
    const value = normalizeStartTime(assessmentTime);
    if (value === normalizeStartTime(assessment.assessment_time)) return assessment;
    try {
      const { error } = await sameAccount(supabase.from('body_assessments').update({ assessment_time: value }).eq('id', assessment.id));
      if (error) throw error;
      return { ...assessment, assessment_time: value };
    } catch (err) {
      console.warn('Hora da avaliação não gravada', err);
      return assessment;
    }
  };

  const [othersOpen, setOthersOpen] = useState(false);
  const hasOthers = OTHER_METRICS.some(m => !isBlank(metrics?.[m.key]));
  // Com valores (lidos do print, de um rascunho ou já gravados) abre-se, e não se fecha a meio da escrita.
  useEffect(() => { if (hasOthers) setOthersOpen(true); }, [hasOthers]);

  const hasAnyMetric = BODY_METRICS.some(m => !isBlank(metrics?.[m.key]));
  const nothingToSave = !isEditing && !photos.length && !hasAnyMetric;
  const onlyDateChanged = analyticalSignature(originalDateRef.current, notes, metrics) === originalSnapshot;
  const needsReanalysis = isEditing
    && originalSnapshot !== null
    && analyticalSignature(date, notes, metrics) !== originalSnapshot
    && !(onlyDateChanged && !hasAnyMetric);
  // Bug #49: o registo pelos valores e a edição que reanalisa também esperam
  // pela Carol — o mesmo ecrã de espera da leitura dos prints.
  const savingWithCarol = isSaving && (!isEditing || needsReanalysis);
  const showAnalysis = isAnalyzing || savingWithCarol;

  const handleMetricChange = (key, value, text = value) => {
    setIsFormDirty(true);
    setMetrics(prev => ({ ...prev, [key]: value }));
    setMetricTexts(prev => ({ ...prev, [key]: text }));
  };

  // ── Guardar alterações (edição) ─────────────────────────────────────
  //   • Métricas, observações ou data mudaram → analyze-body em mode manual
  //     com assessment_id, que regenera o resumo.
  //   • Só a hora (ou só a data numa avaliação sem métricas) → update direto.
  /* «Tentar de novo» envia sempre o formulário de agora (20.ª crítica, P1 5a): a função guardada na falha
     ficava presa ao formulário desse momento, e uma escolha por botão ou uma remoção depois dela perdia-se. */
  const latestSaveRef = useRef({});
  const handleSaveEdit = async () => {
    if (savedLock.isLocked()) return; // gravado: nenhum guardar volta a enviar (useSavedLock)
    if (isSaving) return;
    if (requireAssessmentTime() || blockImpossibleMetric()) return;
    setIsSaving(true);
    tirarAvisos();
    setErrorMsg('');
    try {
      let savedAssessment = null;
      if (needsReanalysis) {
        const editRes = await sameAccount(invokeEdgeFunctionWithTimeout('analyze-body', {
          body: {
            mode: 'manual',
            assessment_id: assessmentIdToEdit,
            date,
            assessment_time: normalizeStartTime(assessmentTime),
            notes: notes.trim() || null,
            metrics: payloadMetricsOf(metrics),
            ...fastingField(notes),
          },
        }, ANALYZE_TIMEOUT_MS));
        const { data, error } = editRes;
        if (error) throw saveError(editRes);
        if (data?.error) throw saveRefusal(data.error);
        savedAssessment = data?.assessment;
        useAppStore.getState().clearDismissedIntervention(assessmentIdToEdit);
      } else {
        const { error } = await sameAccount(supabase
          .from('body_assessments')
          .update({ date })
          .eq('id', assessmentIdToEdit));
        if (error) throw error;
        const currentAssessment = (bodyAssessments || []).find(a => a.id === assessmentIdToEdit);
        savedAssessment = currentAssessment ? { ...currentAssessment, date } : { id: assessmentIdToEdit, date };
      }

      savedAssessment = await persistAssessmentTime(savedAssessment);
      if (profile?.id) await sameAccount(loadInitialData(profile.id));
      const reanalisada = needsReanalysis && reanalisou('body', (bodyAssessments || []).find(a => a.id === assessmentIdToEdit), savedAssessment);
      finishCreateAndGoToCalendar(savedAssessment, reanalisada ? 'Avaliação reanalisada pela Carol' : 'Avaliação atualizada');
    } catch (err) {
      savedLock.unlock(); // a editar, a nova tentativa atualiza a mesma avaliação
      console.error(err);
      reportSaveFailure('body', err, { step: 'edit' });
      quotaHit.note(err);
      const message = saveFailureMessage(err, 'Não consegui guardar as alterações agora. Tenta de novo.');
      setErrorMsg(message);
      setFailedSave(isNoRetryError(err) ? null : { message, retry: () => latestSaveRef.current.handleSaveEdit() });
    } finally {
      setIsSaving(false);
    }
  };

  // Comprime e normaliza para JPEG (src/lib/image.js); o .base64 vai no pedido.
  const handlePhotoSelect = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    const remaining = MAX_PHOTOS - photos.length;
    if (remaining <= 0) {
      setErrorMsg(printsFull(MAX_PHOTOS, 'prints'));
      return;
    }
    let failed = 0;
    /* Juntar um print deixava a nota da leitura antiga e perdia as respostas às perguntas dela (21.ª crítica, n.º 22).
       A nota sai com a leitura, e «Anular» tira o que entrou e repõe a leitura, a nota e as respostas. */
    const antes = { readState, readAttempt, printQuestions, printAnswers, readNote };
    const havia = !!(readState || readAttempt || readNote || printQuestions.length);
    const juntados = [];
    // O 7.º não se descarta em silêncio (18.ª crítica, P2).
    if (files.length > remaining) setErrorMsg(printsLeftOut(files.length - remaining, MAX_PHOTOS, 'prints'));
    for (const file of files.slice(0, remaining)) {
      try {
        const { dataUrl, base64 } = await compressImage(file);
        // O limite conta quando a imagem entra, depois de comprimir (revisão de 7674f3f8, 4).
        if (photosRef.current.length >= MAX_PHOTOS) { setErrorMsg(printsFull(MAX_PHOTOS, 'prints')); break; }
        /* A imagem entra: o «Anular» dos prints sai, na mesma atualização que a junta (revisão de b3283fdb; bloqueava).
           Saía ao escolher o ficheiro, e um aviso nascido durante a compressão repunha por cima do que entrou. Uma
           imagem que não se lê, ou que o limite recusa, não muda nada: o aviso fica. */
        mostrarAnular.tirarTodos();
        const novo = { dataUrl, base64 };
        juntados.push(novo);
        photosRef.current = [...photosRef.current, novo];
        setPhotos(photosRef.current);
        // Prints novos: a leitura anterior (bem ou mal sucedida) deixa de valer (#106).
        setReadState(null);
        setReadAttempt(null); setPrintQuestions([]); setPrintAnswers({}); setReadNote(null);
        setIsFormDirty(true);
      } catch (err) {
        failed += 1;
        console.warn('Falha a processar imagem', err);
      }
    }
    // Uma imagem que não abre (HEIC, por exemplo) não pode deixar o toque sem resposta.
    if (failed) setErrorMsg(failed > 1 ? 'Não consegui abrir estas imagens. Tenta outras.' : 'Não consegui abrir esta imagem. Tenta outra.');
    if (havia && juntados.length) {
      mostrarAnular('Print juntado.', () => {
        photosRef.current = photosRef.current.filter((p) => !juntados.includes(p));
        setPhotos(photosRef.current);
        setReadState(antes.readState); setReadAttempt(antes.readAttempt);
        setPrintQuestions(antes.printQuestions); setPrintAnswers(antes.printAnswers); setReadNote(antes.readNote);
        return true;
      });
    }
  };

  /* Tirar um print já lido (19.ª crítica, P2): a leitura deixava de valer e obrigava a reler, com os valores
     dela à vista. Os valores ficam (são os do formulário), a leitura vale para os prints que ficam, e há
     «Anular». Sem prints, a leitura sai. */
  /* Tirar um print lido. Com outros prints lidos, eles pedem nova leitura (revisão da 20.ª, ponto 6: na
     19.ª a leitura valia para os que ficavam, e os valores do print errado ficavam sem aviso); nela, os
     lidos intactos que ela não trouxer saem. Sem nenhum, os valores que vieram da leitura e ninguém mudou
     saem com ele; os escritos ficam (20.ª crítica, P1 7). Uma leitura a meio fica ultrapassada. «Anular» repõe o print, e os valores e a leitura de antes; se entretanto houve leitura
     nova, repõe só o print, por ler. */
  const removePhoto = (idx) => {
    const removido = photos[idx];
    const restantes = photos.filter((_, i) => i !== idx);
    const lida = readState && readState.count === photos.length;
    const foiLido = readPhotosRef.current ? readPhotosRef.current.includes(removido) : !!lida;
    const lidosQueFicam = readPhotosRef.current
      ? readPhotosRef.current.filter((p) => p !== removido && restantes.includes(p)).length
      : (lida ? restantes.length : 0);
    const ultimoLido = foiLido && !lidosQueFicam;
    const largar = ultimoLido ? readUntouched(metrics, fromRead) : [];
    const antes = {
      readState, readAttempt, printQuestions, printAnswers, readNote, fromRead,
      readPhotos: readPhotosRef.current, gone: readGoneRef.current,
      valores: Object.fromEntries(largar.map((k) => [k, metrics[k]])),
    };
    readSeqRef.current += 1;
    if (reading) setReading(false);
    setPhotos(restantes);
    if (largar.length) {
      setMetrics((m) => { const n = { ...m }; for (const k of largar) n[k] = ''; return n; });
      setMetricTexts((prev) => { const n = { ...prev }; for (const k of largar) delete n[k]; return n; });
    }
    // Revisão da 20.ª, ponto 6: os prints lidos que ficam pedem nova leitura (os valores ficam, à espera dela).
    setReadState(null); setReadAttempt(null); setPrintQuestions([]); setPrintAnswers({});
    /* E a nota da leitura sai (revisão do bloco A, 7): dizia «carrega em «Guardar avaliação»» com o botão à
       espera da nova leitura. O «Anular» devolve-a. */
    if (foiLido && lidosQueFicam) { readGoneRef.current = true; setReadNote(null); }
    if (foiLido && readPhotosRef.current) readPhotosRef.current = readPhotosRef.current.filter((p) => p !== removido);
    if (ultimoLido) { setFromRead({}); readPhotosRef.current = null; setReadNote(null); readGoneRef.current = false; }
    if (!restantes.length) setReadNote(null);
    setIsFormDirty(true);
    /* «Anular» repõe o print tirado, no lugar dele, e diz que anulou (revisão da 19.ª, médio 9). Vale só enquanto
       nada mudou nos prints (revisão de 7674f3f8): começar uma leitura, juntar um print ou fechar tiram-no. Repõe
       exatamente o que havia: o print, a leitura, os valores lidos e as perguntas. */
    mostrarAnular('Print removido.', () => {
      const agoraFotos = photosRef.current;
      photosRef.current = [...agoraFotos.slice(0, idx), removido, ...agoraFotos.slice(idx)];
      setPhotos(photosRef.current);
      setReadState(antes.readState); setReadAttempt(antes.readAttempt);
      setPrintQuestions(antes.printQuestions); setPrintAnswers(antes.printAnswers); setReadNote(antes.readNote);
      setFromRead(antes.fromRead); readPhotosRef.current = antes.readPhotos; readGoneRef.current = antes.gone;
      setMetrics((m) => { const n = { ...m }; for (const [k, v] of Object.entries(antes.valores)) if (isBlank(n[k])) n[k] = v; return n; });
      return true;
    });
  };

  // ── Ler os prints para o formulário (sem gravar) ─────────────────────
  // «Primeiro leio os prints» sai quando a leitura acaba (o resultado diz-se na nota dela).
  useEffect(() => {
    if (!reading && errorMsg === READ_FIRST_TEXT) setErrorMsg('');
  }, [reading, errorMsg]);
  const handleRead = async () => {
    if (!photos.length || reading) return;
    const seq = ++readSeqRef.current;
    const lidas = [...photos];
    // Começa uma leitura: os «Anular» saem (revisão de 7674f3f8 e de b6fe3542).
    tirarAvisos();
    // Reler por cima de uma leitura (a regra das refeições): se falhar, a pergunta e a resposta ficam, como os valores.
    const haviaLeitura = !!readState;
    setReading(true);
    setReadNote(null);
    setErrorMsg('');
    try {
      const res = await sameAccount(invokeEdgeFunctionWithTimeout('analyze-body', {
        body: { mode: 'preview', images: photos.map(p => p.base64), mime_type: 'image/jpeg', notes: notes.trim() || null },
      }, ANALYZE_TIMEOUT_MS));
      if (seq !== readSeqRef.current) return; // ultrapassada: um print saiu entretanto
      const { data, error, isQuota, quotaScope, status } = res;
      // A quota do dia (429): a frase da Carol, sem «Tentar de novo» nem save_failed.
      if (error) throw (isQuota || status === 413) ? saveError({ isQuota, quotaScope, status, serverText: error }) : Object.assign(new Error(readErrorText(res)), { retry: true }); // #119: em PT, com «Tentar outra vez»
      if (data?.error) throw saveRefusal(data.error);
      // Os valores da leitura entram: os «Anular» saem.
      tirarAvisos();
      const preview = data?.preview || {};
      const merged = mergeBodyPreview(metricsRef.current, preview.metrics, fromReadRef.current, { sourceGone: readGoneRef.current });
      setMetrics(merged.metrics);
      setFromRead(merged.fromRead);
      readPhotosRef.current = lidas;
      readGoneRef.current = false;
      /* O texto por ler de um campo que a leitura preencheu sai, e o campo mostra o valor lido (revisão da
         19.ª, médio 10: «abc» ficava no texto e travava o guardar). */
      const preenchidos = Object.keys(merged.metrics).filter((k) => merged.metrics[k] !== metricsRef.current[k]);
      if (preenchidos.length) {
        setMetricTexts((prev) => { const n = { ...prev }; for (const k of preenchidos) delete n[k]; return n; });
      }
      setReadState({ count: photos.length, read: preview.metrics || null, classifications: preview.classifications || null });
      // A mesma pergunta que volta numa releitura (o mesmo id e o mesmo texto) fica com a resposta que tinha.
      const novas = readQuestions(data);
      setPrintQuestions(novas);
      setPrintAnswers((prev) => Object.fromEntries(Object.entries(prev || {}).filter(([id]) => novas.some((q) => q.id === id && printQuestions.some((p) => p.id === id && p.question === q.question)))));
      setReadNote(bodyReadNote(merged));
      quotaHit.clear();
      setIsFormDirty(true);
    } catch (err) {
      if (seq !== readSeqRef.current) return;
      quotaHit.note(err);
      /* Reler que falha (429, rede) mantém a pergunta e a resposta, como nas refeições (revisão da ligação ao plano, 3). */
      if (haviaLeitura) {
        setReadNote({ text: `${err.message || READ_FALLBACK_TEXT} Fica a leitura de antes.`, tone: 'warn', retry: !!err.retry });
        return;
      }
      setPrintQuestions([]); setPrintAnswers({});
      setReadNote({ text: err.message || READ_FALLBACK_TEXT, tone: 'warn', retry: !!err.retry });
    } finally {
      if (seq === readSeqRef.current) {
        setReadAttempt(photos.length);
        setReading(false);
      }
    }
  };

  // ── Analisar avaliação (nova) ────────────────────────────────────────
  // Com prints: a análise com espera e "Tentar de novo" (useAnalysis).
  const analyzePhotosTask = async () => {
    const typed = payloadMetricsOf(metrics);
    const hasTyped = Object.keys(typed).length > 0;
    // Os prints já lidos e os mesmos, com valores no formulário: não se volta a ler.
    const reviewed = hasTyped && readState?.count === photos.length;
    const saveRes = await sameAccount(saveNewRecord('analyze-body', {
      body: {
        client_request_id: requestId.get(),
        images: photos.map(p => p.base64),
        mime_type: 'image/jpeg',
        date,
        assessment_time: normalizeStartTime(assessmentTime),
        notes: notes.trim() || null,
        ...(hasTyped ? { metrics: typed } : {}),
        ...(reviewed ? { reviewed: true, classifications: labelsStillValid(readState, typed) } : {}),
        ...fastingField(notes),
        ...(photos.length ? questionsPayload(printQuestions, printAnswers) : {}),
      },
    }, ANALYZE_TIMEOUT_MS));
    const { data, error } = saveRes;
    if (error) throw saveError(saveRes);
    if (data?.error) throw saveRefusal(data.error);

    const saved = await persistAssessmentTime(data.assessment);
    setBodyAssessments(upsertById(useAppStore.getState().bodyAssessments, saved));
    finishCreateAndGoToCalendar(saved, 'Avaliação registada');
    /* Um pedido novo só com tudo fechado (acertos do «Guardar e sair»): se algo rebentar antes, a trava abre e
       a nova tentativa leva o mesmo pedido, e o servidor devolve a avaliação já gravada em vez de gravar outra. */
    requestId.renew();
  };

  // Sem prints: os valores do formulário (mode manual) — a Carol comenta na mesma.
  const saveFromFields = async () => {
    if (isSaving) return;
    setIsSaving(true);
    tirarAvisos();
    setErrorMsg('');
    try {
      const saveRes = await sameAccount(saveNewRecord('analyze-body', {
        body: { mode: 'manual', date, assessment_time: normalizeStartTime(assessmentTime), notes: notes.trim() || null, metrics: payloadMetricsOf(metrics), ...fastingField(notes), client_request_id: requestId.get() },
      }, ANALYZE_TIMEOUT_MS));
      const { data, error } = saveRes;
      if (error) throw saveError(saveRes);
      if (data?.error) throw saveRefusal(data.error);

      const saved = await persistAssessmentTime(data.assessment);
      setBodyAssessments(upsertById(useAppStore.getState().bodyAssessments, saved));
      finishCreateAndGoToCalendar(saved, 'Avaliação registada');
      requestId.renew(); // só com tudo fechado: como na dos prints
    } catch (err) {
      savedLock.unlock(); // rebentou depois de gravada: «Tentar de novo» e o aviso de saída voltam (o mesmo pedido)
      // Fechou «É o mesmo registo?»: nada se gravou, o rascunho e o pedido ficam; nada a dizer.
      if (err?.silent) return;
      console.error(err);
      reportSaveFailure('body', err, { step: 'manual' });
      quotaHit.note(err);
      const message = saveFailureMessage(err, 'Não consegui guardar a avaliação agora. Tenta de novo. Não fica repetida.');
      setErrorMsg(message);
      setFailedSave(isNoRetryError(err) ? null : { message, retry: () => latestSaveRef.current.saveFromFields() });
    } finally {
      setIsSaving(false);
    }
  };

  // #106: com prints por ler, o primeiro passo é lê-los; o «Analisar» vem depois.
  const needsRead = !isEditing && printsNeedRead({ photosCount: photos.length, readCount: readState?.count ?? null, attemptedCount: readAttempt });
  const handleAnalyze = () => {
    if (savedLock.isLocked()) return; // gravado: nenhum guardar volta a enviar (useSavedLock)
    if (isAnalyzing || isSaving || reading) return;
    if (needsRead) { handleRead(); return; }
    if (nothingToSave) return; // o botão está inativo e diz o que falta
    if (requireAssessmentTime()) return;
    if (blockImpossibleMetric()) return;
    setErrorMsg('');
    tirarAvisos();
    if (photos.length) analysis.run(savedLock.releaseOnFail(analyzePhotosTask));
    else saveFromFields();
  };

  /* O print primeiro (como a Nova corrida e o Ginásio, #120): a criar, antes de haver alguma coisa
     no formulário (rascunho, prints, leitura) só se vê a área dos prints, com «Preencher à mão» por
     baixo. Juntar um print, um rascunho ou tocar em «Preencher à mão» abrem o resto. */
  const shotStage = !isEditing && !manualOpen && !isFormDirty && !readState && !photos.length;

  // A ação primária vive na ActionBar fixa (ponto 2 do handoff).
  const primaryAction = shotStage ? (
    <AwaitingReadAction label="Guardar avaliação" hint="Junta os prints da balança, ou preenche à mão." />
  ) : isEditing && !isFormDirty && !isSaving && !(analysis.hasFailed && !analysis.quota) && !needsReanalysis ? (
    <BlockedAction label="Guardar alterações" reason={NOTHING_CHANGED_TEXT} />
  ) : isEditing ? (
    <SaveRecordButton
      onClick={handleSaveEdit}
      disabled={isSaving}
      busy={isSaving}
      retry={analysis.hasFailed && !analysis.quota}
      label="Guardar alterações"
      note={needsReanalysis}
    />
  ) : needsRead ? (
    <AwaitingReadAction label="Guardar avaliação" />
  ) : nothingToSave && !isSaving && !isAnalyzing ? (
    <BlockedAction label="Guardar avaliação" reason={EMPTY_TEXT} />
  ) : (
    <SaveRecordButton
      onClick={handleAnalyze}
      disabled={isSaving || isAnalyzing || reading}
      busy={isSaving || isAnalyzing}
      retry={analysis.hasFailed && !analysis.quota}
      label="Guardar avaliação"
    />
  );

  // A falha da análise, na barra: a causa e o que fazer; o botão passa a «Tentar de novo».
  const failure = analysis.hasFailed ? (
    <AnalysisFailure
          detail={analysis.error}
            quota={analysis.quota}
            keptOld={analysis.keptOld}
          onManual={() => analysis.reset()}
          manualLabel="Rever os valores"
        >
          Os prints continuam aqui. Podes tentar outra vez, ou escrever os valores que faltam: eu faço as contas na mesma.
        </AnalysisFailure>
  ) : null;

  const status = (
    <>
      {showAnalysis && <AnalysisSkeleton kind="body" manual={!isAnalyzing} />}
    </>
  );

  /* O ecrã principal da Renpho, pelo nome que tem na app (catálogo em
     supabase/functions/_shared/sourceApps.ts); sem ele, a linha sai. */
  const renphoMain = ecraPrincipal('renpho');
  const renphoExtra = renphoMain ? (
    <>O ecrã <span className="font-bold">{renphoMain.nome}</span> é o que traz todas as métricas de uma vez.</>
  ) : null;

  // A editar não há a secção dos prints: os passos recuam um, como no Ginásio.
  const stepOf = (n) => (isEditing ? n - 1 : n);

  // Uma medida de cada vez, com o peso ao lado: a massa muscular não pode passar dele.
  const savedAssessment = assessmentIdToEdit ? (bodyAssessments || []).find(a => a.id === assessmentIdToEdit) : null;
  const dateProblem = recordDateProblem(date, { saved: savedAssessment?.date });
  const timeProblem = recordTimeProblem(date, assessmentTime, { saved: savedAssessment?.assessment_time || savedAssessment?.time });
  const metricProblem = (m) => bodyMetricProblem(metrics, [m], savedAssessment)?.message || null;
  const metricField = (m) => (
    <div key={`${m.key}-${restoreSeq}`} className="min-w-0">
      <label htmlFor={`br-${m.key}`} className="v2-bodyreg-lbl">{m.label} {m.unit && `(${m.unit})`}</label>
      <FieldInput
        // Os inteiros (kcal, idade, visceral) leem os milhares: «1.800» kcal eram 1,8 (17.ª crítica, P2).
        number={m.dec === 0 ? 'metros' : 'decimal'}
        id={`br-${m.key}`}
        problem={metricProblem(m)}
        showProblem={metricsTried}
        className="v2-bodyreg-field v2-num"
        value={metrics[m.key] ?? ''}
        initialText={metricTexts[m.key]}
        onChange={e => {
          handleMetricChange(m.key, e.target.value, e.target.text);
          if (badMetric && errorMsg === badMetric.message) { setBadMetric(null); setErrorMsg(''); }
        }}
      />
    </div>
  );

  latestSaveRef.current = { handleSaveEdit, saveFromFields };
  return (
    <RegistrationShell
      savedLock={savedLock}
      leaveMissing={nothingToSave ? `Para guardar: ${EMPTY_TEXT.charAt(0).toLowerCase()}${EMPTY_TEXT.slice(1)}` : null}
      accent={ACCENT}
      icon={ScanLine}
      title={isEditing ? 'Editar avaliação' : 'Nova avaliação'}
      exit={exit}
      // O limite do dia (429): o aviso de saída deixa sair e guardar o rascunho (20.ª crítica, P2).
      quota={leaveQuota(analysis.quota, quotaHit.hit)}
      status={<><DraftResumedNote resumed={resumed} onRestart={onRestart ? () => onRestart(draftStorageKey) : null} />{status}</>}
      busy={showAnalysis}
      onSaveAndLeave={isEditing ? handleSaveEdit : () => {
        if (reading) { exit.cancelLeave(); setErrorMsg('Espera que eu acabe de ler os prints.'); return; }
        // Com prints por ler, o diálogo ficava aberto, calado, a ler por baixo (19.ª crítica, P2).
        if (needsRead) { exit.cancelLeave(); handleRead(); setErrorMsg(READ_FIRST_TEXT); return; }
        handleAnalyze();
      }}
      isSaving={isSaving || isAnalyzing}
      confirmation={confirmation}
      primaryAction={primaryAction}
      failure={failure}
      error={{ message: errorMsg, onRetry: failedSave && failedSave.message === errorMsg ? failedSave.retry : null, retrying: isSaving, onClear: failedSave ? () => setErrorMsg('') : undefined }}
    >
      <div className="v2-bodyreg">
      {/* Os prints à cabeça, como na Nova corrida e no Ginásio. A editar não há prints novos:
          os valores corrigem-se nos campos. */}
      {!isEditing && (
        <RegistrationSection step={1} title="Prints da balança" optional done={photos.length > 0} className="v2-bodyreg-prints">
          {shotStage ? (
            <>
              <label className="v2-bodyreg-shot" data-testid="body-reg-shot">
                <input type="file" accept="image/*" multiple className="sr-only" onChange={handlePhotoSelect} />
                <span className="v2-bodyreg-shot-in">
                  <ImagePlus size={28} className="v2-bodyreg-shot-ic" aria-hidden="true" />
                  <b>Junta os prints da Renpho Health</b>
                  <span>Os ecrãs da mesma pesagem. Eu leio os valores e preencho o formulário para reveres.</span>
                  {renphoExtra && <span>{renphoExtra}</span>}
                </span>
              </label>
              <button type="button" data-testid="body-reg-manual" className="v2-reg-manual" onClick={() => { setManualOpen(true); focusFirstField(); }}>
                Preencher à mão
              </button>
            </>
          ) : (
            <>
              <PhotoReadSection
                photos={photos}
                maxPhotos={MAX_PHOTOS}
                onSelect={handlePhotoSelect}
                onRemove={removePhoto}
                // #110: a leitura faz-se sempre aqui, junto das fotos (por ler, o «Analisar» da barra fica desativado); depois de lidos, este deixa reler.
                onRead={handleRead}
                readDone={!!photos.length && readState?.count === photos.length}
                reading={reading}
                note={readNote}
                accent={ACCENT}
                // O «opcional» já está no título da secção (15.ª crítica, P3).
                emptyTitle="Prints da Renpho Health"
                emptyHint="Junta os ecrãs da mesma pesagem; eu leio os valores e preencho os campos abaixo para reveres."
                emptyExtra={renphoExtra}
              />
              <PrintQuestions questions={printQuestions} answers={printAnswers} onChange={(a) => { setPrintAnswers(a); setIsFormDirty(true); }} />
            </>
          )}
        </RegistrationSection>
      )}

      {!shotStage && (<>
      {/* O peso primeiro (menores da 9.ª crítica): é o que quase todas as pesagens têm. */}
      <RegistrationSection step={stepOf(2)} title="Peso" done={!isBlank(metrics[BODY_METRICS[0].key]) && !metricProblem(BODY_METRICS[0])}>{metricField(BODY_METRICS[0])}</RegistrationSection>

      {/* Data · Hora — a hora a que a pesagem foi feita, obrigatória. */}
      <RegistrationSection step={stepOf(3)} title="Quando" done={isFormDirty && !dateProblem && !!normalizeStartTime(assessmentTime)}>
        <div className="grid grid-cols-2 gap-2">
          <div className="min-w-0">
            <label htmlFor="br-data-da-avaliacao" className="v2-bodyreg-lbl">Data da avaliação</label>
            <FieldInput
              id="br-data-da-avaliacao"
              type="date"
              className="v2-bodyreg-field v2-num"
              value={date}
              max={todayISO()}
              problem={dateProblem}
              onChange={e => changeDate(e.target.value)}
            />
          </div>
          <div className="min-w-0">
            <label htmlFor="br-hora-da-avaliacao" className="v2-bodyreg-lbl">Hora da avaliação</label>
            <FieldInput
              id="br-hora-da-avaliacao"
              type="time"
              required
              problem={timeProblem}
              className="v2-bodyreg-field v2-num"
              aria-invalid={errorMsg === TIME_MISSING_TEXT || undefined}
              aria-describedby={errorMsg === TIME_MISSING_TEXT ? REG_ERROR_ID : undefined}
              value={assessmentTime}
              onChange={e => {
                timeTouchedRef.current = true;
                setAssessmentTime(e.target.value); setIsFormDirty(true);
                if (errorMsg === TIME_MISSING_TEXT) setErrorMsg('');
              }}
            />
          </div>
        </div>
      </RegistrationSection>

      <RegistrationSection step={stepOf(4)} title="Outras medidas" optional done={hasOthers && !OTHER_METRICS.some(metricProblem)}>
        <button type="button" data-testid="body-reg-others" className="v2-btn is-quiet is-sm is-ic v2-bodyreg-more" aria-expanded={othersOpen} aria-controls="br-outras" onClick={() => setOthersOpen((o) => !o)}>
          {othersOpen ? 'Fechar as outras medidas' : 'Juntar outras medidas'}
          <ChevronDown size={18} aria-hidden="true" style={othersOpen ? { transform: 'rotate(180deg)' } : undefined} />
        </button>
        <div id="br-outras" hidden={!othersOpen}>
          {othersOpen && <div className="grid grid-cols-2 gap-2">{OTHER_METRICS.map(metricField)}</div>}
        </div>
      </RegistrationSection>

      <RegistrationSection step={stepOf(5)} title="Condições e observações" optional>
        <div>
          <span id="br-jejum-label" className="v2-bodyreg-lbl">Em jejum?</span>
          <div role="group" aria-labelledby="br-jejum-label" className="flex gap-2 mb-3">
            {[['yes', 'Sim'], ['no', 'Não']].map(([value, label]) => {
              const active = fastingFromNotes(notes) === value;
              return (
                <Chip
                  key={value}
                  type="button"
                  variant="body"
                  active={active}
                  aria-pressed={active}
                  aria-label={`Em jejum: ${label.toLowerCase()}`}
                  onClick={() => { setNotes(withFasting(notes, active ? null : value)); setIsFormDirty(true); }}
                >
                  {label}
                </Chip>
              );
            })}
          </div>
          <label htmlFor="br-observacoes-opcional-ex-em-jejum-a" className="v2-bodyreg-lbl">Observações, ex.: «após treino»</label>
          <FieldTextarea id="br-observacoes-opcional-ex-em-jejum-a"
            rows={2}
            maxLength={500}
            value={notes}
            onChange={e => { setNotes(e.target.value); setIsFormDirty(true); }}
            placeholder="Contexto da pesagem..."
            className="v2-bodyreg-field resize-none"
          />
        </div>
      </RegistrationSection>
      </>)}
      </div>

      {/* A intervenção da Carol neste registo — o mesmo componente do cartão
          e do "Registo Guardado" (2026-10-05). */}
      {isEditing && (
        <CarolInterventionActions
          record={(bodyAssessments || []).find(a => a.id === assessmentIdToEdit)}
          type="body"
          onTalked={() => exit.close({ navigating: true })}
          className="mb-2"
        />
      )}
    </RegistrationShell>
  );
}

export default withDraftRestart(BodyRegistration);
