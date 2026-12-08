import React, { useEffect, useState, useCallback } from 'react';
import { ChevronRight, ChevronLeft, Trophy, RefreshCcw } from 'lucide-react';
import { listCompetitions } from '../../../utils/cupAdmin';
import EditionDetail from './EditionDetail';
import '../../../styles/v2-components.css';
import '../../../styles/v2-admin.css';
import { reportServerError } from '../../../utils/serverError';

/* Separador "Competições" do Admin (specs/trofeu.md §6, Fase 1b), só
   is_admin — Admin.jsx já garante isto (bug_reviewer nunca chega aqui).
   2026-09-26.

   Lista competições → edições; escolher uma edição abre EditionDetail
   (jornadas, percursos, clubes, estado). Nada aqui mexe nos ecrãs do atleta
   nem na fatia `cup` do store: as ações vivem em utils/cupAdmin.js, à parte
   de cupSlice.js (que é do atleta, e está a ser mexido por outra sessão em
   paralelo). */

const STATUS_LABEL = { por_anunciar: 'Por anunciar', aberta: 'Aberta', encerrada: 'Encerrada' };
const STATUS_TONE = { por_anunciar: '', aberta: 'is-ok', encerrada: 'is-danger' };

export function StatusBadge({ status }) {
  return (
    <span className={`v2-adm-tag ${STATUS_TONE[status] ?? ''}`}>
      {STATUS_LABEL[status] || status}
    </span>
  );
}

export default function CompetitionsTab() {
  const [competitions, setCompetitions] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [unavailable, setUnavailable] = useState(false);
  const [selected, setSelected] = useState(null); // { edition, competition }

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setUnavailable(false);
    const res = await listCompetitions();
    if (!res.ok) {
      setUnavailable(!!res.unavailable);
      setError(res.unavailable ? null : (reportServerError(res.error, 'admin_cup_index', 'Falha ao carregar competições.')));
      setCompetitions([]);
    } else {
      setCompetitions(res.data);
    }
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  // Quando a edição selecionada muda de estado (publicar, fechar), refletir
  // na lista sem obrigar a sair do detalhe.
  const handleEditionChanged = (edition) => {
    setSelected((s) => (s ? { ...s, edition } : s));
    setCompetitions((cs) => (cs || []).map((c) => (
      c.id === edition.competition_id
        ? { ...c, editions: c.editions.map((e) => (e.id === edition.id ? edition : e)) }
        : c
    )));
  };

  if (loading) {
    return (
      <p className="v2-adm-loading" role="status">
        <span className="v2-adm-spin" aria-hidden="true" /> A carregar as competições…
      </p>
    );
  }

  if (unavailable) {
    return (
      <p className="v2-adm-empty">
        As competições por jornadas ainda não estão disponíveis: a migração da M1 não está aplicada nesta base de dados.
      </p>
    );
  }

  if (error) {
    return (
      <section className="v2-adm-sec v2-adm-center" role="alert">
        <p className="v2-adm-err">{error}</p>
        <div><button type="button" onClick={load} className="v2-adm-btn">Tentar novamente</button></div>
      </section>
    );
  }

  if (selected) {
    return (
      <div className="v2-adm-stack">
        <div>
          <button type="button" onClick={() => setSelected(null)} className="v2-adm-link">
            <ChevronLeft size={18} aria-hidden="true" /> Voltar às competições
          </button>
        </div>
        <EditionDetail
          edition={selected.edition}
          competition={selected.competition}
          onEditionChanged={handleEditionChanged}
        />
      </div>
    );
  }

  return (
    <div className="v2-adm-stack">
      <div className="v2-adm-head">
        <h2 className="v2-adm-label-out">Competições</h2>
        <button type="button" onClick={load} className="v2-adm-link">
          <RefreshCcw size={14} aria-hidden="true" /> Atualizar
        </button>
      </div>

      {competitions.length === 0 && (
        <p className="v2-adm-empty">Nenhuma competição no catálogo.</p>
      )}

      {competitions.map((c) => (
        <section key={c.id} className="v2-adm-sec" aria-labelledby={`cup-comp-${c.id}`}>
          <h3 id={`cup-comp-${c.id}`} className="v2-sec-h">
            <Trophy size={16} aria-hidden="true" /> {c.name}
          </h3>
          {(c.editions || []).length === 0 ? (
            <p className="v2-adm-small">Sem edições ainda.</p>
          ) : (
            <ul className="v2-adm-rows">
              {(c.editions || []).map((e) => (
                <li key={e.id}>
                  <button type="button" onClick={() => setSelected({ edition: e, competition: c })} className="v2-row v2-adm-rowbtn">
                    <span className="v2-adm-grow">
                      <span className="v2-adm-t">{c.short_name} · {e.edition_no}.ª edição</span>
                      <span className="v2-adm-m">{e.season_label}</span>
                    </span>
                    <StatusBadge status={e.status} />
                    <ChevronRight size={18} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}
