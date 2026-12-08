import { fmtDayShort } from '../../utils/body';
import { todayISO } from '../../lib/utils';

/* A data que os prints trouxeram, quando não é a do registo (2026-11-30, v1 e v2): a leitura não a
   troca sozinha, pergunta. «Sim» fica com a data lida; «Não» deixa a que lá está. */
export default function ReadDateQuestion({ readDate, currentDate, onAccept, onKeep }) {
  if (!readDate || readDate === currentDate) return null;
  const today = todayISO();
  const lida = fmtDayShort(readDate, today);
  const atual = fmtDayShort(currentDate, today);
  return (
    <div data-testid="read-date-question" role="group" aria-labelledby="read-date-question-text" className="space-y-2">
      <p id="read-date-question-text" className="text-[13px] leading-[1.5]" style={{ color: 'var(--text-2)' }}>
        {`Foi a ${lida}?`}
      </p>
      <div className="flex flex-wrap gap-2">
        <button className="v2-btn is-quiet is-sm is-auto mt-0" type="button" data-testid="read-date-accept" onClick={() => onAccept(readDate)}>
          {`Sim, ${lida}`}
        </button>
        <button className="v2-btn is-quiet is-sm is-auto mt-0" type="button" data-testid="read-date-keep" onClick={onKeep}>
          {`Não, mantém ${atual}`}
        </button>
      </div>
    </div>
  );
}
