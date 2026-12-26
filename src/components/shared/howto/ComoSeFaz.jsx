import React, { forwardRef, useReducer, useRef, useState } from 'react';
import { Check, Video } from 'lucide-react';
import { Sheet } from '../Sheet';
import { FieldTextarea } from '../registration/Field';
import { isMeasurableGoal } from '@formulas/goalCheck.ts';
import { findExerciseGuide as findDefault } from '../../../data/exerciseGuide';
import { useAppStore } from '../../../store';
import { useDraftUserId } from '../../../utils/useDraftUserId';
import { isTester } from '../../../utils/isTester';
import { hasTechnique } from '../../../utils/technique/ids';
import { readTechniqueAdvice } from '../../../utils/techniqueAdvice';
import { LastAdvice, TechniqueButton } from './TechniqueEntry';
import '../../../styles/v2-como-se-faz.css';

/* «Como se faz» (pedido do Rui, 2026-12-23; specs/como-se-faz-exercicio.md, «Decisão do Rui»): um botão
   «?» em cada exercício (O plano, a proposta, o registo de ginásio e o Armário) que abre uma persiana com
   o objetivo, os músculos, os passos, o erro mais comum e os vídeos. O objetivo sai do ecrã do exercício
   e vive aqui; no registo altera-se aqui («Alterar») e o «Cumpriste?» segue as regras de sempre (só com
   um objetivo que não se mede pelos números). Abrir e fechar não muda nada.
   O botão é a cores (a exceção à regra dos botões neutros, pedida pelo Rui): `--howto-bg`, uma só
   variável em v2-como-se-faz.css. */

/* Pelo BASE_URL, como a CarolMuscleAnatomy (revisão do «Como se faz», 2; bloqueava): no GitHub Pages a app
   vive num subcaminho, e «/carol-anatomia/» dava 404 (a Carol não aparecia). */
const SRC = `${import.meta.env.BASE_URL || '/'}carol-anatomia/`;

// Os nomes das camadas de public/carol-anatomia, como se dizem.
const MUSCULOS = {
  antebracos: 'antebraços', biceps: 'bíceps', cardio: 'coração e pulmões', core: 'core', costas: 'costas',
  coxas: 'coxas', gemeos: 'gémeos', gluteos: 'glúteos', ombros: 'ombros', peito: 'peito', triceps: 'tríceps',
};
export function musclesText(keys = []) {
  const nomes = keys.map((k) => MUSCULOS[k] || k).filter(Boolean);
  if (!nomes.length) return '';
  const frase = nomes.length === 1 ? nomes[0] : `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)}`;
  return frase.charAt(0).toUpperCase() + frase.slice(1);
}

/** A pesquisa do YouTube: só o nome do exercício, nada do atleta. */
export const videosUrl = (name) => `https://www.youtube.com/results?search_query=${encodeURIComponent(`como fazer ${String(name || '').trim().toLowerCase()}`)}`;

/** O botão «?»: 30 px à vista, 44 px de alvo, sem linha nova no exercício. */
export const HowToButton = forwardRef(function HowToButton({ name, onClick }, ref) {
  return (
    <button ref={ref} type="button" className="v2-howto-q tap-44 shrink-0" aria-label={`Como se faz: ${name}`} onClick={onClick} data-testid="howto-open">
      <i aria-hidden="true">?</i>
    </button>
  );
});

/** O que se escreve em «Trabalha»: o texto do catálogo, quando os nomes das camadas enganam (o tibial
 *  acende a camada dos gémeos); senão, os nomes das camadas. */
const trabalhaText = (guide) => (guide.trabalha ? guide.trabalha.charAt(0).toUpperCase() + guide.trabalha.slice(1) : musclesText(guide.muscles));

function Anatomia({ guide }) {
  // Uma camada que não carrega (sem rede, ou um ficheiro em falta) mostra a descrição em vez de um
  // retângulo escuro vazio (revisão do «Como se faz», 5).
  const [falhou, setFalhou] = useState(false);
  const lado = guide.lado === 'costas' ? 'costas' : 'frente';
  // «cardio» não é uma camada: troca a base pela do cardio e junta o coração (como na CarolMuscleAnatomy).
  const cardio = (guide.muscles || []).includes('cardio');
  const camadas = [cardio ? 'cardio' : 'base', ...(guide.muscles || []).filter((m) => m !== 'cardio'), ...(cardio ? ['cardio_coracao'] : [])];
  const descricao = `A Carol com ${trabalhaText(guide).toLowerCase()} em destaque`;
  if (falhou) return <p className="v2-howto-half is-fail" data-testid="howto-anatomia-falhou">{descricao}</p>;
  return (
    <div className={`v2-howto-half is-${lado}`} role="img" aria-label={descricao}>
      {camadas.map((c) => <img key={c} src={`${SRC}anatomia_${c}.webp`} alt="" loading="lazy" decoding="async" onError={() => setFalhou(true)} />)}
    </div>
  );
}

/**
 * A persiana. `editable`: no registo, com `onGoal(texto)` e `onGoalMet(true|false|null)`.
 */
export function HowToSheet({ name, target = '', goal = '', goalMet = null, editable = false, onGoal, onGoalMet, onClose, findGuide = findDefault }) {
  const guide = findGuide(name);
  const [editing, setEditing] = useState(false);
  // Avaliar a técnica por vídeo: só para testers, e só nos exercícios que se medem (specs/avaliar-tecnica.md).
  const canAssess = useAppStore(isTester) && hasTechnique(guide?.id);
  const userId = useDraftUserId();
  // Lido a cada render: a conta, o exercício ou quem é tester podem mudar com a persiana aberta.
  const [, reread] = useReducer((n) => n + 1, 0);
  const advice = canAssess ? readTechniqueAdvice(userId, guide.id) : null;
  const temObjetivo = !!String(goal || '').trim();
  const mostraObjetivo = temObjetivo || editable;
  const pedeCumpriste = editable && temObjetivo && !isMeasurableGoal(goal);

  const objetivo = mostraObjetivo && (
    <div className="v2-howto-goal">
      <div className="v2-howto-goal-h">
        <h3 id="howto-objetivo">Objetivo</h3>
        {editable && !editing && (
          <button type="button" className="v2-howto-edit" onClick={() => setEditing(true)}>{temObjetivo ? 'Alterar' : 'Escrever'}</button>
        )}
      </div>
      {editable && editing ? (
        <FieldTextarea
          autoFocus
          aria-label={`Objetivo, ${name}`}
          value={goal || ''}
          maxLength={200}
          onChange={(e) => onGoal?.(e.target.value)}
          placeholder="ex.: descida controlada em 3 s"
        />
      ) : temObjetivo ? <p className="v2-howto-goal-p">{goal}</p> : null}
    </div>
  );
  const cumpriste = pedeCumpriste && (
    <div role="group" aria-label="Cumpriste o objetivo?" className="v2-howto-met">
      <span>Cumpriste o objetivo?</span>
      {[[true, 'Sim'], [false, 'Não']].map(([value, text]) => (
        <button key={text} type="button" aria-pressed={goalMet === value} onClick={() => onGoalMet?.(goalMet === value ? null : value)}>
          {goalMet === value && <Check size={13} className="inline mr-1 -mt-0.5" aria-hidden="true" />}{text}
        </button>
      ))}
    </div>
  );

  return (
    <Sheet
      testId="howto-sheet"
      onClose={onClose}
      /* Até 92% da altura (revisão do «Como se faz», 3): a 80% o objetivo, os passos e o erro não cabiam
         num ecrã de 390 × 844 e o «Ver vídeos» ficava longe do que se estava a ler. */
      maxHeight="92dvh"
      title={<span className="v2-howto-title">{name}{target ? <small className="v2-num">{target}</small> : null}</span>}
      footer={(
        <>
        {canAssess && <TechniqueButton name={name} exerciseId={guide.id} userId={userId} onClosed={reread} />}
        <a className="v2-howto-vid" href={videosUrl(name)} target="_blank" rel="noopener noreferrer" data-testid="howto-videos">
          <Video size={18} aria-hidden="true" /> Ver vídeos no YouTube
        </a>
        </>
      )}
    >
      <div className="v2-howto">
        {guide ? (
          <>
            <div className="v2-howto-side">
              <Anatomia guide={guide} />
              <div className="min-w-0">
                {objetivo}
                {trabalhaText(guide) && <p className="v2-howto-cap">Trabalha: <b>{trabalhaText(guide)}</b></p>}
              </div>
            </div>
            {/* A pergunta logo a seguir ao objetivo, antes dos passos (revisão da persiana): no fim ficava longe dele. */}
            {cumpriste}
            {canAssess && <LastAdvice advice={advice} />}
            <div className="v2-howto-blk">
              {/* Um nome que serve a mais de uma versão diz qual é a explicada (`versao`). */}
              <h3>{guide.versao ? `Como se faz: ${guide.versao}` : 'Como se faz'}</h3>
              {/* Uma lista numerada para quem ouve (revisão do «Como se faz», 6): com list-style: none o
                  Safari tira a semântica de lista, e o número estava escondido. role="list" devolve-a e o
                  número lê-se com o passo («1. Fica de pé…»). */}
              <ol className="v2-howto-steps" role="list">
                {(guide.steps || []).map((p, i) => <li key={i}><i>{i + 1}<span className="sr-only">.</span></i><span>{p}</span></li>)}
              </ol>
              {guide.mistake && <p className="v2-howto-err"><b>Erro mais comum:</b> {guide.mistake}</p>}
            </div>
          </>
        ) : (
          <>
            {objetivo}
            {cumpriste}
            <div className={mostraObjetivo ? 'v2-howto-blk' : undefined}>
              <p className="v2-howto-none">Ainda não tenho a explicação deste exercício. Vê nos vídeos como se faz.</p>
            </div>
          </>
        )}
      </div>
    </Sheet>
  );
}

/** O botão e a persiana juntos, para quem só mostra (O plano, a proposta, o Armário) ou edita (o registo). */
export default function ComoSeFaz(props) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef(null);
  const name = String(props.name || '').trim();
  if (!name) return null;
  /* O foco volta ao «?» ao fechar, por qualquer saída: no Safari tocar num botão não o foca, e a
     persiana não sabia a quem o devolver. */
  const fechar = () => { setOpen(false); setTimeout(() => btnRef.current?.focus({ preventScroll: true }), 0); };
  return (
    <>
      {/* O «?» fica com o foco antes de abrir (revisão da persiana): no Safari tocar num botão não o foca. */}
      <HowToButton ref={btnRef} name={name} onClick={() => { btnRef.current?.focus({ preventScroll: true }); setOpen(true); }} />
      {open && <HowToSheet {...props} name={name} onClose={fechar} />}
    </>
  );
}
