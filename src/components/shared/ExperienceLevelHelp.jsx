import React, { useState } from 'react';
import { HelpCircle } from 'lucide-react';
import { EXPERIENCE_LEVELS, EXPERIENCE_TIEBREAK_HINT, experienceLevelLabel } from '../../utils/experience';
import { elevationRatioLabel, formatHoursMinutes } from '../../utils/run';
import { categorizeDistance, categorizeElevationRatio, MIN_PREP_WEEKS, MIN_VOLUME_KM } from '@formulas/vocabulary.ts';
import { TIME_ON_FEET_FLOORS_PCT, ELEVATION_FLOORS_PCT } from '@formulas/raceLevelTriage.ts';
import PremiumModal from './PremiumModal';
import '../../styles/v2-folhas.css';

const LEVEL_KEYS = ['iniciante', 'basico', 'medio', 'avancado'];

const DISTANCE_CATEGORY_LABELS = {
  '5k': '5 km', '10k': '10 km', meia: 'Meia maratona', maratona: 'Maratona', ultra: 'Ultra',
};

// Trail sem números da prova: a banda dita por palavras. Os limites são os
// de TIME_ON_FEET_FLOORS_PCT / ELEVATION_FLOORS_PCT, arredondados à fração
// que se entende de cabeça.
const TIME_WORDS = {
  iniciante: 'um pouco menos do que a prova',
  basico: 'mais ou menos o tempo da prova',
  medio: 'um pouco mais do que a prova',
  avancado: 'quase uma vez e meia a prova, ou mais',
};
const CLIMB_WORDS = {
  iniciante: 'entre ⅓ e metade da subida da prova',
  basico: 'mais de metade da subida da prova',
  medio: 'quase toda a subida da prova',
  avancado: 'toda a subida da prova, ou mais',
};

const roundTo = (v, step) => Math.round(v / step) * step;

// Com números da prova: o intervalo do nível em horas / metros, a partir dos
// MESMOS pisos que classificam — nunca uma cópia que possa divergir.
function bandRange(floors, key, total, step, fmt) {
  const idx = LEVEL_KEYS.indexOf(key);
  const nextKey = LEVEL_KEYS[idx + 1];
  const lo = fmt(roundTo((total * floors[key]) / 100, step));
  if (!nextKey) return `${lo} ou mais`;
  return `${lo} a ${fmt(roundTo((total * floors[nextKey]) / 100, step))}`;
}

function timeCell(key, raceSeconds) {
  if (!raceSeconds) return TIME_WORDS[key];
  return bandRange(TIME_ON_FEET_FLOORS_PCT, key, raceSeconds, 300, formatHoursMinutes);
}

function climbCell(key, raceElevation) {
  if (!raceElevation) return CLIMB_WORDS[key];
  return bandRange(ELEVATION_FLOORS_PCT, key, raceElevation, 10, (m) => `${m} m`);
}

/* Ajuda para escolher o nível de corredor, partilhada pelos dois sítios onde
   o atleta o declara — Perfil (nível GERAL) e Agenda de Provas (nível PARA
   AQUELA prova). Os dois sítios perguntam coisas diferentes (ver
   src/coach-knowledge/08-nivel-por-prova-trail.md, Bloco 8): o geral é
   transversal (volume, anos de prática); o de prova depende da distância
   e, em trail, do desnível — por isso `context` muda a tabela mostrada,
   não só o texto.

   `context='geral'` (omissão): critérios transversais de EXPERIENCE_LEVELS,
   comportamento inalterado desde sempre — usado em Perfil.jsx.

   `context='prova'`: tabela por categoria, construída a partir das MESMAS
   tabelas que classificam (MIN_PREP_WEEKS/MIN_VOLUME_KM em estrada,
   TIME_ON_FEET_FLOORS_PCT/ELEVATION_FLOORS_PCT em trail) — nunca uma cópia
   que possa divergir. Em trail, em linguagem simples: horas e metros desta
   prova quando há `predictedSeconds`/D+, palavras quando não há. Precisa de `raceType` e `distanceKm`; `elevationGainM`
   só importa em trail. Ver RaceLevelSuggestion.jsx para a proposta MEDIDA
   a partir do histórico — este componente é só a tabela de referência.

   O componente embrulha o campo inteiro (etiqueta + select + descrição) em vez
   de se colar por baixo dele. A razão é de descoberta: o ícone tem de estar
   encostado à etiqueta, senão ninguém repara que a ajuda existe.

   Abre um Bottom Sheet. A escolha é comparativa ("onde é que eu encaixo?"),
   mostrando todos os níveis de uma vez.

   O Design v2 (lote 2, 2026-12-07): a etiqueta e a ajuda como os campos do v2, e a persiana plana
   (o painel, filetes em vez de cartões, a Carol com o filete ciano). `variant` já não muda nada
   (fica aceite: o Perfil ainda o passa). */
export default function ExperienceLevelHelp({
  label,
  // eslint-disable-next-line no-unused-vars
  variant = 'light',
  // id do campo que este componente embrulha — a etiqueta é visual mas tem
  // de ser também programática (auditoria a11y): quem usa passa o mesmo id
  // ao <select> que mete como children.
  fieldId,
  children,
  context = 'geral',
  raceType,
  distanceKm,
  elevationGainM,
  // Tempo previsto para a prova (predictRaceSeconds) — em trail, a tabela
  // mostra horas em vez de "x% do previsto". Sem ele, palavras.
  predictedSeconds,
}) {
  const [isOpen, setIsOpen] = useState(false);

  const isProva = context === 'prova';
  const isTrail = isProva && raceType === 'trail';
  const distCat = isProva ? categorizeDistance(distanceKm) : null;
  const elevCat = isTrail ? categorizeElevationRatio(distanceKm, elevationGainM) : null;
  const raceSeconds = isTrail && predictedSeconds > 0 ? predictedSeconds : null;
  const raceElevation = isTrail && elevationGainM > 0 ? Math.round(elevationGainM) : null;

  return (
    <div>
      <div className="v2-fol-labelrow">
        <label className="v2-fol-label" htmlFor={fieldId}>{label}</label>
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-expanded={isOpen}
          aria-label="O que significa cada nível?"
          title="O que significa cada nível?"
          className="v2-fol-help"
        >
          <HelpCircle size={18} aria-hidden="true" />
        </button>
      </div>

      {children}

      <PremiumModal
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title="Nível de corredor"
        subtitle="Onde é que eu encaixo?"
        icon={HelpCircle}
        theme="info"
        variant="bottom-sheet"
      >
        <div className="v2-fol" data-testid="experience-level-help">
          <div className="v2-fol-say">
            <i aria-hidden="true" />
            <p>{EXPERIENCE_TIEBREAK_HINT}</p>
          </div>

          {isProva ? (
            isTrail ? (
              <>
                {/* Linguagem simples (pedido de 2026-09-23): nada de "Tempo
                    em Pé", "D+" nem percentagens. Sempre que há dados, os
                    limites mostram-se em horas e metros para ESTA prova. */}
                <div>
                  <p className="v2-fol-p">
                    Em trail, o nível mede-se por quanto a tua semana de treino já se parece com esta prova:
                  </p>
                  <ul className="v2-fol-bullets">
                    <li>
                      <strong>Tempo a correr</strong>: as horas que corres numa
                      semana, comparadas com o que deves demorar na prova
                      {raceSeconds ? <> (cerca de <strong className="v2-fol-num">{formatHoursMinutes(raceSeconds)}</strong>)</> : null}.
                    </li>
                    <li>
                      <strong>Subida</strong>: os metros que sobes numa semana,
                      comparados com tudo o que a prova sobe
                      {raceElevation ? <> (<strong className="v2-fol-num">{raceElevation} m</strong>)</> : null}.
                    </li>
                  </ul>
                </div>
                {elevCat && (
                  <p className="v2-fol-p">
                    Terreno desta prova: <strong>{elevationRatioLabel(elevCat)}</strong>
                    {', '}cerca de {Math.round(elevationGainM / distanceKm)} m a subir por cada km.
                  </p>
                )}
                <div className="v2-fol-scroll">
                  <table className="v2-fol-table">
                    <thead>
                      <tr>
                        <th>Nível</th>
                        <th>Corres por semana</th>
                        <th>Sobes por semana</th>
                      </tr>
                    </thead>
                    <tbody>
                      {LEVEL_KEYS.map((lvl) => (
                        <tr key={lvl}>
                          <td>{experienceLevelLabel(lvl)}</td>
                          <td>{timeCell(lvl, raceSeconds)}</td>
                          <td>{climbCell(lvl, raceElevation)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="v2-fol-note">
                  Conta uma semana boa das tuas últimas quatro, não a melhor, para uma semana fora do normal
                  não enganar. Se o tempo te põe num nível e a subida noutro, fica o mais baixo: é o mais seguro.
                  Abaixo do Iniciante, esta prova ainda é cedo demais.
                </p>
              </>
            ) : distCat ? (
              <>
                <div className="v2-fol-scroll">
                  <table className="v2-fol-table">
                    <thead>
                      <tr>
                        <th>Nível</th>
                        <th>Prep. mínima</th>
                        <th>Volume semanal mín.</th>
                      </tr>
                    </thead>
                    <tbody>
                      {LEVEL_KEYS.map((lvl) => {
                        const weeks = MIN_PREP_WEEKS[lvl]?.[distCat];
                        const vol = MIN_VOLUME_KM[lvl]?.[distCat];
                        return (
                          <tr key={lvl}>
                            <td>{experienceLevelLabel(lvl)}</td>
                            <td>{weeks == null ? 'Desaconselhado' : `${weeks} semanas`}</td>
                            <td>{vol == null ? 'Não se aplica' : `${vol} km/semana`}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <p className="v2-fol-note">
                  Valores para {DISTANCE_CATEGORY_LABELS[distCat]}. Pré-requisitos cumulativos:
                  as duas colunas somam-se, não se substituem.
                </p>
              </>
            ) : (
              <p className="v2-fol-note">
                Escolhe a distância da prova para veres os valores de referência.
              </p>
            )
          ) : (
            <>
              <ul className="v2-fol-list">
                {EXPERIENCE_LEVELS.map((level) => (
                  <li key={level.key}>
                    <span className="v2-fol-t">{level.label}</span>
                    <ul className="v2-fol-bullets">
                      {level.criteria.map((c, i) => <li key={i}>{c}</li>)}
                    </ul>
                  </li>
                ))}
              </ul>

              <p className="v2-fol-note">
                Valores de referência para provas de 10 km a meia maratona. Com objetivo de maratona, o volume semanal sobe. A Carol ajusta.
              </p>
            </>
          )}
        </div>
      </PremiumModal>
    </div>
  );
}
