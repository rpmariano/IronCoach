import React, { useEffect, useState, useCallback } from 'react';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import { listTeams, createTeam, updateTeam, deleteTeam } from '../../../utils/cupAdmin';
import '../../../styles/v2-admin.css';
import { reportServerError } from '../../../utils/serverError';

/* Clubes de uma edição (specs/trofeu.md §6.3: nome, nome curto, kind,
   eligible_final), 2026-09-26. O clube fica na inscrição, não no perfil
   (§4.2) — o admin só gere o catálogo de clubes desta edição, nunca vê
   inscrições (RLS "own rows", sem "admin read all", §3.2). */

const KIND_LABEL = { clube: 'Clube', individual: 'Individual' };

function EligibleBadge({ value }) {
  if (value === true) return <span className="v2-adm-tag is-ok">Elegível</span>;
  if (value === false) return <span className="v2-adm-tag is-danger">Não elegível</span>;
  return <span className="v2-adm-tag is-warn">Por confirmar</span>;
}

function emptyForm() {
  return { name: '', short_name: '', kind: 'clube', eligible_final: '' };
}

function eligibleFromForm(v) {
  if (v === 'true') return true;
  if (v === 'false') return false;
  return null;
}

export default function TeamsPanel({ edition, readOnly }) {
  const [teams, setTeams] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [editingId, setEditingId] = useState(null); // team id | 'new' | null
  const [form, setForm] = useState(emptyForm());
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [deleteError, setDeleteError] = useState({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await listTeams(edition.id);
    if (!res.ok) { setError(reportServerError(res.error, 'admin_cup_teamspanel', 'Falha ao carregar clubes.')); setLoading(false); return; }
    setTeams(res.data);
    setLoading(false);
  }, [edition.id]);

  useEffect(() => { load(); }, [load]);

  const startEdit = (team) => {
    setEditingId(team.id);
    setForm({
      name: team.name || '',
      short_name: team.short_name || '',
      kind: team.kind || 'clube',
      eligible_final: team.eligible_final === true ? 'true' : team.eligible_final === false ? 'false' : '',
    });
    setSaveError(null);
  };

  const startNew = () => {
    setEditingId('new');
    setForm(emptyForm());
    setSaveError(null);
  };

  const cancelEdit = () => { setEditingId(null); setSaveError(null); };

  const handleSave = async () => {
    if (!form.name.trim()) { setSaveError('O nome é obrigatório.'); return; }
    setSaving(true);
    setSaveError(null);
    const patch = {
      name: form.name.trim(),
      short_name: form.short_name.trim() || null,
      kind: form.kind,
      eligible_final: eligibleFromForm(form.eligible_final),
    };
    const res = editingId === 'new' ? await createTeam(edition.id, patch) : await updateTeam(editingId, patch);
    setSaving(false);
    if (!res.ok) { setSaveError(reportServerError(res.error, 'admin_cup_teamspanel', 'Falha ao guardar clube.')); return; }
    setEditingId(null);
    load();
  };

  const handleDelete = async (team) => {
    setDeletingId(team.id);
    setDeleteError((e) => ({ ...e, [team.id]: null }));
    const res = await deleteTeam(team.id);
    setDeletingId(null);
    if (!res.ok) { setDeleteError((e) => ({ ...e, [team.id]: reportServerError(res.error, 'admin_cup_teamspanel', res.error?.code === '23503' ? 'Não dá para apagar este clube: tem inscrições ou resultados ligados.' : 'Falha ao apagar.') })); return; }
    load();
  };

  if (loading) return <p className="v2-adm-loading" role="status"><span className="v2-adm-spin" aria-hidden="true" /> A carregar os clubes…</p>;
  if (error) return <p className="v2-adm-err v2-adm-center" role="alert">{error}</p>;

  return (
    <div className="v2-adm-stack">
      {!readOnly && editingId !== 'new' && (
        <button type="button" onClick={startNew} className="v2-adm-btn is-add">
          <Plus size={16} aria-hidden="true" /> Novo clube
        </button>
      )}

      {editingId === 'new' && (
        <TeamFormCard form={form} setForm={setForm} onSave={handleSave} onCancel={cancelEdit} saving={saving} error={saveError} title="Novo clube" />
      )}

      {teams.length === 0 && editingId !== 'new' && (
        <p className="v2-adm-empty">Sem clubes no catálogo desta edição.</p>
      )}

      {teams.length > 0 && (
        <ul className="v2-adm-list" aria-label="Clubes">
          {teams.map((t) => (
            <li key={t.id}>
              {editingId === t.id ? (
                <TeamFormCard form={form} setForm={setForm} onSave={handleSave} onCancel={cancelEdit} saving={saving} error={saveError} title="Editar clube" flat />
              ) : (
                <>
                  <div className="v2-adm-row">
                    <div className="v2-adm-grow">
                      <p className="v2-adm-t">
                        {t.name}
                        {t.short_name && <small> ({t.short_name})</small>}
                      </p>
                      <p className="v2-adm-m">{KIND_LABEL[t.kind] || t.kind}</p>
                    </div>
                    <EligibleBadge value={t.eligible_final} />
                  </div>
                  {deleteError[t.id] && <p className="v2-adm-err" role="alert">{deleteError[t.id]}</p>}
                  {!readOnly && (
                    <div className="v2-adm-actions is-end">
                      <button type="button" onClick={() => startEdit(t)} className="v2-adm-btn">
                        <Pencil size={16} aria-hidden="true" /> Editar
                      </button>
                      <button type="button" onClick={() => handleDelete(t)} disabled={deletingId === t.id} className="v2-adm-btn is-danger" aria-label={`Apagar ${t.name}`}>
                        <Trash2 size={16} aria-hidden="true" /> Apagar
                      </button>
                    </div>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function TeamFormCard({ form, setForm, onSave, onCancel, saving, error, title, flat = false }) {
  const setField = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const body = (
    <>
      <h3 className="v2-sec-h">{title}</h3>
      <div className="v2-adm-grid2">
        <input aria-label="Nome do clube" className="v2-adm-input" value={form.name} onChange={(e) => setField('name', e.target.value)} placeholder="Nome" />
        <input aria-label="Nome curto do clube" className="v2-adm-input" value={form.short_name} onChange={(e) => setField('short_name', e.target.value)} placeholder="Nome curto" />
      </div>
      <div className="v2-adm-grid2">
        <select aria-label="Tipo de clube" className="v2-adm-input" value={form.kind} onChange={(e) => setField('kind', e.target.value)}>
          <option value="clube">Clube</option>
          <option value="individual">Individual</option>
        </select>
        <select aria-label="Elegibilidade para a final" className="v2-adm-input" value={form.eligible_final} onChange={(e) => setField('eligible_final', e.target.value)}>
          <option value="">Por confirmar</option>
          <option value="true">Elegível</option>
          <option value="false">Não elegível</option>
        </select>
      </div>
      {error && <p className="v2-adm-err" role="alert">{error}</p>}
      <div className="v2-adm-actions is-fill">
        <button type="button" onClick={onCancel} className="v2-adm-btn">Cancelar</button>
        <button type="button" onClick={onSave} disabled={saving} className="v2-adm-btn is-primary">
          {saving ? 'A guardar…' : 'Guardar'}
        </button>
      </div>
    </>
  );
  // Dentro da lista é uma linha da lista (sem caixa à volta); fora dela, a sua própria secção.
  return flat
    ? <div className="v2-adm-stack is-tight">{body}</div>
    : <section className="v2-adm-sec">{body}</section>;
}
