import React, { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useAppStore } from '../../store';
import { useToast } from '../shared/ToastProvider';
import { sessionVolumeKg } from '../../utils/biEngine';
import { formatDuration } from '../../utils/run';
import GymSessionCardV2 from './GymSessionCardV2';

/* O cartão é só de consulta e de eliminar. Qualquer alteração ao conteúdo
   passa pelo botão "Editar" → GymRegistration, porque mexer nas séries, no
   esforço ou nas observações muda a análise do Coach e tem de a regenerar.
   Editar aqui à mão deixava a "Análise do Coach" a descrever um treino que
   já não existe. Mesmo padrão da Nutrição (ver MealCard.jsx e PRD 3.2). */
export default function GymSessionCard({ session, onEdit, defaultExpanded = false, hideActions = false }) {
  const { profile, loadInitialData } = useAppStore();
  const { showToast } = useToast();
  const [isDeleting, setIsDeleting] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const [photos, setPhotos] = useState([]);
  const [photosLoading, setPhotosLoading] = useState(false);

  const coachCommentary = session.coach_notes;

  const isAula = session.kind === 'aula';
  const sets = session.workout_session_sets || [];
  
  const groupedSets = sets.reduce((acc, set) => {
    const name = set.exercise_name || 'Desconhecido';
    if (!acc[name]) acc[name] = [];
    acc[name].push(set);
    return acc;
  }, {});

  const totalSets = sets.length;
  // sessionVolumeKg() (biEngine.js) — antes este cartão reimplementava a
  // soma peso×reps sem o atalho `volume_kg` (specs/formulas-checklist.md
  // Fase C).
  const volume = sessionVolumeKg(session);

  const dateParts = session.date ? session.date.split('-') : [];
  const formattedDate = dateParts.length === 3 ? `${dateParts[2]}/${dateParts[1]}/${dateParts[0]}` : session.date;

  const loadPhotos = async () => {
    setPhotosLoading(true);
    try {
      const { data, error } = await supabase.storage.from('gym-photos').createSignedUrls(session.photo_paths, 3600);
      if (!error && data) {
        setPhotos(data.map(d => d.signedUrl).filter(Boolean));
      }
    } catch (err) {
      console.error('Error loading gym photos:', err);
    } finally {
      setPhotosLoading(false);
    }
  };

  const handleDeleteSession = async () => {
    setShowDeleteConfirm(false);
    setIsDeleting(true);
    try {
      const { error } = await supabase.from('workout_sessions').delete().eq('id', session.id).eq('user_id', (useAppStore.getState().session?.user?.id || profile?.id));
      if (error) throw error;
      if (profile?.id) await loadInitialData(profile.id);
      showToast('Treino eliminado');
    } catch (e) {
      console.error(e);
      showToast('Erro ao eliminar treino.', 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  // As métricas com dados, numa linha («45:00 · 320 kcal · …»).
  const metricChips = [
    session.duration_seconds ? { key: 'dur', label: formatDuration(session.duration_seconds) } : null,
    session.calories_kcal ? { key: 'cal', label: `${session.calories_kcal} kcal` } : null,
    session.avg_hr ? { key: 'avghr', label: `${session.avg_hr} bpm méd` } : null,
    session.max_hr ? { key: 'maxhr', label: `${session.max_hr} bpm máx` } : null,
    session.exertion ? { key: 'exert', label: `Esforço ${session.exertion}/10` } : null,
  ].filter(Boolean);

  /* Design v2 (direção C · Painel): o estado e os fluxos (fotos, eliminar com a confirmação,
     Editar) ficam aqui; a apresentação é do GymSessionCardV2. */
  return (
    <GymSessionCardV2
      session={session}
      onEdit={onEdit}
      hideActions={hideActions}
      defaultExpanded={defaultExpanded}
      isAula={isAula}
      groupedSets={groupedSets}
      totalSets={totalSets}
      volume={volume}
      formattedDate={formattedDate}
      metricChips={metricChips}
      coachCommentary={coachCommentary}
      photos={photos}
      photosLoading={photosLoading}
      loadPhotos={loadPhotos}
      isDeleting={isDeleting}
      showDeleteConfirm={showDeleteConfirm}
      setShowDeleteConfirm={setShowDeleteConfirm}
      handleDeleteSession={handleDeleteSession}
    />
  );
}
