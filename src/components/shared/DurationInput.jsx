import React from 'react';
import { FieldInput } from './registration/Field';
import { parseDurationInput, formatDurationInput } from '../../utils/gymSets';

/* Campo de tempo h:mm:ss com máscara (pedido 2026-09-13): no telemóvel o
   teclado numérico não tem ":" — o atleta só conseguia escrever "51,28" ou
   "51.28", que o parser lia como 51,28 minutos. Escreve-se só com dígitos, à
   maneira de um cronómetro, da direita para a esquerda: "5" → 0:05, "51" →
   0:51, "5128" → 51:28, "15128" → 1:51:28. Os ":" nascem sozinhos, e um
   valor colado com ":", "," ou "." (do rascunho, do servidor, da área de
   transferência) é lido pelos seus dígitos.

   O `onChange` recebe SEMPRE a string já formatada (m:ss ou h:mm:ss), que é
   o que `parseDurationToSeconds` já sabia ler — nada muda a jusante. */

const MAX_DIGITS = 7; // hhh:mm:ss: uma ultra de vários dias passa das 99 horas

export function formatDurationDigits(raw) {
  const digits = String(raw ?? '').replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(-MAX_DIGITS);
  // Só zeros é "nada": senão apagar "0:05" com backspace deixava "0:00" para
  // sempre (revisão pré-deploy 2026-09-13).
  if (!digits || /^0+$/.test(digits)) return '';
  const padded = digits.padStart(4, '0');
  const seconds = padded.slice(-2);
  const minutes = padded.slice(-4, -2);
  const hours = padded.slice(0, -4);
  if (hours) return `${Number(hours)}:${minutes}:${seconds}`;
  return `${Number(minutes)}:${seconds}`;
}

/* Com letras («1h05», «1h30», «45 min»), o tempo fica como se escreveu (16.ª crítica, P1): a máscara
   lia «1h05» pelos dígitos, 1:05, um minuto e cinco segundos. O que a máscara já tinha posto antes da
   letra («0:01» do «1») volta a ser o número escrito. Ao sair do campo, o que se lê passa a h:mm:ss,
   o mesmo tempo; o que não se lê fica, e o campo diz o erro. */
const hasLetters = (s) => /[a-z]/i.test(String(s ?? ''));
export function durationText(raw) {
  const s = String(raw ?? '');
  if (!hasLetters(s)) return formatDurationDigits(s);
  /* Só o «0:0X» / «0:XX» que a máscara fez de um ou dois algarismos volta ao número escrito. Um tempo já
     com minutos («1:05», de «105») fica como está (revisão do 16.º lote, B4): juntar-lhe os algarismos
     dava «105h», cento e cinco horas, sem uma palavra; assim, «1:05h» não se lê e o campo di-lo. */
  return s.replace(/^\s*[\d:]+/, (lead) => (/^\s*0:\d\d$/.test(lead) ? String(Number(lead.replace(/\D/g, ''))) : lead));
}

export default function DurationInput({ value, onChange, onBlur, className = '', ...rest }) {
  const handleChange = (e) => onChange(durationText(e.target.value));
  const handleBlur = (e) => {
    if (hasLetters(value)) {
      const secs = parseDurationInput(value);
      if (secs) onChange(formatDurationInput(secs));
    }
    onBlur?.(e);
  };
  return (
    <FieldInput
      type="text"
      inputMode="numeric"
      autoComplete="off"
      value={hasLetters(value) ? String(value) : formatDurationDigits(value)}
      onChange={handleChange}
      onBlur={handleBlur}
      className={className}
      {...rest}
    />
  );
}
