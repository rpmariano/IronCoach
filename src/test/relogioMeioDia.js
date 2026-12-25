import { beforeEach, afterEach, vi } from 'vitest';

/* Os testes da madrugada (revisão do lote 20, antes do envio): os registos escrevem horas de hoje («07:15», «07:30»),
   e antes dessa hora a app recusa uma hora futura. Um push feito de noite falhava. Quem chama isto no topo do ficheiro
   corre com o relógio ao meio-dia do dia de hoje; o relógio continua a andar (só o Date é fingido).
   Nunca volta para trás de um teste para o seguinte: há horas guardadas entre testes (o «apagado às» das fotos do
   rascunho, draftMediaPersistence), e um relógio reposto no meio-dia fazia um apagar antigo parecer novo. */
let ultimo = 0;
export function relogioAoMeioDia() {
  beforeEach(() => {
    const meioDia = new Date();
    meioDia.setUTCHours(12, 0, 0, 0);
    vi.useFakeTimers({ toFake: ['Date'], now: Math.max(meioDia.getTime(), ultimo), shouldAdvanceTime: true });
  });
  afterEach(() => { ultimo = Date.now() + 1; vi.useRealTimers(); });
}
