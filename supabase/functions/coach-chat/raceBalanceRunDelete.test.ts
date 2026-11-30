// Apagar a corrida de uma prova apaga o balanço dela no chat (2026-11-30):
// migration 20261130130000_race_balance_on_run_delete.sql. Não há Postgres nos
// testes — confirma-se a forma do SQL e que o coach-chat continua a deixar a
// ligação (a chave com a corrida e o carimbo com a mensagem).
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { raceAfterStampOf } from "./index.ts";

const MIGRATION = new URL("../../migrations/20261130130000_race_balance_on_run_delete.sql", import.meta.url);

Deno.test("o trigger: AFTER DELETE em runs, só a mensagem da Carol do carimbo, e a linha da chave dessa corrida", async () => {
  const sql = await Deno.readTextFile(MIGRATION);
  assertStringIncludes(sql, "create trigger delete_race_balance_on_run_delete\n  after delete on public.runs\n  for each row execute function public.delete_race_balance_on_run_delete();");
  const fn = sql.slice(sql.indexOf("create or replace function public.delete_race_balance_on_run_delete()"), sql.indexOf("revoke all on function"));
  assertStringIncludes(fn, "security definer");
  // A corrida é o 3.º segmento da chave race_after:<prova>:<corrida> — igualdade, não LIKE.
  assertEquals(fn.match(/split_part\(l?\.?key, ':', 3\) = old\.id::text/g)?.length, 2);
  assert(!/\blike\b/i.test(fn));
  // Só a mensagem do carimbo, da Carol, do mesmo atleta.
  assertStringIncludes(fn, "and m.user_id = old.user_id\n     and m.role = 'model'\n     and m.id::text = l.payload ->> 'message_id';");
  assertStringIncludes(fn, "and l.trigger = 'race_after'");
  // Nada a quem tem sessão.
  assertStringIncludes(sql, "revoke all on function public.delete_race_balance_on_run_delete() from public, anon, authenticated;");
  // Não mexe na nota nem no coach_balance da prova.
  assert(!/delete from public\.coach_notes/.test(sql));
  assert(!/update public\.race_events/.test(sql));
});

Deno.test("o carimbo dos antigos: só com UMA mensagem com o texto exato e UMA linha da prova", async () => {
  const sql = await Deno.readTextFile(MIGRATION);
  const up = sql.slice(sql.indexOf("update public.coach_proactive_log l"), sql.indexOf("-- 2. O trigger ---"));
  assertStringIncludes(up, "coalesce(l.payload ->> 'message_id', '') = ''");
  assertStringIncludes(up, "and m.content = e.coach_balance");
  assertStringIncludes(up, "and m2.role = 'model' and m2.content = e.coach_balance) = 1");
  assertStringIncludes(up, "and l2.key <> l.key);");
  assertStringIncludes(up, "set payload = coalesce(l.payload, '{}'::jsonb) || jsonb_build_object('message_id', m.id::text)");
});

Deno.test("o coach-chat continua a deixar a ligação: a chave com a corrida e o message_id no carimbo", async () => {
  const src = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  assertStringIncludes(src, "const stamp: RaceAfterStamp = { fingerprint: raceAfterFingerprint(raceOutcome, flags), message_id: modelMsg?.id ?? null, note: raceAfterNote };");
  assertEquals(raceAfterStampOf({ fingerprint: "f", message_id: "m-1", note: null })?.message_id, "m-1");
  // O carimbo acrescentado pela migration (só message_id) lê-se sem fingerprint: conta como o mesmo balanço.
  assertEquals(raceAfterStampOf({ message_id: "m-2" }), { fingerprint: null, message_id: "m-2", note: null });
});
