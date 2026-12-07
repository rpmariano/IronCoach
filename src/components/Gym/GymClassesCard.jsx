import React from 'react';
import { Users } from 'lucide-react';
import MetricInfo from '../BI/MetricInfo';
import { plural } from '../BI/period';
import { MIN_CLASSES_FOR_RPE } from '../../store/evolution/views/gym';
import '../../styles/v2-evo-ginasio.css';

/**
 * Aulas & Modalidades (Ginásio da Evolução, 2026-10-04). A contagem de aulas
 * vive UMA vez, na linha do resumo do período (com "/semana"); aqui só o que
 * ela não diz: o tempo e o esforço, cada um com o seu denominador (R3):
 *  - G7: "Tempo total" é «Sem dados» quando nenhuma aula tem duração (a duração é
 *    opcional) e "em N de M aulas" quando só algumas têm — nunca "0 min";
 *  - G6: o RPE por modalidade (antes lia campos que não existem);
 *  - R6: "RPE 7,5 · média de N de M aulas" só a partir de 3 aulas com RPE —
 *    uma média de 1–2 aulas não é um nível de esforço.
 *
 * Design v2 (v2-evo-ginasio.css): uma secção plana (o painel, raio 8), o tempo e o esforço como
 * dois números grandes (.v2-num) e as modalidades em linhas separadas pela régua, sem caixas dentro.
 */

// O valor em falta diz-se em texto (sem travessões na UI do v2).
export const NO_DATA = 'Sem dados';

export function formatDurationMinutes(seconds) {
  // Sem duração não é "0 min" (G7, 2026-10-04): é dado em falta. Em texto, sem travessão (v2).
  if (!seconds) return NO_DATA;
  const mins = Math.round(seconds / 60);
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  return `${mins} min`;
}

/* G7: o total só soma as aulas que têm duração. Nenhuma → «Sem dados»; só parte → o
   total com a nota "em N de M aulas", para não se ler como o tempo todo. */
export function classTimeSummary(totalSeconds, withDuration, totalClasses) {
  if (!(withDuration > 0)) return { value: NO_DATA, note: null };
  return {
    value: formatDurationMinutes(totalSeconds),
    note: withDuration < totalClasses ? `em ${withDuration} de ${totalClasses} aulas` : null,
  };
}

/** RPE médio com denominador; só a partir de MIN_CLASSES_FOR_RPE aulas com RPE. */
export function classRpeSummary(avgRpe, rpeCount, totalClasses) {
  if (avgRpe && rpeCount >= MIN_CLASSES_FOR_RPE) {
    return { value: `${String(avgRpe).replace('.', ',')} / 10`, note: `média de ${rpeCount} de ${totalClasses} aulas` };
  }
  if (rpeCount > 0) {
    return { value: NO_DATA, note: `só ${rpeCount} ${plural(rpeCount, 'aula com RPE', 'aulas com RPE')}, poucas para média` };
  }
  return { value: NO_DATA, note: 'sem RPE registado' };
}

export default function GymClassesCard({ classes }) {
  const total = classes?.totalClasses || 0;
  const time = classTimeSummary(classes?.totalClassSeconds, classes?.classesWithDuration, total);
  const rpe = classRpeSummary(classes?.avgRpe, classes?.rpeCount || 0, total);

  return (
    <section className="v2-evo-gym-sec" data-testid="aulas" aria-label="Aulas e modalidades">
      <div className="v2-evo-gym-head">
        <h2 className="v2-evo-gym-t">
          <Users size={16} style={{ color: 'var(--gym)' }} aria-hidden="true" />
          Aulas e modalidades
        </h2>
        <MetricInfo text="Registo das tuas aulas de grupo e modalidades (HIIT, Cycling, Pilates, CrossFit, etc.): o tempo investido e o esforço percebido (RPE), cada um com o número de aulas em que se baseia. O RPE só aparece a partir de 3 aulas com RPE." />
      </div>

      {total > 0 ? (
        <>
          <div className="v2-evo-gym-pair">
            <div>
              <b className="v2-num">{time.value}</b>
              <span>Tempo total</span>
              {time.note && <small>{time.note}</small>}
            </div>
            <div>
              <b className="v2-num">{rpe.value}</b>
              <span>Esforço médio (RPE)</span>
              <small>{rpe.note}</small>
            </div>
          </div>

          <ul className="v2-evo-gym-list">
            {classes.classList.map((c) => {
              const n = classes.rpeCountByName?.[c.name] || 0;
              const withDur = classes.durationCountByName?.[c.name] ?? c.count;
              // G6: avgRpe vem já formatado ("7.5"); só se mostra com 3+ aulas com RPE.
              const avg = c.avgRpe && n >= MIN_CLASSES_FOR_RPE ? String(c.avgRpe).replace('.', ',') : null;
              return (
                <li key={c.name} className="v2-evo-gym-row">
                  <div className="min-w-0">
                    <p className="v2-evo-gym-name">{c.name}</p>
                    <p className="v2-evo-gym-meta">
                      {c.count} {plural(c.count, 'aula', 'aulas')}
                      {c.totalSeconds > 0 ? ` · ${formatDurationMinutes(c.totalSeconds)}` : ''}
                      {/* G7 por modalidade: o tempo só soma as aulas com duração. */}
                      {c.totalSeconds > 0 && withDur < c.count ? ` (em ${withDur} de ${c.count})` : ''}
                    </p>
                  </div>
                  {avg && (
                    <div className="v2-evo-gym-end">
                      <b className="v2-num">RPE {avg}</b>
                      <span>{n} de {c.count}</span>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <p className="v2-evo-gym-note">
          Sem aulas registadas neste período. Ao registares aulas (HIIT, Cycling, Pilates, etc.), verás aqui o tempo e o esforço.
        </p>
      )}
    </section>
  );
}
