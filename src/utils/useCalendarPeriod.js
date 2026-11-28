import { useMemo, useCallback } from 'react';
import { useLayoutEffect } from 'react';
import { usePeriodStore, selectTabPeriod, DEFAULT_KINDS, SHARED_TABS } from '../store/periodStore';
import { useDesignV2 } from './designV2';

const KIND_WORD = { dia: 'dia', semana: 'semana', mes: 'mês', trimestre: 'trimestre', ano: 'ano' };
const SHOWN = { dia: 'o dia', semana: 'a semana', mes: 'o mês', trimestre: 'o trimestre', ano: 'o ano' };
const TAB_NAME = { corrida: 'A Corrida', ginasio: 'O Ginásio', nutricao: 'A Nutrição', corpo: 'O Corpo', hub: 'O Geral' };
/** A nota de um separador que mostra outro tipo que não o partilhado (Design v2). */
export function substitutedNote(tab, sharedKind, shownKind) {
  return `${TAB_NAME[tab] || 'Este separador'} não tem a vista por ${KIND_WORD[sharedKind] || sharedKind}: mostro ${SHOWN[shownKind] || shownKind} que a contém.`;
}
import { useTodayISO } from './useTodayISO';
import {
  calendarPeriod,
  previousPeriod,
  periodLabel,
  periodEarlyState,
} from '@formulas/calendarPeriod.ts';

/**
 * Período de calendário de um separador (2026-10-04): junta o store pequeno,
 * o "hoje" reativo e o motor partilhado com a Carol.
 * `opts` (opcional) { daysWithData, dataStartISO, minClosed } alimenta o rótulo e o estado "cedo".
 */
export function useCalendarPeriod(tab, opts = {}) {
  const sel = useMemo(() => selectTabPeriod(tab), [tab]);
  const { kind, offset } = usePeriodStore(sel);
  /* Design v2 (2.ª crítica): o período é partilhado entre os separadores (periodStore). À primeira
     vez, todos passam ao partilhado; um separador sem o tipo partilhado mostra o mais próximo e diz. */
  const v2 = useDesignV2();
  const shared = usePeriodStore((s) => s.shared);
  const sharedTab = v2 && SHARED_TABS.includes(tab);
  useLayoutEffect(() => {
    if (sharedTab) usePeriodStore.getState().ensureShared();
  }, [sharedTab]);
  const note = sharedTab && shared && shared.kind !== kind ? substitutedNote(tab, shared.kind, kind) : null;
  const today = useTodayISO();
  const setKindRaw = usePeriodStore((s) => s.setKind);
  const shift = usePeriodStore((s) => s.shift);
  const setPeriodRaw = usePeriodStore((s) => s.setPeriod);

  const { daysWithData, dataStartISO, minClosed } = opts;
  const period = useMemo(() => calendarPeriod(kind, today, offset), [kind, today, offset]);
  const previous = useMemo(() => previousPeriod(period, today), [period, today]);
  const label = useMemo(
    () => periodLabel(period, today, { daysWithData, dataStartISO }),
    [period, today, daysWithData, dataStartISO],
  );
  const earlyState = useMemo(
    () => periodEarlyState(period, today, minClosed),
    [period, today, minClosed],
  );

  const setKind = useCallback((k) => setKindRaw(tab, k), [setKindRaw, tab]);
  const prev = useCallback(() => shift(tab, -1), [shift, tab]);
  const next = useCallback(() => shift(tab, 1), [shift, tab]);
  // Ir para um período passado de outro tipo ("Ver setembro" a partir da semana passada, 2026-10-05).
  const setPeriod = useCallback((k, o) => setPeriodRaw(tab, k, o), [setPeriodRaw, tab]);

  return { kind: kind || DEFAULT_KINDS[tab], offset, period, previous, label, earlyState, canGoNext: offset < 0, setKind, setPeriod, prev, next, note };
}

export default useCalendarPeriod;
