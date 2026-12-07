import React from 'react';
import { MessageCircle, Check, Flag, Footprints, Camera } from 'lucide-react';
import CoachAvatar from '../Coach/CoachAvatar';
import { firstDayAsk } from '../../utils/firstDay';
import '../../styles/v2-inicio-pecas.css';

/* A Home no primeiro dia (mock "Início · primeiro dia": sem prova, sem
   dados). A Carol abre a conversa — e, desde 2026-09-19, lembra-se do
   arranque (utils/firstDay.js): o objetivo que o atleta escolheu decide o
   que ela pede primeiro, e o que ele lhe contou aparece guardado, um
   facto de cada vez. Sem arranque feito (ou sem objetivo), é o texto do
   mock: escolher a prova.

   Ela respira três vezes ao aparecer (CoachAvatar `breathing`): há alguém
   do outro lado à espera. Os factos entram em sequência, com o compasso das
   bolhas do chat; com movimento reduzido aparecem de uma vez. */

const ACAO = {
  race: { label: 'Marcar a prova', Icon: Flag, tone: 'race' },
  run: { label: 'Registar uma corrida', Icon: Footprints, tone: 'coach' },
  meal: { label: 'Registar uma refeição', Icon: Camera, tone: 'coach' },
  // O balão da convenção única dos botões da Carol (2026-10-05; era a faísca).
  talk: { label: 'Falar com a Carol', Icon: MessageCircle, tone: 'coach' },
};

export default function FirstDayCard({ firstName, goal = null, facts = [], vida = null, notesLoaded = true, onTalk, onCreateRace, onRegisterRun, onRegisterMeal }) {
  // Com uma cirurgia, uma lesão ou uma doença na memória dela (`vida`,
  // carolVida.js), o pedido não é a corrida (firstDayAsk, 2026-09-26).
  const ask = firstDayAsk(goal, firstName, { vida, notasLidas: notesLoaded });
  // Com as notas ainda a chegar não há pedido: só o avatar e o olá (firstDayAsk).
  const aLer = !ask.primary;
  const acao = ACAO[ask.primary] || ACAO.talk;
  const onPrimary = { race: onCreateRace, run: onRegisterRun, meal: onRegisterMeal, talk: onTalk }[ask.primary] || onTalk;
  // A segunda via: falar com ela — ou, quando falar já é a primeira, marcar a prova à mão.
  // "Marcar prova eu mesmo" tinha género (revisão de 2026-09-26; backlog,
  // FirstDayCard.jsx:30): uma atleta diria "eu mesma".
  const secundaria = ask.primary === 'talk'
    ? { label: 'Marcar a prova à mão', onClick: onCreateRace }
    : { label: 'Falar com a Carol', onClick: onTalk, Icon: MessageCircle };

  /* Em v2 (lote 3, 2026-12-07): um painel plano (--v2-panel, raio 8), sem a caixa ciano com
     sombra; o título em frase, os factos como etiquetas por token (.v2-inp-chip) e os botões da v2
     (a cor cheia do pedido: a prova em --race, o resto na cor dela, --coach; a segunda via com
     contorno). Só tokens (styles/v2-inicio-pecas.css, .v2-inp-first-*). */
  return (
    <section className="v2-inp-first" data-testid="first-day-card" data-goal={goal || undefined}>
      <CoachAvatar size={56} breathing draw />
      <h2 className="v2-inp-first-title">{ask.title}</h2>
      {ask.body && <p className="v2-inp-first-body">{ask.body}</p>}

      {!aLer && facts.length > 0 && (
        <ul aria-label="O que a Carol já sabe de ti" className="v2-inp-chips v2-inp-first-facts" data-testid="first-day-facts">
          {facts.map((f, i) => (
            <li key={f} className="first-day-fact v2-inp-chip" style={{ animationDelay: `${300 + i * 140}ms` }}>
              <Check size={13} strokeWidth={3} aria-hidden="true" className="v2-inp-first-check" />
              {f}
            </li>
          ))}
        </ul>
      )}

      {!aLer && (
        <>
          <button
            type="button"
            onClick={onPrimary}
            className={`v2-btn v2-inp-first-btn ${acao.tone === 'race' ? 'is-race' : 'is-coach'}`}
          >
            <acao.Icon size={acao.Icon === MessageCircle ? 15 : 16} aria-hidden="true" /> {acao.label}
          </button>
          {/* Como segunda via, "Falar com a Carol" fica secundário (com
              contorno): duas cores cheias seguidas competiam pelo primeiro
              toque. Leva o mesmo balão (2026-10-05). */}
          <button type="button" onClick={secundaria.onClick} className="v2-btn is-quiet v2-inp-first-btn v2-inp-first-second">
            {secundaria.Icon && <secundaria.Icon size={15} aria-hidden="true" />}
            {secundaria.label}
          </button>
        </>
      )}
    </section>
  );
}
