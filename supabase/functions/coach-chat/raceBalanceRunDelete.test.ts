// Apagar a corrida de uma prova apaga o balanço dela em todo o lado (2026-11-30):
// migration 20261130130000_race_balance_on_run_delete.sql. Não há Postgres nos
// testes — confirma-se a forma do SQL e que o coach-chat continua a deixar a
// ligação (a chave com a corrida e o carimbo com a mensagem e a nota).
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { raceAfterStampOf } from "./index.ts";

const MIGRATION = new URL("../../migrations/20261130130000_race_balance_on_run_delete.sql", import.meta.url);

async function triggerFn(): Promise<string> {
  const sql = await Deno.readTextFile(MIGRATION);
  return sql.slice(sql.indexOf("create or replace function public.delete_race_balance_on_run_delete()"), sql.indexOf("revoke all on function"));
}

Deno.test("o trigger: AFTER DELETE em runs, security definer, só as linhas race_after dessa corrida", async () => {
  const sql = await Deno.readTextFile(MIGRATION);
  assertStringIncludes(sql, "create trigger delete_race_balance_on_run_delete\n  after delete on public.runs\n  for each row execute function public.delete_race_balance_on_run_delete();");
  assertStringIncludes(sql, "revoke all on function public.delete_race_balance_on_run_delete() from public, anon, authenticated;");
  const fn = await triggerFn();
  assertStringIncludes(fn, "security definer");
  // A corrida é o 3.º segmento da chave race_after:<prova>:<corrida> — igualdade, não LIKE.
  assertStringIncludes(fn, "     where l.user_id = old.user_id\n       and l.trigger = 'race_after'\n       and split_part(l.key, ':', 3) = old.id::text");
  assert(!/\blike\b/i.test(fn));
});

Deno.test("o trigger: a mensagem da Carol do carimbo, e só ela", async () => {
  const fn = await triggerFn();
  assertStringIncludes(fn, "delete from public.coach_messages m\n     where m.user_id = old.user_id\n       and m.role = 'model'\n       and m.id::text = r.message_id\n    returning m.content into v_content;");
  // Cada linha recomeça sem o texto da anterior.
  assert(fn.indexOf("v_content := null;") < fn.indexOf("delete from public.coach_messages m"));
});

Deno.test("o trigger: a nota do balanço na memória dela, pelo texto do carimbo — só uma, só da Carol", async () => {
  const fn = await triggerFn();
  assertStringIncludes(fn, "l.payload ->> 'note' as note");
  assertStringIncludes(
    fn,
    "if coalesce(r.note, '') <> '' then\n      delete from public.coach_notes\n       where id = (select n.id\n                     from public.coach_notes n\n" +
      "                    where n.user_id = old.user_id\n                      and n.source = 'coach'\n                      and n.note = r.note\n" +
      "                    order by n.created_at desc\n                    limit 1);",
  );
  // Uma nota igual escrita pelo atleta (source 'atleta') não sai.
  assert(!/delete from public\.coach_notes\s+where user_id = old\.user_id/.test(fn));
});

Deno.test("o coach-chat grava as notas da Carol com source 'coach' (o que o trigger procura)", async () => {
  const src = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  assertStringIncludes(src, '.insert({ user_id: userId, category, note, source: "coach" });');
});

Deno.test("o trigger: o coach_balance da prova sai se for o desta corrida, ou se a prova ficar sem outro", async () => {
  const fn = await triggerFn();
  assertStringIncludes(fn, "update public.race_events e\n       set coach_balance = null,\n           coach_balance_at = null\n     where e.id::text = r.race_id\n       and e.user_id = old.user_id");
  assertStringIncludes(fn, "and ((v_content is not null and e.coach_balance = v_content)");
  // «Outro balanço» é só uma chave com uma corrida (não por-ligar nem sem-registo),
  // e conta-se DEPOIS de apagar a linha desta corrida.
  assertStringIncludes(fn, "and split_part(l2.key, ':', 3) ~ '^[0-9a-f-]{36}$'));");
  assert(fn.indexOf("delete from public.coach_proactive_log") < fn.indexOf("update public.race_events e"));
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

Deno.test("o coach-chat continua a deixar a ligação: a chave com a corrida, o message_id e a nota no carimbo", async () => {
  const src = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  assertStringIncludes(src, "const stamp: RaceAfterStamp = { fingerprint: raceAfterFingerprint(raceOutcome, flags), message_id: modelMsg?.id ?? null, note: raceAfterNote };");
  // O coach_balance que o trigger reconhece é o texto da mensagem (replyText nos dois).
  assertStringIncludes(src, ".update({ coach_balance: replyText, coach_balance_at: new Date().toISOString() })");
  assertEquals(raceAfterStampOf({ fingerprint: "f", message_id: "m-1", note: "n" }), { fingerprint: "f", message_id: "m-1", note: "n" });
  // O carimbo acrescentado pela migration (só message_id) lê-se sem fingerprint: conta como o mesmo balanço.
  assertEquals(raceAfterStampOf({ message_id: "m-2" }), { fingerprint: null, message_id: "m-2", note: null });
});
