/**
 * Own the model in a separate process. Node closes the IPC channel even when
 * the voice server crashes or receives SIGKILL and cannot run cleanup handlers.
 */
import { spawn } from "node:child_process";

const [command, ...args] = process.argv.slice(2);
const child = spawn(command, args, { stdio: ["ignore", "ignore", "inherit"] });

let deadline;
function stop() {
  if (deadline || !child.pid) return;
  child.kill("SIGTERM");
  deadline = setTimeout(() => child.kill("SIGKILL"), 3000);
}

process.once("disconnect", stop);
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, stop);
if (!process.connected) stop();

child.on("error", (error) => {
  console.error(error.code === "ENOENT" ? `${command} is not installed. Run: brew install llama.cpp` : error.message);
});
child.on("close", (code) => {
  clearTimeout(deadline);
  process.exit(code ?? 1);
});
