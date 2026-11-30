import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import {
  type ClaimResult,
  MAX_STORAGE_ROUNDS,
  type PurgeDeps,
  purgeAccount,
  purgeLogRows,
  purgeSummary,
  REMOVE_BATCH,
  type StorageObject,
  STUCK_AFTER_DAYS,
} from "./purge.ts";

const U = "11111111-1111-1111-1111-111111111111";
const PAGE = 1000; // o limit do account_storage_objects

/** A BD e o storage de mentira: regista as chamadas, pela ordem. O list devolve
 *  no máximo 1000, como a RPC. `lateUpload` chega a meio do fecho (a foto do
 *  último instante); `failedDays` é o que a contagem já tinha. */
function fake(opts: {
  objects?: StorageObject[];
  claim?: ClaimResult | "throw";
  removeFails?: boolean;
  finish?: boolean | "throw";
  lateUpload?: StorageObject;
  failedDays?: number;
} = {}) {
  let objects = [...(opts.objects || [])];
  let failedDays = opts.failedDays ?? 0;
  const calls: string[] = [];
  const deps: PurgeDeps = {
    claim(userId) {
      calls.push(`claim:${userId}`);
      return opts.claim === "throw" ? Promise.reject(new Error("x")) : Promise.resolve(opts.claim ?? "claimed");
    },
    listObjects(userId) {
      calls.push(`list:${userId}`);
      return Promise.resolve(objects.slice(0, PAGE));
    },
    removeObjects(bucket, names) {
      calls.push(`remove:${bucket}:${names.length}`);
      if (!opts.removeFails) objects = objects.filter((o) => !(o.bucket_id === bucket && names.includes(o.name)));
      return Promise.resolve();
    },
    finish(userId) {
      calls.push(`finish:${userId}`);
      if (opts.lateUpload) objects.push(opts.lateUpload);
      return opts.finish === "throw" ? Promise.reject(new Error("x")) : Promise.resolve(opts.finish ?? true);
    },
    recordFailure(userId) {
      calls.push(`fail:${userId}`);
      failedDays += 1;
      return Promise.resolve(failedDays);
    },
  };
  return { deps, calls, left: () => objects };
}

Deno.test("purgeAccount: reclama ANTES de apagar; os ficheiros, o fecho (linhas + auth.users) e a passagem final", async () => {
  const f = fake({ objects: [
    { bucket_id: "meal-photos", name: `${U}/a.jpg` },
    { bucket_id: "meal-photos", name: `${U}/b.jpg` },
    { bucket_id: "run-photos", name: `${U}/r/c.jpg` },
  ] });
  assertEquals(await purgeAccount(f.deps, U), { outcome: "deleted", stuck: false, leftovers: false });
  assertEquals(f.calls, [`claim:${U}`, `list:${U}`, "remove:meal-photos:2", "remove:run-photos:1", `list:${U}`, `finish:${U}`, `list:${U}`]);
  assertEquals(f.left(), []);
});

Deno.test("purgeAccount: a foto carregada no último instante (entre os ficheiros e o fecho) sai na passagem final", async () => {
  const f = fake({ lateUpload: { bucket_id: "meal-photos", name: `${U}/tarde.jpg` } });
  assertEquals(await purgeAccount(f.deps, U), { outcome: "deleted", stuck: false, leftovers: false });
  assertEquals(f.calls.slice(f.calls.indexOf(`finish:${U}`)), [`finish:${U}`, `list:${U}`, "remove:meal-photos:1", `list:${U}`]);
  assertEquals(f.left(), []);
});

Deno.test("purgeAccount: se a passagem final não conseguir apagar, a conta fica apagada e conta em leftovers", async () => {
  const f = fake({ lateUpload: { bucket_id: "meal-photos", name: `${U}/tarde.jpg` }, removeFails: true });
  assertEquals(await purgeAccount(f.deps, U), { outcome: "deleted", stuck: false, leftovers: true });
  assert(!f.calls.some((c) => c.startsWith("fail:")), "não é uma falha da conta: ela já não existe");
});

Deno.test("purgeAccount: cancelou, ainda no prazo ou outra execução tem-na — salta sem tocar em nada, e não é falha", async () => {
  for (const claim of ["not_due", "busy"] as const) {
    const f = fake({ claim, objects: [{ bucket_id: "body-photos", name: `${U}/x.jpg` }] });
    assertEquals(await purgeAccount(f.deps, U), { outcome: "skipped", stuck: false, leftovers: false });
    assertEquals(f.calls, [`claim:${U}`]);
    assertEquals(f.left().length, 1);
  }
});

Deno.test("purgeAccount: duas execuções ao mesmo tempo — a segunda recebe 'busy' e salta (skipped, não failed)", async () => {
  let claimed = false;
  const claimOnce = (): Promise<ClaimResult> => {
    if (!claimed) { claimed = true; return Promise.resolve("claimed"); }
    return Promise.resolve("busy");
  };
  const a = fake(); const b = fake();
  a.deps.claim = claimOnce; b.deps.claim = claimOnce;
  const results = await Promise.all([purgeAccount(a.deps, U), purgeAccount(b.deps, U)]);
  assertEquals(results.map((r) => r.outcome).sort(), ["deleted", "skipped"]);
  assertEquals(purgeSummary(results), { deleted: 1, skipped: 1, failed: 0, stuck: 0, leftovers: 0 });
});

Deno.test("purgeAccount: um erro a reclamar não apaga nada, nem conta dias", async () => {
  const f = fake({ claim: "throw", objects: [{ bucket_id: "gym-photos", name: `${U}/g.jpg` }] });
  assertEquals(await purgeAccount(f.deps, U), { outcome: "failed", stuck: false, leftovers: false });
  assertEquals(f.calls, [`claim:${U}`]);
});

Deno.test("purgeAccount: mais de 1000 ficheiros — volta a listar na mesma execução até esvaziar", async () => {
  const objects = Array.from({ length: 2350 }, (_, i) => ({ bucket_id: "body-photos", name: `${U}/${String(i).padStart(5, "0")}.jpg` }));
  const f = fake({ objects });
  assertEquals((await purgeAccount(f.deps, U)).outcome, "deleted");
  assertEquals(f.left(), []);
  // 1000 + 1000 + 350 + vazio, e a passagem final (vazia).
  assertEquals(f.calls.filter((c) => c.startsWith("list:")).length, 5);
  assertEquals(REMOVE_BATCH, 100);
  assertEquals(f.calls.filter((c) => c.startsWith("remove:")).length, 24); // 10 + 10 + 4
  assertEquals(MAX_STORAGE_ROUNDS, 50);
});

Deno.test("purgeAccount: uma volta que não apaga nada pára — reclamada, sem o fecho, regista o dia; retoma na próxima", async () => {
  const f = fake({ objects: [{ bucket_id: "gym-photos", name: `${U}/g.jpg` }], removeFails: true });
  assertEquals(await purgeAccount(f.deps, U), { outcome: "failed", stuck: false, leftovers: false });
  assert(!f.calls.some((c) => c.startsWith("finish:")), f.calls.join());
  assertEquals(f.calls.at(-1), `fail:${U}`);
  // Na execução seguinte a conta já reclamada volta a 'claimed' e acaba.
  const again = fake({ objects: [{ bucket_id: "gym-photos", name: `${U}/g.jpg` }], failedDays: 1 });
  assertEquals((await purgeAccount(again.deps, U)).outcome, "deleted");
});

Deno.test("purgeAccount: o fecho a falhar (ou sem a reclamação) é 'failed', regista o dia, e a conta volta", async () => {
  for (const finish of ["throw", false] as const) {
    const f = fake({ finish });
    assertEquals(await purgeAccount(f.deps, U), { outcome: "failed", stuck: false, leftovers: false });
    assertEquals(f.calls.at(-1), `fail:${U}`);
  }
});

Deno.test("purgeAccount: ao 3.º dia diferente a falhar, a conta está presa", async () => {
  assertEquals(STUCK_AFTER_DAYS, 3);
  assertEquals((await purgeAccount(fake({ finish: false, failedDays: 1 }).deps, U)).stuck, false); // 2.º dia
  assertEquals((await purgeAccount(fake({ finish: false, failedDays: 2 }).deps, U)).stuck, true); // 3.º dia
  assertEquals((await purgeAccount(fake({ finish: false, failedDays: 5 }).deps, U)).stuck, true);
  // Sem a contagem (a RPC falhou), não se diz que está presa — e continua a ser uma falha.
  const f = fake({ finish: false });
  f.deps.recordFailure = () => Promise.reject(new Error("x"));
  assertEquals(await purgeAccount(f.deps, U), { outcome: "failed", stuck: false, leftovers: false });
});

Deno.test("o registo: só contagens — sem user_id, ids, emails ou nomes; com presas, a linha de error para o Admin", () => {
  const ok = { outcome: "deleted", stuck: false, leftovers: false } as const;
  const s = purgeSummary([
    ok, ok,
    { outcome: "skipped", stuck: false, leftovers: false },
    { outcome: "failed", stuck: true, leftovers: false },
    { outcome: "deleted", stuck: false, leftovers: true },
  ]);
  assertEquals(s, { deleted: 3, skipped: 1, failed: 1, stuck: 1, leftovers: 1 });
  const rows = purgeLogRows(s);
  assertEquals(rows.length, 2);
  assertEquals(rows[0].event, "purge_deleted_accounts");
  assertEquals(rows[0].level, "error");
  assertEquals(rows[0].message, "Contas apagadas: 3 · saltadas (canceladas, no prazo ou noutra execução): 1 · a meio (retomam na próxima execução): 1 · apagadas com ficheiros por apagar no storage: 1");
  assertEquals(rows[1].event, "purge_deleted_accounts_stuck");
  assertEquals(rows[1].level, "error");
  assertStringIncludes(rows[1].message, "Contas presas na purga (falharam em 3 dias diferentes ou mais): 1.");
  for (const r of rows) {
    assertEquals(r.user_id, null);
    assertEquals(r.meta, s);
    assert(!JSON.stringify(r).includes("@"));
    assert(!JSON.stringify(r).includes(U));
  }
  assertEquals(purgeLogRows(purgeSummary([ok])), [{
    user_id: null, level: "info", event: "purge_deleted_accounts", message: "Contas apagadas: 1",
    meta: { deleted: 1, skipped: 0, failed: 0, stuck: 0, leftovers: 0 },
  }]);
});

Deno.test("a função: sem o segredo do cron, 401 — nunca a chama um utilizador", async () => {
  Deno.env.set("CRON_SECRET", "segredo-de-teste");
  const { handler } = await import("./index.ts");
  const attempts: Record<string, string>[] = [{}, { "x-cron-secret": "errado" }, { Authorization: "Bearer jwt-de-um-atleta" }];
  for (const headers of attempts) {
    const res = await handler(new Request("http://x/purge-deleted-accounts", { method: "POST", headers }));
    assertEquals(res.status, 401);
    await res.body?.cancel();
  }
  Deno.env.delete("CRON_SECRET");
  const res = await handler(new Request("http://x", { method: "POST", headers: { "x-cron-secret": "" } }));
  assertEquals(res.status, 401);
  await res.body?.cancel();
});

Deno.test("a função: reclama, lista, fecha e conta as falhas pelas RPCs — sem o deleteUser da admin API", async () => {
  const src = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  for (const rpc of ["account_deletion_due", "claim_account_deletion", "account_storage_objects", "finish_account_deletion", "record_account_purge_failure"]) {
    assert(src.includes(`sb.rpc("${rpc}"`), rpc);
  }
  assert(!src.includes("deleteUser"));
  assertStringIncludes(src, '.insert(purgeLogRows(summary))');
});

Deno.test("a migration das falhas: por dias diferentes, com cascata, só o service role", async () => {
  const sql = await Deno.readTextFile(new URL("../../migrations/20261130140000_account_purge_failures.sql", import.meta.url));
  assertStringIncludes(sql, "user_id        uuid primary key references auth.users(id) on delete cascade,");
  assertStringIncludes(sql, "set failed_days = f.failed_days + case when f.last_failed_on < current_date then 1 else 0 end,");
  assertStringIncludes(sql, "alter table public.account_purge_failures enable row level security;");
  assertStringIncludes(sql, "revoke all on public.account_purge_failures from public, anon, authenticated;");
  assertStringIncludes(sql, "revoke all on function public.record_account_purge_failure(uuid) from public, anon, authenticated;");
  assertStringIncludes(sql, "grant execute on function public.record_account_purge_failure(uuid) to service_role;");
  assert(!/grant[^;]*\bto\s+(anon|authenticated)\b/i.test(sql));
});

Deno.test("config.toml: a função entra com verify_jwt = false (a autenticação é o segredo)", async () => {
  const toml = await Deno.readTextFile(new URL("../../config.toml", import.meta.url));
  assert(/\[functions\.purge-deleted-accounts\]\r?\nverify_jwt = false/.test(toml));
});
