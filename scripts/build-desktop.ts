import { build } from "esbuild";
import { copyFile, mkdir } from "node:fs/promises";
await mkdir("desktop-dist", { recursive: true });
await build({
  entryPoints: ["desktop/main.cts", "desktop/preload.cts"],
  outdir: "desktop-dist",
  outExtension: { ".js": ".cjs" },
  bundle: true,
  platform: "node",
  format: "cjs",
  external: ["electron", "./config.json"],
  target: "node24",
});
await copyFile("desktop/config.json", "desktop-dist/config.json");
