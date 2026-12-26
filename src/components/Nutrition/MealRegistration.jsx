import React, { useState, useEffect, useMemo, useRef } from 'react';
import { saveNewRecord } from '../../utils/saveResend';
import { showUndoToast } from '../shared/undoToast';
import { useToast } from '../shared/ToastProvider';
import { focusAfterRemove, focusFirstField, rescueFocus } from '../../utils/usefulFocus';
import { useFeature } from '../../utils/features';
import { recordDateProblem, recordTimeProblem } from '../../utils/plausibleValues';
import { dayLabel } from '../../utils/dayLabel';
import { Camera, ImagePlus, X, Trash2, Plus } from 'lucide-react';
import { format } from 'date-fns';
import { useAppStore } from '../../store';
import { opensSavedAnalysis, reanalisou } from '../../utils/savedAnalysis';
import { isDesignV2 } from '../../utils/designV2';
import { scopedDraftKey } from '../../utils/draftScope';
import { useDraftUserId } from '../../utils/useDraftUserId';
import { supabase, invokeEdgeFunctionWithTimeout } from '../../lib/supabase';
import { ANALYZE_TIMEOUT_MS } from '../../lib/edgeTimeouts';
import { compressImage } from '../../lib/image';
import SaveRecordButton from '../shared/registration/SaveRecordButton';
import { firstRecordMoment } from '../../utils/firstRecord';
import '../../styles/v2-components.css';
import '../../styles/v2-mealreg.css';
import { AnalysisSkeleton, AnalysisFailure } from '../shared/AnalysisState';
import useAnalysis from '../../utils/useAnalysis';
import { leaveQuota } from '../../utils/useQuotaHit';
import { usePersistedFormDraft, restorePersistedFormDraft, clearPersistedFormDraft, dayDraftKey } from '../../utils/formDraftPersistence';
import { normalizeStartTime, startTimeInputValue } from '../../utils/startTime';
import { suggestedMealTime } from '../../utils/dayOrder';
import { usePersistedDraftMedia } from '../../utils/draftMediaPersistence';
import { compatibleMealTypes } from '../../utils/nutrition';
import { foodDefaultGrams, foodKey, habitualsForMealType, isKnownFood, isPantryComplete, markMealTemplateUsed, pantrySuggestions, portionText, templateItems, templatesForMealType, variantsOf } from '../../utils/pantry';
import CarolInterventionActions from '../shared/CarolInterventionActions';
import RegistrationShell, { focusMissingField } from '../shared/registration/RegistrationShell';
import RegistrationSection from '../shared/registration/RegistrationSection';
import useRegistrationExit from '../shared/registration/useRegistrationExit';
import useSavedLock from '../shared/registration/useSavedLock';
import { DraftResumedNote, withDraftRestart } from '../shared/registration/DraftResumed';
import PlanPrefillBanner from '../shared/registration/PlanPrefillBanner';
import { mealSuggestionsFor } from '../../utils/planPrefill';
import { FieldInput, FieldTextarea, WithFieldError, caretToEnd, isUnreadableNumber, unreadableText, DraftTextsContext, useDraftTexts } from '../shared/registration/Field';
import { useClientRequestId, upsertById, } from '../../utils/clientRequestId';
import { saveError, saveFailureMessage, saveRefusal, isNoRetryError, isQuotaError } from '../../utils/saveFailure';
import { readErrorText } from '../../utils/clientRequestId';
import { ReadPrintsButton } from '../shared/registration/PhotoReadSection';
import { printsNeedRead, AwaitingReadAction, BlockedAction, NOTHING_CHANGED_TEXT } from '../shared/registration/printsGate';
import { PrintQuestions, questionsPayload, readQuestions } from '../shared/CarolQuestionsForm';
import { MEAL_MAX_ITEMS, MEAL_MAX_ITEMS_TEXT, MEAL_MAX_QUESTIONS, gramsProblem, splitWrittenAfterRead, mealReadNote, previewItems, reviewedItemsPayload, reviewedItemsProblem, writtenItemsPayload, writtenItemsProblem, writtenSignature } from '../../utils/mealRead';
import { sameAccount } from '../../utils/accountScope';
import { printsCount, printsFull, printsLeftOut } from '../../utils/printsText';

/* Espelha MEAL_TYPES em supabase/functions/analyze-meal e mealTypeLabel()
   em src/utils/nutrition.js — as duas usam hífen (ex.: "pequeno-almoco"). A
   versão anterior deste ficheiro usava underscore ("pequeno_almoco"), que a
   Edge Function rejeitava com 400 "Tipo de refeição inválido" — nunca dava
   para notar porque o botão era um placeholder e nunca chegava a chamá-la. */
const MEAL_TYPES = [
  { key: 'pequeno-almoco', label: 'Pequeno-almoço' },
  { key: 'lanche-manha', label: 'Lanche da manhã' },
  { key: 'almoco', label: 'Almoço' },
  { key: 'lanche', label: 'Lanche' },
  { key: 'jantar', label: 'Jantar' },
  { key: 'ceia', label: 'Ceia' },
];

// O motivo do botão inativo com o formulário vazio (8.ª crítica, P2).
const EMPTY_TEXT = 'Escreve um alimento, ou descreve a refeição nas observações.';
const MEAL_READ_FIRST_TEXT = 'Primeiro leio as fotos. Depois revês e guardas.';
const MEAL_WAIT_READ_TEXT = 'Espera que eu acabe de ler as fotos.';
// A editar, um alimento sem nome saía da refeição ao guardar, calado (19.ª crítica, P2).
const ITEM_NAME_MISSING = 'Falta o nome deste alimento: escreve-o, ou tira-o da lista.';
const MAX_PHOTOS = 6; // espelha MAX_PHOTOS em supabase/functions/analyze-meal
const MAX_NOTES = 500; // espelha MAX_NOTES_LENGTH em supabase/functions/analyze-meal

/** As observações sem o texto que uma sugestão do plano lá pôs — só se estiver
 *  numa linha sozinha, tal e qual; leva a quebra de linha que a juntou e mais
 *  nada do que ele escreveu. */
export function withoutSuggestion(notes, texto) {
  const n = notes || '';
  if (!texto) return n;
  const lines = n.split('\n');
  const at = lines.lastIndexOf(texto);
  if (at === -1) return n;
  lines.splice(at, 1);
  return lines.join('\n');
}

function getDefaultMealType() {
  const hour = new Date().getHours();
  const minute = new Date().getMinutes();
  const time = hour + minute / 60;
  
  if (time >= 5 && time < 10.5) return 'pequeno-almoco'; // 05:00 - 10:30
  if (time >= 10.5 && time < 12) return 'lanche-manha';  // 10:30 - 12:00
  if (time >= 12 && time < 15) return 'almoco';          // 12:00 - 15:00
  if (time >= 15 && time < 19) return 'lanche';          // 15:00 - 19:00
  if (time >= 19 && time < 22.5) return 'jantar';        // 19:00 - 22:30
  return 'ceia';                                         // 22:30 - 05:00
}

function MealRegistration({ onClose, dateIso = null, mealIdToEdit = null, onRestart = null }) {
  const { profile, meals, setMeals, loadInitialData, setNavGuard, coachPlans, coachPlanItems, session, pantryFoods: storedPantry, mealTemplates: storedTemplates, foodRules: storedRules, pantryLoaded, pantryUserId, loadPantry } = useAppStore();
  // Idempotência (2026-11-01): o mesmo id em todas as tentativas de gravar este registo novo.
  // A despensa (bugs #48/#52, fase C): sugestões ao escrever e os habituais
  // desta refeição. Um alimento da despensa já não é analisado.
  // A que está em memória pode ser de outra conta (sessão trocada sem recarregar).
  const myId = session?.user?.id || profile?.id;
  const pantryIsMine = !myId || pantryUserId === myId;
  const pantryFoods = pantryIsMine ? storedPantry : [];
  const mealTemplates = pantryIsMine ? (storedTemplates || []) : [];
  const foodRules = pantryIsMine ? (storedRules || []) : [];
  useEffect(() => { if (!pantryLoaded || !pantryIsMine) loadPantry?.(); }, [pantryLoaded, pantryIsMine, loadPantry]);

  

  const isEditing = !!mealIdToEdit;

  // Identifica este rascunho de forma única para sobreviver a um
  // recarregamento (ver formDraftPersistence.js) — nunca partilhado entre
  // refeições diferentes nem entre uma edição e uma criação nova a seguir.
  // Por conta (auditoria B2): num telemóvel partilhado, o atleta seguinte não vê o rascunho do anterior.
  const draftUserId = useDraftUserId();
  const freeDraftKey = scopedDraftKey(mealIdToEdit ? `ironcoach:refeicao-rascunho:${mealIdToEdit}` : 'ironcoach:refeicao-rascunho:nova', draftUserId);
  // Aberta num dia escolhido (Calendário), o rascunho é desse dia: o livre, de outro dia, fica como está.
  const [openedDay] = useState(mealIdToEdit ? null : dateIso);
  const draftStorageKey = useMemo(() => (openedDay ? dayDraftKey(freeDraftKey, openedDay) : freeDraftKey), [freeDraftKey, openedDay]);
  // O id do pedido vive no rascunho (revisão da 20.ª, ponto 3): recarregar não cria outro registo.
  const requestId = useClientRequestId(draftStorageKey);
  // Só tenta restaurar UMA VEZ por sessão de edição/criação — sem isto, o
  // efeito de carregamento reporia o rascunho guardado por cima de
  // alterações mais recentes ainda não persistidas.
  const restoredForKeyRef = useRef(null);
  // O texto das gramas que não se leem, para o rascunho (Field.jsx, DraftTextsContext; 20.ª crítica, P2).
  const draftTexts = useDraftTexts();
  const [resumed, setResumed] = useState(null); // o rascunho que voltou: { savedAt }

  // Comum aos dois caminhos
  const [date, setDate] = useState(dateIso || format(new Date(), 'yyyy-MM-dd'));
  /* Hora da refeição ('HH:MM', hora local; meals.meal_time) — a hora a que
     se COMEU, não a de introdução na app (pedido 2026-09-13): numa refeição
     nova é SUGERIDA pelo tipo (almoço → 13:00, dayOrder.suggestedMealTime, nunca no futuro) e
     acompanha o tipo enquanto o atleta não lhe tocar; tocada, fica. A
     editar, a que está gravada. É ela que ordena o dia no Calendário e que
     diz à Carol a que horas se comeu. */
  const [mealType, setMealType] = useState(getDefaultMealType);
  const [mealTime, setMealTime] = useState(() => (mealIdToEdit ? '' : suggestedMealTime(mealType, date)));
  const mealTimeTouchedRef = useRef(!!mealIdToEdit);
  const [notes, setNotes] = useState('');
  /* "Do plano" na Refeição (specs/plano-registo-plano-coach.md §1): a refeição
     que a Carol sugeriu para este dia e tipo. "Usar a sugestão" põe o texto
     nas observações — a Carol estrutura os alimentos ao analisar (decisão 15)
     e ele ajusta o que comeu de facto. Nada no plano se marca: as refeições
     não se riscam. { id, mode: 'plano' | 'livre' } | null */
  const [planChoice, setPlanChoice] = useState(null);
  /* Um só ecrã (bug #47, 2026-10-03): já não se escolhe entre Foto e
     Manual. Fotos, alimentos escritos e observações juntam-se no mesmo
     registo — tira-se foto ao prato e escreve-se o que ela não mostra (o
     café com açúcar, o molho) ou a quantidade que se sabe. Basta uma das
     duas coisas para analisar. */
  const [errorMsg, setErrorMsg] = useState('');
  const [errorField, setErrorField] = useState(null); // o campo de que fala o errorMsg

  // Foto (IA)
  const [photos, setPhotos] = useState([]); // [{ dataUrl, base64 }]

  /* #106 nas refeições (2026-11-07, utils/mealRead.js): com fotos, primeiro «Ler e preencher» — a
     Carol lê as fotos (mode "preview"), enche os alimentos e faz as perguntas — e só depois se grava
     (reviewed). `readState` é a leitura que correu bem: quantas fotos e que alimentos escritos havia
     (assinatura) e o que veio; `readAttempt` a última tentativa, mesmo falhada (abre o gravar, e aí a
     Carol lê as fotos ao gravar, como antes). Mexer nas fotos ou nos escritos volta a pedir a leitura. */
  const [reading, setReading] = useState(false);
  const [readNote, setReadNote] = useState(null);
  const [readState, setReadState] = useState(null); // { count, written, items, facts } | null
  const [readAttempt, setReadAttempt] = useState(null); // { count, written } | null
  // A leitura bateu na quota (429): guardar dava o mesmo, e a barra não promete «A análise vem logo a seguir».
  // false, ou o âmbito ('day' | 'hour' | true), para a frase do aviso de saída. Limpa-se ao começar uma leitura.
  const [readQuota, setReadQuota] = useState(false);
  const [readQs, setReadQs] = useState([]);
  const [readAnswers, setReadAnswers] = useState({});
  const readSeqRef = useRef(0);
  /* As leituras com êxito (revisão do bloco B, dados e registos, 3): o «Anular» de juntar ou tirar fotos só deixa de
     repor a leitura de antes se houve outra leitura que valeu. Contava as começadas (readSeqRef), e uma releitura
     que falhou deitava fora a leitura corrigida. Como o readGenRef da Avaliação. */
  const readGenRef = useRef(0);
  const { showToast } = useToast();
  /* Os «Anular» que repõem o que está neste registo (fotos, alimentos, a leitura) saem com ele (4.ª revisão):
     fechado o registo, diziam «Anulado.» sem repor nada. */
  const avisosDoRegisto = useRef(new Set());
  // Os das fotos à parte (ver tirarAvisos): só o guardar os tira.
  const avisosDasFotos = useRef(new Set());
  const avisoComAnular = (...args) => {
    const tirar = showUndoToast(showToast, ...args);
    if (typeof tirar === 'function') avisosDoRegisto.current.add(tirar);
    return tirar;
  };
  const avisoDeFoto = (...args) => {
    const tirar = avisoComAnular(...args);
    if (typeof tirar === 'function') avisosDasFotos.current.add(tirar);
    return tirar;
  };
  // Os dos alimentos tirados («… saiu da lista.»), à parte (ver tirarDosAlimentos).
  const avisosDosAlimentos = useRef(new Set());
  const avisoDeAlimento = (...args) => {
    const tirar = avisoComAnular(...args);
    if (typeof tirar === 'function') avisosDosAlimentos.current.add(tirar);
    return tirar;
  };
  const relerAvisoRef = useRef(null);
  /* Um «Anular» só vive enquanto o que ele repõe ainda assenta no que está no ecrã (revisão de 4f6a946d, 15; uma regra
     em vez de três remendos). Dois «Anular» de tipos diferentes à vista mandavam um pedido errado: o Sumo a dobrar
     (anular a releitura e depois o Sumo), o Arroz 100 e o Arroz 150 (anular a foto depois de corrigir o Arroz), ou a
     leitura da foto antiga a valer para a nova (anular o Sumo depois de trocar a foto).
     - Mexer nas fotos (tirar, juntar, trocar, reler, ou anular uma dessas) tira os dos alimentos (tirarDosAlimentos).
     - Tirar ou corrigir um alimento (nome ou gramas) tira os das fotos e o «Li as fotos outra vez.» (tirarDasFotos).
     - Dois alimentos tirados seguidos: os dois ficam. Juntar um alimento novo não tira nada. Reler não tira o da foto
       (ver tirarAvisos). */
  const tirarDe = (conjunto) => {
    conjunto.forEach((tirar) => { tirar?.(); avisosDoRegisto.current.delete(tirar); });
    conjunto.clear();
  };
  const tirarDosAlimentos = () => tirarDe(avisosDosAlimentos.current);
  const tirarDasFotos = () => {
    tirarDe(avisosDasFotos.current);
    if (typeof relerAvisoRef.current === 'function') { relerAvisoRef.current(); avisosDoRegisto.current.delete(relerAvisoRef.current); }
    relerAvisoRef.current = null;
  };
  /* Os «Anular» que saem de uma vez (revisão final do lote, 12, a regra de b6fe3542). Enquanto se analisava, «Anular»
     dizia «Anulado.» e o pedido já tinha ido sem o alimento.
     - Quando o guardar começa mesmo (um guardar travado pelo formulário não tira nada): saem TODOS, fotos incluídas
       (`{ fotos: true }`).
     - Quando começa uma leitura e quando os valores dela entram: saem os dos alimentos e o «Li as fotos outra vez.»
       anterior; os das FOTOS FICAM.
     A diferença é de propósito, e não se uniformiza com a corrida, o ginásio e a avaliação (que tiram também os dos
     prints ao ler): aqui o «Anular» de uma foto sabe repor ou cancelar a leitura (cancelarLeitura, readGenRef) sem
     duplicar nada, como as revisões aprovaram (20.ª crítica, ponto 7; bloco B, dados e registos, 3). Decisão do
     coordenador, 2026-12-25. */
  const tirarAvisos = ({ fotos = false } = {}) => {
    avisosDoRegisto.current.forEach((tirar) => { if (fotos || !avisosDasFotos.current.has(tirar)) { tirar?.(); avisosDoRegisto.current.delete(tirar); } });
    if (fotos) avisosDasFotos.current.clear();
    avisosDosAlimentos.current.clear();
    relerAvisoRef.current = null;
  };
  useEffect(() => () => { avisosDoRegisto.current.forEach((tirar) => tirar()); avisosDoRegisto.current.clear(); }, []);
  const photosInputRef = useRef(null);
  /* O «Anular» que repõe a leitura de antes cancela a que está a meio (revisão dos dados e registos): as correções
     voltavam e a leitura em curso acabava depois e substituía tudo. */
  const cancelarLeitura = () => { readSeqRef.current += 1; setReading(false); };
  const forgetRead = () => {
    readSeqRef.current += 1;
    if (typeof relerAvisoRef.current === 'function') relerAvisoRef.current();
    relerAvisoRef.current = null;
    /* A leitura a meio fica ultrapassada e o seu fim já não conta (o `finally` só limpa a da sequência de
       agora): sem isto, tirar ou juntar uma foto a meio deixava o «Guardar» morto (20.ª crítica, P1 1). */
    setReading(false);
    setReadState(null); setReadAttempt(null); setReadQs([]); setReadAnswers({}); setReadNote(null);
  };

  /* Ponto 7 do redesenho: espera e erro da análise num só estado
     (src/utils/useAnalysis.js). Antes eram três booleanos independentes
     (isAnalyzing, isFinalizing, isSaving) e um errorMsg partilhado com as
     validações do formulário — uma falha de rede lia-se como um campo mal
     preenchido e não havia forma de repetir sem refazer tudo. `errorMsg`
     fica, mas só para as validações locais (nome do alimento, gramas,
     número de fotos). */
  const analysis = useAnalysis({ kind: 'meal' });
  const isAnalyzing = analysis.isAnalyzing;

  // Manual — "Adicionar alimento" só acrescenta {name, grams} a uma lista
  // local, sem tocar no servidor nem no Gemini. Só ao premir "Analisar
  // Refeição" é que UMA ÚNICA chamada estima os valores nutricionais de
  // TODOS os alimentos de uma vez, grava a refeição e gera o comentário do
  // Coach — nada é consultado à IA por cada alimento adicionado.
  const savedItemsRef = useRef([]); // os alimentos gravados, a editar
  const [manualItems, setManualItems] = useState([]); // [{ key, name, grams, dbId? }]
  const [itemName, setItemName] = useState('');
  const [itemGrams, setItemGrams] = useState('');
  // O erro do alimento a juntar vive junto aos campos dele: com o teclado aberto a barra está escondida.
  const [foodError, setFoodError] = useState('');
  // O "Escrever" do aviso de falha traz o atleta aqui.
  const itemNameRef = useRef(null);
  const itemGramsRef = useRef(null);
  /* Bug #64 (2026-10-17): com o teclado aberto, os atalhos, as sugestões e o
     botão de adicionar não cabiam — deixava de se ver o que se escrevia. A
     escrever (foco no bloco), os atalhos e a ajuda escondem-se e o bloco
     sobe para o topo; o "+" fica na mesma linha do campo. */
  const addBlockRef = useRef(null);
  const [typingFood, setTypingFood] = useState(false);

  // Edição — carrega a refeição existente. Alimentos e observações são dados
  // ANALÍTICOS: mudá-los muda a análise, por isso guardar passa pelo Coach e
  // regenera-a (as observações entram no prompt de estimação — "hambúrguer"
  // caseiro e do McDonald's não dão os mesmos valores). A data, a hora e o
  // tipo também (a Carol lê-os — ver analyticalSignature). Sem nada mudado,
  // ou numa refeição sem alimentos em que só mudou data/hora/tipo, guardar é
  // um update direto,
  // sem custo de API. É por passar pelo Coach que acrescentar um alimento
  // novo ao editar é agora possível — a estimativa dos valores dele vem daí.
  const [originalSnapshot, setOriginalSnapshot] = useState(null);
  // Só observações + alimentos, tirada ao mesmo tempo (ver needsReanalysis).
  const [originalContent, setOriginalContent] = useState(null);
  const [isFormDirty, setIsFormDirty] = useState(false);
  // v2 (como o ginásio, #120): «Preencher à mão» abre o formulário inteiro sem passar pelas fotos.
  const [manualOpen, setManualOpen] = useState(false);
  // Sair do registo (aviso, navGuard, beforeunload, destino pendente): RegistrationShell.
  /* Só fotos já são alterações (19.ª crítica, P1): o ✕ fechava sem aviso e perdia-as. */
  const exit = useRegistrationExit({ isDirty: isFormDirty || photos.length > 0, onClose, draftKey: draftStorageKey });
  const savedLock = useSavedLock();

  // Ao gravar uma refeição NOVA (foto ou manual), vai sempre para o
  // Calendário, aberto no dia da refeição — mesmo padrão de RunAgenda.jsx
  // (Prova) via pendingCalendarDate no store. Se isto veio de "Gravar e
  // sair" a caminho de outro separador (navGuard intercetado), respeita
  // esse destino em vez de o substituir — por isso o alvo pendente é lido
  // ANTES de exit.close() o consumir.
  /* Ponto 9, animação 6 ("Registo confirmado"): o check com impulso
     elástico corre PRIMEIRO e só depois é que o ecrã fecha e leva ao
     destino de sempre. O CreatedRecordModal continua lá — traz o cartão
     analisado e o "Falar com a Carol", que o atleta precisa de ver. */
  const [confirmation, setConfirmation] = useState(null);

  // `extras`: o que mais o ecrã do resultado mostra — pantryAdded, os
  // produtos que entraram já na despensa por um rótulo (bug #48, fase C).
  const finishCreateAndGoToCalendar = (createdRecord, label = 'Refeição registada', extras = {}) => {
    savedLock.lock(); // gravado: o aviso de saída fecha-se e nada volta a enviar
    const hadPendingNav = exit.hasPendingNav();
    // O primeiro registo deste tipo: a Carol diz o que ele quer dizer
    // (utils/firstRecord.js). Só ao criar — editar a única corrida não é "a primeira".
    const first = !isEditing && firstRecordMoment('meal', useAppStore.getState(), createdRecord);
    // Gravado: o rascunho apaga-se JÁ, não só ao dispensar a confirmação —
    // se o Android matasse a app com ela à vista, o registo reabria cheio e
    // gravar outra vez duplicava-o (revisão pré-deploy de 5ce5f31).
    clearPersistedFormDraft(draftStorageKey);
    /* A análise ao guardar: com a análise da Carol, a folha dela é a confirmação (o RegistrationShell salta o
       visto) e abre no destino. A caminho de outro separador, não (regra 7); numa edição, só se passou pela Carol. */
    const analysis = !hadPendingNav && isDesignV2() && opensSavedAnalysis('meal', createdRecord, { editing: isEditing, reanalyzed: /reanalisad/.test(label) });
    setConfirmation({ label, first, analysis, done: () => {
      exit.close({ saved: true });
      if (!hadPendingNav) {
        setNavGuard(null);
        if (createdRecord && (!isEditing || analysis)) {
          useAppStore.getState().setNewlyCreatedRecord({ type: 'meal', record: createdRecord, ...(analysis ? { analysis: true, label } : {}), ...extras });
        }
        useAppStore.getState().setPendingCalendarDate(date);
        useAppStore.getState().setActiveTab('calendario');
      }
    } });
  };

  // Assinatura do que é analítico, para comparar o antes com o agora. Desde
  // 2026-09-28 é TUDO o que o formulário edita: qualquer mudança num registo
  // regenera a análise (pedido do Rui). A hora e o tipo contam porque a Carol
  // os lê — ordenam o dia e decidem que refeições ainda podem vir.
  const contentSignature = (notesValue, items) => JSON.stringify({
    notes: (notesValue || '').trim(),
    // O input das gramas guarda texto ("150") e a BD devolve número (150):
    // normaliza, senão apagar e reescrever o mesmo valor reanalisava.
    items: items.map(i => {
      const raw = i.grams === '' || i.grams === undefined ? null : i.grams;
      const n = raw === null ? null : Number(raw);
      return { name: (i.name || '').trim(), grams: n === null ? null : (Number.isFinite(n) ? n : String(raw)) };
    }),
  });
  const analyticalSignature = (dateValue, timeValue, typeValue, notesValue, items) => JSON.stringify({
    date: dateValue,
    time: normalizeStartTime(timeValue),
    type: typeValue,
    content: contentSignature(notesValue, items),
  });

  useEffect(() => {
    if (!mealIdToEdit) return;
    const meal = meals.find(m => m.id === mealIdToEdit);
    if (!meal) return;
    // Rascunho por gravar guardado localmente (ver formDraftPersistence.js)
    // sobrepõe-se ao valor canónico vindo do servidor — restaura-se UMA VEZ
    // por sessão de edição (restoredForKeyRef), senão este efeito repunha-o
    // a cada vez que voltasse a correr.
    const alreadyRestored = restoredForKeyRef.current === draftStorageKey;
    const persisted = alreadyRestored ? null : restorePersistedFormDraft(draftStorageKey);
    restoredForKeyRef.current = draftStorageKey;
    if (persisted?.numberTexts) draftTexts.restore(persisted.numberTexts);

    const canonicalItems = (meal.meal_items || []).map((it, i) => ({
      key: it.id || `${Date.now()}-${i}`,
      dbId: it.id,
      name: it.name,
      grams: it.quantity_grams,
    }));
    setDate(persisted?.date ?? (meal.date || format(new Date(), 'yyyy-MM-dd')));
    // A BD devolve 'HH:MM:SS'; o input só fala 'HH:MM' (ver startTime.js).
    setMealTime(persisted?.mealTime ?? startTimeInputValue(meal.meal_time));
    setMealType(persisted?.mealType ?? (meal.meal_type || 'almoco'));
    setNotes(persisted?.notes ?? (meal.notes || ''));
    setManualItems(persisted?.manualItems ?? canonicalItems);
    savedItemsRef.current = canonicalItems;
    setItemName(persisted?.itemName ?? '');
    setItemGrams(persisted?.itemGrams ?? '');
    // A assinatura de partida compara sempre contra o valor CANÓNICO (do
    // servidor), nunca contra o rascunho restaurado — é assim que um
    // rascunho com alimentos/observações diferentes dos gravados dispara
    // "Guardar e reanalisar" já na primeira renderização.
    setOriginalSnapshot(analyticalSignature(meal.date, meal.meal_time, meal.meal_type, meal.notes, canonicalItems));
    setOriginalContent(contentSignature(meal.notes, canonicalItems));
    if (persisted) { setIsFormDirty(true); setResumed({ savedAt: persisted.savedAt }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mealIdToEdit]);

  // Restaura um rascunho de refeição NOVA por gravar (ver
  // formDraftPersistence.js) — o caminho de edição está no efeito acima.
  // Corre uma única vez por sessão de criação (restoredForKeyRef), sem
  // depender de `meals`, para não repor o rascunho por cima de alterações
  // recentes sempre que outra refeição é gravada em paralelo.
  useEffect(() => {
    if (mealIdToEdit) return;
    if (restoredForKeyRef.current === draftStorageKey) return;
    restoredForKeyRef.current = draftStorageKey;
    const persisted = restorePersistedFormDraft(draftStorageKey);
    if (!persisted) return;
    setResumed({ savedAt: persisted.savedAt });
    if (persisted.numberTexts) draftTexts.restore(persisted.numberTexts);
    if (persisted.date) setDate(persisted.date);
    if (persisted.mealTime !== undefined) { setMealTime(persisted.mealTime); mealTimeTouchedRef.current = true; }
    if (persisted.mealType) setMealType(persisted.mealType);
    if (persisted.notes !== undefined) setNotes(persisted.notes);
    if (persisted.manualItems) setManualItems(persisted.manualItems);
    if (persisted.itemName !== undefined) setItemName(persisted.itemName);
    if (persisted.itemGrams !== undefined) setItemGrams(persisted.itemGrams);
    if (persisted.planChoice !== undefined) setPlanChoice(persisted.planChoice);
    // A leitura e as correções também voltam (19.ª crítica, P2): só as fotos voltavam, e era preciso reler.
    if (persisted.readState) setReadState(persisted.readState);
    if (persisted.readQs) setReadQs(persisted.readQs);
    if (persisted.readAnswers) setReadAnswers(persisted.readAnswers);
    if (persisted.readNote !== undefined) setReadNote(persisted.readNote);
    if (persisted.readAttempt) setReadAttempt(persisted.readAttempt);
    setIsFormDirty(true);
  }, [mealIdToEdit, draftStorageKey]);

  // Grava o rascunho (com debounce) enquanto houver alterações por gravar —
  // sobrevive a um recarregamento da página (ver formDraftPersistence.js).
  // As fotos guardam-se à parte, em IndexedDB (draftMediaPersistence.js,
  // logo abaixo): em localStorage estouravam a quota.
  usePersistedFormDraft(draftStorageKey, {
    date, mealTime, mealType, notes, manualItems, itemName, itemGrams, planChoice,
    readState, readQs, readAnswers, readNote, readAttempt,
    numberTexts: draftTexts.texts,
  // Com a confirmação à vista o registo está gravado: o rascunho já foi
  // apagado e não volta a guardar-se (revisão pré-deploy de 6e92d67).
  /* Só com fotos também (revisão do bloco B, dados e registos, 4): o rascunho ficava sem data, hora e tipo, e no
     dia seguinte a refeição caía no dia errado. Não marca isFormDirty: o ecrã das fotos fica como está. */
  }, { isDirty: (isFormDirty || photos.length > 0) && !confirmation });
  /* Um rascunho que fica sem nada apaga-se (revisão dos dados e registos, 6): juntar uma foto, tirá-la e sair sem ✕
     deixava um rascunho vazio, que no dia seguinte abria com «Retomei o que tinhas escrito» e a data da véspera. */
  const teveFotosRef = useRef(false);
  useEffect(() => {
    if (photos.length) { teveFotosRef.current = true; return; }
    if (teveFotosRef.current && !isFormDirty) { teveFotosRef.current = false; clearPersistedFormDraft(draftStorageKey, { keepRequest: true }); }
  }, [photos.length, isFormDirty, draftStorageKey]);

  /* Desde 2026-09-28 a hora vai no próprio pedido à analyze-meal, que a
     grava com a refeição — para a Carol a ler na análise (antes gravava-se
     só aqui, depois, e ela nunca a via). Este update à parte fica como rede
     de segurança: com o servidor atual não faz nada (a hora já vem certa na
     resposta); com um servidor que ainda não a grave, é ele que a grava, e
     no caminho de edição sem reanálise continua a ser o único. Uma coluna
     só, sob a RLS "own rows". Falhar aqui não desfaz a refeição: fica sem
     hora e avisa-se na consola. */
  const persistMealTime = async (meal) => {
    if (!meal?.id) return meal;
    const value = normalizeStartTime(mealTime);
    if (value === normalizeStartTime(meal.meal_time)) return meal;
    try {
      const { error } = await sameAccount(supabase.from('meals').update({ meal_time: value }).eq('id', meal.id));
      if (error) throw error;
      return { ...meal, meal_time: value };
    } catch (err) {
      console.warn('Hora da refeição não gravada', err);
      return meal;
    }
  };

  /* As fotos do rascunho guardam-se à parte, em IndexedDB
     (draftMediaPersistence.js), para sobreviverem a sair da app e voltar
     (relatado 2026-09-13). Só num registo novo: a editar, as fotos já
     gravadas voltam do servidor. Restaurá-las marca o formulário como
     alterado, para o aviso de saída as proteger. */
  usePersistedDraftMedia(mealIdToEdit ? null : draftStorageKey, 'photos', photos, (v) => { setPhotos(v); setIsFormDirty(true); });

  // Regenera a análise se QUALQUER campo mudou. Exceção: numa refeição sem
  // alimentos (análise por foto que devolveu 0 itens) não há o que reanalisar,
  // e corrigir a data, a hora ou o tipo tem de continuar a gravar — cai no
  // update direto (revisão pré-deploy de c6f92a72). Mexer nas observações ou
  // nos alimentos sem alimentos continua bloqueado, como antes.
  const contentUnchanged = originalContent !== null && contentSignature(notes, manualItems) === originalContent;
  const needsReanalysis = isEditing
    && originalSnapshot !== null
    && analyticalSignature(date, mealTime, mealType, notes, manualItems) !== originalSnapshot
    && !(contentUnchanged && manualItems.length === 0);

  const updateManualItem = (key, patch) => {
    // Corrigir um alimento: os «Anular» das fotos e da releitura já não assentam no ecrã (15).
    tirarDasFotos();
    setManualItems(prev => prev.map(i => (i.key === key ? { ...i, ...patch } : i)));
    setIsFormDirty(true);
  };

  // Handle Photo Selection — comprime e normaliza para JPEG (src/lib/image.js,
  // partilhado com a Corrida); o .base64 resultante é o que vai no pedido de
  // análise por IA.
  const handlePhotoSelect = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    const remaining = MAX_PHOTOS - photos.length;
    if (remaining <= 0) {
      setErrorMsg(printsFull(MAX_PHOTOS, 'fotos'));
      return;
    }
    let failed = 0;
    /* Juntar uma foto depois de ler deita fora a leitura, as correções e as respostas: com «Anular»
       (20.ª crítica, P2), como tirar uma foto e reler. */
    const antes = readState ? { readState, readNote, readAttempt, readQs, readAnswers } : null;
    const juntadas = [];
    // O 7.º não se descarta em silêncio (18.ª crítica, P2).
    if (files.length > remaining) setErrorMsg(printsLeftOut(files.length - remaining, MAX_PHOTOS, 'fotos'));
    for (const file of files.slice(0, remaining)) {
      try {
        const { dataUrl, base64 } = await compressImage(file);
        const foto = { dataUrl, base64 };
        juntadas.push(foto);
        setPhotos(prev => [...prev, foto]);
        forgetRead();
      } catch (err) {
        failed += 1;
        console.warn('Falha a processar imagem', err);
      }
    }
    // Uma foto que não abre (HEIC, por exemplo) não pode deixar o toque sem resposta.
    if (failed) setErrorMsg(failed > 1 ? 'Não consegui abrir estas fotos. Tenta outras.' : 'Não consegui abrir esta foto. Tenta outra.');
    // Mexer nas fotos: os «Anular» dos alimentos já não assentam no ecrã (15).
    if (juntadas.length) tirarDosAlimentos();
    if (antes && juntadas.length) {
      const seqDepois = readGenRef.current;
      // Aprovado pelo Rui (2026-12-24, 20.ª crítica, P2): «Foto juntada.» / «Fotos juntadas.».
      avisoDeFoto(juntadas.length === 1 ? 'Foto juntada.' : 'Fotos juntadas.', () => {
        tirarDosAlimentos();
        setPhotos((agora) => agora.filter((p) => !juntadas.includes(p)));
        /* Já houve outra leitura, com esta foto (a regra do ponto 7 da 20.ª): a de antes não volta por cima;
           sem a foto, pede-se nova leitura. */
        if (readGenRef.current !== seqDepois) { forgetRead(); return true; }
        cancelarLeitura();
        setReadState(antes.readState);
        setReadNote(antes.readNote);
        setReadAttempt(antes.readAttempt);
        setReadQs(antes.readQs);
        setReadAnswers(antes.readAnswers);
        return true;
      });
    }
  };

  // Tirar uma foto leva o que se leu: com «Anular», como «Remover todas» (17.ª crítica, P2).
  const removePhoto = (idx) => {
    const antes = { photo: photos[idx], readState, readNote, readAttempt, readQs, readAnswers };
    setPhotos(prev => prev.filter((_, i) => i !== idx));
    forgetRead();
    tirarDosAlimentos();
    // O foco: o «Remover» da foto vizinha; sem fotos, o campo de juntar (19.ª crítica, como nos prints).
    focusAfterRemove({ scope: () => document.querySelector('[data-testid="meal-photos"]'), prefix: 'Remover foto ', index: idx, fallback: () => photosInputRef.current });
    if (!antes.photo) return;
    const seqDepois = readGenRef.current;
    avisoDeFoto('Foto removida.', () => {
      tirarDosAlimentos();
      setPhotos((agora) => [...agora.slice(0, idx), antes.photo, ...agora.slice(idx)].slice(0, MAX_PHOTOS));
      // Já houve outra leitura (a regra do ponto 7 da 20.ª): a foto volta por ler, sem a leitura de antes.
      if (readGenRef.current !== seqDepois) { forgetRead(); return true; }
      cancelarLeitura();
      setReadState(antes.readState);
      setReadNote(antes.readNote);
      setReadAttempt(antes.readAttempt);
      setReadQs(antes.readQs);
      setReadAnswers(antes.readAnswers);
      return true;
    });
  };
  // Com «Anular» (13.ª crítica, P2): voltam as fotos e o que se leu delas.
  const clearPhotos = () => {
    const antes = { photos, readState, readNote, readAttempt, readQs, readAnswers };
    setPhotos([]);
    forgetRead();
    tirarDosAlimentos();
    setTimeout(() => rescueFocus(photosInputRef.current), 0);
    const seqDepois = readGenRef.current;
    avisoDeFoto(antes.photos.length === 1 ? 'Foto removida.' : 'Fotos removidas.', () => {
      tirarDosAlimentos();
      setPhotos((agora) => [...antes.photos, ...agora].slice(0, MAX_PHOTOS));
      // Já houve outra leitura, ou juntaram-se fotos (a regra do ponto 7 da 20.ª): voltam por ler.
      if (readGenRef.current !== seqDepois) { forgetRead(); return true; }
      cancelarLeitura();
      setReadState(antes.readState);
      setReadNote(antes.readNote);
      setReadAttempt(antes.readAttempt);
      setReadQs(antes.readQs);
      setReadAnswers(antes.readAnswers);
      return true;
    });
  };

  /* A leitura vale enquanto as fotos forem as mesmas. Juntar, mudar ou tirar um alimento escrito depois
     de ler já não a deita fora (A4-3, contrato items_new do Backend c592f2f0/a5652c2a): o que mudou vai
     em `items_new` ao guardar, e a Carol estima-o aí. As observações também não (19.ª crítica, P1). */
  const writtenSig = writtenSignature(manualItems);
  const readValid = !!readState && readState.count === photos.length;
  /* Os escritos à vista: sem leitura, todos; com ela, os juntados depois (os de antes já vêm na lista lida). */
  const writtenAfterRead = readValid ? splitWrittenAfterRead(readState, manualItems) : null;
  const visibleManualItems = writtenAfterRead ? manualItems.filter((i) => writtenAfterRead.novosKeys.has(i.key)) : manualItems;
  const attemptValid = !!readAttempt && readAttempt.count === photos.length;
  const needsRead = !mealIdToEdit && printsNeedRead({
    photosCount: photos.length,
    readCount: readValid ? readState.count : null,
    attemptedCount: attemptValid ? readAttempt.count : null,
  });

  // «Ler e preencher»: lê as fotos (com os escritos e as observações) sem gravar.
  // «Primeiro leio as fotos» sai quando a leitura acaba (o resultado diz-se na nota dela).
  useEffect(() => {
    if (!reading && (errorMsg === MEAL_READ_FIRST_TEXT || errorMsg === MEAL_WAIT_READ_TEXT)) setErrorMsg('');
  }, [reading, errorMsg]);
  /* A lista como está agora, para a leitura que chega a comparar com a do início (revisão de 985ef58c, 16). */
  const listaAgoraRef = useRef({ escritos: [], lidos: [] });
  listaAgoraRef.current = { escritos: manualItems, lidos: readState?.items || [] };
  const retratoDaLista = ({ escritos, lidos }) => ({
    escritos: escritos.map((i) => [i.key, i.name, i.grams]),
    lidos: lidos.map((i) => [i.key, i.name, i.quantity_grams]),
  });
  /* Um alimento que já estava na lista quando a leitura começou foi corrigido (nome ou gramas) ou tirado enquanto ela
     corria. Os juntados entretanto não contam; tirar e anular deixa-o igual (a mesma chave, o mesmo nome, as mesmas
     gramas). */
  const listaMexida = (inicio) => {
    const agora = retratoDaLista(listaAgoraRef.current);
    const igual = (antes, depois) => antes.every(([k, n, g]) => depois.some(([k2, n2, g2]) => k2 === k && n2 === n && g2 === g));
    return !igual(inicio.escritos, agora.escritos) || !igual(inicio.lidos, agora.lidos);
  };
  const handleRead = async () => {
    if (!photos.length || reading || analysis.isAnalyzing) return;
    setErrorMsg('');
    setReadQuota(false);
    // Começa uma leitura: os «Anular» saem.
    tirarAvisos();
    setReading(true);
    const seq = ++readSeqRef.current;
    const count = photos.length;
    const written = writtenSig;
    // Reler por cima de uma leitura válida (19.ª crítica, P2): as correções e as respostas voltam com «Anular».
    const antes = readValid ? { readState, readQs, readAnswers, readNote } : null;
    const notesAtRead = notes.trim();
    const listaNoInicio = retratoDaLista(listaAgoraRef.current);
    // A leitura que chega com a lista mexida não vale (16): não entra nada dela, e não conta como tentativa.
    let naoVale = false;
    try {
      const writtenItems = writtenItemsPayload(manualItems);
      const res = await sameAccount(invokeEdgeFunctionWithTimeout('analyze-meal', {
        body: {
          mode: 'preview',
          images: photos.map(p => p.base64),
          mime_type: 'image/jpeg',
          ...(writtenItems.length ? { items: writtenItems } : {}),
          notes: notes.trim() || null,
        },
      }, ANALYZE_TIMEOUT_MS));
      if (seq !== readSeqRef.current) return; // as fotos mudaram a meio: esta leitura já não vale
      // A quota do dia (429): saveError marca-a — a frase da Carol, sem «Tentar de novo».
      if (res.error) throw (res.isQuota || res.status === 413) ? saveError(res) : new Error(readErrorText(res, 'Não consegui ler as fotos agora.'));
      if (res.data?.error) throw new Error(res.data.error);
      /* Revisão de 985ef58c, 16 (vinha de 4091c36f, items_new; o comportamento de master): um alimento que já estava na
         lista foi corrigido ou tirado enquanto se lia. A leitura trazia-o como estava no início: o pedido levava o
         Arroz 100 nos lidos e o Arroz 150 nos novos, ou o Arroz tirado voltava. Não entra nada dela, a lista fica como
         a pessoa a deixou, e numa 1.ª leitura o guardar volta a pedir «Ler e preencher» (o texto de sempre). Ao reler,
         fica a leitura de antes, com as mudanças dela: nunca meio de uma e meio de outra. Sem casar alimentos pelo
         nome. */
      if (listaMexida(listaNoInicio)) { naoVale = true; return; }
      // Os valores da leitura entram: os «Anular» saem (o «Li as fotos outra vez.» desta nasce a seguir).
      tirarAvisos();
      const items = previewItems(res.data);
      readGenRef.current += 1;
      // Reler sem ver nada não deita fora a leitura que havia (revisão da 19.ª, médio 11).
      if (!items.length && antes) {
        setReadNote({ tone: 'warn', text: 'Desta vez não vi alimentos nas fotos. Fica a leitura de antes.' });
      } else if (!items.length) {
        setReadState(null); setReadQs([]); setReadAnswers({});
        setReadNote({ tone: 'warn', text: 'Não vi alimentos nas fotos. Escreve-os abaixo, ou guarda assim: eu volto a olhar para elas ao guardar.' });
      } else {
        const qs = readQuestions(res.data, MEAL_MAX_QUESTIONS);
        setReadState({ count, written, writtenItems: writtenItemsPayload(manualItems), items, facts: Array.isArray(res.data?.facts) ? res.data.facts : [], notes: notesAtRead });
        setReadQs(qs);
        setReadAnswers({});
        setReadNote({ tone: 'ok', text: mealReadNote(items.length, qs.length) });
        setIsFormDirty(true);
        if (antes) {
          // As fotos mudaram depois de reler (a regra do ponto 7 da 20.ª): o aviso sai (forgetRead), porque a
          // leitura de antes já não é destas fotos.
          relerAvisoRef.current = avisoComAnular('Li as fotos outra vez.', () => {
            tirarDosAlimentos();
            cancelarLeitura();
            setReadState(antes.readState);
            setReadQs(antes.readQs);
            setReadAnswers(antes.readAnswers);
            setReadNote(antes.readNote);
            return true;
          });
        }
      }
    } catch (err) {
      if (seq !== readSeqRef.current) return;
      console.error(err);
      if (isQuotaError(err)) setReadQuota(err.quotaScope || true);
      // Reler que falha mantém a leitura, as correções e as respostas (revisão da 19.ª, médio 11).
      if (antes) {
        setReadNote({ tone: 'warn', text: `${err.message || 'Não consegui ler as fotos agora.'} Fica a leitura de antes.` });
        return;
      }
      setReadState(null); setReadQs([]); setReadAnswers({});
      setReadNote({ tone: 'warn', text: isNoRetryError(err) ? err.message : `${err.message || 'Não consegui ler as fotos agora.'} Podes tentar outra vez, ou guardar assim: eu leio as fotos ao guardar.` });
    } finally {
      if (seq === readSeqRef.current) {
        // Numa 1.ª leitura que não valeu, também não fica uma tentativa antiga: o guardar pede para ler.
        if (!naoVale) setReadAttempt({ count, written }); else if (!antes) setReadAttempt(null);
        setReading(false);
      }
    }
  };

  const updateReadItem = (key, patch) => {
    tirarDasFotos();
    setReadState(prev => (prev ? { ...prev, items: prev.items.map(i => (i.key === key ? { ...i, ...patch } : i)) } : prev));
    setIsFormDirty(true);
  };
  /* Tirar um alimento lido (19.ª crítica, P2): com «Anular»; as perguntas sobre ele saem; o foco vai
     para o «Tirar» seguinte (ou o anterior), em vez de saltar para o título. */
  const readListRef = useRef(null);
  const removeReadItem = (key) => {
    if (!readState) return;
    const idx = readState.items.findIndex(i => i.key === key);
    const item = readState.items[idx];
    if (!item) return;
    const antes = { readState, readQs, readAnswers };
    tirarDasFotos();
    const nome = String(item.name || '').trim().toLowerCase();
    const sobreEle = (q) => String(q?.item_name || '').trim().toLowerCase() === nome;
    const ficam = readQs.filter(q => !sobreEle(q));
    setReadState(prev => (prev ? { ...prev, items: prev.items.filter(i => i.key !== key) } : prev));
    if (ficam.length !== readQs.length) {
      setReadQs(ficam);
      setReadAnswers(prev => Object.fromEntries(Object.entries(prev || {}).filter(([id]) => ficam.some(q => q.id === id))));
    }
    setIsFormDirty(true);
    setTimeout(() => {
      const botoes = [...(readListRef.current?.querySelectorAll('button[aria-label^="Tirar "]') || [])];
      (botoes[Math.min(idx, botoes.length - 1)] || itemNameRef.current)?.focus();
    }, 0);
    /* «Anular» repõe só esse alimento, no lugar dele, e as perguntas e respostas sobre ele (revisão da 19.ª):
       repunha a leitura inteira e perdia as gramas corrigidas entretanto. */
    const perguntasDele = readQs.filter(sobreEle);
    const respostasDele = Object.fromEntries(Object.entries(readAnswers || {}).filter(([id]) => perguntasDele.some(q => q.id === id)));
    avisoDeAlimento(`${item.name} saiu da lista.`, () => {
      setReadState(prev => {
        if (!prev) return antes.readState;
        if (prev.items.some(i => i.key === key)) return prev;
        const items = [...prev.items];
        items.splice(Math.min(idx, items.length), 0, item);
        return { ...prev, items };
      });
      setReadQs(prev => [...prev, ...perguntasDele.filter(q => !prev.some(p => p.id === q.id))]);
      setReadAnswers(prev => ({ ...respostasDele, ...(prev || {}) }));
      return true;
    });
  };

  // ----------------------------------
  // ANALISAR REFEIÇÃO COM FOTOS (analyze-meal) — e com os alimentos escritos,
  // se os há (bug #47): o servidor junta as duas coisas numa só chamada.
  // ----------------------------------
  // A tarefa em si, separada do gesto: é ela que o "Tentar de novo" repete,
  // com as MESMAS fotos, alimentos, data, tipo e observações (useAnalysis guarda-a).
  const analyzePhotosTask = async () => {
    // #106: com a leitura revista, grava o que ele reviu e as respostas — sem voltar a ler as fotos.
    // Sem ela (a leitura falhou), a Carol lê as fotos ao gravar, como antes.
    const writtenItems = writtenItemsPayload(manualItems);
    const { atRead, novos } = readValid ? splitWrittenAfterRead(readState, manualItems) : { atRead: writtenItems, novos: [] };
    const reviewedBody = readValid ? {
      reviewed: true,
      items: reviewedItemsPayload(readState.items),
      ...questionsPayload(readQs, readAnswers, undefined, MEAL_MAX_QUESTIONS),
      facts: readState.facts,
      ...(atRead.length ? { items_written: atRead } : {}),
      ...(novos.length ? { items_new: novos } : {}),
    } : (manualItems.length ? { items: manualItems.map(i => ({ name: i.name, grams: i.grams })) } : {});
    const saveRes = await sameAccount(saveNewRecord('analyze-meal', {
      body: {
        client_request_id: requestId.get(),
        images: photos.map(p => p.base64),
        mime_type: 'image/jpeg',
        date,
        meal_type: mealType,
        meal_time: normalizeStartTime(mealTime),
        notes: notes.trim() || null,
        ...reviewedBody,
      },
    }, ANALYZE_TIMEOUT_MS));
    const { data, error } = saveRes;
    if (error) throw saveError(saveRes);
    if (data?.error) throw saveRefusal(data.error);

    // A resposta traz meal e items em separado — o store espera-os juntos,
    // tal como loadInitialData os carrega (select('*, meal_items(*)')).
    const mealWithItems = await persistMealTime({ ...data.meal, meal_items: data.items || [] });
    if (!Array.isArray(mealWithItems.meal_items) || mealWithItems.meal_items.length === 0) {
      console.warn('Aviso: análise retornou 0 itens', data);
    }
    setMeals(upsertById(useAppStore.getState().meals, mealWithItems));
    // A refeição ensinou a despensa (fase A): as sugestões seguintes já a contam.
    useAppStore.getState().loadPantry?.();
    // dev-back 33fccf8a: as respostas que a Carol não conseguiu aplicar ao gravar (a reestimativa
    // falhou) — as perguntas ficam por responder, e o Registo Guardado pede-as de novo.
    const unapplied = Array.isArray(data.unapplied_question_ids) ? data.unapplied_question_ids.filter(Boolean) : [];
    finishCreateAndGoToCalendar(mealWithItems, 'Refeição registada', {
      ...(data.pantry_added?.length ? { pantryAdded: data.pantry_added } : {}),
      ...(unapplied.length ? { unappliedQuestionIds: unapplied } : {}),
    });
    /* Um pedido novo só com tudo fechado (acertos do «Guardar e sair»): se algo rebentar antes, a trava abre e
       a nova tentativa leva o mesmo pedido, e o servidor devolve a refeição já gravada em vez de gravar outra. */
    requestId.renew();
  };

  // ----------------------------------
  // ALIMENTOS ESCRITOS — adicionar é só local; a estimativa de nutrientes e o
  // comentário do Coach só acontecem ao premir "Guardar refeição". As
  // gramas são opcionais: quando não indicadas, o Coach estima a porção
  // típica a partir da descrição do alimento + das observações da refeição
  // (ex.: "fiambre" com a observação "1 fatia" dá o mesmo resultado que
  // "1 fatia de fiambre" sem observação nenhuma).
  // ----------------------------------
  const handleAddItem = () => {
    const name = itemName.trim();
    if (!name) { setFoodError('Escreve o nome do alimento.'); itemNameRef.current?.focus(); return; }
    const trimmedGrams = itemGrams.trim();
    const grams = trimmedGrams ? Number(trimmedGrams) : null;
    const badGrams = unreadableText(itemGramsRef.current) || gramsProblem(trimmedGrams);
    if (badGrams) { setFoodError(badGrams); itemGramsRef.current?.focus(); return; }

    // Com a leitura, o servidor aceita até 30 alimentos, contando os lidos (A4-3): diz-se no campo.
    if (readValid && readState.items.length + splitWrittenAfterRead(readState, manualItems).novos.length >= MEAL_MAX_ITEMS) {
      setFoodError(MEAL_MAX_ITEMS_TEXT); itemNameRef.current?.focus(); return;
    }
    setErrorMsg('');
    setFoodError('');
    setManualItems(prev => [...prev, { key: `${Date.now()}-${prev.length}`, name, grams }]);
    setIsFormDirty(true);
    setItemName('');
    setItemGrams('');
    // Com o nome vazio o «+» desativa-se e perdia o foco (pelo teclado): volta ao nome, para o próximo.
    if (addBlockRef.current?.contains(document.activeElement)) itemNameRef.current?.focus();
  };

  /* Um alimento da despensa: entra com o nome dela e a porção habitual (ou
     as gramas já escritas). O servidor reconhece-o pelo nome e usa os
     valores dela, sem o voltar a analisar (analyze-meal/pantry.ts). */
  /* Bug #87: um genérico com variantes ("coxa de frango": com pele, sem
     pele) pergunta sempre qual — chips com as variantes guardadas, sem
     chamada à API. O item entra com o nome da variante, e é por esse nome
     que o servidor lhe põe os valores dela. */
  /* Vale para qualquer entrada — escrita, hábito ou predefinida: um item que
     é um genérico com variantes, ou uma variante dele, pergunta sempre qual
     (decisão do Rui). Fila, porque uma predefinida pode trazer vários. */
  const [variantQueue, setVariantQueue] = useState([]); // [{ food (o genérico), variants, typed }]
  const variantPick = variantQueue[0] || null;
  const genericOf = (food) => {
    const generic = food?.parent_id ? (pantryFoods || []).find((f) => f.id === food.parent_id) : food;
    const variants = generic ? variantsOf(pantryFoods, generic) : [];
    return variants.length ? { generic, variants } : null;
  };
  const addPantryFood = (food) => {
    const badGrams = unreadableText(itemGramsRef.current) || gramsProblem(itemGrams);
    if (badGrams) { setFoodError(badGrams); itemGramsRef.current?.focus(); return; }
    const typed = itemGrams.trim() ? Number(itemGrams) : null;
    setFoodError('');
    const grouped = genericOf(food);
    if (grouped) {
      setErrorMsg('');
      setVariantQueue((q) => [...q, { food: grouped.generic, variants: grouped.variants, typed: typed > 0 ? typed : null }]);
      setItemName('');
      setItemGrams('');
      return;
    }
    // Bug #75: o peso habitual (duas vezes o mesmo) ganha à porção da despensa.
    const grams = typed > 0 ? typed : foodDefaultGrams(food, foodRules).grams;
    setErrorMsg('');
    setManualItems(prev => [...prev, { key: `${Date.now()}-${prev.length}`, name: food.name, grams }]);
    setIsFormDirty(true);
    setItemName('');
    setItemGrams('');
  };
  const chooseVariant = (variant) => {
    const grams = variantPick.typed > 0 ? variantPick.typed : foodDefaultGrams(variant, foodRules).grams;
    setManualItems(prev => [...prev, { key: `${Date.now()}-${prev.length}`, name: variant.name, grams }]);
    setIsFormDirty(true);
    setVariantQueue((q) => q.slice(1));
    setFoodError('');
    itemNameRef.current?.focus();
  };
  /* Desde 2026-10-05 só um alimento da despensa COMPLETO (os 7
     micronutrientes dados) fica de fora da análise; um com micronutrientes
     por confirmar vai lá só buscar esses — calorias e macros continuam os
     da despensa (analyze-meal/pantry.ts, splitKnownWritten). O texto diz a
     verdade sobre cada um. */
  const knownFoodNote = (name) => {
    const food = (pantryFoods || []).find((f) => f.name_key === foodKey(name));
    return isPantryComplete(food) ? 'já conhecido, não é analisado' : 'já conhecido · eu completo os micronutrientes';
  };
  const suggestions = pantrySuggestions(itemName, pantryFoods);
  /* Bug #75: a porção que se mostra é a que vai entrar — o peso habitual
     (hábito confirmado) quando há, senão a da despensa. */
  const portionLabel = (f) => {
    const { grams, habitual } = foodDefaultGrams(f, foodRules);
    if (habitual) return `${grams} g · o teu habitual`;
    return portionText(f);
  };
  const portionKcal = (f) => {
    const { grams } = foodDefaultGrams(f, foodRules);
    return grams ? `${Math.round((Number(f.calories_per_100g) || 0) * grams / 100)} kcal` : null;
  };
  const hasSuggestions = suggestions.length > 0;

  /* Bug #64 (2.º print, 2026-10-17): um scroll só, 250 ms depois do foco,
     não chegava — no Android o teclado ainda estava a abrir e o próprio
     Chrome voltava a encostar o campo ao teclado, com as sugestões por baixo
     dele. Agora o bloco volta ao topo a cada resize da área visível (o
     teclado a abrir) e quando as sugestões aparecem; instantâneo, que um
     scroll suave era cancelado pelo do browser. */
  useEffect(() => {
    if (!typingFood) return undefined;
    const toTop = () => addBlockRef.current?.scrollIntoView?.({ block: 'start' });
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    const t = setTimeout(toTop, 300);
    vv?.addEventListener('resize', toTop);
    return () => { clearTimeout(t); vv?.removeEventListener('resize', toTop); };
  }, [typingFood]);
  useEffect(() => {
    if (typingFood && hasSuggestions) addBlockRef.current?.scrollIntoView?.({ block: 'start' });
  }, [typingFood, hasSuggestions]);

  /* Bug #79: qualquer foco fora do bloco de adicionar desliga o modo "a
     escrever" — o onBlur do bloco nem sempre chega (toques em zonas sem
     foco, o Android a fechar o teclado), e preso ele escondia a barra. */
  useEffect(() => {
    if (!typingFood) return undefined;
    const onFocusIn = (e) => { if (!addBlockRef.current?.contains(e.target)) setTypingFood(false); };
    document.addEventListener('focusin', onFocusIn);
    return () => document.removeEventListener('focusin', onFocusIn);
  }, [typingFood]);

  /* Bug #81 (2026-10-21): o campo de gramas de "Nesta refeição" ficava
     tapado pela barra "Guardar refeição" e pelo teclado. Ao focar, vai para o
     meio da área visível — depois de o teclado abrir e a cada resize dela
     (o mesmo padrão do #64), enquanto o campo tiver o foco. */
  const keepFieldVisible = (e) => {
    const el = e.currentTarget;
    const go = () => { if (document.activeElement === el) el.scrollIntoView?.({ block: 'center' }); };
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    const t = setTimeout(go, 300);
    vv?.addEventListener('resize', go);
    el.addEventListener('blur', () => { clearTimeout(t); vv?.removeEventListener('resize', go); }, { once: true });
  };

  /* No Android o "voltar" fecha o teclado SEM tirar o foco ao campo
     (utils/softKeyboard.js): os atalhos ficavam escondidos e o espaço vazio
     por baixo até se tocar fora. O <html data-keyboard> manda também: fechou
     → sai do modo "a escrever"; voltou a abrir com o foco no bloco → entra.
     Num computador o atributo nunca muda e fica só o foco. */
  useEffect(() => {
    if (typeof MutationObserver === 'undefined') return undefined;
    const root = document.documentElement;
    const obs = new MutationObserver(() => {
      const open = root.getAttribute('data-keyboard') === 'open';
      if (!open) setTypingFood(false);
      else if (addBlockRef.current?.contains(document.activeElement)) setTypingFood(true);
    });
    obs.observe(root, { attributes: true, attributeFilter: ['data-keyboard'] });
    return () => obs.disconnect();
  }, []);

  // Fora o que já está na lista desta refeição (pedido do Rui, 2026-11-09); até 4.
  const habituals = habitualsForMealType({ meals, foods: pantryFoods, mealType, today: date, exclude: manualItems.map((i) => i.name) });
  /* Um habitual fora da despensa entra como um alimento escrito (o caminho normal da análise), com
     as gramas da última vez. */
  const addHabitual = (h) => {
    if (!h?.fromHistory) { addPantryFood(h); return; }
    setErrorMsg('');
    setManualItems(prev => [...prev, { key: `${Date.now()}-${prev.length}`, name: h.name, grams: h.lastGrams ?? null }]);
    setIsFormDirty(true);
  };
  const habitualLabel = (h) => (h?.fromHistory
    ? (h.lastGrams ? `da última vez: ${h.lastGrams} g` : '')
    : portionLabel(h));

  /* Uma refeição predefinida (bug #63, fase D, 2026-10-17): junta os
     alimentos dela que ainda não estão na lista, com as gramas dela — tudo
     continua editável. Os da despensa registam-se sem estimativa. */
  // Os modelos de refeição têm interruptor (v1 lite, pantry_advanced); os frequentes ficam sempre.
  const pantryAdvanced = useFeature('pantry_advanced');
  const templates = pantryAdvanced ? templatesForMealType(mealTemplates, mealType).slice(0, 6) : [];
  const applyTemplate = (template) => {
    // Um item do grupo de um genérico (ele ou uma variante) conta como já junto.
    const groupKeys = (name) => {
      const food = (pantryFoods || []).find((f) => f.name_key === foodKey(name));
      const g = genericOf(food);
      return g ? [g.generic, ...g.variants].map((f) => f.name_key) : [foodKey(name)];
    };
    const toAdd = templateItems(template).filter((it) => {
      const keys = groupKeys(it.name);
      return !manualItems.some((m) => keys.includes(foodKey(m.name)));
    });
    setErrorMsg('');
    if (!toAdd.length) return; // já estava tudo: não junta nem conta
    // O tipo dela (§5.1, "sugere o tipo ao usar"): só num registo novo ainda
    // sem alimentos — nunca troca um tipo que o atleta já tem com comida.
    // A hora sugerida segue o tipo, como no chip (revisão pré-master: um
    // "Jantar leve" gravava-se às 13:00 do almoço sugerido).
    // Bug #85: nunca troca por um tipo do mesmo grupo (um "Jantar" tocado ao
    // almoço fica almoço); a lista já só traz as do grupo, isto é a rede.
    if (!isEditing && manualItems.length === 0 && template.default_meal_type
      && !compatibleMealTypes(mealType).includes(template.default_meal_type)) {
      setMealType(template.default_meal_type);
      if (!mealTimeTouchedRef.current) setMealTime(suggestedMealTime(template.default_meal_type, date));
    }
    const asks = [];
    const direct = [];
    for (const it of toAdd) {
      const g = genericOf((pantryFoods || []).find((f) => f.name_key === foodKey(it.name)));
      if (g) asks.push({ food: g.generic, variants: g.variants, typed: it.grams > 0 ? it.grams : null });
      else direct.push(it);
    }
    if (asks.length) setVariantQueue((q) => [...q, ...asks]);
    if (direct.length) setManualItems(prev => [...prev, ...direct.map((it, i) => ({ key: `${Date.now()}-${prev.length + i}`, name: it.name, grams: it.grams }))]);
    setIsFormDirty(true);
    markMealTemplateUsed(template).then((times_used) => {
      if (times_used == null) return;
      const st = useAppStore.getState();
      useAppStore.setState({ mealTemplates: (st.mealTemplates || []).map((t) => (t.id === template.id ? { ...t, times_used } : t)) });
    });
  };

  // O «+» e os atalhos desativam-se ou saem ao juntar, e o foco caía no topo da página: vai para o
  // alimento que entrou (sem abrir o teclado). Ao tirar um, para o que fica no lugar dele.
  const itemCount = useRef(0);
  useEffect(() => {
    const before = itemCount.current;
    itemCount.current = manualItems.length;
    if (!isFormDirty || before === manualItems.length || !manualItems.length) return;
    if (document.activeElement && document.activeElement !== document.body) return;
    document.getElementById(`mr-item-${manualItems[manualItems.length - 1].key}`)?.focus({ preventScroll: true });
  }, [manualItems, isFormDirty]);

  /* Tirar um alimento escrito tem «Anular», como o lido (19.ª crítica): volta no mesmo lugar. O foco vai ao
     «Remover» do vizinho ou, sem nenhum, ao título «Adicionar alimento» (4.ª revisão: no campo do nome
     abria o teclado; o botão de juntar está desativado com o campo vazio e não aceita o foco). */
  const handleRemoveManualItem = (key) => {
    const idx = manualItems.findIndex(i => i.key === key);
    const item = manualItems[idx];
    setManualItems(prev => prev.filter(i => i.key !== key));
    setIsFormDirty(true);
    if (!item) return;
    tirarDasFotos();
    // A lista vê-se do mais recente para o mais antigo: o vizinho conta-se nessa ordem.
    const vistos = [...document.querySelectorAll('[data-testid="meal-items"] [id^="mr-item-"]')].map((el) => el.id);
    const naLista = Math.max(0, vistos.indexOf(`mr-item-${key}`));
    focusAfterRemove({ scope: () => document.querySelector('[data-testid="meal-items"]'), prefix: 'Remover ', index: naLista, fallback: () => document.querySelector('[data-testid="meal-add-title"]') || itemNameRef.current });
    avisoDeAlimento(`${item.name} saiu da lista.`, () => {
      setManualItems(prev => {
        if (prev.some(i => i.key === key)) return prev;
        const next = [...prev];
        next.splice(Math.min(idx, next.length), 0, item);
        return next;
      });
      return true;
    });
  };

  const finalizeManualTask = async () => {
    const saveRes = await sameAccount(saveNewRecord('analyze-meal', {
      body: {
        client_request_id: requestId.get(),
        mode: 'manual',
        date,
        meal_type: mealType,
        meal_time: normalizeStartTime(mealTime),
        notes: notes.trim() || null,
        items: manualItems.map(i => ({ name: i.name, grams: i.grams })),
      },
    }, ANALYZE_TIMEOUT_MS));
    const { data, error } = saveRes;
    if (error) throw saveError(saveRes);
    if (data?.error) throw saveRefusal(data.error);

    const savedMeal = await persistMealTime(data.meal);
    setMeals(upsertById(useAppStore.getState().meals, savedMeal));
    useAppStore.getState().loadPantry?.();
    finishCreateAndGoToCalendar(savedMeal, 'Refeição registada');
    requestId.renew(); // só com tudo fechado: como na das fotos
  };

  // Um só "Guardar refeição": com fotos vai tudo junto (fotos + alimentos
  // escritos), sem fotos é o registo só escrito (mode manual). Também só com
  // as observações (decisão 15 do registo unificado): a Carol tira delas os
  // alimentos — o mínimo é o mesmo do servidor (analyze-meal/notesItems.ts).
  const notesOnly = notes.trim().length >= 3;
  // Um nome escrito e por juntar também conta: o botão fica ativo e diz, no campo, que falta o + (19.ª crítica).
  const canAnalyze = photos.length > 0 || manualItems.length > 0 || notesOnly || !!itemName.trim();
  // Gramas impossíveis num alimento da lista (o servidor aceita até 5000): diz-se qual e leva-se lá o foco.
  const failGrams = (problem) => {
    setErrorMsg(problem.message);
    setErrorField(problem.key ? `mr-gramas-${problem.key}` : null);
    if (problem.key) focusMissingField(`mr-gramas-${problem.key}`);
  };
  /* Gramas que não se leem na lista («0,2 kg», 17.ª crítica, P1): o campo entrega vazio, e o alimento
     ia gravado sem gramas, como se fosse «a Carol estima». Trava como as impossíveis. */
  const unreadableGrams = () => {
    const el = [...document.querySelectorAll('input[id^="mr-gramas-"]')].find(isUnreadableNumber);
    return el ? { key: el.id.slice('mr-gramas-'.length), message: unreadableText(el) } : null;
  };
  const blockBadGrams = () => {
    const problem = unreadableGrams() || writtenItemsProblem(manualItems, savedItemsRef.current);
    if (problem) failGrams(problem);
    return !!problem;
  };
  /* Um alimento escrito e não juntado com o + (19.ª crítica, P1): ia-se em silêncio ao guardar. Trava,
     com a frase no campo. */
  // As gramas escritas no campo de juntar (também as que não se leem, que dão '').
  const pendingGrams = () => String(itemGramsRef.current?.value ?? itemGrams ?? '').trim() !== '';
  const blockPendingItem = () => {
    /* Uma variante por escolher (20.ª crítica, P1 11): o alimento ia-se em silêncio ao guardar. Trava como um
       alimento por juntar, com a frase junto da escolha e o foco na primeira opção. */
    if (variantPick) {
      setFoodError(`Ainda não escolheste qual era «${variantPick.food.name}»: toca numa das opções, ou em «Cancelar».`);
      setTimeout(() => document.querySelector('[data-testid="meal-variant-pick"] button')?.focus(), 0);
      return true;
    }
    const pendente = itemName.trim();
    /* Só gramas, sem nome (20.ª crítica, P2): perdiam-se ao guardar, sem aviso. Trava, com o foco no nome. */
    if (!pendente && pendingGrams()) {
      setFoodError('Escreve o nome do alimento.');
      itemNameRef.current?.focus();
      return true;
    }
    if (!pendente) return false;
    setFoodError(`Ainda não juntaste «${pendente}»: toca no + para o juntar, ou apaga o nome.`);
    itemNameRef.current?.focus();
    return true;
  };
  const handleAnalyze = () => {
    if (savedLock.isLocked()) return; // gravado: nenhum guardar volta a enviar (useSavedLock)
    if (isAnalyzing || reading) return;
    if (blockPendingItem()) return;
    if (!canAnalyze) return;
    // #106: com fotos por ler, o primeiro passo é lê-las.
    if (needsRead) { handleRead(); return; }
    if (readValid) {
      /* Lidos todos tirados e outro escrito depois (revisão 2 da 19.ª, médio 4): a lista lida vazia não
         trava, porque o servidor estima os novos sozinhos (items_new). Só trava se não houver nenhum. */
      const soNovos = readState.items.length === 0 && splitWrittenAfterRead(readState, manualItems).novos.length > 0;
      const problem = unreadableGrams() || (soNovos ? null : reviewedItemsProblem(readState.items)) || writtenItemsProblem(manualItems);
      if (problem) { failGrams(problem); return; }
      if (readState.items.length + splitWrittenAfterRead(readState, manualItems).novos.length > MEAL_MAX_ITEMS) {
        setFoodError(MEAL_MAX_ITEMS_TEXT); itemNameRef.current?.focus(); return;
      }
    } else if (blockBadGrams()) return;
    setErrorMsg('');
    tirarAvisos({ fotos: true });
    analysis.run(savedLock.releaseOnFail(photos.length ? analyzePhotosTask : finalizeManualTask));
  };

  // ----------------------------------
  // GUARDAR ALTERAÇÕES (edição) — dois caminhos:
  //   • Qualquer campo mudou → passa pelo Coach (analyze-meal em
  //     mode manual com meal_id), que reestima os valores nutricionais de
  //     todos os alimentos e regenera a análise. É o que permite acrescentar
  //     um alimento novo ao editar.
  //     A hora e o tipo contam desde 2026-09-28 (a Carol lê-os).
  //   • Refeição sem alimentos e só data/hora/tipo mudaram → update direto,
  //     sem chamada ao Gemini; a hora grava-a persistMealTime.
  // ----------------------------------
  const saveEditTask = async () => {
    {
      let savedMeal = null;
      if (needsReanalysis) {
        const editRes = await sameAccount(invokeEdgeFunctionWithTimeout('analyze-meal', {
          body: {
            mode: 'manual',
            meal_id: mealIdToEdit,
            date,
            meal_type: mealType,
            meal_time: normalizeStartTime(mealTime),
            notes: notes.trim() || null,
            items: manualItems.map(i => ({ name: i.name, grams: i.grams })),
          },
        }, ANALYZE_TIMEOUT_MS));
        const { data, error } = editRes;
        if (error) throw saveError(editRes);
        if (data?.error) throw saveRefusal(data.error);
        savedMeal = data?.meal;
        useAppStore.getState().clearDismissedIntervention(mealIdToEdit);
      } else {
        const { error: mealError } = await sameAccount(supabase
          .from('meals')
          .update({ date, meal_type: mealType })
          .eq('id', mealIdToEdit));
        if (mealError) throw mealError;
        const currentMeal = (meals || []).find(m => m.id === mealIdToEdit);
        savedMeal = currentMeal ? { ...currentMeal, date, meal_type: mealType } : { id: mealIdToEdit, date, meal_type: mealType };
      }

      savedMeal = await persistMealTime(savedMeal);
      if (profile?.id) await sameAccount(loadInitialData(profile.id));
      const reanalisada = needsReanalysis && reanalisou('meal', (meals || []).find(m => m.id === mealIdToEdit), savedMeal);
      finishCreateAndGoToCalendar(savedMeal, reanalisada ? 'Refeição reanalisada pela Carol' : 'Refeição atualizada');
    }
  };

  const handleSaveEdit = () => {
    if (savedLock.isLocked()) return; // gravado: nenhum guardar volta a enviar (useSavedLock)
    if (isAnalyzing) return;
    if (blockPendingItem()) return;
    const semNome = manualItems.find((it) => !String(it.name ?? '').trim());
    if (semNome) {
      setErrorMsg(ITEM_NAME_MISSING);
      setErrorField(`mr-nome-${semNome.key}`);
      focusMissingField(`mr-nome-${semNome.key}`);
      return;
    }
    if (needsReanalysis && !manualItems.length && !notesOnly) {
      setErrorMsg('A refeição tem de ter pelo menos um alimento, ou descreve-a nas observações.');
      return;
    }
    if (blockBadGrams()) return;
    setErrorMsg('');
    tirarAvisos({ fotos: true });
    analysis.run(savedLock.releaseOnFail(saveEditTask));
  };

  /* Ação primária do ecrã — vive na ActionBar fixa (ponto 2 do handoff), não
     no fim do formulário, onde ficava abaixo da dobra. Os rótulos são os de
     sempre. */
  /* v2 (o print primeiro, como a Nova corrida e o Novo treino): a criar, antes de haver alguma
     coisa no formulário (rascunho, plano, leitura das fotos) só se vê a área das fotos, com «Ler e
     preencher» e, por baixo, «Preencher à mão». A leitura (mesmo falhada), o plano e o rascunho
     abrem o resto. A editar vai sempre direto ao formulário. */
  const shotStage = !isEditing && !manualOpen && !isFormDirty && !readValid && !attemptValid;
  const emptyEdit = isEditing && needsReanalysis && !manualItems.length && !notesOnly && !itemName.trim();
  const primaryAction = shotStage && !photos.length ? (
    <AwaitingReadAction label="Guardar refeição" hint="Tira foto ao prato, ou preenche à mão." />
  ) : emptyEdit && !isAnalyzing ? (
    <BlockedAction label="Guardar alterações" reason={EMPTY_TEXT} />
  ) : isEditing && !isFormDirty && !isAnalyzing && !(analysis.hasFailed && !analysis.quota) && !needsReanalysis ? (
    <BlockedAction label="Guardar alterações" reason={NOTHING_CHANGED_TEXT} />
  ) : isEditing ? (
    <SaveRecordButton
      onClick={handleSaveEdit}
      disabled={isAnalyzing}
      busy={isAnalyzing}
      retry={analysis.hasFailed && !analysis.quota}
      label="Guardar alterações"
      note={needsReanalysis}
    />
  ) : needsRead ? (
    <AwaitingReadAction label="Guardar refeição" hint="Primeiro lê as fotos, no botão «Ler e preencher» junto delas." />
  ) : !canAnalyze && !isAnalyzing && !reading ? (
    <BlockedAction label="Guardar refeição" reason={EMPTY_TEXT} />
  ) : (
    <SaveRecordButton
      onClick={handleAnalyze}
      disabled={!canAnalyze || isAnalyzing || reading}
      busy={isAnalyzing}
      retry={analysis.hasFailed && !analysis.quota}
      label="Guardar refeição"
      note={!readQuota}
    />
  );

  const mealSuggestions = isEditing ? [] : mealSuggestionsFor(date, coachPlans, coachPlanItems, meals, mealType);
  const dateProblem = recordDateProblem(date, { saved: mealIdToEdit ? (meals || []).find((m) => m.id === mealIdToEdit)?.date : null });
  const timeProblem = recordTimeProblem(date, mealTime, { saved: mealIdToEdit ? (meals || []).find((m) => m.id === mealIdToEdit)?.meal_time : null });
  const mealDayLabel = date === format(new Date(), 'yyyy-MM-dd') ? 'hoje' : dayLabel(date);
  const handleUseMealSuggestion = (item) => {
    setMealType(item.tipo);
    if (!mealTimeTouchedRef.current) setMealTime(suggestedMealTime(item.tipo, date));
    // O texto da sugestão junta-se ao que ele já tinha escrito, sem o repetir;
    // a sugestão escolhida antes (se ainda lá estiver tal e qual) sai.
    setNotes(prev => {
      const base = withoutSuggestion(prev, planChoice?.texto);
      return (base.includes(item.texto) ? base : [base.trim(), item.texto].filter(Boolean).join('\n')).slice(0, MAX_NOTES);
    });
    setPlanChoice({ id: item.id, mode: 'plano', texto: item.texto });
    setIsFormDirty(true);
  };
  // "Mudar": volta à escolha e tira o texto que a sugestão tinha posto (se ele não o mexeu).
  const handleChangeMealSuggestion = () => {
    if (planChoice?.texto) setNotes(prev => withoutSuggestion(prev, planChoice.texto));
    setPlanChoice(null);
  };

  // A falha da análise, na barra: a causa e o que fazer; o botão passa a «Tentar de novo».
  /* Sem fotos para ler, o que falhou foi guardar: a mesma frase e o mesmo «Tentar de novo» dos outros
     registos (12.ª crítica, P2). Dizia «O que escreveste ficou guardado» e, por baixo, «Não consegui guardar». */
  const saveFailed = analysis.hasFailed && !analysis.quota && (isEditing || !photos.length);
  const saveFailedText = saveFailed
    ? saveFailureMessage({ message: analysis.error }, isEditing ? 'Não consegui guardar as alterações agora. Tenta de novo.' : 'Não consegui guardar a refeição agora. Tenta de novo. Não fica repetida.')
    : '';
  const failure = analysis.hasFailed && !saveFailed ? (
    <AnalysisFailure
            detail={analysis.error}
            quota={analysis.quota}
            keptOld={analysis.keptOld}
            onManual={!isEditing && photos.length > 0
              ? () => { analysis.reset(); itemNameRef.current?.focus(); }
              : undefined}
            manualLabel="Escrever"
          >
            As fotos continuam aqui. Podes tentar outra vez, ou escrever o que comeste aqui em baixo: eu junto tudo.
          </AnalysisFailure>
  ) : null;

  const status = (
    <>
        {/* Ponto 7 — ESPERA. O esqueleto ocupa o sítio onde o resultado vai
            aparecer, e o formulário por baixo fica bloqueado mas VISÍVEL:
            nada do que o atleta escreveu ou fotografou se apaga. */}
        {isAnalyzing && <AnalysisSkeleton kind="meal" manual={isEditing || photos.length === 0} />}

    </>
  );

  /* As fotos do prato (opcionais, bug #47). A criar vêm à cabeça (v2, o print primeiro): sem fotos,
     a área tracejada grande com «Tirar foto» e «Da galeria»; com fotos, as miniaturas e o «Ler e
     preencher» (#106). Escondidas a editar: editar é pelos alimentos e observações, sem foto nova
     (mesmo padrão da Corrida). */
  // A editar não há fotos: os passos recuam um, como no Ginásio.
  const stepOf = (n) => (isEditing ? n - 1 : n);
  const photoInputs = (
    <div className="mealreg-pick">
      <label className="mealreg-pick-btn">
        <input ref={photosInputRef} type="file" accept="image/*" capture="environment" className="sr-only" onChange={handlePhotoSelect} />
        <Camera size={18} aria-hidden="true" />
        <span>Tirar foto</span>
      </label>
      <label className="mealreg-pick-btn">
        <input type="file" accept="image/*" multiple className="sr-only" onChange={handlePhotoSelect} />
        <ImagePlus size={18} aria-hidden="true" />
        <span>Da galeria</span>
      </label>
    </div>
  );
  const photosSection = isEditing ? null : (
    <RegistrationSection step={1} title="Fotos da refeição" optional done={photos.length > 0}>
      <div data-testid="meal-photos" className="mealreg-photos">
        {photos.length === 0 ? (
          <div className="mealreg-shot" data-testid="meal-reg-shot">
            <Camera size={26} aria-hidden="true" className="mealreg-shot-ic" />
            <b>Tirar foto ao prato</b>
            <span>Tira foto ao prato, escreve os alimentos, ou as duas coisas: eu junto tudo. Podes juntar várias fotos da mesma refeição.</span>
            {photoInputs}
          </div>
        ) : (
          <>
            <div className="mealreg-thumbs">
              {photos.map((p, i) => (
                <div key={i} className="mealreg-thumb">
                  <img src={p.dataUrl} alt={`Foto da refeição ${i + 1}`} />
                  <button type="button" onClick={() => removePhoto(i)} aria-label={`Remover foto ${i + 1}`} className="v2-act is-icon is-over">
                    <X size={16} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
            <div className="mealreg-photos-meta">
              <span className="v2-num">{printsCount(photos.length, MAX_PHOTOS, 'fotos')}</span>
              <button type="button" onClick={clearPhotos} className="v2-act">
                <Trash2 size={16} aria-hidden="true" /> Remover todas as fotos
              </button>
            </div>
            {photos.length < MAX_PHOTOS && photoInputs}
            {/* #106: a leitura, junto das fotos — preenche os alimentos e faz as perguntas. */}
            <div data-testid="meal-read">
              <ReadPrintsButton onRead={handleRead} reading={reading} label={readValid ? 'Ler outra vez' : 'Ler e preencher'} busyLabel="A ler as fotos…" accent="var(--mod-nutricao-to)" />
              <p role="status" aria-live="polite" data-testid="meal-read-note" className={`mealreg-note${readNote?.tone === 'warn' ? ' is-warn' : ''}`}>
                {/* A nota da leitura que já não vale (a lista mudou) sai: dizia «Li 2 alimentos…» por cima de «Primeiro lê as fotos». */}
                {readNote && !(readNote.tone === 'ok' && !readValid) ? readNote.text : ''}
              </p>
            </div>
          </>
        )}
      </div>
    </RegistrationSection>
  );

  const planBanner = mealSuggestions.length > 0 ? (
          <PlanPrefillBanner
            items={mealSuggestions}
            describe={(m) => `${m.label}: ${m.texto}`}
            chosenId={planChoice?.mode === 'plano' ? planChoice.id : null}
            mode={planChoice?.mode || null}
            onUse={handleUseMealSuggestion}
            // "Comi outra coisa" não preenche o formulário (não o deixa por gravar), mas abre-o:
            // na primeira fase, sem isto, o toque ficava sem resposta.
            onFree={() => { setPlanChoice({ id: null, mode: 'livre' }); setManualOpen(true); }}
            onChange={handleChangeMealSuggestion}
            dayLabel={mealDayLabel}
            accent="var(--mod-nutricao-to)"
            labels={{
              region: 'Refeição do plano',
              single: (day) => `Sugeri-te esta refeição para ${day}.`,
              multi: (day) => `Sugeri-te estas refeições para ${day}. Qual vais registar?`,
              use: 'Usar a sugestão',
              free: 'Comi outra coisa',
              chosen: 'A usar a sugestão',
              freeMode: () => 'Comeste outra coisa: a sugestão do plano fica como estava.',
            }}
          />
  ) : null;

  return (
    <DraftTextsContext.Provider value={draftTexts.value}>
    <RegistrationShell
      savedLock={savedLock}
      leaveMissing={emptyEdit || (!isEditing && !canAnalyze) ? `Para guardar: ${EMPTY_TEXT.charAt(0).toLowerCase()}${EMPTY_TEXT.slice(1)}` : null}
      accent="var(--mod-nutricao-to)"
      icon={Camera}
      title={isEditing ? 'Editar Refeição' : 'Nova Refeição'}
      exit={exit}
      // O limite do dia (429): o aviso de saída deixa sair e guardar o rascunho (20.ª crítica, P2).
      quota={leaveQuota(analysis.quota, readQuota)}
      status={<><DraftResumedNote resumed={resumed} onRestart={onRestart ? () => onRestart(draftStorageKey) : null} />{status}</>}
      busy={isAnalyzing}
      onSaveAndLeave={() => {
        // Um alimento por juntar: fecha o diálogo e diz-se no campo (revisão da 19.ª, médio 12: ficava aberto, a tapar o erro).
        if (itemName.trim() || variantPick || pendingGrams()) { exit.cancelLeave(); blockPendingItem(); return; }
        if (isEditing) { handleSaveEdit(); return; }
        // A ler, ou com fotos por ler, o diálogo ficava aberto, calado (19.ª crítica, P2).
        if (reading) { exit.cancelLeave(); setErrorMsg(MEAL_WAIT_READ_TEXT); return; }
        if (needsRead && canAnalyze && !itemName.trim()) { exit.cancelLeave(); handleRead(); setErrorMsg(MEAL_READ_FIRST_TEXT); return; }
        handleAnalyze();
      }}
      isSaving={isAnalyzing}
      confirmation={confirmation}
      primaryAction={primaryAction}
      failure={failure}
      error={errorMsg || !saveFailed
        ? { message: errorMsg, field: errorMsg ? errorField : null, onClear: () => { setErrorMsg(''); setErrorField(null); } }
        : { message: saveFailedText, onClear: analysis.reset, onRetry: isEditing ? handleSaveEdit : handleAnalyze }}
      containerClassName="mealreg space-y-4 fade-in"
      // overflow-clip e não overflow-hidden (15.ª crítica, P1): o hidden faz do cartão o contentor do
      // sticky, e o cabeçalho descia 85 px dentro dele, por cima do passo 1, e o × saía de vista.
      cardClassName="relative overflow-clip"
      // Bug #64: colada ao teclado, a barra tapava as sugestões da despensa.
      // Bug #79: só sai enquanto ele escreve um alimento — nas Observações (e
      // nos outros campos) fica colada ao teclado; antes "desaparecia".
      actionBarClassName={typingFood ? 'hide-when-keyboard' : ''}
      bodyTestId="meal-form-fields"
    >
        {photosSection}
        {shotStage && (
          <button type="button" data-testid="meal-reg-manual" onClick={() => { setManualOpen(true); focusFirstField(); }} className="v2-reg-manual">
            Preencher à mão
          </button>
        )}
        {planBanner}
        {!shotStage && (<>
        {/* QUE REFEIÇÃO: data, hora e tipo. Os passos numerados são os dos quatro registos. */}
        <RegistrationSection step={stepOf(2)} title="Que refeição" done={isFormDirty && !dateProblem && !!mealType}>
        {/* Data · Hora — como na corrida e no ginásio. A hora ordena o dia
            no Calendário e diz à Carol a que horas se comeu. */}
        <div className="grid grid-cols-2 gap-2">
          <div className="min-w-0">
            <label htmlFor="mr-data-da-refeicao" className="text-[11px] text-[var(--text-3)] mb-1.5 block">Data da refeição</label>
            <FieldInput
              id="mr-data-da-refeicao"
              type="date"
              value={date}
              max={format(new Date(), 'yyyy-MM-dd')}
              problem={dateProblem}
              onChange={e => { setDate(e.target.value); if (!mealTimeTouchedRef.current) setMealTime(suggestedMealTime(mealType, e.target.value)); setPlanChoice(null); setIsFormDirty(true); }}
            />
          </div>
          <div className="min-w-0">
            <label htmlFor="mr-hora-da-refeicao" className="text-[11px] text-[var(--text-3)] mb-1.5 block">Hora da refeição</label>
            <FieldInput
              id="mr-hora-da-refeicao"
              type="time"
              problem={timeProblem}
              value={mealTime}
              onChange={e => { mealTimeTouchedRef.current = true; setMealTime(e.target.value); setIsFormDirty(true); }}
            />
          </div>
        </div>

        <div className="mealreg-chips" role="group" aria-label="Tipo de refeição">
          {MEAL_TYPES.map(t => {
            const isActive = mealType === t.key;
            return (
              <button
                key={t.key}
                type="button"
                aria-pressed={isActive}
                className="v2-btn is-quiet is-pick is-area-nutrition is-sm is-auto"
                onClick={() => {
                  setMealType(t.key);
                  // A hora sugerida segue o tipo enquanto o atleta não a tocar.
                  if (!mealTimeTouchedRef.current) setMealTime(suggestedMealTime(t.key, date));
                  setIsFormDirty(true);
                }}
              >
                {t.label}
              </button>
            );
          })}
        </div>
        </RegistrationSection>

        {/* O QUE COMESTE: os alimentos escritos (as fotos vêm à cabeça; as
            observações sozinhas também chegam para analisar, mais abaixo). */}
        <RegistrationSection step={stepOf(3)} title="O que comeste" done={(readValid ? readState.items.length > 0 && !reviewedItemsProblem(readState.items) : manualItems.length > 0 && !writtenItemsProblem(manualItems, savedItemsRef.current))}>
        {/* ALIMENTOS ESCRITOS — sozinhos, ou a completar as fotos (bug #47).
            Também a editar: como guardar passa pelo Coach quando os alimentos
            mudam, os valores de um alimento novo são estimados na mesma
            chamada. O espaço por baixo para o bloco de adicionar subir ao
            topo a escrever (bug #64) vai num espaçador a seguir ao passo 3,
            fora dos cartões — como padding aqui esticava o cartão. */}
        <div>
          {!typingFood && templates.length > 0 && (
            <div className="mb-3" data-testid="meal-templates">
              <p className="mealreg-label">As tuas refeições</p>
              <div className="mealreg-chips">
                {templates.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => applyTemplate(t)}
                    aria-label={`Juntar a refeição ${t.name} (${templateItems(t).length} ${templateItems(t).length === 1 ? 'alimento' : 'alimentos'})`}
                    className="v2-btn is-quiet is-sm is-auto"
                  >
                    + {t.name}
                  </button>
                ))}
              </div>
            </div>
          )}
          {!typingFood && habituals.length > 0 && (
            <div className="mb-3" data-testid="meal-habituals">
              <p className="mealreg-label">O que costumas comer {MEAL_TYPES.find((t) => t.key === mealType)?.label ? `ao ${MEAL_TYPES.find((t) => t.key === mealType).label.toLowerCase()}` : 'a esta refeição'}</p>
              <div className="mealreg-chips">
                {habituals.map((f) => (
                  <button
                    key={f.id ?? f.name_key}
                    type="button"
                    onClick={() => addHabitual(f)}
                    className="v2-btn is-quiet is-sm is-auto"
                  >
                    + {f.name}{habitualLabel(f) ? ` · ${habitualLabel(f)}` : ''}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div
            ref={addBlockRef}
            data-testid="meal-add-food"
            className={`mealreg-add ${manualItems.length > 0 ? 'mb-3' : ''}`}
            // Por baixo do header fixo (~88 px no telemóvel).
            style={{ scrollMarginTop: 96 }}
            // Só um campo ou o botão contam como «a escrever»: o título (foco depois de tirar o último) não.
            onFocus={(e) => { if (!typingFood && e.target.matches?.('input, button')) setTypingFood(true); }}
            onBlur={(e) => { if (!addBlockRef.current?.contains(e.relatedTarget)) setTypingFood(false); }}
          >
            <p className="mealreg-label" data-testid="meal-add-title" tabIndex={-1} style={{ outlineOffset: 2 }}>Adicionar alimento</p>
            <div className="grid grid-cols-[1fr_4.5rem_auto] gap-2">
              <FieldInput
                ref={itemNameRef}
                type="text"
                enterKeyHint="done"
                aria-label="Nome do alimento a adicionar"
                aria-invalid={/nome/.test(foodError) || undefined}
                aria-describedby={/nome/.test(foodError) ? 'mr-alimento-erro' : undefined}
                placeholder="ex.: peito de frango grelhado"
                value={itemName}
                onChange={e => { setItemName(e.target.value); setFoodError(''); setIsFormDirty(true); }}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (itemName.trim()) handleAddItem(); } }}
                className="min-w-0"
              />
              <FieldInput
                ref={itemGramsRef}
                id="mr-gramas-novo"
                number="carga"
                unit="g"
                aria-label="Gramas do alimento a adicionar (opcional)"
                aria-invalid={/gramas|número|Escreve \d/.test(foodError) || undefined}
                aria-describedby={/gramas|número|Escreve \d/.test(foodError) ? 'mr-alimento-erro' : undefined}
                placeholder="g"
                value={itemGrams}
                onChange={e => { setItemGrams(e.target.value); setFoodError(''); setIsFormDirty(true); }}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (itemName.trim() || itemGrams.trim()) handleAddItem(); } }}
                className="text-center"
              />
              <button
                type="button"
                aria-label="Adicionar alimento"
                // O foco fica no campo: no Safari tocar num botão não lhe dá
                // foco, o blur chegava antes do click, os atalhos voltavam,
                // o bloco saltava e o 1.º toque perdia-se (revisão pré-master).
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleAddItem}
                disabled={!itemName.trim()}
                aria-describedby={itemName.trim() ? undefined : 'mr-adicionar-motivo'}
                className="v2-btn is-sm is-sq"
              >
                <Plus size={20} aria-hidden="true" />
              </button>
            </div>
            {!itemName.trim() && <span id="mr-adicionar-motivo" className="sr-only">Escreve primeiro o nome do alimento.</span>}
            {foodError && (
              <p id="mr-alimento-erro" role="alert" data-testid="meal-food-error" className="mt-2 text-[13px] font-medium" style={{ color: 'var(--danger)' }}>{foodError}</p>
            )}
            {variantPick && (
              <div role="group" aria-label={`Qual era: ${variantPick.food.name}`} data-testid="meal-variant-pick" className="mealreg-variant">
                <p className="mealreg-variant-t">{variantPick.food.name}: qual era?</p>
                <div className="mealreg-chips">
                  {variantPick.variants.map((v) => (
                    <button key={v.id ?? v.name_key} type="button" onClick={() => chooseVariant(v)} className="v2-btn is-quiet is-sm is-auto">
                      {v.variant_label}<span className="mealreg-chip-sub"> · {Math.round(Number(v.calories_per_100g) || 0)} kcal/100 g</span>
                    </button>
                  ))}
                  {/* Cancelar leva o foco ao campo do alimento (revisão da 20.ª): ficava no botão que saiu. */}
                  <button type="button" onClick={() => { setVariantQueue((q) => q.slice(1)); setFoodError(''); itemNameRef.current?.focus(); }} className="v2-act">Cancelar</button>
                </div>
              </div>
            )}
            {suggestions.length > 0 && (
              <div role="listbox" aria-label="Da tua despensa" data-testid="pantry-suggestions" className="mealreg-sugg">
                <p className="mealreg-sugg-t">Da tua despensa: toca para juntar</p>
                {suggestions.slice(0, 4).map((f) => (
                  <button
                    key={f.id ?? f.name_key}
                    type="button"
                    role="option"
                    aria-selected={false}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => { addPantryFood(f); itemNameRef.current?.focus(); }}
                    className="v2-row mealreg-sugg-it"
                  >
                    <span className="v2-row-m">
                      <span className="v2-row-t">{f.name}</span>
                      <span className="v2-row-s">
                        {[portionLabel(f), portionKcal(f)].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            )}
            {!typingFood && (
              <p className="text-[11px] text-[var(--text-3)] mt-2 px-1">
                {photos.length > 0
                  ? 'Junta o que a foto não mostra, ou a quantidade que sabes (ex.: «café com açúcar», «arroz» com 150 g). Se o alimento também estiver na foto, conta o que escreveste.'
                  : 'Sem gramas indicadas, estimo a porção típica pela descrição do alimento (ex.: «1 fatia de fiambre») e pelas observações abaixo.'}
              </p>
            )}
          </div>

          {readValid && (
            <div ref={readListRef} className="mealreg-list mb-3" data-testid="meal-read-items">
              <p className="mealreg-label">Lido das fotos · {readState.items.length}. Revê as quantidades</p>
              {readState.items.map(item => (
                <WithFieldError key={item.key} id={`mr-gramas-${item.key}`}>{(onProblem) => (
                <div className="mealreg-row">
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-[var(--text-1)] first-letter:uppercase">{item.name}</p>
                    <p className="text-[11px] text-[var(--text-3)]">
                      {Number.isFinite(Number(item.calories_per_100g)) ? `${Math.round(Number(item.calories_per_100g))} kcal/100 g` : ''}{item.from_label ? ' · do rótulo' : ''}
                    </p>
                  </div>
                  <label className="flex items-center gap-1 shrink-0">
                    <FieldInput
                      number="carga"
                      unit="g"
                      id={`mr-gramas-${item.key}`}
                      aria-label={`Gramas de ${item.name}`}
                      problem={reviewedItemsProblem([item])?.message || null}
                      onProblem={onProblem}
                      value={item.quantity_grams ?? ''}
                      placeholder="g"
                      onFocus={(e) => { keepFieldVisible(e); caretToEnd(e.currentTarget); }}
                      onChange={e => { const v = e.target.value; updateReadItem(item.key, { quantity_grams: v === '' ? null : Number(v) }); }}
                      className="w-[72px]! px-2! text-right"
                    />
                    <span className="text-[11px] text-[var(--text-3)]">g</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => removeReadItem(item.key)}
                    className="v2-act is-icon shrink-0"
                    aria-label={`Tirar ${item.name}`}
                  >
                    <Trash2 size={18} aria-hidden="true" />
                  </button>
                </div>
                )}</WithFieldError>
              ))}
              {/* 21.ª crítica, n.º 24: «Juntar ou mudar um escrito volta a pedir a leitura» era falso (o que se junta
                  depois vai em items_new); e a frase só quando há escritos que entraram na leitura. */}
              {/* Só com os escritos ainda na lista lida (revisão de ed380ec4): tirado o escrito, a frase ficava falsa.
                  Um escrito que a leitura juntou com outro nome não se reconhece, e a frase não se diz. */}
              {writtenAfterRead?.atRead.length > 0 && writtenAfterRead.atRead.every((w) => readState.items.some((i) => String(i.name || '').trim().toLowerCase() === w.name.toLowerCase())) && (
                <p className="text-[11px] text-[var(--text-3)] px-1">Os alimentos que escreveste já estão nesta lista.</p>
              )}
            </div>
          )}
          {readValid && readQs.length > 0 && (
            <div className="mb-3">
              <PrintQuestions
                questions={readQs}
                answers={readAnswers}
                onChange={(a) => { setReadAnswers(a); setIsFormDirty(true); }}
                testid="meal-read-questions"
                intro={`Li as fotos. ${readQs.length === 1 ? 'Uma pergunta' : 'Umas perguntas'} para acertar a análise. Se não souberes, deixa: fico com o que assumi.`}
              />
            </div>
          )}

          {visibleManualItems.length > 0 && (
            <div className="mealreg-list" data-testid="meal-items">
              {!isEditing && (
                <p className="mealreg-label">{readValid ? 'Juntado depois de ler' : 'Nesta refeição'} · {visibleManualItems.length}</p>
              )}
              {/* #100: o mais recente primeiro — cada alimento novo empurra os anteriores para baixo. */}
              {[...visibleManualItems].reverse().map(item => (
                <WithFieldError key={item.key} id={`mr-gramas-${item.key}`}>{(onProblem) => (
                <div id={`mr-item-${item.key}`} tabIndex={-1} role="group" aria-label={item.name} className="mealreg-row outline-none">
                  {isEditing ? (
                    <>
                      <FieldInput
                        type="text"
                        id={`mr-nome-${item.key}`}
                        aria-label={item.name.trim() ? `Nome do alimento: ${item.name}` : 'Nome do alimento'}
                        problem={item.name.trim() ? null : ITEM_NAME_MISSING}
                        value={item.name}
                        onChange={e => { updateManualItem(item.key, { name: e.target.value }); setIsFormDirty(true); }}
                        className="flex-1 font-bold"
                      />
                      <FieldInput
                        number="carga"
                        unit="g"
                        aria-label={`Gramas de ${item.name}`}
                        id={`mr-gramas-${item.key}`}
                        problem={writtenItemsProblem([item], savedItemsRef.current)?.message || null}
                        onProblem={onProblem}
                        value={item.grams}
                        onFocus={(e) => { keepFieldVisible(e); caretToEnd(e.currentTarget); }}
                        onChange={e => { const v = e.target.value; updateManualItem(item.key, { grams: v === '' ? null : Number(v) }); setIsFormDirty(true); }}
                        className="w-16! px-2! text-right"
                      />
                      <span className="text-[11px] text-[var(--text-3)]">g</span>
                    </>
                  ) : (
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-bold text-[var(--text-1)] first-letter:uppercase">{item.name}</p>
                      <p className="text-[11px] text-[var(--text-3)]">
                        {isKnownFood(item.name, pantryFoods)
                          ? knownFoodNote(item.name)
                          : (item.grams != null && item.grams !== '' ? 'eu estimo os valores' : 'eu estimo a porção')}
                      </p>
                    </div>
                  )}
                  {!isEditing && (
                    /* Bug #75 (2026-10-20): as gramas editam-se também ao criar —
                       tocar num alimento da despensa trazia a porção habitual
                       (90 g) e não havia forma de pôr os 150 g antes de gravar. */
                    <label className="flex items-center gap-1 shrink-0">
                      <FieldInput
                        number="carga"
                        unit="g"
                        aria-label={`Gramas de ${item.name}`}
                        id={`mr-gramas-${item.key}`}
                        problem={writtenItemsProblem([item], savedItemsRef.current)?.message || null}
                        onProblem={onProblem}
                        value={item.grams ?? ''}
                        placeholder="g"
                        onFocus={(e) => { keepFieldVisible(e); caretToEnd(e.currentTarget); }}
                        onChange={e => { const v = e.target.value; updateManualItem(item.key, { grams: v === '' ? null : Number(v) }); setIsFormDirty(true); }}
                        className="w-[72px]! px-2! text-right"
                      />
                      <span className="text-[11px] text-[var(--text-3)]">g</span>
                    </label>
                  )}
                  <button
                    type="button"
                    onClick={() => { handleRemoveManualItem(item.key); setIsFormDirty(true); }}
                    className="v2-act is-icon shrink-0"
                    aria-label={`Remover ${item.name}`}
                  >
                    <Trash2 size={18} aria-hidden="true" />
                  </button>
                </div>
                )}</WithFieldError>
              ))}
              {(!isEditing || needsReanalysis) && (
                <p className="text-[11px] text-[var(--text-3)] text-right px-1">Valores nutricionais calculados ao analisar</p>
              )}
            </div>
          )}
        </div>
        </RegistrationSection>

        {/* OBSERVAÇÕES, opcionais. */}
        <RegistrationSection step={stepOf(4)} title="Observações" optional done={!!notes.trim()}>
        <div>
          <label htmlFor="mr-observacoes-opcional-ex-big-mac-bi" className="text-[11px] text-[var(--text-3)] mb-1.5 block px-1">Observações, ex.: «Big Mac», «bife frito em azeite»</label>
          <FieldTextarea id="mr-observacoes-opcional-ex-big-mac-bi"
            rows="2"
            maxLength="500"
            placeholder="Detalhes que mudam os valores nutricionais... ou a refeição toda: «2 ovos mexidos, 1 torrada e um café»"
            value={notes}
            onChange={e => { setNotes(e.target.value); setIsFormDirty(true); }}
            aria-describedby="mr-notes-only-hint"
            className="resize-none"
          />
          {/* Sem alimentos nem fotos, as observações chegam: a Carol lê-as e
              estrutura a refeição (decisão 15). Diz-se ANTES de ele carregar. */}
          <p id="mr-notes-only-hint" className="text-[11px] text-[var(--text-2)] mt-1.5 px-1">
            {!photos.length && !manualItems.length
              ? (notesOnly
                ? 'Vou ler o que escreveste e tirar daí os alimentos e as quantidades.'
                : 'Sem tempo para os alimentos? Escreve aqui o que comeste e eu trato do resto.')
              /* Escritas depois de ler, vão no pedido mas não entram nos valores (revisão da 19.ª, médio 20). */
              : (readValid && notes.trim() && notes.trim() !== (readState.notes ?? '')
                ? 'Para contar nos valores, junta-o como alimento.'
                : '')}
          </p>
        </div>
        </RegistrationSection>
        </>)}

        {/* Bug #79 (2026-10-20): saiu o espaço vazio de 45vh / 420 px que o #64
            punha por baixo a escrever um alimento — dava um scroll "quase
            infinito". Por baixo do bloco já há a lista e as Observações, o que
            chega para ele subir ao topo com o teclado aberto. */}

        {/* A intervenção da Carol neste registo — o mesmo componente do cartão
            e do "Registo Guardado" (2026-10-05): "Falar com a Carol" não
            dispensa e só fecha o formulário se o separador mudar de facto;
            "Dispensar" usa a chave única do tipo (utils/recordIntervention.js) —
            antes este formulário lia coach_notes || coach_analysis e o cartão
            outro campo, e a dispensa num não valia no outro. */}
        {isEditing && (
          <CarolInterventionActions
            record={(meals || []).find(m => m.id === mealIdToEdit)}
            type="meal"
            onTalked={() => exit.close({ navigating: true })}
            className="mb-2"
          />
        )}
    </RegistrationShell>
    </DraftTextsContext.Provider>
  );
}

export default withDraftRestart(MealRegistration);
