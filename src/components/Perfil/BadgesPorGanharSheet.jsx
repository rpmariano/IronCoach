import React, { useState } from 'react';
import { useEscapeClose } from '../shared/Sheet';
import PfsScreenV2 from './PfsScreenV2';
import { useRevealAnimation } from '../../utils/useRevealAnimation';
import BadgesGrelha from './BadgesGrelha';
import BadgeDetailSheet from './BadgeDetailSheet';

/* "O que há para ganhar" — o mostruário do que ainda falta.

   A Vitrina passou a mostrar SÓ o que já está ganho: numa conta de nove
   dias, dezasseis anéis cinzentos a dizer "0/2" liam-se como uma app
   avariada, não como um mostruário. Mas o que falta não podia
   simplesmente desaparecer — um badge que ninguém sabe que existe não é
   uma meta, é uma surpresa. Por isso mudou de sítio, não de existência:
   sai da Vitrina e passa a viver aqui atrás, numa entrada discreta.

   E aqui as regras estão à VISTA, por baixo do anel de cada família. Na
   Vitrina a regra está a um toque de distância porque quem já ganhou o
   badge já sabe como se ganha; quem vem a este painel vem precisamente
   perguntar como — fazê-lo tocar em cada um para descobrir era esconder a
   resposta atrás da pergunta.

   Ecrã inteiro por cima da Vitrina, com `useEscapeClose` (a pilha
   partilhada da Sheet, não um listener próprio — ver o comentário em
   shared/Sheet.jsx), como o BadgeDetailSheet. Cada célula abre o detalhe
   do badge, tal e qual como na Vitrina; o detalhe monta-se por cima deste
   painel e a pilha do Escape trata da ordem.

   Design v2 (lote 2, 2026-12-07): o ecrã inteiro v2 (PfsScreenV2); as regras de cada família por
   baixo dos anéis dela, separadas por um filete, sem caixa à volta. */

export default function BadgesPorGanharSheet({ lista, onClose }) {
  const [abertoKey, setAbertoKey] = useState(null);
  const { ref, style, animate, playKey } = useRevealAnimation();
  useEscapeClose(onClose);

  const porGanhar = lista || [];
  const aberto = abertoKey ? porGanhar.find((b) => b.key === abertoKey) : null;

  /* As regras da família, por baixo dos anéis dela. Só texto: o anel logo
     acima já é o alvo de toque, e dois sítios para tocar na mesma coisa
     não acrescentam nada. */
  const regrasDoGrupo = (grupo) => (
    <div className="v2-pfs-rules" data-testid={`badges-regras-${grupo.key}`}>
      {grupo.descricao && <p>{grupo.descricao}</p>}
      {grupo.lista.map((badge) => (
        <p key={badge.key} data-testid={`badge-regra-${badge.key}`}>
          <b>{badge.name}</b>
          {`: ${badge.rule}`}
          {badge.linha && <small>{badge.linha}</small>}
        </p>
      ))}
    </div>
  );

  return (
    <PfsScreenV2
      title="O que há para ganhar"
      backLabel="Fechar"
      onBack={onClose}
      testId="badges-por-ganhar-sheet"
      after={aberto && (
        <BadgeDetailSheet
          badge={aberto}
          onClose={() => setAbertoKey(null)}
          /* Navegar para uma corrida ou prova fecha os DOIS ecrãs: o
             registo toma o lugar do separador e deixar este painel montado
             por baixo era guardar um ecrã que já ninguém pediu. */
          onNavigate={() => { setAbertoKey(null); onClose?.(); }}
        />
      )}
    >
      {porGanhar.length === 0 ? (
        <p className="v2-pfs-p" data-testid="badges-por-ganhar-vazio">Já ganhaste todos os badges que existem.</p>
      ) : (
        <>
          <p className="v2-pfs-p" style={{ marginTop: 0 }}>
            {porGanhar.length === 1
              ? 'Falta um badge. A regra de cada um está por baixo do respetivo grupo.'
              : `Faltam ${porGanhar.length} badges. A regra de cada um está por baixo do respetivo grupo.`}
          </p>
          <BadgesGrelha
            lista={porGanhar}
            innerRef={ref}
            style={style}
            animate={animate}
            playKey={playKey}
            onAbrir={setAbertoKey}
            testId="badges-por-ganhar-grelha"
            rodapeDoGrupo={regrasDoGrupo}
          />
        </>
      )}
    </PfsScreenV2>
  );
}
