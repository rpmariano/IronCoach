import React, { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useAppStore } from '../../store';
import { useEscapeClose } from '../shared/Sheet';
import { useToast } from '../shared/ToastProvider';
import { shortDisplayName, TABELAS_POLICY_VERSION } from '../../utils/percentile';
import PfsScreenV2 from './PfsScreenV2';
import { haptic } from '../../utils/haptics';

/* "Entrar nas tabelas" — o consentimento da comparação por percentil
   (gamificação, Fase 5).

   DOIS INTERRUPTORES, NUNCA ENCADEADOS. São dois tratamentos diferentes de
   dados diferentes e a lei trata-os como dois:

     · "Entrar na média"    — o índice de execução entra no DENOMINADOR de um
       segmento de 20 pessoas ou mais. Não sai nome nenhum, nem lugar nenhum.
     · "Aparecer nas tabelas" — o nome abreviado passa a ser visível.

   O segundo só fica DISPONÍVEL depois do primeiro (a tabela mostra a métrica,
   e a métrica vem da média) — mas disponível não é consentido: é uma decisão
   à parte, com o seu próprio interruptor, o seu próprio texto e o seu próprio
   registo no livro. Ligar o primeiro nunca liga o segundo.

   A única cascata é a de RETIRAR: sair da média tira também das tabelas, e
   isso diz-se antes de acontecer.

   Interruptores a sério: `<input type="checkbox">` dentro de um `<label>`.
   Um div com onClick não é um interruptor — não tem estado para um leitor de
   ecrã, não responde ao teclado, e não se pode ligar a um rótulo. Num ecrã
   cuja função é recolher consentimento informado, isso não é detalhe.

   Design v2 (lote 2, 2026-12-07): o ecrã inteiro v2 (PfsScreenV2), uma secção plana por bloco, os
   dois interruptores na mesma secção, separados por um filete. */

/** O que passa a ver-se com o consentimento das tabelas. */
const PASSA_A_VER_SE = [
  'O teu nome abreviado (por exemplo, «Rui M.»)',
  'O teu escalão etário',
  'O teu nível e a modalidade que preparas',
  'Quanto do teu plano cumpriste',
];

/** O que NUNCA sai, com consentimento ou sem ele. */
const NUNCA_SAI = [
  'Fotografias',
  'Percursos e localização',
  'Os teus treinos um a um',
  'Peso e medidas',
  'O teu plano',
  'As tuas conversas com a Carol',
  'A tua data de nascimento',
  'O teu email',
];

/* O interruptor. `disabled` é mesmo `disabled` no input — e o motivo vem
   escrito por baixo, para "não dá" nunca ser um mistério. */
function Interruptor({ id, titulo, descricao, checked, onChange, disabled, motivo, testId }) {
  return (
    <label htmlFor={id} data-testid={testId} className={`v2-pfs-switch${disabled ? ' is-off' : ''}`}>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => { haptic('select'); onChange(e.target.checked); }}
      />
      <span className="min-w-0 flex-1">
        <span className="v2-pfs-switch-t">{titulo}</span>
        <span className="v2-pfs-switch-d">{descricao}</span>
        {disabled && motivo && <span className="v2-pfs-switch-m">{motivo}</span>}
      </span>
    </label>
  );
}

function Lista({ items, testId }) {
  return (
    <ul className="v2-pfs-list" data-testid={testId}>
      {items.map((t) => <li key={t}>{t}</li>)}
    </ul>
  );
}

export default function TabelasConsentScreen({ onClose }) {
  const { profile, setPrivacyConsent, setLeaderboardDisplayName } = useAppStore();
  const { showToast } = useToast();
  useEscapeClose(onClose);
  const [aGravar, setAGravar] = useState(null);

  const naMedia = !!profile?.stats_pool_consent_at;
  const nasTabelas = !!profile?.leaderboard_consent_at;
  const nomeCurto = profile?.leaderboard_display_name || shortDisplayName(profile?.display_name) || 'o teu nome abreviado';

  const trocar = async (kind, on) => {
    setAGravar(kind);
    const ok = await setPrivacyConsent(kind, on, { policyVersion: TABELAS_POLICY_VERSION });
    if (ok && kind === 'leaderboard' && on && !profile?.leaderboard_display_name) {
      await setLeaderboardDisplayName(shortDisplayName(profile?.display_name));
    }
    setAGravar(null);
    if (!ok) { showToast('Não foi possível guardar a tua decisão. Tenta outra vez.', 'error'); return; }
    if (kind === 'stats_pool' && !on) showToast('Saíste da média. Deixas de contar a partir da próxima distribuição.', 'success');
    if (kind === 'leaderboard' && !on) showToast('O teu nome saiu das tabelas.', 'success');
  };

  return (
    <PfsScreenV2 title="Entrar nas tabelas" onBack={onClose} testId="tabelas-consent-screen">
      <section className="v2-pfs-sec">
        <h3 className="v2-sec-h is-big">Comparar-te com atletas como tu</h3>
        <p className="v2-pfs-p">
          São duas escolhas, separadas. A primeira põe-te a contar para a média do teu escalão (idade e género)
          na tua modalidade, estrada ou trail, sem o teu nome, e é assim que ficas a saber onde estás. A segunda põe o teu nome abreviado na
          tabela do teu escalão em cada quinzena: os 10 que mais cumprem o plano, de entre quem aceitou aparecer.
          Podes escolher só a primeira, e mudar de ideias quando quiseres.
        </p>
      </section>

      <section className="v2-pfs-sec" aria-labelledby="tabelas-ver-se-t">
        <h3 id="tabelas-ver-se-t" className="v2-sec-h">O que passa a ver-se</h3>
        <p className="v2-pfs-small">Só se escolheres aparecer na tabela, e só isto:</p>
        <Lista items={PASSA_A_VER_SE} testId="tabelas-passa-a-ver-se" />
      </section>

      <section className="v2-pfs-sec" aria-labelledby="tabelas-nunca-t">
        <h3 id="tabelas-nunca-t" className="v2-sec-h">O que nunca sai</h3>
        <p className="v2-pfs-small">Escolhas o que escolheres, nada disto chega a ninguém:</p>
        <Lista items={NUNCA_SAI} testId="tabelas-nunca-sai" />
      </section>

      <section className="v2-pfs-sec" aria-labelledby="tabelas-decisoes-t" data-testid="tabelas-decisoes">
        <h3 id="tabelas-decisoes-t" className="v2-sec-h" style={{ marginBottom: 8 }}>As tuas decisões</h3>
        <Interruptor
          id="consent-stats-pool"
          testId="tabelas-switch-stats-pool"
          titulo="Contar para a média do meu escalão"
          descricao={'Quanto cumpres do teu plano passa a contar para a média do teu escalão (idade e género) na tua modalidade. Ninguém vê o teu nome nem a tua posição, e só há média em grupos com 20 atletas ou mais.'}
          checked={naMedia}
          onChange={(on) => trocar('stats_pool', on)}
          disabled={aGravar !== null}
        />
        <Interruptor
          id="consent-leaderboard"
          testId="tabelas-switch-leaderboard"
          titulo="Aparecer nas tabelas com o meu nome abreviado"
          descricao={`A tabela de cada quinzena tem os 10 que mais cumprem o plano no teu escalão, de entre quem aceitou aparecer. Se lá estiveres, apareces como «${nomeCurto}», com o escalão, o nível, a modalidade e quanto do plano cumpriste. Só vê as tabelas quem também aparece nelas. É uma escolha à parte: ligar a de cima não liga esta.`}
          checked={nasTabelas}
          onChange={(on) => trocar('leaderboard', on)}
          disabled={aGravar !== null || !naMedia}
          motivo="Primeiro tens de contar para a média: é de lá que vêm os números da tabela."
        />
      </section>

      {naMedia && nasTabelas && (
        <section className="v2-pfs-aviso" role="status">
          <h3 className="v2-sec-h"><AlertTriangle size={16} aria-hidden="true" />Se saíres da média</h3>
          <p className="v2-pfs-p is-ink">
            Se deixares de contar para a média, sais também da tabela: sem média não há números para mostrar.
          </p>
        </section>
      )}

      <section className="v2-pfs-sec" aria-labelledby="tabelas-direitos-t">
        <h3 id="tabelas-direitos-t" className="v2-sec-h">Os teus direitos</h3>
        <p className="v2-pfs-p">
          É voluntário, não muda nada no resto da app e podes desligar a qualquer momento. O teu nome sai da tabela na
          hora. Da média sais na atualização seguinte (de 14 em 14 dias): a média já publicada não se refaz, porque
          refazê-la só para te tirar mostraria, pela diferença, o teu próprio valor, e o que lá está é um valor de
          grupo com 20 atletas ou mais, que não te identifica. Como estes números se cruzam com dados de
          saúde, isto é um consentimento explícito (RGPD, art. 9.º/2 a)). Guardamos a data de cada escolha tua e a versão
          deste texto, para o podermos demonstrar se nos pedires.
        </p>
      </section>
    </PfsScreenV2>
  );
}
