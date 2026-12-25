import { useCallback, useState } from 'react';
import { isQuotaError } from './saveFailure';

/**
 * O limite (429) que bateu fora da análise: num registo à mão, numa edição ou na leitura dos prints
 * (revisão do bloco B, dados e registos, 1). Sem isto o aviso de saída só via a quota da análise e
 * oferecia «Guardar e sair», que voltava a falhar, em vez de «Sair e guardar o rascunho».
 *
 *   hit    false, ou o limite batido: 'day' | 'hour' | true (sem o campo)
 *   note   numa falha: guarda-o se for a quota (outra falha não o apaga)
 *   clear  num êxito
 */
export default function useQuotaHit() {
  const [hit, setHit] = useState(false);
  const note = useCallback((err) => { if (isQuotaError(err)) setHit(err.quotaScope || true); }, []);
  const clear = useCallback(() => setHit(false), []);
  return { hit, note, clear };
}

/** A quota para o aviso de saída: a da análise (sem a recusa 'final', que não é limite) ou a de fora dela. */
export const leaveQuota = (analysisQuota, hit) => hit || (analysisQuota && analysisQuota !== 'final' ? analysisQuota : false);
