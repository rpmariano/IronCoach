import React, { useState, useEffect, useRef } from 'react';
import { X, Check, BookOpen, Plus, ChevronDown, Minus, MoreHorizontal } from 'lucide-react';
import '../../../styles/v2-exed.css';
import '../../../styles/v2-armario.css';
import AddButton from '../AddButton';
import { focusAfterRemove } from '../../../utils/usefulFocus';
import { useToast } from '../ToastProvider';
import { showUndoToast } from '../undoToast';
import ExerciseLockerPicker from './ExerciseLockerPicker';
import { Field, FieldInput, FieldTextarea, WithFieldError, keepVisible } from './Field';
import ComoSeFaz from '../howto/ComoSeFaz';
import {
  cardioFieldsOf, describeLast, distanceUnitOf, exerciseType, hasUnconfirmedPlanSets, lockerEntryFor, markAllDone,
  isSetDone, newExercise, newSet, nudgeSet, renameExercise, repsHint, toggleSetDone,
  repUnitOf, typeSetValue, weightHint,
} from '../../../utils/gymSets';

/* Os exercícios de uma sessão de ginásio — registo unificado, F1
   (specs/plano-registo-plano-coach.md). Serve a criação e a edição:
   · cada exercício é um BLOCO colapsado: o nome em destaque e, na mesma linha, o resumo
     (séries × reps × peso, ou o cardio); tocar abre o detalhe (bug #91, 2026-10-27). Um exercício
     acabado de adicionar abre-se sozinho, com o foco no nome (#92);
   · por exercício, um OBJETIVO (decisão 1) e o tipo, força ou cardio — em caixas de texto com
     etiqueta, como as da Nutrição (Field.jsx, #93);
   · força: séries de reps × kg, com − / + (reps de 1 em 1, peso de 2,5 em 2,5 kg — o salto das
     anilhas) e o campo para escrever; o ✓ do modo Live confirma a série e, vazia, preenche-a com a
     sugestão (o alvo do plano, a série anterior ou a última vez, do Armário);
   · do plano, as séries vêm só como sugestão: contam quando confirmadas (✓,
     "Marcar todas") ou escritas — nunca sozinhas (revisão pré-deploy de
     2026-10-18);
   · cardio: tempo, distância e voltas consoante o exercício (decisão 4);
   · "+ Do Armário": a pesquisa no catálogo pessoal (decisão 7).
   O estado vive em quem o usa: `exercises` + `onChange(next)`. `saved`: a editar um treino já gravado
   (sem sugestões, nem a cinzento). */

const quietBtn = 'v2-act is-icon shrink-0';

/** O passo do peso: 2,5 kg (a menor anilha comum). As reps andam de 1 em 1. */
export const WEIGHT_STEP = 2.5;
export const REPS_STEP = 1;
/** #118: os segundos de um isométrico andam de 5 em 5. */
export const SECONDS_STEP = 5;

const label = (ex) => (ex.name || '').trim() || 'exercício';
const numOr = (v) => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
const fmtNum = (n) => String(Math.round(n * 100) / 100).replace('.', ',');

/** O resumo da linha colapsada: «3 × 12 × 40 kg» (valores escritos, ou o alvo do plano);
 *  séries com valores diferentes dão o intervalo; cardio dá «20 min · 2 km». '' sem nada. */
export function exerciseSummary(ex) {
  if (exerciseType(ex) === 'cardio') {
    if (!ex.sets.length) return '';
    const unit = distanceUnitOf(ex);
    /* Com várias linhas, a soma de todas (revisão do bloco B, pequenos): mostrava só a primeira. Cada linha conta
       com o que tem escrito, ou com o alvo do plano. */
    const soma = (k) => {
      const v = ex.sets.map((s) => numOr(s[k]) ?? numOr(s.plan?.[k])).filter((x) => x != null);
      return v.length ? v.reduce((a, b) => a + b, 0) : null;
    };
    const dur = soma('durationMin');
    const dist = soma('distance');
    const laps = soma('laps');
    return [dur ? `${fmtNum(dur)} min` : null, dist ? `${fmtNum(dist)} ${unit === 'm' ? 'm' : 'km'}` : null, laps ? `${fmtNum(laps)} voltas` : null].filter(Boolean).join(' · ');
  }
  const range = (vals) => {
    const v = vals.filter((x) => x != null);
    if (!v.length) return null;
    const min = Math.min(...v); const max = Math.max(...v);
    return min === max ? fmtNum(min) : `${fmtNum(min)}–${fmtNum(max)}`;
  };
  /* O alvo do plano só numa série por mexer (21.ª crítica, n.º 11): com um dos campos escrito, o outro vazio fica
     vazio no pedido, e o resumo dizia um valor que não está nos campos. */
  const porMexer = (s) => !s.done && numOr(s.reps) == null && numOr(s.weight) == null;
  const reps = range(ex.sets.map((s) => numOr(s.reps) ?? (porMexer(s) ? numOr(s.plan?.reps) : null)));
  const kg = range(ex.sets.map((s) => numOr(s.weight) ?? (porMexer(s) && !s.weightOff ? numOr(s.plan?.weight) : null)));
  const n = ex.sets.length;
  const unit = repUnitOf(ex) === 's' ? 's' : 'reps';
  return [n ? `${n} ${n === 1 ? 'série' : 'séries'}` : null, reps ? `${reps} ${unit}` : null, kg ? `${kg} kg` : null].filter(Boolean).join(' × ');
}

/* O ✓: feito = círculo cheio na cor do módulo com o ícone escuro; por fazer =
   só o contorno. A diferença é de forma e de cor, não só de tinta (WCAG
   1.4.11). O rótulo é fixo e o estado vai em aria-pressed — um rótulo que
   mudasse com o estado era lido duas vezes, ao contrário. */
function DoneToggle({ done, onToggle, ariaLabel, buttonRef }) {
  return (
    <button ref={buttonRef} type="button" onClick={onToggle} aria-pressed={!!done} aria-label={ariaLabel} className="v2-act is-icon shrink-0">
      <span
        data-v2-tick={done ? 'feita' : 'por-fazer'}
        className="w-8 h-8 rounded-full flex items-center justify-center border-2 transition-colors"
        style={done
          ? { background: 'var(--ok)', borderColor: 'var(--ok)', color: 'var(--ok-ink)' }
          : { background: 'transparent', borderColor: 'var(--border-glass-strong)', color: 'var(--text-3)' }}
      >
        <Check size={15} strokeWidth={3} />
      </span>
    </button>
  );
}

/* − [valor] + : o valor continua a escrever-se; os botões (44 px) mexem-lhe a partir do que lá está
   ou da sugestão (nudgeSet). */
function Stepper({ id, problem = null, text, inputLabel, value, placeholder, step, inputMode, onType, onNudge, minusLabel, plusLabel }) {
  // O conjunto fechado (lote 7): o quadrado de 44 com o filete; o fundo do passo vem do v2-exed.css.
  const btn = 'v2-btn is-quiet is-sm is-sq shrink-0 v2-exed-step';
  return (
    <div className="min-w-0">
      <span className="text-[11px] text-[var(--text-3)] mb-1 block px-0.5">{text}</span>
      <WithFieldError id={id}>{(onProblem) => (
      <div className="flex items-center gap-1">
        <button type="button" onClick={() => onNudge(-step)} aria-label={minusLabel} className={btn}><Minus size={16} aria-hidden="true" /></button>
        <FieldInput
          id={id}
          problem={problem}
          onProblem={onProblem}
          number={inputMode === 'decimal' ? 'carga' : 'metros'}
          aria-label={inputLabel}
          value={value}
          onChange={(e) => onType(e.target.value)}
          placeholder={placeholder}
          className="min-w-0 flex-1 px-1! text-center"
        />
        <button type="button" onClick={() => onNudge(step)} aria-label={plusLabel} className={btn}><Plus size={16} aria-hidden="true" /></button>
      </div>
      )}</WithFieldError>
    </div>
  );
}

function StrengthSets({ ex, last, onExercise, setProblem, onSetRemoved = null, saved = false }) {
  // Escrever e os botões passam pela mesma regra do peso (typeSetValue, utils/gymSets.js).
  const type = (s, field, v) => onExercise(typeSetValue(ex, s.key, field, v, last, { saved }));
  const name = label(ex);
  const seconds = repUnitOf(ex) === 's';
  /* Ao marcar ou desmarcar o ✓ a série troca de forma (linha verde ↔ campos) e o botão onde
     estava o foco desaparece: o foco segue para o ✓ da mesma série na forma nova, em vez de cair
     no body (leitores de ecrã e teclado perdiam o sítio). */
  const toggleRefs = useRef(new Map());
  const [focusSet, setFocusSet] = useState(null);
  useEffect(() => {
    if (!focusSet) return;
    toggleRefs.current.get(focusSet)?.focus();
    setFocusSet(null);
  }, [focusSet, ex]);
  const toggleRef = (key) => (el) => { if (el) toggleRefs.current.set(key, el); };
  /* Uma série sem valores não se dá como feita (não se gravava): o foco vai às repetições. */
  const toggle = (s) => {
    const next = toggleSetDone(ex, s.key, last, { saved });
    const depois = next.sets.find((x) => x.key === s.key);
    if (depois !== s) onExercise(next);
    if (depois.done || isSetDone(ex, s)) setFocusSet(s.key);
    else document.getElementById(`gs-reps-${s.key}`)?.focus();
  };
  return (
    <div className="space-y-2 v2-exed-sets">
      {ex.sets.map((s, idx) => {
        const reps = repsHint(ex, idx, last, { saved });
        /* #95: a série feita fecha-se numa linha verde («Série 1 · 12 × 40 kg ✓»). Desmarcar o ✓
           reabre-a para corrigir. Com um valor impossível não se fecha: o erro ficava sem campo. */
        const feita = isSetDone(ex, s);
        if (feita && !setProblem(ex, s.key, 'reps') && !setProblem(ex, s.key, 'weight')) {
          // Só o que está na série, que é o que se grava: a sugestão entrou nela com o ✓, ou não entrou.
          const txt = [s.reps ? `${s.reps} ${seconds ? 's' : 'reps'}` : null, s.weight ? `${String(s.weight).replace('.', ',')} kg` : null].filter(Boolean).join(' × ');
          return (
            <div
              key={s.key}
              data-testid="serie-feita"
              className="flex items-center gap-2 rounded-xl border pl-3"
              style={{ background: 'var(--tint-ok-bg)', borderColor: 'var(--tint-ok-bd)' }}
            >
              <span className="flex-1 min-w-0 text-[13px] font-bold text-[var(--text-1)]">
                Série {idx + 1}{txt ? <span className="font-semibold text-[var(--text-2)]"> · {txt}</span> : null}
              </span>
              <DoneToggle
                done
                onToggle={() => toggle(s)}
                buttonRef={toggleRef(s.key)}
                ariaLabel={`Série ${idx + 1} de ${name} feita`}
              />
            </div>
          );
        }
        return (
          <V2Block key={s.key} className="p-2.5! v2-exed-set">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[12px] font-bold text-[var(--text-2)]">Série {idx + 1}</span>
              <div className="flex items-center">
                <DoneToggle
                  done={feita}
                  onToggle={() => toggle(s)}
                  buttonRef={toggleRef(s.key)}
                  ariaLabel={`Série ${idx + 1} de ${name} feita`}
                />
                <button
                  type="button"
                  onClick={(e) => {
                    const grupo = e.currentTarget.closest('.v2-exed-sets');
                    onExercise({ ...ex, sets: ex.sets.filter(x => x.key !== s.key) });
                    onSetRemoved?.(idx, s);
                    // 19.ª crítica: o «Remover» da série vizinha, ou «Série» sem nenhuma.
                    focusAfterRemove({ scope: grupo, prefix: 'Remover série ', index: idx, fallback: () => grupo?.querySelector('[data-testid="exed-add-set"]') });
                  }}
                  aria-label={`Remover série ${idx + 1} de ${name}`}
                  className={quietBtn}
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              {seconds ? (
                <Stepper
                  id={`gs-reps-${s.key}`}
                  problem={setProblem(ex, s.key, 'reps')}
                  text="Segundos"
                  inputLabel={`Segundos da série ${idx + 1}, ${name}`}
                  value={s.reps}
                  placeholder={reps || 's'}
                  step={SECONDS_STEP}
                  inputMode="numeric"
                  onType={(v) => type(s, 'reps', v)}
                  onNudge={(d) => onExercise(nudgeSet(ex, s.key, 'reps', d, last, { saved }))}
                  minusLabel={`Menos ${SECONDS_STEP} segundos da série ${idx + 1}, ${name}`}
                  plusLabel={`Mais ${SECONDS_STEP} segundos da série ${idx + 1}, ${name}`}
                />
              ) : (
                <Stepper
                  id={`gs-reps-${s.key}`}
                  problem={setProblem(ex, s.key, 'reps')}
                  text="Repetições"
                  inputLabel={`Repetições da série ${idx + 1}, ${name}`}
                  value={s.reps}
                  placeholder={reps || 'Reps'}
                  step={REPS_STEP}
                  inputMode="numeric"
                  onType={(v) => type(s, 'reps', v)}
                  onNudge={(d) => onExercise(nudgeSet(ex, s.key, 'reps', d, last, { saved }))}
                  minusLabel={`Menos 1 repetição da série ${idx + 1}, ${name}`}
                  plusLabel={`Mais 1 repetição da série ${idx + 1}, ${name}`}
                />
              )}
              <Stepper
                id={`gs-kg-${s.key}`}
                problem={setProblem(ex, s.key, 'weight')}
                text="Peso (kg)"
                inputLabel={`Peso da série ${idx + 1} (kg), ${name}`}
                value={s.weight}
                placeholder={weightHint(ex, idx, last, { saved }).replace('.', ',') || 'kg'}
                step={WEIGHT_STEP}
                inputMode="decimal"
                onType={(v) => type(s, 'weight', v)}
                onNudge={(d) => onExercise(nudgeSet(ex, s.key, 'weight', d, last, { saved }))}
                minusLabel={`Menos 2,5 kg da série ${idx + 1}, ${name}`}
                plusLabel={`Mais 2,5 kg da série ${idx + 1}, ${name}`}
              />
            </div>
          </V2Block>
        );
      })}
      <AddButton
        data-testid="exed-add-set"
        onClick={(e) => {
          const grupo = e.currentTarget.closest('.v2-exed-sets');
          const set = newSet();
          onExercise({ ...ex, sets: [...ex.sets, set] });
          // O foco vai ao primeiro campo da série nova (19.ª crítica), e não fica no botão.
          setTimeout(() => grupo?.querySelector(`[id^="gs-reps-${set.key}"]`)?.focus(), 0);
        }}
        type="button"
        variant="gym"
      >
        Série
      </AddButton>
    </div>
  );
}

/** Força ↔ cardio (v2, no ⋯): as séries de antes ficam guardadas no exercício (`setsByType`) e
 *  voltam se ele trocar de novo — trocar por engano já não apaga o que estava escrito. */
export function switchExerciseType(ex, nextType) {
  const cur = exerciseType(ex);
  if (cur === nextType) return ex;
  const setsByType = { ...(ex.setsByType || {}), [cur]: ex.sets };
  const back = setsByType[nextType];
  delete setsByType[nextType];
  return { ...ex, type: nextType, sets: back && back.length ? back : [newSet()], setsByType };
}

/* #124 (v2): as caixas do editor fora do achatamento geral do v2 (v2.css: uma caixa de borda neutra
   dentro de outra perde o fundo e a borda) — aqui o painel, o exercício e a série têm de se distinguir. */
function V2Block({ className = '', children, ...rest }) {
  return <div className={`rounded-xl ${className}`.trim()} {...rest}>{children}</div>;
}

const CARDIO_LABEL = { duration: 'Tempo (min)', laps: 'Voltas' };

function CardioRow({ ex, onExercise, setProblem = null, onSetRemoved = null }) {
  const fields = cardioFieldsOf(ex);
  const unit = distanceUnitOf(ex);
  const keyOf = { duration: 'durationMin', distance: 'distance', laps: 'laps' };
  const idOf = { duration: 'cardio-min', distance: 'cardio-dist', laps: 'cardio-voltas' };
  const missing = ['distance', 'laps'].filter(f => !fields.includes(f));
  const rows = ex.sets.length ? ex.sets : [newSet()];
  const exWithRow = ex.sets.length ? ex : { ...ex, sets: rows };
  /* Com mais de uma linha, cada uma vê-se, corrige-se e tira-se (20.ª crítica, P2): o editor só
     mostrava a primeira, e as outras seguiam no pedido sem se verem. */
  const multi = rows.length > 1;
  const name = label(ex);
  const patchRow = (s, p) => onExercise({ ...ex, sets: ex.sets.length ? ex.sets.map(x => (x.key === s.key ? { ...x, ...p } : x)) : [{ ...s, ...p }] });
  const row = (s, idx) => (
    <div key={s.key} className="flex flex-wrap items-end gap-2">
      {multi && <span className="w-full text-[12px] font-bold text-[var(--text-2)]">Série {idx + 1}</span>}
      {fields.map(f => {
        const text = f === 'distance' ? (unit === 'm' ? 'Distância (m)' : 'Distância (km)') : CARDIO_LABEL[f];
        const target = s.plan?.[keyOf[f]];
        return (
          <label key={f} className="flex flex-col gap-1 text-[11px] text-[var(--text-3)]">
            {text}
            <FieldInput
              id={`gs-${idOf[f]}-${s.key}`}
              problem={setProblem ? setProblem(exWithRow, s.key, keyOf[f]) : null}
              number={f === 'distance' && unit === 'm' ? 'metros' : 'decimal'}
              aria-label={multi ? `${text}, série ${idx + 1}, ${name}` : `${text}, ${name}`}
              value={s[keyOf[f]]}
              onChange={e => patchRow(s, { [keyOf[f]]: e.target.value })}
              placeholder={target ? String(target) : ''}
              className="w-24!"
            />
          </label>
        );
      })}
      <DoneToggle
        done={isSetDone(ex, s)}
        onToggle={() => {
          const next = toggleSetDone(exWithRow, s.key, null);
          const depois = next.sets.find((x) => x.key === s.key);
          if (depois !== s) onExercise(next);
          // Sem valores, não fica feita: o foco vai ao primeiro campo.
          if (!depois.done && !isSetDone(ex, s)) document.getElementById(`gs-${idOf[fields[0]]}-${s.key}`)?.focus();
        }}
        ariaLabel={multi ? `Série ${idx + 1} de ${name} feita` : `${name} feito`}
      />
      {multi && (
        <button
          type="button"
          onClick={(e) => {
            const grupo = e.currentTarget.closest('.v2-exed-cardio');
            onExercise({ ...ex, sets: ex.sets.filter(x => x.key !== s.key) });
            onSetRemoved?.(idx, s);
            focusAfterRemove({ scope: grupo, prefix: 'Remover série ', index: idx, fallback: () => grupo?.querySelector('input') });
          }}
          aria-label={`Remover série ${idx + 1} de ${name}`}
          className={quietBtn}
        >
          <X size={18} aria-hidden="true" />
        </button>
      )}
    </div>
  );
  return (
    <div className="v2-exed-cardio">
      <div className={multi ? 'flex flex-col gap-3' : undefined}>
        {rows.map(row)}
      </div>
      {missing.length > 0 && (
        <div className="flex gap-1.5 mt-1.5">
          {missing.map(f => (
            <button
              key={f}
              type="button"
              onClick={() => onExercise({ ...ex, fields: [...fields, f] })}
              className="v2-act"
            >
              + {f === 'distance' ? (unit === 'm' ? 'metros' : 'km') : 'voltas'}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ExerciseEditor({ exercises, onChange, locker = null, lockerRows = [], onOpenLocker, openStorageKey = null, openRequest = null, setProblem = () => null, nameProblem = () => null, anularLinha = null, anularExercicio = null, saved = false }) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const libBtnRef = useRef(null); // fechar a biblioteca devolve o foco a quem a abriu
  /* O exercício aberto (key) — só UM de cada vez (#95): abrir outro fecha o anterior. Por omissão
     tudo colapsado; um exercício novo abre-se. #125: com `openStorageKey`, sobrevive a a app
     recarregar (o telemóvel bloqueado entre séries): lê-se ao montar, se o exercício ainda existe. */
  const [openKey, setOpenKey] = useState(() => {
    if (!openStorageKey) return null;
    try {
      const k = localStorage.getItem(openStorageKey);
      return k && (exercises || []).some((e) => e.key === k) ? k : null;
    } catch { return null; }
  });
  // Só se apaga depois de o atleta mexer (abrir ou fechar): ao montar, o rascunho ainda não chegou
  // e o exercício guardado ficava apagado antes de se poder repor.
  const openTouchedRef = useRef(false);
  useEffect(() => {
    if (!openStorageKey) return;
    try {
      if (openKey) localStorage.setItem(openStorageKey, openKey);
      else if (openTouchedRef.current) localStorage.removeItem(openStorageKey);
    } catch { /* sem storage */ }
  }, [openKey, openStorageKey]);
  // O rascunho pode chegar depois da primeira montagem: abre o exercício guardado quando ele aparece.
  useEffect(() => {
    if (!openStorageKey || openKey) return;
    try {
      const k = localStorage.getItem(openStorageKey);
      if (k && (exercises || []).some((e) => e.key === k)) setOpenKey(k);
    } catch { /* sem storage */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exercises.length]);
  const [focusKey, setFocusKey] = useState(null);
  const nameRefs = useRef(new Map());
  // #126 (v2): o menu ⋯ do exercício aberto; #124: os «Detalhes» abertos à mão (por exercício).
  const [menuKey, setMenuKey] = useState(null);
  const [detailsOpen, setDetailsOpen] = useState(() => new Set());
  const menuBtnRefs = useRef(new Map());
  const addBtnRef = useRef(null);
  /* Depois de uma ação do ⋯ o menu fecha e o botão onde estava o foco desaparece: o foco volta ao ⋯
     do mesmo exercício; se o exercício saiu (eliminar), vai para «Adicionar exercício». */
  const [focusMoreKey, setFocusMoreKey] = useState(null);
  useEffect(() => {
    if (!focusMoreKey) return;
    const btn = menuBtnRefs.current.get(focusMoreKey);
    if (btn) btn.focus(); else addBtnRef.current?.focus();
    setFocusMoreKey(null);
  }, [focusMoreKey, exercises]);
  useEffect(() => {
    if (!menuKey) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      const btn = menuBtnRefs.current.get(menuKey);
      setMenuKey(null);
      btn?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuKey]);
  useEffect(() => { if (menuKey && menuKey !== openKey) setMenuKey(null); }, [openKey, menuKey]);
  // Quem grava pede para abrir um exercício (um valor impossível lá dentro): { key, n }.
  useEffect(() => {
    if (openRequest?.key) setOpenKey(openRequest.key);
  }, [openRequest]);
  const replace = (key, next) => onChange(exercises.map(e => (e.key === key ? next : e)));
  /* O «Anular» de uma série tirada (textos do bloco C, aprovados a 2026-12-25), com o aviso de quem usa o editor
     (`anularLinha`, useUndoToastChain): repõe a série no lugar dela, com os valores que tinha. Tirar outra substitui o
     aviso. Eliminar esse exercício, ou mudá-lo de força para cardio (ou o contrário), também o tira; eliminar outro não
     (revisão de b6fe3542). */
  const serieDeRef = useRef(null);
  const tirarSerieDe = (exKey) => { if (anularLinha && serieDeRef.current === exKey) { anularLinha.tirarTodos(); serieDeRef.current = null; } };
  const serieTirada = (exKey) => (anularLinha ? (idx, serie) => {
    anularLinha.tirarTodos();
    serieDeRef.current = exKey;
    anularLinha('Série removida.', () => {
      const cur = latestRef.current;
      const alvo = cur.find((e) => e.key === exKey);
      if (alvo && !alvo.sets.some((x) => x.key === serie.key)) {
        onChange(cur.map((e) => (e.key === exKey ? { ...e, sets: [...e.sets.slice(0, idx), serie, ...e.sets.slice(idx)] } : e)));
      }
      return true;
    }, { encadear: false });
  } : null);
  /* Eliminar um exercício leva as séries dele: com «Anular» (17.ª crítica, P2). O foco vai a «Adicionar
     exercício» (menuItem); o «Anular» repõe-no no mesmo sítio, sobre a lista desse momento, aberto. */
  const { showToast } = useToast();
  const latestRef = useRef(exercises);
  latestRef.current = exercises;
  const focusMenu = (key) => setTimeout(() => {
    const el = (key && menuBtnRefs.current.get(key)) || document.querySelector('[data-testid="exed-add"]');
    el?.focus();
  }, 60);
  const remove = (key) => {
    const i = exercises.findIndex(e => e.key === key);
    const ex = exercises[i];
    onChange(exercises.filter(e => e.key !== key));
    tirarSerieDe(key);
    /* O foco vai ao exercício vizinho (o que subiu, ou o anterior) e só sem nenhum a «Adicionar exercício»
       (19.ª crítica, igual às séries, parciais, prints e zonas). */
    setTimeout(() => {
      const blocos = [...document.querySelectorAll('[data-testid="exercicio-bloco"]')];
      const alvo = blocos[Math.min(i, blocos.length - 1)]?.querySelector('button[aria-expanded]') || document.querySelector('[data-testid="exed-add"]');
      alvo?.focus();
    }, 0);
    if (!ex) return;
    const mensagem = `${label(ex).replace(/^./, (c) => c.toUpperCase())} removido.`;
    const repor = () => {
      const cur = latestRef.current;
      if (cur.some(e => e.key === key)) return true;
      onChange([...cur.slice(0, i), ex, ...cur.slice(i)]);
      setOpenKey(key);
      return true;
    };
    const afterUndo = (ok) => { if (ok) focusMenu(key); };
    // Com o aviso de quem usa o editor (`anularExercicio`), sai com os outros «Anular» do registo (revisão de b6fe3542).
    if (anularExercicio) anularExercicio(mensagem, repor, { encadear: false, afterUndo });
    else showUndoToast(showToast, mensagem, repor, { afterUndo });
  };
  const anyUnconfirmed = exercises.some(hasUnconfirmedPlanSets);
  const toggleOpen = (key) => { openTouchedRef.current = true; setOpenKey((cur) => (cur === key ? null : key)); };

  /* #92: o exercício acabado de adicionar abre-se e o foco vai para o NOME dele (não para o do
     topo da lista, nem para nenhum outro), com o campo à vista por cima do teclado. */
  useEffect(() => {
    if (!focusKey) return;
    const el = nameRefs.current.get(focusKey);
    if (el) {
      el.focus({ preventScroll: true });
      keepVisible(el, { delay: 0 });
    }
    setFocusKey(null);
  }, [focusKey, openKey]);

  const addNew = () => {
    const ex = newExercise({ type: 'forca' });
    setOpenKey(ex.key);
    setFocusKey(ex.key);
    onChange([ex, ...exercises]);
  };

  return (
    <div className="mb-4 v2-exed">
      <span className="block text-[11px] text-[var(--text-3)] mb-1.5">Exercícios e séries</span>
      {/* Bug #71 (2026-10-19): as duas ações com destaque — antes eram texto
          pequeno no canto. "Armário" não dizia nada aqui: Biblioteca. */}
      <div className="grid grid-cols-2 gap-2 mb-2.5">
        <button
          ref={libBtnRef}
          onClick={() => { setPickerOpen(o => !o); if (!pickerOpen && onOpenLocker) onOpenLocker(); }}
          type="button"
          aria-expanded={pickerOpen}
          className="v2-arm-lib"
        >
          <BookOpen size={16} aria-hidden="true" /> Da biblioteca
        </button>
        <button
          onClick={addNew}
          data-testid="exed-add"
          ref={addBtnRef}
          type="button"
          className="v2-arm-add"
        >
          <Plus size={16} aria-hidden="true" /> Adicionar exercício
        </button>
      </div>

      {anyUnconfirmed && (
        <p className="text-[11px] text-[var(--text-2)] mb-2">
          Os números do plano são sugestão: toca ✓ em cada série que fizeres (ou «Marcar todas», no ⋯ do exercício). As que ficarem por confirmar não contam.
        </p>
      )}

      {pickerOpen && (
        <ExerciseLockerPicker
          rows={lockerRows}
          onPick={(ex) => { onChange([ex, ...exercises]); }}
          onClose={() => { setPickerOpen(false); libBtnRef.current?.focus(); }}
        />
      )}

      {exercises.length === 0 ? (
        <p className="text-[11px] text-[var(--text-3)]">Sem exercícios ainda.</p>
      ) : (
        <div className="space-y-2">
          {exercises.map(ex => {
            const type = exerciseType(ex);
            const last = lockerEntryFor(locker, ex.name);
            const lastText = describeLast(last);
            const isOpen = openKey === ex.key;
            const panelId = `ex-detalhe-${ex.key}`;
            const resumo = exerciseSummary(ex);
            const feitas = ex.sets.filter((s) => isSetDone(ex, s)).length;
            const concluido = ex.sets.length > 0 && feitas === ex.sets.length;
            const menuOpen = isOpen && menuKey === ex.key;
            const menuId = `ex-menu-${ex.key}`;
            const machine = ex.machineSettings ?? last?.machine_settings ?? '';
            // O objetivo e o «Cumpriste?» vivem na persiana «Como se faz» (pedido do Rui, 2026-12-23).
            const detailsFilled = !!String(machine).trim();
            const showDetails = detailsFilled || detailsOpen.has(ex.key);
            const menuItem = (text, onClick, danger = false) => (
              <button type="button" onClick={() => { setMenuKey(null); onClick(); setFocusMoreKey(ex.key); }}
                className={`v2-exed-menu-item${danger ? ' v2-exed-menu-danger' : ''}`}>
                {text}
              </button>
            );
            const detailFields = (
              <>
                  {type === 'forca' && (
                    <Field label="Afinação da máquina (opcional)">
                      {(id) => (
                        <FieldTextarea
                          id={id}
                          aria-label={`Afinação da máquina, ${label(ex)}`}
                          // Mostra a do Armário até ele escrever outra (decisão 10): aparece da próxima vez.
                          value={machine}
                          maxLength={120}
                          onChange={e => replace(ex.key, { ...ex, machineSettings: e.target.value })}
                          placeholder="ex.: banco furo 3, pino 6"
                        />
                      )}
                    </Field>
                  )}
              </>
            );
            return (
              <V2Block
                key={ex.key}
                className="p-0! overflow-hidden transition-colors v2-exed-ex"
                data-testid="exercicio-bloco"
                data-open={isOpen ? 'true' : 'false'}
                data-concluido={concluido ? 'true' : 'false'}
                /* #108: o aberto vê-se (contorno de 2 px); o concluído, a verde: v2-exed.css (#124). */
              >
                {/* A linha colapsada: o nome em destaque e o resumo; tocar abre/fecha. */}
                <div className="flex items-center">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => toggleOpen(ex.key)}
                    className="v2-row flex-1 min-w-0"
                    style={{ paddingLeft: 12, paddingRight: 4 }}
                  >
                    <span className="v2-row-m">
                      <span className="v2-row-t flex items-center gap-1.5 break-words">
                        {concluido && (
                          <span className="w-5 h-5 shrink-0 rounded-full flex items-center justify-center" style={{ background: 'var(--ok)', color: 'var(--ok-ink)' }} role="img" aria-label="Concluído:">
                            <Check size={12} strokeWidth={3} aria-hidden="true" />
                          </span>
                        )}
                        {(ex.name || '').trim() || 'Novo exercício'}
                        {(resumo || feitas > 0) && <span className="sr-only">, </span>}
                      </span>
                      {(resumo || feitas > 0) && (
                        <span data-testid="exercicio-resumo" className="v2-row-s break-words">
                          {resumo}{feitas > 0 ? `${resumo ? ' · ' : ''}${feitas}/${ex.sets.length} feitas` : ''}
                        </span>
                      )}
                    </span>
                    <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-[var(--text-4)] transition-transform" style={{ transform: isOpen ? 'rotate(180deg)' : 'none' }} />
                  </button>
                  {/* «Como se faz»: entre a seta e os três pontos, no exercício aberto. O objetivo e o
                      «Cumpriste?» (decisão 9: o qualitativo confirma-o ele) alteram-se lá. */}
                  {isOpen && (ex.name || '').trim() && (
                    <ComoSeFaz
                      name={ex.name}
                      target={resumo}
                      goal={ex.goal || ''}
                      goalMet={ex.goalMet ?? null}
                      editable
                      onGoal={(goal) => replace(ex.key, { ...ex, goal })}
                      onGoalMet={(goalMet) => replace(ex.key, { ...ex, goalMet })}
                    />
                  )}
                  {isOpen && (
                    <button
                      type="button"
                      ref={(el) => { if (el) menuBtnRefs.current.set(ex.key, el); else menuBtnRefs.current.delete(ex.key); }}
                      aria-label={`Mais opções, ${label(ex)}`}
                      aria-expanded={menuOpen}
                      aria-controls={menuOpen ? menuId : undefined}
                      onClick={() => setMenuKey(menuOpen ? null : ex.key)}
                      className="tap-44 shrink-0 v2-exed-more"
                    >
                      <MoreHorizontal size={18} aria-hidden="true" />
                    </button>
                  )}
                </div>
                {/* #126 (v2): o que não é o essencial do exercício aberto vive aqui. */}
                {menuOpen && (
                  <div id={menuId} className="v2-exed-menu" data-testid="exercicio-menu">
                    {type === 'forca'
                      ? menuItem('Mudar para cardio', () => { tirarSerieDe(ex.key); replace(ex.key, switchExerciseType(ex, 'cardio')); })
                      : menuItem('Mudar para força', () => { tirarSerieDe(ex.key); replace(ex.key, switchExerciseType(ex, 'forca')); })}
                    {hasUnconfirmedPlanSets(ex) && menuItem('Marcar todas as séries como feitas', () => replace(ex.key, markAllDone(ex, last)))}
                    {type === 'forca' && (repUnitOf(ex) === 's'
                      ? menuItem('Contar em repetições', () => replace(ex.key, { ...ex, repUnit: 'reps' }))
                      : menuItem('Contar em segundos', () => replace(ex.key, { ...ex, repUnit: 's' })))}
                    {/* «Remover», também a editar um treino já gravado (21.ª crítica, n.º 69): o toque só o tira
                        do formulário, como às séries, e o gravado só muda ao guardar. */}
                    {menuItem(`Remover ${label(ex)}`, () => remove(ex.key), true)}
                  </div>
                )}

                {/* O detalhe fica no DOM (escondido quando fechado): o que se escreveu não se perde. */}
                <div id={panelId} hidden={!isOpen} className="px-3 pb-3 pt-0.5 space-y-2.5">
                  <Field label="Nome do exercício" id={`gs-name-${ex.key}`}>
                    {(id) => (
                      <FieldInput
                        id={id}
                        type="text"
                        ref={(el) => { if (el) nameRefs.current.set(ex.key, el); else nameRefs.current.delete(ex.key); }}
                        aria-label="Nome do exercício"
                        value={ex.name}
                        onChange={e => replace(ex.key, renameExercise(ex, e.target.value))}
                        placeholder="Nome do exercício"
                        className="font-bold"
                        problem={nameProblem(ex)}
                      />
                    )}
                  </Field>
                  {lastText && type === 'forca' && (
                    <p className="text-[12px] text-[var(--text-3)] break-words">da última vez: {lastText}</p>
                  )}
                  {type === 'cardio'
                    ? <CardioRow ex={ex} setProblem={setProblem} onExercise={(next) => replace(ex.key, next)} onSetRemoved={serieTirada(ex.key)} />
                    : <StrengthSets ex={ex} last={last} saved={saved} setProblem={setProblem} onExercise={(next) => replace(ex.key, next)} onSetRemoved={serieTirada(ex.key)} />}
                  {/* #124 (v2): a afinação da máquina depois das séries; vazia, num «Detalhes». O objetivo e o
                      «Cumpriste?» vivem no «Como se faz» (2026-12-23). No cardio não há afinação: sem «Detalhes». */}
                  {type !== 'forca' ? null : showDetails ? (
                    <div className="v2-exed-details space-y-2.5">{detailFields}</div>
                  ) : (
                    <button type="button" className="v2-exed-details-btn" aria-expanded={false}
                      onClick={() => setDetailsOpen((prev) => new Set(prev).add(ex.key))}>
                      Detalhes <span className="v2-exed-details-hint">afinação da máquina</span>
                    </button>
                  )}
                </div>
              </V2Block>
            );
          })}
        </div>
      )}
    </div>
  );
}
