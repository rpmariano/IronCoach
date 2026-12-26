import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { clockProblem, goalTimeText, raceClimbPerKmProblem, raceDateProblem, raceDistanceProblem, recordDateProblem, runTimeProblem } from '../../utils/plausibleValues';
import { scrollBehavior } from '../../utils/scrollBehavior';
import { useFeature } from '../../utils/features';
import { useAppStore } from '../../store';
import { scopedDraftKey } from '../../utils/draftScope';
import { useDraftUserId } from '../../utils/useDraftUserId';
import RaceRemoveDialog from './RaceRemoveDialog';
import UnsavedChangesModal from '../shared/UnsavedChangesModal';
import useCarouselActiveHeight from '../../utils/useCarouselActiveHeight';
import Button from '../shared/Button';
import ActionBar, { ACTION_BAR_SCROLL_PAD } from '../shared/ActionBar';
import Warning, { WarningAction } from '../shared/Warning';
import SubNav from '../shared/SubNav';
import GlassCard from '../shared/GlassCard';
import { CalendarPlus, Trash2, AlertTriangle, X, Sparkles, Sliders, ChevronLeft } from 'lucide-react';
import ScreenTitleV2 from '../shared/ScreenTitleV2';
import { tableSaveFailureText } from '../../utils/saveFailure';
import { refocusIfLost, rescueFocusSoon, useFocusTitleOnOpen } from '../../utils/usefulFocus';
import { format, parseISO } from 'date-fns';
import { pt } from 'date-fns/locale';
import { supabase, invokeEdgeFunctionWithTimeout } from '../../lib/supabase';
import RaceHubView from './RaceHubView';
import SegmentedV2 from '../shared/SegmentedV2';
import { useDesignV2 } from '../../utils/designV2';
import RaceLevelSuggestion, { predictRaceSeconds } from './RaceLevelSuggestion';
import { useCupPromoteGuard } from './CupPromoteDialog';
import {
  RACE_TERRAIN_TYPES,
  RACE_DISTANCE_OPTIONS,
  RACE_PRIORITIES,
  raceDistanceLabel,
  racePriorityLabel,
  racePriorityDescription,
  raceLevelCategoryKey,
  parseDurationToSeconds,
  formatDuration,
  parsePaceToSeconds,
  formatPace,
} from '../../utils/run';
import { normalizeStartTime, startTimeInputValue } from '../../utils/startTime';
import { EXPERIENCE_LEVELS, experienceLevelDescription } from '../../utils/experience';
import ExperienceLevelHelp from '../shared/ExperienceLevelHelp';
import { useToast } from '../shared/ToastProvider';
import { showUndoToast } from '../shared/undoToast';
import { assessRaceViability, knownRecentWeeklyVolume } from '../../utils/raceViability';
import { outlookForRace, volumeReadingNote, volumeReadingText } from '../../utils/raceVolumeText';
import { raceLabel } from '../../utils/planDivergence';
import { getRecommendedPrepWeeks, computeEffectivePrepStartDate } from '../../utils/racePlanEngine';
import { usePersistedFormDraft, restorePersistedFormDraft, clearPersistedFormDraft } from '../../utils/formDraftPersistence';
import { useCarouselHaptics } from '../../utils/haptics';
import RecordConfirmation from '../shared/RecordConfirmation';
import CreatedRecordModal from '../shared/CreatedRecordModal';
import DurationInput from '../shared/DurationInput';
import { todayISO } from '../../lib/utils';
import { BAD_NUMBER_TEXT, FieldInput, FieldSelect, FieldTextarea, focusMissingField } from '../shared/registration/Field';
import SaveErrorLine from '../shared/SaveErrorLine';
import { enrichErrorText } from '../../utils/enrichErrorText';
import CourseProfilePanel from './CourseProfilePanel';
import CarolLineV2 from '../shared/CarolLineV2';
import '../../styles/v2-components.css';
import '../../styles/v2-details.css';
import '../../styles/v2-registo.css';
import '../../styles/v2-registo-partilhado.css';
import '../../styles/v2-runreg.css';
import RegistrationSection from '../shared/registration/RegistrationSection';
import SaveRecordButton from '../shared/registration/SaveRecordButton';
import { fieldsSummary } from '../../utils/fieldsSummary';
import { DraftResumedNote, withDraftRestart } from '../shared/registration/DraftResumed';
import { racePredictionSeconds } from '../../utils/raceOutcome';
import { numberFromText, numberTextProblem } from '../../utils/numberText';
import { newClientRequestId } from '../../utils/clientRequestId';
import { courseProfileFromFile, saveCourseProfile, readCourseProfile, COURSE_BUILD_ERRORS } from '../../utils/courseProfileUpload';
import { tabPanelProps, useReturnFocusToTab } from '../../utils/tabPanels';
import { sameAccount } from '../../utils/accountScope';

function formatDatePT(isoStr) {
  if (!isoStr) return '';
  return format(parseISO(isoStr), 'd MMM yyyy', { locale: pt });
}

// Aceita vírgula como separador decimal, como o resto do formulário — só
// para comparar categorias na invalidação do nível (ver
// applyExperienceLevelInvalidation, mais abaixo).
function parseFormNumber(v) {
  // Estrito: «10-5» não é 10 (11.ª crítica, P2). Vazio também é NaN.
  const text = (v ?? '').toString().trim().replace(',', '.');
  return text ? Number(text) : NaN;
}

// O desnível são metros inteiros: «1.200» é mil e duzentos; «1,200» não se adivinha.
const parseMeters = (v) => parseFormNumber(numberFromText('metros', v) ?? 'ilegível');

// "Objetivo tempo total" tem de ficar em mm:ss ou h:mm:ss — um valor gravado
// sem separador (ex.: "50") é ambíguo na apresentação (RaceHubView/RaceCard
// mostravam-no cru, ver bug-013). m:ss aceita minutos com 1-2 dígitos.
// As horas vão até três algarismos: uma ultra de vários dias passa das 99 horas. Os minutos também: o
// arranque grava «100:00», e a edição dessa prova ficava presa.
const TARGET_TIME_FORMAT_RE = /^(?:\d{1,3}:[0-5]\d|\d{1,3}:[0-5]\d:[0-5]\d)$/;

// Reformata "50" -> "50:00"; usado ao abrir uma prova antiga gravada antes
// desta validação existir, e ao sair do campo enquanto se escreve uma nova.
function normalizeTargetTimeValue(val) {
  const str = goalTimeText(val);
  // «100:00» passa a «1:40:00»: a máscara do campo lia-o como uma hora.
  if (!str || (str.includes(':') && !/^\d{3}:[0-5]\d$/.test(str))) return str;
  const secs = parseDurationToSeconds(str);
  return secs ? formatDuration(secs) : str;
}

// A data começa vazia (9.ª crítica, P2): com a de hoje, uma prova guardava-se no dia errado sem aviso.
/* O que está no rascunho de uma prova gravada mas não se edita nos Detalhes: grava-se por outros caminhos (o estado,
   o balanço da Carol, as memórias, a informação do site, o percurso). Uma lista nova atualiza-os mesmo com edições
   por guardar (21.ª crítica, n.º 3). */
const CAMPOS_FORA_DO_FORMULARIO = ['status', 'created_at', 'coach_balance', 'coach_balance_at', 'diploma_path', 'medal_path', 'photo_paths', 'web_info', 'course_profile', 'cup_round_id'];

const EMPTY_DRAFT = {
  date: '',
  // Hora de partida ('HH:MM', hora local) — opcional, mas é ela que deixa a
  // Carol planear a véspera e a manhã com horas em vez de em abstrato
  // (specs/plano-de-prova.md, "A véspera e a hora").
  start_time: '',
  location: '',
  name: '',
  race_type: 'estrada',
  // Vazia, como a data (20.ª crítica, P2): com «10», uma meia guardava-se como 10 km sem aviso.
  distance_km: '',
  elevation_gain_m: '',
  // Autodeclarado pelo atleta para esta prova — não herda de
  // profiles.experience_level. Ver src/utils/experience.js.
  experience_level: '',
  // Decide o taper: principal leva 10-21 dias de polimento, treino leva 2-4.
  race_priority: 'a',
  target_time: '',
  // Só na UI — convertidos para target_time_seconds/target_pace_seconds_per_km
  // ao gravar. Ver handleTargetTimeChange/handleTargetPaceChange: mudar um
  // recalcula sempre o outro a partir da distância selecionada.
  target_pace: '',
  website: '',
  // Resultado de "Obter do site" (ver enrich-race-event) — null até se
  // pedir. Numa prova nova só existe no rascunho até se gravar; a editar
  // uma já gravada, o pedido persiste-o de imediato (ver
  // handleFetchWebInfo), este campo só reflete esse valor.
  web_info: null,
  // O perfil do percurso do GPX (utils/courseProfileUpload.js). A editar uma prova gravada,
  // carregar/remover grava logo (como o web_info); numa prova nova vai no insert.
  course_profile: null,
  notes: '',
};

// Os atalhos da distância, no formulário.
const COMMON_DISTANCES = [5, 10, 15, 21.0975, 42.195].map((km) => RACE_DISTANCE_OPTIONS.find((o) => o.km === km));
const V1_CHIP = 'inline-flex items-center min-h-[44px] px-3 rounded-full text-xs font-medium border border-[var(--border-glass)] text-[var(--text-3)] bg-[var(--surface-soft)]';

const PAGE_KEYS = ['hub', 'details'];
const PROVA_TABS = 'prova-tab';

// O subnav partilhado (shared/SubNav), o mesmo do Perfil e da Evolução —
// era uma cópia à parte, com o vidro antigo de borda branca.
const PAGE_TABS = [
  { key: 'hub', label: 'Treino e evolução', icon: <Sparkles size={14} />, tone: 'race' },
  { key: 'details', label: 'Detalhes da prova', icon: <Sliders size={14} />, tone: 'race' },
];

/* O que falta ou está mal, por campo e tudo de uma vez (9.ª crítica, P2): era um modal «Dados
   Incompletos» com um erro de cada vez. O objetivo de tempo é obrigatório, menos numa jornada do
   Troféu (decisão do Rui). Os dados do organizador da jornada não se validam: não se editam. */
const FIELD_IDS = { date: 'ra-data', location: 'ra-local', name: 'ra-nome-da-prova', distance: 'ra-distancia', elevation: 'ra-d-desnivel-m', level: 'ra-nivel-para-esta-prova', goal: 'ra-objetivo-tempo-total', pace: 'ra-objetivo-pace', website: 'ra-site-da-prova-opcional' };
// Na barra, o nome do campo como nos outros formulários: sem artigo (fieldsSummary).
const FIELD_NAMES = { date: 'data', location: 'local', name: 'nome da prova', distance: 'distância', elevation: 'subida total', level: 'nível', goal: 'objetivo', pace: 'ritmo', website: 'site da prova' };
const FIELD_KEYS = { date: 'date', location: 'location', name: 'name', distance: 'distance_km', elevation: 'elevation_gain_m', level: 'experience_level', website: 'website' };
const isMissing = (draft, key) => (FIELD_KEYS[key] ? !String(draft[FIELD_KEYS[key]] ?? '').trim() : !draft.target_time?.trim() && !draft.target_pace?.trim());
// «meiadelisboa.pt», com ou sem https:// à frente. «notaurl» não é um site (12.ª crítica, P2).
const WEBSITE_RE = /^(https?:\/\/)?([\p{L}\p{N}-]+\.)+\p{L}{2,}(:\d+)?([/?#]\S*)?$/iu;
export function raceFormErrors(draft, { isCupRound, v2, saved = null }) {
  const errors = {};
  const distance = parseFormNumber(draft.distance_km);
  if (!isCupRound) {
    if (!draft.date) errors.date = 'Indica a data da prova.';
    else if (raceDateProblem(draft.date, { saved: saved?.date })) errors.date = raceDateProblem(draft.date, { saved: saved?.date });
    if (!draft.location?.trim()) errors.location = 'Indica o local da prova.';
    if (String(draft.distance_km ?? '').trim() && Number.isNaN(distance)) errors.distance = BAD_NUMBER_TEXT;
    // «-5» está escrito: é um valor que não serve, e não uma distância em falta (15.ª crítica, P3).
    else if (String(draft.distance_km ?? '').trim() && !(distance > 0)) errors.distance = raceDistanceProblem(distance);
    else if (!(distance > 0)) errors.distance = v2 ? 'Indica a distância: é dela que sai o ritmo-alvo.' : 'Indica a distância da prova.';
    // Uma distância já gravada que ninguém mexeu não trava.
    else if (Number(saved?.distance_km) !== distance && raceDistanceProblem(distance)) errors.distance = raceDistanceProblem(distance);
    if (!draft.experience_level) errors.level = v2 ? 'Indica o teu nível para esta prova: uso-o para calibrar o plano.' : 'Indica o teu nível para esta prova: o coach usa-o para calibrar o plano.';
  }
  if (!draft.name?.trim()) errors.name = 'Indica o nome da prova.';
  if (draft.race_type === 'trail') {
    const elevation = parseMeters(draft.elevation_gain_m);
    if (String(draft.elevation_gain_m ?? '').trim() && Number.isNaN(elevation)) errors.elevation = numberTextProblem('metros', draft.elevation_gain_m);
    else if (!Number.isFinite(elevation) || elevation < 0) errors.elevation = 'Indica a subida total, em metros.';
    // Com limite por km (20.ª crítica, P2), a mesma regra do arranque (plausibleValues.js).
    // Uma prova já gravada com a subida e a distância em que ninguém mexeu não trava (revisão do bloco B, pequenos).
    else if (distance > 0 && raceClimbPerKmProblem(elevation, distance)
      && !(Number(saved?.elevation_gain_m) === elevation && Number(saved?.distance_km) === distance)) errors.elevation = raceClimbPerKmProblem(elevation, distance);
  }
  const time = draft.target_time?.trim();
  const pace = draft.target_pace?.trim();
  const timeSecs = parseDurationToSeconds(time);
  const paceSecs = parsePaceToSeconds(pace);
  if (!(isCupRound && !time && !pace)) {
    // O objetivo já gravado em que ninguém mexeu não trava.
    const goalUntouched = !!timeSecs && time === normalizeTargetTimeValue(saved?.target_time);
    // «99:99:99»: a mesma frase da corrida (16.ª crítica, P3).
    if (time && clockProblem(time) && !goalUntouched) errors.goal = clockProblem(time).message;
    else if (time && !TARGET_TIME_FORMAT_RE.test(time) && !goalUntouched) errors.goal = 'Escreve o tempo em mm:ss ou h:mm:ss, por exemplo 50:00 ou 1:45:00.';
    else if (time && !timeSecs) errors.goal = 'Escreve o tempo em mm:ss ou h:mm:ss, por exemplo 50:00 ou 1:45:00.';
    // Cada um diz o seu, no seu campo (12.ª crítica, P2).
    if (pace && !paceSecs) errors.pace = 'Escreve o ritmo em minutos e segundos, por exemplo 5:20.';
    if (errors.goal || errors.pace) { /* já ditos */ } else if (!timeSecs && !paceSecs) errors.goal = 'Indica o tempo total ou o ritmo: o outro é calculado a partir dele.';
    // Sem distância, o que falta é ela: o outro valor sai sozinho quando a houver.
    else if ((!timeSecs || !paceSecs) && !errors.distance && !(goalUntouched && !pace)) errors.goal = 'Não consegui ler o tempo ou o ritmo. Escreve só um dos dois.';
    // 100 km em 47:00 (10.ª crítica): o mesmo travão de ritmo impossível da corrida.
    else if (timeSecs && !errors.distance && !(Number(saved?.distance_km) === distance && Number(saved?.target_time_seconds) === timeSecs)) {
      const impossible = runTimeProblem({ text: time, distanceKm: distance });
      if (impossible) { errors.goal = impossible.message; errors.goalSuggestion = impossible.suggestion?.text; }
    }
  }
  const site = draft.website?.trim();
  if (site && site !== saved?.website?.trim() && !WEBSITE_RE.test(site)) errors.website = 'Escreve o endereço do site, por exemplo www.prova.pt.';
  return errors;
}

// O vidro âmbar do cartão do formulário da prova.
const PROVA_CARD_BG = {
  background: 'linear-gradient(135deg, color-mix(in srgb, var(--mod-prova) 3%, transparent), color-mix(in srgb, var(--mod-prova) 6%, transparent)), rgba(255, 255, 255, 0.05)',
};

/* A moldura da página "Detalhes da prova": no hub, um cartão de vidro — é a
   única página que é um formulário, e sem ele os campos ficavam soltos no
   fundo do ecrã. Na prova nova, nada: o cartão do ecrã já a envolve. */
function DetailsFrame({ card, v2, children }) {
  // Design v2: a página é plana, sem o cartão de vidro à volta dos campos.
  if (v2) return <div className="reg-form v2-reg v2-details-page" data-testid="race-details-v2">{children}</div>;
  if (!card) return <div className="space-y-4">{children}</div>;
  return (
    <GlassCard tone="race" radius={20}>
      <div className="space-y-4">{children}</div>
    </GlassCard>
  );
}

function RunAgenda({ onClose, onRestart = null }) {
  const { raceEvents, profile, runs, meals, bodyAssessments, gymSessions, coachPlans, setRaceEvents, setNavGuard, editingRaceId } = useAppStore();
  const { showToast } = useToast();

  // Prova declarada no passo 6 do arranque (Onboarding.jsx). Chega com nome,
  // data, distância e terreno; falta-lhe o local e o objetivo de tempo, que
  // race_events exige e o arranque não pergunta — é por isso que o onboarding
  // entrega aqui em vez de gravar sozinho. Lido UMA vez, na inicialização do
  // rascunho, e limpo do store logo a seguir.
  const racePrefillRef = useRef(useAppStore.getState().racePrefill);
  useEffect(() => {
    if (racePrefillRef.current) useAppStore.getState().setRacePrefill(null);
  }, []);
  /* O aviso que vem com o pré-preenchimento (19.ª crítica, P2): a prova do arranque recusada pelo servidor
     abria este formulário sem uma palavra. Fica fora do rascunho: não é um campo da prova. */
  const [prefillNotice, setPrefillNotice] = useState(() => racePrefillRef.current?.notice || null);

  const editingEventId = editingRaceId;
  const isFormOpen = true;
  useFocusTitleOnOpen();
  const [activePage, setActivePage] = useState('hub'); // 'hub' | 'details'
  // O Design v2 (utils/designV2.js): o cabeçalho do hub com o seletor plano de dois.
  const v2 = useDesignV2();
  // A avaliação da Carol nos Detalhes (v2): uma linha com o traço ciano, «Ler mais» abre o resto.
  const [carolDetailsOpen, setCarolDetailsOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [isDirty, setIsDirty] = useState(false);
  // Lidos no efeito de carregamento sem o fazer correr outra vez (21.ª crítica, n.º 3).
  const isDirtyRef = useRef(false);
  isDirtyRef.current = isDirty;
  const draftIdRef = useRef(null);
  draftIdRef.current = draft?.id ?? null;
  // Identifica este rascunho de forma única para o sobreviver a um
  // recarregamento (ver formDraftPersistence.js) — nunca partilhado entre
  // provas diferentes nem entre uma edição e uma criação nova a seguir.
  // Por conta (auditoria B2): num telemóvel partilhado, o atleta seguinte não vê o rascunho do anterior.
  const draftUserId = useDraftUserId();
  const draftStorageKey = scopedDraftKey(editingEventId ? `ironcoach:prova-rascunho:${editingEventId}` : 'ironcoach:prova-rascunho:nova', draftUserId);
  // Só tenta restaurar UMA VEZ por sessão de edição/criação — sem isto, o
  // efeito de inicialização (que também corre sempre que `raceEvents`
  // muda, ex.: outra prova gravada em paralelo) repunha o rascunho
  // guardado por cima de alterações mais recentes ainda não persistidas.
  const restoredForKeyRef = useRef(null);
  const [resumed, setResumed] = useState(null); // o rascunho que voltou: { savedAt }
  // Marcador das escritas em `raceEvents` feitas por este PRÓPRIO ecrã
  // (marcar concluída, obter informação do site) — guarda o array exato que
  // enviámos ao store, para o efeito de carregamento abaixo o reconhecer e
  // não repor o rascunho canónico por cima de edições ainda por gravar.
  // Um array (e não um booleano) porque é auto-identificante: se por alguma
  // razão o efeito não chegar a correr para essa escrita, o ref fica com um
  // array que nunca mais volta a coincidir — nunca engole, por engano, uma
  // alteração vinda de fora.
  const localRaceEventsWriteRef = useRef(null);
  // Os campos que falharam ao guardar: o erro fica à vista até o campo ficar bem.
  const [failedFields, setFailedFields] = useState([]);
  const [saveTried, setSaveTried] = useState(false);
  // A gravação que falhou: a causa na barra, até se mexer na prova.
  const [saveError, setSaveError] = useState(null);
  // Categoria (tipo+distância+D+) associada ao nível ATUALMENTE em
  // draft.experience_level — atualiza-se sempre que o próprio atleta o
  // escolhe/confirma. Compara-se contra a categoria corrente para saber se
  // a resposta ainda serve (ver applyExperienceLevelInvalidation e
  // experienceLevelStale, abaixo; specs/nivel-por-prova.md).
  const [experienceLevelCategoryKey, setExperienceLevelCategoryKey] = useState(null);
  /* O nível só se reavalia ao sair do campo da distância ou da subida (20.ª crítica, P2): a meio da
     escrita, de 21 para 21,1, passava por «2» e outra categoria. */
  const [writingDims, setWritingDims] = useState(false);
  const dimsFocus = { onFocus: () => setWritingDims(true), onBlur: () => setWritingDims(false) };
  const [fetchingWebInfo, setFetchingWebInfo] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const activePageIndex = PAGE_KEYS.indexOf(activePage);
  /* Prova concluída: os detalhes de criação (data, distância, objetivo…)
     ficam como estavam — mudá-los depois reescrevia o palmarés, a régua do
     objetivo e o balanço da Carol. O que se edita a partir daqui é o
     RESULTADO, pelo "Editar o registo" do hub (pedido 2026-09-13). Sem a
     página "Detalhes da prova", sem "Guardar prova"; fica "Eliminar prova". */
  const detailsLocked = !!editingEventId && draft.status === 'concluida';

  /* A prova de uma jornada do Troféu (race_events.cup_round_id, specs/
     trofeu.md §3.4). Data, distância e local são do organizador: o servidor
     recusa mudá-los (42501, guard_cup_race_columns) e a sincronização
     mantém-nos. Aqui ficam só de leitura, com a razão à vista, e não vão no
     payload — antes o atleta mudava-os e recebia o 42501 cru. O objetivo e
     o nível ficam opcionais: o tempo da jornada fica vazio até o atleta o
     marcar e o nível vale o do Perfil (§3.4). Sem inscrição, cup_round_id é
     sempre null e nada disto muda o formulário (revisão da Fase 1,
     2026-09-26). */
  const isCupRound = !!editingEventId && !!draft.cup_round_id;
  // A Taça tem interruptor (v1 lite): desligada, a jornada é uma prova normal — os campos do
  // organizador continuam só de leitura (o servidor recusa mudá-los), sem falar do Troféu.
  const cupOn = useFeature('cup');

  /* Aviso informativo: esta prova, como está a ser gravada, entra em conflito
     com o plano ativo. Só quando é PRINCIPAL e cai dentro de um plano aceite
     que prepara OUTRA prova — é o caso que não tem plano correto possível.
     Devolve o rótulo da prova-objetivo, ou null quando não há conflito. */
  const planConflictWarning = useMemo(() => {
    if (draft.race_priority !== 'a' || !draft.date) return null;
    const plan = (coachPlans || []).find((p) => {
      if (!p || p.status !== 'aceite' || !p.race_id || p.race_id === editingEventId) return false;
      const start = String(p.period_start || '').slice(0, 10);
      const end = String(p.period_end || '').slice(0, 10);
      // 2026-09-26 (Fase 0 do Troféu): intervalo fechado — period_end é o
      // ÚLTIMO dia do plano (inclusive), não um limite aberto. Com `< end`
      // uma prova principal marcada exatamente no último dia do plano não
      // entrava em conflito nenhum, quando é precisamente esse o dia que
      // o plano ainda estava a preparar.
      return start && end && draft.date >= start && draft.date <= end;
    });
    if (!plan) return null;
    const target = (raceEvents || []).find((r) => r?.id === plan.race_id);
    return target ? raceLabel(target) : 'outra prova';
  }, [draft.race_priority, draft.date, coachPlans, raceEvents, editingEventId]);
  const scrollRef = useRef(null);
  const scrollToRef = useRef(() => {});
  const pageRefs = useRef([]);

  const handlePageIndexChange = useCallback((idx) => {
    // Uma prova nova só tem os Detalhes: o índice do carrossel não é o das duas páginas.
    const next = editingEventId ? PAGE_KEYS[idx] : null;
    if (next && next !== activePage) {
      setActivePage(next);
    }
  }, [activePage, editingEventId]);

  const { handleScroll, handleTouchMove, scrollTo } = useCarouselHaptics(
    scrollRef,
    PAGE_KEYS.length,
    activePageIndex >= 0 ? activePageIndex : 0,
    handlePageIndexChange
  );
  scrollToRef.current = scrollTo;

  // A altura do carrossel segue a página ativa — o mesmo que o Perfil e o
  // Dashboard fazem, agora pelo hook partilhado (utils/useCarouselActiveHeight).
  useCarouselActiveHeight(scrollRef, pageRefs, PAGE_KEYS.indexOf(activePage));
  useReturnFocusToTab(PROVA_TABS, activePage);

  /* Aberto por uma ação da Carol com destino (utils/raceActions.js): o plano dos ritmos no hub, ou os
     Detalhes para marcar o objetivo. Só para a prova que o pediu; lê-se uma vez e limpa-se. */
  const raceHubFocus = useAppStore((s) => s.raceHubFocus);
  // Os temporizadores do foco não são limpos quando o foco se limpa (isso voltava a correr o efeito
  // e cancelava a mudança), mas são ao desmontar (revisão de 489e743d).
  const focusTimersRef = useRef({ timeout: null, interval: null });
  useEffect(() => () => {
    clearTimeout(focusTimersRef.current.timeout);
    clearInterval(focusTimersRef.current.interval);
    // Sair do hub não deixa um foco por aplicar para a próxima prova.
    if (useAppStore.getState().raceHubFocus) useAppStore.getState().setRaceHubFocus(null);
  }, []);
  useEffect(() => {
    if (!raceHubFocus || !editingEventId || raceHubFocus.raceId !== editingEventId) return;
    useAppStore.getState().setRaceHubFocus(null);
    const timers = focusTimersRef.current;
    if (raceHubFocus.focus === 'objetivo' || raceHubFocus.focus === 'hora' || raceHubFocus.focus === 'distancia') {
      // Pela prova gravada, não pelo rascunho (no 1.º render ainda vazio): uma prova concluída tem
      // os Detalhes fechados e fica no hub.
      const ev = (raceEvents || []).find((r) => r.id === editingEventId);
      if (ev?.status === 'concluida') return;
      // Depois da inicialização do rascunho, que põe a página no hub (o efeito de editingEventId).
      const hora = raceHubFocus.focus === 'hora';
      /* Com um campo a focar, a página chega sem animação (revisão de 75fc1255): o scrollIntoView do foco cortava o
         deslizar a meio, e o carrossel, parado antes de meio caminho, voltava ao hub 50 a 300 ms depois (no trail,
         a distância ocupa meia largura). */
      const comCampo = hora || raceHubFocus.focus === 'distancia';
      timers.timeout = setTimeout(() => {
        setActivePage('details'); scrollToRef.current?.(1, comCampo);
        // «Marcar a hora» (20.ª crítica, P1 9): a hora vive em «Mais dados», que se abre.
        if (hora) { setMoreOpen(true); setTimeout(() => focusMissingField('ra-hora-de-partida'), 0); }
        // «Falta a distância da prova.» (21.ª crítica, n.º 29): o foco no campo dela.
        if (raceHubFocus.focus === 'distancia') setTimeout(() => focusMissingField('ra-distancia'), 0);
      }, 0);
      return;
    }
    if (raceHubFocus.focus !== 'plano') return;
    // O hub monta em Suspense: espera pelo plano; pára sozinho (encontrou, ou 2 s).
    let tries = 0;
    clearInterval(timers.interval);
    timers.interval = setInterval(() => {
      const el = document.querySelector('[data-testid="race-hub-v2-splits"], [data-testid="race-pacing-card"]');
      if (el || ++tries > 20) {
        clearInterval(timers.interval);
        // Depois da partida o plano está num <details> fechado (RaceHubV2): abre-o antes do scroll
        // (revisão de e5b4cea9).
        const fechado = el?.closest?.('details');
        if (fechado && !fechado.open) fechado.open = true;
        el?.scrollIntoView?.({ block: 'start', behavior: scrollBehavior() });
      }
    }, 100);
  }, [raceHubFocus, editingEventId, raceEvents]);

  const activeTab = useAppStore(state => state.activeTab);
  const coachPlanItems = useAppStore(state => state.coachPlanItems);
  const [initialTab] = useState(activeTab);

  // Destino pendente quando se tenta sair (nav para outro módulo) com
  // alterações por gravar — null quando o pedido veio do próprio botão
  // "Cancelar" do formulário, sem navegação nenhuma envolvida.
  const [leavePrompt, setLeavePrompt] = useState(null);
  /* Ponto 9, animação 6: o check de "Registo confirmado" também aqui — a
     prova é o quinto registo. Substitui o toast "Prova guardada", que
     dizia exatamente o mesmo em letra pequena. */
  const [confirmation, setConfirmation] = useState(null);

  // Qual dos dois campos (tempo/ritmo) foi o último a ser escrito à mão —
  // é a partir dele que se recalcula o outro quando a distância muda.
  const lastEditedTargetRef = useRef(null); // 'time' | 'pace' | null

  const todayIso = todayISO();
  const weeklyVol = useMemo(() => knownRecentWeeklyVolume(runs, todayIso), [runs, todayIso]);

  const viability = useMemo(() => {
    if (!draft.distance_km || !draft.date) return { flags: [], isViable: true };
    const distanceKm = parseFloat((draft.distance_km || '').toString().replace(',', '.'));
    const experienceLevel = draft.experience_level || profile?.experience_level;
    const weeksToRace = Math.floor(
      (new Date(draft.date + 'T00:00:00').getTime() - new Date(todayIso + 'T00:00:00').getTime()) / (7 * 86400000)
    );
    const totalWeeks = getRecommendedPrepWeeks(distanceKm, experienceLevel);
    // Se o ciclo de preparação recomendado já começou (a prova está a menos
    // de totalWeeks de distância), avalia contra as semanas REALMENTE
    // disponíveis a partir de quando a prova passou a existir para o
    // atleta, não contra totalWeeks às cegas — senão volta a esconder
    // 'tempo_insuficiente' quando a prova é criada tarde demais para caber
    // o macrociclo recomendado (bug relatado 2026-08-29; a correção
    // original de specs/formulas-checklist.md P0-7 substituía sempre por
    // totalWeeks, o que fabricava esse bug). A editar uma prova já
    // gravada, `draft.created_at` é a data real de registo; a criar uma
    // nova, ainda não existe — conta hoje, que é quando vai passar a
    // existir ao gravar.
    const raceCreatedAtISO = editingEventId ? draft.created_at : todayIso;
    const { effectiveWeeksAvailable } = computeEffectivePrepStartDate(draft.date, totalWeeks, raceCreatedAtISO);
    const prepWeeksForViability = weeksToRace < totalWeeks ? effectiveWeeksAvailable : weeksToRace;
    return { weeksToRace, totalWeeks, ...assessRaceViability({
      // Distância em bruto — MIN_VOLUME_KM não tem categoria de trail
      // própria na doutrina; usar o equivalente ITRA criava um "penhasco"
      // de categoria por poucos km de D+ convertido (ver racePlanEngine.js).
      distanceKm,
      experienceLevel,
      /* A prova de amanhã a 6 dias (19.ª crítica, P2): a fórmula não avalia 0 semanas (passada ou de hoje),
         e a 2 ou 3 dias o aviso de tempo faltava quando é mais preciso. Por vir, conta como «menos de uma
         semana». A de hoje continua sem avaliação, como a fórmula decide. */
      weeksToRace: prepWeeksForViability > 0 ? prepWeeksForViability : (draft.date > todayIso ? 0.5 : 0),
      weeklyVolumeKm: weeklyVol,
      racePriority: draft.race_priority,
    }) };
  }, [draft.distance_km, draft.date, draft.experience_level, draft.race_priority, draft.created_at, editingEventId, profile?.experience_level, todayIso, weeklyVol]);

  /* A prova que o hub e o percurso leem: o rascunho guarda os números como se escrevem («21,0975»),
     e Number() disso é NaN — uma meia ficava sem distância no hub (revisão pré-deploy de ce83e1ed). */
  const raceForHub = useMemo(() => {
    const up = parseMeters(draft.elevation_gain_m);
    return {
      ...draft,
      distance_km: parseFormNumber(draft.distance_km) || null,
      elevation_gain_m: Number.isFinite(up) ? up : null,
    };
  }, [draft]);

  // Só é relevante a editar (a criar, a invalidação já limpa o campo em vez
  // de o deixar "por reconfirmar" — ver applyExperienceLevelInvalidation).
  // Tempo previsto da prova de trail, para a ajuda dos níveis mostrar horas
  // (Riegel sobre as corridas todas — memoizado, não a cada tecla).
  const trailPredictedSeconds = useMemo(() => (draft.race_type === 'trail' ? predictRaceSeconds({
    raceType: draft.race_type,
    distanceKm: parseFormNumber(draft.distance_km),
    elevationGainM: parseMeters(draft.elevation_gain_m),
    declaredLevel: draft.experience_level,
    profile,
    runs,
  }) : null), [draft.race_type, draft.distance_km, draft.elevation_gain_m, draft.experience_level, profile, runs]);

  // «Sugere-me um tempo»: a previsão das corridas dele para esta distância, aos 30 segundos; null sem corridas.
  const [goalSuggested, setGoalSuggested] = useState(null);
  useEffect(() => { setGoalSuggested(null); }, [editingEventId]); // outra prova: a sugestão era da anterior
  const [moreOpen, setMoreOpen] = useState(false);
  const suggestedGoal = useMemo(() => {
    const km = parseFormNumber(draft.distance_km);
    if (!(km > 0) || raceDistanceProblem(km)) return null;
    const up = draft.race_type === 'trail' ? parseMeters(draft.elevation_gain_m) : null;
    const secs = racePredictionSeconds({
      date: draft.date || null, distance_km: km, race_type: draft.race_type,
      elevation_gain_m: Number.isFinite(up) ? up : null, experience_level: draft.experience_level || undefined,
    }, runs, profile);
    return secs ? formatDuration(Math.round(secs / 30) * 30) : null;
  }, [draft.distance_km, draft.date, draft.race_type, draft.elevation_gain_m, draft.experience_level, runs, profile]);

  const experienceLevelStale = useMemo(() => {
    if (!draft.experience_level || !experienceLevelCategoryKey) return false;
    const currentKey = raceLevelCategoryKey(draft.race_type, parseFormNumber(draft.distance_km), parseMeters(draft.elevation_gain_m));
    return !!currentKey && currentKey !== experienceLevelCategoryKey;
  }, [editingEventId, draft.experience_level, draft.race_type, draft.distance_km, draft.elevation_gain_m, experienceLevelCategoryKey]);

  /* #113/#114 (2026-11-06): o volume até à prova numa leitura neutra (utils/raceVolumeText.js), no
     lugar de «Volume de treino insuficiente» — que parecia acusar o atleta de falhar o plano. */
  const volumeOutlook = useMemo(() => outlookForRace({
    race: { date: draft.date, distance_km: parseFormNumber(draft.distance_km), experience_level: draft.experience_level || null },
    profile, runs, coachPlans, coachPlanItems, todayISO: todayIso,
  }), [draft.date, draft.distance_km, draft.experience_level, profile, runs, coachPlans, coachPlanItems, todayIso]);
  const volumeLine = volumeReadingText(volumeOutlook);
  const volumeNote = volumeReadingNote(volumeOutlook);
  const otherFlags = viability.flags.filter((f) => f !== 'volume_insuficiente' && f !== 'tempo_insuficiente');
  // As semanas que faltam, as que costuma levar e o que fazer (13.ª crítica, P2); junto da data, que é o que o muda.
  const prepShort = viability.flags.includes('tempo_insuficiente') && draft.date >= todayIso
    ? `${viability.weeksToRace > 1 ? `Faltam ${viability.weeksToRace} semanas` : viability.weeksToRace === 1 ? 'Falta 1 semana' : 'Falta menos de uma semana'}, e para esta distância e o teu nível a preparação costuma levar ${viability.totalWeeks}. Podes marcá-la na mesma, com um objetivo mais folgado, ou escolher uma prova mais à frente.`
    : null;
  // Sem nada de concreto a dizer, o bloco da Carol não aparece (11.ª crítica; aprovado pelo Rui).
  const carolPrepText = [volumeLine, volumeNote].filter(Boolean).join(' ');
  const carolPrepShown = !!(carolPrepText || otherFlags.length);

  const FLAG_LABELS = {
    ultra_para_iniciante: 'Ultra desaconselhado para iniciante',
  };  // Trava a navegação para fora da app enquanto houver alterações por
  // gravar no formulário — mesmo mecanismo usado em Perfil.jsx.
  useEffect(() => {
    if (!isFormOpen || !isDirty || detailsLocked) { setNavGuard(null); return; }
    setNavGuard((intendedTab) => {
      setLeavePrompt({ target: intendedTab });
      return false;
    });
    return () => setNavGuard(null);
  }, [isFormOpen, isDirty, detailsLocked, setNavGuard]);

  // Fechar/recarregar o separador do browser também avisa.
  useEffect(() => {
    if (!isFormOpen || !isDirty || detailsLocked) return;
    const handler = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [isFormOpen, isDirty, detailsLocked]);

  // Carrega a prova existente para o formulário, ou limpa se for nova — a
  // não ser que haja um rascunho por gravar guardado localmente (ver
  // formDraftPersistence.js), caso em que o restaura por cima do valor
  // "canónico". Só verifica o rascunho guardado UMA VEZ por sessão de
  // edição/criação (restoredForKeyRef): este efeito volta a correr sempre
  // que `raceEvents` muda por qualquer razão, e reaplicar o mesmo
  // instantâneo guardado a cada vez seria inofensivo mas inútil.
  useEffect(() => {
    // Foi este ecrã que acabou de escrever no store (status, web_info)? Então
    // não há nada a recarregar: o handler já atualizou no rascunho o único
    // campo que mudou. Repor aqui o registo canónico inteiro apagava as
    // edições por gravar da página "Detalhes" e limpava o isDirty — era o que
    // acontecia ao marcar a prova como concluída a partir do Hub embutido.
    // Uma alteração vinda de FORA (outra sessão, outro ecrã) continua a
    // recarregar normalmente, que é o comportamento que se quer.
    /* Só se o rascunho ainda for desta prova (revisão de master): trocar de prova logo a seguir a uma escrita deste
       ecrã deixava o formulário da primeira, e o guardar ia para a segunda com os dados da primeira. */
    if (localRaceEventsWriteRef.current === raceEvents && (draftIdRef.current ?? null) === (editingEventId ?? null)) return;
    const alreadyRestored = restoredForKeyRef.current === draftStorageKey;
    // A data do rascunho não é um campo da prova: dentro dele, reabrir voltava a guardá-lo com a de hoje.
    const { savedAt, nivelChave, ...stored } = (alreadyRestored ? null : restorePersistedFormDraft(draftStorageKey)) || {};
    const persisted = Object.keys(stored).length ? stored : null;
    /* A categoria a que o nível respondeu vai no rascunho (revisão do bloco B, dados e registos, 7): sem ela,
       depois de recarregar o «Nível por confirmar» desaparecia numa prova a editar, e numa nova nunca chegava. */
    const nivelDoRascunho = persisted && nivelChave !== undefined ? nivelChave : undefined;
    restoredForKeyRef.current = draftStorageKey;

    if (editingEventId) {
      const ev = raceEvents.find(e => e.id === editingEventId);
      if (ev) {
        const canonical = {
          date: ev.date || todayISO(),
          // A BD devolve 'HH:MM:SS'; o input só fala 'HH:MM' (ver startTime.js).
          start_time: startTimeInputValue(ev.start_time),
          location: ev.location || '',
          name: ev.name || '',
          race_type: ev.race_type || 'estrada',
          // Com vírgula, como se escreve (17.ª crítica, P2: a meia aparecia «21.0975»).
          distance_km: ev.distance_km?.toString().replace('.', ',') || '',
          // Ao metro: «850.125» lia-se como 850 mil, com o ponto dos milhares.
          elevation_gain_m: ev.elevation_gain_m ? String(Math.round(Number(ev.elevation_gain_m))) : (ev.elevation_gain_m?.toString() || ''),
          experience_level: ev.experience_level || '',
          race_priority: ev.race_priority || 'a',
          target_time: normalizeTargetTimeValue(ev.target_time),
          target_pace: ev.target_pace_seconds_per_km ? formatPace(ev.target_pace_seconds_per_km) : '',
          website: ev.website || '',
          web_info: ev.web_info || null,
          course_profile: readCourseProfile(ev),
          notes: ev.notes || '',
          // Não é um campo do formulário — nunca editável — mas o
          // RaceHubView embutido (aba "Treino e evolução", abaixo, `race=
          // {draft}`) e a viabilidade em tempo real (useMemo `viability`)
          // precisam dele para saber quando a prova foi de facto registada
          // e detetar um macrociclo comprimido. Omiti-lo aqui fazia
          // `computeEffectivePrepStart` tratar TODA prova em edição como
          // "sem created_at" — nunca comprimida, mesmo quando era — e essa
          // é a única forma de ver o Hub de uma prova já gravada nesta app
          // (bug relatado 2026-08-30, ainda visível depois da correção
          // original por esta via).
          created_at: ev.created_at || null,
          /* Também não são campos do formulário, pela mesma razão: o hub
             embutido precisa deles para saber se a prova já foi registada
             (id → runs.race_id), se está concluída, e o que há para mostrar
             na galeria de memórias (specs/prova-concluida.md §4). O payload
             de gravação é explícito (ver handleSaveForm), por isso nada
             disto vai parar a um UPDATE por engano. */
          id: ev.id,
          status: ev.status || null,
          diploma_path: ev.diploma_path || null,
          medal_path: ev.medal_path || null,
          photo_paths: ev.photo_paths || [],
          // O balanço da Carol (race_events.coach_balance) — o hub lê-o do
          // rascunho, por isso tem de vir no canónico.
          coach_balance: ev.coach_balance || null,
          coach_balance_at: ev.coach_balance_at || null,
          // A jornada do Troféu que esta prova representa (isCupRound): não
          // é um campo do formulário e não entra no payload.
          cup_round_id: ev.cup_round_id || null,
        };
        // Prova concluída: os detalhes estão trancados (detailsLocked), por
        // isso um rascunho por gravar já não tem onde ir — descarta-se, em
        // vez de ficar invisível a marcar a prova como "suja" para sempre
        // (revisão pré-deploy 2026-09-13).
        const locked = ev.status === 'concluida';
        /* Uma lista nova com edições por guardar desta mesma prova (21.ª crítica, n.º 3): repunha o canónico inteiro
           e as edições perdiam-se sem aviso. Muda só o que não se edita aqui; os campos do formulário e o isDirty
           ficam. Concluída, os detalhes trancam-se e o caminho é o de sempre. */
        if (alreadyRestored && isDirtyRef.current && !locked && draftIdRef.current === ev.id) {
          const naoEditaveis = Object.fromEntries(CAMPOS_FORA_DO_FORMULARIO.map((k) => [k, canonical[k]]));
          setDraft(prev => (prev?.id === ev.id ? { ...prev, ...naoEditaveis } : prev));
          return;
        }
        if (locked && persisted) clearPersistedFormDraft(draftStorageKey);
        /* O rascunho reposto traz só os campos do formulário (revisão de master): os que não se editam aqui (a
           informação do site, o percurso, as memórias, o estado…) vêm do servidor. O rascunho antigo punha por cima
           um web_info null que entretanto tinha chegado, e guardar apagava-o. */
        const doRascunho = persisted && !locked
          ? Object.fromEntries(Object.entries(persisted).filter(([k]) => !CAMPOS_FORA_DO_FORMULARIO.includes(k)))
          : null;
        const reposto = doRascunho ? { ...canonical, ...doRascunho } : canonical;
        setDraft(reposto);
        // A prova já gravada tem o nível "respondido" para a categoria com
        // que foi criada — trata-o como confirmado à partida. Só passa a
        // "por reconfirmar" (experienceLevelStale) se o próprio atleta
        // mudar tipo/distância/D+ nesta sessão de edição.
        setExperienceLevelCategoryKey(nivelDoRascunho !== undefined && !locked ? nivelDoRascunho : (
          ev.experience_level
            ? raceLevelCategoryKey(ev.race_type, parseFormNumber(ev.distance_km), parseMeters(ev.elevation_gain_m))
            : null
        ));
        setResumed(persisted && !locked ? { savedAt } : null);
        setIsDirty(!!persisted && !locked);
        /* Uma prova gravada com tempo: é o tempo que manda (19.ª crítica, P1). A null, mudar a distância (à
           mão ou com «Usar os valores do GPX») deixava o ritmo antigo, e guardava-se 47:00 a 4:42 em 15 km. */
        lastEditedTargetRef.current = parseDurationToSeconds(reposto.target_time) ? 'time' : null;
        setActivePage('hub');
      }
    } else {
      // Uma prova nova não depende das gravadas: a lista a chegar depois esvaziava o que já estava no formulário.
      if (alreadyRestored) return;
      const prefill = racePrefillRef.current ? (({ notice: _notice, ...campos }) => campos)(racePrefillRef.current) : null;
      const base = prefill ? { ...EMPTY_DRAFT, ...prefill, target_time: normalizeTargetTimeValue(prefill.target_time) } : EMPTY_DRAFT;
      /* A prioridade por omissão (17.ª crítica, P2): «Principal» só quando ainda não há outra prova
         principal por vir nem um plano aceite a preparar outra; senão «Secundária», e o aviso «Vai
         chocar com o plano» não aparece por uma escolha que o atleta não fez. */
      const hoje = todayISO();
      // Só as provas por fazer (revisão da 17.ª): uma cancelada ou já concluída não é «outra principal».
      const jaHaPrincipal = (raceEvents || []).some((r) => r?.race_priority === 'a' && (r.status ?? 'agendada') === 'agendada' && String(r.date || '') >= hoje)
        || (coachPlans || []).some((p) => p?.status === 'aceite' && p.race_id && String(p.period_end || '').slice(0, 10) >= hoje);
      const partida = !prefill?.race_priority && jaHaPrincipal ? { ...base, race_priority: 'b' } : base;
      // O arranque não traz o ritmo: sem ele, guardar dizia que não lia o objetivo que está à vista.
      const km = parseFormNumber(partida.distance_km);
      const secs = parseDurationToSeconds(partida.target_time);
      if (prefill && !partida.target_pace && km > 0 && secs) partida.target_pace = formatPace(Math.round(secs / km));
      // O que o atleta escreveu foi o tempo: mudar a distância refaz o ritmo.
      if (prefill && secs) lastEditedTargetRef.current ??= 'time';
      setDraft(persisted ? { ...partida, ...persisted } : partida);
      setResumed(persisted ? { savedAt } : null);
      setExperienceLevelCategoryKey(nivelDoRascunho ?? null);
      // Vindo do arranque há mesmo alterações por gravar — o aviso de saída
      // vale tanto para elas como para as escritas à mão.
      setIsDirty(!!persisted || !!prefill);
      setActivePage('details');
    }
  }, [editingEventId, raceEvents, draftStorageKey]);

  // Grava o rascunho (com debounce) enquanto houver alterações por gravar
  // — sobrevive a um recarregamento da página (ver formDraftPersistence.js).
  // Com a confirmação à vista o registo está gravado: o rascunho já foi
  // apagado e não volta a guardar-se (revisão pré-deploy de 6e92d67).
  usePersistedFormDraft(draftStorageKey, useMemo(() => ({ ...draft, nivelChave: experienceLevelCategoryKey }), [draft, experienceLevelCategoryKey]), { isDirty: isDirty && !detailsLocked && !confirmation });

  /* O nível escolhido antes da distância (dados e registos, 7): a categoria a que responde fica fixa quando a
     distância existe (e o D+, num trail), ao acabar de a escrever; antes ficava sem categoria e mudar a distância
     depois nunca pedia para o confirmar. Enquanto escreve não: de 21 para 21,1 passava por «2». */
  useEffect(() => {
    if (writingDims || !draft.experience_level || experienceLevelCategoryKey) return;
    const k = raceLevelCategoryKey(draft.race_type, parseFormNumber(draft.distance_km), parseMeters(draft.elevation_gain_m));
    if (k) setExperienceLevelCategoryKey(k);
  }, [writingDims, draft.experience_level, draft.race_type, draft.distance_km, draft.elevation_gain_m, experienceLevelCategoryKey]);

  /* `navigating`: sai para outro separador (o separador tocado, «Sair sem guardar» ou «Guardar e sair» com
     destino). Aí o regresso ao hub não se repõe (revisão do bloco B, A): o «voltar» abria o hub antigo por
     cima do separador novo, e no separador das provas ficava no hub em vez da lista. */
  const handleCloseForm = ({ navigating = false } = {}) => {
    // Funil único por onde passa toda a saída "intencional" desta sessão
    // de edição/criação (gravar, descartar, eliminar) — limpa o rascunho
    // persistido, senão a próxima vez que se cria/edita esta mesma prova
    // vinha com texto de uma sessão já terminada.
    clearPersistedFormDraft(draftStorageKey);
    /* O regresso ao hub de onde se abriu («Marcar a próxima prova», 20.ª crítica, P2): setEditingRaceId
       apagava-o, e o ✕ ia para a lista em vez de voltar ao hub. */
    const regresso = navigating ? null : useAppStore.getState().runRegistrationReturn;
    useAppStore.getState().setEditingRaceId(null);
    if (regresso) useAppStore.setState({ runRegistrationReturn: regresso });
    if (onClose) onClose(navigating ? { navigating: true } : undefined);
    rescueFocusSoon(); // o botão que tinha o foco saiu com o formulário (12.ª crítica, P2)
  };

  // Bug #54 (2026-10-05, Android/Chrome, "provas"): gravar uma prova NOVA
  // mostrava "Prova guardada" mas o atleta continuava a ver o formulário, e
  // "Cancelar" deixava a prova gravada. A causa: este ecrã NÃO remonta ao ir
  // de "Nova Prova" para o hub da prova gravada (editingRaceId passa de null
  // a id com a mesma instância), e o carrossel nativo ficava com o scrollLeft
  // na página dos Detalhes — activePage voltava a 'hub' mas o ecrã não. Aqui
  // leva-se o carrossel à primeira página sempre que uma prova passa a estar
  // aberta (null → id). Só nessa transição: a mexer no resto não se salta
  // de página.
  const prevEditingEventIdRef = useRef(editingEventId);
  useEffect(() => {
    const antes = prevEditingEventIdRef.current;
    prevEditingEventIdRef.current = editingEventId;
    if (!antes && editingEventId) {
      // Direto no elemento (não via scrollTo do hook): esse dispara um "tick"
      // háptico quando o destino já é o índice activo, e aqui não houve swipe.
      const t = setTimeout(() => {
        const el = scrollRef.current;
        if (el && el.scrollLeft !== 0) el.scrollTo({ left: 0, behavior: 'instant' });
      }, 0);
      return () => clearTimeout(t);
    }
  }, [editingEventId]);

  useEffect(() => {
    if (activeTab !== initialTab && isFormOpen) {
      handleCloseForm({ navigating: true });
    }
  }, [activeTab, initialTab, isFormOpen]);

  // Escrita no store vinda deste ecrã: regista o array em
  // localRaceEventsWriteRef antes de o entregar, para o efeito de
  // carregamento a distinguir de uma alteração externa (ver lá o porquê).
  const writeRaceEventsLocally = (next) => {
    localRaceEventsWriteRef.current = next;
    setRaceEvents(next);
  };
  /* A lista de agora, não a do desenho (21.ª crítica, n.º 4): uma resposta que chegava depois de outra escrita
     repunha a lista antiga por cima, e a prova acabada de mudar voltava atrás. */
  const provasAgora = () => useAppStore.getState().raceEvents || [];

  // Memórias guardadas na persiana do Hub embutido (e o balanço da Carol,
  // pelo mesmo caminho): a mesma escrita local do
  // "Marcar como concluída", pelo mesmo motivo — o efeito de carregamento
  // repunha o registo canónico e apagava as edições por gravar dos
  // "Detalhes" (revisão pré-deploy 2026-09-13). Só os caminhos entram no
  // rascunho, sem o sujar; é daqui que a galeria e a próxima abertura da
  // persiana leem o que ficou guardado.
  const handleMemoriesSaved = (patch) => {
    const id = editingEventId;
    if (!id || !patch) return;
    writeRaceEventsLocally(provasAgora().map(e => (e.id === id ? { ...e, ...patch } : e)));
    // Só no rascunho da mesma prova: entretanto pode ter-se aberto outra.
    setDraft(prev => (prev?.id === id ? { ...prev, ...patch } : prev));
  };

  // "Marcar como concluída" a partir do Hub embutido (RaceHubView) — a mesma
  // escrita que o toggle do cartão da agenda (Calendar.handleToggleRaceStatus),
  // só no sentido agendada → concluída, e já confirmada lá. Grava logo, sem
  // passar pelo "Guardar prova": é um estado, não uma edição do rascunho —
  // por isso toca no draft sem o sujar (setDraft direto, não updateDraft).
  const handleMarkCompleted = async (ev) => {
    const id = ev?.id || editingEventId;
    if (!id) return;
    const previous = provasAgora();
    writeRaceEventsLocally(previous.map(e => e.id === id ? { ...e, status: 'concluida' } : e));
    // Só o campo que mudou: o efeito de carregamento não repõe o canónico
    // nesta escrita, por isso é este setDraft que mantém o Hub coerente —
    // e é por isso também que o resto do rascunho (e o isDirty) sobrevive.
    setDraft(prev => (prev?.id === id ? { ...prev, status: 'concluida' } : prev));
    try {
      const { error } = await sameAccount(supabase.from('race_events').update({ status: 'concluida' }).eq('id', id));
      if (error) throw error;
      /* Com «Anular», como no Calendário (19.ª crítica): volta ao estado de antes, se ninguém a mudou. */
      const antes = previous.find(e => e.id === id)?.status || 'agendada';
      showUndoToast(showToast, 'Prova marcada como concluída.', async () => {
        const agora = (useAppStore.getState().raceEvents || []).find(e => e.id === id);
        if (agora && agora.status !== 'concluida') return 'A prova já tinha mudado: ficou como está.';
        const { error: e2 } = await sameAccount(supabase.from('race_events').update({ status: antes }).eq('id', id));
        if (e2) return false;
        const lista = useAppStore.getState().raceEvents || [];
        writeRaceEventsLocally(lista.map(e => (e.id === id ? { ...e, status: antes } : e)));
        setDraft(prev => (prev?.id === id ? { ...prev, status: antes } : prev));
        return true;
      }, { haptic: 'success' });
    } catch (err) {
      console.error(err);
      // Só o estado desta prova volta atrás: o resto da lista pode ter mudado entretanto.
      const antes = previous.find(e => e.id === id)?.status || 'agendada';
      writeRaceEventsLocally(provasAgora().map(e => (e.id === id ? { ...e, status: antes } : e)));
      setDraft(prev => (prev?.id === id ? { ...prev, status: antes } : prev));
      showToast('Não consegui marcar a prova como concluída.', 'error');
    }
  };

  useEffect(() => { setSaveError(null); }, [draft]);
  const updateDraft = (key, val) => {
    setIsDirty(true);
    setDraft(prev => ({ ...prev, [key]: val }));
  };

  /* O percurso (GPX), no Hub e nos Detalhes. A editar uma prova gravada, carregar e remover gravam
     logo — como o «Obter do site»: setDraft direto, sem sujar o rascunho. Numa prova nova fica no
     rascunho até «Guardar prova». O ficheiro nunca sobe (utils/courseProfileUpload.js). */
  const [courseBusy, setCourseBusy] = useState(false);
  const [courseError, setCourseError] = useState(null);
  const courseRef = useRef(null);
  courseRef.current = draft.course_profile || null;
  const persistCourse = async (nextProfile) => {
    if (!editingEventId) {
      updateDraft('course_profile', nextProfile);
      return true;
    }
    const id = editingEventId;
    const res = await sameAccount(saveCourseProfile({ raceId: id, userId: profile?.id, profile: nextProfile }));
    if (!res.ok) { setCourseError(res.message); return false; }
    // A lista de agora, não a do render (revisão 2 da 19.ª, médio 3): o «Anular» 8 s depois repunha a de
    // quando se tocou em «Remover», e uma prova concluída entretanto perdia o estado no ecrã.
    writeRaceEventsLocally(provasAgora().map(e => (e.id === id ? { ...e, ...res.patch } : e)));
    setDraft(prev => (prev?.id === id ? { ...prev, course_profile: nextProfile } : prev));
    return true;
  };
  const handleCourseFile = async (file) => {
    setCourseBusy(true);
    setCourseError(null);
    try {
      const next = await courseProfileFromFile(file);
      if (await persistCourse(next)) showToast('Percurso carregado.', 'success');
    } catch (err) {
      setCourseError(err?.message || COURSE_BUILD_ERRORS.poucos_pontos);
    } finally {
      setCourseBusy(false);
    }
  };
  /* Tirar o percurso (19.ª crítica, P2): sem confirmação nem «Anular», e o foco caía no body. Agora com
     «Anular», que o põe outra vez, e o foco no botão de juntar um percurso, que fica no lugar dele. */
  const handleCourseRemove = async (e) => {
    const antes = draft.course_profile;
    // O painel tocado (há um no hub e outro nos Detalhes): o foco fica nele.
    const caixa = e?.currentTarget?.closest?.('[data-testid="course-profile"]')?.parentElement || document;
    setCourseBusy(true);
    setCourseError(null);
    try {
      if (await persistCourse(null)) {
        /* O «Anular» devolve o resultado (revisão 2 da 19.ª, médio 3): sem ele, anulava e dizia «Não
           consegui anular». Um GPX novo carregado entretanto não se substitui pelo antigo. */
        // O botão diz «Eliminar» na prova gravada e «Remover» na por gravar (revisão de 055df76e): o aviso também.
        showUndoToast(showToast, editingEventId ? 'Percurso eliminado.' : 'Percurso removido.', () => (courseRef.current ? true : persistCourse(antes)));
        setTimeout(() => caixa.querySelector('[data-testid="course-gpx-load"]')?.focus(), 0);
      }
    } finally {
      setCourseBusy(false);
    }
  };
  // «Usar os valores do GPX»: o botão sai e o foco ia para o body; vai para a distância.
  const applyCourseAndFocus = (s) => {
    handleCourseApply(s);
    setTimeout(() => document.getElementById('ra-distancia')?.focus(), 0);
  };
  // A sugestão do GPX (distância, D+) só entra quando o atleta a aceita — e pelo caminho dos
  // campos, para o ritmo/tempo e o nível acompanharem como se a escrevesse à mão.
  const handleCourseApply = (s) => {
    if (s?.distance_km != null) updateDistance(String(s.distance_km).replace('.', ','));
    if (s?.elevation_gain_m != null) updateElevation(String(s.elevation_gain_m));
  };
  const courseSuggest = { distance: !isCupRound && !detailsLocked, elevation: draft.race_type === 'trail' && !detailsLocked };
  const coursePanelProps = {
    profile: draft.course_profile,
    race: raceForHub,
    onFile: handleCourseFile,
    onRemove: handleCourseRemove,
    busy: courseBusy,
    error: courseError,
    suggest: courseSuggest,
  };

  // Numa jornada do Troféu, "Principal" mostra primeiro o custo (specs/
  // trofeu.md §4.3, CupPromoteDialog.jsx); só o "Promover" dele o põe aqui.
  const promoverJornada = useCupPromoteGuard(isCupRound ? draft : null, () => updateDraft('race_priority', 'a'));

  // Tipo, distância e (em trail) D+ são os três antecessores da pergunta
  // "qual o teu nível para esta prova" (ver specs/nivel-por-prova.md,
  // "Invalidação do nível declarado"). Quando um deles muda de categoria
  // DEPOIS de o atleta já ter respondido, a resposta deixou de valer para a
  // pergunta atual.
  //
  // Nunca limpa, nem a criar (20.ª crítica, P2): numa prova nova limpava em
  // silêncio, a cada tecla — de 21 para 21,1 km passava por «2» e o «Médio»
  // sumia. Agora, como a editar, NUNCA limpa — apagar uma resposta já gravada
  // seria destrutivo. Em vez disso fica "por reconfirmar"
  // (experienceLevelStale, derivado no render a partir de
  // experienceLevelCategoryKey) até o próprio atleta voltar a escolher um
  // nível.
  //
  // Categoria "desconhecida" (ex.: trail sem D+ preenchido, de um lado ou
  // do outro) nunca invalida por si só — não há evidência de mismatch,
  // só falta de dado; não vale a pena apagar uma resposta por isso.
  const applyExperienceLevelInvalidation = (_prev, next) => next;

  // Escolha do nível — pelo <select> ou pelo botão "Usar nível" de
  // RaceLevelSuggestion, é sempre a mesma coisa: fixa o valor e confirma a
  // categoria ATUAL como a que este nível responde, desligando o aviso de
  // reconfirmação (experienceLevelStale) se estivesse ligado.
  const handleChooseExperienceLevel = (level) => {
    updateDraft('experience_level', level);
    setExperienceLevelCategoryKey(
      level
        ? raceLevelCategoryKey(draft.race_type, parseFormNumber(draft.distance_km), parseMeters(draft.elevation_gain_m))
        : null
    );
  };

  // "Obter do site" — a editar uma prova já gravada, usa o modo
  // race_event_id da função (persiste de imediato em race_events.web_info,
  // tal como o mesmo botão em RaceCard); a criar uma prova nova, ainda sem
  // id, usa o modo por website (a função lê e devolve sem gravar) e o
  // resultado fica só no rascunho até "Guardar" — ver payload em
  // handleSaveForm, que é o que o persiste nesse caso.
  const handleFetchWebInfo = async () => {
    if (!draft.website?.trim()) return;
    setFetchingWebInfo(true);
    const id = editingEventId;
    try {
      const body = editingEventId
        ? { race_event_id: editingEventId }
        : {
            website: draft.website.trim(),
            name: draft.name?.trim() || undefined,
            race_type: draft.race_type || undefined,
            distance_km: parseFloat((draft.distance_km || '').toString().replace(',', '.')) || undefined,
            location: draft.location?.trim() || undefined,
            experience_level: draft.experience_level || undefined,
            elevation_gain_m: draft.race_type === 'trail'
              ? (parseFloat((draft.elevation_gain_m || '').toString().replace(',', '.')) || undefined)
              : undefined,
          };
      const res = await sameAccount(invokeEdgeFunctionWithTimeout('enrich-race-event', { body }, 90000));
      const { data, error } = res;
      if (error) {
        // A frase do servidor; num timeout ou falha de rede, a da ligação — não culpa o site
        // (utils/enrichErrorText.js).
        showToast(enrichErrorText(res), 'error');
        return;
      }
      if (data?.race_event) {
        writeRaceEventsLocally(provasAgora().map(e => e.id === id ? data.race_event : e));
        // Direto, não updateDraft: já está gravado no servidor, não é uma
        // alteração pendente que "Guardar" precise de submeter. E só este
        // campo: o efeito de carregamento ignora esta escrita (é nossa), por
        // isso o que estiver por gravar em "Detalhes" fica intacto.
        setDraft(prev => (prev?.id === id ? { ...prev, web_info: data.race_event.web_info } : prev));
        showToast('Informação da prova atualizada.', 'success', { haptic: 'success' });
      } else if (data?.web_info) {
        updateDraft('web_info', data.web_info);
        showToast('Informação da prova obtida. Falta guardares a prova.', 'success');
      } else if (data?.message) {
        showToast(data.message, 'error');
      }
    } catch (err) {
      console.error('Erro a obter informação da prova:', err);
      showToast('Não consegui obter informação deste site.', 'error');
    } finally {
      setFetchingWebInfo(false);
    }
  };

  // Trocar o piso limpa o D+ quando deixa de fazer sentido (Estrada não tem
  // esse campo) — a BD reforça isto com um check constraint.
  const updateTerrain = (key) => {
    setIsDirty(true);
    setDraft(prev => applyExperienceLevelInvalidation(
      prev,
      { ...prev, race_type: key, elevation_gain_m: key === 'trail' ? prev.elevation_gain_m : '' },
    ));
  };

  // D+ só existe em trail (ver updateTerrain acima) — muda de banda D+/km
  // e pode invalidar o nível autodeclarado, tal como tipo e distância.
  const updateElevation = (val) => {
    setIsDirty(true);
    setDraft(prev => applyExperienceLevelInvalidation(prev, { ...prev, elevation_gain_m: val }));
  };

  // Mudar a distância recalcula o campo (tempo ou ritmo) que não foi o
  // último a ser escrito à mão, para os dois continuarem coerentes.
  const updateDistance = (km) => {
    setIsDirty(true);
    setDraft(prev => {
      const next = { ...prev, distance_km: km };
      const dist = parseFloat((km || '').toString().replace(',', '.'));
      if (dist > 0) {
        if (lastEditedTargetRef.current === 'pace') {
          const paceSecs = parsePaceToSeconds(prev.target_pace);
          if (paceSecs) next.target_time = formatDuration(Math.round(paceSecs * dist));
        } else if (lastEditedTargetRef.current === 'time') {
          const timeSecs = parseDurationToSeconds(prev.target_time);
          if (timeSecs) next.target_pace = formatPace(Math.round(timeSecs / dist));
        }
      }
      return applyExperienceLevelInvalidation(prev, next);
    });
  };

  // Sugerido e por mexer, o tempo acompanha a prova: outra distância, outro tipo ou outra subida pedem outro tempo
  // (revisão de 5502beaf: ficava o da distância antiga, com a frase a dizer que era o desta).
  useEffect(() => {
    if (!goalSuggested || !suggestedGoal || suggestedGoal === goalSuggested || draft.target_time !== goalSuggested) return;
    handleTargetTimeChange(suggestedGoal);
    setGoalSuggested(suggestedGoal);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestedGoal, goalSuggested, draft.target_time]);

  const handleTargetTimeChange = (val) => {
    lastEditedTargetRef.current = 'time';
    setIsDirty(true);
    setDraft(prev => {
      const next = { ...prev, target_time: val };
      const dist = parseFloat((prev.distance_km || '').toString().replace(',', '.'));
      const secs = parseDurationToSeconds(val);
      if (dist > 0 && secs) next.target_pace = formatPace(Math.round(secs / dist));
      else if (!val.trim()) next.target_pace = '';
      return next;
    });
  };

  // Se o atleta escrever só dígitos ("50"), interpretamos como minutos e
  // reformatamos para mm:ss ao sair do campo — evita bloquear o preenchimento
  // rápido sem deixar o valor gravado sem separador (bug-013).
  const normalizeTargetTimeOnBlur = () => {
    setDraft(prev => ({ ...prev, target_time: normalizeTargetTimeValue(prev.target_time) }));
  };

  const handleTargetPaceChange = (val) => {
    setGoalSuggested(null);
    lastEditedTargetRef.current = 'pace';
    setIsDirty(true);
    setDraft(prev => {
      const next = { ...prev, target_pace: val };
      const dist = parseFloat((prev.distance_km || '').toString().replace(',', '.'));
      const paceSecs = parsePaceToSeconds(val);
      if (dist > 0 && paceSecs) next.target_time = formatDuration(Math.round(paceSecs * dist));
      else if (!val.trim()) next.target_time = '';
      return next;
    });
  };

  const allErrors = raceFormErrors(draft, { isCupRound, v2, saved: editingEventId ? (raceEvents || []).find(e => e.id === editingEventId) : null });
  const failedKeys = () => Object.keys(FIELD_IDS).filter((k) => fieldError(k));
  const fieldError = (key) => (failedFields.includes(key) ? allErrors[key] : null);
  const chosenDistance = COMMON_DISTANCES.find((o) => Math.abs(o.km - parseFormNumber(draft.distance_km)) < 0.01) || null;
  const goalEmpty = isMissing(draft, 'goal');
  const goalExample = (() => {
    const km = parseFormNumber(draft.distance_km);
    if (!(km > 0) || raceDistanceProblem(km)) return null;
    const pace = draft.race_type === 'trail' ? 480 : 390;
    return `Não sabes ao certo? A ${formatPace(pace)} /km, um ritmo calmo, esta prova leva ${formatDuration(Math.round((pace * km) / 60) * 60)}.`;
  })();
  // A hora, o site, o percurso e as notas; a prioridade tem sempre um valor e não conta.
  const moreFilled = [draft.start_time, draft.website?.trim(), draft.course_profile, draft.notes?.trim()].filter(Boolean).length;
  // Ao sair do campo, só o que foi escrito e não serve; o que falta diz-se ao guardar (a regra dos registos).
  const leaveField = (key) => (e) => {
    if (!String(e?.target?.value ?? '').trim()) return;
    setFailedFields((prev) => (prev.includes(key) ? prev : [...prev, key]));
  };
  const firstFailed = saveTried ? Object.keys(FIELD_IDS).find((k) => fieldError(k)) : null;
  // `extra`: a descrição que o campo já tem quando está bem.
  const errorProps = (key, extra) => ({
    onBlur: leaveField(key),
    'aria-invalid': fieldError(key) ? true : undefined,
    'aria-describedby': [fieldError(key) && `ra-erro-${key}`, extra].filter(Boolean).join(' ') || undefined,
  });
  const errorText = (key) => fieldError(key) && (
    <p id={`ra-erro-${key}`} data-testid={`ra-erro-${key}`} className="text-[13px] mt-1.5" style={{ color: 'var(--danger)' }}>{fieldError(key)}</p>
  );

  // Devolve true/false para quem chama (o aviso de saída) saber se pode
  // prosseguir para o destino pendente.
  const handleSaveForm = async () => {
    const falhas = Object.keys(FIELD_IDS).filter((k) => allErrors[k]);
    setFailedFields(falhas);
    setSaveTried(true);
    if (falhas.length) {
      // Os campos estão nos Detalhes, e o aviso de saída tapava-os.
      setLeavePrompt(null);
      if (editingEventId && activePage !== 'details') { setActivePage('details'); scrollTo(PAGE_KEYS.indexOf('details')); }
      if (falhas.includes('website')) setMoreOpen(true);
      // Ao centro: o campo ficava por trás da barra fixa, e nada parecia acontecer (11.ª crítica, P1).
      focusMissingField(FIELD_IDS[falhas[0]]);
      return false;
    }

    const distanceKm = parseFormNumber(draft.distance_km);
    const targetTimeSecs = parseDurationToSeconds(draft.target_time);
    const targetPaceSecs = parsePaceToSeconds(draft.target_pace);
    const semObjetivoNaJornada = isCupRound && !draft.target_time?.trim() && !draft.target_pace?.trim();
    const elevationGainM = draft.race_type === 'trail' ? parseMeters(draft.elevation_gain_m) : null;

    setIsSubmitting(true);
    setSaveError(null);

    // Payload explícito em vez de espalhar o draft: este tem campos só de UI
    // (target_pace) e, na edição, o registo inteiro vindo da BD (id, user_id,
    // created_at). Enviar chaves que não são colunas faz o PostgREST rejeitar.
    const payload = {
      date: draft.date,
      // Opcional: sem hora escrita vai null, não '' — a coluna é `time` e o
      // Postgres não aceita a cadeia vazia.
      start_time: normalizeStartTime(draft.start_time),
      race_type: draft.race_type,
      name: draft.name.trim(),
      location: draft.location.trim(),
      distance_km: distanceKm,
      elevation_gain_m: elevationGainM,
      experience_level: draft.experience_level,
      race_priority: draft.race_priority,
      target_time: draft.target_time.trim(),
      target_time_seconds: targetTimeSecs,
      target_pace_seconds_per_km: targetPaceSecs,
      website: draft.website?.trim() || null,
      notes: draft.notes?.trim() || null,
    };
    /* A informação do site só vai ao criar (revisão de master): é a única forma de chegar à BD numa prova nova, que
       pede o site em modo rascunho, sem id. Numa edição, «Obter do site» já a grava logo (handleFetchWebInfo), e
       reenviá-la não era inofensivo: um rascunho antigo mandava web_info null e apagava a que tinha chegado. */
    if (!editingEventId) payload.web_info = draft.web_info || null;
    /* O percurso do GPX vai no insert de uma prova nova (numa edição já foi gravado ao carregar).
       Só com percurso: sem a coluna (migration por aplicar), uma prova sem GPX grava na mesma. */
    if (!editingEventId && draft.course_profile) {
      payload.course_profile = draft.course_profile;
      payload.course_profile_at = new Date().toISOString();
    }
    if (isCupRound) {
      // Dados do organizador: não se enviam (ver isCupRound).
      delete payload.date;
      delete payload.distance_km;
      delete payload.location;
      payload.experience_level = draft.experience_level || null;
      if (semObjetivoNaJornada) {
        payload.target_time = null;
        payload.target_time_seconds = null;
        payload.target_pace_seconds_per_km = null;
      }
    }

    let createdRaceId = null;
    try {
      if (editingEventId) {
        const { error } = await sameAccount(supabase
          .from('race_events')
          .update(payload)
          .eq('id', editingEventId));
        if (error) throw error;
        setRaceEvents(provasAgora().map(e => e.id === editingEventId ? { ...e, ...payload } : e));
      } else {
        // O mesmo id em todas as tentativas deste formulário (vai no rascunho): repetir não duplica.
        const newId = draft.new_id || newClientRequestId();
        if (!draft.new_id) setDraft((d) => ({ ...d, new_id: newId }));
        const insertObj = {
          ...payload,
          id: newId,
          user_id: profile?.id,
          status: 'agendada',
        };
        let { data, error } = await sameAccount(supabase
          .from('race_events')
          .insert(insertObj)
          .select()
          .single());
        // A tentativa anterior chegou ao servidor e só a resposta se perdeu: a prova já lá está, com
        // este id. Fica com o que está agora no formulário, que pode ter mudado entretanto.
        if (error?.code === '23505') {
          ({ data, error } = await sameAccount(supabase
            .from('race_events')
            .update(payload)
            .eq('id', newId)
            .select()
            .single()));
        }
        if (error) throw error;
        if (data) {
          createdRaceId = data.id;
          setRaceEvents([...provasAgora().filter(e => e.id !== data.id), data]);
          // Site preenchido, mas o atleta não pediu "Obter informação" antes
          // de gravar (web_info continua null) — pede-o agora, em segundo
          // plano, em vez de obrigar a voltar a esta prova só para lembrar
          // de o fazer. Já persiste sozinho (race_event_id), tal como o
          // botão manual para uma prova existente; não bloqueia o fecho do
          // formulário nem a navegação para o Calendário, que já aconteceram
          // a seguir a este bloco — pode demorar até 90s.
          if (data.website?.trim() && !data.web_info) {
            sameAccount(invokeEdgeFunctionWithTimeout('enrich-race-event', { body: { race_event_id: data.id } }, 90000))
              .then(({ data: enrichData }) => {
                if (enrichData?.race_event) {
                  const current = useAppStore.getState().raceEvents;
                  useAppStore.getState().setRaceEvents(
                    current.map(e => (e.id === data.id ? enrichData.race_event : e))
                  );
                }
              })
              .catch((err) => console.error('Erro a obter informação da prova (automático):', err));
          }
        }
      }
      // Gravada: nada fica por guardar (o separador que se toca com «Prova guardada» à vista não pergunta), e o
      // objetivo gravado deixa de ser uma sugestão que muda com a distância.
      setIsDirty(false);
      setGoalSuggested(null);
      /* "Gravar e sair" a caminho de outro separador: o destino já foi
         escolhido pelo atleta e saveAndLeave leva-o lá já a seguir — um
         check de 900 ms pelo meio só atrasava (e este ecrã desmontava com
         ele, deixando o rascunho por limpar). Nesse caso fecha-se direto. */
      if (leavePrompt?.target) {
        handleCloseForm({ navigating: true });
        return true;
      }
      /* «Guardar e sair» pelo «Voltar» ou pelo ✕ (20.ª crítica, P2): guardava e ficava no hub, com o foco
         fora de «Prova guardada». Sai, como «Sair sem guardar», e diz que ficou guardada. */
      if (leavePrompt) {
        setLeavePrompt(null);
        handleCloseForm();
        showToast('Prova guardada', { haptic: 'success' });
        return true;
      }
      // Gravada: o rascunho apaga-se JÁ, não só ao dispensar a confirmação
      // (revisão pré-deploy de 5ce5f31). E o prefill do arranque também sai:
      // o efeito de carregamento volta a correr (setRaceEvents) e repunha o
      // rascunho a partir dele.
      racePrefillRef.current = null;
      clearPersistedFormDraft(draftStorageKey);
      setConfirmation({ label: 'Prova guardada', done: () => {
      // A confirmação sai do estado: numa prova nova, setEditingRaceId (mais
      // abaixo) mantém ESTE ecrã montado, já no hub — sem isto, "Prova
      // guardada" ficava presa por cima, sem se poder dispensar (revisão
      // pré-deploy de 79c0bf9; já acontecia em produção).
      setConfirmation(null);
      /* Editada a partir do hub (18.ª crítica, P2): volta ao hub dela, não à lista. */
      if (editingEventId && !leavePrompt?.target) {
        clearPersistedFormDraft(draftStorageKey);
        setActivePage('hub');
        scrollToRef.current?.(0);
        rescueFocusSoon();
        return;
      }
      handleCloseForm();
      // Gravar uma prova NOVA aterra no HUB dessa prova (pedido do
      // utilizador): acabada de criar, o que o atleta quer é a página dela
      // — a preparação, o objetivo, o que falta —, não o mês inteiro do
      // Calendário com a prova a ser mais um ponto no dia. Editar uma já
      // gravada continua a voltar para onde se estava, tal como
      // cancelar/fechar sem gravar (handleCloseForm, acima, já revela o
      // activeTab original intacto — ver initialTab). setNavGuard(null)
      // primeiro, tal como discardAndLeave: o próprio navGuard deste
      // formulário ainda está registado neste render e bloquearia a
      // navegação como se fosse o atleta a tentar sair com alterações por
      // gravar.
      // !leavePrompt?.target: se isto veio de "Gravar e sair" a caminho de
      // outro separador (navGuard intercetado), saveAndLeave já vai repor
      // esse destino a seguir — por isso este ramo nem chega a correr.
      if (!editingEventId) {
        setNavGuard(null);
        if (createdRaceId) {
          // setEditingRaceId NÃO remonta este ecrã (mesma instância, sem
          // key): o efeito do bug #54 (2026-10-05) leva o carrossel à
          // primeira página — o hub — quando editingRaceId passa de null a id.
          useAppStore.getState().setEditingRaceId(createdRaceId);
          rescueFocusSoon();
        } else {
          // Sem id devolvido pelo insert não há hub para abrir; o
          // Calendário no dia da prova continua a ser o destino honesto.
          useAppStore.getState().setPendingCalendarDate(draft.date);
          useAppStore.getState().setActiveTab('calendario');
        }
      }
      } });
      return true;
    } catch (err) {
      console.error('Error saving race event:', err);
      setSaveError(tableSaveFailureText(err, 'a prova não ficou guardada'));
      setLeavePrompt(null); // o aviso de saída tapava a barra
      refocusIfLost('ra-guardar');
      return false;
    } finally {
      setIsSubmitting(false);
    }
  };

  /* «Eliminar prova» (RaceRemoveDialog, o mesmo da agenda): o botão diz sempre o que apaga — a
     prova (regra do Rui, 2026-11-15). Refazer só o tempo faz-se em «Editar o registo» →
     «Eliminar registo». Uma prova nova ainda sem id não tem o que apagar: "Cancelar"/fechar já
     descarta o rascunho. */
  const editingRace = editingEventId ? (raceEvents || []).find(e => e.id === editingEventId) : null;
  const handleRaceDeleted = () => {
    setNavGuard(null);
    handleCloseForm();
  };

  // Botão "Cancelar" do formulário — só interrompe com o aviso se houver
  // alterações por gravar; sem navegação pendente nenhuma (target: null).
  const attemptCloseForm = () => {
    // Com os detalhes trancados não há edição por gravar que valha o aviso.
    if (isDirty && !detailsLocked) { setLeavePrompt({ target: null }); return; }
    handleCloseForm();
  };

  const discardAndLeave = () => {
    const pending = leavePrompt;
    handleCloseForm({ navigating: !!pending?.target });
    setLeavePrompt(null);
    setNavGuard(null);
    if (pending?.target) useAppStore.getState().setActiveTab(pending.target);
  };

  const saveAndLeave = async () => {
    const pending = leavePrompt;
    const saved = await handleSaveForm();
    if (!saved) return; // mantém o aviso aberto para o utilizador decidir
    setLeavePrompt(null);
    if (pending?.target) useAppStore.getState().setActiveTab(pending.target);
  };

  const leaveErrors = Object.keys(FIELD_IDS).filter((k) => allErrors[k]);
  const leaveModal = (
    <UnsavedChangesModal
      isOpen={!!leavePrompt}
      isSaving={isSubmitting}
      onSaveAndLeave={saveAndLeave}
      onDiscardAndLeave={discardAndLeave}
      onCancel={() => setLeavePrompt(null)}
      title="Tens alterações por guardar"
      message="Se saíres agora, as alterações que fizeste nesta prova não ficam guardadas."
      /* Com um campo por corrigir, gravar não ia dar: sem «Guardar e sair», diz-se o que falta (16.ª
         crítica, P2, como nos registos). */
      missing={fieldsSummary(leaveErrors.map((k) => ({ name: FIELD_NAMES[k], missing: isMissing(draft, k) })), { evenOne: true })}
    />
  );

  if (!isFormOpen) return null;

  /* O hub de uma prova já gravada é um ecrã como os outros (pedido
     2026-09-27): cabeçalho com "voltar" e o título, e o conteúdo direto na
     página, como "O plano" (PlanoScreen). Era um cartão com "Editar Prova" e
     um X no canto, com o hub encaixado lá dentro — lia-se como um modal por
     cima da app. A página "Detalhes da prova" continua num cartão, porque é
     um formulário. Uma prova NOVA fica como os outros registos (cartão com
     "Nova Prova" e o X): ainda não tem hub. */
  const isHubScreen = !!editingEventId;
  /* "Guardar prova" só quando há o que guardar à vista: nos detalhes, ou em
     qualquer página com alterações por gravar. Sobre o hub, que é só de
     leitura, uma barra de gravar apagada era o resto de formulário que ainda
     fazia do ecrã um modal. Uma prova nova tem-na sempre, como os outros
     registos. */
  const showSaveBar = !detailsLocked && (!isHubScreen || activePage === 'details' || isDirty);

  // Prova concluída: só há o hub; prova nova: só há os Detalhes (9.ª crítica, P2: o «Treino e
  // Evolução» de uma prova por gravar era um hub vazio). Um subnav com uma página não faz sentido.
  const subnav = isHubScreen && !detailsLocked && (v2 ? (
    <SegmentedV2
      items={PAGE_TABS}
      label="Páginas da prova"
      tabs={{ idPrefix: PROVA_TABS }}
      activeIndex={activePageIndex >= 0 ? activePageIndex : 0}
      onChange={(i, item) => {
        setActivePage(item.key);
        scrollTo(i);
      }}
    />
  ) : (
    <SubNav
      items={PAGE_TABS}
      tabs={{ idPrefix: PROVA_TABS }}
      label="Páginas da prova"
      activeIndex={activePageIndex >= 0 ? activePageIndex : 0}
      onChange={(i, item) => {
        setActivePage(item.key);
        scrollTo(i);
      }}
    />
  ));

  /* Só no Design v2: sem alterações, o motivo do botão desativado é para o leitor de ecrã. O que falta
     preencher não desativa o botão: diz-se junto de cada campo, ao guardar. */
  const semAlteracoes = isHubScreen && !isDirty;
  const raceSaveHint = v2 && !isSubmitting && semAlteracoes ? 'Sem alterações para guardar' : null;
  // O mesmo botão dos outros registos, na cor da prova.
  const raceSaveButton = (
    <div className="v2-runreg-go">
      <SaveRecordButton
        id="ra-guardar"
        label="Guardar prova"
        onClick={handleSaveForm}
        busy={isSubmitting}
        disabled={semAlteracoes}
        retry={!!saveError}
        note={false}
        aria-describedby={raceSaveHint ? 'race-save-hint' : undefined}
      />
    </div>
  );

  return (
    // --focus-ring: anel de teclado na cor do contexto (handoff, "Fidelity").
    // A prova é dourada; paddingBottom abre espaço para a ActionBar fixa.
    <div
      className="w-full max-w-lg mx-auto fade-in"
      data-testid={isHubScreen ? 'race-hub-screen' : undefined}
      style={{ '--focus-ring': 'var(--mod-prova)', paddingBottom: showSaveBar ? ACTION_BAR_SCROLL_PAD : undefined }}
    >
      {leaveModal}
      {confirmation && <RecordConfirmation label={confirmation.label} onDone={confirmation.done} />}
      {/* A folha da análise ao guardar (regra 2): a corrida da prova acaba aqui, no hub, como no Calendário. */}
      {isHubScreen && <CreatedRecordModal />}
      <RaceRemoveDialog
        isOpen={showDeleteConfirm && !!editingRace}
        race={editingRace}
        onClose={() => setShowDeleteConfirm(false)}
        onDeleted={handleRaceDeleted}
      />

      <div className="space-y-4">
        {/* Prova nova: cabeçalho + campos no MESMO cartão, como nos outros
            registos (Avaliação/Refeição/Corrida/Treino) — antes era um cartão
            module-card-contrast só para o título, separado do cartão dos
            campos, o que dava dois vidros foscos empilhados em vez de um só
            ecrã coeso. O hub é um ecrã sem cartão à volta (ver isHubScreen). */}
        <div
          className={isHubScreen ? 'flex flex-col gap-3' : (v2 ? 'space-y-4 fade-in v2-details-screen' : 'space-y-4 fade-in module-card-contrast')}
          style={isHubScreen || v2 ? undefined : PROVA_CARD_BG}
        >
          {isHubScreen && v2 ? (
            // A moldura comum (lote 6, r32 §2): o voltar e o nome da prova como h1, por cima dos
            // separadores do hub; o RaceHubV2 deixa de repetir o nome (framed).
            <ScreenTitleV2 title={draft.name?.trim() || (raceEvents || []).find((r) => r.id === editingEventId)?.name || 'Prova'} onBack={attemptCloseForm} testId="race-hub-title" />
          ) : isHubScreen ? (
            <div className="flex items-center gap-2.5" style={{ minHeight: 44 }}>
              <button
                type="button"
                aria-label="Voltar"
                onClick={attemptCloseForm}
                className="v2-act is-icon"
                style={{ marginLeft: -10 }}
              >
                <ChevronLeft size={20} />
              </button>
              <h2 className="min-w-0 truncate text-[16px] font-black" style={{ color: 'var(--text-1)', letterSpacing: '-.02em' }}>
                Hub da prova
              </h2>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="v2-regsh-icon"><CalendarPlus className="w-5 h-5" style={{ color: 'var(--mod-prova)' }} aria-hidden="true" /></span>
                <h1 className={v2 ? 'v2-regsh-title min-w-0' : 'm-0 text-lg font-bold text-[var(--text-1)]'}>Marcar prova</h1>
              </div>
              <button
                onClick={attemptCloseForm}
                type="button"
                className="v2-regsh-close"
                title="Fechar"
                aria-label="Fechar"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
          )}

          <DraftResumedNote resumed={resumed} onRestart={onRestart ? () => onRestart(draftStorageKey) : null} />
          {prefillNotice && !editingEventId && (
            <p role="status" className="text-[13px] font-semibold mb-3" style={{ color: 'var(--warn)' }} data-testid="race-prefill-notice">{prefillNotice}</p>
          )}

          {subnav}

          {/* Páginas lado a lado no carrossel deslizável */}
          <div
            ref={scrollRef}
            onScroll={handleScroll}
            onTouchMove={handleTouchMove}
            className="tab-swipe-carousel"
          >
            {/* ─── PÁGINA 1: TREINO E EVOLUÇÃO (AAA) ────────────────────────────── */}
            {/* As páginas escondidas fora do Tab (6.ª crítica, P2: o Tab chegava a «Eliminar prova»). */}
            {isHubScreen && (
            <div ref={(el) => { pageRefs.current[0] = el; }} className="tab-swipe-page space-y-4" {...(detailsLocked ? {} : tabPanelProps(PROVA_TABS, 'hub', activePage !== 'details'))}>
              {/* O hub já conta com o que se mudou nos Detalhes (14.ª crítica, P3): diz-se que está por guardar. */}
              {editingEventId && isDirty && (
                <p className="v2-sub" role="status" data-testid="race-hub-unsaved">Isto já conta com as alterações dos Detalhes, que estão por guardar.</p>
              )}
              <RaceHubView
                race={raceForHub}
                framed={isHubScreen && v2}
                runs={runs}
                profile={profile}
                meals={meals}
                bodyAssessments={bodyAssessments}
                gymSessions={gymSessions}
                onFetchWebInfo={handleFetchWebInfo}
                fetchingWebInfo={fetchingWebInfo}
                course={{
                  ...coursePanelProps,
                  // No Hub a sugestão só se diz: os campos mudam-se nos Detalhes.
                  suggestionHint: detailsLocked ? null : 'Para usar estes valores, abre «Detalhes da prova».',
                }}
                onMarkCompleted={editingEventId ? handleMarkCompleted : undefined}
                onMemoriesSaved={editingEventId ? handleMemoriesSaved : undefined}
                calendarRaceId={editingEventId && !isDirty ? editingEventId : undefined}
                onGoToEdit={detailsLocked ? undefined : () => {
                  setActivePage('details');
                  scrollTo(1);
                }}
              />

              {/* O hub reorganizado (2026-11-22): sai o «Editar Detalhes» duplicado (os Detalhes ficam
                  no separador) e o «Eliminar prova» passa a ação discreta — nos Detalhes, ou aqui numa
                  prova concluída, que não tem essa página. */}
              {editingEventId && detailsLocked && (
                <div className={v2 ? 'v2-details-remove-row v2-hub-remove-row' : 'flex justify-center pt-2 pb-6'}>
                  <button
                    type="button"
                    data-testid="race-remove-button"
                    onClick={() => setShowDeleteConfirm(true)}
                    disabled={isSubmitting}
                    className={v2 ? 'v2-btn is-danger-quiet v2-details-remove' : 'inline-flex items-center gap-1.5 text-[12.5px] font-bold disabled:opacity-50'}
                    style={v2 ? undefined : { minHeight: 'var(--tap)', color: 'var(--danger)', background: 'none', border: 'none', padding: '0 4px' }}
                  >
                    <Trash2 size={13} /> Eliminar prova
                  </button>
                </div>
              )}
            </div>
            )}

            {/* ─── PÁGINA 2: DETALHES DA PROVA (não existe com a prova concluída) ──
                No hub, o formulário vive num cartão (DetailsFrame): é a única
                página que é um formulário. Na prova nova o cartão já é o ecrã
                inteiro, e a página fica sem moldura própria. */}
            {!detailsLocked && (
            <div ref={(el) => { pageRefs.current[1] = el; }} className="tab-swipe-page" {...(isHubScreen ? tabPanelProps(PROVA_TABS, 'details', activePage === 'details') : {})}>
            <DetailsFrame card={isHubScreen} v2={v2}>
              {/* Os mesmos passos numerados dos outros registos (13.ª crítica, P2): primeiro o que é obrigatório, e o
                  resto em «Mais dados», fechado. */}
              <RegistrationSection step={1} title="Quando e onde" done={!allErrors.date && !allErrors.location}>
                <div className="min-w-0">
                  <label htmlFor="ra-data" className="text-[11px] text-[var(--text-3)] mb-1 block">Data</label>
                  <FieldInput id="ra-data"
                    type="date"
                    value={draft.date}
                    readOnly={isCupRound}
                    {...errorProps('date', isCupRound ? 'ra-jornada-organizador' : undefined)}
                    onChange={e => { if (!isCupRound) updateDraft('date', e.target.value) }}
                    className={isCupRound ? 'opacity-70' : ''}
                  />
                  {errorText('date')}
                  {v2 && !editingEventId && draft.date && draft.date < todayISO() && fieldError('date') && !recordDateProblem(draft.date) && (
                    <button type="button" className="v2-link" style={{ margin: 0, padding: 0 }} data-testid="ra-registar-corrida"
                      onClick={() => { setNavGuard(null); useAppStore.getState().openRegistrationV2('run', draft.date); }}>
                      Registar corrida
                    </button>
                  )}
                </div>
              {isCupRound && (
                <p id="ra-jornada-organizador" data-testid="ra-jornada-organizador" className="text-[11px] text-[var(--text-3)] -mt-2">
                  {cupOn ? 'Jornada do Troféu: a data, a distância e o local são dados do organizador. Mudam no ecrã do Troféu quando ele os muda.' : 'A data, a distância e o local são dados do organizador.'}
                </p>
              )}

              <div className="min-w-0">
                <label htmlFor="ra-local" className="text-[11px] text-[var(--text-3)] mb-1 block">Local</label>
                <FieldInput id="ra-local"
                  type="text"
                  maxLength={120}
                  placeholder="ex.: Lisboa"
                  value={draft.location}
                  readOnly={isCupRound}
                  {...errorProps('location', isCupRound ? 'ra-jornada-organizador' : undefined)}
                  onChange={e => { if (!isCupRound) updateDraft('location', e.target.value) }}
                  className={isCupRound ? 'opacity-70' : ''}
                />
                {errorText('location')}
              </div>

                {prepShort && (
                  <div data-testid="ra-prep-curta">
                    <Warning tone="warn" title="Tempo insuficiente para a preparação" icon={<AlertTriangle size={12} />}>{prepShort}</Warning>
                  </div>
                )}
              </RegistrationSection>

              <RegistrationSection step={2} title="Que prova é" done={!allErrors.name && !allErrors.distance && !allErrors.elevation}>
                <div className="min-w-0">
                  <label htmlFor="ra-nome-da-prova" className="text-[11px] text-[var(--text-3)] mb-1 block">Nome da prova</label>
                  <FieldInput id="ra-nome-da-prova"
                    {...errorProps('name')}
                    type="text"
                    maxLength={120}
                    placeholder="ex.: Meia Maratona de Lisboa"
                    value={draft.name}
                    onChange={e => { updateDraft('name', e.target.value) }}
                  />
                  {errorText('name')}
                </div>
                <div className="min-w-0">
                  <label htmlFor="ra-tipo" className="text-[11px] text-[var(--text-3)] mb-1 block">Tipo</label>
                  <FieldSelect id="ra-tipo"
                    value={draft.race_type}
                    onChange={e => { updateTerrain(e.target.value) }}
                  >
                    {RACE_TERRAIN_TYPES.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
                  </FieldSelect>
                </div>
              {/* Distância · D+ (só em Trail) */}
              <div className={`grid gap-2 ${draft.race_type === 'trail' ? 'grid-cols-2' : 'grid-cols-1'}`}>
                <div className="min-w-0">
                  <label htmlFor="ra-distancia" className="text-[11px] text-[var(--text-3)] mb-1 block">Distância (km)</label>
                  {/* 2026-09-26 (Fase 0 do Troféu): era um <select> só com
                      RACE_DISTANCE_OPTIONS — uma prova de 3,3 km, 7,4 km ou
                      uma milha (1,609 km) não tinha como ser registada.
                      Passa a número livre; a lista fixa fica como atalhos
                      (datalist + pílulas), não como as únicas escolhas.
                      step="any" (revisão da Fase 0): com step="0.001" o
                      atalho da meia (21.0975) ficava :invalid e as setas
                      arredondavam-no. As pílulas têm 44px de altura mínima,
                      a área de toque que a UI pede. */}
                  <FieldInput id="ra-distancia"
                    onFocus={dimsFocus.onFocus}
                    type="text"
                    inputMode="decimal"
                    list="ra-distancia-atalhos"
                    placeholder="ex.: 10"
                    value={draft.distance_km}
                    readOnly={isCupRound}
                    {...errorProps('distance', isCupRound ? 'ra-jornada-organizador' : undefined)}
                    onBlur={(e) => { dimsFocus.onBlur(); errorProps('distance').onBlur(e); }}
                    onChange={e => { if (!isCupRound) updateDistance(e.target.value) }}
                    className={isCupRound ? 'opacity-70' : ''}
                  />
                  {errorText('distance')}
                  <datalist id="ra-distancia-atalhos">
                    {RACE_DISTANCE_OPTIONS.map(opt => (
                      <option key={opt.km} value={String(opt.km).replace('.', ',')}>{opt.label}</option>
                    ))}
                  </datalist>
                  {!isCupRound && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label="Atalhos da distância">
                    {/* As cinco mais comuns e «Outra» (13.ª crítica, P2): eram doze. A que corresponde ao campo aparece marcada. */}
                    {COMMON_DISTANCES.map(opt => (
                      <button
                        key={opt.km}
                        type="button"
                        aria-pressed={chosenDistance === opt}
                        onClick={() => { updateDistance(String(opt.km).replace('.', ',')) }}
                        className={v2 ? 'v2-details-chip' : V1_CHIP}
                      >
                        {opt.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      aria-pressed={!chosenDistance && parseFormNumber(draft.distance_km) > 0}
                      onClick={() => {
                        if (chosenDistance) updateDistance('');
                        document.getElementById('ra-distancia')?.focus();
                      }}
                      className={v2 ? 'v2-details-chip' : V1_CHIP}
                    >
                      Outra
                    </button>
                  </div>
                  )}
                </div>
                {draft.race_type === 'trail' && (
                  <div className="min-w-0">
                    <label htmlFor="ra-d-desnivel-m" className="text-[11px] text-[var(--text-3)] mb-1 block">Subida total (m)</label>
                    <FieldInput id="ra-d-desnivel-m"
                      {...errorProps('elevation')}
                      onFocus={dimsFocus.onFocus}
                      onBlur={(e) => { dimsFocus.onBlur(); errorProps('elevation').onBlur(e); }}
                      type="text"
                      inputMode="numeric"
                      placeholder="ex.: 1200"
                      value={draft.elevation_gain_m}
                      onChange={e => { updateElevation(e.target.value) }}
                    />
                    {errorText('elevation')}
                  </div>
                )}
              </div>

              </RegistrationSection>

              <RegistrationSection step={3} title="O teu nível" done={!!draft.experience_level && !(experienceLevelStale && !writingDims)}>
              <ExperienceLevelHelp
                label="O teu nível para esta prova"
                variant="dark"
                context="prova"
                raceType={draft.race_type}
                distanceKm={parseFormNumber(draft.distance_km)}
                elevationGainM={parseMeters(draft.elevation_gain_m)}
                predictedSeconds={trailPredictedSeconds}
                fieldId="ra-nivel-para-esta-prova"
              >
                <FieldSelect
                  id="ra-nivel-para-esta-prova"
                  {...errorProps('level')}
                  value={draft.experience_level}
                  onChange={e => handleChooseExperienceLevel(e.target.value)}
                >
                  <option value="">Escolhe...</option>
                  {EXPERIENCE_LEVELS.map(l => <option key={l.key} value={l.key}>{l.label}</option>)}
                </FieldSelect>
                {errorText('level')}
                <p className="text-[11px] text-[var(--text-3)] mt-1">
                  {draft.experience_level
                    ? experienceLevelDescription(draft.experience_level)
                    : 'Pode ser diferente do teu nível geral no Perfil, ex.: avançado em estrada, iniciante nesta primeira prova de trail.'}
                </p>
                {/* Era âmbar dentro do ecrã da prova (que é todo âmbar):
                    um aviso passa a coral, no bloco Warning. */}
                {experienceLevelStale && !writingDims && (
                  <Warning
                    title="Nível por confirmar"
                    icon={<AlertTriangle size={12} />}
                    className="mt-1.5"
                  >
                    Mudaste o tipo, a distância ou a subida desde que escolheste este nível. Confirma se ainda se aplica.
                  </Warning>
                )}
                {/* Nível medido a partir do histórico de treino — proposta,
                    nunca substituição (Bloco 8, specs/nivel-por-prova.md). */}
                <RaceLevelSuggestion
                  raceType={draft.race_type}
                  distanceKm={parseFormNumber(draft.distance_km)}
                  elevationGainM={parseMeters(draft.elevation_gain_m)}
                  declaredLevel={draft.experience_level}
                  profile={profile}
                  runs={runs}
                  todayISO={todayIso}
                  onUseLevel={handleChooseExperienceLevel}
                />
              </ExperienceLevelHelp>
              </RegistrationSection>

              <RegistrationSection step={4} title="O teu objetivo" optional={isCupRound} done={!goalEmpty && !allErrors.goal && !allErrors.pace}>
              {/* Objetivo de tempo total · Objetivo de pace */}
              <div className="grid grid-cols-2 gap-2">
                <div className="min-w-0">
                  <label htmlFor="ra-objetivo-tempo-total" className="text-[11px] text-[var(--text-3)] mb-1 block">Objetivo tempo total</label>
                  <DurationInput id="ra-objetivo-tempo-total"
                    {...errorProps('goal')}
                    placeholder="ex.: 1:45:00"
                    value={draft.target_time}
                    onChange={(val) => { setGoalSuggested(null); handleTargetTimeChange(val); }}
                    onBlur={(e) => { normalizeTargetTimeOnBlur(); leaveField('goal')(e); }}
                  />
                  {errorText('goal')}
                </div>
                <div className="min-w-0">
                  <label htmlFor="ra-objetivo-pace" className="text-[11px] text-[var(--text-3)] mb-1 block">{v2 ? 'Ritmo objetivo' : 'Objetivo pace'}</label>
                  <FieldInput id="ra-objetivo-pace"
                    {...errorProps('pace')}
                    type="text"
                    maxLength={20}
                    placeholder="ex.: 5:20 /km"
                    value={draft.target_pace}
                    onChange={e => { handleTargetPaceChange(e.target.value) }}
                  />
                  {errorText('pace')}
                </div>
              </div>
              {fieldError('goal') && allErrors.goalSuggestion && (
                <button type="button" className="v2-act is-race" onClick={() => { setGoalSuggested(null); handleTargetTimeChange(allErrors.goalSuggestion); }}>
                  Usar {allErrors.goalSuggestion}
                </button>
              )}
              <p className="text-[11px] text-[var(--text-3)] -mt-1.5" data-testid="ra-objetivo-ajuda">
                {isCupRound ? 'Opcional. Preenche um dos dois: o outro é calculado a partir da distância.' : 'É obrigatório um dos dois: o outro é calculado a partir da distância.'}
              </p>
              {/* Quem não sabe que tempo pôr (13.ª crítica, P2): o cálculo das corridas dele, ou um exemplo de ritmo. */}
              {goalEmpty && (suggestedGoal ? (
                <button type="button" className="v2-btn is-quiet is-sm is-auto self-start" data-testid="ra-sugerir-tempo"
                  onClick={() => { handleTargetTimeChange(suggestedGoal); setGoalSuggested(suggestedGoal); focusMissingField('ra-objetivo-tempo-total'); }}>
                  Sugere-me um tempo
                </button>
              ) : goalExample && (
                <p className="text-[11px] text-[var(--text-3)]" data-testid="ra-objetivo-exemplo">{goalExample}</p>
              ))}
              {goalSuggested && suggestedGoal === goalSuggested && draft.target_time === goalSuggested && (
                <p role="status" className="text-[11px] text-[var(--text-3)]" data-testid="ra-tempo-sugerido">
                  {goalSuggested} é o que as tuas corridas recentes indicam para esta distância. Muda-o se quiseres.
                </p>
              )}
              </RegistrationSection>

                {/* Marcar esta prova como principal a meio de um plano que
                    prepara outra é uma escolha legítima — mas com um custo
                    (dois polimentos incompatíveis, ver
                    specs/plano-vinculado-a-prova.md). Aqui só se avisa: não
                    bloqueia nem muda nada. Quem trata do assunto é a Carol,
                    depois de gravado, para a decisão ser conversada e não
                    imposta por um formulário. */}
                {planConflictWarning && (
                  // A prioridade está em «Mais dados», que vem fechado: o aviso leva lá.
                  <Warning tone="warn" title="Vai chocar com o plano" className="mt-2"
                    actions={<WarningAction data-testid="ra-mudar-prioridade" onClick={() => { setMoreOpen(true); focusMissingField('ra-prioridade-desta-prova'); }}>Mudar a prioridade</WarningAction>}>
                    O plano em curso prepara {planConflictWarning}. Duas provas principais no
                    mesmo bloco pedem dois polimentos incompatíveis: depois de guardares, quero falar
                    contigo sobre isto.
                  </Warning>
                )}

              <details className="v2-runreg-more" data-testid="ra-mais-dados" open={moreOpen} onToggle={(e) => setMoreOpen(e.currentTarget.open)}>
                <summary>
                  <span>
                    Mais dados (hora de partida, prioridade, site, percurso, notas)
                    {moreFilled > 0 && <span className="v2-runreg-more-n">{` · ${moreFilled} ${moreFilled === 1 ? 'preenchido' : 'preenchidos'}`}</span>}
                  </span>
                </summary>
                <div className="v2-runreg-more-in">
                <div className="min-w-0">
                  <label htmlFor="ra-hora-de-partida" className="text-[11px] text-[var(--text-3)] mb-1 block">Hora de partida (opcional)</label>
                  <FieldInput id="ra-hora-de-partida"
                    type="time"
                    value={draft.start_time}
                    onChange={e => { updateDraft('start_time', e.target.value) }}
                  />
                </div>
              <div>
                <label htmlFor="ra-prioridade-desta-prova" className="text-[11px] text-[var(--text-3)] mb-1 block">Prioridade desta prova</label>
                <FieldSelect id="ra-prioridade-desta-prova"
                  value={draft.race_priority}
                  onChange={e => { if (promoverJornada.intercept(e.target.value, draft.race_priority)) return; updateDraft('race_priority', e.target.value) }}
                >
                  {RACE_PRIORITIES.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
                </FieldSelect>
                <p className="text-[11px] text-[var(--text-3)] mt-1">
                  {racePriorityDescription(draft.race_priority)}
                </p>
                {promoverJornada.dialog}
              </div>

              {/* Site da prova (opcional) */}
              <div>
                <label htmlFor="ra-site-da-prova-opcional" className="text-[11px] text-[var(--text-3)] mb-1 block">Site da prova (opcional)</label>
                <FieldInput id="ra-site-da-prova-opcional"
                  type="url"
                  maxLength={200}
                  placeholder="https://..."
                  value={draft.website}
                  onChange={e => { updateDraft('website', e.target.value) }}
                  {...errorProps('website')}
                />
                {errorText('website')}
              </div>

              {/* Percurso (GPX, opcional) */}
              <div>
                <span className="text-[11px] text-[var(--text-3)] mb-1 block">Percurso (opcional)</span>
                <CourseProfilePanel {...coursePanelProps} onApplySuggestion={applyCourseAndFocus} showMap={false} />
              </div>

              {/* Notas (opcional) */}
              <div>
                <label htmlFor="ra-notas-opcional" className="text-[11px] text-[var(--text-3)] mb-1 block">Notas (opcional)</label>
                <FieldTextarea id="ra-notas-opcional"
                  rows={2}
                  maxLength={300}
                  placeholder="Logística, nutrição planeada..."
                  value={draft.notes}
                  onChange={e => { updateDraft('notes', e.target.value) }}
                  className="resize-none"
                />
              </div>
                </div>
              </details>

              {v2 && carolPrepShown && draft.distance_km && draft.date && new Date(draft.date) >= new Date(todayIso) && (
                <div className="v2-details-carol">
                  {carolPrepText && <CarolLineV2
                    text={carolPrepText}
                    id="race-details-carol-text"
                    open={carolDetailsOpen}
                    onToggle={() => setCarolDetailsOpen((o) => !o)}
                    testId="race-details-carol-line"
                  />}
                  {/* Os avisos não se escondem atrás do «Ler mais»: ficam à vista, por baixo da linha. */}
                  {otherFlags.map(flag => (
                    <p key={flag} className="v2-details-flag" data-testid="race-details-flag">
                      <AlertTriangle size={14} aria-hidden="true" />
                      {FLAG_LABELS[flag] || flag}
                    </p>
                  ))}
                </div>
              )}
              {!v2 && carolPrepShown && draft.distance_km && draft.date && new Date(draft.date) >= new Date(todayIso) && (
                <div className="p-2.5 rounded-xl bg-[var(--surface-soft)] border border-[var(--border-faint)] flex flex-col gap-1.5 mt-1">
                  <span className="text-[11px] font-bold text-[var(--text-3)] uppercase tracking-wider flex items-center gap-1.5">
                    Avaliação da Carol
                  </span>
                  {volumeLine && (
                    <p className="text-[11px] font-medium text-[var(--text-2)]" data-testid="volume-outlook-line">
                      {volumeLine}
                      {volumeNote && <span className="block text-[var(--text-3)]" data-testid="volume-outlook-note">{volumeNote}</span>}
                    </p>
                  )}
                  {otherFlags.map(flag => (
                    <p key={flag} className="text-[11px] font-medium flex items-center gap-1.5" style={{ color: 'var(--color-warn)' }}>
                      <AlertTriangle size={12} />
                      {FLAG_LABELS[flag] || flag}
                    </p>
                  ))}
                </div>
              )}

              {/* Menos uma coluna do que antes: "Guardar prova" subiu para a
                  ActionBar fixa, aqui só ficam as ações secundárias. */}
              <div className="pt-1 pb-6 space-y-1">
                {/* A criar fecha-se pelo X, como nos outros registos. */}
                {editingEventId && (
                  <Button
                    variant="light"
                    onClick={attemptCloseForm}
                    type="button"
                    className="w-full text-xs"
                  >
                    Cancelar
                  </Button>
                )}
                {editingEventId && (
                  <div className={v2 ? 'v2-details-remove-row' : 'flex justify-center'}>
                  <button
                    type="button"
                    data-testid="race-remove-button"
                    onClick={() => setShowDeleteConfirm(true)}
                    disabled={isSubmitting}
                    className={v2 ? 'v2-btn is-danger-quiet v2-details-remove' : 'inline-flex items-center gap-1.5 text-[12.5px] font-bold disabled:opacity-50'}
                    style={v2 ? undefined : { minHeight: 'var(--tap)', color: 'var(--danger)', background: 'none', border: 'none', padding: '0 4px' }}
                  >
                    <Trash2 size={13} /> Eliminar prova
                  </button>
                  </div>
                )}
              </div>
            </DetailsFrame>
            </div>
            )}
          </div>
        </div>
      </div>

      {/* Barra de ação fixa (ponto 2 do handoff): "Guardar prova" era o
          terceiro botão de uma fila no fim de cada uma das duas páginas do
          carrossel — duas cópias da mesma ação, ambas abaixo da dobra. Agora
          é uma só, fixa — e, no hub, só quando há o que guardar à vista
          (showSaveBar). */}
      {showSaveBar && (
      <ActionBar>
        {/* Só há o que guardar quando algo mudou (isDirty): a barra também
            está por cima do Hub, que é só de leitura, e um "Guardar prova"
            aceso sem alterações convidava a gravar o nada (relatado
            2026-09-12). Novo registo: escrever o nome já suja o rascunho. */}
        {v2 ? (
          <div className="w-full flex flex-col gap-1">
            <SaveErrorLine className="mb-1.5" message={firstFailed ? allErrors[firstFailed] : saveError} quiet={!!firstFailed}
              summary={firstFailed ? fieldsSummary(failedKeys().map((k) => ({ name: FIELD_NAMES[k], missing: isMissing(draft, k) }))) : null} />
            {raceSaveButton}
            {raceSaveHint && <p id="race-save-hint" data-testid="race-save-hint" className="sr-only">{raceSaveHint}</p>}
          </div>
        ) : <div className="w-full"><SaveErrorLine className="mb-1.5" message={saveError} />{raceSaveButton}</div>}
      </ActionBar>
      )}
    </div>
  );
}

// «Começar de novo» apaga o rascunho e reabre «Marcar prova» em branco, como nos registos.
export default withDraftRestart(RunAgenda);
