import React, { useState } from 'react';
import { Plus, Trash2, CalendarClock, ShieldCheck } from 'lucide-react';
import PremiumModal from '../../shared/PremiumModal';
import {
  createRound, updateRound, deleteRound,
  previewRoundChange, confirmRoundChange,
  createCourse, updateCourse, deleteCourse,
  createRaceSeries,
} from '../../../utils/cupAdmin';
import { CUP_ADAPTER_URLS, cupResultsUrlError } from '@formulas/cupResults.ts';
import '../../../styles/v2-folhas.css';
import '../../../styles/v2-admin.css';
import { reportServerError } from '../../../utils/serverError';

/* O formulário de UMA jornada (specs/trofeu.md §6.2), 2026-09-26.

   DUAS VIAS DE GRAVAR, DE PROPÓSITO. Nome, série, local, terreno, prazo e
   links gravam-se num "Guardar" normal — não movem provas. Data e
   date_status são a exceção: "Confirmar jornada" é um botão à parte e pede
   SEMPRE a pré-visualização (preview_round_change) antes de gravar, porque
   podem criar, mover ou apagar `race_events` de quem já disse "Vou" (§6.2).
   updateRound() recusa um patch com essas duas chaves — não há atalho aqui
   que as grave por engano.

   APAGAR TAMBÉM MOSTRA O IMPACTO (revisão da Fase 1, 2026-09-26). Apagar uma
   jornada tira a prova a todos os que disseram "Vou" e marca race_lost_at
   nos planos deles — o mesmo risco de "mover uma jornada de muitos atletas"
   (§9). Antes de apagar pede-se preview_round_change com date_status
   'cancelada' (o efeito nas provas é o mesmo) e sugere-se cancelar: uma
   jornada cancelada fica no histórico.

   O LINK DOS RESULTADOS (Fase 4, §7). É o que o job lê: com um adaptador na
   edição (`adapter` = results_adapter), só se aceita o formato dele (o
   /Resultados/{id} do site do Troféu) — validado ao sair do campo e ao
   gravar, com o erro por baixo do campo; "Guardar" recusa. O da coletiva
   fica livre (o site não a dá por GET). */

const DATE_STATUS = [
  { value: 'provavel', label: 'Provável' },
  { value: 'confirmada', label: 'Confirmada' },
  { value: 'adiada', label: 'Adiada' },
  { value: 'cancelada', label: 'Cancelada' },
];
const TERRAIN = [
  { value: '', label: 'Não sei' },
  { value: 'estrada', label: 'Estrada' },
  { value: 'corta_mato', label: 'Corta-mato' },
  { value: 'pista', label: 'Pista' },
  { value: 'trail', label: 'Trail' },
];
const DISTANCE_STATUS = [
  { value: 'provisoria', label: 'Provisória' },
  { value: 'oficial', label: 'Oficial' },
];

const BAND_LABEL = {
  atletas_vou: 'Atletas com "Vou"',
  provas_movidas: 'Provas movidas',
  provas_criadas: 'Provas criadas',
  provas_apagadas: 'Provas apagadas',
  colisoes: 'Colisões com principais',
  planos_ajustados: 'Planos aceites a ajustar',
};


function toDateInput(v) { return v ? String(v).slice(0, 10) : ''; }
function toDatetimeLocal(v) {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function fromDatetimeLocal(v) {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function fieldsFromRound(round, nextRoundNo) {
  return {
    round_no: round?.round_no ?? nextRoundNo ?? 1,
    name: round?.name ?? '',
    series_id: round?.series_id ?? '',
    date: toDateInput(round?.date),
    date_status: round?.date_status ?? 'provavel',
    location: round?.location ?? '',
    terrain: round?.terrain ?? '',
    entry_deadline_at: toDatetimeLocal(round?.entry_deadline_at),
    results_url: round?.results_url ?? '',
    team_results_url: round?.team_results_url ?? '',
  };
}

function CoursesEditor({ roundId, courses, onChange, readOnly }) {
  const [rows, setRows] = useState(() => courses.map((c) => ({ ...c, _saving: false, _error: null })));
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({ code: '', name: '', distance_m: '', distance_status: 'provisoria', start_time: '' });
  const [addError, setAddError] = useState(null);
  const [addSaving, setAddSaving] = useState(false);

  const patchRow = (id, patch) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const handleSaveRow = async (row) => {
    patchRow(row.id, { _saving: true, _error: null });
    const res = await updateCourse(row.id, {
      code: row.code,
      name: row.name || null,
      distance_m: row.distance_m ? Number(row.distance_m) : null,
      distance_status: row.distance_status,
      start_time: row.start_time || null,
    });
    if (!res.ok) { patchRow(row.id, { _saving: false, _error: reportServerError(res.error, 'admin_cup_roundform', 'Falha ao guardar.') }); return; }
    patchRow(row.id, { _saving: false, _error: null });
    onChange?.();
  };

  const handleDeleteRow = async (row) => {
    patchRow(row.id, { _saving: true, _error: null });
    const res = await deleteCourse(row.id);
    if (!res.ok) { patchRow(row.id, { _saving: false, _error: reportServerError(res.error, 'admin_cup_roundform', 'Falha ao apagar.') }); return; }
    setRows((rs) => rs.filter((r) => r.id !== row.id));
    onChange?.();
  };

  const handleAdd = async () => {
    if (!draft.code.trim()) { setAddError('O código do percurso é obrigatório.'); return; }
    setAddSaving(true);
    setAddError(null);
    const res = await createCourse(roundId, {
      code: draft.code.trim(),
      name: draft.name.trim() || null,
      distance_m: draft.distance_m ? Number(draft.distance_m) : null,
      distance_status: draft.distance_status,
      start_time: draft.start_time || null,
    });
    setAddSaving(false);
    if (!res.ok) { setAddError(reportServerError(res.error, 'admin_cup_roundform', 'Falha ao criar percurso.')); return; }
    setRows((rs) => [...rs, { ...res.data, _saving: false, _error: null }]);
    setDraft({ code: '', name: '', distance_m: '', distance_status: 'provisoria', start_time: '' });
    setAdding(false);
    onChange?.();
  };

  return (
    <div className="v2-adm-stack is-tight">
      <h3 className="v2-fol-h">Percursos</h3>
      {rows.length === 0 ? (
        <p className="v2-fol-note">Sem percursos ainda.</p>
      ) : (
        <ul className="v2-adm-rows">
          {rows.map((row) => (
            <li key={row.id}>
              <div className="v2-adm-grid2">
                <input aria-label={`Código do percurso ${row.code}`} className="v2-adm-input" value={row.code}
                  onChange={(e) => patchRow(row.id, { code: e.target.value })} disabled={readOnly} placeholder="Código" />
                <input aria-label="Metros" className="v2-adm-input" type="number" min="1" value={row.distance_m ?? ''}
                  onChange={(e) => patchRow(row.id, { distance_m: e.target.value })} disabled={readOnly} placeholder="Metros" />
                <select aria-label="Estado da distância" className="v2-adm-input" value={row.distance_status || 'provisoria'}
                  onChange={(e) => patchRow(row.id, { distance_status: e.target.value })} disabled={readOnly}>
                  {DISTANCE_STATUS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
                <input aria-label="Hora" className="v2-adm-input" type="time" value={row.start_time || ''}
                  onChange={(e) => patchRow(row.id, { start_time: e.target.value })} disabled={readOnly} />
              </div>
              <input aria-label="Nome do percurso" className="v2-adm-input" value={row.name || ''}
                onChange={(e) => patchRow(row.id, { name: e.target.value })} disabled={readOnly} placeholder="Nome (opcional, só aparece com mais de um percurso)" />
              {row._error && <p className="v2-adm-err" role="alert">{row._error}</p>}
              {!readOnly && (
                <div className="v2-adm-actions is-end">
                  <button type="button" onClick={() => handleDeleteRow(row)} disabled={row._saving} className="v2-adm-btn is-danger">
                    <Trash2 size={16} aria-hidden="true" /> Apagar percurso
                  </button>
                  <button type="button" onClick={() => handleSaveRow(row)} disabled={row._saving} className="v2-adm-btn">
                    {row._saving ? 'A guardar…' : 'Guardar percurso'}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {!readOnly && (adding ? (
        <div className="v2-adm-stack is-tight v2-adm-sep">
          <h4 className="v2-fol-h">Novo percurso</h4>
          <div className="v2-adm-grid2">
            <input aria-label="Código do novo percurso" className="v2-adm-input" value={draft.code}
              onChange={(e) => setDraft((d) => ({ ...d, code: e.target.value }))} placeholder="Código" />
            <input aria-label="Metros do novo percurso" className="v2-adm-input" type="number" min="1" value={draft.distance_m}
              onChange={(e) => setDraft((d) => ({ ...d, distance_m: e.target.value }))} placeholder="Metros" />
            <select aria-label="Estado da distância do novo percurso" className="v2-adm-input" value={draft.distance_status}
              onChange={(e) => setDraft((d) => ({ ...d, distance_status: e.target.value }))}>
              {DISTANCE_STATUS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <input aria-label="Hora do novo percurso" className="v2-adm-input" type="time" value={draft.start_time}
              onChange={(e) => setDraft((d) => ({ ...d, start_time: e.target.value }))} />
          </div>
          {addError && <p className="v2-adm-err" role="alert">{addError}</p>}
          <div className="v2-adm-actions is-end">
            <button type="button" onClick={() => { setAdding(false); setAddError(null); }} className="v2-adm-btn">Cancelar</button>
            <button type="button" onClick={handleAdd} disabled={addSaving} className="v2-adm-btn is-primary">
              {addSaving ? 'A criar…' : 'Criar percurso'}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="v2-adm-btn is-add">
          <Plus size={16} aria-hidden="true" /> Novo percurso
        </button>
      ))}
    </div>
  );
}

export default function RoundForm({
  round, editionId, competitionId, nextRoundNo, seriesOptions, courses,
  onClose, onSaved, onDeleted, onCoursesChanged, readOnly, adapter = null,
}) {
  const isNew = !round;
  const [savedRound, setSavedRound] = useState(round || null);
  const [form, setForm] = useState(() => fieldsFromRound(round, nextRoundNo));
  const [series, setSeries] = useState(seriesOptions || []);
  const [addingSeries, setAddingSeries] = useState(false);
  const [newSeriesName, setNewSeriesName] = useState('');

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [resultsUrlError, setResultsUrlError] = useState(null);
  const exemploJornada = adapter ? CUP_ADAPTER_URLS[adapter]?.exemploJornada || null : null;
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState(null);
  const [deletePreview, setDeletePreview] = useState(null); // bandas | null
  const [deletePreviewing, setDeletePreviewing] = useState(false);

  const [preview, setPreview] = useState(null); // { patch, bands } | null
  const [previewing, setPreviewing] = useState(false);
  const [previewError, setPreviewError] = useState(null);
  const [confirming, setConfirming] = useState(false);

  const setField = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const buildNonDatePatch = () => ({
    round_no: Number(form.round_no) || 1,
    name: form.name.trim(),
    series_id: form.series_id || null,
    location: form.location.trim() || null,
    terrain: form.terrain || null,
    entry_deadline_at: fromDatetimeLocal(form.entry_deadline_at),
    results_url: form.results_url.trim() || null,
    team_results_url: form.team_results_url.trim() || null,
  });

  const handleAddSeries = async () => {
    const name = newSeriesName.trim();
    if (!name) return;
    const slug = name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || `serie-${Date.now()}`;
    const res = await createRaceSeries(competitionId, { slug, name });
    if (!res.ok) { setSaveError(reportServerError(res.error, 'admin_cup_roundform', 'Falha ao criar série.')); return; }
    setSeries((s) => [...s, res.data]);
    setField('series_id', res.data.id);
    setNewSeriesName('');
    setAddingSeries(false);
  };

  const checkResultsUrl = () => {
    const err = cupResultsUrlError(adapter, 'jornada', form.results_url);
    setResultsUrlError(err);
    return err;
  };

  const handleSave = async () => {
    // Um link fora do formato do adaptador não se grava (o job não o lia).
    if (checkResultsUrl()) return;
    setSaving(true);
    setSaveError(null);
    if (isNew && !savedRound) {
      const res = await createRound(editionId, { ...buildNonDatePatch(), date: form.date || null, date_status: form.date_status });
      setSaving(false);
      if (!res.ok) { setSaveError(reportServerError(res.error, 'admin_cup_roundform', 'Falha ao criar jornada.')); return; }
      setSavedRound(res.data);
      onSaved?.(res.data);
      return;
    }
    const res = await updateRound(savedRound.id, buildNonDatePatch());
    setSaving(false);
    if (!res.ok) { setSaveError(reportServerError(res.error, 'admin_cup_roundform', 'Falha ao guardar jornada.')); return; }
    setSavedRound(res.data);
    onSaved?.(res.data);
  };

  const dateChanged = savedRound && (
    toDateInput(savedRound.date) !== form.date || (savedRound.date_status || 'provavel') !== form.date_status
  );

  const handlePreview = async () => {
    const patch = {};
    if (toDateInput(savedRound.date) !== form.date) patch.date = form.date || null;
    if ((savedRound.date_status || 'provavel') !== form.date_status) patch.date_status = form.date_status;
    if (Object.keys(patch).length === 0) return;
    setPreviewing(true);
    setPreviewError(null);
    const res = await previewRoundChange(savedRound.id, patch);
    setPreviewing(false);
    if (!res.ok) { setPreviewError(reportServerError(res.error, 'admin_cup_roundform', 'Falha ao calcular o impacto.')); return; }
    setPreview({ patch, bands: res.data });
  };

  const handleConfirmDateChange = async () => {
    if (!preview) return;
    setConfirming(true);
    const res = await confirmRoundChange(savedRound.id, preview.patch);
    setConfirming(false);
    if (!res.ok) { setPreviewError(reportServerError(res.error, 'admin_cup_roundform', 'Falha ao guardar.')); return; }
    setSavedRound(res.data);
    setPreview(null);
    onSaved?.(res.data);
  };

  // 1.º passo do "Apagar": o impacto, em bandas, antes de qualquer escrita.
  const handleAskDelete = async () => {
    setDeleteError(null);
    setDeletePreviewing(true);
    const res = await previewRoundChange(savedRound.id, { date_status: 'cancelada' });
    setDeletePreviewing(false);
    if (!res.ok) { setDeleteError(reportServerError(res.error, 'admin_cup_roundform', 'Falha ao calcular o impacto.')); return; }
    setDeletePreview(res.data || {});
  };

  // "Cancelar em vez de apagar": o caminho normal da data (pré-visualização
  // → "Confirmar e gravar"), com as mesmas bandas que acabaram de ser vistas.
  const handleCancelInstead = () => {
    setField('date_status', 'cancelada');
    setPreviewError(null);
    setPreview({ patch: { date_status: 'cancelada' }, bands: deletePreview });
    setDeletePreview(null);
  };

  const handleDelete = async () => {
    setDeleting(true);
    setDeleteError(null);
    const res = await deleteRound(savedRound.id);
    setDeleting(false);
    if (!res.ok) { setDeletePreview(null); setDeleteError(reportServerError(res.error, 'admin_cup_roundform', 'Falha ao apagar jornada.')); return; }
    setDeletePreview(null);
    onDeleted?.(savedRound.id);
    onClose?.();
  };

  return (
    <PremiumModal
      isOpen
      onClose={onClose}
      title={isNew && !savedRound ? 'Nova jornada' : `Jornada ${form.round_no || ''} · ${form.name || savedRound?.name || ''}`}
      subtitle={readOnly ? 'Edição encerrada, só consulta' : undefined}
      icon={CalendarClock}
      theme="race"
      variant="dialog"
      maxWidth="max-w-lg"
    >
      <div className="v2-fol">
        <div className="v2-adm-grid2">
          <label className="v2-adm-field">
            <span className="v2-adm-label">N.º da jornada</span>
            <input aria-label="Número da jornada" className="v2-adm-input" type="number" min="1" value={form.round_no}
              onChange={(e) => setField('round_no', e.target.value)} disabled={readOnly} />
          </label>
          <label className="v2-adm-field">
            <span className="v2-adm-label">Nome</span>
            <input aria-label="Nome da jornada" className="v2-adm-input" value={form.name}
              onChange={(e) => setField('name', e.target.value)} disabled={readOnly} placeholder="Ex.: Padroeira" />
          </label>
        </div>

        <div className="v2-adm-field">
          <span className="v2-adm-label">Série (identificador estável entre edições)</span>
          {addingSeries ? (
            <div className="v2-adm-inline">
              <input aria-label="Nome da nova série" className="v2-adm-input" value={newSeriesName}
                onChange={(e) => setNewSeriesName(e.target.value)} placeholder="Ex.: Corrida CCD" />
              <button type="button" onClick={handleAddSeries} className="v2-adm-btn is-primary">Criar série</button>
              <button type="button" onClick={() => setAddingSeries(false)} className="v2-adm-btn">Cancelar</button>
            </div>
          ) : (
            <div className="v2-adm-inline">
              <select aria-label="Série" className="v2-adm-input" value={form.series_id} onChange={(e) => setField('series_id', e.target.value)} disabled={readOnly}>
                <option value="">Sem série</option>
                {series.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              {!readOnly && (
                <button type="button" onClick={() => setAddingSeries(true)} className="v2-adm-btn">
                  <Plus size={16} aria-hidden="true" /> Nova série
                </button>
              )}
            </div>
          )}
        </div>

        {/* Data e estado da data: gravam-se só via "Confirmar jornada" (abaixo), nunca no Guardar. */}
        <div className="v2-adm-stack is-tight v2-adm-sep">
          <div className="v2-adm-grid2">
            <label className="v2-adm-field">
              <span className="v2-adm-label">Data</span>
              <input aria-label="Data da jornada" className="v2-adm-input" type="date" value={form.date}
                onChange={(e) => setField('date', e.target.value)} disabled={readOnly} />
            </label>
            <label className="v2-adm-field">
              <span className="v2-adm-label">Estado da data</span>
              <select aria-label="Estado da data" className="v2-adm-input" value={form.date_status}
                onChange={(e) => setField('date_status', e.target.value)} disabled={readOnly}>
                {DATE_STATUS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
          </div>
          {savedRound && !readOnly && (
            <>
              <p className="v2-fol-note">
                Uma jornada «provável» nunca gera provas para os inscritos; só «confirmada» com data o faz.
                Mudar aqui exige sempre ver o impacto primeiro.
              </p>
              <div>
                <button type="button" className="v2-adm-btn is-primary" onClick={handlePreview} disabled={!dateChanged || previewing}>
                  {previewing ? <span className="v2-adm-spin is-current" aria-hidden="true" /> : <ShieldCheck size={16} aria-hidden="true" />}
                  {previewing ? 'A calcular o impacto…' : 'Confirmar jornada'}
                </button>
              </div>
              {previewError && <p className="v2-adm-err" role="alert">{previewError}</p>}
            </>
          )}
          {!savedRound && (
            <p className="v2-fol-note">Uma jornada nova ainda não tem inscritos. Guarda-se com o resto do formulário.</p>
          )}
        </div>

        <div className="v2-adm-stack v2-adm-sep">
          <label className="v2-adm-field">
            <span className="v2-adm-label">Local</span>
            <input aria-label="Local" className="v2-adm-input" value={form.location} onChange={(e) => setField('location', e.target.value)} disabled={readOnly} />
          </label>

          <div className="v2-adm-grid2">
            <label className="v2-adm-field">
              <span className="v2-adm-label">Terreno</span>
              <select aria-label="Terreno" className="v2-adm-input" value={form.terrain} onChange={(e) => setField('terrain', e.target.value)} disabled={readOnly}>
                {TERRAIN.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
            <label className="v2-adm-field">
              <span className="v2-adm-label">Prazo de inscrição</span>
              <input aria-label="Prazo de inscrição" className="v2-adm-input" type="datetime-local" value={form.entry_deadline_at}
                onChange={(e) => setField('entry_deadline_at', e.target.value)} disabled={readOnly} />
            </label>
          </div>

          <div className="v2-adm-field">
            <span className="v2-adm-label">Link dos resultados individuais</span>
            <input
              aria-label="Link dos resultados individuais"
              className="v2-adm-input"
              value={form.results_url}
              onChange={(e) => { setField('results_url', e.target.value); if (resultsUrlError) setResultsUrlError(null); }}
              onBlur={checkResultsUrl}
              disabled={readOnly}
              placeholder={exemploJornada ? `Ex.: ${exemploJornada}` : 'https://…'}
              aria-invalid={resultsUrlError ? true : undefined}
              aria-describedby={resultsUrlError ? 'round-results-url-erro' : undefined}
            />
            {resultsUrlError && (
              <p id="round-results-url-erro" role="alert" className="v2-adm-err">{resultsUrlError}</p>
            )}
          </div>
          <div className="v2-adm-field">
            <span className="v2-adm-label">Link dos resultados por equipas</span>
            <input aria-label="Link dos resultados por equipas" className="v2-adm-input" value={form.team_results_url} onChange={(e) => setField('team_results_url', e.target.value)} disabled={readOnly} placeholder="https://…" />
          </div>
        </div>

        {saveError && <p className="v2-adm-err" role="alert">{saveError}</p>}

        {!readOnly && (
          <div className="v2-adm-actions">
            {savedRound && (
              <button type="button" className="v2-fol-btn is-danger-quiet" onClick={handleAskDelete} disabled={deleting || deletePreviewing}>
                <Trash2 size={16} aria-hidden="true" />
                {deletePreviewing ? 'A calcular o impacto…' : deleting ? 'A apagar…' : 'Apagar jornada'}
              </button>
            )}
            <button type="button" className="v2-fol-btn is-grow" onClick={handleSave} disabled={saving}>
              {saving ? 'A guardar…' : (isNew && !savedRound ? 'Criar jornada' : 'Guardar')}
            </button>
          </div>
        )}
        {deleteError && <p className="v2-adm-err" role="alert">{deleteError}</p>}

        {savedRound && (
          <div className="v2-adm-sep">
            <CoursesEditor
              roundId={savedRound.id}
              courses={courses || []}
              onChange={onCoursesChanged}
              readOnly={readOnly}
            />
          </div>
        )}
      </div>

      {deletePreview && (
        <PremiumModal
          isOpen={!!deletePreview}
          onClose={() => !deleting && setDeletePreview(null)}
          title="Apagar a jornada?"
          subtitle={`${BAND_LABEL.atletas_vou}: ${deletePreview.atletas_vou ?? '0'}`}
          icon={Trash2}
          theme="warning"
          variant="dialog"
          maxWidth="max-w-sm"
        >
          <div className="v2-fol" data-testid="round-delete-preview">
            <div className="v2-adm-figs is-2">
              {['provas_apagadas', 'planos_ajustados'].map((k) => (
                <div key={k} className="v2-adm-fig">
                  <b className="v2-num">{deletePreview[k] ?? '0'}</b>
                  <span>{BAND_LABEL[k]}</span>
                </div>
              ))}
            </div>
            <p className="v2-fol-p">
              Apagar tira a jornada do calendário de todos: as provas de quem disse «Vou» saem (as que o atleta já
              tinha voltam ao que eram) e os planos aceites ficam sem essa prova. Se a jornada não se realiza,
              marca-a como cancelada: o efeito nas provas é o mesmo e ela fica no histórico da edição.
            </p>
            <div className="v2-fol-actions">
              {savedRound?.date_status !== 'cancelada' && (
                <button type="button" className="v2-fol-btn" onClick={handleCancelInstead} disabled={deleting}>
                  Marcar como cancelada
                </button>
              )}
              <div className="v2-adm-actions is-fill">
                <button type="button" className="v2-fol-btn is-quiet" onClick={() => setDeletePreview(null)} disabled={deleting}>
                  Voltar
                </button>
                <button type="button" className="v2-fol-btn is-danger-quiet" onClick={handleDelete} disabled={deleting}>
                  {deleting ? 'A apagar…' : 'Apagar a jornada mesmo assim'}
                </button>
              </div>
            </div>
          </div>
        </PremiumModal>
      )}

      {preview && (
        <PremiumModal
          isOpen={!!preview}
          onClose={() => !confirming && setPreview(null)}
          title="Impacto da mudança"
          subtitle={`${BAND_LABEL.atletas_vou}: ${preview.bands?.atletas_vou ?? '0'}`}
          icon={ShieldCheck}
          theme="warning"
          variant="dialog"
          maxWidth="max-w-sm"
        >
          <div className="v2-fol">
            <div className="v2-adm-figs is-2">
              {Object.entries(preview.bands || {}).map(([k, v]) => (
                <div key={k} className="v2-adm-fig">
                  <b className="v2-num">{v}</b>
                  <span>{BAND_LABEL[k] || k}</span>
                </div>
              ))}
            </div>
            {previewError && <p className="v2-adm-err" role="alert">{previewError}</p>}
            <div className="v2-adm-actions is-fill">
              <button type="button" className="v2-fol-btn is-quiet" onClick={() => setPreview(null)} disabled={confirming}>
                Cancelar
              </button>
              <button type="button" className="v2-fol-btn" onClick={handleConfirmDateChange} disabled={confirming}>
                {confirming ? 'A guardar…' : 'Confirmar e guardar'}
              </button>
            </div>
          </div>
        </PremiumModal>
      )}
    </PremiumModal>
  );
}
