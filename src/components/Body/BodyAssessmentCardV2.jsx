import React, { useState } from 'react';
import { BODY_METRICS, BODY_METRIC_BY_KEY, fmtMetric, fmtMetricValue } from '../../utils/body';
import ConfirmDeleteModal from '../shared/ConfirmDeleteModal';
import CarolLineV2 from '../shared/CarolLineV2';
import CarolInterventionActions from '../shared/CarolInterventionActions';
import '../../styles/v2-card-body.css';

/* O cartão da avaliação corporal no Design v2 (direção C · Painel, 2026-11-25): uma linha plana
   com o ponto do Corpo, o título e a hora; o peso e a gordura em números grandes; a análise da
   Carol numa linha com «Ler mais»; as outras medidas e as observações atrás de «Ver tudo»; Editar
   e Eliminar discretos. O estado da eliminação e o diálogo de confirmação vêm do cartão de sempre
   (BodyAssessmentCard), que decide entre as duas variantes: o fluxo é o mesmo. */

const MAIN_KEYS = ['weight_kg', 'body_fat_pct'];

export default function BodyAssessmentCardV2({
  assessment,
  onEdit,
  defaultExpanded = false,
  hideActions = false,
  dateLabel,
  coachCommentary,
  showDeleteConfirm,
  onAskDelete,
  onCloseDelete,
  onConfirmDelete,
}) {
  const [carolOpen, setCarolOpen] = useState(defaultExpanded);
  const [detailsOpen, setDetailsOpen] = useState(defaultExpanded);
  const id = assessment.id ?? 'x';
  const carolId = `v2-card-body-carol-${id}`;
  const detailsId = `v2-card-body-details-${id}`;

  const mains = MAIN_KEYS
    .map((key) => ({ key, metric: BODY_METRIC_BY_KEY[key], val: assessment[key] }))
    .filter(({ val }) => val !== null && val !== undefined && val !== '' && Number.isFinite(Number(val)));

  const others = BODY_METRICS.filter((m) => !MAIN_KEYS.includes(m.key))
    .map((m) => ({ metric: m, val: assessment[m.key] }))
    .filter(({ val }) => val !== null && val !== undefined && val !== '');


  return (
    <article className="v2-panel v2-card-body v2-rec" data-testid="v2-card-body" data-record-id={`body:${assessment?.id}`}>
      <header className="v2-card-body-head">
        <span className="v2-card-body-type">
          <i className="v2-dot" style={{ background: 'var(--body)' }} aria-hidden="true" data-testid="v2-card-body-dot" />
          Corpo
        </span>
        <h4 className="v2-card-body-title">Avaliação corporal</h4>
        {dateLabel && <span className="v2-card-body-time" data-testid="v2-card-body-time">{dateLabel}</span>}
      </header>

      {mains.length > 0 ? (
        <div className="v2-card-body-nums" data-testid="v2-card-body-nums">
          {mains.map(({ key, metric, val }) => (
            <div key={key} className="v2-card-body-num" data-testid={`v2-card-body-num-${key}`}>
              <b className="v2-num">
                {fmtMetricValue(metric, val)}
                <small>{metric.unit}</small>
              </b>
              <span>{key === 'weight_kg' ? 'peso' : 'gordura corporal'}</span>
            </div>
          ))}
        </div>
      ) : (
        <p className="v2-card-body-empty">Sem peso nem gordura nesta avaliação.</p>
      )}

      {/* No «Ver tudo» a análise inteira passa para o topo dos detalhes (o Rui, 4 dez: «não aparece a
          análise da Carol» — ficava cortada aqui em cima e quem descia pelos detalhes não a via). */}
      {coachCommentary && !detailsOpen && (
        <CarolLineV2
          text={coachCommentary}
          id={carolId}
          open={carolOpen}
          onToggle={() => setCarolOpen((o) => !o)}
          testId="v2-card-body-carol"
          toggleTestId="v2-card-body-carol-toggle"
        />
      )}

      <div className="v2-card-body-actions v2-rec-actions" data-testid="v2-card-body-actions">
        <button
          type="button"
          className="v2-act is-acc"
          aria-expanded={detailsOpen}
          aria-controls={detailsOpen ? detailsId : undefined}
          data-testid="v2-card-body-details-toggle"
          onClick={() => setDetailsOpen((o) => !o)}
        >
          {detailsOpen ? 'Ver menos' : 'Ver tudo'}
        </button>
        {!hideActions && onEdit && (
          <button type="button" className="v2-act" onClick={() => onEdit(assessment.id)}>
            Editar
          </button>
        )}
        {!hideActions && (
          <button
            type="button"
            className="v2-act is-danger"
            onClick={onAskDelete}
            aria-label="Eliminar avaliação"
          >
            {/* «Eliminar» em todos os registos (19.ª crítica, consistência); o título do diálogo diz o quê. */}
            Eliminar
          </button>
        )}
      </div>

      {detailsOpen && (
        <div id={detailsId} className="v2-card-body-details" data-testid="v2-card-body-details">
          {coachCommentary && <CarolLineV2 text={coachCommentary} id={`${carolId}-inteira`} pinned testId="v2-card-body-carol-inteira" />}
          {others.length > 0 && (
            <ul className="v2-card-body-metrics">
              {others.map(({ metric, val }) => (
                <li key={metric.key} data-testid={`v2-card-body-metric-${metric.key}`}>
                  <span>{metric.label}</span>
                  <b className="v2-num">{fmtMetric(metric, val)}</b>
                </li>
              ))}
            </ul>
          )}
          <p className="v2-card-body-notes">
            <span className="v2-card-body-notes-l">Observações.</span> {assessment.notes || 'Sem observações.'}
          </p>
        </div>
      )}

      {!hideActions && <CarolInterventionActions record={assessment} type="body" />}

      <ConfirmDeleteModal
        confirmLabel="Eliminar avaliação"
        isOpen={showDeleteConfirm}
        onClose={onCloseDelete}
        onConfirm={onConfirmDelete}
        message="A avaliação sai do histórico. Podes anular logo a seguir."
      />
    </article>
  );
}
