import { assert, assertEquals } from "jsr:@std/assert@1";
import { type PurgeDeps, purgeAccount, purgeLogRow, purgeSummary, REMOVE_BATCH, type StorageObject } from "./purge.ts";

const U = "11111111-1111-1111-1111-111111111111";

/** Um storage e uma BD de mentira: regista as chamadas, pela ordem. */
function fake(opts: { objects?: StorageObject[]; removeFails?: boolean; stillDue?: boolean; authFails?: boolean } = {}) {
  let objects = [...(opts.objects || [])];
  const calls: string[] = [];
  const deps: PurgeDeps = {
    listObjects(userId) {
      calls.push(`list:${userId}`);
      return Promise.resolve([...objects]);
    },
    removeObjects(bucket, names) {
      calls.push(`remove:${bucket}:${names.length}`);
      if (!opts.removeFails) objects = objects.filter((o) => !(o.bucket_id === bucket && names.includes(o.name)));
      return Promise.resolve();
    },
    purgeRows(userId) {
      calls.push(`rows:${userId}`);
      return Promise.resolve(opts.stillDue !== false);
    },
    deleteAuthUser(userId) {
      calls.push(`auth:${userId}`);
      return opts.authFails ? Promise.reject(new Error("x")) : Promise.resolve();
    },
  };
  return { deps, calls, left: () => objects };
}

Deno.test("purgeAccount: os ficheiros, depois as linhas, por fim o utilizador", async () => {
  const f = fake({ objects: [
    { bucket_id: "meal-photos", name: `${U}/a.jpg` },
    { bucket_id: "meal-photos", name: `${U}/b.jpg` },
    { bucket_id: "run-photos", name: `${U}/r/c.jpg` },
  ] });
  assertEquals(await purgeAccount(f.deps, U), "deleted");
  assertEquals(f.calls, [`list:${U}`, "remove:meal-photos:2", "remove:run-photos:1", `list:${U}`, `rows:${U}`, `auth:${U}`]);
  assertEquals(f.left(), []);
});

Deno.test("purgeAccount: sem ficheiros não volta a listar, e segue", async () => {
  const f = fake();
  assertEquals(await purgeAccount(f.deps, U), "deleted");
  assertEquals(f.calls, [`list:${U}`, `rows:${U}`, `auth:${U}`]);
});

Deno.test("purgeAccount: apaga em lotes de 100", async () => {
  const objects = Array.from({ length: 250 }, (_, i) => ({ bucket_id: "body-photos", name: `${U}/${i}.jpg` }));
  const f = fake({ objects });
  assertEquals(await purgeAccount(f.deps, U), "deleted");
  assertEquals(REMOVE_BATCH, 100);
  assertEquals(f.calls.filter((c) => c.startsWith("remove:")), ["remove:body-photos:100", "remove:body-photos:100", "remove:body-photos:50"]);
});

Deno.test("purgeAccount: se ficar algum ficheiro, PÁRA — nem linhas nem utilizador; volta amanhã", async () => {
  const f = fake({ objects: [{ bucket_id: "gym-photos", name: `${U}/g.jpg` }], removeFails: true });
  assertEquals(await purgeAccount(f.deps, U), "failed");
  assert(!f.calls.some((c) => c.startsWith("rows:") || c.startsWith("auth:")), f.calls.join());
});

Deno.test("purgeAccount: cancelou entretanto — as linhas e o utilizador ficam", async () => {
  const f = fake({ stillDue: false });
  assertEquals(await purgeAccount(f.deps, U), "cancelled");
  assert(!f.calls.some((c) => c.startsWith("auth:")));
});

Deno.test("purgeAccount: o admin API falhar é 'failed', e repetir é seguro (idempotente)", async () => {
  const f = fake({ objects: [{ bucket_id: "race-memories", name: `${U}/m.jpg` }], authFails: true });
  assertEquals(await purgeAccount(f.deps, U), "failed");
  // No dia seguinte: já sem ficheiros, as linhas outra vez (nada a apagar) e o utilizador.
  const again = fake();
  assertEquals(await purgeAccount(again.deps, U), "deleted");
});

Deno.test("o registo: só contagens — sem user_id, ids, emails ou nomes", () => {
  const s = purgeSummary(["deleted", "deleted", "cancelled", "failed"]);
  assertEquals(s, { deleted: 2, cancelled: 1, failed: 1 });
  const row = purgeLogRow(s);
  assertEquals(row.user_id, null);
  assertEquals(row.level, "error");
  assertEquals(row.event, "purge_deleted_accounts");
  assertEquals(row.message, "Contas apagadas: 2 · canceladas a tempo: 1 · por apagar (ficam para amanhã): 1");
  assertEquals(row.meta, s);
  assertEquals(purgeLogRow(purgeSummary(["deleted"])), {
    user_id: null, level: "info", event: "purge_deleted_accounts", message: "Contas apagadas: 1", meta: { deleted: 1, cancelled: 0, failed: 0 },
  });
  assert(!JSON.stringify(row).includes("@"));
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

Deno.test("config.toml: a função entra com verify_jwt = false (a autenticação é o segredo)", async () => {
  const toml = await Deno.readTextFile(new URL("../../config.toml", import.meta.url));
  assert(/\[functions\.purge-deleted-accounts\]\r?\nverify_jwt = false/.test(toml));
});
