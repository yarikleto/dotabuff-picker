import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { test } from "node:test";

test("losing the voice server's IPC connection stops the model", { timeout: 10000 }, async (t) => {
  const supervisor = fork(
    new URL("./voice-engine.mjs", import.meta.url),
    [process.execPath, "-e", "console.error(process.pid); setInterval(() => {}, 1000)"],
    { silent: true },
  );
  t.after(() => {
    if (supervisor.connected) supervisor.disconnect();
  });
  const [output] = await once(supervisor.stderr, "data");
  const pid = Number(output);
  assert.ok(Number.isInteger(pid) && pid > 0);
  process.kill(pid, 0);
  const closed = once(supervisor, "exit");
  supervisor.disconnect();
  await closed;
  assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
});
