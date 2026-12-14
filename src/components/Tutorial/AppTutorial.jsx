import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useEscapeClose } from '../shared/Sheet';
import {
  House,
  Plus,
  Trophy,
  MessageSquare,
  Sparkles,
  ChevronRight,
  ChevronLeft,
  X,
} from 'lucide-react';
import CoachAvatar from '../Coach/CoachAvatar';
import { TUTORIAL_STEPS, markTutorialDoneLocally } from '../../utils/tutorial';
import { useAppStore } from '../../store';
import '../../styles/v2-components.css';
import '../../styles/v2-arranque.css';

/* O ícone de cada passo do tutorial, na cor do passo (o ciano dela, ou o âmbar da prova): a cor
   vem de --tut, posto no cartão (.v2-arr-tut-card, em v2-arranque.css). */
function StepIcon({ iconKey, size = 32 }) {
  switch (iconKey) {
    case 'coach':
      return <CoachAvatar size={size + 14} mood="proud" />;
    case 'home':
      return <House size={size} aria-hidden="true" />;
    case 'plus':
      return <Plus size={size + 4} aria-hidden="true" />;
    case 'trophy':
      return <Trophy size={size} aria-hidden="true" />;
    case 'chat':
      return <MessageSquare size={size} aria-hidden="true" />;
    default:
      return <Sparkles size={size} aria-hidden="true" />;
  }
}

export default function AppTutorial({ onClose, onFinish, isFirstArrival = false }) {
  const [stepIndex, setStepIndex] = useState(0);
  const containerRef = useRef(null);
  const primaryBtnRef = useRef(null);

  const profile = useAppStore((s) => s.profile);
  const session = useAppStore((s) => s.session);
  const setTutorialOpen = useAppStore((s) => s.setTutorialOpen);
  const setOnboardingOpen = useAppStore((s) => s.setOnboardingOpen);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const userId = session?.user?.id || profile?.id || 'anon';

  const totalSteps = TUTORIAL_STEPS.length;
  const currentStep = TUTORIAL_STEPS[stepIndex];
  const isLastStep = stepIndex === totalSteps - 1;

  // Fecha e marca como concluído no localStorage
  const handleComplete = useCallback((targetTab = null) => {
    markTutorialDoneLocally(userId);
    if (session?.user?.id) markTutorialDoneLocally(session.user.id);
    if (profile?.id) markTutorialDoneLocally(profile.id);
    setTutorialOpen(false);

    if (typeof window !== 'undefined' && window.location.search.includes('tutorial=')) {
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('tutorial');
        window.history.replaceState({}, '', url.pathname + (url.search ? url.search : '') + url.hash);
      } catch (_) { /* ignore */ }
    }

    if (isFirstArrival) {
      setOnboardingOpen(true);
    } else if (targetTab) {
      setActiveTab(targetTab);
    }
    if (onFinish) onFinish({ startOnboarding: isFirstArrival });
    if (onClose) onClose();
  }, [userId, session, profile, setTutorialOpen, setOnboardingOpen, setActiveTab, onFinish, onClose, isFirstArrival]);

  const handleNext = () => {
    if (isLastStep) {
      handleComplete(isFirstArrival ? null : 'home');
    } else {
      setStepIndex((idx) => Math.min(totalSteps - 1, idx + 1));
    }
  };

  const handlePrev = () => {
    setStepIndex((idx) => Math.max(0, idx - 1));
  };

  // Esc e o «voltar» do telemóvel fecham, pela pilha partilhada (Sheet.jsx); as setas navegam.
  useEscapeClose(() => handleComplete());
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'ArrowRight' && !isLastStep) {
        e.preventDefault();
        handleNext();
      } else if (e.key === 'ArrowLeft' && stepIndex > 0) {
        e.preventDefault();
        handlePrev();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isLastStep, stepIndex, handleComplete]);

  // Foco inicial no botão de ação
  useEffect(() => {
    primaryBtnRef.current?.focus();
  }, [stepIndex]);

  const isRace = currentStep.tone === 'race';

  /* No Design v2 (lote 2 da migração): o véu do tema (--bg-scrim) sem desfoque, um painel plano
     de raio 8, sem brilhos nem sombras; os pontos são alvos de 44 px. Estilos em v2-arranque.css. */
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="tutorial-step-title"
      aria-describedby="tutorial-step-desc"
      className="v2-arr v2-arr-tut"
      onClick={(e) => {
        // Clicar fora do cartão principal fecha o tutorial
        if (e.target === e.currentTarget) handleComplete();
      }}
    >
      <div
        ref={containerRef}
        className={`v2-arr-tut-card animate-fade-in${isRace ? ' is-race' : ''}`}
      >
        <header className="v2-arr-tut-head">
          <span className="v2-arr-tut-step">
            <span className="v2-num">{stepIndex + 1}/{totalSteps}</span>
            {currentStep.badge}
          </span>

          <button
            type="button"
            onClick={() => handleComplete()}
            className="v2-arr-x"
            aria-label="Saltar tutorial"
          >
            <X size={20} />
          </button>
        </header>

        <main className="v2-arr-tut-body">
          <div className="v2-arr-tut-ic">
            <StepIcon iconKey={currentStep.iconKey} />
          </div>

          <h2 id="tutorial-step-title" className="v2-arr-tut-h">
            {currentStep.title}
          </h2>

          <p className="v2-arr-tut-lead">
            {currentStep.lead}
          </p>

          <p id="tutorial-step-desc" className="v2-arr-tut-d">
            {currentStep.description}
          </p>

          {/* A dica da Carol: o traço dela à esquerda, como as notas do arranque. */}
          {currentStep.tip && (
            <div className="v2-arr-say">
              <i aria-hidden="true" />
              <p>
                <b>Dica da Carol</b>
                {currentStep.tip}
              </p>
            </div>
          )}
        </main>

        <footer className="v2-arr-tut-foot">
          <nav aria-label="Passos do tutorial" className="v2-arr-dots">
            {TUTORIAL_STEPS.map((step, idx) => (
              <button
                key={step.id}
                type="button"
                onClick={() => setStepIndex(idx)}
                aria-label={`Ir para passo ${idx + 1}: ${step.title}`}
                aria-current={idx === stepIndex ? 'step' : undefined}
                className="v2-arr-dot"
              >
                <span aria-hidden="true" />
              </button>
            ))}
          </nav>

          <div className="v2-arr-tut-acts">
            {stepIndex > 0 && (
              <button type="button" onClick={handlePrev} className="v2-btn is-quiet">
                <ChevronLeft size={18} aria-hidden="true" />
                <span>Anterior</span>
              </button>
            )}

            <button
              ref={primaryBtnRef}
              type="button"
              onClick={handleNext}
              className={`v2-btn${isRace ? ' is-race' : ''}`}
            >
              <span>{isLastStep ? (isFirstArrival ? 'Avançar para o arranque' : 'Começar a treinar') : 'Continuar'}</span>
              {isLastStep && isFirstArrival && <Sparkles size={18} aria-hidden="true" />}
              {!isLastStep && <ChevronRight size={18} aria-hidden="true" />}
            </button>
          </div>

          {!isLastStep && (
            <button
              type="button"
              onClick={() => handleComplete(isFirstArrival ? null : 'home')}
              className="v2-arr-link"
            >
              {isFirstArrival ? 'Saltar tutorial e ir para o arranque' : 'Saltar tutorial e ir para o Início'}
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
