import React, { useId } from 'react';
import { FieldInput } from './registration/Field';
import { parseDurationInput, formatDurationInput } from '../../utils/gymSets';
import { describeDuration, parsePaceStrict } from '../../utils/run';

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
/* A regra única dos tempos (17.ª crítica, P2): até três algarismos sozinhos são minutos e ficam como se
   escreveram («90», 1 h 30 min; a máscara fazia «0:90», que não é um tempo); de quatro em diante, a máscara
   do cronómetro («4500» → 45:00). «51,28» continua a ser 51:28: o teclado do telemóvel não tem «:». */
const MINUTES_RE = /^\s*\d{1,3}\s*$/;
export const PACE_UNREAD = 'Escreve o ritmo em minutos e segundos, por exemplo 4:15.';
export const DURATION_UNREAD = (text) => `Não percebi «${String(text).trim()}». Escreve, por exemplo, 45:30, 1:05:10 ou 1h05.`;
/* O ritmo (`clock`), revisão da ligação ao plano, 4 e 5: um ou dois algarismos são minutos («4» é 4:00); de três em
   diante, a máscara do cronómetro («415» → 4:15). O resto fica como se escreve, para o leitor do ritmo decidir:
   «4:15 /km» escrito tecla a tecla perdia o espaço e a barra na máscara e ficava «4:15km», que não se lê; e «4:5»
   virava «0:45». */
function clockText(s) {
  if (hasLetters(s)) return null;
  if (/^\d{1,2}$/.test(s)) return s.replace(/^0(?=\d)/, '');
  /* «1:23» e mais um algarismo («1:230», tecla a tecla) continua a máscara: 12:30 (revisão do coordenador, bloqueava). O teclado
     de muitos telemóveis não tem «:»; ficava «1:230», com erro. */
  if (/^\d+$/.test(s) || /^\d+:\d\d$/.test(s) || /^\d+:\d{3}$/.test(s)) return formatDurationDigits(s);
  return s;
}
export function durationText(raw, { clock = false } = {}) {
  const s = String(raw ?? '');
  if (clock && clockText(s) !== null) return clockText(s);
  // `clock`: um ritmo («5:00 /km»), sempre m:ss; «500» é 5:00, nunca 500 minutos.
  if (!clock && MINUTES_RE.test(s)) return s.trim().replace(/^0+(?=\d)/, '');
  if (!hasLetters(s)) return formatDurationDigits(s);
  /* Só o «0:0X» / «0:XX» que a máscara fez de um ou dois algarismos volta ao número escrito. Um tempo já
     com minutos («1:05», de «105») fica como está (revisão do 16.º lote, B4): juntar-lhe os algarismos
     dava «105h», cento e cinco horas, sem uma palavra; assim, «1:05h» não se lê e o campo di-lo. */
  return s.replace(/^\s*[\d:]+/, (lead) => (/^\s*0:\d\d$/.test(lead) ? String(Number(lead.replace(/\D/g, ''))) : lead));
}

// Só se apagou (backspace, delete, um pedaço selecionado): o que fica é o de antes sem um troço seguido.
function isDeletion(prev, next) {
  if (next.length >= prev.length) return false;
  let i = 0;
  while (i < next.length && prev[i] === next[i]) i += 1;
  return prev.slice(i + prev.length - next.length) === next.slice(i);
}

const shown = (value, clock) => {
  if (clock && clockText(String(value ?? '')) !== null) return clockText(String(value ?? ''));
  return hasLetters(value) || (!clock && MINUTES_RE.test(String(value ?? ''))) ? String(value ?? '') : formatDurationDigits(value);
};

/** `reading`: a leitura por baixo do campo («1 h 30 min»), como no ginásio. O que não se lê é erro do
 *  campo, e não um «Falta o tempo» na barra com o texto à vista. */
export default function DurationInput({ value, onChange, onBlur, className = '', reading = true, clock = false, problem = null, ...rest }) {
  const uid = useId();
  const text = shown(value, clock);
  /* `clock` é um ritmo: lê-se como os outros campos de ritmo («4m15», «4:15 /km»), e o exemplo da frase é um
     ritmo, a frase do ritmo máximo da corrida (bloco C, formatos). O das durações («45:30, 1:05:10») passava o
     limite da calculadora, 30:00 por km. */
  const secs = text.trim() ? (clock ? parsePaceStrict(text) : parseDurationInput(text)) : null;
  // Quem já diz o erro do campo (aria-invalid, a calculadora) fica com a frase dele.
  const unread = text.trim() && !secs && !/^[0:\s]+$/.test(text) && !rest['aria-invalid']
    ? (clock ? PACE_UNREAD : DURATION_UNREAD(text)) : null;
  const handleChange = (e) => {
    const next = e.target.value;
    /* Ao apagar, a mesma regra (revisão da 17.ª): de «12:34» para três algarismos são minutos («123»), como
       se se tivessem escrito; a máscara fazia «1:23», outra leitura sem aviso. */
    const digits = next.replace(/\D/g, '');
    if (!clock && !hasLetters(next) && isDeletion(text, next) && digits.length <= 3 && /[1-9]/.test(digits)) {
      onChange(digits.replace(/^0+(?=\d)/, ''));
      return;
    }
    onChange(durationText(next, { clock }));
  };
  const handleBlur = (e) => {
    if (hasLetters(value) || (!clock && MINUTES_RE.test(String(value ?? '')))) {
      if (secs) onChange(formatDurationInput(secs));
    } else if (clock && secs && !/^\d+:\d\d$/.test(text)) onChange(formatDurationInput(secs)); // «4» → 4:00, «4.15» → 4:15; o m:ss fica
    onBlur?.(e);
  };
  const readingId = `${rest.id || uid}-lida`;
  const showReading = reading && !clock && !!secs && !unread && !problem;
  const input = (
    <FieldInput
      type="text"
      inputMode="numeric"
      autoComplete="off"
      value={text}
      onChange={handleChange}
      onBlur={handleBlur}
      className={className}
      problem={unread || problem}
      {...rest}
      // O «não percebi» conta para quem procura o campo errado ao guardar, mesmo com um data-problem vazio de quem chama.
      data-problem={rest['data-problem'] || unread || undefined}
      aria-describedby={[rest['aria-describedby'], showReading ? readingId : null].filter(Boolean).join(' ') || undefined}
    />
  );
  if (!showReading) return input;
  return (
    <>
      {input}
      <p id={readingId} data-testid="duration-reading" className="mt-1 text-[12px] leading-snug" style={{ color: 'var(--text-3)' }}>{describeDuration(secs)}</p>
    </>
  );
}
