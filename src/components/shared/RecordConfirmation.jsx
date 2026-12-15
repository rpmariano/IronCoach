import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Trophy } from 'lucide-react';
import { prefersReducedMotion } from '../../utils/coachBubbles';
import { useEscapeClose } from './Sheet';
import CoachAvatar from '../Coach/CoachAvatar';
import { useAppStore } from '../../store';
import { AchievementIcon } from './AchievementCard';
import '../../styles/v2-momentos.css';
import { haptic } from '../../utils/haptics';

/**
 * "Registo confirmado" — animação 6 de `design/IronCoach - Animacoes.dc.html`:
 * «Os cinco registos e o "Registar sessão". Pequeno impulso elástico, depois
 * desaparece sozinho e devolve o atleta ao Início. É a recompensa da app — o
 * único sítio onde vale a pena um exagero.»
 *
 * 420 ms de impulso (--dur-confirm, --ease-spring, overshoot 1,12), halo a
 * dissipar-se, e aos 900 ms (--dur-confirm-exit) chama `onDone` — é o
 * `onDone` que fecha o ecrã de registo e leva o atleta ao destino normal
 * (o Calendário no dia do registo, com o cartão do que ficou gravado).
 *
 * `prefers-reduced-motion`: o check aparece e sai aos 120 ms — a confirmação
 * continua a ler-se, só não se mexe. As animações em si já são encurtadas
 * pelos tokens e pela regra global de globals.css; o que este componente tem
 * de garantir é que o TEMPO ATÉ `onDone` acompanha, senão o ecrã ficava 900 ms
 * parado à espera de uma animação que já acabou.
 *
 * `tone="race"` — o dia da prova (specs/prova-concluida.md §4). Mesma
 * animação, outra leitura: âmbar em vez de verde e um troféu em vez do
 * visto, porque o que acabou de acontecer não foi "mais um registo" mas a
 * prova para a qual o ciclo inteiro foi montado. O rótulo traz o nome dela
 * ("Meia de Lisboa concluída"), escrito por quem monta.
 *
 * ── Dispensa manual (relatado pelo utilizador, "Registo da prova") ─────────
 * Primeiro foram só as mensagens de PARABÉNS — a prova concluída
 * (`tone="race"`), uma conquista nova (`achievement`) ou a Carol a marcar o
 * momento (`first`) —, que traziam texto a sério e desapareciam em 1,6-3 s,
 * antes de darem tempo de o ler: «surgiu uma mensagem de parabéns, mas foi
 * muito rápido. Este tipo de mensagem não deve desaparecer, mas sim ter um
 * botão para fechar, e fechar quando se clica fora da mensagem.»
 *
 * Desde 2026-09-21 é a regra de TODAS: «todas as mensagens que têm este
 * caráter temporário devem deixar de o ter; quero que só desapareçam
 * mediante ação do utilizador». O visto simples também esperava pouco (900
 * ms, ou 120 ms com movimento reduzido) e também era uma mensagem. Sai no
 * botão "Continuar", no clique fora da mensagem ou com Escape.
 *
 * Exceção desde o bug #49 (2026-10-02): «a mensagem de conclusão 3 seg
 * depois». O visto simples — sem prova, conquista nem Carol — volta a sair
 * sozinho, aos 3 s (os 900 ms antigos não davam para o ler). Os parabéns
 * continuam à espera da dispensa. Movimento reduzido não encurta: é tempo de
 * leitura, não de animação.
 */
/* Design v2 (lote 2, 2026-12-07): um painel só no meio do fundo escurecido (sem o desfoque), o visto
   na cor do tom (verde, ou âmbar na prova) sem o halo a dissipar-se, o rótulo na tinta, a Carol e a
   conquista como linhas planas por baixo (filete, não cartões), e «Continuar» como botão do v2. */
const TONES = {
  ok: { cls: 'is-ok', btn: '', Icon: Check },
  race: { cls: 'is-race', btn: 'is-race', Icon: Trophy },
};

/* A conquista nova (specs/gamificacao-provas.md §1): entra 300 ms depois do
   check. `achievement` é uma conquista de `achievementsForRace` (name, detail,
   tone, Icon), com um `extra` opcional para o "+1 conquista" quando a prova
   deu mais do que uma. */
const DUR_ACHIEVEMENT_IN = 300;

/* O primeiro registo de um tipo (utils/firstRecord.js), ou um recorde de
   treino (@formulas/runRecord.ts): a Carol entra por baixo do visto e diz o
   que ele quer dizer. */
export const DUR_FIRST_IN = 350;

/* Não temporiza a saída das confirmações com parabéns — essas esperam pela
   dispensa do atleta —, mas continua exportada porque os testes a usam como
   unidade de "tempo mais do que suficiente para ter saído, se saísse". */
export const DUR_CONFIRM_EXIT_FIRST = 3000;

/* O visto simples sai sozinho ao fim disto (bug #49). */
export const DUR_CONFIRM_AUTO_CLOSE = 3000;


export default function RecordConfirmation({ label = 'Registo guardado', tone = 'ok', achievement = null, first = null, action = null, onDone }) {
  const { cls, btn, Icon } = TONES[tone] || TONES.ok;
  const [showAchievement, setShowAchievement] = useState(() => !!achievement && prefersReducedMotion());
  // Com movimento reduzido, ela já lá está no primeiro render.
  const [showFirst, setShowFirst] = useState(() => !!first && prefersReducedMotion());
  const doneRef = useRef(false);
  const closeRef = useRef(null);
  const panelRef = useRef(null);
  /* Com a confirmação à vista o registo já está gravado: o ecrã deixa de
     contar como "aberto" para a reposição depois de o Android matar a app
     (utils/navigationRestore.js) — senão reabria um registo já gravado. */
  useEffect(() => {
    haptic('success');
    useAppStore.getState().setRecordSaved?.(true);
    return () => { useAppStore.getState().setRecordSaved?.(false); };
  }, []);
  const finish = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    onDone?.();
  };
  useEffect(() => {
    const reduced = prefersReducedMotion();
    const timers = [];
    /* Temporizadores de ENTRADA — a conquista e a fala da Carol aparecem um
       instante depois do visto, para não entrarem todas ao mesmo tempo. O
       único de SAÍDA é o do visto simples (bug #49). */
    if (achievement && !first) timers.push(setTimeout(() => setShowAchievement(true), reduced ? 0 : DUR_ACHIEVEMENT_IN));
    if (first && !reduced) timers.push(setTimeout(() => setShowFirst(true), DUR_FIRST_IN));
    /* Com uma ação («Juntar mais dados») não se fecha sozinha (18.ª crítica, P2): aos 8 s a escolha
       desaparecia a meio da leitura. Espera pela dispensa, como a conquista. */
    if (tone !== 'race' && !achievement && !first && !action) timers.push(setTimeout(finish, DUR_CONFIRM_AUTO_CLOSE));
    return () => timers.forEach(clearTimeout);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /* Escape fecha pela pilha partilhada (Sheet.jsx), não por um listener
     próprio: é essa pilha que garante que a tecla fecha SÓ o que está por
     cima. Um listener à parte funcionava por acaso — `document` dispara
     antes de `window` no bubble — e o comentário da pilha regista que foi
     exatamente esse atalho que já trouxe o bug de volta uma vez. */
  const escapeClose = useCallback(() => finish(), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEscapeClose(escapeClose);

  /* O foco vai para o botão de dispensa e não sai dali enquanto a mensagem
     estiver aberta — é o que `aria-modal` promete, e o ecrã por baixo
     continua montado. Mesmo padrão das boas-vindas da Carol
     (Welcome/CarolWelcome.jsx): o Tab roda pelos botões da mensagem (um, ou
     dois quando há `action`). Ao fechar, o foco volta a quem o tinha. */
  useEffect(() => {
    const antes = document.activeElement;
    closeRef.current?.focus?.({ preventScroll: true });
    const onKey = (e) => {
      if (e.key !== 'Tab') return;
      e.preventDefault();
      const botoes = [...(panelRef.current?.querySelectorAll('button') || [])];
      const i = botoes.indexOf(document.activeElement);
      const next = botoes[(i + (e.shiftKey ? -1 : 1) + botoes.length) % botoes.length] || closeRef.current;
      next?.focus?.({ preventScroll: true });
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (antes && typeof antes.focus === 'function' && document.contains(antes)) {
        antes.focus({ preventScroll: true });
      }
    };
  }, []);

  return (
    <div
      data-testid="record-confirmation"
      data-tone={tone}
      data-first={first ? 'true' : undefined}
      data-dismissible="true"
      role="dialog"
      aria-modal="true"
      aria-label={label}
      onClick={finish}
      className="v2-mom-overlay fixed inset-0 z-[95] flex flex-col items-center justify-center"
      style={{ cursor: 'pointer' }}
    >
      {/* Clicar NA mensagem não a fecha — só clicar fora dela. */}
      <div
        className="v2-mom-panel"
        ref={panelRef}
        data-testid="record-confirmation-panel"
        onClick={(e) => e.stopPropagation()}
        style={{ cursor: 'auto' }}
      >
        <span aria-hidden="true" className={`record-confirm-check v2-mom-check ${cls}`}>
          <Icon size={26} />
        </span>
        <div className="record-confirm-label v2-mom-label">{label}</div>

        {showFirst && first && (
          <div data-testid="record-confirmation-first" className="first-record-card v2-mom-row">
            <CoachAvatar size={40} mood="happy" breathing draw />
            <div className="v2-mom-row-txt">
              <div className="v2-mom-row-t">{first.title}</div>
              <div className="v2-mom-row-d">{first.sub}</div>
            </div>
          </div>
        )}

        {showAchievement && achievement && (
          <div data-testid="record-confirmation-achievement" className="record-confirm-label v2-mom-row">
            <AchievementIcon achievement={{ unlocked: true, tone: achievement.tone, Icon: achievement.Icon || Trophy }} />
            <div className="v2-mom-row-txt">
              <div className="v2-mom-row-eyebrow" style={{ color: `var(--${achievement.tone})` }}>Nova conquista</div>
              <div className="v2-mom-row-t">{achievement.name}</div>
              {achievement.detail && <div className="v2-mom-row-d">{achievement.detail}</div>}
              {achievement.extra && <div className="v2-mom-row-x">{achievement.extra}</div>}
            </div>
          </div>
        )}

        <button
          type="button"
          ref={closeRef}
          data-testid="record-confirmation-close"
          onClick={finish}
          className={`v2-mom-btn ${btn}`}
        >
          Continuar
        </button>
        {action && (
          <button
            type="button"
            data-testid="record-confirmation-action"
            onClick={() => { if (doneRef.current) return; doneRef.current = true; action.onClick(); }}
            className="v2-mom-btn is-quiet"
          >
            {action.label}
          </button>
        )}
      </div>
    </div>
  );
}
