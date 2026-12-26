import React, { createContext, useContext, useEffect, useId, useRef, useState } from 'react';
import { useFeature } from '../../utils/features';
import {
  Eye, PenLine, Clock, Trophy, TrendingUp, Heart, RotateCcw,
  Check, House, Lightbulb, Bell, MessageSquare, Droplets,
  Plus, Trash2, Moon, CalendarDays, BedDouble, Stethoscope, Briefcase, Baby
} from 'lucide-react';
import CarolIcon from '../Coach/CarolIcon';
import CoachAvatar from '../Coach/CoachAvatar';
import { DIETARY_RESTRICTIONS, toggleRestriction, normalizeRestrictions } from '../../utils/diet';
import { prefersReducedMotion, typingDelayFor } from '../../utils/coachBubbles';
import { firstName, reactToGoal, reactToRunning, reactToFood } from './carolReactions';
import { todayISO } from '../../lib/utils';
import { raceGoalProblem, weeklyHabitProblems } from '../../utils/plausibleValues';
import { numberFromText, numberTextProblem, unitKey } from '../../utils/numberText';
import { FieldInput, unreadableText, useNumberText } from '../shared/registration/Field';
import { ensurePushSubscription } from '../../lib/push';
import { searchTrainingPlaces, trainingPlaceFields } from '../../utils/trainingPlace';
import '../../styles/v2-components.css';
import '../../styles/v2-arranque.css';
import '../../styles/v2-perfil.css';

/* Os ecrãs do arranque (os passos + o fecho), recriados a partir da secção "Onboarding · o
   arranque" de specs/design-handoff-2026-09/design/"IronCoach - App.dc.html". No Design v2 (lote 2
   da migração) as peças são as de v2-arranque.css (.v2-arr-*): secções planas sobre o fundo, um
   painel por grupo, raio 8, sem gradientes nem sombras, rótulos em frase.

   Aqui só vive o CORPO de cada passo: o cabeçalho (Voltar + barra de progresso), a barra de ação
   e toda a persistência estão em Onboarding.jsx. Estes componentes não sabem gravar nada:
   recebem `draft` e `set`. */

/* ── primitivas ──────────────────────────────────────────────────────────── */

/* Cabeçalho da Carol de cada passo: o rosto + «Carol» (CAROL.md §4: ela aparece no cabeçalho de
   cada passo do onboarding), o título e a explicação do porquê da pergunta. */
export function CarolHead({ title, children, mood = 'neutral' }) {
  return (
    <>
      <div className="v2-arr-who">
        <CoachAvatar size={30} mood={mood} />
        <span>Carol</span>
      </div>
      <h1 className="v2-arr-h">{title}</h1>
      <p className="v2-arr-why">{children}</p>
    </>
  );
}

/* A nota da Carol no fim do passo: o traço dela à esquerda. Um por passo, como o mock. */
export function CarolNote({ children, style, reacting = false }) {
  return (
    <div
      data-testid="carol-note"
      data-reacting={reacting ? 'true' : undefined}
      className={`v2-arr-say${reacting ? ' is-reacting' : ''}`}
      style={style}
    >
      <i aria-hidden="true" />
      {/* Quando responde ao atleta, a nota ganha a tinta principal: deixou de ser a explicação
          do passo e passou a ser ela a falar com ele. */}
      <p>{children}</p>
    </div>
  );
}

function FieldLabel({ children }) {
  return <span className="v2-arr-label">{children}</span>;
}

/* O texto que não se leu, por campo (5.ª revisão): o rascunho guarda-o à parte (_ilegivel), para «vazio»
   e «ilegível» não serem o mesmo. Um ilegível nunca se grava nem conta como apagado, e ao voltar ao passo
   ou reabrir o arranque o campo mostra-o, com a sua frase. `marcar(campo, texto | null)`. */
export const IlegiveisContext = createContext(null);

/* Campo real: <input>/<select>/<textarea>, nunca uma <div> a fazer de campo (auditoria UX/UI,
   achado 11). 48 px de caixa; o poço e o foco são os do v2. `narrow` dá-lhe a largura fixa de
   112 px dentro de uma .v2-arr-row (a altura, a FC). */
export function Field({ label, as = 'input', suffix, narrow = false, className = '', style, error: formError = null, onBlur, onInput, number, ...rest }) {
  // A unidade do campo é a do sufixo: «12 kg» na distância não passa por 12 km (revisão do 16.º lote, B1).
  const unit = typeof suffix === 'string' ? unitKey(suffix) : null;
  const ilegiveis = useContext(IlegiveisContext);
  const campo = typeof rest.id === 'string' && rest.id.startsWith('arr-') ? rest.id.slice(4) : null;
  const textoGuardado = number && campo ? ilegiveis?.textos?.[campo] || null : null;
  const marcar = campo && ilegiveis?.marcar ? (texto) => ilegiveis.marcar(campo, texto) : null;
  // Um número: o valor lido vai ao rascunho, e o texto que não se leu fica à parte.
  const aoMudarNumero = marcar && number && rest.onChange
    ? (e) => { rest.onChange(e); marcar(e.target.value === '' && String(e.target.text ?? '').trim() ? e.target.text : null); }
    : rest.onChange;
  const numberProps = useNumberText(number, rest.value, aoMudarNumero, textoGuardado, unit);
  /* Uma data incompleta («12/__/1990») chega vazia, como apagada: marca-se enquanto o browser a tiver por
     acabar, para nada se gravar nem apagar com ela. O onChange vai sempre: sem ele, o React repunha a data
     antiga a meio da escrita por segmentos (30/04/1990 + «3112» dava 12/04/1990). */
  const aoMudarData = marcar && rest.type === 'date' && rest.onChange
    ? (e) => { marcar(e.target.value === '' && e.target.validity?.badInput ? 'data incompleta' : null); rest.onChange(e); }
    : null;
  /* Uma data marcada não sobrevive a sair do passo (7.ª revisão): o input de data não mostra o que ficou meio
     escrito, e vazio à vista tocar e sair tirava a marca e apagava a data gravada. Ao montar (voltar ao
     passo, reabrir, recarregar) repõe-se a data de agora, ou vazio no primeiro arranque. */
  const dataMarcada = !!(aoMudarData && ilegiveis?.textos?.[campo]);
  useEffect(() => { if (dataMarcada) ilegiveis.repor?.(campo); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const errorId = useId();
  // «10-5» num campo numérico chega vazio: diz-se ao sair do campo, como nos registos (11.ª crítica, P2).
  // O que voltou do rascunho ainda por ler diz-se logo.
  const [bad, setBad] = useState(() => (textoGuardado ? numberTextProblem(number, textoGuardado, unit) : null));
  // «abc» na distância não está por preencher (13.ª crítica, P3): em vez de «Indica a distância», diz-se como se escreve.
  const ilegivel = number && formError && numberFromText(number, numberProps.value, unit) === null;
  const error = bad || (ilegivel ? numberTextProblem(number, numberProps.value, unit) : formError);
  const El = as;
  const multiline = as === 'textarea';
  return (
    // O erro fica fora do <label>: lá dentro entrava no nome do campo.
    <div className={`v2-arr-field${narrow ? ' is-narrow' : ''} ${className}`.trim()} style={style}>
    <label style={{ display: 'block' }}>
      {label && <FieldLabel>{label}</FieldLabel>}
      <span className="v2-arr-field-wrap" style={{ display: 'block' }}>
        <El
          {...rest}
          {...(aoMudarData ? { onChange: aoMudarData } : {})}
          {...numberProps}
          onBlur={(e) => { if (aoMudarData && !e.currentTarget.validity?.badInput) marcar(null); setBad(unreadableText(e.currentTarget)); onBlur?.(e); }}
          onInput={(e) => { setBad(null); onInput?.(e); }}
          rows={multiline ? 3 : undefined}
          className={`v2-arr-ctl${suffix ? ' has-suffix' : ''}`}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
        />
        {suffix && (
          <span className="v2-arr-suffix">
            {/* Dentro da <label>: sem a vírgula o nome do campo era «Alturacm» (12.ª crítica). */}
            <span className="sr-only">, </span>{suffix}
          </span>
        )}
      </span>
    </label>
    {/* Sem role="alert" (14.ª crítica, P3): o «Continuar» leva o foco ao campo, que a lê pelo aria-describedby; com os dois, ouvia-se duas vezes. */}
    {error && <p id={errorId} className="v2-arr-err">{error}</p>}
    </div>
  );
}

const TONE_CLASS = { race: ' is-race', run: ' is-run' };

/* Opção de escolha única (passos 3 e 4). É um <button> com aria-pressed, não uma <div>, para o
   teclado e o leitor de ecrã o tratarem como o controlo que é. Alvo ≥ 56 px. */
export function OptionCard({ id, icon, title, description, selected, tone = 'coach', onClick, describedBy }) {
  return (
    <button
      id={id}
      aria-describedby={describedBy}
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`v2-arr-opt${TONE_CLASS[tone] || ''}`}
    >
      {icon && <span className="v2-arr-opt-ic" aria-hidden="true">{icon}</span>}
      <span className="v2-arr-opt-txt">
        <b>{title}</b>
        <span>{description}</span>
      </span>
      {selected && (
        <span className="v2-arr-opt-ok" aria-hidden="true">
          <Check size={13} strokeWidth={3} />
        </span>
      )}
    </button>
  );
}

/* A nota que responde. Enquanto não há resposta, mostra a nota do passo (`children`); quando o
   atleta escolhe ou escreve, a Carol "lê" (os três pontos do "a escrever…" do chat, 600 a 900 ms,
   CAROL.md §5) e responde com o que acha dessa resposta (carolReactions.js). O compasso também
   serve de travão: a escrever um número, ela só fala quando o atleta pára.
   prefers-reduced-motion: responde de imediato, sem os pontos.
   Quem usa leitor de ecrã ouve-a responder: a região só é aria-live quando o que lá está é a
   resposta dela; o "a escrever…" e a nota do passo (que no passo 6 muda a cada tecla) não são
   anunciados. */
export function CarolReply({ reaction, children, style }) {
  const text = reaction?.text || null;
  const [shown, setShown] = useState(text);
  const [typing, setTyping] = useState(false);
  const primeira = useRef(true);

  useEffect(() => {
    // Ao montar (reentrada com respostas já dadas) responde logo: ela não está a ler nada de novo.
    if (primeira.current) { primeira.current = false; return undefined; }
    if (!text || prefersReducedMotion()) { setTyping(false); setShown(text); return undefined; }
    setTyping(true);
    const t = setTimeout(() => { setTyping(false); setShown(text); }, typingDelayFor(text));
    return () => clearTimeout(t);
  }, [text]);

  let corpo = null;
  if (typing) {
    corpo = (
      <span aria-hidden="true" className="v2-arr-typing">
        <span>a escrever…</span>
        <span className="inline-flex items-center gap-1" aria-hidden="true">
          <span className="coach-typing-dot" />
          <span className="coach-typing-dot" style={{ animationDelay: '150ms' }} />
          <span className="coach-typing-dot" style={{ animationDelay: '300ms' }} />
        </span>
      </span>
    );
  } else if (shown) {
    corpo = <span key={shown} className="fade-in" style={{ display: 'block' }}>{shown}</span>;
  } else if (children) {
    corpo = children;
  }

  return (
    <div aria-live={shown && !typing ? 'polite' : 'off'} className="shrink-0">
      {corpo && <CarolNote style={style} reacting={!!shown && !typing}>{corpo}</CarolNote>}
    </div>
  );
}

/* ── 1 · Quem é a Carol ──────────────────────────────────────────────────── */

const PROMESSAS = [
  { icon: <Eye size={18} />, title: 'Vejo tudo o que registas', text: 'Corridas, ginásio, refeições, peso. É com isso que percebo se estás no caminho certo.' },
  { icon: <PenLine size={18} />, title: 'Escrevo o plano, tu decides', text: 'Proponho a semana de treino e as refeições. Aceitas, recusas ou pedes outra coisa.' },
  { icon: <Clock size={18} />, title: 'Estou sempre a um toque', text: 'No separador Carol, a qualquer hora. Pergunta o que quiseres, mesmo a meio de uma corrida.' },
];

export function StepCarol() {
  return (
    <>
      <div className="v2-arr-face">
        <CoachAvatar size={76} />
      </div>
      <h1 className="v2-arr-h is-center" style={{ marginTop: 22 }}>
        Olá. Sou a Carol,<br />a tua treinadora.
      </h1>
      <p className="v2-arr-why is-center">
        Acompanho-te do primeiro treino até à linha de meta. Escrevo o plano, ajusto-o quando a semana corre mal, e digo-te o que comer para o aguentar.
      </p>

      <div className="v2-arr-promises">
        {PROMESSAS.map((p) => (
          <div key={p.title}>
            <span className="v2-arr-ic is-coach" aria-hidden="true">{p.icon}</span>
            <div className="v2-arr-txt">
              <b>{p.title}</b>
              <span>{p.text}</span>
            </div>
          </div>
        ))}
      </div>

      <CarolNote style={{ marginTop: 24 }}>
        Para começar preciso de te conhecer. São sete passos, dois minutos. Explico sempre porque pergunto.
      </CarolNote>
    </>
  );
}

/* ── 2 · Quem és ─────────────────────────────────────────────────────────── */

export function StepQuemEs({ draft, set, errors = {} }) {
  return (
    <>
      <CarolHead title="Diz-me quem és.">
        A idade e a altura entram no cálculo das calorias e das zonas de treino. Sem isto, qualquer plano meu seria um palpite.
      </CarolHead>

      <div className="v2-arr-stack" style={{ marginTop: 24 }}>
        <Field
          label="Como te chamo?"
          type="text"
          autoComplete="given-name"
          id="arr-display_name"
          error={errors.display_name}
          value={draft.display_name}
          onChange={(e) => set('display_name', e.target.value)}
        />
        <div className="v2-arr-row">
          <Field
            label="Nascimento"
            type="date"
            id="arr-birth_date"
            error={errors.birth_date}
            value={draft.birth_date}
            onChange={(e) => set('birth_date', e.target.value)}
          />
          <Field
            label="Altura"
            number="decimal"
            suffix="cm"
            narrow
            id="arr-height_cm"
            error={errors.height_cm}
            value={draft.height_cm}
            onChange={(e) => set('height_cm', e.target.value)}
          />
        </div>
        <div className="v2-arr-row">
          <Field
            label="Peso atual"
            number="decimal"
            suffix="kg"
            id="arr-weight_kg"
            error={errors.weight_kg}
            value={draft.weight_kg}
            onChange={(e) => set('weight_kg', e.target.value)}
          />
          {/* O género não está no mock do passo 2, mas as calorias que a nota da Carol aqui em cima
              promete (BMR/TDEE) não se calculam sem ele, e é o único campo do Perfil · Pessoal
              que faltaria a quem só passa pelo arranque. Fica no mesmo formato dos outros. */}
          <Field
            label="Género"
            as="select"
            value={draft.gender}
            onChange={(e) => set('gender', e.target.value)}
          >
            <option value="">Por indicar</option>
            <option value="F">Feminino</option>
            <option value="M">Masculino</option>
          </Field>
        </div>
        <div className="v2-arr-row">
          <Field
            label="Onde treinas? (cidade, opcional)"
            id="arr-training_city"
            type="text"
            placeholder="ex.: Lisboa, Porto"
            value={draft.training_city || ''}
            onChange={(e) => {
              // Escrito à mão, o sítio escolhido deixa de valer: as coordenadas eram dele.
              set('training_city', e.target.value);
              if (draft.training_lat != null) { set('training_lat', null); set('training_lon', null); set('training_altitude_m', null); }
            }}
          />
          <Field
            label="FC em repouso (opcional)"
            number="metros"
            placeholder="ex.: 52"
            suffix="bpm"
            narrow
            id="arr-resting_hr_bpm"
            error={errors.resting_hr_bpm}
            value={draft.resting_hr_bpm || ''}
            onChange={(e) => set('resting_hr_bpm', e.target.value)}
          />
        </div>
      </div>

      <ProcurarCidade draft={draft} set={set} />

      <CarolNote>
        A cidade permite-me ver a previsão do tempo para os teus treinos. A FC em repouso ajuda-me a vigiar a fadiga.
      </CarolNote>
    </>
  );
}

/* A cidade com coordenadas (18.ª crítica, P1): sem training_lat/lon não há previsão do tempo,
   e a Carol prometia-a. A mesma procura do Perfil; escolhido um sítio, gravam-se as quatro colunas. */
function ProcurarCidade({ draft, set }) {
  const [escolhas, setEscolhas] = useState(null);
  const [aProcurar, setAProcurar] = useState(false);
  const [falha, setFalha] = useState('');
  const seq = useRef(0);
  const boxRef = useRef(null);
  const texto = String(draft.training_city || '').trim();
  if (!texto && !escolhas) return null;
  const escolhido = draft.training_lat != null;
  /* O foco não cai no body (19.ª crítica, P2): o botão fica com aria-disabled enquanto procura; com
     resultados, vai para a primeira escolha; escolhido um, volta ao campo da cidade. */
  const procurar = async () => {
    if (aProcurar || texto.length < 2) return;
    const n = ++seq.current;
    setAProcurar(true);
    setFalha('');
    try {
      const r = await searchTrainingPlaces(texto);
      if (n === seq.current) {
        setEscolhas(r);
        if (r?.length) setTimeout(() => boxRef.current?.querySelector('[data-testid="arr-cidade-escolhas"] button')?.focus(), 0);
      }
    } catch {
      if (n === seq.current) { setEscolhas(null); setFalha('Não consegui procurar agora. Tenta daqui a pouco.'); }
    } finally {
      if (n === seq.current) setAProcurar(false);
    }
  };
  const escolher = (p) => {
    for (const [k, v] of Object.entries(trainingPlaceFields(p))) set(k, v);
    setEscolhas(null);
    setTimeout(() => document.getElementById('arr-training_city')?.focus(), 0);
  };
  return (
    <div ref={boxRef} style={{ marginTop: 10 }}>
      {escolhido ? (
        <p data-testid="arr-cidade-escolhida" style={{ margin: 0, fontSize: 13, color: 'var(--v2-ink2)' }}>Sítio escolhido: {texto}.</p>
      ) : (
        <button type="button" className="v2-btn is-quiet is-sm is-auto" style={{ marginTop: 0 }} aria-disabled={aProcurar || texto.length < 2} onClick={procurar}>
          {aProcurar ? 'A procurar…' : 'Procurar a cidade'}
        </button>
      )}
      <div aria-live="polite">
        {falha && <p style={{ margin: '6px 0 0', fontSize: 13, color: 'var(--danger)' }}>{falha}</p>}
        {escolhas && escolhas.length === 0 && (
          <p style={{ margin: '6px 0 0', fontSize: 13, color: 'var(--v2-ink2)' }}>Não encontrei esse sítio. Experimenta a cidade ou a vila mais perto.</p>
        )}
        {escolhas && escolhas.length > 0 && (
          <div data-testid="arr-cidade-escolhas" style={{ display: 'grid', gap: 6, marginTop: 6 }}>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--v2-ink2)' }}>{escolhas.length === 1 ? 'Encontrei. É aqui?' : 'Encontrei vários. Qual é o teu?'}</p>
            {escolhas.map((p) => (
              <button key={p.id} type="button" className="v2-perfil-choice" onClick={() => escolher(p)}>{p.label}</button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ── 3 · O objetivo ──────────────────────────────────────────────────────── */

/* O texto de cada opção é o que vai para a Memória do Coach (categoria objetivo_pessoal): é
   literalmente o critério contra o qual a Carol avalia tudo o resto. */
export const OBJETIVOS = [
  { key: 'prova', tone: 'race', icon: <Trophy size={20} />, title: 'Preparar uma prova', description: 'Estrada ou trail, com data marcada' },
  { key: 'ritmo', tone: 'coach', icon: <TrendingUp size={20} />, title: 'Correr mais rápido', description: 'Sem prova, foco em ritmo' },
  { key: 'saude', tone: 'coach', icon: <Heart size={20} />, title: 'Manter-me saudável', description: 'Correr com regularidade, comer melhor' },
  { key: 'regresso', tone: 'coach', icon: <RotateCcw size={20} />, title: 'Voltar depois de uma pausa', description: 'Retomar sem me lesionar' },
];

export function StepObjetivo({ draft, set, errors = {} }) {
  const nome = firstName(draft.display_name);
  const reacao = reactToGoal(draft);
  return (
    <>
      <CarolHead title={nome ? `O que te traz aqui, ${nome}?` : 'O que te traz aqui?'} mood={reacao?.mood}>
        Escolhe um. É isto que define as fases do plano. Podes mudar mais tarde.
      </CarolHead>

      <div className="v2-arr-opts shrink-0" style={{ marginTop: 22 }}>
        {OBJETIVOS.map((o, i) => (
          <OptionCard
            key={o.key}
            id={i === 0 ? 'arr-goal' : undefined}
            describedBy={i === 0 && errors.goal ? 'arr-goal-erro' : undefined}
            icon={o.icon}
            tone={o.tone}
            title={o.title}
            description={o.description}
            selected={draft.goal === o.key}
            onClick={() => set('goal', draft.goal === o.key ? '' : o.key)}
          />
        ))}
      </div>

      {errors.goal && <p id="arr-goal-erro" className="v2-arr-err">{errors.goal}</p>}

      {/* No mock este passo não tem nota: só aparece quando há uma escolha a que responder. */}
      <CarolReply reaction={reacao} />
    </>
  );
}

/* ── 4 · Como corres hoje ────────────────────────────────────────────────── */

/* As três opções do mock contra as quatro chaves de utils/experience.js. O "Básico" (6-18 meses)
   não é alcançável daqui de propósito: o mock oferece três degraus, não quatro, e a descrição de
   cada um bate certo com estes três níveis. Quem precisar do Básico afina-o em Perfil · Pessoal,
   onde a lista completa continua. */
export const TEMPO_A_CORRER = [
  { key: 'iniciante', title: 'Menos de um ano', description: 'Começo pela base, sem intensidade' },
  { key: 'medio', title: 'Um a três anos', description: 'Posso misturar séries e rodagens longas' },
  { key: 'avancado', title: 'Mais de três anos', description: 'Trabalho com blocos e cargas mais altas' },
];

export function StepComoCorres({ draft, set, errors = {} }) {
  // Com um valor que não serve nos campos, a Carol não o comenta (15.ª crítica, P3): «Dá 300 km por
  // saída» sobre um número errado. As frases dela não mudam.
  const reacao = Object.keys(weeklyHabitProblems(draft)).length ? null : reactToRunning(draft);
  return (
    <>
      <CarolHead title="Onde estás agora?" mood={reacao?.mood}>
        Preciso do teu ponto de partida para não te dar volume a mais. É a causa número um de lesão em quem começa um plano.
      </CarolHead>

      <div className="shrink-0" style={{ marginTop: 22 }}>
        <FieldLabel>Há quanto tempo corres?</FieldLabel>
        <div className="v2-arr-opts">
          {TEMPO_A_CORRER.map((n, i) => (
            <OptionCard
              key={n.key}
              id={i === 0 ? 'arr-experience_level' : undefined}
              describedBy={i === 0 && errors.experience_level ? 'arr-experience_level-erro' : undefined}
              tone="run"
              title={n.title}
              description={n.description}
              selected={draft.experience_level === n.key}
              onClick={() => set('experience_level', draft.experience_level === n.key ? '' : n.key)}
            />
          ))}
        </div>
        {errors.experience_level && <p id="arr-experience_level-erro" className="v2-arr-err">{errors.experience_level}</p>}
      </div>

      <div className="v2-arr-row shrink-0" style={{ marginTop: 18 }}>
        <Field
          label="Km por semana"
          /* Decimal, como a distância (18.ª crítica, P2): «1.200» era 1200 aqui e 1,2 na prova. */
          number="decimal"
          id="arr-weekly_km"
          error={errors.weekly_km}
          value={draft.weekly_km}
          onChange={(e) => set('weekly_km', e.target.value)}
        />
        <Field
          label="Dias por semana"
          number="metros"
          id="arr-days_per_week"
          error={errors.days_per_week}
          value={draft.days_per_week}
          onChange={(e) => set('days_per_week', e.target.value)}
        />
      </div>

      <CarolReply reaction={reacao}>
        Não sabes ao certo? Diz por baixo. Corrijo assim que tiver três corridas registadas.
      </CarolReply>
    </>
  );
}

/* ── 5 · Como comes ──────────────────────────────────────────────────────── */

/* A ordem é a do mock (lactose, glúten, vegetariano, vegano) e não a de utils/diet.js. O quinto
   chip do mock, "Sem marisco", não entra como chip: profiles.dietary_restrictions tem um check
   constraint fechado às quatro chaves acima (ver supabase_schema.sql), e uma alergia a marisco é
   exatamente o caso para que o campo de texto livre a seguir existe. */
const CHIP_ORDER = ['sem_lactose', 'sem_gluten', 'vegetariano', 'vegano'];
const CHIPS = CHIP_ORDER.map((k) => DIETARY_RESTRICTIONS.find((r) => r.key === k)).filter(Boolean);

export function StepComoComes({ draft, set }) {
  const ativas = draft.dietary_restrictions || [];
  const reacao = reactToFood(draft);
  return (
    <>
      <CarolHead title={<>O que não posso<br />pôr no teu prato?</>} mood={reacao?.mood}>
        Trato isto como regra absoluta: nunca te vou sugerir nada que contrarie o que escreveres aqui.
      </CarolHead>

      <div className="shrink-0" style={{ marginTop: 22 }}>
        <FieldLabel>Toca no que se aplica</FieldLabel>
        <div className="v2-arr-chips">
          {CHIPS.map((r) => {
            const on = ativas.includes(r.key);
            return (
              <button
                key={r.key}
                type="button"
                aria-pressed={on}
                onClick={() => set('dietary_restrictions', normalizeRestrictions(toggleRestriction(ativas, r.key)) || [])}
                className={`v2-arr-chip is-nutrition${on ? ' is-on' : ''}`}
              >
                {r.label}
              </button>
            );
          })}
        </div>
      </div>

      <Field
        label="Mais alguma coisa? Alergias, o que detestas"
        as="textarea"
        placeholder="ex.: frutos secos, não como peixe ao jantar"
        className="shrink-0"
        style={{ marginTop: 18 }}
        value={draft.dietary_notes}
        onChange={(e) => set('dietary_notes', e.target.value)}
      />

      <CarolReply reaction={reacao}>
        Podes mudar isto a qualquer momento no Perfil. Da próxima refeição em diante, já conto com a alteração.
      </CarolReply>
    </>
  );
}

/* ── 6 · Memórias da Carol ───────────────────────────────────────────────── */

export const CATEGORIAS_MEMORIAS = [
  { key: 'disponibilidade', label: 'Horários e dias', hint: 'ex.: Só treino de manhã cedo' },
  { key: 'limitacao_fisica', label: 'Lesões e doenças', hint: 'ex.: Sensibilidade no joelho direito' },
  { key: 'contexto_vida', label: 'Rotina e vida', hint: 'ex.: Trabalho por turnos rotativos' },
  { key: 'preferencia_treino', label: 'Preferência de treino', hint: 'ex.: Prefiro correr ao ar livre' },
];

/* O que se grava é o que o chip diz, palavra por palavra (18.ª crítica, P2): o texto escondido
   inventava pormenores («joelho direito», «pé esquerdo», «bebé em casa») que o atleta não disse. */
export const EXEMPLOS_MEMORIAS = [
  { category: 'disponibilidade', icon: Clock, label: 'Treino de manhã cedo, antes das 7h' },
  { category: 'disponibilidade', icon: Moon, label: 'Treino ao fim do dia' },
  { category: 'disponibilidade', icon: CalendarDays, label: 'Treino à terça, quinta e sábado' },
  { category: 'disponibilidade', icon: BedDouble, label: 'À segunda descanso' },
  { category: 'limitacao_fisica', icon: Stethoscope, label: 'Dor no joelho nas descidas' },
  { category: 'limitacao_fisica', icon: Stethoscope, label: 'Fascite plantar' },
  { category: 'limitacao_fisica', icon: Stethoscope, label: 'Asma com o frio' },
  { category: 'contexto_vida', icon: Briefcase, label: 'Trabalho por turnos' },
  { category: 'contexto_vida', icon: Baby, label: 'Noites mal dormidas' },
].map((ex) => ({ ...ex, note: ex.label }));

/* A BD só aceita notas de 3 a 500 caracteres (CHECK em coach_notes). Uma mais curta ou mais comprida
   prendia o fim do arranque com o aviso de gravação falhada (revisão da 19.ª, grave 6). */
export const MEMORIA_MIN = 3;
export const MEMORIA_MAX = 500;
export function memoriaProblema(texto) {
  const n = String(texto || '').trim().length;
  if (n > 0 && n < MEMORIA_MIN) return `Escreve pelo menos ${MEMORIA_MIN} letras.`;
  if (n > MEMORIA_MAX) return `No máximo ${MEMORIA_MAX} caracteres.`;
  return null;
}

export function StepMemorias({ draft, set }) {
  /* O texto escrito e ainda não juntado vive no rascunho (19.ª crítica, P2): «Continuar» junta-o, e ao
     voltar ao passo está lá. Perdia-se. */
  const categoria = draft.nota_pendente_cat || 'disponibilidade';
  const setCategoria = (v) => set('nota_pendente_cat', v);
  const textoNota = draft.nota_pendente || '';
  const setTextoNota = (v) => set('nota_pendente', v);
  // Uma memória que já está na lista diz-se no campo e o texto fica (17.ª crítica, P2): apagava-se sem aviso.
  const [repetida, setRepetida] = useState(false);
  const inputRef = useRef(null);
  const listaRef = useRef(null);
  const notas = Array.isArray(draft.coach_notes_list) ? draft.coach_notes_list : [];

  const adicionarNota = (cat, texto) => {
    const limpo = (texto || '').trim();
    if (!limpo || memoriaProblema(limpo)) return false;
    const jaExiste = notas.some((n) => n.note.toLowerCase() === limpo.toLowerCase());
    if (jaExiste) return false;
    const novaLista = [...notas, { category: cat, note: limpo }];
    set('coach_notes_list', novaLista);
    return true;
  };

  /* O foco nunca cai no body (17.ª crítica, P2): ao tirar uma nota, vai para a seguinte (ou a anterior,
     ou o campo); depois de juntar, fica no campo. */
  const removerNota = (index, { foco = false } = {}) => {
    const novaLista = notas.filter((_, i) => i !== index);
    set('coach_notes_list', novaLista);
    if (!foco) return;
    setTimeout(() => {
      const botoes = listaRef.current?.querySelectorAll('.v2-arr-del') || [];
      (botoes[Math.min(index, botoes.length - 1)] || inputRef.current)?.focus();
    }, 0);
  };

  const toggleExemplo = (ex) => {
    const idx = notas.findIndex((n) => n.note.toLowerCase() === ex.note.toLowerCase());
    if (idx >= 0) {
      removerNota(idx);
    } else {
      adicionarNota(ex.category, ex.note);
    }
  };

  const handleSubmeterTexto = (e) => {
    e.preventDefault();
    if (!textoNota.trim()) return;
    if (memoriaProblema(textoNota)) { set('nota_pendente_mostrar', true); inputRef.current?.focus(); return; }
    if (!adicionarNota(categoria, textoNota)) { setRepetida(true); inputRef.current?.focus(); return; }
    setTextoNota('');
    setRepetida(false);
    inputRef.current?.focus();
  };

  const catAtual = CATEGORIAS_MEMORIAS.find((c) => c.key === categoria) || CATEGORIAS_MEMORIAS[0];

  /* 4 exemplos à vista e «Ver mais» para os outros (19.ª crítica, consistência): eram 9 de uma vez. Um
     exemplo já escolhido vê-se sempre. Ao abrir, o foco vai para o primeiro que apareceu. */
  const [verTodos, setVerTodos] = useState(false);
  const chipsRef = useRef(null);
  const exemploAtivo = (ex) => notas.some((n) => n.note.toLowerCase() === ex.note.toLowerCase());
  const exemplosVistos = verTodos ? EXEMPLOS_MEMORIAS : EXEMPLOS_MEMORIAS.filter((ex, i) => i < 4 || exemploAtivo(ex));
  const escondidos = EXEMPLOS_MEMORIAS.length - exemplosVistos.length;
  const verMais = () => {
    const primeiroNovo = EXEMPLOS_MEMORIAS.find((ex) => !exemplosVistos.includes(ex));
    setVerTodos(true);
    requestAnimationFrame(() => {
      const alvo = primeiroNovo && [...(chipsRef.current?.querySelectorAll('button') || [])].find((b) => b.dataset.nota === primeiroNovo.note);
      alvo?.focus();
    });
  };

  return (
    <>
      <CarolHead title="O que devo ter em mente?">
        Ao contrário de um chat cujas mensagens antigas se perdem, as minhas <strong>Memórias</strong> são factos duradouros que consulto sempre antes de te sugerir qualquer treino ou refeição.
      </CarolHead>

      <div className="shrink-0" style={{ marginTop: 20 }}>
        <FieldLabel>Para que servem as memórias? Toca nos exemplos para adicionar:</FieldLabel>
        <div className="v2-arr-chips" ref={chipsRef}>
          {exemplosVistos.map((ex) => {
            const ativa = exemploAtivo(ex);
            return (
              <button
                key={ex.note}
                data-nota={ex.note}
                type="button"
                aria-pressed={ativa}
                onClick={() => toggleExemplo(ex)}
                className={`v2-arr-chip${ativa ? ' is-on' : ''}`}
              >
                <ex.icon size={15} aria-hidden="true" />
                <span>{ex.label}</span>
                {ativa && <Check size={14} strokeWidth={2.5} aria-hidden="true" />}
              </button>
            );
          })}
          {escondidos > 0 && (
            <button type="button" className="v2-link" data-testid="memorias-ver-mais" onClick={verMais}>Ver mais</button>
          )}
        </div>
      </div>

      <div className="v2-arr-panel" style={{ marginTop: 20 }}>
        <div className="v2-arr-panel-h">
          {/* Sem o nome da categoria ao lado: o botão dela, logo abaixo, já está marcado (15.ª crítica, P3). */}
          <b>Escrever nova memória</b>
        </div>

        <div className="v2-arr-chips">
          {CATEGORIAS_MEMORIAS.map((c) => {
            const on = categoria === c.key;
            return (
              <button
                key={c.key}
                type="button"
                aria-pressed={on}
                onClick={() => setCategoria(c.key)}
                className={`v2-arr-chip${on ? ' is-on' : ''}`}
              >
                {c.label}
              </button>
            );
          })}
        </div>

        <form onSubmit={handleSubmeterTexto} className="v2-arr-memform">
          <FieldInput
            type="text"
            aria-label="Nova memória"
            className="v2-arr-input"
            placeholder={catAtual.hint}
            ref={inputRef}
            value={textoNota}
            maxLength={MEMORIA_MAX}
            onChange={(e) => { setTextoNota(e.target.value); setRepetida(false); if (draft.nota_pendente_mostrar) set('nota_pendente_mostrar', false); }}
            problem={repetida ? 'Já tens esta memória na lista.' : (memoriaProblema(textoNota) || undefined)}
            showProblem={repetida || !!draft.nota_pendente_mostrar}
          />
          <button type="submit" className="v2-btn is-quiet" disabled={!textoNota.trim()} aria-describedby={textoNota.trim() ? undefined : 'arr-memoria-motivo'}>
            <Plus size={16} aria-hidden="true" /> Adicionar à memória
          </button>
          {!textoNota.trim() && <span id="arr-memoria-motivo" className="sr-only">Escreve primeiro a memória.</span>}
        </form>
      </div>

      {notas.length > 0 && (
        <div className="shrink-0" data-testid="onboarding-memorias-lista">
          <div className="v2-arr-sec">
            Memórias que vou guardar (<span className="v2-num">{notas.length}</span>)
          </div>
          <ul className="v2-arr-rows" ref={listaRef}>
            {notas.map((n, i) => {
              const rotuloCat = CATEGORIAS_MEMORIAS.find((c) => c.key === n.category)?.label || n.category;
              return (
                <li key={i}>
                  <div className="v2-arr-mem">
                    <small className={n.category === 'limitacao_fisica' ? 'is-danger' : undefined}>{rotuloCat}</small>
                    <p>{n.note}</p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remover memória: ${n.note}`}
                    onClick={() => removerNota(i, { foco: true })}
                    className="v2-arr-del"
                  >
                    <Trash2 size={18} />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <CarolNote style={{ marginTop: 22 }}>
        Podes rever, alterar ou apagar qualquer memória no Perfil · Carol quando a tua rotina mudar.
      </CarolNote>
    </>
  );
}

/* ── 7 · A tua prova ─────────────────────────────────────────────────────── */

export function StepProva({ draft, set, carolNote, reaction, errors = {}, cupLocked = false }) {
  /* Numa jornada do Troféu, a data, a distância e o local são os do calendário dele (revisão da 19.ª,
     médio 14): a BD recusa mudá-los, e o fim do arranque ficava preso. Ficam só de leitura, e diz-se porquê. */
  const trancado = cupLocked ? { readOnly: true, 'aria-describedby': 'arr-race-cup-lock' } : {};
  // Com o erro à vista, o tempo que faltava completar («1:45» numa meia é 1:45:00), como no formulário da prova.
  const sugestaoObjetivo = errors.race_target_time ? raceGoalProblem(draft)?.suggestion?.text || null : null;
  return (
    <>
      <CarolHead title="Para que dia treinamos?" mood={reaction?.mood}>
        A data da prova define tudo: quantas semanas de base, quando entra a intensidade, quando alivio antes do dia.
      </CarolHead>

      <div className="v2-arr-stack">
        <Field
          label="Nome da prova"
          type="text"
          id="arr-race_name"
          error={errors.race_name}
          value={draft.race_name}
          onChange={(e) => set('race_name', e.target.value)}
        />
        <div className="v2-arr-row">
          <Field
            label="Data"
            type="date"
            min={todayISO()}
            id="arr-race_date"
            {...trancado}
            error={errors.race_date}
            value={draft.race_date}
            onChange={(e) => set('race_date', e.target.value)}
          />
          <Field
            label="Distância"
            number="decimal"
            suffix="km"
            id="arr-race_distance_km"
            {...trancado}
            error={errors.race_distance_km}
            value={draft.race_distance_km}
            onChange={(e) => set('race_distance_km', e.target.value)}
          />
        </div>
        {/* O local e o objetivo de tempo são obrigatórios para gravar uma prova (ver a validação
            em Run/RunAgenda.jsx). Perguntados aqui, a prova nasce gravada. */}
        <Field
          label="Local"
          type="text"
          placeholder="ex.: Lisboa"
          id="arr-race_location"
          {...trancado}
          error={errors.race_location}
          value={draft.race_location}
          onChange={(e) => set('race_location', e.target.value)}
        />
        {cupLocked && (
          <p id="arr-race-cup-lock" data-testid="arr-race-cup-lock" style={{ margin: 0, fontSize: 13, color: 'var(--v2-ink2)' }}>
            É uma jornada do Troféu: a data, a distância e o local são os do calendário dele e não se mudam aqui.
          </p>
        )}
        <Field
          label="Objetivo de tempo"
          type="text"
          inputMode="text"
          placeholder="ex.: 1:45:00"
          id="arr-race_target_time"
          error={errors.race_target_time}
          value={draft.race_target_time}
          onChange={(e) => set('race_target_time', e.target.value)}
        />
        {sugestaoObjetivo && (
          <button
            type="button"
            className="v2-act is-race"
            onClick={() => { set('race_target_time', sugestaoObjetivo); document.getElementById('arr-race_target_time')?.focus(); }}
          >
            Usar {sugestaoObjetivo}
          </button>
        )}
        <div>
          <FieldLabel>Terreno</FieldLabel>
          <div className="v2-arr-chips">
            {[{ key: 'estrada', label: 'Estrada' }, { key: 'trail', label: 'Trail' }].map((t) => {
              const on = draft.race_type === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set('race_type', t.key)}
                  className={`v2-arr-chip is-race${on ? ' is-on' : ''}`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* O D+ só é obrigatório no trail, e só aí é que aparece. */}
        {draft.race_type === 'trail' && (
          <Field
            label="Subida total (m)"
            number="metros"
            suffix="m"
            id="arr-race_elevation_gain_m"
            error={errors.race_elevation_gain_m}
            value={draft.race_elevation_gain_m}
            onChange={(e) => set('race_elevation_gain_m', e.target.value)}
          />
        )}
      </div>

      <CarolReply reaction={reaction}>{carolNote}</CarolReply>
    </>
  );
}

/* ── Presença e alertas da Carol ─────────────────────────────────────────── */

/* Uma linha do painel dos alertas: o ícone, o que é, e o interruptor (52 × 44 px). */
function AlertRow({ icon, tone = 'coach', title, text, on, onToggle, busy = false }) {
  return (
    <div>
      <span className={`v2-arr-ic${on ? ` is-${tone}` : ''}`} aria-hidden="true">{icon}</span>
      <div className="v2-arr-txt">
        <b>{title}</b>
        <span>{text}</span>
      </div>
      <button
        type="button"
        role="switch"
        aria-label={title}
        aria-checked={on}
        aria-busy={busy || undefined}
        disabled={busy}
        onClick={onToggle}
        className={`v2-arr-switch${tone === 'nutrition' ? ' is-nutrition' : ''}`}
      >
        <span aria-hidden="true" />
      </button>
    </div>
  );
}

export function StepAlertas({ draft, set, contaComPush = false }) {
  const pushAtivo = draft.carol_push_enabled !== false;
  const welcomeAtivo = draft.carol_welcome_enabled !== false;
  const aguaAtiva = !!draft.water_reminder_enabled;
  // A água tem interruptor (v1 lite): desligada, o terceiro interruptor não aparece.
  const waterOn = useFeature('water');
  /* Ligar subscreve já, com o toque (18.ª crítica, P1): só gravar o «ligado» deixava a Carol sem
     forma de avisar. Se o browser recusar, fica desligado e diz-se porquê. */
  const [aLigar, setALigar] = useState(null);
  const [recusa, setRecusa] = useState('');
  const ligar = async (campo, ligado) => {
    if (ligado) { set(campo, false); return; }
    setALigar(campo);
    setRecusa('');
    const { ok, error } = await ensurePushSubscription();
    setALigar(null);
    if (ok) { set(campo, true); set('push_subscribed', true); set('push_device_off', false); return; }
    setRecusa(error || 'O browser não deixou ligar as notificações.');
    // A conta já as tinha ligadas (reentrada): fica ligada, só este dispositivo é que não (revisão da 18.ª).
    if (campo === 'carol_push_enabled' && contaComPush) { set(campo, true); set('push_device_off', true); return; }
    set(campo, false);
    if (campo === 'carol_push_enabled') set('push_refused', true);
  };

  return (
    <>
      <CarolHead title="Como te posso acompanhar?">
        Estou presente quando precisas, sem ruído quando precisas de foco. Ajusta a minha presença e os alertas para o teu dia a dia.
      </CarolHead>

      <div className="v2-arr-rows" style={{ marginTop: 24 }}>
        <AlertRow
          icon={<Bell size={18} />}
          title="Notificações da Carol" // o mesmo nome do Perfil e do resumo (16.ª crítica, P3)
          text="Aviso-te de sinais de sobretreino ou quebra de rendimento, faço o balanço semanal e preparo-te na véspera da prova."
          on={pushAtivo}
          busy={aLigar === 'carol_push_enabled'}
          onToggle={() => ligar('carol_push_enabled', pushAtivo)}
        />
        <AlertRow
          icon={<MessageSquare size={18} />}
          title="Boas-vindas"
          text="Recebo-te antes do Início com uma saudação empática adaptada à hora do dia, ao teu descanso e ao treino planeado."
          on={welcomeAtivo}
          onToggle={() => set('carol_welcome_enabled', !welcomeAtivo)}
        />
        {waterOn && (
          <AlertRow
            icon={<Droplets size={18} />}
            tone="nutrition"
            title="Lembretes de hidratação"
            text="Notificações suaves ao longo do dia para não te esqueceres de beber água e manteres o corpo pronto para os treinos."
            on={aguaAtiva}
            busy={aLigar === 'water_reminder_enabled'}
            onToggle={() => ligar('water_reminder_enabled', aguaAtiva)}
          />
        )}
      </div>
      <p role="status" data-testid="arr-push-recusa" style={{ margin: recusa ? '12px 0 0' : 0, color: 'var(--danger)', fontSize: 13 }}>{recusa}</p>

      <CarolNote style={{ marginTop: 22 }}>
        Podes ligar, desligar ou mudar a frequência destes avisos a qualquer momento em Perfil · Carol.
      </CarolNote>
    </>
  );
}

/* ── Fecho ───────────────────────────────────────────────────────────────── */

const ONDE_ME_ENCONTRAS = [
  { icon: <CarolIcon size={18} />, title: 'Separador Carol', text: 'Para falar comigo sobre o que quiseres', destaque: true },
  { icon: <House size={18} />, title: 'No topo do Início', text: 'Deixo lá um recado sempre que há algo a corrigir' },
  { icon: <Lightbulb size={18} />, title: 'Dentro de cada registo', text: 'Comento o que registas, sem teres de perguntar' },
];

/* As semanas até à prova, uma a uma. O plano da Carol conta-se para trás a partir da data; aqui
   o atleta vê pela primeira vez esse horizonte inteiro. Cada traço é uma semana; o último, mais
   alto e na cor da prova, é a semana dela. Os traços nascem um a um, em menos de um segundo no
   total, e o da prova chega por último. Acima de 60 semanas não se desenha: a prova está longe
   demais para o desenho dizer alguma coisa. */
const MAX_SEMANAS_DESENHADAS = 60;

export function RaceWeeks({ semanas, raceName }) {
  if (!Number.isFinite(semanas) || semanas < 1 || semanas > MAX_SEMANAS_DESENHADAS) return null;
  const calmo = prefersReducedMotion();
  const passo = calmo ? 0 : Math.min(26, 760 / semanas);
  return (
    <div
      data-testid="onboarding-semanas"
      role="img"
      // «até à prova», e o nome dela: «até Maratona de Lisboa» não se diz, e o artigo muda com o nome (16.ª crítica, P3).
      aria-label={`${semanas} ${semanas === 1 ? 'semana' : 'semanas'} até à prova ${raceName}`}
      className="v2-arr-weeks"
    >
      {Array.from({ length: semanas }, (_, i) => (
        <span
          key={i}
          aria-hidden="true"
          className="onb-week v2-arr-week"
          style={{ animationDelay: `${Math.round(i * passo)}ms` }}
        />
      ))}
      <span
        aria-hidden="true"
        className="onb-week-race v2-arr-week-race"
        style={{ animationDelay: `${Math.round(semanas * passo)}ms` }}
      >
        <Trophy size={14} strokeWidth={2.4} />
      </span>
    </div>
  );
}

export function StepFecho({ titulo, resumo, semanas, raceName }) {
  return (
    <>
      {/* Quem fecha o arranque é ela, contente (CAROL.md §4), com o visto de "feito" ao canto. */}
      <div className="v2-arr-face">
        <span>
          <CoachAvatar size={64} mood="happy" />
          <span aria-hidden="true" className="v2-arr-done onb-done-badge">
            <Check size={13} strokeWidth={3} />
          </span>
        </span>
      </div>
      <h1 className="v2-arr-h is-center" style={{ marginTop: 20 }}>
        {titulo}
      </h1>

      {raceName && <RaceWeeks semanas={semanas} raceName={raceName} />}

      {/* Resumo do que ficou respondido: o que o arranque de facto guardou, não uma promessa que
          ninguém cumpriu ainda (o plano é gerado pela Carol, não por este ecrã). */}
      {/* Ainda nada está guardado neste ecrã: guarda-se no botão do fim (21.ª crítica, n.º 50). */}
      {/* Sem nada para guardar (a reentrada sem mudanças), a secção não aparece. */}
      {resumo.length > 0 && (
        <>
          <div className="v2-arr-sec" style={{ marginTop: 26 }}>O que vou guardar</div>
          <ul data-testid="onboarding-resumo" className="v2-arr-rows">
            {resumo.map((linha) => (
              <li key={linha.label}>
                <span className="v2-arr-k">{linha.label}</span>
                <span className="v2-arr-v">{linha.value}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="v2-arr-sec">Onde me encontras</div>
      <div className="v2-arr-rows">
        {ONDE_ME_ENCONTRAS.map((o) => (
          <div key={o.title}>
            <span className={`v2-arr-ic${o.destaque ? ' is-coach' : ''}`} aria-hidden="true">{o.icon}</span>
            <div className="v2-arr-txt">
              <b>{o.title}</b>
              <span>{o.text}</span>
            </div>
          </div>
        ))}
      </div>

      <CarolNote style={{ marginTop: 22 }}>
        Podes mudar isto quando quiseres: os teus dados e as notas no Perfil, a prova em Provas.
      </CarolNote>
    </>
  );
}
