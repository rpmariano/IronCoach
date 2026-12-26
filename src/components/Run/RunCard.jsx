import React, { useState } from 'react';
import { deleteRecordWithUndo } from '../../utils/recordDeletion';
import { format, parseISO } from 'date-fns';
import { pt } from 'date-fns/locale';
import { supabase, invokeEdgeFunctionWithTimeout } from '../../lib/supabase';
import { ANALYZE_TIMEOUT_MS } from '../../lib/edgeTimeouts';
import { useToast } from '../shared/ToastProvider';
import { useAppStore } from '../../store';
import { formatDuration } from '../../utils/run';
import { clockText } from '../../utils/startTime';
import RunCardV2 from './RunCardV2';
import { sameAccount } from '../../utils/accountScope';
import { fmtNumber } from '../../utils/verdicts/shared';

function paceSecPerKm(run) {
  if (!run.distance_km || !run.duration_seconds) return null;
  return run.duration_seconds / run.distance_km;
}

function runKindLabel(run) {
  // 'competicao' passou a chamar-se "Prova" na interface — toda a
  // competição é agora uma prova (mesmo sem estar na agenda, ver
  // RunRegistration.jsx, autoCreateRaceForCompetition). O valor interno
  // 'competicao' mantém-se: recordes, conquistas e medalhas dependem dele.
  if (run.kind === 'competicao') return 'Prova';
  if (run.kind === 'treino' && run.training_type) {
    const map = {
      continuo: 'Corrida contínua',
      longo: 'Rodagem longa',
      recuperacao: 'Recuperação',
      tempo: 'Ritmo (Tempo)',
      fartlek: 'Fartlek',
      intervalos: 'Intervalos',
      subidas: 'Subidas',
      ativacao: 'Ativação pré-prova',
      trail: 'Trail',
      tecnico: 'Técnico (trilho)',
      caminhada: 'Caminhada',
    };
    return map[run.training_type] || run.training_type;
  }
  return 'Corrida';
}

function formatDatePT(isoStr) {
  if (!isoStr) return '';
  try {
    return format(parseISO(isoStr), 'd MMM yyyy', { locale: pt });
  } catch {
    return isoStr;
  }
}

/* A escala de esforço (RPE 1-10), só por tokens (P2 da 2.ª crítica): leve na tinta neutra, moderado
   no --ok, duro no --warn, o máximo no --danger. */
const EFFORT_COLORS = ['var(--v2-ink2)', 'var(--v2-ink2)', 'var(--v2-ink2)', 'var(--ok)', 'var(--ok)', 'var(--ok)', 'var(--warn)', 'var(--warn)', 'var(--warn)', 'var(--danger)'];

export default function RunCard({ run, onEdit, defaultExpanded = false, hideActions = false }) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  const { runs, setRuns, raceEvents } = useAppStore();
  /* Apagar a última corrida de uma prova concluída põe a prova de volta a
     agendada (trigger de 2026-09-28) — não nas jornadas do Troféu. O aviso
     só o diz quando é mesmo isso que vai acontecer. */
  const raceThatReverts = (() => {
    if (!run.race_id) return null;
    const race = (raceEvents || []).find((e) => e.id === run.race_id);
    if (!race || race.status !== 'concluida' || race.cup_round_id) return null;
    const others = (runs || []).some((r) => r.id !== run.id && r.race_id === run.race_id);
    return others ? null : race;
  })();
  const { showToast } = useToast();
  const [photos, setPhotos] = useState([]);
  const [photosLoading, setPhotosLoading] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isReanalyzing, setIsReanalyzing] = useState(false);

  const toggleExpand = async () => {
    const willExpand = !expanded;
    setExpanded(willExpand);

    if (willExpand && run.photo_paths?.length > 0 && photos.length === 0) {
      setPhotosLoading(true);
      try {
        const { data, error } = await sameAccount(supabase.storage.from('run-photos').createSignedUrls(run.photo_paths, 3600));
        if (!error && data) {
          setPhotos(data.map(d => d.signedUrl).filter(Boolean));
        }
      } catch (err) {
        console.error('Error loading run photos:', err);
      } finally {
        setPhotosLoading(false);
      }
    }
  };

  const handleDelete = () => {
    setShowDeleteConfirm(false);
    deleteRecordWithUndo('run', run, showToast);
  };

  const handleReanalyze = async () => {
    if (isReanalyzing) return;
    setIsReanalyzing(true);
    try {
      // O mesmo limite do registo: com o Gemini ocupado a reanálise demora.
      const { data, error } = await sameAccount(invokeEdgeFunctionWithTimeout('analyze-run', {
        body: { run_id: run.id, notes: run.notes || null },
      }, ANALYZE_TIMEOUT_MS));
      if (error) throw new Error(error);
      if (data?.error) throw new Error(data.error);
      /* A lista de agora, não a do desenho (21.ª crítica, n.º 4): a resposta chega depois e repunha a antiga. */
      setRuns((useAppStore.getState().runs || []).map(r => (r.id === run.id ? { ...r, ...data.run } : r)));
      useAppStore.getState().clearDismissedIntervention(run.id);
      showToast('Reanálise concluída');
    } catch (err) {
      console.error('Error reanalyzing run:', err);
      showToast(err.message || 'Falha na reanálise. Tenta novamente.', 'error');
    } finally {
      setIsReanalyzing(false);
    }
  };

  const durStr = run.duration_seconds ? formatDuration(run.duration_seconds) : '';
  const paceVal = paceSecPerKm(run);

  const kindLabel = runKindLabel(run);
  const coachCommentary = run.coach_notes || run.ai_analysis || run.coach_analysis;

  const details = run.details || {};
  const elevation = details.elevation_gain_m ?? run.elevation_gain_m ?? run.elevation_gain ?? run.elevation ?? run.metrics?.elevation_gain_m;
  const cadence = details.cadence_spm ?? run.cadence_spm ?? run.cadence ?? run.metrics?.cadence_spm;
  const maxCadence = details.max_cadence_spm ?? run.max_cadence_spm ?? run.metrics?.max_cadence_spm;
  const calories = details.calories_kcal ?? run.calories_kcal ?? run.calories ?? run.metrics?.calories_kcal ?? run.metrics?.calories;
  const vo2max = details.vo2_max ?? run.vo2_max ?? run.vo2max ?? run.metrics?.vo2_max;
  const avgHr = details.avg_heart_rate_bpm ?? run.avg_heart_rate_bpm ?? run.avg_hr ?? run.avg_heart_rate ?? run.metrics?.avg_heart_rate_bpm ?? run.metrics?.avg_hr;
  const maxHr = details.max_heart_rate_bpm ?? run.max_heart_rate_bpm ?? run.max_hr ?? run.max_heart_rate ?? run.metrics?.max_heart_rate_bpm ?? run.metrics?.max_hr;
  const hrZones = details.hr_zones ?? run.hr_zones ?? run.metrics?.hr_zones;
  const rawSplits = details.splits ?? run.splits ?? run.metrics?.splits;
  // Menos de 0,1 km é o relógio a parar, não uma volta (bug #61).
  const splits = Array.isArray(rawSplits) ? rawSplits.filter((s) => !(Number(s?.distance_km) > 0 && Number(s.distance_km) < 0.1)) : rawSplits;

  const sweatLoss = details.sweat_loss_ml;
  const totalSteps = details.total_steps;

  // As pílulas das métricas do relógio (a distância e o ritmo já estão no cabeçalho do cartão).
  // Kcal, ml e metros com o mesmo espaço nos milhares que os passos (revisão da ligação ao plano, 6).
  const chips = [
    sweatLoss ? { key: 'sweat', label: `${fmtNumber(sweatLoss, 0)} ml transpiração` } : null,
    totalSteps ? { key: 'steps', label: `${fmtNumber(totalSteps, 0)} passos` } : null,
    elevation ? { key: 'elev', label: `${fmtNumber(elevation, 0)} m de subida` } : null,
    cadence ? { key: 'cad', label: `${cadence} spm méd` } : null,
    maxCadence ? { key: 'maxcad', label: `${maxCadence} spm máx` } : null,
    calories ? { key: 'cal', label: `${fmtNumber(calories, 0)} kcal` } : null,
    vo2max ? { key: 'vo2', label: `VO2 máx ${vo2max}` } : null,
    avgHr ? { key: 'avghr', label: `${avgHr} bpm méd` } : null,
    maxHr ? { key: 'maxhr', label: `${maxHr} bpm máx` } : null,
  ].filter(Boolean);

  return (
    <RunCardV2
      run={run}
      onEdit={onEdit}
      hideActions={hideActions}
      defaultExpanded={defaultExpanded}
      expanded={expanded}
      toggleExpand={toggleExpand}
      photos={photos}
      photosLoading={photosLoading}
      isReanalyzing={isReanalyzing}
      handleReanalyze={handleReanalyze}
      handleDelete={handleDelete}
      showDeleteConfirm={showDeleteConfirm}
      setShowDeleteConfirm={setShowDeleteConfirm}
      raceThatReverts={raceThatReverts}
      raceEvents={raceEvents}
      kindLabel={kindLabel}
      dateLine={[formatDatePT(run.date), clockText(run.start_time)].filter(Boolean).join(' · ')}
      durStr={durStr}
      paceVal={paceVal}
      coachCommentary={coachCommentary}
      details={details}
      hrZones={hrZones}
      splits={splits}
      chips={chips}
      effortColors={EFFORT_COLORS}
    />
  );
}
