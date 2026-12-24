import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
mkdirSync(".local/bin", { recursive: true });
export const serverBinary = resolve(
  ".local/bin/soundstage" + (process.platform === "win32" ? ".exe" : ""),
);
execFileSync(
  "go",
  ["build", "-trimpath", "-o", serverBinary, "./cmd/soundstage"],
  { stdio: "inherit" },
);
