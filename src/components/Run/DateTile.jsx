import React from 'react';
import { format, parseISO } from 'date-fns';
import { pt } from 'date-fns/locale';
import '../../styles/v2-trofeu.css';

/* O azulejo da data das listas de provas ("24 / JAN"). Vivia dentro de
   RaceListCard.jsx; saiu para aqui na Fase 3 do Troféu (2026-09-27) para o
   bloco do Troféu (CupListBlock.jsx) o usar sem um import circular com a
   lista (o RaceListCard já saiu da app).
   Em v2 desde o lote 3 (2026-12-07): .v2-cup-tile (v2-trofeu.css), o dia em
   Barlow e o mês em frase ("24 / jan"), o fundo por token (o branco a 6%
   desaparecia no tema Claro). */

function dayNumber(dateIso) {
  try { return format(parseISO(dateIso), 'd'); } catch { return ''; }
}

function monthShort(dateIso) {
  try { return format(parseISO(dateIso), 'MMM', { locale: pt }).replace('.', ''); } catch { return ''; }
}

export function DateTile({ date, muted }) {
  return (
    <span aria-hidden="true" className={`v2-cup-tile${muted ? ' is-muted' : ''}`}>
      <span className="v2-cup-tile-d">{dayNumber(date)}</span>
      <span className="v2-cup-tile-m">{monthShort(date)}</span>
    </span>
  );
}

export default DateTile;
