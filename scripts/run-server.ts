import { spawn } from "node:child_process";
import { serverBinary } from "./build-server";
const child = spawn(serverBinary, [process.argv[2] || "judge"], {
  stdio: "inherit",
  env: process.env,
});
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => child.kill(signal));
child.on("exit", (code) => process.exit(code || 0));
