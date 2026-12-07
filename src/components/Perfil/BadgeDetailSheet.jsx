import React from 'react';
import { ChevronRight, Info } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { pt } from 'date-fns/locale';
import { useAppStore } from '../../store';
import { useEscapeClose } from '../shared/Sheet';
import BadgeRing from '../shared/BadgeRing';
import { CarolTalkButton } from '../shared/CarolActions';
import PfsScreenV2 from './PfsScreenV2';

/* O ecrã de detalhe de um badge (reforma da gamificação, fase 2).

   "A regra de cada badge aparece ao atleta numa frase": este ecrã abre com a
   REGRA, depois o PROGRESSO, e só depois as SESSÕES que contaram e porquê. O
   atleta nunca tem de adivinhar como se ganha — nem porque é que um treino
   que lhe pareceu perfeito não contou.

   O bloco do dado em falta é a razão de metade disto existir: uma sessão sem
   `hr_zones`, sem `splits` ou sem D+ não conta nem a favor nem contra, e sem
   o dizer aqui o badge ficava por ganhar em silêncio. Por isso o bloco diz
   quantas são, porquê, e o caminho para as resolver.

   Ecrã inteiro por cima da Vitrina, com `useEscapeClose` (a pilha partilhada
   da Sheet, não um listener próprio — ver o comentário em shared/Sheet.jsx).
   Cada linha abre o que já existe: prova → o hub, corrida → o registo; uma
   semana não abre nada, porque uma semana não é um registo.

   Design v2 (lote 2, 2026-12-07): o ecrã inteiro v2 (PfsScreenV2), a regra e os níveis em secções
   planas, o dado em falta num aviso com o filete coral, e as sessões em linhas com filete, a data
   em Barlow Condensed (o azulejo da data da v1 saiu daqui). */

const ESTADO = {
  won: 'Ganho',
  progress: 'A caminho',
  empty: 'Por ganhar',
};

const GRUPOS = [
  { status: 'conta', label: 'Contaram' },
  { status: 'falhou', label: 'Não chegaram lá' },
  { status: 'indeterminada', label: 'Por decidir: falta o dado' },
];

/* As duas famílias que a Carol PODE trazer à conversa por iniciativa dela
   (doutrina 6 #6, R1 e R3). O botão de lhe perguntar existe em todos os
   badges — quem pergunta é o atleta, e a doutrina prevê essa porta à letra
   ("perguntado diretamente pelo atleta, responde com o número") — mas a
   pergunta que ele envia não é a mesma: nas outras duas famílias
   (`acumulacao`, `amuletos`) pede o que o badge É e COMO SE GANHA, e nunca
   "como melhoro". Melhorar um amuleto não quer dizer nada: não se treina
   para fazer anos, e "corre de madrugada para ganhares a Coruja" destrói
   exatamente aquilo que torna o amuleto agradável. */
const FAMILIAS_SUGERIVEIS = new Set(['desempenho', 'disciplina']);

/** A mensagem que o atleta envia ao carregar no botão. Sai no chat tal e
 *  qual, por isso tem de soar a pessoa e não a formulário — o estado do
 *  badge viaja à parte, no `badgeContext` do pedido (Coach.jsx). */
export function perguntaDoBadge(badge) {
  const nome = badge?.name || 'este';
  if (!FAMILIAS_SUGERIVEIS.has(badge?.familia)) {
    return `Explica-me o badge ${nome}: o que é que ele quer dizer e como é que se ganha?`;
  }
  return badge?.state === 'won'
    ? `Explica-me o badge ${nome}: o que é que ele quer dizer, e o que posso fazer para ir mais longe nele?`
    : `Explica-me o badge ${nome}: o que é que ele quer dizer, e o que posso fazer para o ganhar?`;
}

/** A legenda por baixo do botão: o atleta sai deste ecrã para outro
 *  separador, e tem direito a saber o que lhe vai ser dito lá. */
function legendaDoBotao(badge) {
  if (!FAMILIAS_SUGERIVEIS.has(badge?.familia)) {
    return 'Pergunta-lhe o que este badge significa e como se ganha.';
  }
  return badge?.state === 'won'
    ? 'Pergunta-lhe o que este badge significa e como podes ir mais longe nele.'
    : 'Pergunta-lhe o que este badge significa e o que podes fazer para o ganhar.';
}

/* A data da sessão: o dia em número grande e o mês por baixo. */
function dia(iso) { try { return format(parseISO(iso), 'd'); } catch { return ''; } }
function mes(iso) { try { return format(parseISO(iso), 'MMM', { locale: pt }).replace('.', ''); } catch { return ''; } }

const abrivel = (s) => (s.kind === 'race' && s.raceId != null) || (s.kind === 'run' && s.runId != null);

function Linha({ sessao, onOpen }) {
  const podeAbrir = abrivel(sessao);
  const conteudo = (
    <>
      <span className="v2-pfs-sess-d v2-num" aria-hidden="true">{dia(sessao.date)}<small>{mes(sessao.date)}</small></span>
      <span className="v2-pfs-sess-m">
        <span className="v2-pfs-sess-t">{sessao.title}</span>
        {sessao.meta && <span className="v2-pfs-sess-s">{sessao.meta}</span>}
        {sessao.porque && <span className="v2-pfs-sess-s">{sessao.porque}</span>}
      </span>
      {podeAbrir && <ChevronRight size={18} aria-hidden="true" />}
    </>
  );
  const cls = `v2-pfs-sess${sessao.status !== 'conta' ? ' is-muted' : ''}`;
  const testId = `badge-sessao-${sessao.kind}-${sessao.id}`;
  if (!podeAbrir) return <div data-testid={testId} className={cls}>{conteudo}</div>;
  return <button type="button" data-testid={testId} onClick={() => onOpen(sessao)} className={cls}>{conteudo}</button>;
}

export default function BadgeDetailSheet({ badge, onClose, onNavigate }) {
  const { setEditingRaceId, setEditingRunId, setOpenCreationMode, setCoachIntent, setActiveTab } = useAppStore();
  useEscapeClose(onClose);

  if (!badge) return null;
  const sessoes = badge.sessoes || [];
  const nivelGanho = badge.niveis ? (badge.niveis.filter((n) => n.ganho).slice(-1)[0] || null) : null;

  const abrir = (s) => {
    // Quem abre fecha o ecrã já — o hub ou o registo tomam o lugar do
    // separador e não há saída animada para esperar.
    onNavigate?.();
    if (s.kind === 'race') setEditingRaceId(s.raceId);
    else {
      setEditingRunId(s.runId);
      setOpenCreationMode('run');
    }
  };

  /* O botão que leva à Carol. Escreve a intenção, salta para o separador do
     Coach e só então fecha — o `onNavigate` é o mesmo que uma prova ou uma
     corrida já usam, e é ele que fecha TODAS as camadas: aberto a partir da
     Vitrina fecha este ecrã, aberto a partir do "o que há para ganhar" fecha
     este e o painel por baixo. Sem isso o atleta voltava do chat e
     encontrava dois ecrãs empilhados que já ninguém tinha pedido. */
  const falarComACarol = () => {
    setCoachIntent({
      kind: 'badge',
      badgeKey: badge.key,
      badgeName: badge.name,
      familia: badge.familia || null,
      pergunta: perguntaDoBadge(badge),
      estado: badge.state,
    });
    // `setActiveTab` devolve false quando um guard de navegação recusa o
    // salto (store/index.js). Nesse caso não se fecha nada e a intenção
    // desfaz-se: ficava escrita à espera de um chat que não chegou a abrir,
    // e disparava sozinha da próxima vez que ele lá fosse.
    if (setActiveTab('coach') === false) {
      setCoachIntent(null);
      return;
    }
    onNavigate?.();
  };

  return (
    <PfsScreenV2
      title={badge.name}
      ariaLabel={`Badge: ${badge.name}`}
      backLabel="Fechar"
      onBack={onClose}
      testId={`badge-detalhe-${badge.key}`}
    >
      {/* O anel em grande — aqui o glifo já cabe ao lado do número. */}
      <div className="v2-pfs-hero">
        <BadgeRing badge={badge} size={132} />
        <div className={`v2-pfs-state${badge.state === 'empty' ? ' is-empty' : ''}`}>
          {ESTADO[badge.state] || ESTADO.empty}{nivelGanho ? ` · ${nivelGanho.label}` : ''}
          {badge.count > 1 ? ` · ${badge.count}×` : ''}
        </div>
        {badge.linha && (
          <p className="v2-pfs-small v2-pfs-center" style={{ margin: 0 }} data-testid="badge-detalhe-linha">{badge.linha}</p>
        )}
      </div>

      {/* A regra, numa frase. */}
      <section className="v2-pfs-sec" data-testid="badge-detalhe-regra" aria-labelledby="badge-detalhe-regra-t">
        <h3 id="badge-detalhe-regra-t" className="v2-pfs-h">A regra</h3>
        <p className="v2-pfs-p is-ink">{badge.rule}</p>
        {/* De que dado é que a regra vive — em palavras, não no nome da
            coluna. É o que explica, antes de haver queixa nenhuma, porque
            é que uma corrida pode não ter contado. */}
        {badge.dependeDe && (
          <p className="v2-pfs-small" data-testid="badge-detalhe-campo">{badge.dependeDe}</p>
        )}
      </section>

      {/* A conversa com a Carol. Faz sentido nos dois estados: num badge
          por ganhar interessa o que falta, num ganho interessa o que
          significa ter chegado lá. O botão da Carol da convenção única
          (shared/CarolActions.jsx, 2026-10-05), o mesmo de todas as
          superfícies dela — não há um segundo aspeto para a mesma coisa. */}
      <div>
        <CarolTalkButton onClick={falarComACarol} testId="badge-detalhe-carol" />
        <p className="v2-pfs-small v2-pfs-center" data-testid="badge-detalhe-carol-legenda">
          {legendaDoBotao(badge)}
        </p>
      </div>

      {/* Os degraus, nos badges com níveis. */}
      {badge.niveis && (
        <section className="v2-pfs-sec" data-testid="badge-detalhe-niveis" aria-labelledby="badge-detalhe-niveis-t">
          <h3 id="badge-detalhe-niveis-t" className="v2-pfs-h">Os níveis</h3>
          <div className="v2-pfs-levels">
            {badge.niveis.map((n) => (
              <div key={n.key} className={`v2-pfs-level${n.ganho ? ' is-won' : ''}`} data-testid={`badge-nivel-${n.key}`} data-ganho={n.ganho ? '1' : '0'}>
                <b>{n.label}</b>
                <span className="v2-num">
                  {n.limiar >= 1000 ? String(n.limiar).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') : n.limiar}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* O dado em falta — a razão por que um badge pode parecer parado. */}
      {badge.indeterminadas && (
        <section className="v2-pfs-aviso" data-testid="badge-detalhe-indeterminadas">
          <h3 className="v2-pfs-h"><Info size={16} aria-hidden="true" />Sem dados para decidir</h3>
          <p className="v2-pfs-p is-ink">{badge.indeterminadas.frase}</p>
          {badge.indeterminadas.comoResolver && (
            <p className="v2-pfs-small">{badge.indeterminadas.comoResolver}</p>
          )}
        </section>
      )}

      {/* As sessões, em três grupos: as que contaram, as que não chegaram
          lá, e as que ficaram por decidir. Um grupo vazio não aparece. */}
      {GRUPOS.map(({ status, label }) => {
        const lista = sessoes.filter((s) => s.status === status);
        if (!lista.length) return null;
        return (
          <section key={status} className="v2-pfs-sec" aria-labelledby={`badge-grupo-${status}`}>
            <h3 id={`badge-grupo-${status}`} className="v2-pfs-h">{label}</h3>
            <div style={{ marginTop: 4 }}>
              {lista.map((s, i) => <Linha key={`${s.kind}-${s.id ?? i}`} sessao={s} onOpen={abrir} />)}
            </div>
          </section>
        );
      })}

      {sessoes.length === 0 && (
        <p className="v2-pfs-small" data-testid="badge-detalhe-vazio">
          Ainda não há sessões que este badge possa contar.
        </p>
      )}
    </PfsScreenV2>
  );
}
