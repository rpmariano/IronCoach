import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, ChevronRight, Gauge, Lock } from 'lucide-react';
import { useAppStore } from '../../store';
import { supabase } from '../../lib/supabase';
import SubNav from '../shared/SubNav';
import { Sheet, useEscapeClose } from '../shared/Sheet';
import PfsScreenV2 from './PfsScreenV2';
import { todayISO } from '../../lib/utils';
import {
  AGE_BANDS_BY_GENDER,
  N_BAND_LABELS,
  TERRAIN_LABELS,
  ageBandLabel,
  densityCurve,
  isTruncated,
  nextUpdateLabel,
  percentileFrom,
  percentileSentence,
  sameSegment,
  segmentMedian,
  segmentPhrase,
  segmentTopDecile,
  widerSegments,
} from '../../utils/percentile';
import { evaluatePrescriptions } from '@formulas/prescriptionAdherence.ts';
import { WINDOW_DAYS } from '@formulas/percentileSegments.ts';
import { ownSegmentFor } from '@formulas/vitrina.ts';

/* "Onde estás" — o percentil dentro do escalão (gamificação, Fase 5).
   Abre-se da Vitrina, no Perfil (Perfil/BadgesCard.jsx) — abria do Palmarés
   até ele sair, na fase C —, e é um ecrã inteiro: portal em document.body,
   cabeçalho com o recuo, e o Escape pela pilha partilhada da Sheet.

   Duas regras que mandam em tudo o que está aqui:

   1. NÃO HÁ NOMES NESTE ECRÃ, nem sequer por baixo. O que se lê do servidor
      são linhas de percentile_snapshots — agregados de pelo menos 20 atletas,
      sem user_id nenhum. O índice do PRÓPRIO atleta é calculado aqui, com a
      mesma fórmula que a tarefa de agregação usa (@formulas/prescriptionAdherence.ts).
      Desde 2026-09-25 a Carol calcula-o também, no momento, para lho poder
      dizer (carolMemory.ts, fetchVitrinaBlock) — só com consentimento, só a
      ele, e sem o gravar. Os nomes vivem noutro ecrã (TabelasScreen).

   2. O DENOMINADOR DIZ-SE SEMPRE. O segmento aparece escrito na frase e na
      linha do tamanho, e alargá-lo é uma escolha explícita — a app nunca
      troca o grupo de comparação em silêncio para ter um número mais
      simpático para mostrar.

   Design v2 (lote 2, 2026-12-07): o ecrã inteiro v2 (PfsScreenV2), secções planas, o percentil em
   Barlow Condensed, os três seletores num só painel e as opções das persianas em linhas com
   filete. A curva e as barras em tokens (o verde do «dentro do alvo», o filete do tema). */

/* O seletor de métrica. Uma só, por agora — é a única que a base aceita
   (check `metric in ('plan_execution')`). Fica como seletor, e não como
   título, porque é o sítio onde as próximas entram. */
const METRICAS = [
  { key: 'plan_execution', label: 'Plano', srLabel: 'Execução do plano', icon: <Gauge size={14} />, tone: 'ok' },
];

/* As colunas que o cliente pode pedir. O `n` exato NÃO está aqui, e não é por
   educação: os GRANTs por coluna da migração recusam-no, e um `select('*')`
   sobre esta tabela falha de propósito. O que se lê é a banda do tamanho,
   nunca o tamanho. */
const COLUNAS = 'metric, age_band, gender, terrain, window_start, window_end, n_band, boundaries, computed_at';

function formatarJanela(inicio, fim) {
  const dia = (iso) => {
    const d = new Date(`${iso}T00:00:00`);
    return d.toLocaleDateString('pt-PT', { day: 'numeric', month: 'short' }).replace('.', '');
  };
  // window_end é exclusivo: o último dia da janela é o anterior.
  const ultimo = new Date(Date.parse(`${fim}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
  return `${dia(inicio)} a ${dia(ultimo)}`;
}

/* A curva da distribuição, com a marca do atleta. Desenhada só com as 19
   fronteiras publicadas — entre duas há sempre 5% das pessoas, por isso onde
   elas estão mais juntas está mais gente. Não é um histograma: um histograma
   tinha contagens por caixa, e contagens por caixa voltavam a ser pessoas. */
function CurvaDistribuicao({ boundaries, valor, percentil }) {
  const pontos = useMemo(() => densityCurve(boundaries), [boundaries]);
  if (!pontos.length) return null;

  const L = 10; const R = 290; const TOPO = 10; const BASE = 74;
  const min = Math.min(pontos[0].x, valor ?? pontos[0].x);
  const max = Math.max(pontos[pontos.length - 1].x, valor ?? pontos[pontos.length - 1].x);
  const span = Math.max(max - min, 1);
  const px = (v) => L + ((v - min) / span) * (R - L);
  const py = (y) => BASE - y * (BASE - TOPO);

  const linha = pontos.map((p, i) => `${i === 0 ? 'M' : 'L'} ${px(p.x).toFixed(1)} ${py(p.y).toFixed(1)}`).join(' ');
  const area = `${linha} L ${px(pontos[pontos.length - 1].x).toFixed(1)} ${BASE} L ${px(pontos[0].x).toFixed(1)} ${BASE} Z`;
  const marca = valor != null ? px(valor) : null;

  return (
    <svg
      viewBox="0 0 300 88"
      width="100%"
      height="88"
      role="img"
      aria-label={percentil != null
        ? `Curva da distribuição do segmento, com a tua marca no percentil ${percentil}.`
        : 'Curva da distribuição do segmento.'}
      className="v2-pfs-curve"
    >
      <path d={area} className="v2-pfs-curve-area" />
      <path d={linha} className="v2-pfs-curve-line" />
      <line x1={L} y1={BASE} x2={R} y2={BASE} className="v2-pfs-curve-base" />
      {marca != null && (
        <>
          <line x1={marca} y1={TOPO - 4} x2={marca} y2={BASE} className="v2-pfs-curve-mark" />
          <circle cx={marca} cy={TOPO - 4} r="4" className="v2-pfs-curve-dot" />
          <text x={Math.min(Math.max(marca, 22), R - 22)} y={86} textAnchor="middle" className="v2-pfs-curve-tu">tu</text>
        </>
      )}
    </svg>
  );
}

/* "Como se lê": três barras na mesma escala — a do atleta, a mediana do
   escalão e o patamar dos 10% do topo. É o cartão que impede a leitura
   errada do número grande ("70% é pouco?"). */
function ComoSeLe({ valor, mediana, topo }) {
  if (mediana == null || topo == null) return null;
  const max = Math.max(valor ?? 0, mediana, topo, 1);
  const barras = [
    { label: 'Tu', v: valor, cor: 'var(--ok)' },
    { label: 'Mediana do escalão', v: mediana, cor: 'var(--v2-ink2)' },
    { label: 'Os 10% do topo', v: topo, cor: 'var(--v2-ink)' },
  ];
  return (
    <section className="v2-pfs-sec" data-testid="onde-estas-como-se-le" aria-labelledby="onde-estas-como-t">
      <h3 id="onde-estas-como-t" className="v2-pfs-h">Como se lê</h3>
      <p className="v2-pfs-small">
        O índice é a parte do plano que cumpriste nestes {WINDOW_DAYS} dias. Estas são as três referências do teu segmento.
      </p>
      <div className="v2-pfs-bars">
        {barras.map((b) => (
          <div key={b.label}>
            <div className="v2-pfs-bar-h">
              <span>{b.label}</span>
              <b className="v2-num">{b.v == null ? 'sem valor' : String(Math.round(b.v * 10) / 10).replace('.', ',')}</b>
            </div>
            <div className="v2-pfs-bar">
              <i style={{ width: `${Math.max(((b.v ?? 0) / max) * 100, 2)}%`, background: b.cor, opacity: b.v == null ? 0.3 : 1 }} />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export default function OndeEstasScreen({ onClose, onOpenTabelas }) {
  const { profile, runs, gymSessions, coachPlanItems, raceEvents } = useAppStore();
  useEscapeClose(onClose);

  const [metric, setMetric] = useState('plan_execution');
  const [snapshots, setSnapshots] = useState(null);   // null = ainda a carregar
  const [erro, setErro] = useState(false);
  const [seletor, setSeletor] = useState(null);       // 'escalao' | 'modalidade' | 'janela'

  const consentiu = !!profile?.stats_pool_consent_at;

  // O segmento do próprio atleta, derivado do perfil. Continua a ser derivado
  // mesmo sem consentimento: é o que permite dizer-lhe, no ecrã de entrada, em
  // que segmento é que ele entraria.
  // A mesma régua do aviso da Carol e da entrada na Vitrina (@formulas/vitrina.ts).
  const segmentoProprio = useMemo(() => ownSegmentFor(profile, raceEvents, todayISO()), [profile, raceEvents]);

  const [segmento, setSegmento] = useState(null);
  const [janelaEscolhida, setJanelaEscolhida] = useState(null);
  useEffect(() => { if (segmentoProprio && !segmento) setSegmento(segmentoProprio); }, [segmentoProprio, segmento]);

  useEffect(() => {
    let vivo = true;
    (async () => {
      const { data, error } = await supabase
        .from('percentile_snapshots')
        .select(COLUNAS)
        .eq('metric', metric)
        .order('window_start', { ascending: false })
        .limit(400);
      if (!vivo) return;
      if (error) { setErro(true); setSnapshots([]); return; }
      setSnapshots(data || []);
    })();
    return () => { vivo = false; };
  }, [metric]);

  // As janelas publicadas, da mais recente para trás.
  const janelas = useMemo(() => {
    const vistas = new Map();
    for (const s of snapshots || []) if (!vistas.has(s.window_start)) vistas.set(s.window_start, s);
    return [...vistas.values()].sort((a, b) => b.window_start.localeCompare(a.window_start));
  }, [snapshots]);
  const janela = janelas.find((j) => j.window_start === janelaEscolhida) || janelas[0] || null;

  const snapshot = useMemo(() => {
    if (!segmento || !janela) return null;
    return (snapshots || []).find((s) => s.age_band === segmento.ageBand && s.gender === segmento.gender
      && s.terrain === segmento.terrain && s.window_start === janela.window_start) || null;
  }, [snapshots, segmento, janela]);

  /* O índice do atleta, calculado AQUI com a mesma fórmula do servidor
     (@formulas/prescriptionAdherence.ts, o mesmo ficheiro — não uma cópia).
     Nunca é enviado para lado nenhum: o que o servidor sabe dele é que é mais
     um no `n` de um segmento. */
  const meuIndice = useMemo(() => {
    if (!janela) return null;
    return evaluatePrescriptions({
      items: coachPlanItems, runs, gym: gymSessions, mealsByDate: {},
    }, janela.window_end, WINDOW_DAYS).executionScore;
  }, [coachPlanItems, runs, gymSessions, janela]);

  const percentil = snapshot ? percentileFrom(meuIndice, snapshot.boundaries) : null;
  // A média muda de 14 em 14 dias, à terça (folga de um dia para os registos
  // de domingo). Dizer quando evita a pergunta "porque é que não mexe?".
  // Pelo instante, não pelo calendário: na terça antes do cron, é "hoje".
  const proximaAtualizacao = nextUpdateLabel();
  const linhaProxima = (
    // "Próxima atualização", não "a próxima distribuição sai": num grupo com
    // menos de 20 atletas nada sai nesse dia, mas os números voltam a ser vistos.
    <p className="v2-pfs-small v2-pfs-center" data-testid="onde-estas-proxima">
      Próxima atualização: {proximaAtualizacao}
    </p>
  );
  const frase = percentileSentence(percentil, segmento || {});
  const ehProprio = sameSegment(segmento, segmentoProprio);

  /* "Comparar com outro grupo" — relatado a 2026-09-25: «quando seleciono um
     card, outro aparece no lugar dele». As opções eram calculadas a partir do
     segmento que se estava a VER: tocar em "M35" sem dados trazia um ecrã
     vazio igual, com as opções recentradas em M35 — o cartão tocado sumia e
     apareciam outros, e "o escalão ao lado do teu" já não era ao lado do dele.
     Agora partem sempre do segmento do PRÓPRIO atleta (a lista não se mexe),
     e só se oferece o que tem distribuição publicada nesta janela — o resto
     diz-se numa linha, em vez de ser um cartão que leva a outro beco. */
  const temDados = (seg) => !!janela && (snapshots || []).some((s) => s.age_band === seg.ageBand
    && s.gender === seg.gender && s.terrain === seg.terrain && s.window_start === janela.window_start);
  const alternativas = (segmentoProprio ? widerSegments(segmentoProprio) : [])
    .filter((p) => !sameSegment(p.segment, segmento));
  const comDados = alternativas.filter((p) => temDados(p.segment));
  const semDados = alternativas.filter((p) => !temDados(p.segment));
  const listaPorExtenso = (itens) => {
    const nomes = itens.map((p) => p.label.charAt(0).toLowerCase() + p.label.slice(1));
    return nomes.length > 1 ? `${nomes.slice(0, -1).join(', ')} e ${nomes[nomes.length - 1]}` : nomes[0];
  };

  const voltarAoMeu = (
    <button
      type="button"
      data-testid="onde-estas-voltar-meu"
      onClick={() => setSegmento(segmentoProprio)}
      className="v2-pfs-link"
    >
      Voltar ao meu escalão
    </button>
  );

  /* Uma opção de uma das persianas: a escolhida com ✓ e a negrito (não só pela cor). */
  const opcao = (key, label, on, escolher) => (
    <button key={key} type="button" onClick={escolher} aria-pressed={on} className={`v2-pfs-opt${on ? ' is-on' : ''}`}>
      <span>{label}</span>
      {on && <Check size={18} aria-hidden="true" />}
    </button>
  );

  const persianas = (
    <>
      {seletor === 'escalao' && (
        <Sheet title="Escalão" onClose={() => setSeletor(null)} testId="onde-estas-sheet-escalao">
          <p className="v2-pfs-small" style={{ marginTop: 0 }}>
            Mudar o escalão muda o grupo com quem te comparas. Fica sempre escrito no cartão.
          </p>
          <div className="pb-1" style={{ marginTop: 6 }}>
            {(AGE_BANDS_BY_GENDER[segmento?.gender] || []).map((band) => opcao(
              band, ageBandLabel(band), band === segmento?.ageBand,
              () => { setSegmento((s) => ({ ...s, ageBand: band })); setSeletor(null); },
            ))}
          </div>
        </Sheet>
      )}

      {seletor === 'modalidade' && (
        <Sheet title="Modalidade" onClose={() => setSeletor(null)} testId="onde-estas-sheet-modalidade">
          <div className="pb-1">
            {['estrada', 'trail'].map((t) => opcao(
              t, TERRAIN_LABELS[t], t === segmento?.terrain,
              () => { setSegmento((s) => ({ ...s, terrain: t })); setSeletor(null); },
            ))}
          </div>
        </Sheet>
      )}

      {seletor === 'janela' && (
        <Sheet title="Janela" onClose={() => setSeletor(null)} testId="onde-estas-sheet-janela">
          <p className="v2-pfs-small" style={{ marginTop: 0 }}>
            São {WINDOW_DAYS} dias de cada vez, iguais para toda a gente, e não se sobrepõem.
          </p>
          <div className="pb-1" style={{ marginTop: 6 }}>
            {janelas.map((j) => opcao(
              j.window_start, formatarJanela(j.window_start, j.window_end), j.window_start === janela?.window_start,
              () => { setJanelaEscolhida(j.window_start); setSeletor(null); },
            ))}
          </div>
        </Sheet>
      )}
    </>
  );

  // z-55: acima da nav (40) e do FAB (50), ABAIXO das persianas e popups (Sheet/Dialog, z-60/70,
  // também em portal no body) que este ecrã abre — a z-80 abriam por baixo dele (revisão
  // pré-deploy da Fase 1, 2026-09-26). Abre-se da Vitrina, no Perfil.
  return (
    <PfsScreenV2
      title="Onde estás"
      ariaLabel="Onde estás: o teu percentil"
      backLabel="Voltar à Vitrina"
      onBack={onClose}
      testId="onde-estas-screen"
      z={55}
      after={persianas}
    >
      {/* Um seletor com uma opção só parecia um botão sem função (2026-09-25):
          aparece quando houver a segunda métrica. */}
      {METRICAS.length > 1 && (
        <SubNav
          items={METRICAS}
          activeIndex={Math.max(0, METRICAS.findIndex((m) => m.key === metric))}
          onChange={(_, item) => setMetric(item.key)}
        />
      )}

      {!consentiu ? (
        /* Sem consentimento não se mostra percentil nenhum. Dava para
           mostrar — o índice é dele e a distribuição é pública — mas isso
           era servir-se do denominador sem entrar nele, e a entrada é
           precisamente a decisão que este ecrã existe para respeitar. */
        <section className="v2-pfs-sec" data-testid="onde-estas-sem-consentimento">
          <Lock size={20} aria-hidden="true" style={{ color: 'var(--v2-ink2)' }} />
          <h3 className="v2-pfs-h is-big" style={{ marginTop: 8 }}>Ainda não entraste na média</h3>
          <p className="v2-pfs-p">
            Para veres onde estás, o teu índice tem de contar para a média do teu escalão, e isso é uma decisão tua.
            Não passa a haver nome nenhum: entras num denominador, não numa lista.
          </p>
          <button type="button" className="v2-pfs-btn is-primary" onClick={() => onOpenTabelas()}>Ver o que isso implica</button>
        </section>
      ) : !segmentoProprio ? (
        <section className="v2-pfs-aviso" role="status">
          <h3 className="v2-pfs-h"><AlertTriangle size={16} aria-hidden="true" />Falta saber o teu segmento</h3>
          <p className="v2-pfs-p is-ink">
            Para te comparar é preciso a data de nascimento e o género (no Perfil) e uma prova marcada ou corrida
            nos últimos 90 dias: é a prova que diz se preparas estrada ou trail.
          </p>
        </section>
      ) : snapshots === null ? (
        <p className="v2-pfs-small" role="status">A ler as distribuições…</p>
      ) : erro ? (
        <section className="v2-pfs-aviso is-danger" role="alert">
          <h3 className="v2-pfs-h">Não foi possível ler as distribuições</h3>
          <p className="v2-pfs-p is-ink">Tenta outra vez daqui a pouco.</p>
        </section>
      ) : janelas.length === 0 ? (
        /* NADA PUBLICADO — nenhum segmento chegou aos 20 atletas. Dizer "o
           teu segmento é pequeno" e oferecer outros grupos era mandar o
           atleta de beco em beco: nenhum tem dados. */
        <section className="v2-pfs-sec" data-testid="onde-estas-sem-publicacoes">
          <h3 className="v2-pfs-h is-big">Ainda não há distribuições publicadas</h3>
          <p className="v2-pfs-p">
            Só se publica um segmento com 20 atletas ou mais (abaixo disso, uma média já falava de pessoas em
            concreto), e ainda nenhum lá chegou. O teu é {segmentPhrase(segmentoProprio)}: quando ele, ou um dos
            grupos ao lado, tiver atletas suficientes, vês aqui onde estás.
          </p>
          <div style={{ marginTop: 10 }}>{linhaProxima}</div>
        </section>
      ) : !snapshot ? (
        /* SEGMENTO PEQUENO — dito, nunca escondido. Não se cola o atleta a
           outro grupo por conta própria para ter um número para mostrar. */
        <section className="v2-pfs-sec" data-testid="onde-estas-segmento-pequeno">
          <h3 className="v2-pfs-h is-big">
            {ehProprio ? 'O teu segmento ainda é pequeno' : 'Este segmento ainda é pequeno'}
          </h3>
          <p className="v2-pfs-p">
            Não há distribuição publicada para {segmentPhrase(segmento)}.
            Só se publica um segmento com 20 atletas ou mais: abaixo disso, uma média já falava de pessoas em concreto.
          </p>
          {comDados.length > 0 && (
            <>
              <h4 className="v2-pfs-label" style={{ margin: '14px 0 0' }}>Comparar com outro grupo</h4>
              {comDados.map((passo) => (
                <button
                  key={`${passo.step}-${passo.segment.ageBand}-${passo.segment.terrain}-${passo.segment.gender}`}
                  type="button"
                  data-testid={`onde-estas-alargar-${passo.step}`}
                  onClick={() => setSegmento(passo.segment)}
                  className="v2-pfs-row is-inline"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block">{passo.label}</span>
                    <span className="v2-pfs-row-s">{passo.detail}</span>
                  </span>
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              ))}
            </>
          )}
          {semDados.length > 0 && (
            <p className="v2-pfs-small" data-testid="onde-estas-sem-dados" style={{ marginTop: 12 }}>
              {comDados.length > 0 ? 'Ainda sem dados' : 'Os grupos ao lado também ainda não chegaram lá'}: {listaPorExtenso(semDados)}.
            </p>
          )}
          <div style={{ marginTop: 10 }}>{linhaProxima}</div>
          {!ehProprio && voltarAoMeu}
        </section>
      ) : (
        <>
          {/* O denominador diz-se sempre — e quando não é o dele, diz-se que não é. */}
          {!ehProprio && (
            <section className="v2-pfs-aviso" data-testid="onde-estas-outro-grupo">
              <p className="v2-pfs-p is-ink" style={{ marginTop: 0 }}>
                Estás a comparar-te com {segmentPhrase(segmento)}. Não é o teu escalão.
              </p>
              {voltarAoMeu}
            </section>
          )}
          <section className="v2-pfs-sec" data-testid="onde-estas-percentil" aria-labelledby="onde-estas-percentil-t">
            <h3 id="onde-estas-percentil-t" className="v2-pfs-h">O teu percentil</h3>
            {percentil != null ? (
              <div className="v2-pfs-big v2-num" data-testid="onde-estas-numero">{percentil}</div>
            ) : (
              <div className="v2-pfs-h is-big" style={{ marginTop: 6, color: 'var(--v2-ink2)' }} data-testid="onde-estas-numero">Sem índice</div>
            )}
            {isTruncated(percentil) && (
              <p className="v2-pfs-small" style={{ marginTop: 2 }}>
                {percentil === 95 ? 'Ou mais' : 'Ou menos'}: os extremos não se dizem ao certo.
              </p>
            )}
            <p className="v2-pfs-p">
              {frase || 'Ainda não há índice para esta janela: não houve plano nenhum nestes dias.'}
            </p>
            <CurvaDistribuicao boundaries={snapshot.boundaries} valor={meuIndice} percentil={percentil} />
          </section>

          <div className="v2-pfs-sec v2-pfs-pick">
            {[
              { key: 'escalao', label: 'Escalão', valor: ageBandLabel(segmento.ageBand) },
              { key: 'modalidade', label: 'Modalidade', valor: TERRAIN_LABELS[segmento.terrain] },
              { key: 'janela', label: 'Janela', valor: formatarJanela(janela.window_start, janela.window_end) },
            ].map((b) => (
              <button
                key={b.key}
                type="button"
                data-testid={`onde-estas-seletor-${b.key}`}
                onClick={() => setSeletor(b.key)}
                className="v2-pfs-pick-b"
              >
                <span className="v2-pfs-pick-l">{b.label}</span>
                <span className="v2-pfs-pick-v">{b.valor}</span>
              </button>
            ))}
          </div>

          <ComoSeLe valor={meuIndice} mediana={segmentMedian(snapshot.boundaries)} topo={segmentTopDecile(snapshot.boundaries)} />

          <section className="v2-pfs-sec" aria-labelledby="onde-estas-priv-t">
            <h3 id="onde-estas-priv-t" className="v2-pfs-h">Privacidade</h3>
            <p className="v2-pfs-p">Aqui não há nomes nem lugares. Entras na média do teu escalão e mais nada.</p>
          </section>

          <p className="v2-pfs-small v2-pfs-center" data-testid="onde-estas-n-band">
            {N_BAND_LABELS[snapshot.n_band] || snapshot.n_band} · {formatarJanela(snapshot.window_start, snapshot.window_end)}
          </p>
          {linhaProxima}

          <button
            type="button"
            data-testid="onde-estas-ver-tabelas"
            onClick={() => onOpenTabelas(segmento, janela?.window_start, janela?.window_end)}
            className="v2-pfs-row"
          >
            As tabelas com nomes
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </>
      )}
    </PfsScreenV2>
  );
}
