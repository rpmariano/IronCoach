import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  type ClaimResult,
  MAX_STORAGE_ROUNDS,
  type PurgeDeps,
  purgeAccount,
  purgeLogRow,
  purgeSummary,
  REMOVE_BATCH,
  type StorageObject,
} from "./purge.ts";

const U = "11111111-1111-1111-1111-111111111111";
const PAGE = 1000; // o limit do account_storage_objects

/** A BD e o storage de mentira: regista as chamadas, pela ordem. O list devolve
 *  no máximo 1000, como a RPC. */
function fake(opts: { objects?: StorageObject[]; claim?: ClaimResult | "throw"; removeFails?: boolean; finish?: boolean | "throw" } = {}) {
  let objects = [...(opts.objects || [])];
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
      return opts.finish === "throw" ? Promise.reject(new Error("x")) : Promise.resolve(opts.finish ?? true);
    },
  };
  return { deps, calls, left: () => objects };
}

Deno.test("purgeAccount: reclama ANTES de apagar; depois os ficheiros e o fecho (linhas + auth.users)", async () => {
  const f = fake({ objects: [
    { bucket_id: "meal-photos", name: `${U}/a.jpg` },
    { bucket_id: "meal-photos", name: `${U}/b.jpg` },
    { bucket_id: "run-photos", name: `${U}/r/c.jpg` },
  ] });
  assertEquals(await purgeAccount(f.deps, U), "deleted");
  assertEquals(f.calls, [`claim:${U}`, `list:${U}`, "remove:meal-photos:2", "remove:run-photos:1", `list:${U}`, `finish:${U}`]);
  assertEquals(f.left(), []);
});

Deno.test("purgeAccount: cancelou, ainda no prazo ou outra execução tem-na — salta sem tocar em nada, e não é falha", async () => {
  for (const claim of ["not_due", "busy"] as const) {
    const f = fake({ claim, objects: [{ bucket_id: "body-photos", name: `${U}/x.jpg` }] });
    assertEquals(await purgeAccount(f.deps, U), "skipped");
    assertEquals(f.calls, [`claim:${U}`]);
    assertEquals(f.left().length, 1);
  }
});

Deno.test("purgeAccount: duas execuções ao mesmo tempo — a segunda recebe 'busy' e salta (skipped, não failed)", async () => {
  let claimedAt: number | null = null;
  const claimOnce = (): Promise<ClaimResult> => {
    if (claimedAt === null) { claimedAt = Date.now(); return Promise.resolve("claimed"); }
    return Promise.resolve("busy");
  };
  const a = fake(); const b = fake();
  a.deps.claim = claimOnce; b.deps.claim = claimOnce;
  const [ra, rb] = await Promise.all([purgeAccount(a.deps, U), purgeAccount(b.deps, U)]);
  assertEquals([ra, rb].sort(), ["deleted", "skipped"]);
  assertEquals(purgeSummary([ra, rb]), { deleted: 1, skipped: 1, failed: 0 });
});

Deno.test("purgeAccount: um erro a reclamar não apaga nada", async () => {
  const f = fake({ claim: "throw", objects: [{ bucket_id: "gym-photos", name: `${U}/g.jpg` }] });
  assertEquals(await purgeAccount(f.deps, U), "failed");
  assertEquals(f.calls, [`claim:${U}`]);
});

Deno.test("purgeAccount: mais de 1000 ficheiros — volta a listar na mesma execução até esvaziar", async () => {
  const objects = Array.from({ length: 2350 }, (_, i) => ({ bucket_id: "body-photos", name: `${U}/${String(i).padStart(5, "0")}.jpg` }));
  const f = fake({ objects });
  assertEquals(await purgeAccount(f.deps, U), "deleted");
  assertEquals(f.left(), []);
  assertEquals(f.calls.filter((c) => c.startsWith("list:")).length, 4); // 1000 + 1000 + 350 + vazio
  assertEquals(REMOVE_BATCH, 100);
  assertEquals(f.calls.filter((c) => c.startsWith("remove:")).length, 24); // 10 + 10 + 4
});

Deno.test("purgeAccount: uma volta que não apaga nada pára — reclamada, sem o fecho; retoma na próxima execução", async () => {
  const f = fake({ objects: [{ bucket_id: "gym-photos", name: `${U}/g.jpg` }], removeFails: true });
  assertEquals(await purgeAccount(f.deps, U), "failed");
  assert(!f.calls.some((c) => c.startsWith("finish:")), f.calls.join());
  // Na execução seguinte a conta já reclamada volta a 'claimed' (claim_account_deletion
  // retoma passados 30 min) e acaba — nunca é devolvida ao atleta.
  const again = fake({ objects: [{ bucket_id: "gym-photos", name: `${U}/g.jpg` }] });
  assertEquals(await purgeAccount(again.deps, U), "deleted");
});

Deno.test("purgeAccount: o teto de voltas por execução", () => {
  assertEquals(MAX_STORAGE_ROUNDS, 50);
});

Deno.test("purgeAccount: o fecho a falhar (ou sem a reclamação) é 'failed', e a conta volta", async () => {
  assertEquals(await purgeAccount(fake({ finish: "throw" }).deps, U), "failed");
  assertEquals(await purgeAccount(fake({ finish: false }).deps, U), "failed");
});

Deno.test("o registo: só contagens — sem user_id, ids, emails ou nomes", () => {
  const s = purgeSummary(["deleted", "deleted", "skipped", "failed"]);
  assertEquals(s, { deleted: 2, skipped: 1, failed: 1 });
  const row = purgeLogRow(s);
  assertEquals(row.user_id, null);
  assertEquals(row.level, "error");
  assertEquals(row.event, "purge_deleted_accounts");
  assertEquals(row.message, "Contas apagadas: 2 · saltadas (canceladas, no prazo ou noutra execução): 1 · a meio (retomam na próxima execução): 1");
  assertEquals(row.meta, s);
  assertEquals(purgeLogRow(purgeSummary(["deleted"])), {
    user_id: null, level: "info", event: "purge_deleted_accounts", message: "Contas apagadas: 1", meta: { deleted: 1, skipped: 0, failed: 0 },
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

Deno.test("a função: reclama, lista, e fecha pelas RPCs — sem o deleteUser da admin API", async () => {
  const src = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  for (const rpc of ["account_deletion_due", "claim_account_deletion", "account_storage_objects", "finish_account_deletion"]) {
    assert(src.includes(`sb.rpc("${rpc}"`), rpc);
  }
  assert(!src.includes("deleteUser"));
});

Deno.test("config.toml: a função entra com verify_jwt = false (a autenticação é o segredo)", async () => {
  const toml = await Deno.readTextFile(new URL("../../config.toml", import.meta.url));
  assert(/\[functions\.purge-deleted-accounts\]\r?\nverify_jwt = false/.test(toml));
});
