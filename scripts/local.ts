import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { createServer } from "vite";
import { serverBinary } from "./build-server";
const run = (tool: string, ...args: string[]) =>
  execFileSync(tool, args, { stdio: "inherit" });
const pg = resolve(".local/pg"),
  port = process.env.LOCAL_PG_PORT || "55439";
mkdirSync(".local", { recursive: true });
if (!process.env.DATABASE_URL) {
  if (!existsSync(pg + "/PG_VERSION"))
    run(
      "initdb",
      "-D",
      pg,
      "--auth=trust",
      "--encoding=UTF8",
      "--locale=C",
      "-U",
      "stage",
    );
  if (spawnStatus() !== 0)
    run(
      "pg_ctl",
      "-D",
      pg,
      "-l",
      resolve(".local/postgres.log"),
      "-o",
      "-h 127.0.0.1 -p " + port + " -k /tmp",
      "-w",
      "start",
    );
  process.env.DATABASE_URL = "postgres://stage@127.0.0.1:" + port + "/postgres";
}
function spawnStatus() {
  try {
    execFileSync("pg_ctl", ["-D", pg, "status"], { stdio: "ignore" });
    return 0;
  } catch {
    return 1;
  }
}
const origin = process.env.LOCAL_ORIGIN || "http://127.0.0.1:5173";
Object.assign(process.env, {
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || "stage2026",
  DEMO_JUDGE_PASSWORD: process.env.DEMO_JUDGE_PASSWORD || "judge2026",
  SEED_DEMO: "1",
  BIND: "127.0.0.1",
  JUDGE_URL: origin + "/judge",
  SIDE_URL: origin + "/side",
  VOTE_URL: origin + "/vote",
});
run(serverBinary, "migrate");
const judgePort = Number(process.env.JUDGE_PORT || 4300),
  votePort = Number(process.env.VOTE_PORT || 4310);
const kids = ["judge", "vote"].map((role) =>
  spawn(serverBinary, [role], {
    stdio: "inherit",
    env: {
      ...process.env,
      PORT: String(role === "judge" ? judgePort : votePort),
      POOL_SIZE: process.env.POOL_SIZE || (role === "judge" ? "8" : "12"),
    },
  }),
);
const stop = () => {
  for (const child of kids) child.kill();
  process.exit();
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
for (const child of kids) child.on("exit", stop);
const proxy = (port: number) => ({
  target: "http://127.0.0.1:" + port,
  ws: true,
});
const server = await createServer({
  resolve: { dedupe: ["react", "react-dom"] },
  optimizeDeps: {
    include: [
      "react",
      "react-dom/client",
      "react/jsx-runtime",
      "antd/es/button",
      "antd/es/checkbox",
      "antd/es/config-provider",
      "antd/es/input",
      "antd/es/select",
      "antd/es/theme",
      "antd/es/modal",
      "antd/es/switch",
      "antd/locale/zh_CN",
    ],
  },
  server: {
    fs: {
      deny: [
        ".env",
        ".env.*",
        "**/.git/**",
        "**/.local/**",
        "**/internal/**",
        "**/cmd/**",
        "**/tests/fixtures/**",
        "**/backups/**",
        "**/*.dump",
        "**/*.{crt,pem,key}",
      ],
    },
    port: Number(new URL(origin).port || 5173),
    strictPort: true,
    host: new URL(origin).hostname,
    hmr: false,
    proxy: {
      "^/api/(device|vote|choice)": proxy(votePort),
      "/api": proxy(judgePort),
      "/media": proxy(judgePort),
      "^/ws[?]vote": proxy(votePort),
      "/ws": proxy(judgePort),
    },
  },
});
await server.listen();
console.log("本地彩排 " + origin);
