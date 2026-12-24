import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve, join } from "node:path";
import { extractFile, listPackage } from "@electron/asar";
import { desktopAPIAddress } from "../shared/desktop-build";

const suffix = process.arch === "arm64" ? "-arm64" : "";
const app =
  process.platform === "darwin"
    ? resolve(`release/mac${suffix}/Soundstage.app`)
    : resolve(
        process.platform === "win32"
          ? `release/win${suffix}-unpacked`
          : `release/linux${suffix}-unpacked`,
      );
const executable =
  process.platform === "darwin"
    ? join(app, "Contents/MacOS/Soundstage")
    : join(app, process.platform === "win32" ? "Soundstage.exe" : "Soundstage");
const asar =
  process.platform === "darwin"
    ? join(app, "Contents/Resources/app.asar")
    : join(app, "resources/app.asar");
assert(existsSync(executable), `找不到客户端可执行文件 ${executable}`);
const files = listPackage(asar, { isPack: false }).map((name) =>
  name.replaceAll("\\", "/"),
);
for (const file of [
  "/desktop-dist/main.cjs",
  "/desktop-dist/preload.cjs",
  "/dist/index.html",
])
  assert(files.includes(file), `安装包缺少 ${file}`);
for (const file of files)
  assert(
    !/(^|\/)(?:\.env(?:\.|$)|\.local|internal|cmd|node_modules|operator-credentials\.txt|connection\.json|sounds\.json)(\/|$)/.test(
      file,
    ),
    `安装包包含非发布文件 ${file}`,
  );
const pkg = JSON.parse(extractFile(asar, "package.json").toString());
assert.equal(pkg.name, "soundstage-live", "保留原应用名称和 userData 目录");
assert(!pkg.dependencies && !pkg.devDependencies && !pkg.scripts);
const config = JSON.parse(
  extractFile(asar, "desktop-dist/config.json").toString(),
);
assert.equal(config.api, desktopAPIAddress(process.env.SOUNDSTAGE_API));
execFileSync(process.execPath, ["--import", "tsx", "scripts/check-server.ts"], {
  stdio: "inherit",
  env: { ...process.env, APP_PATH: executable },
});
console.log("安装包内容、默认地址、历史配置目录和双窗口启动验证通过");
