import { findRaceRun } from './run';
import { gpsMatchesOfficialDistance } from './raceOutcome';
import { hiddenRecords } from './hiddenRecords';

/* A corrida solta que é o resultado desta prova (decisão de 2026-12-26): uma `competicao` sem `race_id` no dia da
   prova, com a distância da prova (a regra de findScheduledRaceForCompetition, ao contrário). Uma edição já não liga
   provas sozinha; registar o resultado pelas Provas abre esta corrida, em vez de criar uma segunda. Só uma: com
   nenhuma ou mais do que uma, null (registo novo, como antes). Com outra prova sem corrida nesse dia a que ela também
   sirva, null: não se sabe de qual é, e guardar passava o resultado de uma para a outra. Uma corrida eliminada à espera do «Anular» não conta. */
export function looseRaceRun(race, runs, races = []) {
  if (!race?.id || findRaceRun(runs, race)) return null;
  const day = String(race.date || '').slice(0, 10);
  const candidates = (runs || []).filter((r) => r?.id && !r.race_id && r.kind === 'competicao'
    && String(r.date || '').slice(0, 10) === day
    && !hiddenRecords.has(`run:${r.id}`)
    && gpsMatchesOfficialDistance(r.distance_km, race.distance_km));
  if (candidates.length !== 1) return null;
  const otherRace = (races || []).some((e) => e?.id && e.id !== race.id && e.status !== 'cancelada'
    && String(e.date || '').slice(0, 10) === day
    && gpsMatchesOfficialDistance(candidates[0].distance_km, e.distance_km)
    && !findRaceRun(runs, e));
  return otherRace ? null : candidates[0];
}
