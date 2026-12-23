// resend.ts: quem conta como reenvio, a espera pela primeira tentativa e a
// limpeza dos ficheiros. A substituição em si está em resendHandlers.test.ts.
import { assertEquals } from "jsr:@std/assert@1";
import { FIRST_ATTEMPT_MAX_WAIT_MS, isResend, loadSaved, removeReplacedFiles } from "./resend.ts";

Deno.test("isResend: só com resend: true, o id e sem outro modo que não o manual", () => {
  assertEquals(isResend({ resend: true, run_id: "r1" }, "run_id"), true);
  assertEquals(isResend({ resend: true, run_id: "r1", mode: "manual" }, "run_id"), true);
  for (const body of [
    { run_id: "r1" }, { resend: "true", run_id: "r1" }, { resend: true }, { resend: true, run_id: "" }, { resend: true, run_id: 3 },
    { resend: true, run_id: "r1", mode: "preview" }, { resend: true, run_id: "r1", mode: "answer" }, null,
  ]) assertEquals(isResend(body, "run_id"), false, JSON.stringify(body));
});

const NOW = Date.parse("2026-12-23T10:00:00Z");
// deno-lint-ignore no-explicit-any
function fakeSb(row: any, children: any[] = []) {
  return {
    from: (table: string) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: () => Promise.resolve({ data: row ? { ...row } : null, error: null }),
        then: (resolve: (v: unknown) => void) => resolve({ data: table === "filhas" ? children : [], error: null }),
      };
      return chain;
    },
  };
}

Deno.test("loadSaved: espera pelo comentário da primeira tentativa, com limite, e só numa linha recente", async () => {
  let t = NOW;
  const row: Record<string, unknown> = { id: "a", created_at: new Date(NOW - 5000).toISOString(), coach_notes: null };
  const clock = { nowMs: () => t, sleep: (ms: number) => Promise.resolve(void (t += ms)) };
  const base = { child: { table: "filhas", fk: "fk" }, waitForNotes: true, notFound: "não há" };

  // Nunca chega: desiste no limite e segue.
  const r = await loadSaved(fakeSb(row, [{ id: "s" }]), "t", "u", "a", {
    ...base, nowMs: clock.nowMs,
    sleep: (ms) => { t += ms; return Promise.resolve(); },
  });
  assertEquals("saved" in r && r.saved.children.length, 1);
  assertEquals(t - NOW, FIRST_ATTEMPT_MAX_WAIT_MS);

  // Chega ao fim de 3 s.
  t = NOW;
  const live = { ...row };
  const sb = { from: (table: string) => fakeSb(live, [{ id: "s" }]).from(table) };
  await loadSaved(sb, "t", "u", "a", { ...base, nowMs: clock.nowMs, sleep: (ms) => { t += ms; if (t - NOW >= 3000) live.coach_notes = "já está"; return Promise.resolve(); } });
  assertEquals(t - NOW, 3000);

  // Antiga, ou sem pedir a espera: segue logo.
  t = NOW;
  await loadSaved(fakeSb({ ...row, created_at: "2026-12-20T10:00:00Z" }), "t", "u", "a", { ...base, ...clock });
  await loadSaved(fakeSb(row), "t", "u", "a", { notFound: "não há", ...clock });
  assertEquals(t, NOW);
  assertEquals(await loadSaved(fakeSb(null), "t", "u", "a", { ...base, ...clock }), { error: "não há", status: 404 });
});

Deno.test("removeReplacedFiles: só com registo e ficheiros; uma falha não rebenta", async () => {
  const calls: string[][] = [];
  const sb = { storage: { from: () => ({ remove: (p: string[]) => { calls.push(p); return Promise.resolve({ error: { message: "não deu" } }); } }) } };
  await removeReplacedFiles(sb, "b", null);
  await removeReplacedFiles(sb, "b", { row: { photo_paths: [] }, children: [] });
  await removeReplacedFiles(sb, "b", { row: { photo_paths: ["u/1.jpg"] }, children: [] });
  assertEquals(calls, [["u/1.jpg"]]);
});
