import React, { useState, useEffect, useRef, useMemo } from 'react';
import { saveNewRecord } from '../../utils/saveResend';
import { focusFirstField, refocusIfLost } from '../../utils/usefulFocus';
import { useEscapeClose } from '../shared/Sheet';
import { useAppStore } from '../../store';
import { opensSavedAnalysis, reanalisou } from '../../utils/savedAnalysis';
import { isDesignV2 } from '../../utils/designV2';
import { dayLabel as formatDay } from '../../utils/dayLabel';
import { scopedDraftKey } from '../../utils/draftScope';
import { useDraftUserId } from '../../utils/useDraftUserId';
import { supabase, invokeEdgeFunctionWithTimeout } from '../../lib/supabase';
import { ANALYZE_TIMEOUT_MS } from '../../lib/edgeTimeouts';
import { compressImage } from '../../lib/image';
import SaveRecordButton from '../shared/registration/SaveRecordButton';
import { AnalysisSkeleton, AnalysisFailure } from '../shared/AnalysisState';
import { useToast } from '../shared/ToastProvider';
import { showUndoToast, useUndoToastChain } from '../shared/undoToast';
import useAnalysis from '../../utils/useAnalysis';
import useQuotaHit, { leaveQuota } from '../../utils/useQuotaHit';
import { Dumbbell, Users } from 'lucide-react';
import { firstRecordMoment } from '../../utils/firstRecord';
import { isFirstInHistory } from '../../utils/firstRecordHistory';
import { clearGymViewState } from '../../utils/gymViewState';
import ChipPicker from '../shared/registration/ChipPicker';
import ExerciseEditor from '../shared/registration/ExerciseEditor';
import PhotoReadSection from '../shared/registration/PhotoReadSection';
import { DraftResumedNote, withDraftRestart } from '../shared/registration/DraftResumed';
import PlanPrefillBanner from '../shared/registration/PlanPrefillBanner';
import { MUSCLE_GROUPS, muscleGroupLabel } from '../../utils/exerciseLocker';
import { findPendingPlanItems, describePlanItem, exercisesFromPrescription, appendExercises } from '../../utils/planPrefill';
import { parseDurationInput, formatDurationInput, flattenExercises, buildExercisesMeta, exercisesFromSession, lockerIndex, mergePreview, readSummary, completePlanSets, hasUnconfirmedPlanSets, markAllDone, lockerEntryFor, untouchedReadFields, untouchedReadExercises, READ_FIELD_EMPTY, podarLidos } from '../../utils/gymSets';
import RegistrationShell, { focusMissingField } from '../shared/registration/RegistrationShell';
import { describeDuration } from '../../utils/run';
import { fieldsSummary } from '../../utils/fieldsSummary';
import { gymValueProblem, gymValueProblems, gymIsEmpty, heartRateOrderProblem, recordDateProblem, recordTimeProblem } from '../../utils/plausibleValues';
import RegistrationSection from '../shared/registration/RegistrationSection';
import useRegistrationExit from '../shared/registration/useRegistrationExit';
import useSavedLock from '../shared/registration/useSavedLock';
import { todayISO } from '../../lib/utils';
import { planItemWithDay } from '../../utils/homeModels';
import { usePersistedFormDraft, restorePersistedFormDraft, clearPersistedFormDraft, dayDraftKey, planItemDraftKey } from '../../utils/formDraftPersistence';
import { usePersistedDraftMedia } from '../../utils/draftMediaPersistence';
import { normalizeStartTime, startTimeInputValue } from '../../utils/startTime';
import CarolInterventionActions from '../shared/CarolInterventionActions';
import { FieldErrorText, FieldInput, FieldTextarea, fieldErrorIdOf, DraftTextsContext, useDraftTexts } from '../shared/registration/Field';
import { useClientRequestId, upsertById, readErrorText, READ_FALLBACK_TEXT } from '../../utils/clientRequestId';
import { saveError, saveRefusal, reportSaveFailure, saveFailureMessage, isNoRetryError } from '../../utils/saveFailure';
import { printsNeedRead, AwaitingReadAction, BlockedAction, NOTHING_CHANGED_TEXT } from '../shared/registration/printsGate';
import { PrintQuestions, questionsPayload, readQuestions } from '../shared/CarolQuestionsForm';
import '../../styles/v2-components.css';
import '../../styles/v2-partilhadas.css';
import '../../styles/v2-registo.css';
import '../../styles/v2-registo-ginasio.css';
import { sameAccount } from '../../utils/accountScope';
import { printsFull, printsLeftOut } from '../../utils/printsText';

const GYM_KINDS = [
  { key: 'forca', label: 'Força', icon: Dumbbell },
  { key: 'aula', label: 'Aula', icon: Users }
];

/* `categories` são sempre grupos musculares, num treino de força ou numa
   aula; a modalidade da aula vive à parte, em `class_types` (migration
   20260925162654 — antes a mesma coluna guardava as duas coisas). */
const CLASS_TYPES = ['HIIT', 'RPM/Cycling', 'Pilates', 'Yoga', 'Body Pump', 'Zumba', 'CrossFit', 'Treino Funcional', 'Natação', 'Outro'];

// O motivo do botão inativo com o formulário vazio (8.ª crítica, P2).
const EMPTY_TEXT = 'Escreve um exercício, a duração ou uma nota.';
const MAX_PHOTOS = 6; // espelha MAX_PHOTOS em supabase/functions/analyze-gym

/* #125: o que se vê do registo (o exercício aberto e o scroll), guardado à parte do rascunho. */
export { clearGymViewState };
function restoreGymScroll(draftKey) {
  let y = 0;
  try { y = Number(localStorage.getItem(`${draftKey}:scroll`)) || 0; } catch { /* sem storage */ }
  if (!(y > 0)) return;
  // Depois de o formulário pintar com o rascunho (e o exercício aberto).
  requestAnimationFrame(() => requestAnimationFrame(() => { try { window.scrollTo(0, y); } catch { /* jsdom */ } }));
}

function GymRegistration({ onClose, dateIso = null, sessionIdToEdit = null, onRestart = null }) {
  const { profile, gymSessions, setGymSessions, loadInitialData, setNavGuard } = useAppStore();
  // Idempotência (2026-11-01): o mesmo id em todas as tentativas de gravar este treino novo.
  const { showToast } = useToast();
  const mostrarAnular = useUndoToastChain(showToast);
  // O «Anular» de uma série tirada (ExerciseEditor): à parte do dos prints; sai ao fechar ou ao começar uma leitura.
  const anularLinha = useUndoToastChain(showToast);
  // O «Anular» de um exercício eliminado (ExerciseEditor), para sair com os outros.
  const anularExercicio = useUndoToastChain(showToast);
  /* Todos os «Anular» do registo saem de uma vez (revisão de b6fe3542; bloqueava): quando se começa a guardar («Guardar
     e sair» também), quando começa uma leitura, quando os valores de uma leitura entram e quando o formulário fecha (o
     useUndoToastChain tira-os ao desmontar). Por cima do ecrã de análise, o «Anular» dizia «Anulado.» e o registo
     ficava sem a linha; depois de uma leitura entrar, repunha a linha por cima das lidas. */
  const tirarAvisos = () => { mostrarAnular.tirarTodos(); anularLinha.tirarTodos(); anularExercicio.tirarTodos(); };

  
  const isEditing = !!sessionIdToEdit;

  // Identifica este rascunho de forma única para sobreviver a um
  // recarregamento (ver formDraftPersistence.js) — nunca partilhado entre
  // treinos diferentes nem entre uma edição e uma criação nova a seguir.
  // Por conta (auditoria B2): num telemóvel partilhado, o atleta seguinte não vê o rascunho do anterior.
  const draftUserId = useDraftUserId();
  const freeDraftKey = scopedDraftKey(sessionIdToEdit ? `ironcoach:treino-rascunho:${sessionIdToEdit}` : 'ironcoach:treino-rascunho:nova', draftUserId);
  // Só tenta restaurar UMA VEZ por sessão de edição/criação — sem isto, o
  // efeito de carregamento reporia o rascunho guardado por cima de
  // alterações mais recentes ainda não persistidas.
  const restoredForKeyRef = useRef(null);
  // O texto dos números que não se leem, para o rascunho (Field.jsx, DraftTextsContext).
  const draftTexts = useDraftTexts();
  const [resumed, setResumed] = useState(null); // o rascunho que voltou: { savedAt }

  // Item do plano que esta sessão vai concluir, se veio do botão "Concluir"
  // no Início — ver Home.jsx e specs/plano-de-treino.md §5.2. Só um estado de
  // ginásio, sem 'forca'/'aula' próprio no plano — assume-se 'forca' por
  // omissão, o mais comum; o utilizador corrige aqui se for aula.
  const completingPlanItemRef = useRef(
    !sessionIdToEdit ? useAppStore.getState().planItemPrefill : null
  );
  const planItem = completingPlanItemRef.current?.kind === 'ginasio' ? completingPlanItemRef.current : null;
  // Aberto num dia escolhido (Calendário), o rascunho também é desse dia.
  const [openedDay] = useState(sessionIdToEdit ? null : dateIso);
  const draftStorageKey = useMemo(
    () => (openedDay && !planItem?.id ? dayDraftKey(freeDraftKey, openedDay) : planItemDraftKey(freeDraftKey, planItem?.id)),
    [freeDraftKey, openedDay, planItem?.id],
  );
  // O id do pedido vive no rascunho (revisão da 20.ª, ponto 3): recarregar não cria outro registo.
  const requestId = useClientRequestId(draftStorageKey);

  // Comum aos dois caminhos
  const [date, setDate] = useState(planItem?.planned_date || dateIso || todayISO());
  /* Hora de início ('HH:MM', hora local) — opcional e sem valor por omissão:
     inventar "agora" enchia a coluna de horas que ninguém confirmou. É ela
     que deixa a Carol ver um treino tarde a cortar o sono
     (specs/plano-de-prova.md, "A véspera e a hora"). Do item do plano só vem
     se lá existir — hoje coach_plan_items ainda não tem hora. */
  const [startTime, setStartTime] = useState(startTimeInputValue(planItem?.start_time));
  const [kind, setKind] = useState('forca');
  const [categories, setCategories] = useState(planItem?.categories || []);
  const [classTypes, setClassTypes] = useState([]);
  const [customCategory, setCustomCategory] = useState('');
  const [name, setName] = useState('');
  const [notes, setNotes] = useState(planItem?.notes || '');
  /* Um só formulário (registo unificado, F1 — specs/plano-registo-plano-coach.md
     §1): os prints são opcionais e os campos estão sempre visíveis. Com
     prints, a Carol lê-os; o que o atleta escreveu ganha sempre ao que ela
     ler (analyze-gym). Já não há "Foto | Manual" à escolha. */
  const [errorMsg, setErrorMsg] = useState('');
  // #116: a gravação que falhou, para o «Tentar de novo» ao lado da mensagem dela.
  const [failedSave, setFailedSave] = useState(null);

  // Limpa o item do plano do store assim que foi consumido para os estados
  // iniciais acima — nunca deve reaparecer numa próxima abertura "Novo Treino".
  useEffect(() => {
    if (completingPlanItemRef.current) useAppStore.getState().clearPlanItemPrefill();
  }, []);

  // Foto (IA)
  const [photos, setPhotos] = useState([]); // [{ dataUrl, base64 }]
  // Os prints à vista, para o «Anular» contar o limite e repor dois seguidos no mesmo toque (bloco C, revisão, 1 e 2).
  const photosRef = useRef(photos);
  photosRef.current = photos;
  /* Ponto 7 do redesenho: o mesmo par espera/erro da Refeição
     (src/utils/useAnalysis.js) — a análise por foto é a operação que demora
     e que pode falhar. O registo manual e a edição continuam com `errorMsg`:
     são gravações, não análises de imagem, e não há alternativa manual para
     onde cair. */
  const analysis = useAnalysis({ kind: 'gym' });
  // O limite (429) a guardar à mão, a editar ou a ler os prints: o aviso de saída oferece o rascunho.
  const quotaHit = useQuotaHit();
  const isAnalyzing = analysis.isAnalyzing;
  /* Ler os prints e/ou as observações para o formulário, sem gravar (F2,
     Opção A). `reviewedPhotos` guarda quantos prints havia quando a leitura
     correu: se são os mesmos ao gravar, o servidor não volta a ler. */
  const [reading, setReading] = useState(false);
  const [readNote, setReadNote] = useState(null);
  const [reviewedPhotos, setReviewedPhotos] = useState(null);
  /* Lido ou escrito (revisão do bloco A, 2; a regra da avaliação): lia um print errado, tirava-o, lia o certo
     e ficavam os valores e os exercícios dos dois. `fromRead` (campos) e `readExercises` (exercícios) dizem
     o que veio de uma leitura; `readPhotosRef`, os prints que ela leu; `readGoneRef`, saiu um deles e ficaram
     outros; `readSeqRef` ignora uma leitura ultrapassada por um print tirado. */
  const [fromRead, setFromRead] = useState({});
  const [readExercises, setReadExercises] = useState({});
  const readPhotosRef = useRef(null);
  const pendingReadIdxRef = useRef(null);
  const readGoneRef = useRef(false);
  const readSeqRef = useRef(0);
  // #106: quantos prints havia na última tentativa de leitura (correu bem ou não).
  const [readAttempt, setReadAttempt] = useState(null);
  /* #106: as perguntas da Carol sobre o que leu nos prints (no máximo 3) e as respostas; seguem
     com o registo em carol_questions ao gravar. Uma leitura nova substitui-as. */
  const [printQuestions, setPrintQuestions] = useState([]);
  const [printAnswers, setPrintAnswers] = useState({});

  // Métricas do relógio — opcionais, com ou sem prints.
  const [durationStr, setDurationStr] = useState(planItem?.target_duration_min ? String(planItem.target_duration_min) : '');
  // Bug #127: a duração não foi escrita à mão (veio do plano ou de uma leitura) — a do print
  // substitui-a, também numa 2.ª leitura com mais prints (a soma deles, bug #94).
  const [durationAuto, setDurationAuto] = useState(!!planItem?.target_duration_min);
  const [calories, setCalories] = useState('');
  const [avgHr, setAvgHr] = useState('');
  const [maxHr, setMaxHr] = useState('');
  const [exertion, setExertion] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // Exercícios e séries — na criação (modo Live: picar as séries durante a
  // sessão) e na edição. Séries, objetivos, métricas, categorias, tipo e
  // observações são dados ANALÍTICOS: numa edição, mudá-los passa pelo Coach
  // e regenera a análise. Mudar só a data ou o nome é um update direto, sem
  // custo de API (mesmo padrão da Nutrição — ver MealRegistration.jsx).
  // Forma: utils/gymSets.js (newExercise).
  const [exercises, setExercises] = useState(() => (
    planItem?.prescription
      ? exercisesFromPrescription(planItem.prescription)
      : []
  ));
  // O treino do plano que este registo cumpre: o do botão "Registar sessão" (ligado, sem
  // banner) ou o que o atleta escolheu no banner "Do plano" (F3). 'livre' = não usa o plano.
  // Vai no rascunho persistido: recarregar a página não pode trocar "usei o plano" por "treino livre".
  const [planChoice, setPlanChoice] = useState(planItem ? { id: planItem.id, mode: 'plano' } : null); // { id, mode: 'plano' | 'livre' } | null
  // O Armário de Exercícios: "da última vez" e "+ Do Armário".
  const exerciseLocker = useAppStore(s => s.exerciseLocker);
  const locker = useMemo(() => lockerIndex(exerciseLocker), [exerciseLocker]);
  useEffect(() => { useAppStore.getState().loadExerciseLocker?.(); }, []);
  const [originalSnapshot, setOriginalSnapshot] = useState(null);
  const [isFormDirty, setIsFormDirty] = useState(false);
  // #120: «Preencher à mão» abre o formulário inteiro sem passar pelos prints.
  const [manualOpen, setManualOpen] = useState(false);
  // Sair do registo (aviso, navGuard, beforeunload, destino pendente): RegistrationShell.
  /* Os prints contam (revisão do bloco B, pequenos; como na refeição): um treino só com prints por ler fechava sem
     perguntar. */
  const exit = useRegistrationExit({ isDirty: isFormDirty || photos.length > 0, onClose, draftKey: draftStorageKey });
  const savedLock = useSavedLock();

  // Ao gravar um treino NOVO (foto ou manual), vai sempre para o
  // Calendário, aberto no dia do treino — mesmo padrão de RunAgenda.jsx
  // (Prova) via pendingCalendarDate no store. Se isto veio de "Gravar e
  // sair" a caminho de outro separador (navGuard intercetado), respeita
  // esse destino em vez de o substituir — por isso o alvo pendente é lido
  // ANTES de exit.close() o consumir.
  /* Ponto 9, animação 6 ("Registo confirmado"): o check com impulso
     elástico corre PRIMEIRO e só depois é que o ecrã fecha e leva ao
     destino de sempre. O CreatedRecordModal continua lá — traz o cartão
     analisado e o "Falar com a Carol", que o atleta precisa de ver. */
  const [confirmation, setConfirmation] = useState(null);
  // Gravado: o rascunho deixa de se guardar JÁ, antes da consulta do #121 (que pode demorar 2,5 s).
  const [saved, setSaved] = useState(false);

  const finishCreateAndGoToCalendar = async (createdRecord, label = 'Treino registado') => {
    savedLock.lock(); // gravado: o aviso de saída fecha-se e nada volta a enviar
    const hadPendingNav = exit.hasPendingNav();
    setSaved(true);
    // Gravado: o rascunho apaga-se JÁ, não só ao dispensar a confirmação —
    // se o Android matasse a app com ela à vista, o registo reabria cheio e
    // gravar outra vez duplicava-o (revisão pré-deploy de 5ce5f31).
    clearPersistedFormDraft(draftStorageKey);
    clearGymViewState(draftStorageKey);
    // O primeiro registo deste tipo: a Carol diz o que ele quer dizer
    // (utils/firstRecord.js). Só ao criar — editar a única corrida não é "a primeira".
    const st = useAppStore.getState();
    let first = !isEditing && firstRecordMoment('gym', st, createdRecord);
    /* #121: o store pode estar parcial; «o primeiro» só depois de o histórico real (workout_sessions
       desta conta) o confirmar. Na dúvida, a confirmação de sempre. */
    if (first) {
      const uid = st.session?.user?.id || st.profile?.id;
      if (!(await isFirstInHistory('gym', uid, createdRecord?.id))) first = null;
    }
    /* A análise ao guardar: com a análise da Carol, a folha dela é a confirmação (o RegistrationShell salta o
       visto) e abre no destino. A caminho de outro separador, não (regra 7); numa edição, só se passou pela Carol. */
    const analysis = !hadPendingNav && isDesignV2() && opensSavedAnalysis('gym', createdRecord, { editing: isEditing, reanalyzed: /reanalisad/.test(label) });
    setConfirmation({ label, first, analysis, done: () => {
      exit.close({ saved: true });
      if (!hadPendingNav) {
        setNavGuard(null);
        if (createdRecord && (!isEditing || analysis)) {
          useAppStore.getState().setNewlyCreatedRecord({ type: 'gym', record: createdRecord, ...(analysis ? { analysis: true, label } : {}) });
        }
        useAppStore.getState().setPendingCalendarDate(date);
        useAppStore.getState().setActiveTab('calendario');
      }
    } });
  };

  // Assinatura do que é analítico, para comparar o antes com o agora. Recebe
  // os valores em vez de os ler do estado, para poder ser calculada também a
  // partir da sessão em bruto no momento do carregamento (quando o estado
  // ainda não foi atualizado).
  const analyticalSignature = (v) => JSON.stringify({
    date: v.date,
    kind: v.kind,
    categories: [...(v.categories || [])].sort(),
    classTypes: [...(v.classTypes || [])].sort(),
    notes: (v.notes || '').trim(),
    duration: v.duration ?? null,
    calories: v.calories === '' || v.calories == null ? null : Number(v.calories),
    avgHr: v.avgHr === '' || v.avgHr == null ? null : Number(v.avgHr),
    maxHr: v.maxHr === '' || v.maxHr == null ? null : Number(v.maxHr),
    exertion: v.exertion === '' || v.exertion == null ? null : Number(v.exertion),
    sets: v.sets,
    meta: v.meta,
  });

  const currentSignature = () => analyticalSignature({
    date,
    kind, categories, classTypes, notes,
    duration: parseDurationInput(durationStr),
    calories, avgHr, maxHr, exertion,
    sets: flattenExercises(exercises),
    meta: buildExercisesMeta(exercises),
  });

  useEffect(() => {
    if (!sessionIdToEdit) return;
    const session = gymSessions.find(s => s.id === sessionIdToEdit);
    if (!session) return;
    // Rascunho por gravar guardado localmente (ver formDraftPersistence.js)
    // sobrepõe-se ao valor canónico vindo do servidor — restaura-se UMA VEZ
    // por sessão de edição (restoredForKeyRef), senão este efeito repunha-o
    // a cada vez que voltasse a correr.
    const alreadyRestored = restoredForKeyRef.current === draftStorageKey;
    const persisted = alreadyRestored ? null : restorePersistedFormDraft(draftStorageKey);
    restoredForKeyRef.current = draftStorageKey;
    if (persisted?.numberTexts) draftTexts.restore(persisted.numberTexts);
    // As perguntas da Carol sobre os prints, as respostas e a nota da leitura (20.ª crítica, P2).
    if (Array.isArray(persisted?.printQuestions)) setPrintQuestions(persisted.printQuestions);
    if (persisted?.printAnswers && typeof persisted.printAnswers === 'object') setPrintAnswers(persisted.printAnswers);
    if (persisted?.readNote) setReadNote(persisted.readNote);

    const canonicalExercises = exercisesFromSession(session);
    setDate(persisted?.date ?? (session.date || todayISO()));
    // A BD devolve 'HH:MM:SS'; o input só fala 'HH:MM' (ver startTime.js).
    setStartTime(persisted?.startTime ?? startTimeInputValue(session.start_time));
    setKind(persisted?.kind ?? (session.kind === 'aula' ? 'aula' : 'forca'));
    setName(persisted?.name ?? (session.name || ''));
    setCategories(persisted?.categories ?? (session.categories || []));
    setClassTypes(persisted?.classTypes ?? (session.class_types || []));
    setCustomCategory(persisted?.customCategory ?? '');
    setNotes(persisted?.notes ?? (session.notes || ''));
    setDurationStr(persisted?.durationStr ?? (session.duration_seconds ? formatDurationInput(session.duration_seconds) : ''));
    setDurationAuto(false);
    setCalories(persisted?.calories ?? (session.calories_kcal ?? ''));
    setAvgHr(persisted?.avgHr ?? (session.avg_hr ?? ''));
    setMaxHr(persisted?.maxHr ?? (session.max_hr ?? ''));
    setExertion(persisted?.exertion ?? (session.exertion ?? ''));
    setExercises(persisted?.exercises ?? canonicalExercises);
    // A assinatura de partida compara sempre contra o valor CANÓNICO (do
    // servidor), nunca contra o rascunho restaurado — é assim que um
    // rascunho com séries/métricas diferentes das gravadas dispara "Guardar
    // e Reanalisar" já na primeira renderização.
    setOriginalSnapshot(analyticalSignature({
      date: session.date,
      kind: session.kind === 'aula' ? 'aula' : 'forca',
      categories: session.categories || [],
      classTypes: session.class_types || [],
      notes: session.notes || '',
      duration: session.duration_seconds ?? null,
      calories: session.calories_kcal,
      avgHr: session.avg_hr,
      maxHr: session.max_hr,
      exertion: session.exertion,
      sets: flattenExercises(canonicalExercises),
      meta: buildExercisesMeta(canonicalExercises),
    }));
    if (persisted) { setIsFormDirty(true); setResumed({ savedAt: persisted.savedAt }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionIdToEdit]);

  // Restaura um rascunho de treino NOVO por gravar (ver
  // formDraftPersistence.js) — o caminho de edição está no efeito acima.
  // Corre uma única vez por sessão de criação (restoredForKeyRef), sem
  // depender de `gymSessions`, para não repor o rascunho por cima de
  // alterações recentes sempre que outro treino é gravado em paralelo.
  useEffect(() => {
    if (sessionIdToEdit) return;
    if (restoredForKeyRef.current === draftStorageKey) return;
    restoredForKeyRef.current = draftStorageKey;
    const persisted = restorePersistedFormDraft(draftStorageKey);
    if (!persisted) return;
    setResumed({ savedAt: persisted.savedAt });
    // O dia escolhido no Calendário ganha ao do rascunho.
    if (persisted.date) setDate(persisted.date);
    if (persisted.startTime !== undefined) setStartTime(persisted.startTime);
    if (persisted.kind) setKind(persisted.kind);
    if (persisted.categories) setCategories(persisted.categories);
    if (persisted.classTypes) setClassTypes(persisted.classTypes);
    if (persisted.customCategory !== undefined) setCustomCategory(persisted.customCategory);
    if (persisted.name !== undefined) setName(persisted.name);
    if (persisted.notes !== undefined) setNotes(persisted.notes);
    if (persisted.durationStr !== undefined) { setDurationStr(persisted.durationStr); setDurationAuto(!!persisted.durationAuto); }
    if (persisted.calories !== undefined) setCalories(persisted.calories);
    if (persisted.avgHr !== undefined) setAvgHr(persisted.avgHr);
    if (persisted.maxHr !== undefined) setMaxHr(persisted.maxHr);
    if (persisted.exertion !== undefined) setExertion(persisted.exertion);
    if (persisted.exercises) setExercises(persisted.exercises);
    if (persisted.planChoice !== undefined) setPlanChoice(persisted.planChoice);
    // Os números que não se liam voltam como estavam escritos (20.ª crítica, P2).
    if (persisted.numberTexts) draftTexts.restore(persisted.numberTexts);
    // As perguntas da Carol sobre os prints, as respostas e a nota da leitura (20.ª crítica, P2).
    if (Array.isArray(persisted.printQuestions)) setPrintQuestions(persisted.printQuestions);
    if (persisted.printAnswers && typeof persisted.printAnswers === 'object') setPrintAnswers(persisted.printAnswers);
    if (persisted.readNote) setReadNote(persisted.readNote);
    if (Number.isInteger(persisted.reviewedPhotos)) setReviewedPhotos(persisted.reviewedPhotos);
    if (Number.isInteger(persisted.readAttempt)) setReadAttempt(persisted.readAttempt);
    if (persisted.fromRead && typeof persisted.fromRead === 'object') setFromRead(persisted.fromRead);
    if (persisted.readExercises && typeof persisted.readExercises === 'object') setReadExercises(persisted.readExercises);
    if (Array.isArray(persisted.readIdx)) pendingReadIdxRef.current = persisted.readIdx;
    if (persisted.readGone) readGoneRef.current = true;
    setIsFormDirty(true);
    restoreGymScroll(draftStorageKey);
  }, [sessionIdToEdit, draftStorageKey]);

  /* #125: o scroll do registo guarda-se ao sair da app (o telemóvel bloqueado entre séries) e
     repõe-se com o rascunho; o exercício aberto guarda-se no ExerciseEditor (openStorageKey). */
  useEffect(() => {
    const save = () => {
      if (document.visibilityState && document.visibilityState !== 'hidden') return;
      try { localStorage.setItem(`${draftStorageKey}:scroll`, String(Math.round(window.scrollY || 0))); } catch { /* sem storage */ }
    };
    const onPageHide = () => { try { localStorage.setItem(`${draftStorageKey}:scroll`, String(Math.round(window.scrollY || 0))); } catch { /* sem storage */ } };
    document.addEventListener('visibilitychange', save);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', save);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [draftStorageKey]);

  // Grava o rascunho (com debounce) enquanto houver alterações por gravar —
  // sobrevive a um recarregamento da página (ver formDraftPersistence.js).
  // As fotos guardam-se à parte, em IndexedDB (draftMediaPersistence.js,
  // logo abaixo): em localStorage estouravam a quota.
  usePersistedFormDraft(draftStorageKey, {
    date, startTime, kind, categories, classTypes, customCategory, name, notes, planChoice,
    durationStr, durationAuto, calories, avgHr, maxHr, exertion, exercises,
    numberTexts: draftTexts.texts,
    printQuestions, printAnswers, readNote,
    /* Quantos prints a leitura viu e quantos tentou (revisão do bloco B, dados e registos, 6): sem eles, depois de
       recarregar os prints pediam nova leitura e as respostas repostas à Carol não serviam. Como a Avaliação. */
    reviewedPhotos, readAttempt,
    // De onde veio cada campo e exercício, e que prints foram lidos (pela posição) (revisão do bloco A, 2).
    fromRead, readExercises,
    readIdx: readPhotosRef.current ? readPhotosRef.current.map((p) => photos.indexOf(p)).filter((i) => i >= 0) : null,
    readGone: readGoneRef.current,
  // Com a confirmação à vista o registo está gravado: o rascunho já foi
  // apagado e não volta a guardar-se (revisão pré-deploy de 6e92d67).
  // Só com prints também: sem isto o rascunho ficava sem data e hora (revisão do bloco B, dados e registos, 4).
  }, { isDirty: (isFormDirty || photos.length > 0) && !confirmation && !saved });
  /* Um rascunho que fica sem nada apaga-se (revisão dos dados e registos, 6): juntar uma foto, tirá-la e sair sem ✕
     deixava um rascunho vazio, que no dia seguinte abria com «Retomei o que tinhas escrito» e a data da véspera. */
  const teveFotosRef = useRef(false);
  useEffect(() => {
    if (photos.length) { teveFotosRef.current = true; return; }
    if (teveFotosRef.current && !isFormDirty) { teveFotosRef.current = false; clearPersistedFormDraft(draftStorageKey, { keepRequest: true }); }
  }, [photos.length, isFormDirty, draftStorageKey]);

  /* As fotos do rascunho guardam-se à parte, em IndexedDB
     (draftMediaPersistence.js), para sobreviverem a sair da app e voltar
     (relatado 2026-09-13). Só num registo novo: a editar, as fotos já
     gravadas voltam do servidor. Restaurá-las marca o formulário como
     alterado, para o aviso de saída as proteger. */
  usePersistedDraftMedia(sessionIdToEdit ? null : draftStorageKey, 'photos', photos, (v) => {
    if (pendingReadIdxRef.current && Array.isArray(v)) {
      readPhotosRef.current = pendingReadIdxRef.current.map((i) => v[i]).filter(Boolean);
      pendingReadIdxRef.current = null;
    }
    setPhotos(v); setIsFormDirty(true);
  });

  // Só regenera a análise se os dados analíticos mudaram; mudar apenas a data
  // ou o nome não justifica uma chamada ao Gemini.
  // Sem grupos musculares escolhidos, a reanálise também os tira das
  // observações (inferMuscleGroupsFromNotes em analyze-gym).
  const needsReanalysis = isEditing
    && originalSnapshot !== null
    && currentSignature() !== originalSnapshot;
  // Bug #49: o registo escrito e a edição que reanalisa também esperam pela
  // Carol — o mesmo ecrã de espera da foto, com o formulário bloqueado.
  const savingWithCarol = isSaving && (!isEditing || needsReanalysis);
  const showAnalysis = isAnalyzing || savingWithCarol;

  // O estado de agora, para a leitura (assíncrona) fundir sobre o que está no
  // formulário quando a resposta chega, não sobre o de quando o pedido saiu.
  const formRef = useRef(null);
  formRef.current = { kind, categories, classTypes, name, durationStr, durationAuto, calories, avgHr, maxHr, exertion, exercises };
  /* Um campo lido que ele mudou passa a escrito, e voltar ao valor lido não o devolve à leitura (revisão do bloco
     A, print trocado, 2.ª ronda; a regra das origens, utils/fieldOrigins.js). */
  useEffect(() => {
    const p = podarLidos(formRef.current, fromRead);
    if (p !== fromRead) setFromRead(p);
  });
  /* A duração que está no alvo do plano: automática e não lida. Trocar de treino passa-a para o alvo novo. */
  const durationNoAlvo = () => durationAuto && !(fromRead.durationStr !== undefined && String(fromRead.durationStr) === String(durationStr));

  const toggleIn = (list, value) => (list.includes(value) ? list.filter(c => c !== value) : [...list, value]);
  const handleToggleCategory = (cat) => setCategories(prev => toggleIn(prev, cat));
  const handleToggleClassType = (t) => setClassTypes(prev => toggleIn(prev, t));

  const handleAddCustomCategory = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const val = customCategory.trim().slice(0, 60);
      if (val && !categories.includes(val)) {
        setCategories([...categories, val]);
      }
      setCustomCategory('');
    }
  };

  // Os grupos musculares valem para os dois tipos e ficam; a modalidade só
  // existe numa aula.
  const handleKindChange = (newKind) => {
    setKind(newKind);
    if (newKind !== 'aula') setClassTypes([]);
  };

  // Handle Photo Selection — comprime e normaliza para JPEG (src/lib/image.js,
  // partilhado com a Corrida/Refeição/Corpo); o .base64 resultante é o que
  // vai no pedido de análise por IA.
  const handlePhotoSelect = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    const remaining = MAX_PHOTOS - photos.length;
    if (remaining <= 0) {
      setErrorMsg(printsFull(MAX_PHOTOS, 'prints'));
      return;
    }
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
        photosRef.current = [...photosRef.current, { dataUrl, base64 }];
        setPhotos(photosRef.current);
        // Prints novos: a leitura anterior (bem ou mal sucedida) deixa de valer (#106).
        setReviewedPhotos(null);
        setReadAttempt(null); setPrintQuestions([]); setPrintAnswers({});
      } catch (err) {
        console.warn('Falha a processar imagem', err);
      }
    }
  };

  /* O que veio da leitura e ninguém mudou sai (revisão do bloco A, 2). A duração volta ao alvo do plano, se
     havia um, em vez de ficar vazia (revisão do bloco A, print trocado, extra). */
  const planDurationTarget = () => {
    // chosenPlanItem vem mais abaixo, no mesmo render: isto só corre num toque, já com ele definido.
    const alvo = chosenPlanItem?.target_duration_min;
    return alvo ? String(alvo) : '';
  };
  const largarLidos = () => {
    const form = formRef.current;
    const setters = { categories: setCategories, classTypes: setClassTypes, name: setName, durationStr: setDurationStr, calories: setCalories, avgHr: setAvgHr, maxHr: setMaxHr, exertion: setExertion };
    // O que saiu e com que valor ficou, para o «Anular» do «Seguir sem os prints».
    const campos = {};
    for (const k of untouchedReadFields(form, fromRead)) {
      if (k === 'durationStr') { const alvo = planDurationTarget(); setDurationStr(alvo); setDurationAuto(!!alvo); campos[k] = alvo; }
      else { setters[k](READ_FIELD_EMPTY[k]); campos[k] = READ_FIELD_EMPTY[k]; }
    }
    const largar = new Set(untouchedReadExercises(form.exercises, readExercises));
    if (largar.size) setExercises((prev) => prev.filter((e) => !largar.has(e.key)));
    /* Os exercícios lidos que ele mudou guardam o lugar (revisão do print trocado, 3.ª ronda, 2): a leitura seguinte
       casa-os pelo valor lido e, como o print deles saiu (gone), não pela ordem. */
    const ficam = Object.fromEntries(Object.entries(readExercises || {}).filter(([k]) => !largar.has(k) && form.exercises.some((e) => e.key === k)));
    setFromRead({}); setReadExercises(ficam); readPhotosRef.current = null; readGoneRef.current = Object.keys(ficam).length > 0; setReadNote(null);
    return { campos, exercicios: largar };
  };

  /* O «Anular» de um print tirado ou do «Seguir sem os prints»: volta o que saiu e continua como ficou; o que ele
     mudou, juntou ou tirou entretanto fica. */
  const reporLidos = (antes, levados) => {
    const a = antes.form;
    const agora = formRef.current;
    const setters = { categories: setCategories, classTypes: setClassTypes, name: setName, calories: setCalories, avgHr: setAvgHr, maxHr: setMaxHr, exertion: setExertion };
    const fr = {};
    for (const [k, ficou] of Object.entries(levados.campos)) {
      if (JSON.stringify(agora[k] ?? '') !== JSON.stringify(ficou ?? '')) continue; // mexeu nele entretanto: fica o dele
      if (k === 'durationStr') { setDurationStr(a.durationStr); setDurationAuto(a.durationAuto); } else setters[k](a[k]);
      fr[k] = antes.fromRead[k];
    }
    // Os exercícios que saíram voltam ao sítio deles; os que ele mudou, juntou ou tirou entretanto ficam como estão.
    const atuais = new Map(agora.exercises.map((e) => [e.key, e]));
    const deAntes = new Set(a.exercises.map((e) => e.key));
    const voltam = a.exercises.flatMap((e) => (levados.exercicios.has(e.key) ? [e] : atuais.has(e.key) ? [atuais.get(e.key)] : []));
    setExercises([...voltam, ...agora.exercises.filter((e) => !deAntes.has(e.key))]);
    setFromRead((cur) => ({ ...cur, ...fr }));
    setReadExercises((cur) => ({ ...cur, ...Object.fromEntries([...levados.exercicios].map((k) => [k, antes.readExercises[k]])) }));
    readPhotosRef.current = antes.readPhotos; readGoneRef.current = antes.readGone; setReadNote(antes.readNote);
  };

  /* Tirar um print lido (revisão do bloco A, 2): os campos e os exercícios que vieram da leitura e ninguém mudou
     saem com ele, mesmo com outros lidos a ficar (revisão do print trocado, 3.ª ronda, 3); o que ele escreveu ou
     mexeu fica. Uma leitura a meio fica ultrapassada. */
  const removePhoto = (idx) => {
    const removido = photos[idx];
    const restantes = photos.filter((_, i) => i !== idx);
    const lida = reviewedPhotos !== null && reviewedPhotos === photos.length;
    const foiLido = readPhotosRef.current ? readPhotosRef.current.includes(removido) : lida;
    const antes = { form: formRef.current, fromRead, readExercises, readPhotos: readPhotosRef.current, readGone: readGoneRef.current, readNote, reviewedPhotos, readAttempt, printQuestions, printAnswers };
    readSeqRef.current += 1;
    if (reading) setReading(false);
    // Os lidos saem logo, mesmo com outros prints lidos a ficar, que passam a estar por ler (3.ª ronda, 3).
    const levados = foiLido ? largarLidos() : null;
    if (!restantes.length) setReadNote(null);
    setPhotos(restantes); setReviewedPhotos(null); setReadAttempt(null); setPrintQuestions([]); setPrintAnswers({});
    /* «Anular» (bloco C da 20.ª: também no print, como na avaliação). Vale só enquanto nada mudou nos prints (revisão de
       7674f3f8): começar uma leitura, juntar um print, «Seguir sem os prints» ou fechar tiram-no. Repõe exatamente o
       que havia: o print no lugar dele, a leitura, os valores lidos e as perguntas. */
    mostrarAnular('Print removido.', () => {
      const agoraFotos = photosRef.current;
      photosRef.current = [...agoraFotos.slice(0, idx), removido, ...agoraFotos.slice(idx)];
      setPhotos(photosRef.current);
      setReviewedPhotos(antes.reviewedPhotos); setReadAttempt(antes.readAttempt); setPrintQuestions(antes.printQuestions); setPrintAnswers(antes.printAnswers);
      if (levados) reporLidos(antes, levados);
      else { readPhotosRef.current = antes.readPhotos; readGoneRef.current = antes.readGone; setReadNote(antes.readNote); }
      return true;
    });
  };

  /* O plano do dia (F3): os treinos pendentes do tipo, nos planos aceites.
     Vindo do botão "Registar sessão" já está ligado, sem banner. */
  const coachPlans = useAppStore(st => st.coachPlans);
  const coachPlanItems = useAppStore(st => st.coachPlanItems);
  const pendingPlanItems = useMemo(
    () => (isEditing || planItem ? [] : findPendingPlanItems('ginasio', date, coachPlans, coachPlanItems)),
    [isEditing, planItem, date, coachPlans, coachPlanItems],
  );
  // Um rascunho restaurado pode apontar para um item que entretanto foi
  // cancelado ou concluído por outro registo: esse já não conta (revisão
  // pré-deploy, N3) — o registo volta a ser livre e o banner volta a perguntar.
  const chosenPlanItem = planChoice?.mode === 'plano'
    ? (planItem?.id === planChoice.id
      ? planItem
      : (coachPlanItems || []).find(i => i.id === planChoice.id && i.status === 'pendente') || null)
    : null;
  // O item que este registo vai riscar: o escolhido ('plano') ou, sem escolha,
  // o primeiro pendente do dia ('auto' — treino livre). A analyze-gym recebe-o
  // para comparar o planeado com o feito; o cliente só o liga depois.
  const linkedPlanItem = chosenPlanItem || pendingPlanItems[0] || null;
  const planSource = chosenPlanItem ? 'plano' : 'auto';

  // Mudar a data depois de escolher no banner: o treino escolhido era de outro
  // dia — a escolha desfaz-se e o banner mostra o plano do dia novo (os
  // exercícios ficam). Vindo de "Registar sessão" não: aí a data é editável
  // de propósito, é como se regista que o treino passou para outro dia
  // (specs/plano-de-treino.md §5.2) — a ligação mantém-se (revisão pré-deploy, N1).
  // Só quando é ELE a mudar a data (o input): restaurar um rascunho também
  // muda a data, e isso não pode desfazer a escolha que vem com ele (N4).
  const handleDateChange = (value) => {
    setDate(value);
    setIsFormDirty(true);
    setPlanChoice(prev => (prev && prev.id !== planItem?.id ? null : prev));
  };

  const handleUsePlan = (item) => {
    const incoming = exercisesFromPrescription(item.prescription);
    setPlanChoice({ id: item.id, mode: 'plano' });
    if (!categories.length && item.categories?.length) setCategories(item.categories);
    if (!notes.trim() && item.notes) setNotes(item.notes);
    // A duração entra vazia ou no alvo do treino anterior (revisão do bloco A, print trocado, 2.ª ronda); lida ou escrita, fica.
    if (!durationStr.trim() || durationNoAlvo()) { const alvo = item.target_duration_min ? String(item.target_duration_min) : ''; setDurationStr(alvo); setDurationAuto(!!alvo); }
    if (incoming.length) setExercises(prev => appendExercises(prev, incoming));
    setIsFormDirty(true);
  };
  // "Treino livre": campos vazios; ao gravar, o treino do dia risca-se na mesma, como automático.
  const handleFreeWorkout = () => { setPlanChoice({ id: null, mode: 'livre' }); setManualOpen(true); };

  // Os exercícios do plano do dia, para a Carol casar os nomes (e o objetivo).
  const planBlocks = chosenPlanItem?.prescription?.blocks || [];

  /* Ler os prints e/ou as observações e preencher o formulário. Não grava
     nada: a analyze-gym em mode "preview" só devolve o que leu. */
  const handleRead = async () => {
    if (reading || isSaving || isAnalyzing) return;
    const fromPhotos = photos.length > 0;
    const seq = ++readSeqRef.current;
    const lidasAgora = [...photos];
    // Começa uma leitura: os «Anular» saem (revisão de 7674f3f8 e de b6fe3542).
    tirarAvisos();
    // Reler por cima de uma leitura (a regra das refeições): se falhar, a pergunta e a resposta ficam, como os valores.
    const haviaLeitura = reviewedPhotos !== null;
    setReading(true);
    setReadNote(null);
    try {
      const res = await sameAccount(invokeEdgeFunctionWithTimeout('analyze-gym', {
        body: {
          mode: 'preview',
          images: photos.map(p => p.base64),
          mime_type: 'image/jpeg',
          kind,
          notes: notes.trim() || null,
          plan_blocks: planBlocks.map(b => ({ name: b.name, type: b.type })),
        },
      }, ANALYZE_TIMEOUT_MS));
      if (seq !== readSeqRef.current) return; // ultrapassada: um print saiu entretanto
      const { data, error, isQuota, quotaScope, status } = res;
      // A quota do dia (429): a frase da Carol, sem «Tentar de novo» nem save_failed.
      // #119: o resto em PT (nunca «Failed to send a request to the Edge Function»), com «Tentar outra vez».
      if (error) throw (isQuota || status === 413) ? saveError({ isQuota, quotaScope, status, serverText: error }) : Object.assign(new Error(readErrorText(res)), { retry: true });
      if (data?.error) throw saveRefusal(data.error);
      // Os valores da leitura entram: os «Anular» saem (um tirado agora repunha-se por cima dos lidos).
      tirarAvisos();

      const result = mergePreview(formRef.current, data.preview, planBlocks, { fromRead, readExercises, gone: readGoneRef.current });
      const { patch } = result;
      if (result.algumValor) {
        setFromRead(result.fromRead);
        setReadExercises(result.readExercises);
        readPhotosRef.current = fromPhotos ? lidasAgora : readPhotosRef.current;
        readGoneRef.current = false;
      }
      if (patch.categories) setCategories(patch.categories);
      if (patch.classTypes) setClassTypes(patch.classTypes);
      if (patch.name !== undefined) setName(patch.name);
      if (patch.durationStr !== undefined) {
        // Um lido que sai sem substituto volta ao alvo do plano, se havia um (revisão do bloco A, print trocado, extra).
        const dur = patch.durationStr === '' ? planDurationTarget() : patch.durationStr;
        setDurationStr(dur); setDurationAuto(dur !== '');
      }
      if (patch.calories !== undefined) setCalories(patch.calories);
      if (patch.avgHr !== undefined) setAvgHr(patch.avgHr);
      if (patch.maxHr !== undefined) setMaxHr(patch.maxHr);
      if (patch.exertion !== undefined) setExertion(patch.exertion);
      if (patch.exercises) setExercises(patch.exercises);
      if (Object.keys(patch).length) setIsFormDirty(true);
      const readable = !!data.readable;
      setReviewedPhotos(fromPhotos && readable ? photos.length : null);
      const novas = fromPhotos ? readQuestions(data) : []; // só as de prints: uma leitura das notas não pergunta
      setPrintQuestions(novas);
      // A mesma pergunta que volta numa releitura (o mesmo id e o mesmo texto) fica com a resposta que tinha.
      setPrintAnswers((prev) => Object.fromEntries(Object.entries(prev || {}).filter(([id]) => novas.some((q) => q.id === id && printQuestions.some((p) => p.id === id && p.question === q.question)))));
      setReadNote({ tone: readable ? 'ok' : 'warn', text: readSummary(result, fromPhotos ? 'foto' : 'notas') });
      quotaHit.clear();
    } catch (err) {
      if (seq !== readSeqRef.current) return;
      console.error(err);
      quotaHit.note(err);
      /* Reler que falha (429, rede) mantém a pergunta e a resposta, como nas refeições (revisão da ligação ao plano, 3). */
      if (haviaLeitura) {
        setReadNote({ tone: 'warn', text: `${err.message || READ_FALLBACK_TEXT} Fica a leitura de antes.`, retry: !!err.retry });
        return;
      }
      setPrintQuestions([]); setPrintAnswers({});
      setReadNote({ tone: 'warn', text: err.message || READ_FALLBACK_TEXT, retry: !!err.retry });
    } finally {
      if (seq === readSeqRef.current) {
        setReadAttempt(photos.length);
        setReading(false);
      }
    }
  };
  // #106: com prints por ler, o primeiro passo é lê-los; o «Analisar» vem depois.
  const needsRead = !isEditing && printsNeedRead({ photosCount: photos.length, readCount: reviewedPhotos, attemptedCount: readAttempt });

  /* Bug #70: um treino do plano só com texto ("cadeira extensora, cadeira
     flexora e gémeos, 3-4 séries de 10-12 reps") traz o texto para as notas,
     mas NÃO é lido sozinho (decisão de 2026-10-20): a leitura é uma chamada ao
     Gemini e corria em cada abertura do ecrã, mesmo a quem só espreitava. Lê
     quando o atleta toca em "Preencher o formulário com isto". */

  /* Liga o treino do plano a esta sessão, depois de gravada (specs/plano-de-treino.md
     §5.2). O item é o do banner "Do plano" ou do botão "Registar sessão"
     ('plano'); sem escolha, é o treino pendente desse dia ('auto': um treino
     livre que o risca — decisão 3 do registo unificado). Só ginásio: uma
     corrida planeada no mesmo dia continua pendente — o tipo tem de bater. */
  // `onlyIfFree`: um «Guardar à parte» não tira o treino do plano ao primeiro registo (revisão de 58a521d7, 5).
  const completePlanItemForSession = async (savedSession, { onlyIfFree = false } = {}) => {
    if (!linkedPlanItem) return;
    try {
      await sameAccount(useAppStore.getState().completePlanItem(linkedPlanItem.id, { actualDate: date, sessionId: savedSession?.id || null, source: planSource, onlyIfFree }));
    } catch (err) {
      console.warn('Item do plano não marcado como concluído', err);
    }
  };

  // ----------------------------------
  // ANALISAR TREINO POR FOTO (IA — analyze-gym)
  // ----------------------------------
  /* A hora de início não passa pela Edge Function: quem escreve a linha em
     `workout_sessions` é a analyze-gym, e acrescentar-lhe um campo obriga a
     mexer numa função que faz deploy em produção a cada push a `dev` (ver
     CLAUDE.md). É uma coluna só, sob a mesma RLS "own rows", gravada aqui
     logo a seguir, nos três caminhos (foto, manual e edição). Best-effort de
     propósito: o campo é opcional, e perder o treino já gravado por causa
     dele seria pior do que ficar sem a hora. */
  const persistSessionStartTime = async (session) => {
    if (!session?.id) return session;
    const value = normalizeStartTime(startTime);
    if (value === normalizeStartTime(session.start_time)) return session;
    try {
      const { error } = await sameAccount(supabase
        .from('workout_sessions')
        .update({ start_time: value })
        .eq('id', session.id));
      if (error) throw error;
    } catch (err) {
      console.warn('Hora de início do treino não gravada', err);
      return session;
    }
    return { ...session, start_time: value };
  };

  // O que o formulário manda em todos os caminhos: as métricas do relógio, as
  // séries (força e cardio) e o objetivo de cada exercício.
  const metricsAndSetsBody = () => {
    // Séries do plano com as reps escritas e o kg em branco levam o kg que
    // estava à vista como sugestão (N10).
    const exs = completePlanSets(exercises, locker);
    return {
      duration_seconds: parseDurationInput(durationStr),
      calories_kcal: calories ? parseInt(calories) : null,
      avg_hr: avgHr ? parseInt(avgHr) : null,
      max_hr: maxHr ? parseInt(maxHr) : null,
      exertion: exertion ? parseInt(exertion) : null,
      sets: flattenExercises(exs),
      exercises_meta: buildExercisesMeta(exs),
      ...(linkedPlanItem ? { plan_item_id: linkedPlanItem.id, completion_source: planSource } : {}),
      // Os nomes do plano, para a leitura dos prints os reutilizar (N5).
      ...(planBlocks.length ? { plan_blocks: planBlocks.map(b => ({ name: b.name, type: b.type })) } : {}),
    };
  };

  // A tarefa, separada do gesto: é ela que o "Tentar de novo" repete, com as
  // mesmas fotos e os mesmos campos.
  const analyzePhotosTask = async () => {
    {
      const saveRes = await sameAccount(saveNewRecord('analyze-gym', {
        body: {
          client_request_id: requestId.get(),
          images: photos.map(p => p.base64),
          mime_type: 'image/jpeg',
          date,
          kind,
          name: name.trim() || null,
          categories,
          class_types: kind === 'aula' ? classTypes : [],
          notes: notes.trim() || null,
          // Os prints já foram lidos e revistos: o servidor só os guarda.
          reviewed: reviewedPhotos !== null && reviewedPhotos === photos.length,
          ...metricsAndSetsBody(),
          ...(photos.length ? questionsPayload(printQuestions, printAnswers) : {}),
        },
      }, ANALYZE_TIMEOUT_MS));
      const { data, error } = saveRes;
      if (error) throw saveError(saveRes);
      if (data?.error) throw saveRefusal(data.error);

      const analysed = { ...data.session, workout_session_sets: data.sets || [] };
      if (!Array.isArray(analysed.workout_session_sets) || analysed.workout_session_sets.length === 0) {
        console.warn('Aviso: análise retornou 0 séries', data);
      }
      /* #121 (2026-11-10): a lista de AGORA, não a do render em que se tocou em gravar. A análise
         demora; se as sessões chegaram ao store entretanto (a app acabada de abrir), a lista do clique
         era [] — gravava-se [esta] por cima das 16 e a Carol dizia «O primeiro treino de ginásio». */
      const sessionWithSets = await persistSessionStartTime(analysed);
      setGymSessions(upsertById(useAppStore.getState().gymSessions, sessionWithSets));
      await completePlanItemForSession(sessionWithSets, { onlyIfFree: !!saveRes.apart });
      useAppStore.getState().loadExerciseLocker?.();
      await finishCreateAndGoToCalendar(sessionWithSets, 'Treino registado');
      /* Um pedido novo só com tudo fechado (acertos do «Guardar e sair»): se algo rebentar antes, a trava abre e
         a nova tentativa leva o mesmo pedido, e o servidor devolve o treino já gravado em vez de gravar outro. */
      requestId.renew();
    }
  };

  const handleAnalyzePhotos = () => {
    if (savedLock.isLocked()) return; // gravado: nenhum guardar volta a enviar (useSavedLock)
    if (!photos.length || isAnalyzing) return;
    setErrorMsg('');
    tirarAvisos();
    analysis.run(savedLock.releaseOnFail(analyzePhotosTask));
  };

  // Um valor impossível (uma carga com um zero a mais) não se grava: diz-se qual é, abre-se o
  // exercício onde está e leva-se o foco até ele.
  const [openRequest, setOpenRequest] = useState(null);
  // A editar, o que já estava gravado e ninguém mexeu não trava (um treino antigo com um valor estranho).
  const savedValues = () => {
    const session = isEditing ? (gymSessions || []).find((s) => s.id === sessionIdToEdit) : null;
    return session ? {
      exercises: exercisesFromSession(session), durationSeconds: session.duration_seconds,
      avgHr: session.avg_hr, maxHr: session.max_hr, calories: session.calories_kcal,
    } : null;
  };
  // A duração: o valor lido vai por baixo do campo; o que não se lê diz-se ao sair dele, ou ao guardar.
  const [durationSaid, setDurationSaid] = useState(null); // { message, quiet }
  const durationRead = parseDurationInput(durationStr);
  // A mesma regra em cada campo, ao sair dele (11.ª crítica, P2): antes só se dizia ao guardar.
  const dateProblem = recordDateProblem(date, { saved: isEditing ? (gymSessions || []).find((s) => s.id === sessionIdToEdit)?.date : null });
  // Uma hora de hoje que ainda não chegou (19.ª crítica, P2), como na refeição e no corpo.
  const timeProblem = recordTimeProblem(date, startTime, { saved: isEditing ? (gymSessions || []).find((s) => s.id === sessionIdToEdit)?.start_time : null });
  const metricProblem = (patch) => gymValueProblem(patch, savedValues())?.message || null;
  // O nome em falta é erro do campo do nome, não de cada série (daí o nome de recurso).
  const setProblem = (ex, setKey, field) => {
    const unnamed = !(ex.name || '').trim();
    const message = gymValueProblem({
      exercises: [{ ...ex, name: unnamed ? 'exercício' : ex.name, sets: ex.sets.map((s) => (s.key === setKey ? { ...s, reps: '', weight: '', durationMin: '', distance: '', laps: '', [field]: s[field] } : { key: s.key })) }],
    }, savedValues())?.message || null;
    // Sem nome, a frase não diz «exercício, série 1» (16.ª crítica, P3): está no cartão dele.
    return unnamed && message ? message.replace(/^exercício, série/, 'Série') : message;
  };
  // O nome em falta, com séries escritas, é erro do campo do nome: entra no resumo «Por corrigir» (16.ª crítica, P2).
  const nameProblem = (ex) => {
    const p = gymValueProblem({ exercises: [ex] });
    return p?.field === `gs-name-${ex.key}` ? p.message : null;
  };
  // A editar, um par antigo em que ninguém mexeu não trava.
  const savedHr = savedValues();
  const hrOrderProblem = savedHr && Number(savedHr.avgHr) === Number(avgHr) && Number(savedHr.maxHr) === Number(maxHr) ? null : heartRateOrderProblem(avgHr, maxHr);
  const blockImpossibleValue = () => {
    const all = gymValueProblems({ exercises, durationStr, avgHr, maxHr, calories }, savedValues());
    const [problem] = all;
    if (!problem) return false;
    setErrorMsg(problem.message);
    // Com mais de um, quais são, como nos outros registos (16.ª crítica, P2).
    setBlockedSummary(fieldsSummary(all));
    setBlockedField(problem.field || null);
    blockedMsgRef.current = problem.message;
    if (problem.exerciseKey) setOpenRequest({ key: problem.exerciseKey });
    if (problem.field) focusMissingField(problem.field);
    return true;
  };
  // Corrigido o valor, o aviso dele sai logo, sem esperar por outro «Guardar».
  const blockedMsgRef = useRef(null);
  const [blockedField, setBlockedField] = useState(null);
  const [blockedSummary, setBlockedSummary] = useState(null);
  useEffect(() => {
    const blocked = blockedMsgRef.current;
    if (!blocked) return;
    if (gymValueProblem({ exercises, durationStr, avgHr, maxHr, calories }, savedValues())?.message === blocked) return;
    blockedMsgRef.current = null;
    setBlockedField(null);
    setBlockedSummary(null);
    setErrorMsg((msg) => (msg === blocked ? '' : msg));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exercises, durationStr, avgHr, maxHr, calories]);
  const nothingToSave = !photos.length && gymIsEmpty({ exercises, categories, classTypes, kind, durationStr, calories, avgHr, maxHr, exertion, name, notes });

  // ----------------------------------
  // REGISTO MANUAL — os valores já vêm todos do formulário (nada para o
  // Gemini extrair de imagem nenhuma); o mesmo pedido grava a sessão E gera
  // o comentário do Coach a partir dos números indicados, comparando com
  // sessões anteriores do mesmo tipo — mode:"manual" em analyze-gym.
  // ----------------------------------
  /* «Tentar de novo» envia sempre o formulário de agora (20.ª crítica, P1 5a): a função guardada na falha
     ficava presa ao formulário desse momento, e uma escolha por botão ou uma remoção depois dela perdia-se. */
  const latestSaveRef = useRef({});
  const handleSaveManual = async () => {
    if (savedLock.isLocked()) return; // gravado: nenhum guardar volta a enviar (useSavedLock)
    if (isSaving) return;
    setIsSaving(true);
    tirarAvisos();
    setErrorMsg('');
    try {
      const saveRes = await sameAccount(saveNewRecord('analyze-gym', {
        body: {
          client_request_id: requestId.get(),
          mode: 'manual',
          date,
          kind,
          name: name.trim() || null,
          categories,
          class_types: kind === 'aula' ? classTypes : [],
          notes: notes.trim() || null,
          ...metricsAndSetsBody(),
        },
      }, ANALYZE_TIMEOUT_MS));
      const { data, error } = saveRes;
      if (error) throw saveError(saveRes);
      if (data?.error) throw saveRefusal(data.error);

      const analysed = { ...data.session, workout_session_sets: data.sets || [] };
      if (!Array.isArray(analysed.workout_session_sets) || analysed.workout_session_sets.length === 0) {
        console.warn('Aviso: análise retornou 0 séries', data);
      }
      const sessionWithSets = await persistSessionStartTime(analysed);
      setGymSessions(upsertById(useAppStore.getState().gymSessions, sessionWithSets));

      // Se esta sessão vem do plano (ou bate com um treino de ginásio
      // pendente nesse dia), marca o item como concluído — a data usada é a
      // do formulário, que pode ter sido alterada face ao planned_date (ver
      // specs/plano-de-treino.md §4-§5.2).
      await completePlanItemForSession(sessionWithSets, { onlyIfFree: !!saveRes.apart });
      useAppStore.getState().loadExerciseLocker?.();

      await finishCreateAndGoToCalendar(sessionWithSets, 'Treino registado');
      requestId.renew(); // só com tudo fechado: como na leitura dos prints
    } catch (err) {
      savedLock.unlock(); // rebentou depois de gravado: «Tentar de novo» e o aviso de saída voltam (o mesmo pedido)
      // Fechou «É o mesmo registo?»: nada se gravou, o rascunho e o pedido ficam; nada a dizer.
      if (err?.silent) return;
      console.error(err);
      reportSaveFailure('gym', err, { step: 'manual' });
      quotaHit.note(err);
      const message = saveFailureMessage(err, 'Não consegui guardar o treino agora. Tenta de novo. Não fica repetido.');
      setErrorMsg(message);
      setFailedSave(isNoRetryError(err) ? null : { message, retry: () => latestSaveRef.current.handleSaveManual() });
    } finally {
      setIsSaving(false);
    }
  };

  // ----------------------------------
  // GUARDAR ALTERAÇÕES (edição) — dois caminhos:
  //   • Séries, métricas, categorias, tipo ou observações mudaram → passa
  //     pelo Coach (analyze-gym em mode manual com session_id), que substitui
  //     as séries todas e regenera a análise.
  //   • Só a data/nome mudaram → update direto, sem chamada ao Gemini.
  // ----------------------------------
  const handleSaveEdit = async () => {
    if (savedLock.isLocked()) return; // gravado: nenhum guardar volta a enviar (useSavedLock)
    if (isSaving || blockImpossibleValue()) return;
    setIsSaving(true);
    tirarAvisos();
    setErrorMsg('');
    try {
      const nameParts = kind === 'aula' ? classTypes : categories;
      const finalName = name.trim() || (nameParts.length ? nameParts.join(' e ') : (kind === 'aula' ? 'Aula' : 'Treino'));

      let savedSession = null;
      if (needsReanalysis) {
        const editRes = await sameAccount(invokeEdgeFunctionWithTimeout('analyze-gym', {
          body: {
            mode: 'manual',
            session_id: sessionIdToEdit,
            date,
            kind,
            name: finalName,
            categories,
            class_types: kind === 'aula' ? classTypes : [],
            notes: notes.trim() || null,
            ...metricsAndSetsBody(),
          },
        }, ANALYZE_TIMEOUT_MS));
        const { data, error } = editRes;
        if (error) throw saveError(editRes);
        if (data?.error) throw saveRefusal(data.error);
        savedSession = data?.session ? { ...data.session, workout_session_sets: data.sets || [] } : null;
        useAppStore.getState().clearDismissedIntervention(sessionIdToEdit);
      } else {
        const { error: sessionError } = await sameAccount(supabase
          .from('workout_sessions')
          .update({ date, name: finalName })
          .eq('id', sessionIdToEdit));
        if (sessionError) throw sessionError;
        const currentSession = (gymSessions || []).find(s => s.id === sessionIdToEdit);
        savedSession = currentSession ? { ...currentSession, date, name: finalName } : { id: sessionIdToEdit, date, name: finalName };
      }

      // Antes do loadInitialData, para a recarga já trazer a hora nova.
      savedSession = await persistSessionStartTime(savedSession);

      if (profile?.id) await sameAccount(loadInitialData(profile.id));
      const reanalisado = needsReanalysis && reanalisou('gym', (gymSessions || []).find(s => s.id === sessionIdToEdit), savedSession);
      await finishCreateAndGoToCalendar(savedSession, reanalisado ? 'Treino reanalisado pela Carol' : 'Treino atualizado');
    } catch (err) {
      savedLock.unlock(); // a editar, a nova tentativa atualiza o mesmo treino
      console.error(err);
      reportSaveFailure('gym', err, { step: 'edit' });
      quotaHit.note(err);
      const message = saveFailureMessage(err, 'Não consegui guardar as alterações agora. Tenta de novo.');
      setErrorMsg(message);
      setFailedSave(isNoRetryError(err) ? null : { message, retry: () => latestSaveRef.current.handleSaveEdit() });
    } finally {
      setIsSaving(false);
    }
  };

  /* Ação primária do ecrã — vive na ActionBar fixa (ponto 2 do handoff), não
     no fim do formulário, onde ficava abaixo da dobra. Rótulos inalterados. */
  // Com prints, a Carol lê-os (e o que está escrito ganha); sem prints, grava
  // o que está escrito. A mesma ação, o mesmo rótulo.
  const doAnalyze = () => (photos.length ? handleAnalyzePhotos() : handleSaveManual());

  /* Séries do plano por confirmar ao gravar: em vez de as deixar cair em
     silêncio (uma sessão com 0 séries e "ficou tudo de fora" — revisão
     pré-deploy, N2), pergunta-se: marcá-las como feitas, ou gravar só as
     confirmadas. */
  const [confirmPlanSets, setConfirmPlanSets] = useState(false);
  const [saveAfterMark, setSaveAfterMark] = useState(false);
  const unconfirmedPlanSets = exercises.some(hasUnconfirmedPlanSets);
  /* #105: exercícios por terminar (alguma série sem ✓) → pergunta antes de gravar. Sem prints:
     com prints, as séries vêm da leitura. As séries do plano por confirmar têm o seu próprio aviso. */
  const [confirmUnfinished, setConfirmUnfinished] = useState(false);
  /* Só as séries vazias (20.ª crítica, P2): quem regista depois do treino escreve as repetições e o peso sem tocar
     no ✓, e via o aviso sempre. Uma série com valores grava-se com ou sem ✓ (flattenExercises). */
  const emptySet = (st) => [st.reps, st.weight, st.durationMin, st.distance, st.laps].every((v) => v === '' || v == null);
  const unfinishedExercises = exercises.filter(ex => (ex.name || '').trim() && ex.sets.some(st => !st.done && emptySet(st)));
  const handleAnalyze = () => {
    if (savedLock.isLocked()) return; // gravado: nenhum guardar volta a enviar (useSavedLock)
    if (needsRead) { handleRead(); return; }
    if (blockImpossibleValue()) return;
    if (nothingToSave) return; // um treino vazio não segue para o servidor
    // Com prints, as séries do plano por confirmar caem e a leitura dos prints
    // preenche o que ele fez — "marcar todas" ali poria os alvos por cima do
    // que o print mostra (revisão pré-deploy, B1). O aviso é só sem prints.
    if (!isEditing && !photos.length && unconfirmedPlanSets) {
      exit.hideUnsaved();
      setConfirmPlanSets(true);
      return;
    }
    if (!isEditing && !photos.length && unfinishedExercises.length) {
      exit.hideUnsaved();
      setConfirmUnfinished(true);
      return;
    }
    doAnalyze();
  };
  const closeUnfinishedDialog = () => { exit.cancelLeave(); setConfirmUnfinished(false); refocusIfLost('gr-guardar'); };
  useEscapeClose(closeUnfinishedDialog, confirmUnfinished);
  // "Voltar" (ou Escape, ou tocar fora) fecha sem gravar e esquece uma saída
  // pedida pelo "Gravar e sair" (M5).
  const closePlanSetsDialog = () => { exit.cancelLeave(); setConfirmPlanSets(false); refocusIfLost('gr-guardar'); };
  useEscapeClose(closePlanSetsDialog, confirmPlanSets);
  const markAllAndSave = () => {
    setExercises(prev => prev.map(ex => (hasUnconfirmedPlanSets(ex) ? markAllDone(ex, lockerEntryFor(locker, ex.name)) : ex)));
    setConfirmPlanSets(false);
    setIsFormDirty(true);
    setSaveAfterMark(true);
  };
  // Grava depois de o estado já ter as séries marcadas (o render seguinte).
  useEffect(() => {
    if (!saveAfterMark) return;
    setSaveAfterMark(false);
    doAnalyze();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveAfterMark]);
  /* #120 (a criar): o registo começa pelo print, como a Nova corrida. Antes de haver alguma coisa
     no formulário (rascunho, plano, leitura) só se vê o passo dos prints, com «Ler os prints e
     preencher» e, por baixo, «Preencher à mão». A leitura, o plano e o rascunho abrem o resto. */
  const shotStage = !isEditing && !manualOpen && !isFormDirty && reviewedPhotos == null;
  const primaryAction = shotStage && !photos.length ? (
    <AwaitingReadAction label="Guardar treino" hint="Junta os prints da app de treino, ou preenche à mão." />
  ) : isEditing && !isFormDirty && !isSaving && !(analysis.hasFailed && !analysis.quota) && !needsReanalysis ? (
    <BlockedAction label="Guardar alterações" reason={NOTHING_CHANGED_TEXT} />
  ) : isEditing ? (
    <SaveRecordButton
      id="gr-guardar"
      onClick={handleSaveEdit}
      disabled={isSaving}
      busy={isSaving}
      retry={analysis.hasFailed && !analysis.quota}
      label="Guardar alterações"
      note={needsReanalysis}
    />
  ) : needsRead ? (
    <AwaitingReadAction label="Guardar treino" />
  ) : nothingToSave && !isSaving && !isAnalyzing ? (
    <BlockedAction label="Guardar treino" reason={EMPTY_TEXT} />
  ) : (
    <SaveRecordButton
      id="gr-guardar"
      onClick={handleAnalyze}
      disabled={isSaving || isAnalyzing || reading}
      busy={isSaving || isAnalyzing}
      retry={analysis.hasFailed && !analysis.quota}
      label="Guardar treino"
    />
  );

  // A falha da análise, na barra: a causa e o que fazer; o botão passa a «Tentar de novo».
  const failure = analysis.hasFailed ? (
    <AnalysisFailure
            detail={analysis.error}
            quota={analysis.quota}
            keptOld={analysis.keptOld}
            onManual={!isEditing && photos.length
              ? () => {
                // Os prints saem com «Anular» (19.ª crítica, A3-6): saíam sem volta.
                /* E o que só veio deles também (revisão do bloco A, print trocado, extra): o exercício e a FC
                   desse print ficavam. O «Anular» devolve tudo. */
                /* O «Anular» devolve só o que saiu e continua como ficou (revisão do bloco A, print trocado, 2.ª
                   ronda): o que ele escreveu entretanto fica. */
                // O «Anular» de um print tirado sai: os prints mudam (revisão de 7674f3f8).
                mostrarAnular.tirarTodos();
                const f = formRef.current;
                const antes = { photos, reviewedPhotos, form: f, fromRead, readExercises, readPhotos: readPhotosRef.current, readGone: readGoneRef.current, readNote, printQuestions, printAnswers };
                readSeqRef.current += 1;
                const levados = largarLidos();
                setPhotos([]); setReviewedPhotos(null); analysis.reset(); setIsFormDirty(true);
                /* O «Anular» vale só enquanto nada mudou nos prints (revisão de 7674f3f8): juntar um print ou começar uma
                   leitura tira-o. Repõe exatamente o que havia; o que ele escreveu entretanto fica. */
                mostrarAnular(antes.photos.length === 1 ? 'Print retirado.' : 'Prints retirados.', () => {
                  photosRef.current = antes.photos; setPhotos(antes.photos);
                  reporLidos(antes, levados);
                  setReviewedPhotos(antes.reviewedPhotos); setPrintQuestions(antes.printQuestions); setPrintAnswers(antes.printAnswers);
                  return true;
                }, { encadear: false });
              }
              : undefined}
            manualLabel="Seguir sem os prints"
          >
            As fotos continuam aqui. Podes tentar outra vez ou registar só o que escreveste: eu faço as contas na mesma.
          </AnalysisFailure>
  ) : null;

  const status = (
    <>
        {/* Ponto 7 — espera: esqueleto onde o resultado vai aparecer, com o
            formulário bloqueado mas visível. */}
        {showAnalysis && <AnalysisSkeleton kind="gym" manual={!isAnalyzing} />}

    </>
  );

  // Os diálogos das séries do plano ficam por cima, como antes.
  const unfinishedDialog = confirmUnfinished ? (
    <>
      <div className="v2-sh-scrim fixed inset-0 z-40" onClick={closeUnfinishedDialog} aria-hidden="true" />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="gr-unfinished-title"
        aria-describedby="gr-unfinished-desc"
        data-testid="gr-unfinished-dialog"
        className="v2-sh-sheet v2-rgym-sheet fixed inset-x-0 bottom-0 z-50"
      >
        <p id="gr-unfinished-title" className="v2-rgym-sheet-t">
          {unfinishedExercises.length === 1 ? 'Tens um exercício por terminar' : `Tens ${unfinishedExercises.length} exercícios por terminar`}
        </p>
        <p id="gr-unfinished-desc" className="v2-rgym-sheet-d">
          {unfinishedExercises.map(ex => ex.name.trim()).join(', ')}: há séries sem ✓. Queres guardar o treino assim?
        </p>
        <div className="v2-rgym-acts">
          <button type="button" autoFocus onClick={() => { setConfirmUnfinished(false); doAnalyze(); }}
            className="v2-btn">
            Guardar assim
          </button>
          <button type="button" onClick={closeUnfinishedDialog} className="v2-btn is-quiet">
            Cancelar e continuar o treino
          </button>
        </div>
      </div>
    </>
  ) : null;

  const planSetsDialog = confirmPlanSets ? (
    <>
      <div className="v2-sh-scrim fixed inset-0 z-40" onClick={closePlanSetsDialog} aria-hidden="true" />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="gr-plan-sets-title"
        aria-describedby="gr-plan-sets-desc"
        className="v2-sh-sheet v2-rgym-sheet fixed inset-x-0 bottom-0 z-50"
      >
        <p id="gr-plan-sets-title" className="v2-rgym-sheet-t">Há séries do plano por confirmar</p>
        <p id="gr-plan-sets-desc" className="v2-rgym-sheet-d">
          Fizeste-as como estavam no plano? As que ficarem por confirmar não contam como feitas.
        </p>
        <div className="v2-rgym-acts">
          <button type="button" autoFocus onClick={markAllAndSave} className="v2-btn">
            Marcar todas como feitas e guardar
          </button>
          <button type="button" onClick={() => { setConfirmPlanSets(false); doAnalyze(); }} className="v2-btn is-quiet">
            Guardar só as confirmadas
          </button>
          <button type="button" onClick={closePlanSetsDialog} className="v2-act v2-rgym-back">
            Voltar
          </button>
        </div>
      </div>
    </>
  ) : null;

  /* O banner do plano do dia: dentro de «Que treino foi», ou (no passo do print) por baixo. */
  const planBanner = pendingPlanItems.length > 0 ? (
    <PlanPrefillBanner
      items={pendingPlanItems}
      describe={describePlanItem}
      chosenId={planChoice?.mode === 'plano' ? planChoice.id : null}
      mode={planChoice?.mode || null}
      onUse={handleUsePlan}
      onFree={handleFreeWorkout}
      onChange={() => { if (durationNoAlvo()) { setDurationStr(''); setDurationAuto(false); } setPlanChoice(null); }}
      dayLabel={date === todayISO() ? 'hoje' : formatDay(date)}
      freeCountsAs={pendingPlanItems.length > 1 ? describePlanItem(pendingPlanItems[0]) : null}
    />
  ) : null;

  /* #120: a criar, os prints vêm à cabeça (passo 1), como na Nova corrida, com o «Ler os prints e
     preencher» grande. Escondidos a editar: editar é sempre pelos campos, sem foto nova (o mesmo
     padrão da Corrida e da Refeição). #106: com prints, o primeiro passo é «Ler os prints e
     preencher» (desfaz o bug #72); o «Analisar treino» só vem depois da leitura. */
  const printsSection = (
    <RegistrationSection step={1} title="Prints da sessão" optional done={photos.length > 0} className="[&>*]:mb-0!">
      <PhotoReadSection
        // O «opcional» já está no título da secção (14.ª crítica, P3: aparecia duas vezes).
        emptyTitle="Prints da app de treino"
        photos={photos}
        maxPhotos={MAX_PHOTOS}
        onSelect={handlePhotoSelect}
        onRemove={removePhoto}
        // #110: a leitura faz-se sempre aqui, junto das fotos (por ler, o «Analisar» da barra fica desativado); depois de lidos, este deixa reler.
        onRead={handleRead}
        readDone={!!photos.length && reviewedPhotos === photos.length}
        reading={reading}
        note={readNote}
      />
      <PrintQuestions questions={printQuestions} answers={printAnswers} onChange={(a) => { setPrintAnswers(a); setIsFormDirty(true); }} />
    </RegistrationSection>
  );
  // A editar não há o passo dos prints: os outros contam a partir de 1.
  const stepOf = (n) => (isEditing ? n - 1 : n);

  latestSaveRef.current = { handleSaveManual, handleSaveEdit };
  return (
    <DraftTextsContext.Provider value={draftTexts.value}>
    <RegistrationShell
      savedLock={savedLock}
      accent="var(--gym)"
      icon={Dumbbell}
      title={isEditing ? 'Editar treino' : 'Novo treino'}
      titleNote={planItem ? planItemWithDay(planItem) : null}
      exit={exit}
      // O limite do dia (429): o aviso de saída deixa sair e guardar o rascunho (20.ª crítica, P2).
      quota={leaveQuota(analysis.quota, quotaHit.hit)}
      status={<><DraftResumedNote resumed={resumed} onRestart={onRestart ? () => onRestart(draftStorageKey) : null} />{status}</>}
      busy={showAnalysis || reading}
      onSaveAndLeave={isEditing ? handleSaveEdit : handleAnalyze}
      // A meio da análise também (revisão de 58a521d7, 1): «Sair sem guardar» ficava ativo, como nos outros três não.
      isSaving={isSaving || isAnalyzing}
      confirmation={confirmation}
      primaryAction={primaryAction}
      failure={failure}
      error={{ message: errorMsg, summary: errorMsg && blockedField ? blockedSummary : null, field: errorMsg ? blockedField : null, onClear: blockedField ? null : () => setErrorMsg(''), onRetry: failedSave && failedSave.message === errorMsg ? failedSave.retry : null, retrying: isSaving }}
      leaveMissing={!isEditing && nothingToSave ? `Para guardar: ${EMPTY_TEXT.charAt(0).toLowerCase()}${EMPTY_TEXT.slice(1)}` : null}
      overlays={<>{planSetsDialog}{unfinishedDialog}</>}
    >
      <div className="v2-screen v2-reg v2-rgym" data-testid="gym-registration-v2">
      {/* #120: os prints à cabeça, como na Nova corrida. */}
      {!isEditing && printsSection}
      {shotStage && (
        <button type="button" className="v2-reg-manual" data-testid="gym-reg-manual" onClick={() => { setManualOpen(true); focusFirstField(); }}>
          Preencher à mão
        </button>
      )}
      {shotStage && planBanner}
      {!shotStage && (<>
      {/* Um painel por passo (RegistrationSection): o espaço entre campos é o `gap` da secção. */}
      <RegistrationSection
        step={stepOf(2)}
        title="Que treino foi"
        done={categories.length > 0 || classTypes.length > 0 || !!name.trim()}
        className="[&>*]:mb-0!"
      >
        <div>
          <p id="gr-tipo-sessao-t" className="v2-rgym-lbl">Tipo de sessão</p>
          <div role="group" aria-labelledby="gr-tipo-sessao-t" className="v2-rgym-kind" data-testid="gr-kind">
            {GYM_KINDS.map(k => {
              const Icon = k.icon;
              return (
                <button
                  key={k.key}
                  type="button"
                  aria-pressed={kind === k.key}
                  onClick={() => { handleKindChange(k.key); setIsFormDirty(true); }}
                >
                  <Icon size={16} aria-hidden="true" /> {k.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Data e hora: a hora ao lado da data, opcional. É ela que deixa a Carol ver um treino às
            22:30 a cortar o sono (specs/plano-de-prova.md, «A véspera e a hora»). */}
        <div className="v2-rgym-grid">
          <div className="min-w-0">
            <label htmlFor="gr-data-do-treino" className="v2-rgym-lbl">Data do treino</label>
            <FieldInput id="gr-data-do-treino"
              type="date"
              aria-label="Data do treino"
              value={date}
              max={todayISO()}
              problem={dateProblem}
              onChange={e => handleDateChange(e.target.value)}
            />
          </div>
          <div className="min-w-0">
            <label htmlFor="gr-hora-do-treino" className="v2-rgym-lbl">Hora (opcional)</label>
            <FieldInput id="gr-hora-do-treino"
              type="time"
              aria-label="Hora do treino"
              problem={timeProblem}
              value={startTime}
              onChange={e => { setStartTime(e.target.value); setIsFormDirty(true); }}
            />
          </div>
        </div>

        {planBanner}

        <div>
          <label htmlFor="gr-nome-da-sessao-opcional-ex" className="v2-rgym-lbl">
            Nome da sessão (opcional), por exemplo «{kind === 'aula' ? 'Aula de HIIT' : 'Peito e tríceps'}»
          </label>
          <FieldInput id="gr-nome-da-sessao-opcional-ex"
            type="text"
            maxLength={80}
            value={name}
            onChange={e => { setName(e.target.value); setIsFormDirty(true); }}
            placeholder="Nome do treino"
          />
        </div>

        {kind === 'aula' && (
          <ChipPicker
            id="gr-tipo-aula"
            label="Tipo de aula, podes escolher vários"
            options={CLASS_TYPES}
            selected={classTypes}
            onToggle={(t) => { handleToggleClassType(t); setIsFormDirty(true); }}
          />
        )}
        <ChipPicker
          id="gr-grupos-musculares"
          label={kind === 'aula' ? 'Grupos musculares (opcional), podes escolher vários' : 'Grupos musculares, podes escolher vários'}
          hint={categories.length === 0 ? 'Se não escolheres, tiro-os das observações.' : null}
          options={MUSCLE_GROUPS}
          labelOf={muscleGroupLabel}
          selected={categories}
          onToggle={(c) => { handleToggleCategory(c); setIsFormDirty(true); }}
        />
      </RegistrationSection>

      <RegistrationSection step={stepOf(3)} title="Exercícios" done={exercises.some((ex) => (ex.name || '').trim()) && !gymValueProblem({ exercises }, savedValues())} className="[&>*]:mb-0!">
        <ExerciseEditor
          exercises={exercises}
          onChange={(next) => { setExercises(next); setIsFormDirty(true); }}
          locker={locker}
          lockerRows={exerciseLocker}
          onOpenLocker={() => useAppStore.getState().loadExerciseLocker?.()}
          openStorageKey={`${draftStorageKey}:aberto`}
          openRequest={openRequest}
          setProblem={setProblem}
          nameProblem={nameProblem}
          anularLinha={anularLinha}
          anularExercicio={anularExercicio}
        />
      </RegistrationSection>

      <RegistrationSection step={stepOf(4)} title="Como correu" optional className="[&>*]:mb-0!">
        <div>
          {/* Sem «(opcional)»: a secção «Como correu» já o diz (15.ª crítica, P3). */}
          <p id="gr-metricas-t" className="v2-rgym-lbl">Métricas do relógio</p>
          <div role="group" aria-labelledby="gr-metricas-t" className="v2-rgym-grid">
            <div className="min-w-0">
              <label htmlFor="gr-duracao-ex-43m" className="v2-rgym-lbl is-sub">Duração</label>
              <FieldInput id="gr-duracao-ex-43m"
                type="text"
                inputMode="text"
                className="v2-num"
                value={durationStr}
                // A mesma regra dos outros campos: conta na barra e diz-se uma só vez (13.ª crítica, P2).
                problem={metricProblem({ durationStr })}
                onProblem={(message, quiet) => setDurationSaid(message ? { message, quiet } : null)}
                onChange={e => { setDurationStr(e.target.value); setDurationAuto(false); setIsFormDirty(true); }}
                aria-describedby={durationSaid ? undefined : 'gr-duracao-lida'}
              />
              {durationSaid
                ? <FieldErrorText id={fieldErrorIdOf('gr-duracao-ex-43m')} className="mt-1" quiet={durationSaid.quiet}>{durationSaid.message}</FieldErrorText>
                : <p id="gr-duracao-lida" data-testid="gr-duracao-lida" className="v2-rgym-hint mt-1">{durationRead ? describeDuration(durationRead) : 'Por exemplo, 45 min ou 1h30.'}</p>}
            </div>
            <div className="min-w-0">
              <label htmlFor="gr-calorias-kcal" className="v2-rgym-lbl is-sub">Calorias (kcal)</label>
              <FieldInput id="gr-calorias-kcal"
                number="metros"
                className="v2-num"
                value={calories}
                problem={metricProblem({ calories })}
                onChange={e => { setCalories(e.target.value); setIsFormDirty(true); }}
                placeholder="ex.: 350"
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="gr-fc-media-bpm" className="v2-rgym-lbl is-sub">FC média (bpm)</label>
              <FieldInput id="gr-fc-media-bpm"
                type="number"
                min="0"
                step="1"
                className="v2-num"
                value={avgHr}
                problem={metricProblem({ avgHr })}
                onChange={e => { setAvgHr(e.target.value); setIsFormDirty(true); }}
                placeholder="ex.: 135"
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="gr-fc-maxima-bpm" className="v2-rgym-lbl is-sub">FC máxima (bpm)</label>
              <FieldInput id="gr-fc-maxima-bpm"
                type="number"
                min="0"
                step="1"
                className="v2-num"
                value={maxHr}
                problem={metricProblem({ maxHr }) || hrOrderProblem}
                onChange={e => { setMaxHr(e.target.value); setIsFormDirty(true); }}
                placeholder="ex.: 168"
              />
            </div>
          </div>
        </div>

        {/* O esforço como no registo de corrida: duas linhas de 5, cada botão com 44×44 px no mínimo
            (dez numa linha não cabiam a 375 px); o grupo tem nome e cada botão diz se está escolhido. */}
        <div>
          {/* Sem «opcional»: a secção «Como correu» já o diz (16.ª crítica, P3). */}
          <p id="gr-esforco-t" className="v2-rgym-lbl">Esforço (1 a 10)</p>
          <div role="group" aria-labelledby="gr-esforco-t" aria-describedby="gr-esforco-d" className="v2-rgym-effort" data-testid="gr-effort">
            {Array.from({ length: 10 }).map((_, i) => (
              <button
                key={i}
                type="button"
                className="v2-num"
                aria-pressed={exertion == i + 1}
                onClick={() => { setExertion(exertion == i + 1 ? '' : i + 1); setIsFormDirty(true); }}
              >
                {i + 1}
              </button>
            ))}
          </div>
          <p id="gr-esforco-d" className="v2-rgym-hint">
            {exertion ? <b>Escolheste {exertion}. </b> : null}
            1 é muito leve e 10 é o máximo. Só preenche se ajudar a explicar como correu.
          </p>
        </div>

        <div>
          <label htmlFor="gr-observacoes-opcional-ex" className="v2-rgym-lbl">
            Observações, por exemplo «{kind === 'aula' ? 'aula puxada, professor novo' : 'treino de força, peso corporal'}»
          </label>
          <FieldTextarea id="gr-observacoes-opcional-ex"
            rows={2}
            maxLength={500}
            value={notes}
            onChange={e => { setNotes(e.target.value); setIsFormDirty(true); }}
            placeholder="Contexto do treino..."
            className="resize-none"
          />
          {/* #99: sem o botão «Preencher o formulário com isto»: as observações seguem com o
              registo e a Carol lê-as ao analisar. */}
        </div>
      </RegistrationSection>
      </>)}

        {/* A intervenção da Carol neste registo, o mesmo componente do cartão e do «Registo
            guardado» (2026-10-05): «Falar com a Carol» não dispensa e só fecha o formulário se o
            separador mudar de facto; «Dispensar» usa a chave única do tipo (utils/recordIntervention.js). */}
        {isEditing && (
          <CarolInterventionActions
            record={(gymSessions || []).find(s => s.id === sessionIdToEdit)}
            type="gym"
            onTalked={() => exit.close({ navigating: true })}
          />
        )}
      </div>
    </RegistrationShell>
    </DraftTextsContext.Provider>
  );
}

export default withDraftRestart(GymRegistration);
