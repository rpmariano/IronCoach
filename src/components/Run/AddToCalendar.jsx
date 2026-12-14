import React, { useMemo, useState } from 'react';
import { CalendarPlus, ChevronRight, Loader2 } from 'lucide-react';
import Button from '../shared/Button';
import { Sheet } from '../shared/Sheet';
import { useToast } from '../shared/ToastProvider';
import { invokeEdgeFunctionWithTimeout } from '../../lib/supabase';
import { raceCalendarEvent } from '@formulas/raceCalendar.ts';
import { googleCalendarUrl, outlookCalendarUrl } from '../../utils/calendarLinks';
import { sameAccount } from '../../utils/accountScope';

/* "Adicionar ao calendário" no hub da prova: uma persiana com os destinos.
   Google e Outlook por link de "novo evento" (abre no browser, já
   preenchido); Apple Calendar e o resto por .ics, servido pela Edge
   Function race-calendar — no iPhone com a app instalada só um URL real com
   text/calendar abre a folha do calendário (ver o cabeçalho da função).

   Cópia única: se a prova mudar depois, o evento no calendário não muda —
   dito na persiana para ninguém contar com isso.

   `variant="card"`: o mesmo botão no cartão da prova da agenda (pedido
   2026-09-27), vestido como os outros botões desse cartão ("Marcar como
   concluída", "Hub"). A persiana é a mesma. */


function Option({ href, onClick, busy, title, hint, testId }) {
  const content = (
    <>
      <span className="v2-row-m">
        <span className="v2-row-t">{title}</span>
        <span className="v2-row-s">{hint}</span>
        {href && <span className="sr-only"> (abre numa nova janela)</span>}
        {busy && <span className="sr-only"> A preparar o ficheiro…</span>}
      </span>
      {busy
        ? <Loader2 className="animate-spin" aria-hidden="true" />
        : <ChevronRight aria-hidden="true" />}
    </>
  );
  // A linha única (lote 7): cada destino é uma .v2-row.is-solo.
  const className = 'v2-row is-solo';
  if (href) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={className} data-testid={testId}>
        {content}
      </a>
    );
  }
  return (
    <button type="button" onClick={onClick} disabled={busy} aria-busy={busy} className={className} data-testid={testId}>
      {content}
    </button>
  );
}

export default function AddToCalendar({ race, raceEventId, variant = 'hub' }) {
  const [open, setOpen] = useState(false);
  const [loadingIcs, setLoadingIcs] = useState(false);
  const { showToast } = useToast();

  const ev = useMemo(() => raceCalendarEvent(race || {}), [race]);
  if (!ev || !raceEventId) return null;

  const openIcs = async () => {
    setLoadingIcs(true);
    const { data, error } = await sameAccount(invokeEdgeFunctionWithTimeout(
      'race-calendar',
      { body: { race_event_id: raceEventId } },
      20000,
    ));
    setLoadingIcs(false);
    if (error || !data?.url) {
      showToast('Não consegui preparar o ficheiro do calendário. Tenta outra vez.', 'error');
      return;
    }
    // Navegação, não window.open: depois de um await o window.open é
    // bloqueado como pop-up, e é a navegação que o iPhone trata como
    // "adicionar ao calendário". No computador o ficheiro só descarrega.
    window.location.href = data.url;
  };

  return (
    <>
      {variant === 'card' ? (
        <Button
          variant="light"
          data-testid="race-card-add-calendar"
          onClick={() => setOpen(true)}
          className="w-full text-xs"
          icon={<CalendarPlus size={14} aria-hidden="true" />}
        >
          Adicionar ao calendário
        </Button>
      ) : (
        <button
          type="button"
          data-testid="race-hub-add-calendar"
          onClick={() => setOpen(true)}
          className="v2-btn is-quiet is-sm is-ic mt-0 mb-3"
        >
          <CalendarPlus size={18} aria-hidden="true" /> Adicionar ao calendário
        </button>
      )}

      {open && (
        <Sheet eyebrow="Calendário" eyebrowTone="race" title="Adicionar ao calendário" onClose={() => setOpen(false)} testId="race-calendar-sheet">
          <div className="flex flex-col gap-2 mt-2 pb-1">
            <Option
              href={googleCalendarUrl(ev)}
              title="Google Calendar"
              hint="Abre o Google já com a prova preenchida"
              testId="race-calendar-google"
            />
            <Option
              href={outlookCalendarUrl(ev, 'personal')}
              title="Outlook"
              hint="Conta pessoal: Outlook.com, Hotmail"
              testId="race-calendar-outlook"
            />
            <Option
              href={outlookCalendarUrl(ev, 'work')}
              title="Outlook de trabalho ou escola"
              hint="Microsoft 365"
              testId="race-calendar-outlook-work"
            />
            <Option
              onClick={openIcs}
              busy={loadingIcs}
              title="Apple Calendar e outros"
              hint="Ficheiro .ics: abre no calendário do telemóvel ou do computador"
              testId="race-calendar-ics"
            />
          </div>
          <p className="text-[11.5px] mt-2 mb-1" style={{ color: 'var(--text-4)' }}>
            Fica uma cópia da prova como está agora. Se mudares a data ou a hora aqui, volta a adicioná-la.
          </p>
        </Sheet>
      )}
    </>
  );
}
