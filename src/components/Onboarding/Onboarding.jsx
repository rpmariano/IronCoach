import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, Sparkles } from 'lucide-react';
import { useAppStore } from '../../store';
import { sameAccount } from '../../utils/accountScope';
import { markEntriesDead, navState, setPopInterceptor, clearPopInterceptor, appListensToPop } from '../../utils/appNavigationHistory';
import ActionBar from '../shared/ActionBar';
import { todayISO } from '../../lib/utils';
import {
  usePersistedFormDraft,
  restorePersistedFormDraft,
  clearPersistedFormDraft,
  flushPersistedFormDraft,
} from '../../utils/formDraftPersistence';
import {
  StepCarol, StepQuemEs, StepObjetivo, StepComoCorres, StepComoComes, StepMemorias, StepProva, StepAlertas, StepFecho,
  OBJETIVOS, TEMPO_A_CORRER, memoriaProblema,
  IlegiveisContext,
} from './OnboardingSteps';
import { dietaryRestrictionLabel } from '../../utils/diet';
import { supabase } from '../../lib/supabase';
import { parseDurationToSeconds } from '../../utils/run';
import { useClientRequestId } from '../../utils/clientRequestId';
import { ensurePushSubscription } from '../../lib/push';
import { searchTrainingPlaces, trainingPlaceFields } from '../../utils/trainingPlace';
import { badFieldIn, focusMissingField, unreadableText, keepVisible } from '../shared/registration/Field';
import { fieldsSummary, labelInSentence } from '../../utils/fieldsSummary';
import { declaredRaceProblems, goalTimeText, profileValueProblems, recordDateProblem, weeklyHabitProblems } from '../../utils/plausibleValues';
import { firstName, reactToRace } from './carolReactions';
import { juntarCampo, mesmoValor } from '../../utils/reentryMerge';
import { useToast } from '../shared/ToastProvider';
import '../../styles/v2-components.css';
import '../../styles/v2-arranque.css';

// Os km com vírgula decimal («35,5»), como no resto da app (19.ª crítica, P2).
const kmPt = (km) => String(km).replace('.', ',');

/* ════════════════════════════════════════════════════════════════════════
   Onboarding — o arranque (ponto 8 do handoff 2026-09, direção 6c)

   Sete passos conduzidos pela Carol no primeiro acesso, e reentráveis a
   partir de Perfil · Coach ("Rever o arranque com a Carol").

   ── Onde vive cada resposta ────────────────────────────────────────────
   passo 2  nome, nascimento, altura, peso, sexo, cidade, FC repouso → profiles
   passo 3  objetivo                                  → coach_notes (objetivo_pessoal)
   passo 4  nível                                     → profiles.experience_level
            km/semana + dias/semana                   → coach_notes (disponibilidade)
   passo 5  restrições + notas                        → profiles
   passo 6  memórias (horários, lesões, rotina)       → coach_notes
   passo 7  nome/data/distância/terreno da prova      → formulário / race_events
   passo 8  alertas, saudações e água                 → profiles

   ── Fora do Layout ─────────────────────────────────────────────────────
   O arranque não tem navegação inferior (é o arranque; o mock não a mostra) —
   por isso é renderizado por App.jsx FORA do <Layout>, ocupa o ecrã todo e traz
   o seu próprio fundo. A ActionBar leva `aboveNav={false}`: cola ao fundo em
   vez de assentar sobre uma nav que aqui não existe.

   ── Um refresh a meio não perde nada ───────────────────────────────────
   Todas as respostas vivem num rascunho único persistido em localStorage
   (utils/formDraftPersistence.js, o mesmo mecanismo dos registos) e vão para a
   base de dados num só UPDATE no fim. Escrever passo a passo deixaria perfis
   meio preenchidos por quem desiste ao terceiro ecrã; o rascunho dá a mesma
   garantia sem esse custo. O rascunho só é limpo ao terminar.
   ════════════════════════════════════════════════════════════════════════ */

const STEP_KEYS = ['carol', 'quem-es', 'objetivo', 'como-corres', 'como-comes', 'memorias', 'alertas', 'prova', 'fecho'];
const TOTAL_PASSOS = 7;
const LAST_STEP = STEP_KEYS.length - 1;

const EMPTY_DRAFT = {
  display_name: '',
  birth_date: '',
  height_cm: '',
  weight_kg: '',
  gender: '',
  training_city: '',
  training_lat: null,
  training_lon: null,
  training_altitude_m: null,
  resting_hr_bpm: '',
  goal: '',
  experience_level: '',
  weekly_km: '',
  days_per_week: '',
  dietary_restrictions: [],
  dietary_notes: '',
  eats_everything: false, // só para o resumo: «Como tudo» foi dito, não se deduz do campo vazio
  coach_notes_list: [],
  carol_push_enabled: true,
  carol_welcome_enabled: true,
  water_reminder_enabled: false,
  race_name: '',
  race_date: '',
  race_distance_km: '',
  race_type: 'estrada',
  race_location: '',
  race_target_time: '',
  race_elevation_gain_m: '',
};

const numText = (v) => (v === null || v === undefined || v === '' ? '' : String(v));
const parseNum = (v) => {
  const n = parseFloat(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

/* A prova semeada na reentrada foi mexida no passo da prova? (19.ª crítica, P1) */
export function raceFieldsChanged(race, draft) {
  if (!race) return false;
  const txt = (v) => String(v ?? '').trim();
  const num = (v) => parseNum(v);
  return txt(race.name).toLowerCase() !== txt(draft.race_name).toLowerCase()
    || String(race.date || '').slice(0, 10) !== draft.race_date
    || num(race.distance_km) !== num(draft.race_distance_km)
    || (race.race_type || 'estrada') !== draft.race_type
    || txt(race.location) !== txt(draft.race_location)
    || txt(race.target_time) !== txt(draft.race_target_time)
    || (draft.race_type === 'trail' && num(race.elevation_gain_m) !== num(draft.race_elevation_gain_m));
}

/* Semanas inteiras entre hoje e a data da prova (mínimo 0). */
export function weeksUntil(dateISO, from = todayISO()) {
  if (!dateISO) return null;
  const alvo = new Date(`${dateISO}T00:00:00`);
  const base = new Date(`${from}T00:00:00`);
  if (Number.isNaN(alvo.getTime()) || Number.isNaN(base.getTime())) return null;
  const dias = Math.round((alvo - base) / 86400000);
  if (dias < 0) return 0;
  return Math.floor(dias / 7);
}

/* Semeia o rascunho a partir do que já existe — é isto que faz a reentrada
   pelo Perfil abrir com as respostas já dadas (perfil, memória do Coach e a
   próxima prova marcada) em vez de um formulário vazio. */
export function seedDraftFrom({ profile, coachNotes, raceEvents } = {}) {
  const p = profile || {};
  const notas = Array.isArray(coachNotes) ? coachNotes : [];
  /* Só as notas com o formato exato que o arranque escreve (revisão da 19.ª, grave 2): uma nota da Carol
     («Corre 40 km por semana, não pode às quartas.») era tomada pela do arranque e reescrita, e perdia-se o
     resto. As outras ficam intactas, na lista das memórias. */
  const objetivoNota = notas.find((n) => n.category === 'objetivo_pessoal' && OBJETIVOS.some((o) => eNotaDoObjetivo(n.note, o)));
  const objetivo = OBJETIVOS.find((o) => eNotaDoObjetivo(objetivoNota?.note, o));

  const dispNota = notas.find((n) => n.category === 'disponibilidade' && DISP_NOTA_RE.test(n.note || ''));
  const dispPartes = dispNota ? dispNota.note.match(DISP_NOTA_RE) : null;
  const km = dispPartes?.[1] ? [null, dispPartes[1]] : null;
  const dias = dispPartes?.[2] ? [null, dispPartes[2]] : null;

  // Notas extra além do objetivo e km/semana
  const memoriasExtra = notas
    .filter((n) => n !== objetivoNota && n !== dispNota)
    .map((n) => ({ category: n.category, note: n.note, id: n.id }));

  const hoje = todayISO();
  const proxima = (Array.isArray(raceEvents) ? raceEvents : [])
    // Uma prova de hoje já concluída não é a próxima (revisão da 19.ª): aparecia editável no arranque.
    .filter((r) => r.date >= hoje && r.status !== 'concluida')
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))[0];

  const draft = {
    ...EMPTY_DRAFT,
    display_name: p.display_name || p.full_name || '',
    birth_date: p.birth_date || '',
    height_cm: numText(p.height_cm),
    weight_kg: numText(p.weight_kg),
    gender: p.gender || '',
    training_city: p.training_city || '',
    training_lat: p.training_lat ?? null,
    training_lon: p.training_lon ?? null,
    training_altitude_m: p.training_altitude_m ?? null,
    resting_hr_bpm: numText(p.resting_hr_bpm),
    goal: objetivo?.key || '',
    /* Na reentrada (19.ª crítica, P1), o que se mostrou guarda o id: grava-se por cima, em vez de juntar
       uma segunda prova, um segundo objetivo ou uma segunda disponibilidade. */
    goal_note_id: objetivo ? objetivoNota.id ?? null : null,
    disp_note_id: dispNota?.id ?? null,
    race_id: proxima?.id ?? null,
    experience_level: TEMPO_A_CORRER.some((t) => t.key === p.experience_level) ? p.experience_level : '',
    weekly_km: km ? km[1].replace(',', '.') : '',
    days_per_week: dias ? dias[1] : '',
    dietary_restrictions: p.dietary_restrictions || [],
    dietary_notes: p.dietary_notes || '',
    coach_notes_list: memoriasExtra,
    // Os ids que a lista mostrou (revisão 2 da 19.ª, grave 1): só um destes se apaga, se o atleta o tirou.
    notes_shown_ids: memoriasExtra.filter((n) => n.id).map((n) => n.id),
    carol_push_enabled: p.carol_push_enabled !== false,
    carol_welcome_enabled: p.carol_welcome_enabled !== false,
    water_reminder_enabled: !!p.water_reminder_enabled,
    race_name: proxima?.name || '',
    race_date: proxima?.date || '',
    race_distance_km: numText(proxima?.distance_km),
    race_type: proxima?.race_type || 'estrada',
    race_location: proxima?.location || '',
    race_target_time: proxima?.target_time || '',
    race_elevation_gain_m: numText(proxima?.elevation_gain_m),
    // A prova como estava ao semear (revisão da 19.ª, grave 3): um rascunho de outra versão dela não se grava.
    race_seed: raceSeedOf(proxima),
  };
  // O que estava na conta ao semear, campo a campo (3.ª revisão, grave 2): só o que difere disto é dele.
  return { ...draft, _seed: seedSnapshot(draft) };
}

/* Os campos que a reentrada junta um a um (3.ª revisão, grave 2). O sítio de treino é um só: o nome e as
   coordenadas andam juntos. A prova e as memórias têm a sua própria junção (race_seed, mergeNotes). */
const CAMPOS_REENTRADA = {
  display_name: ['display_name'],
  birth_date: ['birth_date'],
  height_cm: ['height_cm'],
  weight_kg: ['weight_kg'],
  gender: ['gender'],
  local: ['training_city', 'training_lat', 'training_lon', 'training_altitude_m'],
  resting_hr_bpm: ['resting_hr_bpm'],
  goal: ['goal'],
  experience_level: ['experience_level'],
  weekly_km: ['weekly_km'],
  days_per_week: ['days_per_week'],
  dietary_restrictions: ['dietary_restrictions'],
  dietary_notes: ['dietary_notes'],
  carol_push_enabled: ['carol_push_enabled'],
  carol_welcome_enabled: ['carol_welcome_enabled'],
  water_reminder_enabled: ['water_reminder_enabled'],
};
const valorDoCampo = (d, g) => {
  const campos = CAMPOS_REENTRADA[g];
  return campos.length === 1 ? d?.[campos[0]] : campos.map((c) => d?.[c] ?? null);
};
const porNoCampo = (d, g, valor) => {
  const campos = CAMPOS_REENTRADA[g];
  if (campos.length === 1) d[campos[0]] = valor;
  else campos.forEach((c, i) => { d[c] = Array.isArray(valor) ? valor[i] ?? null : null; });
};
function seedSnapshot(d) {
  return Object.fromEntries(Object.keys(CAMPOS_REENTRADA).map((g) => [g, valorDoCampo(d, g)]));
}
/** O rascunho sem os campos ilegíveis: valem o semeado (reentrada) ou vazio (primeiro arranque). */
export function semIlegiveis(d, reentrada) {
  const ilegiveis = Object.keys(d?._ilegivel || {});
  if (!ilegiveis.length) return d;
  const limpo = { ...d };
  for (const k of ilegiveis) limpo[k] = reentrada && d._seed && k in d._seed ? d._seed[k] : '';
  return limpo;
}
const campoVazio = (v) => (Array.isArray(v)
  ? (v.length === 0 || v.every((x) => x == null || x === '') || v[0] == null || String(v[0]).trim() === '')
  : v == null || String(v).trim() === '');
/** O atleta mudou este campo nesta reentrada (o rascunho difere do que estava na conta ao semear)? */
export function campoMudado(draft, g) {
  if (!draft?._seed || !(g in draft._seed)) return false;
  return !mesmoValor(valorDoCampo(draft, g), draft._seed[g]);
}

/* As frases que o arranque grava na memória: o objetivo e a disponibilidade. */
export const objetivoNotaTexto = (o) => `${o.title}: ${o.description.toLowerCase()}.`;
// Também a de versões antigas do arranque, com travessão: o mesmo texto, gravado por ele.
const eNotaDoObjetivo = (note, o) => note === objetivoNotaTexto(o) || note === `${o.title} \u2014 ${o.description.toLowerCase()}.`;
const DISP_NOTA_RE = /^No arranque declarou (?:(\d+(?:[.,]\d+)?) km por semana)?(?:, )?(?:(\d+) dias? por semana)?\.$/;
const raceSeedOf = (r) => (r ? JSON.stringify([r.id, r.name, r.date, r.distance_km, r.location, r.target_time, r.race_type, r.elevation_gain_m]) : null);
const RACE_FIELDS = ['race_id', 'race_seed', 'race_name', 'race_date', 'race_distance_km', 'race_type', 'race_location', 'race_target_time', 'race_elevation_gain_m'];

/* A lista das memórias na reentrada (revisão 2 da 19.ª, grave 1). Tabela completa, testada em
   Onboarding.reentrada.test.jsx:

   nota                                  | intocada        | tirada pelo atleta      | (mudada: a lista não edita;
   --------------------------------------+-----------------+-------------------------+  tirar e escrever outra
   escrita agora (sem id)                | insert          | nada                    |  = tirada + escrita)
   da Carol, mostrada (id em shown)      | nada            | DELETE                  |
   da Carol, nova desde o rascunho       | junta-se à lista e a shown: nada; tirada depois disso, DELETE
   da Carol, apagada no chat entretanto  | sai da lista e de shown: nada
   do arranque (objetivo, disponibilidade, fora da lista) | igual: nada | mudada: update por cima do id
   do arranque, mudada ou apagada fora depois do rascunho | ganha a de agora: nada (juntarCampo, 3.ª revisão)
   tirada e escrita outra vez igual      | nada (o texto conta como a mesma)

   Rascunho de antes desta versão (sem notes_shown_ids): conta como mostrada só a que ainda está na
   lista dele; as outras de agora juntam-se. Nada se apaga que não se saiba ter estado no ecrã. */
function mergeNotes(semeado, guardado) {
  const agora = semeado.coach_notes_list || [];
  const existe = new Set(agora.filter((n) => n.id).map((n) => n.id));
  const lista = (Array.isArray(guardado.coach_notes_list) ? guardado.coach_notes_list : [])
    .filter((n) => !n?.id || existe.has(n.id));
  const naLista = new Set(lista.filter((n) => n.id).map((n) => n.id));
  const shown = Array.isArray(guardado.notes_shown_ids) ? guardado.notes_shown_ids.filter((id) => existe.has(id)) : [...naLista];
  const vistas = new Set([...shown, ...naLista]);
  const novas = agora.filter((n) => n.id && !vistas.has(n.id));
  return { coach_notes_list: [...lista, ...novas], notes_shown_ids: [...vistas, ...novas.map((n) => n.id)] };
}

/* O rascunho guardado por cima do semeado. A prova do rascunho só vale se for a mesma, tal como está
   agora (revisão da 19.ª, grave 3): mudada em Provas entretanto, voltava aos valores antigos; aí ficam os
   campos da prova de agora. Um rascunho sem race_id (a versão de antes) guarda a prova escrita se não há
   nenhuma semeada (revisão 2, médio 6): no primeiro arranque a prova é só a que ele escreveu. */
export function mergeOnboardingDraft(semeado, guardado, { reentrada = false } = {}) {
  if (!guardado) return semeado;
  /* Na reentrada (3.ª revisão, grave 2) parte-se sempre dos valores de agora, e só os campos que ele mudou
     se aplicam por cima (juntarCampo). Um rascunho de antes desta versão, sem os valores semeados,
     descarta-se: perder um rascunho é melhor do que apagar uma alergia. */
  if (reentrada) {
    if (!guardado._seed) return semeado;
    const junto = { ...semeado, ...guardado, ...mergeNotes(semeado, guardado) };
    for (const g of Object.keys(CAMPOS_REENTRADA)) {
      const valor = g in guardado._seed
        ? juntarCampo(guardado._seed[g], valorDoCampo(guardado, g), valorDoCampo(semeado, g)).valor
        : valorDoCampo(semeado, g);
      porNoCampo(junto, g, valor);
    }
    // As notas do objetivo e da disponibilidade são as de agora; a referência para «mudado» também.
    junto.goal_note_id = semeado.goal_note_id;
    junto.disp_note_id = semeado.disp_note_id;
    junto._seed = semeado._seed;
    if (guardado.race_seed !== semeado.race_seed || !('race_id' in guardado)) for (const k of RACE_FIELDS) junto[k] = semeado[k];
    return junto;
  }
  const junto = { ...semeado, ...guardado, ...mergeNotes(semeado, guardado) };
  const semProvaSemeada = !semeado.race_id && !semeado.race_seed;
  const mesmaProva = 'race_id' in guardado
    ? guardado.race_seed === semeado.race_seed
    : semProvaSemeada;
  if (!mesmaProva) for (const k of RACE_FIELDS) junto[k] = semeado[k];
  else if (!('race_id' in guardado)) { junto.race_id = null; junto.race_seed = null; }
  return junto;
}

/* ── botões da barra de ação ─────────────────────────────────────────────── */

/* O botão principal é o .v2-btn (a tinta do tema, cheia); o secundário, o .v2-arr-link (texto
   sublinhado, alvo de 44 px). Os estilos estão em v2-components.css e v2-arranque.css. */
function PrimaryButton({ children, ...rest }) {
  return (
    <button type="button" {...rest} className="v2-btn v2-arr-btn-ic">
      {children}
    </button>
  );
}

function GhostButton({ children, ...rest }) {
  return (
    <button type="button" {...rest} className="v2-arr-link is-ghost">
      {children}
    </button>
  );
}

/* A barra de ação do arranque: colada ao fundo (não há nav). Com erros no passo, por cima dos botões o
   resumo dos registos («Por corrigir: …», 16.ª crítica, P2): o foco vai ao primeiro, os outros diziam-se só
   nos campos. */
const ResumoDosErros = React.createContext(null);
function Barra({ children, style, ...props }) {
  const resumo = React.useContext(ResumoDosErros);
  return (
    <ActionBar aboveNav={false} {...props} style={resumo ? { ...style, flexWrap: 'wrap' } : style}>
      {/* Como a barra dos registos: alerta só com mais de um (o foco vai ao primeiro, que lê a sua frase). */}
      {resumo && <p role={resumo.varios ? 'alert' : undefined} data-testid="arr-resumo-erros" style={{ flexBasis: '100%', margin: 0, textAlign: 'center', color: 'var(--danger)', fontSize: 13, fontWeight: 500 }}>{resumo.texto}</p>}
      {children}
    </ActionBar>
  );
}
// O nome de um campo no resumo, quando a etiqueta não se encontra.
const NOMES_DOS_CAMPOS = {
  display_name: 'nome', birth_date: 'data de nascimento', height_cm: 'altura', weight_kg: 'peso', resting_hr_bpm: 'FC em repouso',
  goal: 'objetivo', experience_level: 'há quanto tempo corres', weekly_km: 'km por semana', days_per_week: 'dias por semana',
  race_name: 'nome da prova', race_date: 'data da prova', race_distance_km: 'distância', race_location: 'local',
  race_target_time: 'tempo', race_elevation_gain_m: 'subida total',
};

/* ════════════════════════════════════════════════════════════════════════ */

/* O fim do arranque não ficou guardado (19.ª crítica, P1). */
function FalhaAoGuardar() {
  return (
    <p role="alert" data-testid="arr-falha-guardar" style={{ margin: 0, textAlign: 'center', color: 'var(--danger)', fontSize: 13, fontWeight: 500 }}>
      Não consegui guardar as tuas respostas. Continuam aqui: tenta outra vez.
    </p>
  );
}

const juntar = (l) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} e ${l[l.length - 1]}` : l[0]);

/** Quanto o fim do arranque espera pela procura da cidade escrita sem a escolher. */
export const CITY_TIMEOUT_MS = 4000;


/* As memórias novas que guardar vai mandar: sem id, com texto, e sem a mesma frase numa já guardada que este arranque
   mostrou. A linha «memórias para guardar» conta estas, as mesmas que vão (antes contava também as repetidas). */
function memoriasPorGuardar(draft, notas) {
  const lista = (Array.isArray(draft?.coach_notes_list) ? draft.coach_notes_list : []).filter((n) => n?.note?.trim());
  const shownIds = new Set(Array.isArray(draft?.notes_shown_ids) ? draft.notes_shown_ids : []);
  const jaGuardadas = new Set((notas || []).filter((n) => n?.id && shownIds.has(n.id)).map((n) => String(n.note || '').trim().toLowerCase()));
  return lista.filter((n) => !n.id && !jaGuardadas.has(n.note.trim().toLowerCase()));
}

export default function Onboarding({ reentry = false, onDone, onSaving }) {
  const profile = useAppStore((s) => s.profile);
  const coachNotes = useAppStore((s) => s.coachNotes);
  const raceEvents = useAppStore((s) => s.raceEvents);
  const addCoachNote = useAppStore((s) => s.addCoachNote);
  const markOnboardingDone = useAppStore((s) => s.markOnboardingDone);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const setOpenCreationMode = useAppStore((s) => s.setOpenCreationMode);
  const setRacePrefill = useAppStore((s) => s.setRacePrefill);
  const setCoachIntent = useAppStore((s) => s.setCoachIntent);
  const updateCoachNote = useAppStore((s) => s.updateCoachNote);
  const deleteCoachNote = useAppStore((s) => s.deleteCoachNote);

  const userId = profile?.id || 'anon';
  const draftKey = `ironcoach_onboarding_draft_${userId}`;

  /* Na reentrada pelo Perfil não há a apresentação de primeira vez nem «Já uso a app noutro
     dispositivo» (que regravava o perfil): começa em «Quem és» (17.ª crítica, P2). */
  const PRIMEIRO = reentry ? 1 : 0;
  const [draft, setDraft] = useState(() => {
    const semeado = seedDraftFrom({ profile, coachNotes, raceEvents });
    return mergeOnboardingDraft(semeado, restorePersistedFormDraft(draftKey), { reentrada: reentry });
  });
  /* O passo vai no rascunho (21.ª crítica, n.º 49): recarregada a app a meio, recomeçava em «Quem és» com tudo
     preenchido. Volta ao passo onde estava, nunca ao fecho. */
  /* O passo só vale no mesmo caminho em que se guardou (revisão de 41f002db): o arranque deixado a meio e acabado
     noutro aparelho abria a reentrada do Perfil a meio, com «Continuamos onde ficaste.». Um passo sem `_passoDe`
     (de antes) é do arranque. */
  const passoDoCaminho = reentry ? draft._passoDe === 'reentrada' : draft._passoDe !== 'reentrada';
  const passoGuardado = passoDoCaminho && Number.isInteger(draft._step) && draft._step > PRIMEIRO && draft._step < LAST_STEP ? draft._step : null;
  const [step, setStep] = useState(passoGuardado ?? PRIMEIRO);
  const { showToast } = useToast();
  const avisouRetomaRef = useRef(false);
  useEffect(() => {
    if (passoGuardado == null || avisouRetomaRef.current) return;
    avisouRetomaRef.current = true;
    showToast('Continuamos onde ficaste.');
    // Só ao montar: o passo guardado é o do arranque.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [isSaving, setIsSaving] = useState(false);
  /* As memórias que estiveram no ecrã vão no rascunho (notes_shown_ids): tiradas e a app recarregada, o
     DELETE sai (revisão da 19.ª, médio 17), e uma nota que a Carol guardou depois nunca se apaga
     (revisão 2, grave 1). */
  const [isDirty, setIsDirty] = useState(false);
  const scrollRef = useRef(null);
  // A falha ao guardar o fim (19.ª crítica, P1): o arranque fica aberto, com o rascunho, e diz-se.
  const [falhaAoGuardar, setFalhaAoGuardar] = useState(false);

  const draftComPasso = useMemo(() => ({ ...draft, _step: step > PRIMEIRO && step < LAST_STEP ? step : null, _passoDe: reentry ? 'reentrada' : 'arranque' }), [draft, step, PRIMEIRO, reentry]);
  usePersistedFormDraft(draftKey, draftComPasso, { isDirty });

  // Os números que não se leram ao tocar em «Continuar» ({ campo: frase }); mexido o campo, sai a frase.
  const [naoLidos, setNaoLidos] = useState({});
  const set = useCallback((campo, valor) => {
    setIsDirty(true);
    setNaoLidos((n) => { if (!(campo in n)) return n; const { [campo]: _, ...resto } = n; return resto; });
    setDraft((d) => ({ ...d, [campo]: valor }));
  }, []);
  // O texto que não se leu num campo (5.ª revisão): fica à parte enquanto o campo o tiver.
  const marcarIlegivel = useCallback((campo, texto) => {
    setDraft((d) => {
      const atual = d._ilegivel || {};
      if ((atual[campo] || null) === (texto || null)) return d;
      const novo = { ...atual };
      if (texto) novo[campo] = texto; else delete novo[campo];
      return { ...d, _ilegivel: novo };
    });
    setIsDirty(true);
  }, []);
  // O campo volta ao valor de agora (reentrada) ou a vazio (primeiro arranque), sem marca.
  const reporIlegivel = useCallback((campo) => {
    setDraft((d) => {
      const { [campo]: _, ...resto } = d._ilegivel || {};
      return { ...d, [campo]: reentry && d._seed && campo in d._seed ? d._seed[campo] : '', _ilegivel: resto };
    });
    setIsDirty(true);
  }, [reentry]);
  const ilegiveisCtx = useMemo(() => ({ textos: draft._ilegivel || null, marcar: marcarIlegivel, repor: reporIlegivel }), [draft._ilegivel, marcarIlegivel, reporIlegivel]);
  /* O rascunho como se grava: um campo ilegível vale o valor de agora (na reentrada) ou fica vazio (no
     primeiro arranque). Assim nunca vai no pedido nem conta como apagado, saia-se por onde se sair. */
  const draftParaGravar = useMemo(() => semIlegiveis(draft, reentry), [draft, reentry]);

  // Cada passo começa no topo — sem isto, vir de um passo longo deixa o
  // seguinte a meio.
  useEffect(() => {
    // jsdom não implementa Element.scrollTo — daí o teste à função, e não só
    // à referência (o mesmo cuidado que Layout.jsx tem com o scroll do main).
    if (typeof scrollRef.current?.scrollTo === 'function') {
      scrollRef.current.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [step]);

  const semanas = weeksUntil(draft.race_date);
  const temProva = !!(draft.race_name.trim() && draft.race_date && parseNum(draft.race_distance_km));
  /* A prova que a reentrada mostrou (por id, 19.ª crítica, P1): mexida, grava-se por cima dela; antes, mudar
     a distância não gravava nada e mudar a data criava uma segunda prova igual. */
  const provaMostrada = draft.race_id ? (raceEvents || []).find((e) => e?.id === draft.race_id) || null : null;
  /* Nome e data ambos outros: é outra prova, e a mostrada fica (revisão da 19.ª, médio 13). Só um deles
     mudado: a mesma prova, atualizada. */
  const outraProva = !!provaMostrada
    && draft.race_name.trim().toLowerCase() !== String(provaMostrada.name || '').trim().toLowerCase()
    && draft.race_date !== String(provaMostrada.date || '').slice(0, 10);
  const provaSemeada = outraProva ? null : provaMostrada;
  const semeadaMexida = !!provaSemeada && raceFieldsChanged(provaSemeada, draft);
  // A mesma prova já gravada (nome e data), e o objetivo dela, se ninguém lhe mexeu: não trava nem se regrava.
  const provaExistente = provaSemeada
    ? (semeadaMexida ? null : provaSemeada)
    : (raceEvents || []).find((e) => (
      String(e?.name || '').trim().toLowerCase() === draft.race_name.trim().toLowerCase()
      && String(e?.date || '').slice(0, 10) === draft.race_date
    )) || null;
  const provaBase = provaSemeada || provaExistente;
  // O tempo só fica por validar se nem ele nem a distância mudaram (revisão da 19.ª, grave 8: 42,2 km em 55:00).
  const objetivoIntocado = !!provaBase?.target_time && provaBase.target_time === draft.race_target_time
    && parseNum(draft.race_distance_km) === Number(provaBase.distance_km);
  const problemasDaProva = declaredRaceProblems(draft, undefined, { goalUntouched: objetivoIntocado, savedDate: provaBase?.date?.slice(0, 10) });
  /* Com alguma coisa escrita, pedem-se os que faltam, cada um no seu campo (12.ª crítica, P1): sem nome, o
     «Continuar» avançava e a prova perdia-se sem uma palavra. A prova já gravada não se regrava: não pede nada. */
  const provaComecada = [draft.race_name, draft.race_date, draft.race_distance_km, draft.race_location, draft.race_target_time, draft.race_type === 'trail' ? draft.race_elevation_gain_m : '']
    .some((v) => String(v ?? '').trim());
  const faltasDaProva = {};
  if (provaComecada && !provaExistente) {
    const falta = (campo, frase) => { if (!String(draft[campo] ?? '').trim()) faltasDaProva[campo] = frase; };
    falta('race_name', 'Escreve o nome da prova.');
    falta('race_date', 'Indica a data da prova.');
    falta('race_distance_km', 'Indica a distância da prova.');
    falta('race_location', 'Indica o local da prova.');
    falta('race_target_time', 'Indica o tempo que queres fazer.');
    if (draft.race_type === 'trail') falta('race_elevation_gain_m', 'Indica a subida total, em metros.');
  }
  /* Tem tudo o que a BD exige? Então grava-se aqui e o atleta nunca vê o
     formulário. O passo da prova já pede o que falta; só um rascunho antigo
     chega aqui incompleto, e esse abre o formulário pré-preenchido. */
  const provaCompleta = !!(
    temProva
    // Um rascunho antigo pode trazer uma prova impossível: essa não se grava.
    && !Object.keys(problemasDaProva).length
    && draft.race_location.trim()
    && (objetivoIntocado || parseDurationToSeconds(goalTimeText(draft.race_target_time)))
    && (draft.race_type !== 'trail' || Number.isFinite(parseNum(draft.race_elevation_gain_m)))
  );

  /* A nota da Carol do passo 6 é a única que depende das respostas — o mock
     mostra-a com os números do exemplo ("Com 38 km por semana e 25 semanas
     até lá…"). O veredicto de viabilidade que o mock dá a seguir NÃO se
     reproduz aqui: quem o calcula é a doutrina (utils/raceViability.js) e só
     com a prova gravada. Afirmá-lo às cegas seria pôr na boca da Carol uma
     garantia que ela ainda não tem — o oposto de CAROL.md §2. */
  const notaProva = useMemo(() => {
    // Com menos de uma semana, "0 semanas até lá" não é conta que ela diga.
    if (semanas === 0) {
      return 'É já esta semana. Não há plano que caiba; preparo-te a véspera e o dia.';
    }
    const km = parseNum(draft.weekly_km);
    if (km && semanas != null) {
      return `Com ${kmPt(km)} km por semana e ${semanas} ${semanas === 1 ? 'semana' : 'semanas'} até lá, já sei por onde começar o plano. Vou dizer-te se algo mudar.`;
    }
    return 'A data e a distância são o que me deixa contar as semanas para trás. Vou dizer-te se algo mudar.';
  }, [draft.weekly_km, semanas]);

  const resumo = useMemo(() => {
    const linhas = [];
    /* Na reentrada, só o que vai no pedido (revisão de 66242a85): sem mexer em nada, a lista dizia dados que não
       se enviam. A mesma regra do gravar (campoMudado, sobre o draftParaGravar); a prova, só se não é a gravada. */
    const vai = (...gs) => !reentry || gs.some((g) => campoMudado(draftParaGravar, g));
    if (vai('display_name') && draft.display_name.trim()) linhas.push({ label: 'Nome', value: draft.display_name.trim() });
    if (vai('local') && draft.training_city?.trim()) linhas.push({ label: 'Onde treinas', value: draft.training_city.trim() });
    const objetivo = OBJETIVOS.find((o) => o.key === draft.goal);
    if (objetivo && vai('goal')) linhas.push({ label: 'Objetivo', value: objetivo.title });
    const nivel = TEMPO_A_CORRER.find((t) => t.key === draft.experience_level);
    if (nivel && vai('experience_level')) linhas.push({ label: 'A correr há', value: nivel.title });
    const km = parseNum(draft.weekly_km);
    const dias = parseNum(draft.days_per_week);
    if ((km || dias) && vai('weekly_km', 'days_per_week')) {
      linhas.push({
        label: 'Semana típica',
        // «35,5 km · 1 dia», e não «35.5 km · 1 dias» (19.ª crítica, P2).
        value: [km ? `${kmPt(km)} km` : null, dias ? `${dias} ${dias === 1 ? 'dia' : 'dias'}` : null].filter(Boolean).join(' · '),
      });
    }
    const restricoes = draft.dietary_restrictions || [];
    // As notas juntam-se às opções (17.ª crítica, P1): com uma opção marcada, a alergia escrita nas notas sumia.
    const aMesa = [restricoes.map(dietaryRestrictionLabel).join(', '), draft.dietary_notes?.trim()].filter(Boolean).join(' · ');
    if (vai('dietary_restrictions', 'dietary_notes')) {
      linhas.push({
        label: 'À mesa',
        // Quem passa à frente não disse que come de tudo (8.ª crítica): fica por indicar.
        value: aMesa || (draft.eats_everything ? 'Como de tudo' : 'Por indicar'),
      });
    }
    /* Só as novas (sem id): as que já estavam guardadas não são «para guardar» (revisão do n.º 50, na reentrada
       pelo Perfil). Sem novas, a linha não aparece. */
    const totalMemorias = memoriasPorGuardar(draft, coachNotes).length;
    if (totalMemorias > 0) {
      linhas.push({
        label: 'Memória da Carol',
        // Por guardar ainda: guarda-se no botão do fim (21.ª crítica, n.º 50).
        value: `${totalMemorias} ${totalMemorias === 1 ? 'memória para guardar' : 'memórias para guardar'}`,
      });
    }
    if (temProva && (!reentry || !provaExistente)) {
      linhas.push({ label: 'A tua prova', value: `${draft.race_name.trim()} · ${String(parseNum(draft.race_distance_km)).replace('.', ',')} km` });
    }
    // Escolheu «Preparar uma prova» e avançou sem ela: diz-se aqui (11.ª crítica).
    if (!temProva && draft.goal === 'prova' && vai('goal')) {
      linhas.push({ label: 'A tua prova', value: 'Por marcar. Podes fazê-lo em Provas.' });
    }
    const presenca = [];
    // O browser recusou (18.ª crítica, P1): diz-se que ficaram desligadas, não se finge o contrário.
    // Os dois avisos do push dizem o que se passou neste dispositivo, e ficam mesmo sem nada a enviar.
    if (draft.carol_push_enabled === false && draft.push_refused) {
      linhas.push({ label: 'Notificações da Carol', value: 'Ficaram desligadas: o browser não as deixou ligar. Podes tentar de novo no Perfil.' });
    }
    // A conta já as tinha ligadas: um dispositivo sem push não as desliga (revisão da 18.ª).
    if (draft.carol_push_enabled !== false && draft.push_device_off) {
      linhas.push({ label: 'Notificações da Carol', value: 'Neste dispositivo não ligaram: o browser não deixou. Nos outros continuam ligadas.' });
    }
    if (draft.carol_push_enabled !== false && !draft.push_device_off && vai('carol_push_enabled')) presenca.push('Notificações da Carol'); // o nome do Perfil (16.ª crítica, P3)
    if (draft.carol_welcome_enabled !== false && vai('carol_welcome_enabled')) presenca.push('Boas-vindas');
    if (draft.water_reminder_enabled && vai('water_reminder_enabled')) presenca.push('Água');
    if (presenca.length > 0) {
      linhas.push({ label: 'Presença', value: presenca.join(' · ') });
    }
    return linhas;
  }, [draft, draftParaGravar, temProva, reentry, provaExistente]);

  const nome = firstName(draft.display_name);
  const feito = nome ? `Está feito, ${nome}.` : 'Está feito.';
  // Na semana da prova (frase aprovada pelo Rui, 2026-12-22): «0 semanas até…» não se diz.
  const tituloFecho = temProva && semanas === 0
    ? <>{feito}<br />{draft.race_name.trim()}: é já esta semana.</>
    : temProva && semanas != null
    ? <>{feito}<br />{semanas} {semanas === 1 ? 'semana' : 'semanas'} até {draft.race_name.trim()}.</>
    : <>{feito}<br />Vamos começar.</>;

  /* ── gravação ─────────────────────────────────────────────────────────
     Um só UPDATE no perfil, no fim. Tolera a coluna `onboarding_done` ainda
     não existir na base de dados (a migração e o frontend chegam por vias
     diferentes): `markOnboardingDone` do store repete o UPDATE sem ela, deixa
     o erro na consola e grava a marca em localStorage por utilizador — a
     rede que impede o arranque de reaparecer neste dispositivo.
     As notas da Carol (objetivo, disponibilidade e memórias livres) vão à
     parte: falham em silêncio no seu próprio store se o utilizador não tiver
     sessão (modo demo), sem travar o fim do arranque. */
  /* A resposta do push que chega depois de gravar (ou com o arranque fechado) já não mexe no rascunho:
     sujava-o depois do clearPersistedFormDraft, e um set() a meio do «terminar» trocava o destino
     (revisão da 18.ª). */
  const gravadoRef = useRef(false);
  const vivoRef = useRef(true);
  useEffect(() => { vivoRef.current = true; return () => { vivoRef.current = false; }; }, []);
  const contaComPush = reentry && profile?.carol_push_enabled === true;
  const respostaDoPush = ({ ok }) => {
    if (gravadoRef.current || !vivoRef.current) return;
    if (ok) { set('push_subscribed', true); return; }
    // Na reentrada, com a conta já ligada, a falha é deste dispositivo: a conta não se desliga.
    if (contaComPush) { set('push_device_off', true); return; }
    set('carol_push_enabled', false);
    set('push_refused', true);
  };

  const draftReal = draft;
  const enviadosSemRespostaRef = useRef(new Set());
  const gravar = useCallback(async ({ saida } = {}) => {
    const draft = draftParaGravar;
    gravadoRef.current = true;
    /* Na reentrada só vai no pedido o que ele mudou (3.ª revisão, grave 2): um campo intocado não se envia,
       nem com o mesmo valor (gravava por cima do que mudou no Perfil entretanto). O primeiro arranque
       grava tudo, como antes. */
    const mudou = (g) => !reentry || campoMudado(draft, g);
    /* Apagado de propósito na reentrada (5.ª revisão, médio 4): o campo tinha valor e ficou vazio. Vai vazio
       no pedido, como no Perfil ao apagar o mesmo campo; fechava como se estivesse bem e ficava o antigo. */
    /* Mandado com valor numa tentativa sem resposta, e agora vazio (revisão de 53b6b62d): o servidor pode tê-lo
       gravado, e o pedido seguinte sem o campo deixava-o lá. Vai vazio. */
    const enviadoSemResposta = (g) => enviadosSemRespostaRef.current.has(g) && campoVazio(valorDoCampo(draft, g));
    const apagado = (g) => (reentry && campoMudado(draft, g) && campoVazio(valorDoCampo(draft, g))) || enviadoSemResposta(g);
    const perfil = {};
    if (mudou('display_name') && draft.display_name.trim()) perfil.display_name = draft.display_name.trim();
    else if (apagado('display_name')) perfil.display_name = '';
    // Um rascunho antigo pode trazer um valor impossível de um passo já feito: esse não se grava.
    const maus = profileValueProblems(draft, profile);
    if (mudou('birth_date') && draft.birth_date && !maus.birth_date) perfil.birth_date = draft.birth_date;
    else if (apagado('birth_date')) perfil.birth_date = null;
    const altura = parseNum(draft.height_cm);
    if (mudou('height_cm') && altura && !maus.height_cm) perfil.height_cm = Math.round(altura);
    else if (apagado('height_cm')) perfil.height_cm = null;
    const peso = parseNum(draft.weight_kg);
    if (mudou('weight_kg') && peso && !maus.weight_kg) perfil.weight_kg = peso;
    else if (apagado('weight_kg')) perfil.weight_kg = null;
    if (mudou('gender') && draft.gender) perfil.gender = draft.gender;
    else if (apagado('gender')) perfil.gender = null;
    if (mudou('experience_level') && draft.experience_level) perfil.experience_level = draft.experience_level;
    else if (apagado('experience_level')) perfil.experience_level = null;
    /* Vazio só vai (a null) se foi apagado de propósito na reentrada (revisão de 3d4bf6bc): no primeiro arranque
       um campo vazio não se leu de lado nenhum, e mandar null apagava as restrições de quem já as tinha. */
    /* Também no primeiro arranque, que semeia do perfil lido (revisão de ed155713): tirada uma restrição ou a nota
       já lidas, vai null. Só com o perfil lido (com id) e o campo mudado em relação ao semeado. */
    const apagadoDoLido = (g) => (!!profile?.id && campoMudado(draft, g) && campoVazio(valorDoCampo(draft, g))) || enviadoSemResposta(g);
    const restricoesAGravar = (draft.dietary_restrictions || []).length ? draft.dietary_restrictions : null;
    if (mudou('dietary_restrictions') && (restricoesAGravar || apagadoDoLido('dietary_restrictions'))) perfil.dietary_restrictions = restricoesAGravar;
    const notasDieta = draft.dietary_notes.trim() || null;
    if (mudou('dietary_notes') && (notasDieta || apagadoDoLido('dietary_notes'))) perfil.dietary_notes = notasDieta;

    if (mudou('local') && draft.training_city?.trim()) {
      let sitio = draft.training_lat != null
        ? { training_city: draft.training_city.trim(), training_lat: draft.training_lat, training_lon: draft.training_lon, training_altitude_m: draft.training_altitude_m ?? null }
        : null;
      /* Escrita sem escolher (18.ª crítica, P1): procura-se e ficam as coordenadas do primeiro (Portugal
         primeiro), para haver previsão do tempo. O nome fica o que a pessoa escreveu: o rótulo só entra
         se ela o escolheu no passo 1. Sem rede, sem resultado ou ao fim de CITY_TIMEOUT_MS, fica só o
         nome (revisão da 18.ª: o fim do arranque esperava pela Open-Meteo sem limite). */
      if (!sitio) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), CITY_TIMEOUT_MS);
        const esgotou = new Promise((_, reject) => ctrl.signal.addEventListener('abort', () => reject(new Error('timeout'))));
        try {
          const [primeiro] = await Promise.race([
            searchTrainingPlaces(draft.training_city, { fetchImpl: (url, opts) => fetch(url, { ...opts, signal: ctrl.signal }) }),
            esgotou,
          ]);
          if (primeiro) sitio = { ...trainingPlaceFields(primeiro), training_city: draft.training_city.trim() };
        } catch { /* fica só o nome */ } finally { clearTimeout(timer); }
      }
      Object.assign(perfil, sitio || { training_city: draft.training_city.trim(), training_lat: null, training_lon: null, training_altitude_m: null });
    } else if (apagado('local')) {
      Object.assign(perfil, { training_city: null, training_lat: null, training_lon: null, training_altitude_m: null });
    }
    // Só se mudou (5.ª revisão, médio 1): ia sempre, e gravava por cima da FC mudada noutro aparelho.
    const hr = parseNum(draft.resting_hr_bpm);
    if (mudou('resting_hr_bpm') && hr && !maus.resting_hr_bpm) perfil.resting_hr_bpm = Math.round(hr);
    else if (apagado('resting_hr_bpm')) perfil.resting_hr_bpm = null;

    /* «Já uso a app noutro dispositivo» sai antes do passo dos alertas: o push só fica ligado se a conta já o
       tinha, ou se este dispositivo subscreveu (19.ª crítica). Ligava-se sem subscrição nenhuma, e a Carol
       achava que podia avisar. */
    if (mudou('carol_push_enabled')) {
      perfil.carol_push_enabled = saida === 'skip' && !draft.push_subscribed
        ? profile?.carol_push_enabled === true
        : draft.carol_push_enabled !== false;
    }
    if (mudou('carol_welcome_enabled')) perfil.carol_welcome_enabled = draft.carol_welcome_enabled !== false;
    if (mudou('water_reminder_enabled')) perfil.water_reminder_enabled = !!draft.water_reminder_enabled;

    /* As notas primeiro, em paralelo; o perfil (que marca o arranque como feito) só no fim e só se elas
       ficaram (19.ª crítica, P1). Uma falha devolve false: o arranque fica aberto e diz-se. Repetir é
       seguro: uma nota que já lá está (23505) conta como guardada. */
    const notas = Array.isArray(coachNotes) ? coachNotes : [];
    /* Grava por cima da nota que a reentrada mostrou; sem ela, por cima da que uma tentativa anterior deste
       arranque já gravou (no formato dele: revisão da 19.ª, médio 18, mudar o objetivo entre tentativas
       deixava duas); senão junta uma nova. */
    const porCima = (id, category, note, doArranque) => {
      // Só por cima de uma nota que ainda tem o formato do arranque (3.ª revisão): mudada fora, não se reescreve.
      const antiga = (id ? notas.find((n) => n.id === id && doArranque(n.note)) : null)
        || notas.find((n) => n.category === category && doArranque(n.note));
      if (!antiga) return addCoachNote({ category, note });
      return antiga.note === note ? true : updateCoachNote(antiga.id, { note });
    };
    // Tirado de propósito na reentrada (5.ª revisão, médio 4): a nota do arranque sai, como o campo no Perfil.
    const tirarDoArranque = (id, category, doArranque) => {
      const antiga = (id ? notas.find((n) => n.id === id && doArranque(n.note)) : null)
        || notas.find((n) => n.category === category && doArranque(n.note));
      return antiga ? deleteCoachNote(antiga.id, profile?.id || null) : true;
    };
    const pedidos = [];
    // Os campos de cada pedido: confirmado, passam a ser o valor de referência (5.ª revisão, médio 2).
    const gruposDoPedido = [];
    const doObjetivo = (t) => OBJETIVOS.some((o) => eNotaDoObjetivo(t, o));
    const objetivo = OBJETIVOS.find((o) => o.key === draft.goal);
    // O objetivo não se apaga no arranque («Saltar» repõe o de agora): apaga-se na Memória.
    if (objetivo && mudou('goal')) {
      pedidos.push(porCima(draft.goal_note_id, 'objetivo_pessoal', objetivoNotaTexto(objetivo), doObjetivo));
      gruposDoPedido.push(['goal']);
    }
    const mausHabitos = weeklyHabitProblems(draft);
    const km = mausHabitos.weekly_km ? null : parseNum(draft.weekly_km);
    const dias = mausHabitos.days_per_week ? null : parseNum(draft.days_per_week);
    const doDisp = (t) => DISP_NOTA_RE.test(t || '');
    if ((km || dias) && (mudou('weekly_km') || mudou('days_per_week'))) {
      const partes = [km ? `${kmPt(km)} km por semana` : null, dias ? `${dias} ${dias === 1 ? 'dia' : 'dias'} por semana` : null].filter(Boolean);
      pedidos.push(porCima(draft.disp_note_id, 'disponibilidade', `No arranque declarou ${partes.join(', ')}.`, doDisp));
      gruposDoPedido.push(['weekly_km', 'days_per_week']);
    } else if (!km && !dias && !mausHabitos.weekly_km && !mausHabitos.days_per_week && (apagado('weekly_km') || apagado('days_per_week'))) {
      pedidos.push(tirarDoArranque(draft.disp_note_id, 'disponibilidade', doDisp));
      gruposDoPedido.push(['weekly_km', 'days_per_week']);
    }

    const lista = (Array.isArray(draft.coach_notes_list) ? draft.coach_notes_list : []).filter((n) => n?.note?.trim());
    const textos = new Set(lista.map((n) => n.note.trim().toLowerCase()));
    const ficam = new Set(lista.filter((n) => n.id).map((n) => n.id));
    const shownIds = new Set(Array.isArray(draft.notes_shown_ids) ? draft.notes_shown_ids : []);
    const mostradas = notas.filter((n) => n?.id && shownIds.has(n.id));
    for (const item of memoriasPorGuardar(draft, notas)) {
      pedidos.push(addCoachNote({ category: item.category || 'disponibilidade', note: item.note.trim() }));
    }
    /* Tirada da lista na reentrada, apaga-se (antes ficava). Só as que este arranque mostrou: nunca uma
       nota que o atleta não viu aqui. A mesma frase tirada e posta de novo fica. */
    for (const m of mostradas) {
      if (!ficam.has(m.id) && !textos.has(String(m.note || '').trim().toLowerCase())) {
        pedidos.push(deleteCoachNote(m.id, profile?.id || null));
      }
    }

    /* Cada gravação confirmada passa a ser o valor de referência do campo, e o rascunho grava-se logo (5.ª
       revisão, médio 2): com o perfil a falhar depois da nota do objetivo, voltar ao objetivo de antes
       contava como «intocado» e a nota ficava a do meio. */
    const confirmados = [];
    const fixarConfirmados = () => {
      if (!reentry || !draft._seed || !confirmados.length) return;
      const novos = Object.fromEntries(confirmados.map((g) => [g, valorDoCampo(draft, g)]));
      // Com o passo de agora, como o «Voltar» (revisão de 41f002db).
      flushPersistedFormDraft(draftKey, { ...draftReal, _step: draftComPasso._step, _passoDe: draftComPasso._passoDe, _seed: { ...draftReal._seed, ...novos } });
      setDraft((d) => (d._seed ? { ...d, _seed: { ...d._seed, ...novos } } : d));
    };
    const resultados = await sameAccount(Promise.all(pedidos.map((p) => Promise.resolve(p).catch(() => false))));
    resultados.forEach((ok, i) => { if (ok && gruposDoPedido[i]) confirmados.push(...gruposDoPedido[i]); });
    if (!resultados.every(Boolean)) { fixarConfirmados(); return false; }
    // Na reentrada o arranque já está feito: sem nada mudado no perfil, não há UPDATE nenhum.
    if (reentry && Object.keys(perfil).length === 0) { fixarConfirmados(); return true; }
    const ok = !!(await sameAccount(markOnboardingDone(perfil, { confirmar: true })));
    if (ok) enviadosSemRespostaRef.current.clear();
    else {
      Object.entries(CAMPOS_REENTRADA).forEach(([g, [col]]) => {
        if (col in perfil && !campoVazio(perfil[col])) enviadosSemRespostaRef.current.add(g);
      });
    }
    if (ok) confirmados.push(...Object.keys(CAMPOS_REENTRADA).filter((g) => (g === 'local' ? 'training_city' : g) in perfil));
    fixarConfirmados();
    return ok;
  }, [draftParaGravar, draftReal, draftComPasso._step, draftComPasso._passoDe, draftKey, profile, coachNotes, addCoachNote, updateCoachNote, deleteCoachNote, markOnboardingDone, reentry]);

  /* Grava a prova do passo 6 diretamente em race_events. Espelha o payload
     de Run/RunAgenda.jsx (handleSaveForm) nos campos que a BD tem como NOT
     NULL — incluindo o ritmo-alvo, que lá é calculado a partir do tempo e
     não é pedido duas vezes. O nível é o do perfil como ponto de partida: o
     nível POR PROVA existe para poder ser diferente, e o atleta pode mudá-lo
     depois no hub, mas obrigá-lo a declará-lo duas vezes no arranque era
     ruído. Devolve true se ficou gravada; se falhou, o formulário da prova
     abre pré-preenchido.
     O id nasce aqui e segue para esse formulário (`new_id`): uma gravação que
     chegou ao servidor e só perdeu a resposta não se repete. */
  const { get: idDaProva } = useClientRequestId();
  const gravarProva = useCallback(async () => {
    const userId = profile?.id;
    const distancia = parseNum(draft.race_distance_km);
    const objetivo = goalTimeText(draft.race_target_time);
    const tempoSegundos = parseDurationToSeconds(objetivo);
    if (!userId || !distancia) return false;
    /* Reabrir o arranque pelo Perfil (reentry) restaura o rascunho com os
       campos da prova ainda preenchidos — sem esta verificação, terminá-lo
       outra vez inseria uma segunda prova igual, e o atleta nem via o
       formulário para dar por isso. O par nome+data chega: é o que ele
       reconheceria como "a mesma prova". */
    const nome = draft.race_name.trim();
    if (provaExistente) return true;
    if (!tempoSegundos) return false;
    /* A prova que a reentrada mostrou e que foi mexida: grava-se por cima, pelo id (19.ª crítica, P1). */
    if (provaSemeada) {
      try {
        const mudancas = {
          name: nome,
          date: draft.race_date,
          location: draft.race_location.trim(),
          race_type: draft.race_type,
          distance_km: distancia,
          target_time: objetivo,
          target_time_seconds: tempoSegundos,
          target_pace_seconds_per_km: Math.round(tempoSegundos / distancia),
          elevation_gain_m: draft.race_type === 'trail' ? parseNum(draft.race_elevation_gain_m) : null,
        };
        // Numa jornada do Troféu estes três não se mudam (o trigger guard_cup_race_columns recusa-os).
        if (provaSemeada.cup_round_id) { delete mudancas.date; delete mudancas.location; delete mudancas.distance_km; }
        const { data, error } = await sameAccount(supabase.from('race_events').update(mudancas).eq('id', provaSemeada.id).eq('user_id', userId).select().single());
        if (error || !data) {
          console.warn('Não foi possível guardar a prova do arranque:', error);
          return false;
        }
        const { raceEvents: agora, setRaceEvents } = useAppStore.getState();
        setRaceEvents((agora || []).map((r) => (r.id === provaSemeada.id ? { ...r, ...data } : r)));
        return true;
      } catch (err) {
        console.warn('Não foi possível guardar a prova do arranque:', err);
        return false;
      }
    }
    try {
      const payload = {
        id: idDaProva(),
        user_id: userId,
        name: nome,
        date: draft.race_date,
        location: draft.race_location.trim(),
        race_type: draft.race_type,
        distance_km: distancia,
        target_time: objetivo,
        target_time_seconds: tempoSegundos,
        target_pace_seconds_per_km: Math.round(tempoSegundos / distancia),
        // Sem nível declarado fica null: 'iniciante' aqui tornava impossível
        // distinguir quem saltou a pergunta (phaseGuidance), e os números já
        // caem nele sozinhos (resolveExperienceLevel).
        experience_level: draft.experience_level || null,
        race_priority: 'a',
        elevation_gain_m: draft.race_type === 'trail' ? parseNum(draft.race_elevation_gain_m) : null,
        /* Sem `status`: deixa o default da coluna ('agendada'). Marcá-la
           'concluida' por a data ser passada criava uma prova concluída SEM
           corrida ligada, e essas são filtradas por completedRaces — o que
           cortava já a sequência no medalhão "A Sequência" a quem
           declarasse no arranque uma prova que já correu. O formulário da
           prova (Run/RunAgenda.jsx) também a grava como 'agendada'. */
      };
      const { data, error } = await sameAccount(supabase.from('race_events').insert(payload).select().single());
      // 23505: este id já lá está. Foi o outro toque que a gravou (toque duplo no fecho).
      const jaGravada = error?.code === '23505';
      if (!jaGravada && (error || !data)) {
        console.warn('Não foi possível gravar a prova do arranque:', error);
        return false;
      }
      const { raceEvents: agora, setRaceEvents } = useAppStore.getState();
      const naLista = (agora || []).some((r) => r.id === payload.id);
      if (!naLista) setRaceEvents([...(agora || []), data || { status: 'agendada', ...payload }]);
      return true;
    } catch (err) {
      console.warn('Não foi possível gravar a prova do arranque:', err);
      return false;
    }
  }, [profile, draft, provaExistente, provaSemeada, idDaProva]);

  /* Termina o arranque. `destino`:
     - 'home'  → Início. A prova do passo 6 já foi gravada aqui quando tinha
                 tudo (gravarProva); se falhou ou falta um obrigatório, o
                 formulário de Prova abre, pré-preenchido (também em 'coach').
     - 'coach' → separador Coach, e é a Carol que abre a conversa sobre o
                 plano que prometeu no arranque (intent onboarding_start).
     - 'skip'  → saída pelo "Já uso a app noutro dispositivo" do passo 1: marca
                 o arranque como feito sem levar ninguém a lado nenhum. */
  const entradasRef = useRef(0);
  const sessaoRef = useRef(Math.random().toString(36).slice(2));
  /* Ao fechar o arranque, as entradas dos passos saem do histórico (revisão do 16.º lote, M1): ficavam até
     8, e o «voltar» depois do fim não fazia nada outras tantas vezes; na reentrada, o histórico deixava de
     bater com a pilha da app. Recua-se de uma vez e espera-se pelo popstate antes de mudar de separador
     (o pushState seguinte já não cruza com o recuo, como no «+»). */
  const desfazendoRef = useRef(null);
  const desfazerEntradas = useCallback(() => new Promise((resolve) => {
    const n = entradasRef.current;
    if (n <= 0) { resolve(); return; }
    entradasRef.current = 0;
    const fim = () => { if (desfazendoRef.current === fim) { desfazendoRef.current = null; resolve(); } };
    desfazendoRef.current = fim;
    window.history.go(-n);
    setTimeout(fim, 800); // sem popstate (não devia acontecer), não fica preso
  }), []);
  const terminar = useCallback(async (destino) => {
    if (isSaving) return;
    /* Fica montado e com «A guardar…» até ao fim (19.ª crítica, P1): o arranque desaparecia logo, e o Início
       dizia «Vamos escolher a tua prova» durante a gravação. Se falhar, fica aqui, com o rascunho e o aviso. */
    setIsSaving(true);
    onSaving?.(true);
    setFalhaAoGuardar(false);
    let gravado = false;
    try {
      gravado = await gravar({ saida: destino });
    } catch (err) {
      console.warn('Não foi possível guardar o arranque:', err);
    }
    if (!gravado) {
      gravadoRef.current = false;
      setIsSaving(false);
      onSaving?.(false);
      setFalhaAoGuardar(true);
      return;
    }

    /* A prova declarada no passo 6 grava-se AQUI quando tem tudo o que a BD
       exige. Antes ia sempre abrir o formulário de criar prova por cima do
       fim do arranque — seis ecrãs de perguntas para acabar num sétimo
       formulário, com metade dos campos já respondidos (relatado pelo
       utilizador). Faltando algum obrigatório, o formulário continua a
       abrir, pré-preenchido, que é melhor do que perder a resposta. */
    let provaGravada = false;
    if (provaCompleta) {
      provaGravada = await gravarProva();
    }
    // A prova mostrada e mexida que não ficou: não se abre um formulário de criar (seria outra prova).
    if (provaSemeada && semeadaMexida && !provaGravada) {
      gravadoRef.current = false;
      setIsSaving(false);
      onSaving?.(false);
      setFalhaAoGuardar(true);
      return;
    }
    clearPersistedFormDraft(draftKey);
    setIsDirty(false);
    // Antes de mudar de separador: as entradas dos passos saem do histórico (revisão do 16.º lote, M1).
    await desfazerEntradas();

    if (destino === 'coach') {
      setActiveTab('coach');
      /* O arranque prometeu um plano e acabava sem nenhum: é ela que abre a
         conversa, já com tudo o que ele acabou de contar (ver
         Coach/Coach.jsx, onboarding_start). */
      setCoachIntent('onboarding_start');
    } else if (destino === 'home') {
      // Também na reentrada (17.ª crítica, P2): «Ver o Início primeiro» deixava no Perfil.
      setActiveTab('home');
    }
    /* Por gravar, o formulário abre nos dois destinos: a sair para a Carol, a
       prova perdia-se sem uma palavra (revisão da 12.ª crítica). O separador
       dela só se desenha ao fechar o formulário, e é aí que a conversa começa,
       já com a prova. Uma prova já marcada não se grava nem se abre outra vez. */
    if (destino !== 'skip' && temProva && !provaGravada && !provaExistente) {
      setRacePrefill({
        new_id: idDaProva(),
        name: draft.race_name.trim(),
        date: draft.race_date,
        distance_km: String(parseNum(draft.race_distance_km)),
        race_type: draft.race_type,
        location: draft.race_location.trim(),
        target_time: goalTimeText(draft.race_target_time),
        // O nível já dito no arranque (19.ª crítica, P2): o formulário pedia-o outra vez em «Escolhe...».
        ...(draft.experience_level ? { experience_level: draft.experience_level } : {}),
        // Completa e recusada pelo servidor: diz-se, em vez de abrir o formulário calado.
        ...(provaCompleta ? { notice: 'Não consegui guardar a prova. Confirma os dados e guarda outra vez.' } : {}),
        ...(draft.race_type === 'trail' && draft.race_elevation_gain_m !== ''
          ? { elevation_gain_m: String(draft.race_elevation_gain_m) }
          : {}),
      });
      setOpenCreationMode('race');
    }
    setIsSaving(false);
    onDone?.();
  }, [isSaving, gravar, gravarProva, reentry, temProva, provaCompleta, provaExistente, provaSemeada, semeadaMexida, draftKey, onSaving, draft, idDaProva, setActiveTab, setCoachIntent, setOpenCreationMode, setRacePrefill, onDone, desfazerEntradas]);

  /* O passo seguinte entra do lado de onde se vem — da direita a avançar,
     da esquerda a recuar — com a mesma entrada dos separadores (tabEnter,
     --dur-tab-content). */
  const [sentido, setSentido] = useState(1);
  const avancar = () => { setSentido(1); setStep((s) => Math.min(LAST_STEP, s + 1)); };
  /* As notificações vêm ligadas: sem um toque no interruptor, é o «Continuar» que subscreve
     (18.ª crítica, P1). Recusado, grava-se desligado e o resumo di-lo. */
  // A memória escrita e não juntada com o + (19.ª crítica, P2): «Continuar» junta-a; perdia-se.
  const continuarMemorias = () => {
    const texto = String(draft.nota_pendente || '').trim();
    // Uma memória que a BD recusaria fica no campo, com a frase (revisão da 19.ª, grave 6).
    if (texto && memoriaProblema(texto)) {
      set('nota_pendente_mostrar', true);
      setTimeout(() => document.querySelector('input[aria-label="Nova memória"]')?.focus(), 0);
      return;
    }
    if (texto) {
      const lista = draft.coach_notes_list || [];
      if (!lista.some((n) => String(n.note).toLowerCase() === texto.toLowerCase())) {
        set('coach_notes_list', [...lista, { category: draft.nota_pendente_cat || 'disponibilidade', note: texto }]);
      }
      set('nota_pendente', '');
    }
    avancar();
  };
  const sairDosAlertas = () => {
    if (draft.carol_push_enabled !== false && !draft.push_subscribed) {
      // O pedido ao browser sai já, com o toque; a resposta chega antes do resumo, e avança-se sem esperar.
      ensurePushSubscription().then(respostaDoPush);
    }
    avancar();
  };
  // Um valor impossível não passa do seu passo (9.ª e 10.ª críticas); o erro sai ao corrigir.
  const [passoComErros, setPassoComErros] = useState(null);
  const problemas = (() => {
    switch (STEP_KEYS[step]) {
      case 'quem-es': return {
        ...(draft.display_name && !draft.display_name.trim() ? { display_name: 'Escreve o teu nome, ou deixa o campo vazio.' } : {}),
        ...profileValueProblems(draft, profile),
      };
      case 'objetivo': return draft.goal ? {} : { goal: 'Escolhe um objetivo, ou toca em «Saltar».' };
      case 'como-corres': return { ...(draft.experience_level ? {} : { experience_level: 'Escolhe há quanto tempo corres, ou toca em «Saltar».' }), ...weeklyHabitProblems(draft) };
      case 'prova': return { ...faltasDaProva, ...problemasDaProva };
      default: return {};
    }
  })();
  /* Um número que não se lê («1,200» km por semana, 14.ª crítica, P2) travava o «Continuar» sem uma
     palavra: a frase só aparecia ao sair do campo. Entra nos erros do passo, como os outros. */
  const erros = passoComErros === step ? { ...problemas, ...naoLidos } : undefined;
  const resumoDosErros = (() => {
    const chaves = Object.keys(erros || {});
    if (!chaves.length) return null;
    // Pela ordem do ecrã; o que não tem campo à vista fica no fim.
    const noEcra = [...(scrollRef.current?.querySelectorAll('[id^="arr-"]') || [])].map((el) => el.id.slice(4));
    const ordem = [...noEcra.filter((k) => chaves.includes(k)), ...chaves.filter((k) => !noEcra.includes(k))];
    const nome = (k) => {
      const el = scrollRef.current?.querySelector(`#arr-${k}`);
      const etiqueta = el?.labels?.[0]?.textContent || el?.getAttribute?.('aria-label');
      return NOMES_DOS_CAMPOS[k] || (etiqueta ? labelInSentence(etiqueta) : 'um campo');
    };
    return { texto: fieldsSummary(ordem.map((k) => ({ name: nome(k), missing: !String(draft[k] ?? '').trim() })), { evenOne: true }), varios: ordem.length > 1 };
  })();
  /* «Saltar» é passar à frente, não apagar. No primeiro arranque esvazia os campos do passo (ou os que têm
     problema), como sempre. Na reentrada (5.ª revisão) repõe nesses os valores de agora e avança: nada se
     envia nem se apaga por ter saltado. Os km escritos com o nível por escolher ficam (o «Saltar» é a única
     saída aí). Para apagar, esvazia-se o próprio campo; o objetivo e a experiência apagam-se na Memória ou
     no Perfil. */
  const saltar = (campos) => {
    if (reentry && draft._seed) {
      // Também os ilegíveis deste passo: voltam ao valor de agora.
      const doPasso = Object.keys(draft._ilegivel || {}).filter((k) => scrollRef.current?.querySelector(`#arr-${k}`));
      for (const k of new Set([...campos, ...doPasso])) if (k in draft._seed) { set(k, draft._seed[k]); marcarIlegivel(k, null); }
    } else {
      for (const k of campos) set(k, '');
    }
    avancar();
  };
  // Uma data por acabar («12/__/1990»): o browser entrega-a vazia, e trava como um número que não se lê.
  const dataPorAcabar = (el) => (el.type === 'date' && el.validity?.badInput ? recordDateProblem('') : null);
  const continuar = () => {
    const campos = [...(scrollRef.current?.querySelectorAll('input[id^="arr-"]') || [])];
    const ilegivel = badFieldIn(scrollRef.current)?.el || campos.find(dataPorAcabar); // um número que não se lê
    if (!ilegivel && !Object.keys(problemas).length) { setPassoComErros(null); avancar(); return; }
    setPassoComErros(step);
    setNaoLidos(Object.fromEntries(campos
      .filter((el) => unreadableText(el) || dataPorAcabar(el)).map((el) => [el.id.slice(4), unreadableText(el) || dataPorAcabar(el)])));
    // O primeiro pela ordem do ecrã (12.ª crítica), ao centro: a barra do fundo tapava o campo (11.ª crítica, P1).
    const primeiro = [...(scrollRef.current?.querySelectorAll('[id^="arr-"]') || [])].find((el) => el === ilegivel || problemas[el.id.slice(4)]);
    focusMissingField(primeiro || ilegivel);
  };
  /* O foco vai para o título do passo novo (menores da 9.ª crítica): ficava no botão que saiu, ou no
     topo da página, e o leitor de ecrã não dizia que o passo mudou. */
  const passoAnterior = useRef(step);
  /* A reentrada pelo Perfil abria com o foco no body, e fechar pelo voltar deixava-o lá (18.ª crítica, P2):
     ao abrir, o foco vai ao título; ao fechar, volta a quem abriu, se o foco se perdeu. */
  useEffect(() => {
    const quemAbriu = document.activeElement;
    if (reentry) {
      const h1 = scrollRef.current?.querySelector('h1');
      if (h1) { h1.setAttribute('tabindex', '-1'); h1.focus({ preventScroll: true }); }
    }
    return () => {
      setTimeout(() => {
        const a = document.activeElement;
        if (a && a !== document.body && a.isConnected) return;
        if (quemAbriu && quemAbriu !== document.body && quemAbriu.isConnected) quemAbriu.focus({ preventScroll: true });
      }, 0);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (passoAnterior.current === step) return;
    passoAnterior.current = step;
    const h1 = scrollRef.current?.querySelector('h1');
    if (!h1) return;
    h1.setAttribute('tabindex', '-1');
    h1.focus({ preventScroll: true });
  }, [step]);
  // «Quem és» sem nada do que entra nas contas: diz-se no passo seguinte o que fica por calcular, sem travar ninguém.
  // Também com um só em falta (11.ª crítica): o nascimento vazio passava sem uma palavra.
  const emFalta = [['birth_date', 'a data de nascimento'], ['height_cm', 'a altura'], ['weight_kg', 'o peso']]
    .filter(([k]) => !String(draft[k] ?? '').trim()).map(([, n]) => n);
  const semDadosDeContas = emFalta.length > 0;
  /* Enquanto grava, os dois «Voltar» ficam travados (20.ª crítica, P2): recuar abria o passo da prova
     editável, o que se escrevia perdia-se e gravava-se o de antes, sem aviso. */
  const savingRef = useRef(false);
  savingRef.current = isSaving;
  const recuar = () => {
    if (savingRef.current) return;
    if (step === PRIMEIRO) {
      /* Sair pelo «Voltar» guarda o que se escreveu (revisão 2 da 19.ª): apagava-o calado. A prova de um
         rascunho antigo já não se grava por cima da de agora (race_seed, em mergeOnboardingDraft). Grava-se
         já (3.ª revisão): à espera do debounce, sair logo depois de escrever perdia a última alteração. */
      // Com o passo de agora (revisão de 41f002db): o `draft` trazia o _step do rascunho reposto, e voltar ao arranque
      // reabria no passo de onde se tinha recuado.
      if (isDirty) flushPersistedFormDraft(draftKey, draftComPasso);
      if (entradasRef.current > 0) desfazerEntradas().then(() => onDone?.()); else onDone?.();
      return;
    }
    setSentido(-1);
    setStep((s) => Math.max(PRIMEIRO, s - 1));
  };
  /* O «voltar» do telemóvel recua um passo, e não sai da app (16.ª crítica, P2): uma entrada no
     histórico por passo. As entradas só se empilham (nunca history.back(), que cruzava com o pushState
     seguinte, como no «+»): o «Voltar» do ecrã deixa a do passo de sobra, e o avançar seguinte reusa-a.
     Sempre há pelo menos tantas entradas como o passo; no primeiro, uma de sobra só se gasta. */
  useEffect(() => {
    if (step - PRIMEIRO > entradasRef.current) {
      for (let i = entradasRef.current; i < step - PRIMEIRO; i += 1) window.history.pushState(navState({ ironcoachNav: false, ironcoachArranque: i + 1, sessao: sessaoRef.current }), '');
      entradasRef.current = step - PRIMEIRO;
    }
  }, [step]);
  // O rascunho de agora, para o «voltar» do telemóvel no primeiro passo (o efeito abaixo monta uma vez).
  const rascunhoAgoraRef = useRef(null);
  rascunhoAgoraRef.current = { draft: draftComPasso, isDirty, draftKey };
  useEffect(() => {
    /* Pelo intercetor da pilha da app (4.ª revisão, grave), que pergunta antes de tudo: true, era nosso. */
    const onPop = () => {
      // O recuo do fecho (desfazerEntradas): é nosso, a app não o vê.
      if (desfazendoRef.current) { desfazendoRef.current(); return true; }
      // A gravar: fica no passo; a entrada que o browser gastou volta.
      if (savingRef.current && entradasRef.current > 0) {
        window.history.pushState(navState({ ironcoachNav: false, ironcoachArranque: entradasRef.current, sessao: sessaoRef.current }), '');
        return true;
      }
      if (entradasRef.current <= 0) {
        /* Nada nosso: o voltar é o da app, e sai do arranque. Grava-se o rascunho já, como no botão «Voltar»
           (5.ª revisão): à espera do debounce, perdia-se a última alteração. */
        const agora = rascunhoAgoraRef.current;
        if (agora?.isDirty && !gravadoRef.current) flushPersistedFormDraft(agora.draftKey, agora.draft);
        return false;
      }
      entradasRef.current -= 1;
      setStep((s) => {
        if (s > PRIMEIRO) setSentido(-1);
        return Math.max(PRIMEIRO, s - 1);
      });
      return true;
    };
    setPopInterceptor(onPop);
    // Sem a pilha da app montada (o arranque sozinho), ouve ele.
    const sozinho = () => { if (!appListensToPop()) onPop(); };
    window.addEventListener('popstate', sozinho);
    return () => {
      clearPopInterceptor(onPop);
      window.removeEventListener('popstate', sozinho);
      // Saiu-se sem desfazer as entradas (pela barra, a meio da reentrada): ficam mortas, e o «voltar» salta-as.
      if (entradasRef.current > 0 && !desfazendoRef.current) markEntriesDead(sessaoRef.current);
    };
  }, []);

  /* ── cabeçalho contextual ─────────────────────────────────────────────
     "Voltar" + barra de progresso de 6 segmentos + "n/6", como o mock. O
     primeiro passo não o mostra, e o fecho mostra só o "Voltar", para corrigir o que o resumo diz;
     na reentrada pelo Perfil, o primeiro passo ganha o "Voltar" à mesma,
     porque aí há mesmo para onde voltar. */
  const mostraProgresso = step > 0 && step < LAST_STEP;
  const mostraVoltar = step > 0 || reentry;

  const corpo = (() => {
    switch (STEP_KEYS[step]) {
      case 'carol': return <StepCarol />;
      case 'quem-es': return <StepQuemEs draft={draft} set={set} errors={erros} />;
      case 'objetivo': return (
        <>
          {semDadosDeContas && (
            <p role="status" data-testid="arr-aviso-vazio" className="v2-arr-why" style={{ margin: '0 0 16px' }}>
              No passo 1 {emFalta.length > 1 ? 'ficaram' : 'ficou'} por preencher {juntar(emFalta)}. Sem {emFalta.length > 1 ? 'esses dados' : 'esse dado'}, as calorias e as zonas de treino não se calculam bem. Volta atrás, ou preenche depois no Perfil.
            </p>
          )}
          <StepObjetivo draft={draft} set={set} errors={erros} />
        </>
      );
      case 'como-corres': return <StepComoCorres draft={draft} set={set} errors={erros} />;
      case 'como-comes': return <StepComoComes draft={draft} set={set} />;
      case 'memorias': return <StepMemorias draft={draft} set={set} />;
      case 'alertas': return <StepAlertas draft={draft} set={set} contaComPush={contaComPush} />;
      case 'prova': return <StepProva draft={draft} set={set} carolNote={problemasDaProva.race_date ? null : notaProva} reaction={Object.keys(problemasDaProva).length ? null : reactToRace(draft, semanas)} errors={erros} cupLocked={!!provaSemeada?.cup_round_id} />;
      default: return <StepFecho titulo={tituloFecho} resumo={resumo} semanas={temProva ? semanas : null} raceName={temProva ? draft.race_name.trim() : ''} />;
    }
  })();

  const barra = (() => {
    switch (STEP_KEYS[step]) {
      case 'carol':
        return (
          <Barra style={{ flexDirection: 'column', alignItems: 'stretch', gap: 4 }}>
            {falhaAoGuardar && <FalhaAoGuardar />}
            <PrimaryButton onClick={avancar}>Vamos a isso</PrimaryButton>
            <GhostButton aria-disabled={isSaving || undefined} onClick={() => terminar('skip')}>
              {isSaving ? 'A guardar…' : 'Já uso a app noutro dispositivo'}
            </GhostButton>
          </Barra>
        );
      case 'quem-es':
        return (
          <Barra>
            <div className="flex-1 min-w-0"><PrimaryButton onClick={continuar}>Continuar</PrimaryButton></div>
          </Barra>
        );
      case 'objetivo':
        return (
          <Barra>
            <div className="flex-1 min-w-0"><PrimaryButton onClick={continuar}>Continuar</PrimaryButton></div>
            <GhostButton onClick={() => saltar(['goal'])}>Saltar</GhostButton>
          </Barra>
        );
      case 'como-corres':
        return (
          <Barra>
            <div className="flex-1 min-w-0"><PrimaryButton onClick={continuar}>Continuar</PrimaryButton></div>
            <GhostButton onClick={() => saltar(Object.keys(problemas))}>Saltar</GhostButton>
          </Barra>
        );
      case 'como-comes': {
        /* Com opções ou notas escritas, «Como tudo» apagava-as sem aviso (17.ª crítica, P1), mesmo uma
           alergia: só aparece com o passo ainda em branco. */
        const disseAlgo = (draft.dietary_restrictions || []).length > 0 || !!draft.dietary_notes?.trim();
        return (
          <Barra>
            <div className="flex-1 min-w-0"><PrimaryButton onClick={() => { set('eats_everything', false); avancar(); }}>Continuar</PrimaryButton></div>
            {!disseAlgo && (
              <GhostButton onClick={() => { set('dietary_restrictions', []); set('dietary_notes', ''); set('eats_everything', true); avancar(); }}>
                Como tudo
              </GhostButton>
            )}
          </Barra>
        );
      }
      case 'memorias':
        return (
          <Barra>
            <div className="flex-1 min-w-0"><PrimaryButton onClick={continuarMemorias}>Continuar</PrimaryButton></div>
            {/* Com memórias na lista, «Saltar» guardava-as na mesma (18.ª crítica, P2): sai. */}
            {!(draft.coach_notes_list || []).length && !String(draft.nota_pendente || '').trim() && <GhostButton onClick={avancar}>Saltar</GhostButton>}
          </Barra>
        );
      case 'alertas':
        return (
          <Barra>
            <div className="flex-1 min-w-0"><PrimaryButton onClick={sairDosAlertas}>Continuar</PrimaryButton></div>
          </Barra>
        );
      case 'prova':
        return (
          <Barra style={{ flexDirection: 'column', alignItems: 'stretch', gap: 4 }}>
            <PrimaryButton onClick={continuar}>
              Continuar
            </PrimaryButton>
            {/* Uma prova que já está marcada não tem nada para saltar: «Continuar» deixa-a como está. */}
            {!provaExistente && <GhostButton onClick={() => {
              // Sem a prova mostrada também (revisão da 19.ª, grave 4): ficava o id, e o fecho falhava sempre.
              set('race_id', null);
              set('race_name', '');
              set('race_date', '');
              set('race_distance_km', '');
              set('race_location', '');
              set('race_target_time', '');
              set('race_elevation_gain_m', '');
              avancar();
            }}>
              {provaComecada ? 'Saltar sem marcar esta prova' : 'Ainda não tenho prova marcada'}
            </GhostButton>}
          </Barra>
        );
      case 'fecho':
        return (
          <Barra style={{ flexDirection: 'column', alignItems: 'stretch', gap: 4 }}>
            {/* O destino principal é o chat, não a Home: o arranque promete
                um plano ("escrevo o plano, tu decides") e acabava sem plano
                nenhum e sem conversa — o atleta ficava à espera de algo que
                não vinha (relatado pelo utilizador). Quem quiser ver a app
                primeiro continua a poder ir para o Início. */}
            {falhaAoGuardar && <FalhaAoGuardar />}
            {/* aria-disabled, e não disabled: o foco fica no botão enquanto guarda. */}
            <PrimaryButton aria-disabled={isSaving || undefined} onClick={() => terminar('coach')}>
              {isSaving ? 'A guardar…' : <><Sparkles size={17} /> Combinar o meu plano</>}
            </PrimaryButton>
            <GhostButton aria-disabled={isSaving || undefined} onClick={() => terminar('home')}>
              Ver o Início primeiro
            </GhostButton>
          </Barra>
        );
      default:
        return (
          <Barra>
            <div className="flex-1 min-w-0"><PrimaryButton onClick={continuar}>Continuar</PrimaryButton></div>
          </Barra>
        );
    }
  })();

  return (
    <div
      data-testid="onboarding"
      data-step={STEP_KEYS[step]}
      // O anel de foco de todo o arranque é o da v2 (--v2-focus, o ciano dela): a regra global
      // *:focus-visible lê-o de --focus-ring, posto em .v2-arr-onb.
      className="v2-arr v2-arr-onb fixed inset-0 flex flex-col"
    >
      {(mostraVoltar || mostraProgresso) && (
        <div className="v2-arr-top">
          <button type="button" aria-label="Voltar" aria-disabled={isSaving || undefined} onClick={recuar} className="v2-arr-back">
            <ChevronLeft size={22} />
          </button>
          {mostraProgresso && (
            <>
              <div
                className="v2-arr-prog"
                role="progressbar"
                aria-valuemin={1}
                aria-valuemax={TOTAL_PASSOS}
                aria-valuenow={step}
                aria-label="Progresso do arranque"
                aria-valuetext={`Passo ${step} de ${TOTAL_PASSOS}`}
              >
                {Array.from({ length: TOTAL_PASSOS }, (_, i) => (
                  <span key={i} aria-hidden="true" className={i < step ? 'is-done' : undefined} />
                ))}
              </div>
              <span className="v2-arr-count v2-num" aria-hidden="true">
                {step}/{TOTAL_PASSOS}
              </span>
            </>
          )}
        </div>
      )}

      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto flex flex-col mx-auto w-full max-w-md"
        style={{
          padding: mostraProgresso ? '88px 20px 130px' : '74px 24px 140px',
          boxSizing: 'border-box',
          /* Com o teclado aberto, o campo em uso ficava por baixo de «Continuar» (21.ª crítica, n.º 6): o que se rola
             até ele para acima da barra (--action-bar-h, ActionBar.jsx). */
          scrollPaddingBottom: 'calc(var(--action-bar-h, 0px) + 16px)',
        }}
        // E ao focar um campo, ele vem à vista quando o teclado abre (keepVisible, como nos registos).
        onFocusCapture={(e) => { if (e.target?.matches?.('input:not([type=checkbox]):not([type=radio]), textarea, select')) keepVisible(e.target); }}
      >
        <div
          key={step}
          className="tab-enter flex-1 flex flex-col"
          style={{ '--tab-enter-from': `${sentido * 14}px` }}
        >
          <IlegiveisContext.Provider value={ilegiveisCtx}>{corpo}</IlegiveisContext.Provider>
        </div>
      </div>

      <ResumoDosErros.Provider value={resumoDosErros}>{barra}</ResumoDosErros.Provider>
    </div>
  );
}
