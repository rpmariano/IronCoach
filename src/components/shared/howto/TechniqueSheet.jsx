import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Check, Download, EyeOff, Image as ImageIcon, Lock, Repeat, SlidersHorizontal, Smartphone, Video } from 'lucide-react';
import { Sheet, useEscapeClose } from '../Sheet';
import { evaluateTechnique } from '../../../lib/techniqueVideo';
import { flushAllPendingFormDrafts } from '../../../utils/formDraftPersistence';
import { dropTechniqueAdvice, readTechniqueAdvice, saveTechniqueAdvice } from '../../../utils/techniqueAdvice';
import { NOTHING_CLEAR_TEXT } from '../../../utils/technique/texts';
import { todayISO } from '../../../lib/utils';
import FilmingFigure from './FilmingFigure';
import TechniquePicture from './TechniquePicture';
import '../../../styles/v2-avaliar-tecnica.css';

/* Avaliar a técnica por vídeo, o ecrã (specs/avaliar-tecnica.md; o resultado A do protótipo). Uma folha por cima da
   persiana do exercício, com quatro passos: as regras, a medir, o resultado e a falha. Descarrega-se só quando alguém
   entra. As frases são só as aprovadas na spec.
   O «Voltar» do telemóvel recua um passo de cada vez; sair da app a meio da medição volta às regras, sem erro. */

// Falhas em que a pessoa não ficou bem na imagem: o desenho mostra como.
const FRAMING_REASONS = ['corpo', 'longe', 'de_lado'];

const TITLES = { regras: 'Avaliar a minha técnica', medir: 'A medir o movimento…', resultado: 'A tua técnica', falha: 'Não consegui avaliar' };
const GROUPS = [
  { status: 'afinar', name: 'A afinar', Icon: SlidersHorizontal },
  { status: 'bem', name: 'Está bem', Icon: Check },
  { status: 'nao_vi', name: 'Não deu para ver', Icon: EyeOff },
];

/* Os dois botões que abrem o telemóvel: a câmara ou a galeria. Abrir a câmara pode fazer o Android matar a app: o que
   estiver escrito no registo por baixo grava-se antes. */
function useVideoPicker(onVideo) {
  const camera = useRef(null);
  const gallery = useRef(null);
  const open = (input) => { flushAllPendingFormDrafts(); input.current?.click(); };
  const onChange = (e) => {
    e.stopPropagation(); // o registo por baixo não tem nada com isto
    const file = e.target.files?.[0];
    e.target.value = ''; // o mesmo vídeo pode escolher-se outra vez
    if (file) onVideo(file);
  };
  return {
    film: () => open(camera),
    pick: () => open(gallery),
    inputs: (
      <>
        <input ref={camera} type="file" accept="video/*" capture="environment" hidden onChange={onChange} data-testid="tecnica-camara" />
        <input ref={gallery} type="file" accept="video/*" hidden onChange={onChange} data-testid="tecnica-galeria" />
      </>
    ),
  };
}

function Rules() {
  return (
    <>
      <FilmingFigure />
      <p className="v2-tec-first">Filma de lado, com o corpo inteiro.</p>
      <ul className="v2-tec-rules" role="list">
        <li><Smartphone size={20} aria-hidden="true" /><span>Pousa o telemóvel, para não mexer.</span></li>
        <li><Repeat size={20} aria-hidden="true" /><span>Faz 3 a 5 repetições, até 15 segundos.</span></li>
      </ul>
      <ul className="v2-tec-notes" role="list">
        <li><Lock size={17} aria-hidden="true" /><span>O vídeo não sai do teu telemóvel nem fica guardado.</span></li>
        <li><Download size={17} aria-hidden="true" /><span>Da primeira vez, descarrega cerca de 24 MB.</span></li>
      </ul>
    </>
  );
}

/* Enquanto o motor descarrega não há fração: a barra anda sem dizer quanto falta. */
function Measuring({ progress }) {
  const known = progress > 0;
  return (
    <div className="v2-tec-measure">
      <FilmingFigure />
      <div
        className={`v2-tec-bar${known ? '' : ' is-waiting'}`}
        role="progressbar"
        aria-label={TITLES.medir}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={known ? Math.round(progress * 100) : undefined}
      >
        <i style={known ? { transform: `scaleX(${progress})` } : undefined} />
      </div>
    </div>
  );
}

function Point({ point, chosen, onChoose }) {
  return (
    <button type="button" className="v2-tec-pt" aria-pressed={chosen} onClick={onChoose}>
      <b>{point.title}</b>
      {point.detail && <span>{point.detail}</span>}
    </button>
  );
}

/* O que não se viu não tem imagem para mostrar: diz-se o nome, e não se toca. */
const Unseen = ({ point }) => <p className="v2-tec-unseen">{point.title}</p>;

function Result({ result }) {
  const [chosen, setChosen] = useState(result.points[0].id);
  const pictureRef = useRef(null);
  // Numa folha baixa a imagem não está presa: ao tocar num ponto, volta a ver-se.
  const choose = (id) => { setChosen(id); pictureRef.current?.scrollIntoView?.({ block: 'nearest' }); };
  const baseId = useId();
  const point = result.points.find((p) => p.id === chosen);
  return (
    <>
      <div ref={pictureRef} className="v2-tec-pin">
        <TechniquePicture point={point} width={result.width} height={result.height} />
      </div>
      {GROUPS.map(({ status, name, Icon }) => {
        const points = result.points.filter((p) => p.status === status);
        return points.length > 0 && (
          <section key={status} className={`v2-tec-group is-${status}`} aria-labelledby={`${baseId}${status}`}>
            <h3 id={`${baseId}${status}`}><Icon size={17} aria-hidden="true" />{name}</h3>
            {points.map((p) => status === 'nao_vi' ? <Unseen key={p.id} point={p} /> : <Point key={p.id} point={p} chosen={p.id === chosen} onChoose={() => choose(p.id)} />)}
          </section>
        );
      })}
      <p className="v2-tec-foot">São medidas aproximadas, tiradas do vídeo.</p>
    </>
  );
}

/**
 * @param {string} name  o exercício, como se escreve
 * @param {string} exerciseId  o id do catálogo
 * @param {string|null} userId  de quem é o conselho guardado
 * @param {() => void} onClose
 */
export default function TechniqueSheet({ name, exerciseId, userId, onClose }) {
  const [step, setStep] = useState({ name: 'regras' });
  const [progress, setProgress] = useState(0);
  const runRef = useRef(null); // a medição em curso: a resposta de uma que já não é esta deita-se fora
  const closeRef = useRef(null);
  const titleRef = useRef(null);
  const contentRef = useRef(null);

  const stop = useCallback(() => { runRef.current?.abort(); runRef.current = null; }, []);
  useEffect(() => stop, [stop]);
  const toRules = useCallback(() => { stop(); setStep({ name: 'regras' }); }, [stop]);
  useEscapeClose(toRules, step.name !== 'regras');

  const measure = async (file) => {
    stop();
    const run = new AbortController();
    runRef.current = run;
    setProgress(0);
    setStep({ name: 'medir' });
    let result;
    try {
      result = await evaluateTechnique(file, exerciseId, { signal: run.signal, onProgress: (f) => { if (runRef.current === run) setProgress(f); } });
    } catch {
      result = null; // a app saiu do ecrã a meio: volta-se às regras
    }
    if (runRef.current !== run) return;
    runRef.current = null;
    if (!result) { setStep({ name: 'regras' }); return; }
    if (!result.ok) { setStep({ name: 'falha', reason: result.reason, text: result.text || null }); return; }
    // Só com o que não se viu, não há avaliação para mostrar.
    const points = result.points.filter((p) => p.title);
    if (!points.some((p) => p.status !== 'nao_vi')) { setStep({ name: 'falha', text: NOTHING_CLEAR_TEXT }); return; }
    const saved = readTechniqueAdvice(userId, exerciseId);
    if (saved && points.some((p) => p.id === saved.point && p.status === 'bem')) dropTechniqueAdvice(userId, exerciseId);
    setStep({ name: 'resultado', result: { ...result, points } });
  };
  const video = useVideoPicker(measure);

  // Cada passo começa do topo e com o foco no título: o botão em que se tocou já não existe.
  const shown = useRef(step.name);
  useEffect(() => {
    if (shown.current === step.name) return;
    shown.current = step.name;
    const body = contentRef.current?.closest('.v2-sh-body');
    if (body) body.scrollTop = 0;
    titleRef.current?.focus({ preventScroll: true });
  }, [step.name]);

  const advice = step.name === 'resultado' ? step.result.points.find((p) => p.status === 'afinar') : null;
  const save = () => {
    saveTechniqueAdvice(userId, exerciseId, { point: advice.id, date: todayISO() });
    closeRef.current?.();
  };

  const filmAgain = <button type="button" className="v2-btn" onClick={video.film}><Video size={18} aria-hidden="true" /> Filmar outra vez</button>;
  const pick = <button type="button" className="v2-btn is-quiet" onClick={video.pick}><ImageIcon size={18} aria-hidden="true" /> Escolher um vídeo</button>;
  const footer = {
    regras: <><button type="button" className="v2-btn" onClick={video.film}><Video size={18} aria-hidden="true" /> Filmar</button>{pick}</>,
    medir: <button type="button" className="v2-btn is-quiet" onClick={toRules}>Cancelar</button>,
    resultado: advice
      ? <button type="button" className="v2-btn" onClick={save}>Guardar para a próxima vez</button>
      : <button type="button" className="v2-btn" onClick={toRules}>Filmar outra vez</button>,
    falha: <>{filmAgain}{pick}</>,
  }[step.name];
  const spoken = { regras: '', medir: TITLES.medir, resultado: TITLES.resultado, falha: [TITLES.falha, step.text].filter(Boolean).join('. ') }[step.name];

  return (
    <Sheet
      testId="tecnica-sheet"
      onClose={onClose}
      closeRef={closeRef}
      maxHeight="92dvh"
      fullHeight
      title={<span className="v2-howto-title"><span ref={titleRef} tabIndex={-1} className="v2-tec-title">{TITLES[step.name]}</span><small>{name}</small></span>}
      footer={<div className="v2-tec-actions">{footer}</div>}
    >
      <div ref={contentRef} className="v2-tec" data-step={step.name}>
        {/* Sempre montada: quem ouve sabe quando começa, quando acaba e quando falha. */}
        <p className="sr-only" role="status">{spoken}</p>
        {video.inputs}
        {step.name === 'regras' && <Rules />}
        {step.name === 'medir' && <Measuring progress={progress} />}
        {step.name === 'resultado' && (
          <>
            <Result result={step.result} />
            {advice && <button type="button" className="v2-tec-again" onClick={toRules}>Filmar outra vez</button>}
          </>
        )}
        {step.name === 'falha' && (
          <>
            {step.text && <p className="v2-tec-why">{step.text}</p>}
            {FRAMING_REASONS.includes(step.reason) && <FilmingFigure />}
          </>
        )}
      </div>
    </Sheet>
  );
}
