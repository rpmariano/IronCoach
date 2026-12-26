import React, { useEffect, useRef, useState } from 'react';
import { PersonStanding } from 'lucide-react';
import { AUTH_OFFLINE_TEXT } from '../../../utils/authNetwork';
import { dayLabel } from '../../../utils/dayLabel';

/* A entrada da avaliação da técnica na persiana «Como se faz» (specs/avaliar-tecnica.md), só para testers e só nos
   exercícios que se medem. O ecrã, as contas e as frases descarregam-se quando alguém entra: aqui não se importa
   nada disso. */

/** O botão. A folha abre por cima da persiana; se nem o código dela chegar, diz-se porquê aqui. */
export function TechniqueButton({ name, exerciseId, userId, onClosed }) {
  const [screen, setScreen] = useState(null); // { Sheet }
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const buttonRef = useRef(null);
  const aliveRef = useRef(true);
  const loadingRef = useRef(false);
  useEffect(() => { aliveRef.current = true; return () => { aliveRef.current = false; }; }, []);

  const enter = async () => {
    if (loadingRef.current) return;
    buttonRef.current?.focus({ preventScroll: true }); // no Safari tocar num botão não o foca, e é daqui que a folha sabe onde está
    setFailed(false);
    if (!screen) {
      loadingRef.current = true;
      try {
        const { default: TechniqueSheet } = await import('./TechniqueSheet');
        if (!aliveRef.current) return;
        setScreen({ Sheet: TechniqueSheet });
      } catch {
        if (aliveRef.current) setFailed(true);
        return;
      } finally {
        loadingRef.current = false;
      }
    }
    setOpen(true);
  };

  return (
    <>
      {failed && <p className="v2-howto-tec-fail" role="alert">{AUTH_OFFLINE_TEXT}</p>}
      <button ref={buttonRef} type="button" className="v2-btn v2-howto-tec" onClick={enter} data-testid="tecnica-entrar">
        <PersonStanding size={20} aria-hidden="true" /> Avaliar a minha técnica
      </button>
      {open && screen && <screen.Sheet name={name} exerciseId={exerciseId} userId={userId} onClose={() => { setOpen(false); onClosed?.(); }} />}
    </>
  );
}

/** «Da última avaliação»: a frase do ponto guardado e o dia. */
export function LastAdvice({ advice }) {
  const [text, setText] = useState(null);
  const point = advice?.point;
  useEffect(() => {
    if (!point) return undefined;
    let alive = true;
    import('../../../utils/technique/texts').then(({ adviceText }) => { if (alive) setText({ point, ...adviceText(point) }); }).catch(() => {});
    return () => { alive = false; };
  }, [point]);
  if (!point || text?.point !== point || !text.title) return null;
  return (
    <section className="v2-howto-last" aria-label="Da última avaliação" data-testid="tecnica-ultima">
      <h3>Da última avaliação</h3>
      <p>{text.title}</p>
      {text.detail && <p className="is-detail">{text.detail}</p>}
      <small>{dayLabel(advice.date)}</small>
    </section>
  );
}
