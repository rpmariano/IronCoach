import React, { useEffect, useMemo, useState } from 'react';
import ComoSeFaz from '../shared/howto/ComoSeFaz';
import { Search, Plus, ChevronRight } from 'lucide-react';
import { useAppStore } from '../../store';
import Chip from '../shared/Chip';
import ExerciseSheet from './ExerciseSheet';
import { muscleGroupLabel, exerciseSubline, filterExercises, groupsOf, deleteExercise } from '../../utils/exerciseLocker';
import { useToast } from '../shared/ToastProvider';
import { accountIdOf } from '../../utils/accountId';
import '../../styles/v2-perfil-seccoes.css';
import '../../styles/v2-armario.css';

/* O Armário de Exercícios (decisões 7, 10 e 14 de specs/plano-registo-plano-coach.md):
   tudo o que o atleta já fez, com a última carga, o recorde e a afinação da
   máquina. Enche-se sozinho a cada registo de ginásio — aqui vê-se, procura-se,
   ajusta-se e acrescenta-se à mão.
   Design v2 (lote 3, 2026-12-07): um painel do Perfil (.v2-pfs-sec), as linhas separadas por
   filetes; o resto em v2-armario.css. */
export default function ExerciseLockerSection() {
  const { exerciseLocker, exerciseLockerUserId, session, profile, loadExerciseLocker } = useAppStore();
  // O Armário em memória pode ser de outra conta: até chegar o de quem está, fica vazio.
  const myId = session?.user?.id || profile?.id;
  // Os tirados à espera do fim do «Anular»: fora da lista mesmo que um carregamento os traga.
  const [hidden, setHidden] = useState(() => new Set());
  const rows = (!myId || exerciseLockerUserId === myId ? (exerciseLocker || []) : []).filter((r) => !hidden.has(r.id));
  const { showToast } = useToast();
  const hide = (id, on) => setHidden((h) => { const n = new Set(h); if (on) n.add(id); else n.delete(id); return n; });
  const focusRow = (id) => setTimeout(() => {
    (document.querySelector(`[data-exercise-id="${id}"]`) || document.querySelector('[data-testid="locker-add-exercise"]'))?.focus();
  }, 0);

  /* Tirar do Armário com «Anular» (18.ª crítica, P2), como a Despensa: sai já da lista, o aviso diz qual,
     e só se apaga quando o aviso acaba, na conta de quem tirou. O foco vai à linha seguinte, ou ao «+». */
  const removeExercise = (ex) => {
    const userId = accountIdOf(useAppStore.getState());
    const i = visible.findIndex((r) => r.id === ex.id);
    const next = visible[i + 1] || visible[i - 1];
    hide(ex.id, true);
    let undone = false;
    showToast?.(`«${ex.name}» tirado do Armário.`, {
      type: 'success',
      action: { label: 'Anular', onClick: () => { undone = true; hide(ex.id, false); showToast?.('Anulado.'); focusRow(ex.id); } },
      onExpire: async () => {
        if (undone) return;
        if (accountIdOf(useAppStore.getState()) !== userId) { hide(ex.id, false); return; }
        try {
          await deleteExercise(ex.id, userId);
        } catch {
          hide(ex.id, false);
          if (accountIdOf(useAppStore.getState()) === userId) showToast?.(`Não consegui tirar «${ex.name}». Voltou para a lista.`, { type: 'error' });
          return;
        }
        try { await loadExerciseLocker?.(); } catch { /* fica para o próximo carregamento */ }
      },
    });
    focusRow(next?.id);
  };
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState(null);
  const [sheet, setSheet] = useState(null); // { exercise } | { exercise: null } (novo)

  useEffect(() => { loadExerciseLocker?.(); }, [loadExerciseLocker]);

  const groups = useMemo(() => groupsOf(rows), [rows]);
  const visible = useMemo(() => filterExercises(rows, query, group), [rows, query, group]);

  return (
    <section className="v2-pfs-sec" data-testid="exercise-locker-section" aria-labelledby="armario-exercicios-t">
      <h3 id="armario-exercicios-t" className="v2-sec-h">Exercícios</h3>
      <p className="v2-pfs-p">
        O que já fizeste, com a última carga e a afinação da máquina. Enche-se sozinho a cada treino.
      </p>

      <div className="v2-arm-searchrow">
        <label className="v2-arm-search">
          <Search size={16} aria-hidden="true" />
          <span className="sr-only">Procurar exercício</span>
          {/* O label já é a caixa (contorno, fundo, 44 px): o input fica nu (o bg-transparent tira-o do
              poço do .data-form). */}
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Procurar exercício" className="bg-transparent" />
        </label>
        <button type="button" aria-label="Adicionar exercício" data-testid="locker-add-exercise" onClick={() => setSheet({ exercise: null })} className="v2-pfs-add">
          <Plus size={20} />
        </button>
      </div>

      {groups.length > 1 && (
        <div role="group" aria-label="Filtrar por grupo muscular" className="v2-arm-chips">
          {groups.map((g) => (
            <Chip key={g} active={group === g} aria-pressed={group === g} variant="gym" type="button" onClick={() => setGroup(group === g ? null : g)}>{muscleGroupLabel(g)}</Chip>
          ))}
        </div>
      )}

      {visible.length === 0 ? (
        <p className="v2-arm-empty">
          {rows.length === 0
            ? 'Ainda vazio. Cada exercício que registares fica cá, com a última carga, ou junta um com o «+».'
            : 'Nada com esse nome ou grupo.'}
        </p>
      ) : (
        <ul className="v2-arm-list" aria-label="Exercícios do Armário">
          {visible.map((r) => (
            <li key={r.id} className="v2-arm-li">
              <button type="button" data-exercise-id={r.id} onClick={() => setSheet({ exercise: r })} className="v2-row v2-arm-row">
                <span className="v2-arm-row-m">
                  <span className="v2-arm-row-t">{r.name}</span>
                  <span className="v2-arm-row-s">{[muscleGroupLabel(r.category), exerciseSubline(r)].filter(Boolean).join(' · ')}</span>
                  {r.machine_settings && (
                    <span className="v2-arm-row-a">Afinação: {r.machine_settings}</span>
                  )}
                </span>
                <ChevronRight size={18} aria-hidden="true" />
              </button>
              {/* «Como se faz» (2026-12-23): ao lado da linha, não dentro do botão dela. */}
              <ComoSeFaz name={r.name} />
            </li>
          ))}
        </ul>
      )}

      {sheet && <ExerciseSheet exercise={sheet.exercise} onClose={() => setSheet(null)} onRemove={removeExercise} />}
    </section>
  );
}
