import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import AccountDeletionSection from './AccountDeletionSection';
import DataExportSection from './DataExportSection';
import { useFeature } from '../../utils/features';
import { useAppStore, sliceReady } from '../../store';
import ACarregar, { useSlicesReady } from '../shared/ACarregar';
import Button from '../shared/Button';
import { supabase } from '../../lib/supabase';
import { ensurePushSubscription, forgetPushSubscriptionOnThisDevice } from '../../lib/push';
import { User, Target, LogOut, Bell, ChevronRight, ShieldCheck, Utensils, Medal, MessageSquare, MapPin, Sparkles, Archive } from 'lucide-react';
import CarolIcon from '../Coach/CarolIcon';
import { ageFromBirthDate } from '../../utils/body';
import { EXPERIENCE_LEVELS, experienceLevelDescription } from '../../utils/experience';
import ExperienceLevelHelp from '../shared/ExperienceLevelHelp';
import { DIETARY_RESTRICTIONS, toggleRestriction, normalizeRestrictions } from '../../utils/diet';
import { useToast } from '../shared/ToastProvider';
import UnsavedChangesModal from '../shared/UnsavedChangesModal';
import CoachMemoryCard from './CoachMemoryCard';
import TabelasConsentScreen from './TabelasConsentScreen';
import CoachAvatar from '../Coach/CoachAvatar';
import Armario from '../Armario/Armario';
import BadgesCard from './BadgesCard';
import CupNoticePrefs from './CupNoticePrefs';
import AssistantAccessCard from './AssistantAccessCard';
import AspetoSection from './AspetoSection';
import ActionBar, { ACTION_BAR_SCROLL_PAD } from '../shared/ActionBar';
import useCarouselActiveHeight from '../../utils/useCarouselActiveHeight';
import CoachInsightsDock from '../BI/CoachInsightsDock';
import { useCarouselHaptics } from '../../utils/haptics';
import SubNav from '../shared/SubNav';
import SegmentedV2 from '../shared/SegmentedV2';
import { useTabEnter } from '../../utils/useTabEnter';
import { todayISO } from '../../lib/utils';
import { formatTargetDate, goalHorizonSummary } from '../../utils/goalHorizon';
import { scrollToTop } from '../../utils/scrollToTop';
import { useCupForHome } from '../../utils/useCup';
import { searchTrainingPlaces, trainingPlaceFields } from '../../utils/trainingPlace';
import { CarolTalkButton } from '../shared/CarolActions';
import { FieldErrorContext, RevealContext, ResetTextsContext, FieldInput, FieldSelect, useBadFieldGuard } from '../shared/registration/Field';
import SaveErrorLine from '../shared/SaveErrorLine';
import { sameAccount } from '../../utils/accountScope';
import { useDesignV2 } from '../../utils/designV2';
import { isDemoSession, exitDemoHref } from '../../utils/demoLinks';
import '../../styles/v2-perfil.css';
import '../../styles/v2-perfil-seccoes.css';
import { tabPanelProps, useReturnFocusToTab } from '../../utils/tabPanels';
import { goalDateProblem, goalValueProblem, macroGoalsNote, profileValueProblems } from '../../utils/plausibleValues';
import { tableSaveFailureText } from '../../utils/saveFailure';
import { refocusIfLost } from '../../utils/usefulFocus';

const TAB_KEYS = ['perfil', 'metas', 'vitrina', 'equipamento', 'coach'];
const PERFIL_TABS = 'perfil-tab';

/* Os cinco separadores do Perfil no SubNav (ponto 4 do handoff). O tom é o do
   assunto de cada um — Pessoal ginásio, Metas a prova, Vitrina a prova,
   Equipamento corrida, Coach a Carol — como o mock "Perfil" e os três
   "Submenus do Perfil" mostram, em vez de o âmbar da prova em todos.
   "Equipa." é a abreviatura do mock: quatro rótulos por extenso em 348px
   cairiam abaixo dos 11px (auditoria, achado 1); com cinco separadores o
   vão de cada botão fica ainda mais apertado — medido a 390px no relatório
   desta mudança, sem encolher texto abaixo desse piso.

   Vitrina — os badges (2026-09-22, reforma da gamificação) — fica entre
   Metas e Equipamento: Metas é para onde vais, Vitrina é o que já ganhaste
   por lá, e só depois vem o equipamento com que o fazes. Leva o mesmo tom
   --race de Metas (não um tom novo): o que se ganha ganha-se a correr, e a
   prova é o horizonte de tudo o que está lá dentro — partilhar o tom é
   continuar o mesmo significado, não inventar um segundo. */
const TABS = [
  { key: 'perfil', label: 'Pessoal', icon: <User size={14} />, tone: 'gym' },
  { key: 'metas', label: 'Metas', icon: <Target size={14} />, tone: 'race' },
  // Medalha, não troféu: o troféu é o símbolo das Provas em toda a app.
  { key: 'vitrina', label: 'Vitrina', icon: <Medal size={14} />, tone: 'race' },
  // Armário (bugs #48/#52, fase C, 2026-10-04): as sapatilhas e a despensa
  // — um nome que serve aos dois e cabe sem abreviar (antes "Equipa.", que um
  // leitor de ecrã lia "equipa"). A chave fica 'equipamento': é a que o resto
  // da app usa para abrir este separador.
  { key: 'equipamento', label: 'Armário', icon: <Archive size={14} />, tone: 'run' },
  { key: 'coach', label: 'Carol', icon: <CarolIcon size={14} />, tone: 'coach' },
];

// Apenas os 4 objetivos corporais com intervenção direta via treino + nutrição.
// Os restantes (IMC, BMR, água corporal, etc.) são métricas derivadas — foram
// removidos da BD porque não fazem sentido como "metas" prescritíveis.
const BODY_METRICS = [
  { key: 'weight_kg',        label: 'Peso-alvo',          unit: 'kg',  dec: 1 },
  { key: 'body_fat_pct',     label: 'Gordura corporal',   unit: '%',   dec: 1 },
  { key: 'muscle_mass_kg',   label: 'Massa muscular',     unit: 'kg',  dec: 1 },
  { key: 'lean_body_mass_kg',label: 'Massa magra',        unit: 'kg',  dec: 1 },
];

// Campos de objetivo corporal que o Coach pode escrever — mapeamento
// BODY_METRICS.key → flag _set_by_coach correspondente.
// Todos os 4 campos corporais são coach-editáveis.
const BODY_GOAL_COACH_FLAGS = {
  weight_kg:          'goal_weight_set_by_coach',
  body_fat_pct:       'goal_body_fat_set_by_coach',
  muscle_mass_kg:     'goal_muscle_set_by_coach',
  lean_body_mass_kg:  'goal_lean_mass_set_by_coach',
};

// Estilos partilhados para campos que podem ser escritos pelo Coach.
const coachFieldStyle = {
  border: '1px solid var(--mod-coach-to)',
  boxShadow: '0 0 0 1px color-mix(in srgb, var(--mod-coach-to) 30%, transparent)',
};
// rgba(255,255,255,0.1) é o mesmo tom que a override global dá a
// border-slate-200 — mantém este campo igual aos outros do Perfil quando
// NÃO está sob influência do Coach (coachFieldStyle, acima, fica intacto).
const plainFieldStyle = { border: '1px solid rgba(255, 255, 255, 0.1)' };

// Badge inline que assinala que um campo foi escrito pela Carol.
function CoachBadge({ v2 = false }) {
  // Design v2: o nome dela em texto, sem pílula maiúscula nem gradiente.
  if (v2) return <span title="Meta definida pela Carol" className="v2-perfil-carol-tag shrink-0">Carol</span>;
  return (
    <span title="Meta definida pela Carol"
      className="px-1.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wide shrink-0 shadow-sm text-[var(--coach-ink)]"
      style={{ background: 'var(--grad-coach-legible)' }}>
      Carol
    </span>
  );
}

const WATER_REMINDER_INTERVALS = [30, 60, 90, 120, 180, 240];
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const DEFAULT_REMINDER_START_HOUR = 8;
const DEFAULT_REMINDER_END_HOUR = 22;

const formatHour = (h) => `${h}:00`;

/* As notificações da Carol (specs/carol-omnisciencia-omnipresenca.md, P.6):
   o interruptor dela, independente da água, e as preferências que o
   coach-proactive-tick lê. Os valores por omissão são os da migration
   carol_push_preferences. */
const DEFAULT_CAROL_PUSH_START_HOUR = 9;
const DEFAULT_CAROL_PUSH_END_HOUR = 21;
const CAROL_PUSH_TYPES = [
  { key: 'intervention', label: 'Assuntos por resolver' },
  { key: 'race_morning', label: 'Manhã da prova' },
  { key: 'race_eve', label: 'Véspera da prova' },
  { key: 'race_conflict', label: 'Provas em conflito' },
  { key: 'race_after', label: 'Balanço da prova' },
  { key: 'block_end', label: 'Fim de bloco' },
  { key: 'silence', label: 'Dias sem registos' },
  { key: 'missed_workout', label: 'Treino por registar' },
  { key: 'week_review', label: 'Balanço da semana' },
  // A Vitrina (2026-09-25): só chegam a quem entrou na média / nas tabelas.
  { key: 'leaderboard', label: 'Entrar e sair das tabelas' },
  { key: 'percentile_ready', label: 'Números do Onde estás' },
];
const ALL_CAROL_PUSH_TYPES = CAROL_PUSH_TYPES.map((t) => t.key);

// Design v2: só o filete na cor da Carol, sem o halo.
const coachFieldStyleV2 = { border: '1px solid var(--coach)' };
// No v2 sem estilo: fica o contorno do FieldInput (--border-control), e o do foco não é tapado.
const plainFieldStyleV2 = undefined;

/* Design v2 (lote 4 do r32): os interruptores do Perfil são o .v2-pfs-switch (o mesmo do Aspeto e
   das Tabelas), em vez da pílula do Tailwind: uma caixa nativa com role="switch", o título e a
   explicação no próprio rótulo (o nome acessível é o título, o estado é o checked). */
function PerfilSwitchV2({ id, title, desc, checked, onChange, disabled = false, busy = false, testId }) {
  return (
    <label htmlFor={id} className={`v2-pfs-switch${disabled ? ' is-off' : ''}`} data-testid={testId}>
      <input id={id} type="checkbox" role="switch" checked={checked} disabled={disabled} aria-busy={busy || undefined}
        onChange={onChange} />
      <span className="min-w-0 flex-1">
        <span className="v2-pfs-switch-t">{title}</span>
        <span className="v2-pfs-switch-d">{desc}</span>
      </span>
    </label>
  );
}

export default function Perfil() {
  const v2 = useDesignV2();
  // Design v2: secções planas, um painel e nunca um cartão dentro de outro.
  const CARD = v2 ? 'v2-perfil-sec' : 'module-card-contrast';
  const coachStyle = v2 ? coachFieldStyleV2 : coachFieldStyle;
  /* 19.ª crítica, P2: no v2 o filete branco a 10% das Metas era invisível no Claro e quase nos escuros;
     os campos de Pessoal têm o do FieldInput, que este estilo tapava. */
  const plainStyle = v2 ? plainFieldStyleV2 : plainFieldStyle;
  /* Os campos dos formulários (lote 4 do r32): no v2, o .v2-pfs-field dá o rótulo (14 px, 600, a
     tinta) e a ajuda (.v2-pfs-field-h, 13 px); na v1 ficam os 11 px de sempre. */
  const FIELD = v2 ? 'v2-pfs-field' : undefined;
  const LBL = v2 ? undefined : 'text-[11px] text-[var(--text-3)] block mb-1';
  const LBL_ROW = v2 ? 'is-row' : 'text-[11px] text-[var(--text-3)] flex items-center gap-1.5 mb-1';
  const HINT = v2 ? 'v2-pfs-field-h' : 'text-[11px] text-[var(--text-3)] mt-1';
  // A escala única (lote 6, r32 §2): 12 entre blocos no v2; a v1 fica com os 16 de sempre.
  const GAP = v2 ? 'space-y-3' : 'space-y-4';
  // Interruptores (v1 lite): o tutorial e a água podem estar desligados.
  const tutorialOn = useFeature('tutorial');
  const waterOn = useFeature('water');
  /* As conquistas têm interruptor (v1 lite): desligadas, a Vitrina sai do carrossel — os separadores
     que ficam são os de TAB_KEYS sem ela, e as páginas contam-se por chave (pageIdx). */
  const badgesOn = useFeature('badges');
  // Estável (20.ª crítica, P1 2): um array novo a cada desenho refazia o scrollTo e subia a página ao topo.
  const tabKeys = useMemo(() => (badgesOn ? TAB_KEYS : TAB_KEYS.filter((k) => k !== 'vitrina')), [badgesOn]);
  const tabs = TABS.filter((t) => tabKeys.includes(t.key));
  const pageIdx = (k) => tabKeys.indexOf(k);
  const { profile, setProfile, session, setNavGuard, setOnboardingOpen, setTutorialOpen, bodyAssessments, raceEvents } = useAppStore();
  /* Até o perfil chegar, «A carregar…» no lugar dos campos (21.ª crítica, n.º 1 e 12): vazios e editáveis, guardar
     escrevia por cima do que estava na base. */
  // Com id (revisão de 3d4bf6bc): um perfil sem id não veio da base, e guardar ia com o id por definir.
  const perfilLido = useSlicesReady(['profile']) && !!profile?.id;
  /* O perfil que não chega (erro, sem rede, sem linha, ou o carregamento acabou sem ele) não é «A carregar…» para
     sempre: os campos do perfil ficam escondidos (vazios, guardar escrevia por cima do servidor), e a conta, o tema,
     a Memória e o acesso da assistente ficam à vista (revisão de 77a398b4). */
  const perfilFalhou = useAppStore((s) => !!s.failedSlices?.profile || (sliceReady(s, ['profile']) && !s.profile?.id));
  const perfilACarregar = !perfilLido && !perfilFalhou;
  const [tab, setTab] = useState('perfil');
  // O ecrã do consentimento das tabelas (Fase 5) — ecrã inteiro por portal,
  // como o onboarding: não é um separador nem um formulário deste ecrã.
  const [tabelasOpen, setTabelasOpen] = useState(false);

  // Local state form (draft)
  const [draft, setDraft] = useState({});
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  // Dois toques no mesmo instante: o estado ainda não mudou no segundo; a ref já (revisão do 16.º lote, B4).
  const savingRef = useRef(false);
  // A gravação que falhou: a causa na barra, até se mexer em alguma coisa.
  const [saveError, setSaveError] = useState(null);
  useEffect(() => { setSaveError(null); }, [draft]);
  const [subscribingPush, setSubscribingPush] = useState(false);
  const { showToast } = useToast();

  // Destino pendente quando se tenta sair com alterações por gravar.
  // { kind: 'tab' | 'nav' | 'signout', target: string | null }
  const [leavePrompt, setLeavePrompt] = useState(null);
  const [resetTexts, setResetTexts] = useState(0); // ver ResetTextsContext (Field.jsx)
  // Uma nota da Memória escrita e por guardar ({ save, discard }, do CoachMemoryCard; 20.ª crítica, P2).
  const [memoryPending, setMemoryPending] = useState(null);
  // Onde treinas: a caixa da procura e o modo «Mudar» (o resto da procura vive mais abaixo).
  const [placeQuery, setPlaceQuery] = useState('');
  const [placeEditing, setPlaceEditing] = useState(false);
  // O que «Mudar» pôs na caixa: sem mexer, não é uma cidade por escolher.
  const placeSeed = useRef('');
  /* «Onde treinas»: a cidade escrita e não escolhida perdia-se, com «Guardado com sucesso» (21.ª crítica, n.º 13).
     Conta como pendente: o guardar trava no campo (data-problem, useBadFieldGuard) e sair pergunta. */
  const placePending = (!draft.training_city || placeEditing) && !!placeQuery.trim() && placeQuery.trim() !== (placeEditing ? placeSeed.current : '');
  const leaveDirty = isDirty || !!memoryPending || placePending;

  /* Só os campos que o utilizador mexeu vão para o UPDATE. Mandar a linha
     inteira faria o Perfil escrever por cima de campos que o servidor também
     altera — water_last_activity_at (cron dos lembretes e registo de água) e
     water_reminder_muted_date — com valores que o rascunho tinha em cache. */
  const dirtyKeys = useRef(new Set());
  const { rootRef, badField, blockBadField, tries, onInput } = useBadFieldGuard();

  // Separadores também se deslizam, como um carrossel (mesmo mecanismo do
  // Dashboard — ver esse ficheiro). Trocar de sub-tab a deslizar passa pela
  // mesma verificação de "alterações por gravar" que já existia ao tocar no
  // separador: se estiver sujo, repõe a posição do carrossel e mostra o
  // mesmo aviso em vez de deixar o deslize completar-se.
  const tabIndex = Math.max(0, tabKeys.indexOf(tab));
  // As páginas escondidas ficam fora do Tab e do leitor de ecrã (utils/tabPanels.js, 6.ª crítica, P2).
  const pagina = (k) => tabPanelProps(PERFIL_TABS, k, tabKeys[tabIndex] === k);
  useReturnFocusToTab(PERFIL_TABS, tabKeys[tabIndex]);
  const scrollRef = useRef(null);
  const scrollToRef = useRef(() => {});
  // Espelha isDirty numa ref, atualizada de imediato no corpo do render (tal
  // como scrollToRef, abaixo) — não num useEffect. discardAndLeave/
  // saveAndLeave chamam goToPendingTarget logo a seguir a setIsDirty(false),
  // sem esperar por um novo render; se handleTabIndexChange lesse `isDirty`
  // do closure do useCallback (só atualizado no próximo render), via a
  // scrollTo síncrona despoletada por goToPendingTarget, encontrava sempre o
  // valor antigo (true) e voltava a abrir este mesmo aviso — o popup não
  // desaparecia e o scroll físico do carrossel avançava para o separador de
  // destino sem o estado `tab` (que pinta o menu) alguma vez acompanhar.
  const isDirtyRef = useRef(isDirty);
  isDirtyRef.current = isDirty;
  /* A cidade escrita e não escolhida também pergunta ao sair do separador (revisão de 9959ce60): só o isDirty
     contava, e em «Metas» o guardar travava no campo escondido de «Pessoal», cujo foco deslizava o carrossel e
     voltava a abrir o aviso sem saída. Assim a cidade por escolher fica sempre no separador à vista. */
  const placePendingRef = useRef(placePending);
  placePendingRef.current = placePending;
  const handleTabIndexChange = useCallback((idx) => {
    const nextTab = tabKeys[idx];
    if (!nextTab || nextTab === tab) return;
    if (isDirtyRef.current || placePendingRef.current) {
      scrollToRef.current(tabKeys.indexOf(tab));
      setLeavePrompt({ kind: 'tab', target: nextTab });
      return;
    }
    setTab(nextTab);
  }, [tab, tabKeys]);
  const { handleScroll, handleTouchMove, scrollTo } = useCarouselHaptics(
    scrollRef, tabKeys.length, tabIndex, handleTabIndexChange
  );
  scrollToRef.current = scrollTo;

  // "O conteúdo segue a pílula": o separador que fica ativo entra do lado de
  // onde veio, 14px e uma pitada de opacidade, em 280ms.
  const setPageRef = useTabEnter(tabIndex);

  // tab também muda por fora do carrossel (ex.: goToPendingTarget) —
  // sincroniza o scroll nesses casos. Ao trocar de separador, o ecrã
  // apresenta-se com scroll up.
  // Sobe ao topo só quando o separador muda mesmo (20.ª crítica, P1 2), não quando o scrollTo se refaz.
  const shownTabRef = useRef(tabIndex);
  useEffect(() => {
    scrollTo(tabIndex);
    if (shownTabRef.current !== tabIndex) scrollToTop();
    shownTabRef.current = tabIndex;
  }, [tabIndex, scrollTo]);

  /* A ação de cada separador vive na ActionBar fixa (ponto 2 do handoff).
     Antes ficava no fim do carrossel e, como o carrossel
     (tab-swipe-carousel, align-items:flex-start) tem sempre a altura do
     separador mais alto dos 4, "Guardar alterações" aparecia à mesma
     distância fixa do topo mesmo num separador curto. Media-se então a
     altura do separador visível para encolher o carrossel; ao tirar o botão
     do scroll, essa medição foi removida — mas o vão continuou lá, agora
     como scroll vazio por baixo do conteúdo de um separador curto. Foi
     exatamente isso que o utilizador relatou a partir deste ecrã ("o limite
     de scroll tem de ser ajustado ao conteúdo existente em cada tela"), e é
     o que o hook partilhado volta a resolver. */
  const pageRefs = useRef([]);
  useCarouselActiveHeight(scrollRef, pageRefs, tabIndex);

  /* Recarrega o rascunho a partir do perfil, mas nunca por cima de alterações
     por gravar. Depender da identidade do objeto `profile` não servia: o
     loadInitialData corre a cada onAuthStateChange (incluindo TOKEN_REFRESHED,
     de hora a hora) e cria sempre um objeto novo, o que apagava o rascunho e
     limpava o próprio aviso de saída sem gravar. Só um perfil diferente, ou
     uma mudança de sub-separador sem nada pendente, justifica o reset. */
  const loadedProfileId = useRef(null);
  useEffect(() => {
    if (!profile) return;
    const isOtherProfile = loadedProfileId.current !== profile.id;
    if (isDirty && !isOtherProfile) return;
    loadedProfileId.current = profile.id;
    dirtyKeys.current.clear();
    setDraft(profile);
    setIsDirty(false);
  }, [profile, tab, isDirty]);

  // Trava a navegação para fora do Perfil enquanto houver alterações por gravar.
  useEffect(() => {
    if (!leaveDirty) {
      setNavGuard(null);
      return;
    }
    setNavGuard((intendedTab) => {
      setLeavePrompt({ kind: 'nav', target: intendedTab });
      return false;
    });
    return () => setNavGuard(null);
  }, [leaveDirty, setNavGuard]);

  // Fechar/recarregar o separador do browser também avisa.
  useEffect(() => {
    if (!leaveDirty) return;
    const handler = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [leaveDirty]);

  const updateDraft = (key, value) => {
    setDraft(prev => ({ ...prev, [key]: value }));
    dirtyKeys.current.add(key);
    setIsDirty(true);
  };

  /* Edição manual de uma meta que o Coach pode escrever (proteína/gordura,
     ver DECISÃO N1) — desliga a flag de origem, porque o valor deixa de ser
     "do coach" no momento em que o atleta o substitui pelo seu. */
  const updateCoachableGoal = (key, flagKey, value) => {
    updateDraft(key, value);
    if (draft[flagKey]) updateDraft(flagKey, false);
  };

  /* Ligar o interruptor pede a permissão ao browser e subscreve o push de
     imediato — é uma ação do browser, não um valor de formulário, por isso não
     espera pelo Guardar (ver PRD 3.7). O campo em si continua a ser rascunho:
     se o utilizador sair sem gravar, a subscrição fica mas os lembretes não
     são ativados no perfil. */
  const toggleWaterReminder = async () => {
    const enabling = !draft.water_reminder_enabled;
    if (!enabling) {
      updateDraft('water_reminder_enabled', false);
      return;
    }
    setSubscribingPush(true);
    const { ok, error } = await ensurePushSubscription();
    setSubscribingPush(false);
    if (!ok) {
      showToast(error, 'error');
      return;
    }
    updateDraft('water_reminder_enabled', true);
  };

  /* O mesmo contrato da água: ligar pede a permissão e subscreve já (é uma
     ação do browser); o valor em si é rascunho e só fica com o Guardar. */
  const toggleCarolPush = async () => {
    const enabling = !draft.carol_push_enabled;
    if (!enabling) {
      updateDraft('carol_push_enabled', false);
      return;
    }
    setSubscribingPush(true);
    const { ok, error } = await ensurePushSubscription();
    setSubscribingPush(false);
    if (!ok) {
      showToast(error, 'error');
      return;
    }
    updateDraft('carol_push_enabled', true);
  };

  /* Onde treinas (ação 5.6): a procura e a escolha vivem fora do rascunho; só
     o sítio escolhido entra nele — as quatro colunas juntas — e fica com o
     Guardar, como o resto do Perfil. */
  const [placeChoices, setPlaceChoices] = useState(null); // null: ainda não procurou
  const [placeSearching, setPlaceSearching] = useState(false);
  const [placeError, setPlaceError] = useState(null);
  // Só a última procura conta: uma resposta atrasada não pisa a seguinte.
  const placeSearchSeq = useRef(0);
  /* Mudar, Cancelar, escolher e Tirar desmontam o botão que tinha o foco:
     sem isto o foco caía no body e quem usa teclado ou leitor de ecrã
     perdia o sítio (revisão pré-deploy de 2026-09-25). O foco dá-se no ref
     do elemento que aparece, que corre na montagem, e não num useEffect: o
     efeito podia correr depois de o teste olhar para o foco (no hook de
     pre-push falhava, cá passava). */
  const placeFocusNext = useRef(null); // 'input' | 'change'
  const focusWhenShown = (which) => (el) => {
    if (el && placeFocusNext.current === which) {
      placeFocusNext.current = null;
      el.focus();
    }
  };

  const resetPlaceSearch = () => {
    placeSearchSeq.current += 1;
    setPlaceSearching(false);
    setPlaceChoices(null);
    setPlaceError(null);
    setPlaceQuery('');
    setPlaceEditing(false);
  };

  const searchPlace = async () => {
    const query = placeQuery.trim();
    if (query.length < 2 || placeSearching) return;
    const seq = ++placeSearchSeq.current;
    setPlaceSearching(true);
    setPlaceError(null);
    try {
      const found = await searchTrainingPlaces(query);
      if (seq === placeSearchSeq.current) setPlaceChoices(found);
    } catch (err) {
      if (seq !== placeSearchSeq.current) return;
      console.error('Error searching training place:', err);
      setPlaceChoices(null);
      setPlaceError('Não consegui procurar agora. Tenta daqui a pouco.');
    } finally {
      if (seq === placeSearchSeq.current) setPlaceSearching(false);
    }
  };

  // Escolher um sítio, ou tirá-lo (null).
  const setTrainingPlace = (place) => {
    const fields = trainingPlaceFields(place);
    setDraft(prev => ({ ...prev, ...fields }));
    for (const key of Object.keys(fields)) dirtyKeys.current.add(key);
    setIsDirty(true);
    resetPlaceSearch();
    placeFocusNext.current = place ? 'change' : 'input';
  };

  const startPlaceEdit = () => {
    resetPlaceSearch();
    // "Lisboa, Portugal" → "Lisboa": o ponto de partida para procurar outro.
    placeSeed.current = String(draft.training_city || '').split(',')[0].trim();
    setPlaceQuery(placeSeed.current);
    setPlaceEditing(true);
    placeFocusNext.current = 'input';
  };

  const cancelPlaceEdit = () => {
    resetPlaceSearch();
    placeFocusNext.current = 'change';
  };

  const toggleCarolPushType = (key) => {
    const current = Array.isArray(draft.carol_push_types) ? draft.carol_push_types : ALL_CAROL_PUSH_TYPES;
    const next = current.includes(key) ? current.filter((k) => k !== key) : [...current, key];
    // A ordem é sempre a da lista, para o rascunho não parecer mudado sem estar.
    updateDraft('carol_push_types', ALL_CAROL_PUSH_TYPES.filter((k) => next.includes(k)));
  };

  const handleSave = async () => {
    if (isSaving || savingRef.current) return false; // o botão fica focável a gravar: o segundo toque não grava outra vez
    /* Sem o perfil lido não se guarda (revisão de 77a398b4): o update ia com o id por definir e, sem erro, o
       setProfile criava um perfil só com os campos mexidos, que passava por lido e mostrava o resto vazio. */
    if (!perfilLido) return false;
    if (!isDirty && !placePending) return true;
    if (blockBadField()) { setLeavePrompt(null); return false; } // «Guardar e sair»: o aviso tapava o campo
    if (!isDirty) return true;
    savingRef.current = true;
    setIsSaving(true);
    setSaveError(null);
    try {
      const updates = {};
      for (const key of dirtyKeys.current) updates[key] = draft[key];
      // «2.400» passa por 2,4 enquanto se escreve, por isso só aqui é que se arredonda ao inteiro da coluna.
      for (const key of ['calorie_goal', 'water_goal_ml']) if (typeof updates[key] === 'number') updates[key] = Math.round(updates[key]);
      if (typeof updates.display_name === 'string') updates.display_name = updates.display_name.trim();

      /* Ativar agora começa a contagem a partir deste momento, não do último
         registo antigo, e limpa um "silenciar resto do dia" que não deve
         sobreviver a reativar. */
      if (draft.water_reminder_enabled && !profile?.water_reminder_enabled) {
        updates.water_last_activity_at = new Date().toISOString();
        updates.water_reminder_muted_date = null;
      }
      if (Object.keys(updates).length === 0) {
        setIsDirty(false);
        return true;
      }

      const { error } = await sameAccount(supabase
        .from('profiles')
        .update(updates)
        .eq('id', profile?.id));

      if (error) throw error;

      setProfile({ ...profile, ...updates });
      dirtyKeys.current.clear();
      setIsDirty(false);
      showToast('Guardado com sucesso', { haptic: 'success' });
      return true;
    } catch (err) {
      console.error('Error saving profile:', err);
      setSaveError(tableSaveFailureText(err, 'as alterações não ficaram guardadas'));
      setLeavePrompt(null); // o aviso de saída tapava a barra
      refocusIfLost('perfil-guardar');
      return false;
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  // Tocar num separador passa pelo mesmo aviso que sair do Perfil quando há
  // alterações por gravar; scrollTo desliza o carrossel até lá (que por sua
  // vez chama handleTabIndexChange, acima) em vez de mudar o tab só por si.
  // Devolve false quando a mudança fica à espera do aviso: o SegmentedV2 deixa o foco no
  // separador que continua escolhido.
  const requestTabChange = (nextTab) => {
    if (nextTab === tab) return;
    if (isDirty || placePending) {
      setLeavePrompt({ kind: 'tab', target: nextTab });
      return false;
    }
    scrollTo(tabKeys.indexOf(nextTab));
  };

  const goToPendingTarget = async ({ kind, target }) => {
    if (kind === 'tab') {
      // isDirty já está a false a esta altura (discardAndLeave/saveAndLeave
      // repõem-no antes de chamar isto), por isso handleTabIndexChange segue
      // direto para setTab em vez de voltar a mostrar o aviso.
      scrollTo(tabKeys.indexOf(target));
      return;
    }
    // O guard vive no store e ainda está registado neste render — limpa-o
    // antes de sair para não voltar a travar o mesmo pedido.
    setNavGuard(null);
    if (kind === 'signout') {
      if (isDemoSession(session)) { window.location.assign(exitDemoHref()); return; }
      try {
        // Antes do signOut, com o JWT ainda válido (lib/push.js).
        await forgetPushSubscriptionOnThisDevice();
        const { error } = await supabase.auth.signOut();
        if (error) throw error;
      } catch (err) {
        // Falhar aqui deixava o utilizador num formulário sujo já sem guard.
        console.error('Error signing out:', err);
        showToast('Não foi possível terminar a sessão.', 'error');
        setIsDirty(true);
      }
      return;
    }
    useAppStore.getState().setActiveTab(target);
  };

  // A pergunta entra no chat como se o atleta a tivesse escrito (intent
  // 'say'); sair com alterações por gravar passa pelo mesmo navGuard.
  const askCarolForGoals = () => {
    const { setCoachIntent, setActiveTab } = useAppStore.getState();
    setCoachIntent({
      kind: 'say',
      text: 'Quero definir os meus objetivos contigo, para o corpo e para a nutrição. Olha para as minhas avaliações corporais e para o meu treino e propõe-me metas.',
    });
    // Com alterações por gravar, o guard do Perfil trava a saída
    // (setActiveTab devolve false): o pedido desfaz-se, senão ficava à
    // espera e disparava sozinho na próxima ida ao chat (2026-10-05, como
    // no BadgeDetailSheet).
    if (setActiveTab('coach') === false) setCoachIntent(null);
  };

  const discardAndLeave = () => {
    const pending = leavePrompt;
    memoryPending?.discard();
    setMemoryPending(null);
    dirtyKeys.current.clear();
    setDraft(profile || {});
    // Os textos dos campos de número também (revisor p22): «60,,» ficava escrito e prendia as Metas.
    setResetTexts((n) => n + 1);
    resetPlaceSearch();
    setIsDirty(false);
    isDirtyRef.current = false; // ver comentário junto de isDirtyRef, acima
    placePendingRef.current = false;
    setLeavePrompt(null);
    goToPendingTarget(pending);
  };

  const saveAndLeave = async () => {
    const pending = leavePrompt;
    const saved = isDirty || placePending ? await handleSave() : true;
    if (!saved) return; // mantém o aviso aberto para o utilizador decidir
    if (memoryPending && !(await memoryPending.save())) return;
    setMemoryPending(null);
    isDirtyRef.current = false; // ver comentário junto de isDirtyRef, acima
    setLeavePrompt(null);
    goToPendingTarget(pending);
  };

  // Terminar sessão é a saída mais destrutiva de todas: desmonta o Perfil e
  // leva o rascunho com ele. Passa pelo mesmo aviso que as outras.
  // Um segundo toque durante a saída (ela agora espera pela limpeza das
  // notificações) não repete a limpeza nem o signOut.
  // O botão fica ocupado e diz o que se passa (a saída pode levar uns segundos).
  const signingOutRef = useRef(false);
  const [signingOut, setSigningOut] = useState(false);
  const handleSignOut = async () => {
    if (leaveDirty) {
      setLeavePrompt({ kind: 'signout', target: null });
      return;
    }
    if (signingOutRef.current) return;
    // Na demo não há sessão para terminar: sai-se dela para o caminho sem query (o arranque sem
    // ?demo volta ao login, e nada do endereço da demo passa para a sessão real).
    if (isDemoSession(session)) { window.location.assign(exitDemoHref()); return; }
    signingOutRef.current = true;
    setSigningOut(true);
    try {
      // Quem sai deixa de receber as notificações neste telemóvel (lib/push.js).
      await forgetPushSubscriptionOnThisDevice();
      await supabase.auth.signOut();
    } finally {
      signingOutRef.current = false;
      setSigningOut(false);
    }
  };

  const reminderStartHour = draft.water_reminder_start_hour ?? DEFAULT_REMINDER_START_HOUR;
  const reminderEndHour = draft.water_reminder_end_hour ?? DEFAULT_REMINDER_END_HOUR;
  const carolStartHour = draft.carol_push_start_hour ?? DEFAULT_CAROL_PUSH_START_HOUR;
  const carolEndHour = draft.carol_push_end_hour ?? DEFAULT_CAROL_PUSH_END_HOUR;
  const carolMaxPerDay = draft.carol_push_max_per_day ?? 1;
  const carolTypes = Array.isArray(draft.carol_push_types) ? draft.carol_push_types : ALL_CAROL_PUSH_TYPES;
  // Os avisos do Troféu não passam por estes momentos (§8): a quem os ligou,
  // "não te chama" deixava de ser verdade. O mesmo seletor do CupNoticePrefs.
  const cupView = useCupForHome();
  const cupNoticesOn = cupView?.enrollment?.status === 'ativa'
    && ['notify_calendar', 'notify_date_changes', 'notify_entry_deadline', 'notify_results'].some((k) => cupView.enrollment[k] === true);
  // Sem a coluna (perfil antigo), as boas-vindas estão ligadas.
  const welcomeOn = draft.carol_welcome_enabled !== false;

  const leaveModal = (
    <UnsavedChangesModal
      isOpen={!!leavePrompt}
      isSaving={isSaving}
      onSaveAndLeave={saveAndLeave}
      onDiscardAndLeave={discardAndLeave}
      onCancel={() => {
        // Cancelar a saída para o Coach deixava pendurado o pedido à Carol
        // (ex.: "Definir objetivos com a Carol", ou discutir uma nota da
        // memória): seria enviado sozinho, em nome do atleta, da próxima vez
        // que abrisse o chat (revisão pré-deploy da Vaga 1).
        if (leavePrompt?.target === 'coach') useAppStore.getState().setCoachIntent(null);
        setLeavePrompt(null);
      }}
      title="Tens alterações por guardar"
      message="Se saíres agora, as alterações que fizeste neste separador não ficam guardadas."
    />
  );

  /* Só no Design v2 (a v1 fica como era): desativado sem estar a gravar, o leitor de ecrã ouve porquê.
     É o estado de repouso, por isso não se mostra: a barra não cresce. */
  const saveHint = v2 && !isDirty && !placePending && !isSaving ? 'Sem alterações para guardar' : null;
  /* A regra dos registos (11.ª crítica, P2): o valor que não serve diz-se ao sair do campo e trava o
     guardar, com a frase também na barra. Um valor antigo em que ninguém mexeu não trava. */
  const bodyProblems = profileValueProblems(draft, profile);
  const goalProblem = (key) => goalValueProblem(key, draft, profile);
  // Só espaços não é um nome.
  const nameProblem = draft.display_name && !draft.display_name.trim() ? 'Escreve o teu nome.' : null;
  if (!bodyProblems.height_cm && draft.height_cm != null && draft.height_cm !== profile?.height_cm && !Number.isInteger(draft.height_cm)) {
    bodyProblems.height_cm = 'Escreve a altura em centímetros, sem casas decimais (por exemplo, 175).';
  }
  const saveButtonEl = (
    <Button
      id="perfil-guardar"
      variant="module"
      // Sem moduleColor, "module" (Button.jsx) fica só com text-white
      // shadow-sm — sem fundo nenhum, por isso "Guardar alterações"
      // aparecia como texto solto em vez de botão. --mod-prova é a cor de
      // identidade do Perfil (já usada no indicador dos separadores acima).
      // Design v2: o âmbar é só da prova; guardar o perfil é neutro (a tinta, com o texto escuro).
      moduleColor={v2 ? 'var(--v2-ink)' : 'var(--mod-prova)'}
      onClick={handleSave}
      /* No v2, sem nada por guardar, aria-disabled e não disabled (14.ª crítica, P3): guardado, o botão
         desativava-se e o foco caía no topo da página. Assim fica nele, que diz «Sem alterações para
         guardar»; tocar não faz nada (handleSave sai sem alterações). */
      disabled={v2 ? false : (!isDirty && !placePending) || isSaving}
      aria-disabled={(v2 && ((!isDirty && !placePending) || isSaving)) || undefined}
      keepFocusWhileLoading={v2}
      aria-describedby={saveHint ? 'perfil-save-hint' : undefined}
      isLoading={isSaving}
      // A tinta vem do próprio Button (resolveModuleInk, a partir do
      // moduleColor) — dourado (#fbbf24) é claro demais para branco em cima.
      className="w-full text-xs"
    >
      {saveError ? 'Tentar de novo' : 'Guardar alterações'}
    </Button>
  );
  const barError = badField?.message || saveError;
  // Sempre a mesma estrutura: se o botão mudasse de pai, montava-se outra vez e perdia o foco.
  const saveButton = (
    <div className="w-full flex flex-col gap-2.5">
      <SaveErrorLine className="" message={barError} summary={badField?.summary} />
      {saveButtonEl}
      {!barError && saveHint && <span id="perfil-save-hint" data-testid="perfil-save-hint" className="sr-only">{saveHint}</span>}
    </div>
  );

  return (
    // --focus-ring: anel de teclado na cor do contexto (handoff, "Fidelity").
    // O Perfil é dourado como a prova — a mesma cor do indicador dos
    // separadores e do "Guardar alterações".
    <FieldErrorContext.Provider value={badField}>
    <ResetTextsContext.Provider value={resetTexts}>
    <RevealContext.Provider value={tries}>
    <div ref={rootRef} onInput={onInput} data-screen="perfil" className={`data-form ${GAP} tab-enter-fade`} style={{ '--focus-ring': v2 ? 'var(--coach)' : 'var(--mod-prova)', paddingBottom: ACTION_BAR_SCROLL_PAD }}>
      {/* Subnav — SubNav.jsx (ponto 4 do handoff): minhoca a 320ms na cor do
          separador ativo, ícone + rótulo nos quatro. */}
      {v2 ? (
        // Design v2 (lote 4 do r32): o seletor plano, o mesmo do Armário e da Despensa.
        <SegmentedV2
          items={tabs}
          activeIndex={tabIndex}
          onChange={(i, item) => requestTabChange(item.key)}
          label="Secções do Perfil"
          tabs={{ idPrefix: PERFIL_TABS }}
        />
      ) : (
        <SubNav
          items={tabs}
          activeIndex={tabIndex}
          onChange={(i, item) => requestTabChange(item.key)}
          className="mb-4"
          tabs={{ idPrefix: PERFIL_TABS }}
          label="Secções do Perfil"
        />
      )}

      {leaveModal}

      {/* Separadores lado a lado, como o Dashboard — os 4 ficam sempre
          montados (partilham o mesmo draft/isDirty, nada se perde ao
          ficarem lado a lado) e o scroll nativo com snap trata do resto. */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        onTouchMove={handleTouchMove}
        className="tab-swipe-carousel"
      >
      <div ref={(el) => { pageRefs.current[0] = el; setPageRef(0)(el); }} className={`tab-swipe-page ${GAP}`} {...pagina(tabKeys[0])}>
          {perfilACarregar && <ACarregar className={CARD} testId="perfil-loading-pessoal" />}
          <div className={GAP} hidden={!perfilLido}>
          {/* A pessoa e a conta separadas por título, na mesma página (12.ª crítica, P3). */}
          <h2 className={v2 ? 'v2-sec-h is-big' : 'sr-only'}>{v2 ? 'Sobre ti' : 'Pessoal'}</h2>
          <div className={CARD}>
            {/* No v2 o separador já diz «Pessoal» e o h2 sr-only nomeia a página: um h3 à vista
                repetia-o (5.ª crítica). */}
            {v2 ? null : (
            <div className="flex items-center gap-2 mb-4">
              <User size={16} className="text-[var(--gym)]" />
              <h3 className="text-sm font-semibold">Pessoal</h3>
            </div>
            )}
            <div className="space-y-3">
              <div className={FIELD}>
                <label htmlFor="perfil-nome" className={LBL}>Nome</label>
                <FieldInput
                  id="perfil-nome"
                  type="text"
                  value={draft.display_name || ''}
                  problem={nameProblem}
                  onChange={e => updateDraft('display_name', e.target.value)}
                />
              </div>
              <div className={FIELD}>
                <label htmlFor="perfil-genero" className={LBL}>Género</label>
                <FieldSelect
                  id="perfil-genero"
                  value={draft.gender || ''}
                  onChange={e => updateDraft('gender', e.target.value)}
                >
                  <option value="">–</option>
                  <option value="F">Feminino</option>
                  <option value="M">Masculino</option>
                </FieldSelect>
              </div>
              <div className={FIELD}>
                <label htmlFor="perfil-nascimento" className={LBL}>
                  Data de nascimento
                  {ageFromBirthDate(draft.birth_date) != null && (
                    <span className="text-[var(--text-3)]"> · {ageFromBirthDate(draft.birth_date)} anos</span>
                  )}
                </label>
                <FieldInput
                  id="perfil-nascimento"
                  type="date"
                  max={todayISO()}
                  value={draft.birth_date || ''}
                  problem={bodyProblems.birth_date}
                  onChange={e => updateDraft('birth_date', e.target.value || null)}
                />
                <p className={HINT}>
                  {v2
                    ? 'Usada para calcular as zonas de frequência cardíaca e ajustar as recomendações da Carol. Guardamos a data, não a idade.'
                    : 'Usada para calcular as zonas de frequência cardíaca e ajustar as recomendações da Carol. Guardamos a data, não a idade.'}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3 items-start">
                <div className={FIELD}>
                  <label htmlFor="perfil-altura" className={LBL}>Altura (cm)</label>
                  <FieldInput id="perfil-altura" number="decimal" value={draft.height_cm ?? ''} onChange={e => updateDraft('height_cm', e.target.value === '' ? null : parseFloat(e.target.value))} problem={bodyProblems.height_cm || null} />
                </div>
                <div className={FIELD}>
                  <label htmlFor="perfil-peso" className={LBL}>Peso atual (kg)</label>
                  <FieldInput id="perfil-peso" number="decimal" value={draft.weight_kg ?? ''} onChange={e => updateDraft('weight_kg', e.target.value === '' ? null : parseFloat(e.target.value))} problem={bodyProblems.weight_kg || null} />
                </div>
              </div>
              <p className="text-[11px] text-[var(--text-3)] -mt-1">
                O peso atual atualiza-se sozinho quando registas uma avaliação corporal recente.
              </p>
              <ExperienceLevelHelp label="Nível como corredor" variant="dark" fieldId="perfil-nivel">
                <FieldSelect
                  id="perfil-nivel"
                  value={draft.experience_level || ''}
                  onChange={e => updateDraft('experience_level', e.target.value || null)}
                >
                  <option value="">–</option>
                  {EXPERIENCE_LEVELS.map(l => <option key={l.key} value={l.key}>{l.label}</option>)}
                </FieldSelect>
                <p className="text-[11px] text-[var(--text-3)] mt-1">
                  {draft.experience_level
                    ? experienceLevelDescription(draft.experience_level)
                    : 'Calibra a linguagem e os limiares de treino da Carol.'}
                  {' '}Ao registares uma prova, podes indicar um nível diferente só
                  para essa prova: por exemplo, avançado em estrada mas iniciante
                  na primeira trail.
                </p>
              </ExperienceLevelHelp>
              {/* Restrições alimentares mudaram-se para a aba Coach — vivem ao
                  lado da Memória do Coach, o outro sítio onde o atleta declara
                  factos que a Carol tem de respeitar sempre. Ver o cartão
                  "Restrições Alimentares" em tab === 'coach'. */}
              <button
                type="button"
                onClick={() => requestTabChange('coach')}
                className={v2 ? 'v2-perfil-link' : 'w-full min-h-[44px] flex items-center justify-between gap-2 bg-[var(--surface-soft)] border border-[var(--border-glass)] rounded-xl px-3 py-2.5 text-left hover:bg-[var(--surface-glass)] transition'}
              >
                <span className="text-[11px] text-[var(--text-3)]">
                  As restrições alimentares e as alergias estão no separador{' '}
                  <span className="font-semibold" style={{ color: 'var(--mod-coach-to)' }}>Carol</span>, com a Memória da Carol.
                </span>
                <ChevronRight size={14} className="text-[var(--text-3)] shrink-0" />
              </button>
              <div className={FIELD}>
                <label htmlFor="perfil-fc-repouso" className={LBL}>FC em repouso (bpm)</label>
                <FieldInput
                  id="perfil-fc-repouso"
                  type="number"
                  min="25"
                  max="120"
                  inputMode="numeric"
                  placeholder="ex.: 52"
                  value={draft.resting_hr_bpm ?? ''}
                  problem={bodyProblems.resting_hr_bpm}
                  onChange={e => updateDraft('resting_hr_bpm', e.target.value === '' ? null : parseInt(e.target.value, 10))}
                />
                <p className={HINT}>
                  Mede ao acordar, antes de te levantares. Torna as zonas de
                  frequência cardíaca mais precisas e permite à Carol detetar
                  fadiga acumulada. Uma subida sustentada face ao teu normal é
                  dos primeiros sinais de sobretreino.
                </p>
              </div>
              {/* Onde treinas (ação 5.6): com a cidade, a Carol vê a previsão
                  para os treinos de hoje e amanhã. Procura-se, escolhe-se da
                  lista e fica com o Guardar. */}
              <div data-testid="perfil-onde-treinas" className={FIELD}>
                {draft.training_city && !placeEditing ? (
                  <>
                    <p className={v2 ? 'v2-pfs-field-l' : 'text-[11px] text-[var(--text-3)] mb-1'}>Onde treinas</p>
                    <div className={v2 ? 'v2-perfil-place' : 'flex items-center gap-1 bg-[var(--surface-soft)] border border-[var(--border-glass)] rounded-xl pl-3 pr-1'}>
                      <MapPin size={14} className="text-[var(--gym)] shrink-0" aria-hidden="true" />
                      <span className="text-sm flex-1 min-w-0 truncate ml-1" data-testid="perfil-onde-treinas-cidade">{draft.training_city}</span>
                      <button
                        ref={focusWhenShown('change')}
                        type="button"
                        onClick={startPlaceEdit}
                        aria-label={`Mudar onde treinas (${draft.training_city})`}
                        className="v2-act"
                      >
                        Mudar
                      </button>
                      <button
                        type="button"
                        onClick={() => setTrainingPlace(null)}
                        aria-label="Tirar onde treinas"
                        className="v2-act"
                      >
                        Tirar
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <label htmlFor="perfil-onde-treinas" className={LBL}>Onde treinas</label>
                    <form
                      role="search"
                      onSubmit={(e) => { e.preventDefault(); searchPlace(); }}
                      className="flex gap-2"
                    >
                      <FieldInput
                        ref={focusWhenShown('input')}
                        id="perfil-onde-treinas"
                        type="text"
                        value={placeQuery}
                        onChange={e => setPlaceQuery(e.target.value)}
                        placeholder="ex.: Lisboa"
                        maxLength={80}
                        enterKeyHint="search"
                        autoComplete="address-level2"
                        className="flex-1 min-w-0"
                        data-problem={placePending ? 'Toca em «Procurar» e escolhe a cidade.' : undefined}
                        aria-describedby={placeQuery.trim().length < 2 ? 'perfil-onde-treinas-dica' : undefined}
                      />
                      {/* O «Procurar» desativado diz porquê (7.ª crítica): à vista e no nome acessível. */}
                      <button
                        type="submit"
                        // A procurar, focável (21.ª crítica, n.º 31): desativado, o foco caía no início da página.
                        disabled={placeQuery.trim().length < 2}
                        aria-disabled={placeSearching || undefined}
                        aria-describedby={!placeSearching && placeQuery.trim().length < 2 ? 'perfil-onde-treinas-dica' : undefined}
                        className="v2-btn is-quiet is-sm is-auto mt-0 shrink-0"
                      >
                        {placeSearching ? 'A procurar…' : 'Procurar'}
                      </button>
                      {placeEditing && (
                        <button
                          type="button"
                          onClick={cancelPlaceEdit}
                          className="v2-act"
                        >
                          Cancelar
                        </button>
                      )}
                    </form>
                    {placeQuery.trim().length < 2 && (
                      <p id="perfil-onde-treinas-dica" data-testid="perfil-onde-treinas-dica" className="text-[11px] text-[var(--text-3)] mt-1.5">
                        Escreve pelo menos 2 letras para procurar.
                      </p>
                    )}
                  </>
                )}
                <div aria-live="polite">
                  {placeError && (
                    <p className="text-[11px] text-[var(--danger)] mt-1.5">{placeError}</p>
                  )}
                  {placeChoices && placeChoices.length === 0 && (
                    <p className="text-[11px] text-[var(--text-3)] mt-1.5">
                      Não encontrei esse sítio. Experimenta a cidade ou a vila mais perto.
                    </p>
                  )}
                  {placeChoices && placeChoices.length > 0 && (
                    <div className="mt-2 space-y-1.5" data-testid="perfil-onde-treinas-escolhas">
                      <p className="text-[11px] text-[var(--text-3)]">
                        {placeChoices.length === 1 ? 'Encontrei. É aqui?' : 'Encontrei vários. Qual é o teu?'}
                      </p>
                      {placeChoices.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setTrainingPlace(p)}
                          className={v2 ? 'v2-perfil-choice' : 'w-full min-h-[44px] flex items-center gap-2 bg-[var(--surface-soft)] border border-[var(--border-glass)] rounded-xl px-3 py-2 text-left text-sm hover:bg-[var(--surface-glass)] transition'}
                        >
                          <MapPin size={14} className="text-[var(--gym)] shrink-0" aria-hidden="true" />
                          <span className="flex-1 min-w-0 truncate">{p.label}</span>
                          {p.altitudeM != null && p.altitudeM >= 800 && (
                            <span className="text-[11px] text-[var(--text-3)] shrink-0">{p.altitudeM} m</span>
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <p className={HINT}>
                  A Carol vê a previsão para aqui, à hora a que costumas treinar, e
                  só te fala do tempo quando muda alguma coisa no treino. Guardamos
                  a cidade, nunca a tua localização.
                </p>
              </div>
            </div>
          </div>
          </div>

          {/* Fora do esconder: o tema e a conta estão sempre à vista, com ou sem perfil. */}
          {v2 && <h2 className="v2-sec-h is-big mt-2">Aspeto e conta</h2>}
          {/* Aspeto: os três temas da v2 (2026-12-06). Grava ao tocar, fora do rascunho. */}
          {v2 && <AspetoSection className={CARD} />}
          
          <div className={CARD}>
            {isDemoSession(session)
              ? <p className="text-[11px] text-[var(--text-3)] mb-3" data-testid="perfil-demo-note">Modo demo, com dados fictícios.</p>
              : <p className="text-[11px] text-[var(--text-3)] mb-3">Sessão iniciada como <b className="text-[var(--text-3)]">{session?.user?.email}</b></p>}
            {/* No v2 (3.ª crítica, P2): uma ação secundária, neutra; o vermelho é do que apaga. */}
            <button onClick={handleSignOut} disabled={signingOut} aria-busy={signingOut} data-testid="perfil-sign-out" className={v2
              ? 'v2-btn is-quiet is-sm is-ic mt-0'
              : 'w-full min-h-[44px] border border-[var(--tint-danger-bd)] text-[var(--danger)] text-xs font-semibold rounded-xl py-2.5 flex items-center justify-center gap-1.5 hover:bg-[var(--tint-danger-bg)] transition disabled:opacity-60'}>
              <LogOut size={14} /> {isDemoSession(session) ? 'Sair da demo' : signingOut ? 'A terminar sessão…' : 'Terminar sessão'}
            </button>
          </div>

          {/* Exportar os dados (RGPD, 2026-11-30), por cima de «Apagar a conta». */}
          <DataExportSection className={CARD} />

          {/* Apagar a conta, com 14 dias para se arrepender (decisão do Rui, 2026-11-30). */}
          <AccountDeletionSection className={CARD} />
      </div>

      <div ref={(el) => { pageRefs.current[1] = el; setPageRef(1)(el); }} className={`tab-swipe-page ${GAP}`} {...pagina(tabKeys[1])}>
          {perfilACarregar && <ACarregar className={CARD} testId="perfil-loading-metas" />}
          <div className={GAP} hidden={!perfilLido}>
          <h2 className="sr-only">Metas</h2>
          {/* Bug #41 (2026-09-22): Metas é só o que o atleta quer atingir — a
              altura e o peso atual são medições e passaram para o Pessoal.
              Este cartão diz-o e leva à Carol, com quem os objetivos se
              afinam (update_goals, aceitar/recusar na persiana). */}
          <div className={CARD} data-testid="perfil-metas-intro">
            {v2 ? <h3 className="v2-sec-h">As tuas metas</h3> : (
            <div className="flex items-center gap-2 mb-2">
              <Target size={16} style={{ color: 'var(--coach)' }} />
              <h3 className="text-sm font-semibold">As tuas metas</h3>
            </div>
            )}
            <p className="text-[11.5px] text-[var(--text-3)] leading-relaxed">
              Tudo o que está aqui são objetivos teus: o corpo e a nutrição que queres
              atingir, não medições. Afina-os com a Carol: ela olha para as tuas
              avaliações corporais e para o teu treino e propõe valores, que aceitas ou recusas.
            </p>
            {/* O botão da Carol da convenção única (2026-10-05): gradiente e
                balão — era a tinta ciana com o MessageSquare. */}
            <CarolTalkButton testId="perfil-metas-carol" onClick={askCarolForGoals} className="mt-3">
              Definir objetivos com a Carol
            </CarolTalkButton>
          </div>

          <div className={CARD}>
            {v2 ? <h3 className="v2-sec-h">Objetivos corporais</h3> : (
            <div className="flex items-center gap-2 mb-3">
              <Target size={16} className="text-[var(--gym)]" />
              <h3 className="text-sm font-semibold">Objetivos corporais</h3>
            </div>
            )}
            <div className="grid grid-cols-2 gap-3 items-start">
              {BODY_METRICS.map(m => {
                const flagKey = BODY_GOAL_COACH_FLAGS[m.key];
                const isCoach = flagKey && draft[flagKey];
                return (
                  <div key={m.key} className={FIELD}>
                    <label htmlFor={`perfil-goal-${m.key}`} className={LBL_ROW}>
                      {m.label}{m.unit ? ` (${m.unit})` : ''}
                      {isCoach && <CoachBadge v2={v2} />}
                    </label>
                    <FieldInput id={`perfil-goal-${m.key}`} number="decimal" value={draft['goal_' + m.key] ?? ''}
                      problem={goalProblem('goal_' + m.key)}
                      onChange={e => {
                        const v = e.target.value === '' ? null : parseFloat(e.target.value);
                        updateCoachableGoal('goal_' + m.key, flagKey, v);
                      }}
                      style={isCoach ? coachStyle : plainStyle} />
                  </div>
                );
              })}
            </div>

            {/* Até quando (bug #46): uma data para os quatro objetivos, e o
                ritmo por semana que ela implica — a mesma conta que a Carol
                faz quando os propõe. Avisa, não bloqueia: o atleta decide. */}
            <div className={v2 ? 'mt-3 v2-pfs-field' : 'mt-3'}>
              <label htmlFor="perfil-goals-target-date" className={LBL}>
                Até quando (data-alvo)
              </label>
              <FieldInput id="perfil-goals-target-date" type="date" min={todayISO()} value={draft.goals_target_date ?? ''}
                problem={goalDateProblem(draft.goals_target_date, { saved: profile?.goals_target_date })}
                onChange={e => updateDraft('goals_target_date', e.target.value || null)}
                style={plainStyle} />
              {(() => {
                const h = goalHorizonSummary({ targetDate: draft.goals_target_date, goals: draft, profile: draft, bodyAssessments, raceEvents });
                if (!h) return null;
                return (
                  <div data-testid="perfil-goals-horizon" className="text-[11px] mt-1.5 space-y-0.5 text-[var(--text-3)]">
                    <p>{h.outOfRange ? 'Escolhe uma data entre duas semanas e dois anos a partir de hoje.' : `${h.weeks} semanas até lá.`}</p>
                    {h.lines.map((l) => (
                      <p key={l.text} style={l.ok ? undefined : { color: 'var(--warn)' }}>{l.text}</p>
                    ))}
                    {h.windows.map((w) => <p key={w}>{w}.</p>)}
                    {h.earliest && <p style={{ color: 'var(--warn)' }}>Com estes objetivos, a data mais cedo dentro do ritmo seguro é {formatTargetDate(h.earliest)}.</p>}
                  </div>
                );
              })()}
            </div>
          </div>

          <div className={CARD}>
            {v2 ? <h3 className="v2-sec-h">Nutrição e água</h3> : (
            <div className="flex items-center gap-2 mb-4">
              <Target size={16} className="text-[var(--gym)]" />
              <h3 className="text-sm font-semibold">Nutrição &amp; Água</h3>
            </div>
            )}
            <div className="grid grid-cols-2 gap-3 items-start">
              <div className={FIELD}>
                <label htmlFor="perfil-calorias" className={LBL_ROW}>
                  Calorias (kcal/dia)
                  {draft.calorie_goal_set_by_coach && <CoachBadge v2={v2} />}
                </label>
                <FieldInput id="perfil-calorias" number="metros" value={draft.calorie_goal ?? ''}
                  problem={goalProblem('calorie_goal')}
                  onChange={e => updateCoachableGoal('calorie_goal', 'calorie_goal_set_by_coach', e.target.value === '' ? null : Number(e.target.value))}
                  style={draft.calorie_goal_set_by_coach ? coachStyle : plainStyle} />
              </div>
              <div className={FIELD}>
                <label htmlFor="perfil-proteina" className={LBL_ROW}>
                  Proteína (g/dia)
                  {draft.protein_goal_set_by_coach && <CoachBadge v2={v2} />}
                </label>
                <FieldInput id="perfil-proteina" type="number" value={draft.protein_goal ?? ''}
                  problem={goalProblem('protein_goal')}
                  onChange={e => updateCoachableGoal('protein_goal', 'protein_goal_set_by_coach', e.target.value === '' ? null : parseInt(e.target.value, 10))}
                  style={draft.protein_goal_set_by_coach ? coachStyle : plainStyle} />
              </div>
              <div className={FIELD}>
                <label htmlFor="perfil-hidratos" className={LBL_ROW}>
                  Hidratos (g/dia)
                  {draft.carbs_goal_set_by_coach && <CoachBadge v2={v2} />}
                </label>
                <FieldInput id="perfil-hidratos" type="number" value={draft.carbs_goal ?? ''}
                  problem={goalProblem('carbs_goal')}
                  onChange={e => updateCoachableGoal('carbs_goal', 'carbs_goal_set_by_coach', e.target.value === '' ? null : parseInt(e.target.value, 10))}
                  style={draft.carbs_goal_set_by_coach ? coachStyle : plainStyle} />
              </div>
              <div className={FIELD}>
                <label htmlFor="perfil-gordura" className={LBL_ROW}>
                  Gordura (g/dia)
                  {draft.fat_goal_set_by_coach && <CoachBadge v2={v2} />}
                </label>
                <FieldInput id="perfil-gordura" type="number" value={draft.fat_goal ?? ''}
                  problem={goalProblem('fat_goal')}
                  onChange={e => updateCoachableGoal('fat_goal', 'fat_goal_set_by_coach', e.target.value === '' ? null : parseInt(e.target.value, 10))}
                  style={draft.fat_goal_set_by_coach ? coachStyle : plainStyle} />
              </div>
              {waterOn && (
              <div className={v2 ? 'col-span-2 v2-pfs-field' : 'col-span-2'}>
                <label htmlFor="perfil-agua" className={LBL_ROW}>
                  Meta água (ml/dia)
                  {draft.water_goal_set_by_coach && <CoachBadge v2={v2} />}
                </label>
                <FieldInput id="perfil-agua" number="metros" value={draft.water_goal_ml ?? ''}
                  problem={goalProblem('water_goal_ml')}
                  onChange={e => updateCoachableGoal('water_goal_ml', 'water_goal_set_by_coach', e.target.value === '' ? null : Number(e.target.value))}
                  style={draft.water_goal_set_by_coach ? coachStyle : plainStyle} />
              </div>
              )}
            </div>
            {macroGoalsNote(draft) && (
              <p role="status" data-testid="perfil-macros-nota" className="text-[13px] leading-snug mt-3" style={{ color: 'var(--warn)' }}>{macroGoalsNote(draft)}</p>
            )}

            {/* O interruptor "O Coach pode ajustar as metas" saiu (2026-09-22,
                bug #41): a Carol propõe e é o atleta que aceita ou recusa na
                persiana — uma segunda autorização por cima disso não protegia
                nada, só obrigava a vir aqui ligar um interruptor. Fica a
                regra que continua a valer. */}
            <p className="flex items-start gap-1.5 text-[11px] text-[var(--text-3)] mt-5 pt-4 border-t border-[var(--border-glass)]" data-testid="perfil-metas-coach-nota">
              <CarolIcon size={14} className="shrink-0 mt-px" style={{ color: 'var(--mod-coach-to)' }} />
              <span>
                A Carol pode propor-te metas no chat; só mudam aqui se aceitares. As que vierem dela ficam
                marcadas com "Carol"; editá-las à mão devolve-te o controlo.
              </span>
            </p>

          </div>
          </div>
      </div>

      {/* Vitrina — os badges, um cartão só (2026-09-22). Nasceu com dois: os
          badges em cima e o Palmarés dos medalhões por baixo. Na fase C os
          medalhões saíram — os seis foram portados para badges e o cartão de
          baixo deixou de ter o que mostrar —, e o que ele ainda dava e os
          badges não davam ("Onde estás", o percentil por escalão) mudou-se
          para dentro da BadgesCard. O separador continua a ser o mesmo sítio
          e a responder à mesma pergunta; só deixou de a responder duas vezes.

          Igual ao Equipamento, não escreve no rascunho partilhado: o cartão
          lê tudo direto do store e abre as suas próprias persianas. */}
      {badgesOn && (
      <div ref={(el) => { pageRefs.current[pageIdx('vitrina')] = el; setPageRef(pageIdx('vitrina'))(el); }} className={`tab-swipe-page ${GAP}`} {...pagina('vitrina')}>
          <h2 className="sr-only">Vitrina</h2>
          <BadgesCard />

          {/* Privacidade — os dois consentimentos da comparação por percentil
              (gamificação, Fase 5). Vivia no Pessoal, ao lado do género e da
              data de nascimento que fazem o escalão; mudou-se para a Vitrina
              (bug #42, 2026-09-22): é lá que está o "Onde estás", a pergunta
              a que esta comparação responde. */}
          <button
            type="button"
            data-testid="perfil-privacidade-tabelas"
            onClick={() => setTabelasOpen(true)}
            className={v2 ? 'v2-row is-solo' : 'w-full flex items-center gap-3 text-left transition active:scale-[.99]'}
            style={v2 ? undefined : {
              minHeight: 'var(--tap)',
              padding: 15,
              borderRadius: 'var(--radius-xl)',
              background: 'var(--surface-glass)',
              border: '1px solid var(--border-glass)',
            }}
          >
            {v2 ? (
              // Lote 5 (r32 §3): a .v2-row, o ícone na tinta 2 e o texto da linha (600 15 / 13).
              <>
                <ShieldCheck size={20} aria-hidden="true" />
                <span className="v2-row-m">
                  <span className="v2-row-t">Comparar-me com o meu escalão</span>
                  <span className="v2-row-s">
                    {profile?.leaderboard_consent_at
                      ? 'Na média e nas tabelas com o nome abreviado'
                      : profile?.stats_pool_consent_at
                        ? 'Na média do escalão, sem nome nenhum'
                        : 'Fora da média: duas decisões, ambas tuas'}
                  </span>
                </span>
                <ChevronRight size={18} aria-hidden="true" />
              </>
            ) : (<>
            <ShieldCheck size={18} className="shrink-0" style={{ color: profile?.stats_pool_consent_at ? 'var(--ok)' : 'var(--text-4)' }} />
            <span className="flex-1 min-w-0">
              <span className="block" style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--text-1)' }}>
                Comparar-me com o meu escalão
              </span>
              <span className="block" style={{ fontSize: 11.5, color: 'var(--text-4)', marginTop: 2 }}>
                {profile?.leaderboard_consent_at
                  ? 'Na média e nas tabelas com o nome abreviado'
                  : profile?.stats_pool_consent_at
                    ? 'Na média do escalão, sem nome nenhum'
                    : 'Fora da média: duas decisões, ambas tuas'}
              </span>
            </span>
            <ChevronRight size={18} className="shrink-0" style={{ color: 'var(--text-4)' }} />
            </>)}
          </button>
      </div>
      )}

      {/* Armário — ao contrário dos outros separadores, este não escreve no
          rascunho partilhado: cada secção (Treino, Alimentação, Equipamento)
          faz o seu próprio CRUD e grava logo. "Guardar alterações" lá em baixo
          continua a ser só dos campos do perfil. */}
      <div ref={(el) => { pageRefs.current[pageIdx('equipamento')] = el; setPageRef(pageIdx('equipamento'))(el); }} className={`tab-swipe-page ${GAP}`} {...pagina('equipamento')}>
          <h2 className="sr-only">Armário</h2>
          <Armario />
      </div>

      <div ref={(el) => { pageRefs.current[pageIdx('coach')] = el; setPageRef(pageIdx('coach'))(el); }} className={`tab-swipe-page ${GAP}`} {...pagina('coach')}>
          {perfilACarregar && <ACarregar className={CARD} testId="perfil-loading-coach" />}
          <div className={GAP} hidden={!perfilLido}>
          <h2 className="sr-only">Carol</h2>
          {/* "Objetivos com o Coach" (botão "Pedir ao Coach para definir
              objetivos") foi removido — nunca chegou a chamar a Edge Function
              suggest-goals (era um placeholder com setTimeout, ver histórico
              git), e os objetivos já se discutem e definem a sério pelo Chat
              (update_goals, com ecrã de aceitar/recusar). Manter os dois
              caminhos seria redundante e o botão daqui nunca funcionou.
              A própria Edge Function suggest-goals foi removida a
              2026-08-23, já sem nada que a chamasse. */}
          {/* "Rever o arranque com a Carol" — os sete passos do onboarding
              outra vez, preenchidos a partir do perfil e da Memória do Coach
              (ponto 8 do handoff; texto do mock "Perfil · Coach"). Abre o
              mesmo componente de ecrã inteiro do primeiro acesso; ao terminar
              volta para aqui. */}
          <button
            type="button"
            onClick={() => setOnboardingOpen(true)}
            className={v2 ? 'v2-row is-solo' : 'w-full flex items-center gap-3 text-left transition active:scale-[.99]'}
            style={v2 ? undefined : {
              minHeight: 'var(--tap)',
              padding: 15,
              borderRadius: 'var(--radius-xl)',
              background: 'var(--tint-coach-bg)',
              border: '1px solid var(--tint-coach-bd)',
            }}
          >
            {v2 ? (
              // Lote 5: sem o avatar; o ícone dela na cor dela, porque a Carol é o assunto.
              <>
                <CarolIcon size={20} aria-hidden="true" style={{ color: 'var(--v2-carol)' }} />
                <span className="v2-row-m">
                  <span className="v2-row-t">Rever o arranque com a Carol</span>
                  <span className="v2-row-s">Os sete passos outra vez, com as respostas que já deste</span>
                </span>
                <ChevronRight size={18} aria-hidden="true" />
              </>
            ) : (<>
            <CoachAvatar size={36} radius={11} />
            <span className="flex-1 min-w-0">
              <span className="block" style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--coach-soft)' }}>
                Rever o arranque com a Carol
              </span>
              <span className="block" style={{ fontSize: 11.5, color: 'var(--text-4)', marginTop: 2 }}>
                Os sete passos outra vez, com as respostas que já deste
              </span>
            </span>
            <ChevronRight size={18} className="shrink-0" style={{ color: 'var(--text-4)' }} />
            </>)}
          </button>

          {/* Tutorial da App — A Carol mostra-te a casa (specs/onboarding-tutorial.md) */}
          {tutorialOn && (
          <button
            type="button"
            onClick={() => setTutorialOpen(true)}
            className={v2 ? 'v2-row is-solo' : 'w-full flex items-center gap-3 text-left transition active:scale-[.99]'}
            style={v2 ? undefined : {
              minHeight: 'var(--tap)',
              padding: 15,
              borderRadius: 'var(--radius-xl)',
              background: 'rgba(255, 255, 255, 0.04)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
            }}
          >
            {v2 ? (
              <>
                <Sparkles size={20} aria-hidden="true" style={{ color: 'var(--v2-carol)' }} />
                <span className="v2-row-m">
                  <span className="v2-row-t">Ver tutorial da app</span>
                  <span className="v2-row-s">Conhece os ecrãs, o registo por prints e como falar com a Carol</span>
                </span>
                <ChevronRight size={18} aria-hidden="true" />
              </>
            ) : (<>
            <div
              className="flex items-center justify-center shrink-0"
              style={{
                width: 36,
                height: 36,
                borderRadius: 11,
                background: 'rgba(34, 211, 238, 0.12)',
                color: 'var(--coach)',
              }}
            >
              <Sparkles size={18} />
            </div>
            <span className="flex-1 min-w-0">
              <span className="block" style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--text-1)' }}>
                Ver tutorial da app
              </span>
              <span className="block" style={{ fontSize: 11.5, color: 'var(--text-4)', marginTop: 2 }}>
                Conhece os ecrãs, o registo por prints e como falar com a Carol
              </span>
            </span>
            <ChevronRight size={18} className="shrink-0" style={{ color: 'var(--text-4)' }} />
            </>)}
          </button>
          )}

          {/* Bug #41 (2026-09-22): todos os pedidos de notificações vivem
              aqui, no separador da Carol — saíram de Metas, que ficou só com
              objetivos. A meta de água continua em Metas; o lembrete dela
              é uma notificação e mudou-se para aqui. */}
          <div className={CARD} data-testid="perfil-notificacoes">
            {v2 ? <h3 className="v2-sec-h">Notificações</h3> : (
            <div className="flex items-center gap-2 mb-4">
              <Bell size={16} style={{ color: 'var(--coach)' }} />
              <h3 className="text-sm font-semibold">Notificações</h3>
            </div>
            )}
            {waterOn && (<>
            {v2 ? (
              <PerfilSwitchV2 id="perfil-lembretes-agua" title="Lembretes de água" checked={!!draft.water_reminder_enabled} onChange={toggleWaterReminder} disabled={subscribingPush} busy={subscribingPush}
                desc={`Notificações entre as ${formatHour(reminderStartHour)} e as ${formatHour(reminderEndHour)} enquanto não atingires a meta de água (definida em Metas).`} />
            ) : (
              <div className="flex items-center justify-between">
                <div className="pr-4">
                  <p className="text-xs font-semibold flex items-center gap-1.5"><Bell size={14} className="text-[var(--run)]" /> Lembretes de água</p>
                  <p className="text-[11px] text-[var(--text-3)] mt-1">
                    Notificações entre as {formatHour(reminderStartHour)} e as {formatHour(reminderEndHour)} enquanto não atingires a meta de água (definida em Metas).
                  </p>
                </div>
                <button onClick={toggleWaterReminder} type="button" disabled={subscribingPush}
                  aria-label={draft.water_reminder_enabled ? 'Desativar lembretes de água' : 'Ativar lembretes de água'}
                  aria-pressed={!!draft.water_reminder_enabled}
                  aria-busy={subscribingPush}
                  className={`tap-area-44 w-11 h-6 rounded-full relative transition-colors duration-200 shrink-0 disabled:opacity-60 ${
                    draft.water_reminder_enabled ? (v2 ? 'bg-[var(--coach)]' : 'bg-[var(--mod-prova)]') : 'bg-[var(--surface-strong)]'
                  }`}>
                  <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full transition-transform duration-200 ${
                    draft.water_reminder_enabled ? 'translate-x-5' : 'translate-x-0'
                  }`} style={{ backgroundColor: draft.water_reminder_enabled ? (v2 ? 'var(--coach-ink)' : 'var(--race-ink)') : 'var(--text-1)' }}></span>
                </button>
              </div>
            )}

            {draft.water_reminder_enabled && (
              <div className="mt-3 space-y-3 fade-in">
                <div className={FIELD}>
                  <label htmlFor="perfil-lembrete-intervalo" className={LBL}>Frequência (minutos)</label>
                  <FieldSelect id="perfil-lembrete-intervalo" value={draft.water_reminder_interval_minutes || 120} onChange={e => updateDraft('water_reminder_interval_minutes', parseInt(e.target.value))}
                    >
                    {WATER_REMINDER_INTERVALS.map(m => (
                      <option key={m} value={m}>A cada {m} minutos</option>
                    ))}
                  </FieldSelect>
                </div>
                <div className="grid grid-cols-2 gap-3 items-start">
                  <div className={FIELD}>
                    <label htmlFor="perfil-lembrete-inicio" className={LBL}>Início</label>
                    <FieldSelect id="perfil-lembrete-inicio" value={reminderStartHour} onChange={e => updateDraft('water_reminder_start_hour', parseInt(e.target.value))}
                      >
                      {HOURS.map(h => <option key={h} value={h}>{formatHour(h)}</option>)}
                    </FieldSelect>
                  </div>
                  <div className={FIELD}>
                    <label htmlFor="perfil-lembrete-fim" className={LBL}>Fim</label>
                    <FieldSelect id="perfil-lembrete-fim" value={reminderEndHour} onChange={e => updateDraft('water_reminder_end_hour', parseInt(e.target.value))}
                      >
                      {HOURS.map(h => <option key={h} value={h}>{formatHour(h)}</option>)}
                    </FieldSelect>
                  </div>
                </div>
                <p className="text-[11px] text-[var(--text-3)] leading-relaxed">
                  {reminderStartHour === reminderEndHour
                    ? 'Início igual ao fim: lembretes durante as 24 horas.'
                    : reminderStartHour > reminderEndHour
                      ? 'A janela atravessa a meia-noite.'
                      : 'Hora de Portugal continental.'}
                </p>
              </div>
            )}

            </>)}
            {v2 ? (
              <PerfilSwitchV2 id="perfil-carol-push-sw" testId="perfil-carol-push" title="Notificações da Carol" checked={!!draft.carol_push_enabled} onChange={toggleCarolPush} disabled={subscribingPush} busy={subscribingPush}
                desc="A Carol chama por ti quando é preciso: a prova, o balanço, dias sem registos. Tocar abre a conversa." />
            ) : (
              <div className="flex items-center justify-between mt-5 pt-4 border-t border-[var(--border-glass)] dark:border-[var(--border-glass)]" data-testid="perfil-carol-push">
                <div className="pr-4">
                  <p className="text-xs font-semibold flex items-center gap-1.5"><Bell size={14} className="text-[var(--coach)]" /> Notificações da Carol</p>
                  <p className="text-[11px] text-[var(--text-3)] mt-1">
                    A Carol chama por ti quando é preciso: a prova, o balanço, dias sem registos. Tocar abre a conversa.
                  </p>
                </div>
                <button onClick={toggleCarolPush} type="button" disabled={subscribingPush}
                  aria-label={draft.carol_push_enabled ? 'Desativar notificações da Carol' : 'Ativar notificações da Carol'}
                  aria-pressed={!!draft.carol_push_enabled}
                  aria-busy={subscribingPush}
                  className={`tap-area-44 w-11 h-6 rounded-full relative transition-colors duration-200 shrink-0 disabled:opacity-60 ${
                    draft.carol_push_enabled ? '' : 'bg-[var(--surface-strong)]'
                  }`}
                  style={draft.carol_push_enabled ? { background: 'var(--mod-coach-to)' } : undefined}>
                  <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full transition-transform duration-200 ${
                    draft.carol_push_enabled ? 'translate-x-5' : 'translate-x-0'
                  }`} style={{ backgroundColor: draft.carol_push_enabled ? 'var(--coach-ink)' : 'var(--text-1)' }}></span>
                </button>
              </div>
            )}

            {draft.carol_push_enabled && (
              <div className="mt-3 space-y-3 fade-in" data-testid="perfil-carol-push-prefs">
                <div className="grid grid-cols-2 gap-3 items-start">
                  <div className={FIELD}>
                    <label htmlFor="perfil-carol-inicio" className={LBL}>A partir das</label>
                    <FieldSelect id="perfil-carol-inicio" value={carolStartHour} onChange={e => updateDraft('carol_push_start_hour', parseInt(e.target.value))}
                      >
                      {HOURS.map(h => <option key={h} value={h}>{formatHour(h)}</option>)}
                    </FieldSelect>
                  </div>
                  <div className={FIELD}>
                    <label htmlFor="perfil-carol-fim" className={LBL}>Até às</label>
                    <FieldSelect id="perfil-carol-fim" value={carolEndHour} onChange={e => updateDraft('carol_push_end_hour', parseInt(e.target.value))}
                      >
                      {HOURS.map(h => <option key={h} value={h}>{formatHour(h)}</option>)}
                    </FieldSelect>
                  </div>
                </div>
                <div className={FIELD}>
                  <label htmlFor="perfil-carol-maximo" className={LBL}>No máximo, por dia</label>
                  <FieldSelect id="perfil-carol-maximo" value={carolMaxPerDay} onChange={e => updateDraft('carol_push_max_per_day', parseInt(e.target.value))}
                    >
                    {[1, 2, 3].map(n => <option key={n} value={n}>{n === 1 ? '1 notificação' : `${n} notificações`}</option>)}
                  </FieldSelect>
                </div>
                <fieldset className={FIELD}>
                  <legend className={v2 ? undefined : 'text-[11px] text-[var(--text-3)] mb-1'}>Quando é que a Carol te pode chamar</legend>
                  <div className="grid grid-cols-2 gap-2">
                    {CAROL_PUSH_TYPES.map(({ key, label }) => {
                      const on = carolTypes.includes(key);
                      return (
                        <button key={key} type="button" aria-pressed={on} onClick={() => toggleCarolPushType(key)}
                          className="v2-btn is-quiet is-sm mt-0 text-left">
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
                <p className="text-[11px] text-[var(--text-3)] leading-relaxed">
                  {carolTypes.length === 0
                    ? (cupNoticesOn
                      ? 'Sem nenhum momento escolhido, a Carol não te chama. Ficam só os avisos do Troféu que ligaste abaixo.'
                      : 'Sem nenhum momento escolhido, a Carol não te chama.')
                    : carolStartHour === carolEndHour
                      ? 'Início igual ao fim: a Carol usa a janela das 9:00 às 21:00.'
                      : carolStartHour < carolEndHour && carolStartHour > 6 && carolTypes.includes('race_morning')
                        ? 'Hora de Portugal continental. A manhã da prova pode chegar a partir das 6:00: a prova não espera.'
                        : 'Hora de Portugal continental.'}
                </p>
              </div>
            )}

            {/* Os avisos do Troféu (specs/trofeu.md §8): só a inscritos; gravam ao tocar. */}
            <CupNoticePrefs pushEnabled={!!draft.carol_push_enabled} />

            {/* As boas-vindas (ação P.11): sempre visível, porque não é uma
                notificação — não depende do push nem da permissão do browser.
                É rascunho como o resto, e o App lê-o com `=== false`. */}
            {v2 ? (
              <PerfilSwitchV2 id="perfil-carol-welcome-sw" testId="perfil-carol-welcome" title="Boas-vindas ao abrir a app" checked={welcomeOn} onChange={() => updateDraft('carol_welcome_enabled', !welcomeOn)}
                desc="A Carol recebe-te antes do Início, uma vez em cada parte do dia, e no dia e na véspera de uma prova." />
            ) : (
              <div className="flex items-center justify-between mt-5 pt-4 border-t border-[var(--border-glass)] dark:border-[var(--border-glass)]" data-testid="perfil-carol-welcome">
                <div className="pr-4">
                  <p className="text-xs font-semibold flex items-center gap-1.5"><MessageSquare size={14} className="text-[var(--coach)]" /> Boas-vindas ao abrir a app</p>
                  <p className="text-[11px] text-[var(--text-3)] mt-1">
                    A Carol recebe-te antes do Início, uma vez em cada parte do dia, e no dia e na véspera de uma prova.
                  </p>
                </div>
                <button onClick={() => updateDraft('carol_welcome_enabled', !welcomeOn)} type="button"
                  aria-label={welcomeOn ? 'Desativar boas-vindas ao abrir a app' : 'Ativar boas-vindas ao abrir a app'}
                  aria-pressed={welcomeOn}
                  className={`tap-area-44 w-11 h-6 rounded-full relative transition-colors duration-200 shrink-0 ${
                    welcomeOn ? '' : 'bg-[var(--surface-strong)]'
                  }`}
                  style={welcomeOn ? { background: 'var(--mod-coach-to)' } : undefined}>
                  <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full transition-transform duration-200 ${
                    welcomeOn ? 'translate-x-5' : 'translate-x-0'
                  }`} style={{ backgroundColor: welcomeOn ? 'var(--coach-ink)' : 'var(--text-1)' }}></span>
                </button>
              </div>
            )}
          </div>

          </div>

          {/* Fora do esconder: a Memória e o acesso da assistente não vêm do perfil. */}
          <CoachMemoryCard onPendingChange={setMemoryPending} />

          <AssistantAccessCard />

          <div className={GAP} hidden={!perfilLido}>

          {/* Restrições alimentares — pré-requisito das sugestões do Coach.
              Sem isto o Coach não fica calado, fica errado: sugere frango a
              um vegetariano. Ver specs/coach-investigacao.md, Bloco 7 #5.
              Vive aqui (não em "Alimentação" na Memória do Coach) porque é
              vocabulário fechado com alvos nutricionais citados por trás
              (utils/diet.js) — uma nota de texto livre não os dispara. */}
          <div className={CARD}>
            {v2 ? <h3 className="v2-sec-h">Restrições alimentares</h3> : (
            <div className="flex items-center gap-2 mb-3">
              <Utensils size={16} className="text-[var(--mod-coach-to)]" />
              <h3 className="text-sm font-semibold">Restrições alimentares</h3>
            </div>
            )}
            <p className="text-[11px] text-[var(--text-3)] mb-3 leading-relaxed">
              Regra absoluta que a Carol nunca contraria. Ao contrário da Memória, aqui é a
              Carol que calcula por trás as metas de nutrientes certas para cada restrição.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {DIETARY_RESTRICTIONS.map(r => {
                const ativa = (draft.dietary_restrictions || []).includes(r.key);
                return (
                  <button
                    key={r.key}
                    type="button"
                    aria-pressed={ativa}
                    onClick={() => updateDraft(
                      'dietary_restrictions',
                      normalizeRestrictions(toggleRestriction(draft.dietary_restrictions, r.key))
                    )}
                    className="v2-btn is-quiet is-sm is-auto mt-0"
                  >
                    {r.label}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-[var(--text-3)] mt-1">
              Podes escolher mais que uma. Vegetariano e vegano excluem-se:
              escolher um desliga o outro. Sem nada selecionado, a Carol
              assume que comes de tudo.
            </p>
            <FieldInput
              type="text"
              aria-label="Alergias ou alimentos a evitar"
              placeholder="Alergias ou alimentos a evitar (ex.: frutos secos)"
              value={draft.dietary_notes || ''}
              onChange={e => updateDraft('dietary_notes', e.target.value.trim() === '' ? null : e.target.value)}
              className="mt-2"
            />
            <p className="text-[11px] text-[var(--text-3)] mt-1">
              A Carol trata isto como regra absoluta e nunca sugere nada que
              a contrarie.
            </p>
          </div>

          {/* "Contexto do Coach" removido — era só uma migração temporária
              para a Memória do Coach acima (coach_notes), com um badge "A
              descontinuar". O texto que aqui havia (2 contas) já foi
              transposto para lá a 2026-08-20; profiles.coach_context ficou
              a null para todos. A coluna em si não foi apagada, mas desde
              que a suggest-goals foi removida (2026-08-23) já não tem
              leitor nenhum — está morta. */}
          </div>
      </div>
      </div>

      {/* Barra de ação fixa (ponto 2 do handoff) — um só botão, fora do
          scroll. Pessoal/Metas/Coach partilham o mesmo rascunho, por isso
          "Guardar alterações" grava tudo o que estiver por gravar em
          qualquer um deles, não só no separador visível. O Equipamento é a
          exceção: grava-se a si próprio, par a par, e a barra passa a ser
          "Adicionar sapatilhas" (mock "Perfil · Equipamento"). A Vitrina não
          tem formulário nenhum — são os badges, que se leem, não se gravam —
          por isso a barra nem aparece nesse separador (em vez de mostrar um
          botão sem ação, como fazia o Equipamento antes de ganhar o dele). */}
      {tab !== 'vitrina' && tab !== 'equipamento' && (
        <ActionBar>{saveButton}</ActionBar>
      )}

      {/* Os avisos da Carol acompanham o atleta em todo o lado menos no
          Chat (pedido do utilizador). Sobe acima da barra de ação: a 100px
          o botão caía em cima do "Guardar alterações". */}
      <CoachInsightsDock bottom={168} />

      {tabelasOpen && <TabelasConsentScreen onClose={() => setTabelasOpen(false)} />}
    </div>
    </RevealContext.Provider>
    </ResetTextsContext.Provider>
    </FieldErrorContext.Provider>
  );
}
