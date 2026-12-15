import React, { useState } from 'react';
import { useCloseGuard } from '../shared/useCloseGuard';
import PremiumModal from '../shared/PremiumModal';
import { useAppStore } from '../../store';
import { useToast } from '../shared/ToastProvider';
import { MAX_MACHINE_SETTINGS, MUSCLE_GROUPS, muscleGroupLabel, deleteExercise, exerciseSubline, saveExercise } from '../../utils/exerciseLocker';
import { FieldInput } from '../shared/registration/Field';
import Chip from '../shared/Chip';
import '../../styles/v2-folhas.css';
import '../../styles/v2-armario.css';

/* Um exercício do Armário (decisões 10 e 14 de specs/plano-registo-plano-coach.md):
   ajustar o nome, o grupo muscular e a afinação da máquina ("banco furo 3,
   pino 6"), ou juntar um à mão. Os números da última vez e o recorde vêm
   dos registos — não se editam aqui.
   Design v2 (lote 3, 2026-12-07): o tipo e o grupo em Chip, os botões das folhas, a confirmação
   de tirar sem caixa (um filete); o resto em v2-armario.css. */
export default function ExerciseSheet({ exercise = null, onClose }) {
  const { profile, session, loadExerciseLocker } = useAppStore();
  const { showToast } = useToast();
  const [name, setName] = useState(exercise?.name ?? '');
  const [category, setCategory] = useState(exercise?.category ?? 'Outro');
  const [blockType, setBlockType] = useState(exercise?.block_type === 'cardio' ? 'cardio' : 'forca');
  const [settings, setSettings] = useState(exercise?.machine_settings ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const run = async (fn, done) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      await loadExerciseLocker?.();
      showToast?.(done);
      onClose();
    } catch (e) {
      setError(e?.message || 'Não consegui guardar.');
      setBusy(false);
    }
  };

  const save = () => run(
    () => saveExercise({
      userId: session?.user?.id || profile?.id,
      values: { name, category, block_type: blockType, machine_settings: settings },
      existing: exercise,
    }),
    exercise ? 'Exercício atualizado' : 'Exercício guardado',
  );
  const remove = () => run(() => deleteExercise(exercise.id), 'Exercício tirado do Armário');

  const sub = exercise ? exerciseSubline(exercise) : '';
  const dirty = name !== (exercise?.name ?? '') || category !== (exercise?.category ?? 'Outro')
    || blockType !== (exercise?.block_type === 'cardio' ? 'cardio' : 'forca') || settings !== (exercise?.machine_settings ?? '');
  const { requestClose, guardModal } = useCloseGuard({ dirty, onClose, onSave: save, busy, missing: name.trim() ? null : 'Para guardar, falta o nome.' });

  return (
    <>
    {guardModal}
    <PremiumModal isOpen onClose={requestClose} title={exercise ? exercise.name : 'Novo exercício'} subtitle={sub || 'O que fazes, e como afinas a máquina'} theme="gym" variant="bottom-sheet" maxWidth="max-w-md">
      <div className="v2-arm-form" data-testid="exercise-sheet">
        <label className="v2-arm-field" htmlFor="exercise-name">
          <span className="v2-arm-lbl">Nome</span>
          <FieldInput id="exercise-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className="v2-arm-in" />
        </label>

        <div>
          <span id="exercise-type" className="v2-arm-lbl">Tipo</span>
          <div role="group" aria-labelledby="exercise-type" className="flex gap-1.5">
            {[['forca', 'Força'], ['cardio', 'Cardio']].map(([k, label]) => (
              <Chip key={k} type="button" variant="gym" active={blockType === k} aria-pressed={blockType === k} onClick={() => setBlockType(k)} className="text-[13.5px]">
                {label}
              </Chip>
            ))}
          </div>
        </div>

        <div>
          <span id="exercise-group" className="v2-arm-lbl">Grupo muscular</span>
          <div role="group" aria-labelledby="exercise-group" className="flex flex-wrap gap-1.5">
            {MUSCLE_GROUPS.map((g) => (
              <Chip key={g} type="button" variant="gym" active={category === g} aria-pressed={category === g} onClick={() => setCategory(g)} className="text-[13.5px] px-3">
                {muscleGroupLabel(g)}
              </Chip>
            ))}
          </div>
        </div>

        <label className="v2-arm-field" htmlFor="exercise-settings">
          <span className="v2-arm-lbl">Afinação da máquina (opcional), ex.: banco furo 3, pino 6</span>
          <FieldInput id="exercise-settings" value={settings} maxLength={MAX_MACHINE_SETTINGS} onChange={(e) => setSettings(e.target.value)} className="v2-arm-in" />
        </label>
        <p className="v2-arm-note">Aparece da próxima vez que registares este exercício.</p>

        {error && <p role="alert" className="v2-arm-err">{error}</p>}

        <div className="v2-fol-actions">
          <button type="button" onClick={save} disabled={busy} className="v2-fol-btn">
            {exercise ? 'Guardar' : 'Juntar ao Armário'}
          </button>
          {exercise && !confirmDelete && (
            <button type="button" onClick={() => setConfirmDelete(true)} disabled={busy} className="v2-fol-btn is-danger-quiet">
              Tirar do Armário
            </button>
          )}
          {exercise && confirmDelete && (
            <div role="alertdialog" aria-label="Tirar o exercício do Armário" className="v2-arm-confirm">
              <p>Os treinos já registados ficam como estão; só sai da lista e da última carga.</p>
              <div className="v2-arm-confirm-acts">
                <button type="button" onClick={remove} disabled={busy} className="v2-fol-btn is-danger">Tirar o exercício</button>
                <button type="button" onClick={() => setConfirmDelete(false)} className="v2-fol-btn is-quiet">Manter</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </PremiumModal>
    </>
  );
}
