import { logAppEvent } from '../lib/supabase';

/* O erro do servidor nunca chega cru ao ecrã (lote 7, 2026-12-08). O Admin mostrava, por exemplo,
   «permission denied for function admin_list_users», em inglês e com o nome da função.

   Há dois tipos de mensagem de erro:
   · as nossas, escritas em PT-PT nas RPCs e nos triggers (RAISE EXCEPTION 'Esta jornada já foi
     corrida…', 'Só para administradores'), que podem e devem chegar ao ecrã como estão;
   · as do Postgres, do PostgREST e da rede, em inglês e com detalhe técnico («violates foreign key
     constraint», «permission denied», «Failed to fetch»). Essas trocam-se por uma frase em PT-PT,
     e o original fica em app_logs, nível 'error', para quem depura.

   O código do erro não chega para as distinguir: as nossas usam 42501 ou 23503 de propósito. Por
   isso decide o texto: uma mensagem com as marcas do inglês técnico é do servidor. */

export const PERMISSION_TEXT = 'Não tens permissão para isto. Se devias ter, fala com quem gere a app.';
export const NETWORK_TEXT = 'Não consegui falar com o servidor. Vê a ligação e tenta outra vez.';
export const GENERIC_TEXT = 'Não consegui fazer isto agora. Tenta outra vez daqui a pouco.';

const RAW = /\b(permission denied|violates|does not exist|could not|couldn't|duplicate key|null value|invalid input|row-level security|schema cache|syntax error|jwt|not found|failed to fetch|load failed|network|timeout|timed out|unexpected|undefined|relation|function|column|constraint|internal server error|bad request|forbidden|unauthorized)\b/i;
const PERMISSION = /permission denied|row-level security|forbidden|unauthorized|jwt/i;
const NETWORK = /failed to fetch|load failed|network|timeout|timed out/i;

const rawMessage = (err) => String(err?.message ?? err ?? '').trim();

/** A mensagem é técnica (do servidor ou da rede) e não pode ir para o ecrã? */
export function isRawServerMessage(err) {
  const m = rawMessage(err);
  return !m || RAW.test(m);
}

/** O texto para o ecrã: a nossa mensagem em PT-PT como está; a técnica, trocada pela frase certa. */
export function serverErrorText(err, fallback = GENERIC_TEXT) {
  if (!err) return fallback;
  const m = rawMessage(err);
  if (!isRawServerMessage(err)) return m;
  if (PERMISSION.test(m)) return PERMISSION_TEXT;
  if (NETWORK.test(m)) return NETWORK_TEXT;
  return fallback;
}

/* A função, a tabela ou a restrição de que a mensagem fala («permission denied for function
   admin_list_users», «… on table "cup_teams" violates foreign key constraint "x_fkey"»). */
const TARGET = /\b(function|relation|table|constraint|column)\s+"?([\w.]+)"?/gi;
export function serverErrorTarget(err) {
  const m = [...rawMessage(err).matchAll(TARGET)].map((x) => `${x[1].toLowerCase()} ${x[2]}`);
  return m.length ? m.join('; ') : null;
}

/** O texto para o ecrã, e o original em app_logs (nível 'error') quando foi escondido.
    O meta leva o que é preciso para depurar sem o ecrã: o código, a mensagem original, a
    função/tabela de que fala, de onde veio a chamada (`err.source`, quando quem lança o marca) e
    o contexto de quem chama (a chave, o id, o que estava a fazer). */
export function reportServerError(err, where, fallback = GENERIC_TEXT, context = {}) {
  const text = serverErrorText(err, fallback);
  if (err && isRawServerMessage(err)) {
    const message = rawMessage(err).slice(0, 500) || null;
    logAppEvent('error', 'server_error_hidden', message, {
      where,
      code: err?.code ?? null,
      message,
      details: err?.details ?? null,
      hint: err?.hint ?? null,
      target: serverErrorTarget(err),
      source: err?.source ?? null,
      ...context,
    });
  }
  return text;
}
