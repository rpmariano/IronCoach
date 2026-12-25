import React, { useState } from 'react';
import { useAppStore } from '../../store';
import { invokeEdgeFunctionWithTimeout } from '../../lib/supabase';
import { useToast } from '../shared/ToastProvider';
import Button from '../shared/Button';
import { Sparkles, RefreshCw } from 'lucide-react';
import RaceWebInfoSections from './RaceWebInfoSections';
import { enrichErrorText } from '../../utils/enrichErrorText';
import { sameAccount } from '../../utils/accountScope';

// Secção "Informação da prova" dentro do cartão expandido (RaceCard) — botão
// para pedir ao Gemini que leia o site oficial (ev.website) e extraia
// horários, documentos necessários, informação por escalão, equipamento e
// deslocação, e (quando o site descrever o trajeto com detalhe) um esquema
// aproximado do percurso. Pedido explícito do atleta (nunca automático) —
// ver enrich-race-event. Esta prova já está gravada, por isso o resultado
// persiste logo em race_events.web_info (modo race_event_id da função); o
// equivalente no formulário de criação/edição fica em RunAgenda.jsx, que usa
// o modo por website porque a prova pode ainda não ter id.
export default function RaceInfoPanel({ ev }) {
  const { raceEvents, setRaceEvents } = useAppStore();
  const { showToast } = useToast();
  const [loading, setLoading] = useState(false);

  if (!ev.website) return null;

  const info = ev.web_info || null;

  const handleFetch = async (e) => {
    e.stopPropagation();
    setLoading(true);
    try {
      const res = await sameAccount(invokeEdgeFunctionWithTimeout(
        'enrich-race-event',
        { body: { race_event_id: ev.id } },
        // Pode ler várias páginas do site (principal + até 4 sub-páginas em
        // paralelo) antes de chamar o Gemini — folga generosa para o pior
        // caso sem deixar um pedido preso indefinidamente.
        90000,
      ));
      const { data, error } = res;
      if (error) {
        // A frase do servidor; num timeout ou falha de rede, a da ligação — não culpa o site
        // (utils/enrichErrorText.js).
        showToast(enrichErrorText(res), 'error');
        return;
      }
      if (data?.race_event) {
        /* A lista de agora, não a do desenho (21.ª crítica, n.º 4): a resposta chega depois e repunha a antiga. */
        setRaceEvents((useAppStore.getState().raceEvents || []).map((r) => (r.id === ev.id ? data.race_event : r)));
        showToast('Informação da prova atualizada.', 'success', { haptic: 'success' });
      } else if (data?.message) {
        showToast(data.message, 'error');
      }
    } catch (err) {
      console.error('Erro a obter informação da prova:', err);
      showToast('Não consegui obter informação deste site.', 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-2.5 pt-1" onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-[var(--text-3)] uppercase tracking-wider">
          Informação da prova
        </span>
        <Button
          variant="module"
          moduleColor="var(--mod-prova)"
          size="sm"
          isLoading={loading}
          onClick={handleFetch}
          icon={info ? <RefreshCw size={12} /> : <Sparkles size={12} />}
        >
          {info ? 'Atualizar' : 'Obter do site'}
        </Button>
      </div>

      <RaceWebInfoSections info={info} />
    </div>
  );
}
