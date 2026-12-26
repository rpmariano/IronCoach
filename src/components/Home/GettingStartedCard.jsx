import React, { useEffect, useMemo, useState } from 'react';
import { Check, ChevronRight, X } from 'lucide-react';
import { useAppStore } from '../../store';
import { buildGettingStarted, isGettingStartedComplete } from '../../utils/gettingStarted';
import { firstDaySliceFailed } from '../../utils/carolWelcome';
import useTodayISO from '../../utils/useTodayISO';
import '../../styles/v2-inicio-pecas.css';

/* Cartão "O que falta para começar" no Início (2026-10-04). A dispensa é por
   utilizador, no mesmo padrão do onboardingLocalKey (utils/onboarding.js);
   localStorage pode falhar (modo privado), por isso tudo em try/catch. */
export const gettingStartedDismissKey = (userId) => `ironcoach_getting_started_dismissed_${userId || 'anon'}`;
export const gettingStartedCompletedKey = (userId) => `ironcoach_getting_started_completed_${userId || 'anon'}`;

function readFlag(key) {
  try { return localStorage.getItem(key) === '1'; } catch { return false; }
}
function writeFlag(key) {
  try { localStorage.setItem(key, '1'); } catch { /* modo privado: fica só nesta sessão */ }
}

export default function GettingStartedCard({ onAction }) {
  const profile = useAppStore((s) => s.profile);
  const raceEvents = useAppStore((s) => s.raceEvents);
  const runs = useAppStore((s) => s.runs);
  const meals = useAppStore((s) => s.meals);
  // Quem já tem registos já começou (11.ª crítica, P3): a lista continua na Evolução.
  const started = useAppStore((s) => [s.runs, s.meals, s.gymSessions, s.bodyAssessments].some((l) => l?.length > 0));
  // 2026-10-04: enquanto os dados não chegaram, listas vazias não são "nada registado".
  const dataPending = useAppStore((s) => s.dataPending);
  // Com uma fatia falhada, listas vazias também não são «nada registado» (21.ª crítica, n.º 2).
  const failed = useAppStore((s) => firstDaySliceFailed(s.failedSlices, s.readSlices));
  const userId = profile?.id;
  const today = useTodayISO();

  // Dispensa/conclusão em memória por utilizador (nunca partilhada entre contas
  // na mesma montagem); o localStorage é lido a cada render porque o perfil pode
  // chegar depois do 1.º render. Sem userId não se grava (a chave _anon seria
  // partilhada por todas as contas do dispositivo).
  const [session, setSession] = useState({ dismissed: {} });
  const items = useMemo(
    () => buildGettingStarted({ profile, raceEvents, runs, meals, todayISO: today }),
    [profile, raceEvents, runs, meals, today],
  );
  const complete = !dataPending && !failed && isGettingStartedComplete(items);

  // As refeições são uma janela móvel de 7 dias, logo "feito" não é monótono:
  // lembra-se a primeira conclusão para o cartão de arranque não voltar como
  // aviso de adesão quando falha um dia.
  useEffect(() => {
    if (!complete || !userId) return;
    writeFlag(gettingStartedCompletedKey(userId));
  }, [complete, userId]);

  if (dataPending || failed || started) return null;
  const dismissed = !!session.dismissed[userId] || (userId && readFlag(gettingStartedDismissKey(userId)));
  const wasCompleted = complete || (userId && readFlag(gettingStartedCompletedKey(userId)));
  if (dismissed || wasCompleted) return null;

  const doneCount = items.filter((i) => i.done).length;
  const dismiss = () => {
    if (userId) writeFlag(gettingStartedDismissKey(userId));
    setSession((s) => ({ ...s, dismissed: { ...s.dismissed, [userId]: true } }));
  };

  return (
    // Em v2 (lote 2, 2026-12-07): o título e a contagem por cima, um painel plano por baixo, os
    // passos separados por filetes (v2-inicio-pecas.css). O título fica no 1.º div e o painel no 2.º,
    // como o .v2-embed do Início v2 os espera (v2-components.css).
    <section aria-label="O que falta para começar" data-testid="getting-started" className="v2-inp-gs">
      <div className="v2-inp-gs-head">
        <h2 className="v2-inp-gs-title">O que falta para começar</h2>
        <span className="v2-inp-gs-count v2-num">{doneCount} de {items.length}</span>
      </div>

      <div className="v2-inp-gs-panel">
        {/* Uma frase a dizer PARA QUE serve, que a lista do Overview não tinha:
            sem ela, "Registar 3 corridas" parece trabalho de casa. */}
        <p className="v2-inp-gs-why">
          Com isto feito, consigo dizer-te como estás e montar o plano até à prova.
        </p>

        <ul className="v2-inp-gs-list">
          {items.map((item) => (
            <li key={item.key} className="v2-inp-gs-item">
              <span aria-hidden="true" className={`v2-inp-gs-mark${item.done ? ' is-done' : ''}`}>
                {item.done && <Check size={12} />}
              </span>

              {item.done ? (
                <span className="v2-inp-gs-done">
                  {item.label}
                  <span className="sr-only"> (feito)</span>
                </span>
              ) : (
                <button type="button" className="v2-inp-gs-btn" onClick={() => onAction(item.key)}>
                  <span>{item.label}</span>
                  {item.progress
                    ? <span className="v2-inp-gs-progress">{item.progress}</span>
                    : <ChevronRight size={16} aria-hidden="true" className="v2-inp-gs-go" />}
                </button>
              )}
            </li>
          ))}
        </ul>

        {/* "Dispensar" (era "Agora não", 2026-10-05): a marca é para sempre,
            por utilizador — e na convenção dos botões da Carol "Agora não" é
            só até amanhã. */}
        <div className="v2-inp-gs-actions">
          <button type="button" className="v2-act" onClick={dismiss} aria-label="Dispensar este aviso">
            <X size={14} aria-hidden="true" /> Dispensar
          </button>
        </div>
      </div>
    </section>
  );
}

