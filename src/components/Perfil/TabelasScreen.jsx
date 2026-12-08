import React, { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useEscapeClose } from '../shared/Sheet';
import { nextUpdateLabel, segmentPhrase } from '../../utils/percentile';
import PfsScreenV2 from './PfsScreenV2';

/* As tabelas com nomes — o top 10 de um escalão numa quinzena (2026-09-25).

   Só chega aqui quem aceitou aparecer nelas (reciprocidade: ver os nomes dos
   outros sem pôr o seu era servir-se sem entrar). A leitura é pela função
   leaderboard_top, que devolve o nome abreviado, o nível, o índice e um
   `is_me` — nunca o user_id de ninguém. A posição é recontada entre quem
   ainda consente: quem sai, sai na hora, e os de baixo sobem.

   Design v2 (lote 2, 2026-12-07): o ecrã inteiro v2 (PfsScreenV2); a tabela é uma secção plana,
   uma linha por atleta com filete, a posição e a percentagem em Barlow Condensed, a tua linha com
   o filete verde à esquerda. */
const NIVEL = { iniciante: 'iniciante', basico: 'básico', medio: 'médio', avancado: 'avançado' };

function formatarJanela(inicio, fim) {
  const dia = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('pt-PT', { day: 'numeric', month: 'short' }).replace('.', '');
  if (!fim) return `desde ${dia(inicio)}`;
  const ultimo = new Date(Date.parse(`${fim}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
  return `${dia(inicio)} a ${dia(ultimo)}`;
}

export default function TabelasScreen({ segment, windowStart, windowEnd, onClose, onManageConsent }) {
  useEscapeClose(onClose);
  const [linhas, setLinhas] = useState(null); // null = a carregar
  const [erro, setErro] = useState(false);

  useEffect(() => {
    let vivo = true;
    (async () => {
      if (!segment || !windowStart) { setLinhas([]); return; }
      const { data, error } = await supabase.rpc('leaderboard_top', {
        p_window_start: windowStart,
        p_age_band: segment.ageBand,
        p_gender: segment.gender,
        p_terrain: segment.terrain,
      });
      if (!vivo) return;
      if (error) { setErro(true); setLinhas([]); return; }
      setLinhas(data || []);
    })();
    return () => { vivo = false; };
  }, [segment, windowStart]);

  // A mesma camada do consentimento (z-80): quem monta depois fica por cima — o consentimento
  // aberto daqui tapa as tabelas. Acima do "Onde estás" (z-55), de onde se abre.
  return (
    <PfsScreenV2 title="As tabelas com nomes" onBack={onClose} testId="tabelas-screen">
      <section className="v2-pfs-sec">
        <h3 className="v2-sec-h is-big">Os 10 que mais cumpriram o plano</h3>
        <p className="v2-pfs-p">
          {segment ? `No ${segmentPhrase(segment).replace(/^o /, '')}` : 'No teu escalão'}
          {windowStart ? `, de ${formatarJanela(windowStart, windowEnd)}` : ''}. Só aparece quem aceitou aparecer, com o nome abreviado.
        </p>

        {linhas === null ? (
          <p className="v2-pfs-small" role="status">A ler a tabela…</p>
        ) : erro ? (
          <p className="v2-pfs-small">Não foi possível ler a tabela. Tenta outra vez daqui a pouco.</p>
        ) : linhas.length === 0 ? (
          <p className="v2-pfs-small" data-testid="tabelas-vazia">
            Esta quinzena ainda não tem ninguém na tabela deste escalão: ou o grupo não chegou aos 20 atletas, ou ainda ninguém aceitou aparecer.
          </p>
        ) : (
          <ol className="v2-pfs-rank" data-testid="tabelas-lista">
            {linhas.map((l) => (
              <li key={l.position} className={l.is_me ? 'is-me' : undefined} data-testid={l.is_me ? 'tabelas-eu' : undefined}>
                <span className="v2-pfs-rank-pos v2-num">{l.position}</span>
                <span className="v2-pfs-rank-n">
                  <b>{l.display_name}{l.is_me ? ' · tu' : ''}</b>
                  {l.experience_level && NIVEL[l.experience_level] && <span>nível {NIVEL[l.experience_level]}</span>}
                </span>
                <span className="v2-pfs-rank-v v2-num">
                  {String(Math.round(Number(l.score) * 10) / 10).replace('.', ',')}%
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="v2-pfs-sec" aria-labelledby="tabelas-como-t">
        <h3 id="tabelas-como-t" className="v2-sec-h">Como se lê</h3>
        <p className="v2-pfs-p">
          A percentagem é a parte do plano que cada um cumpriu nesta quinzena, não quanto treinou. A tabela é
          fechada no fim de cada quinzena e não se refaz; quem deixa de aceitar sai dela na hora. A próxima sai{' '}
          <span data-testid="tabelas-proxima">{nextUpdateLabel()}</span>.
        </p>
      </section>

      <button type="button" data-testid="tabelas-gerir" onClick={onManageConsent} className="v2-pfs-row">
        Gerir a minha presença nas tabelas
        <ChevronRight size={18} aria-hidden="true" />
      </button>
    </PfsScreenV2>
  );
}
