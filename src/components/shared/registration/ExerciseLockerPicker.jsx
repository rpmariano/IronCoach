import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { muscleGroupLabel } from '../../../utils/exerciseLocker';
import Chip from '../Chip';
import { foodKey } from '@formulas/foodKey.ts';
import { describeLast, exerciseFromLocker } from '../../../utils/gymSets';
import { FieldInput } from './Field';
import '../../../styles/v2-armario.css';

/* "+ Adicionar do Armário" (registo unificado, F1 — decisão 7): pesquisa
   instantânea no catálogo pessoal, com filtro por grupo muscular. Tocar num
   exercício junta-o à sessão com séries vazias — os valores da última vez
   aparecem como sugestão e o ✓ confirma-os.
   Design v2 (lote 3, 2026-12-07): um degrau da escada do editor (v2-exed.css), as linhas
   separadas por filetes; o resto em v2-armario.css. */
export default function ExerciseLockerPicker({ rows, onPick, onClose }) {
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState(null);
  /* Os juntados agora (19.ª crítica, P3): dois toques juntavam o exercício duas vezes, sem aviso. O
     segundo toque não junta outra vez, e a linha diz que já está (anunciado). */
  const [juntados, setJuntados] = useState(() => new Set());
  const [anuncio, setAnuncio] = useState('');
  const chave = (r) => r.id || r.name_key || foodKey(r.name);
  const juntar = (r) => {
    const k = chave(r);
    if (juntados.has(k)) return;
    setJuntados((prev) => new Set(prev).add(k));
    setAnuncio(`${r.name}: juntado ao treino.`);
    onPick(exerciseFromLocker(r));
  };

  const groups = useMemo(() => [...new Set((rows || []).map(r => r.category).filter(Boolean))], [rows]);
  const results = useMemo(() => {
    const q = foodKey(query);
    return (rows || [])
      .filter(r => (!group || r.category === group) && (!q || (r.name_key || foodKey(r.name)).includes(q)))
      .slice(0, 30);
  }, [rows, query, group]);

  return (
    <div className="v2-arm-pick" role="region" aria-label="Biblioteca de exercícios">
      <div className="v2-arm-pick-top">
        <FieldInput
          type="search"
          autoFocus
          aria-label="Procurar na biblioteca"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Procurar exercício"
          className="v2-arm-pick-in"
        />
        <button type="button" onClick={onClose} aria-label="Fechar a biblioteca" className="v2-arm-x">
          <X size={18} />
        </button>
      </div>
      {groups.length > 1 && (
        <div className="v2-arm-chips" role="group" aria-label="Filtrar por grupo muscular">
          {groups.map(g => (
            <Chip key={g} active={group === g} aria-pressed={group === g} variant="gym" type="button" onClick={() => setGroup(group === g ? null : g)}>
              {muscleGroupLabel(g)}
            </Chip>
          ))}
        </div>
      )}
      {(rows || []).length === 0 ? (
        <p className="v2-arm-pick-empty">A biblioteca enche-se sozinha: cada exercício que registares fica cá, com a última carga.</p>
      ) : results.length === 0 ? (
        <p className="v2-arm-pick-empty">Nada com esse nome. Escreve-o em «Adicionar exercício».</p>
      ) : (
        <ul className="v2-arm-pick-list">
          {results.map(r => {
            const last = describeLast(r);
            const ja = juntados.has(chave(r));
            return (
              <li key={r.id || r.name_key}>
                <button type="button" onClick={() => juntar(r)} aria-disabled={ja || undefined} className="v2-arm-pick-b" data-picked={ja || undefined}>
                  <span className="v2-arm-pick-n">{r.name}</span>
                  <span className="v2-arm-pick-l">{ja ? 'Juntado ao treino' : (last || muscleGroupLabel(r.category))}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <p className="sr-only" role="status" aria-live="polite">{anuncio}</p>
    </div>
  );
}
