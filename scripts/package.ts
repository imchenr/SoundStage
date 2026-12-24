import { build, Platform, Arch, type Configuration } from "electron-builder";
import { cp, mkdir, mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import {
  desktopAPIAddress,
  desktopBuildOptions,
  desktopMetadata,
  desktopTargets,
} from "../shared/desktop-build";

const { platform, arch, unpacked } = desktopBuildOptions(process.argv.slice(2));
const api = desktopAPIAddress(process.env.SOUNDSTAGE_API);
const signed = process.env.SOUNDSTAGE_SIGN === "1";
if (
  process.env.SOUNDSTAGE_SIGN &&
  !["0", "1"].includes(process.env.SOUNDSTAGE_SIGN)
)
  throw Error("SOUNDSTAGE_SIGN 只能为 0 或 1");
if (signed && platform === "linux") throw Error("Linux 构建不使用代码签名参数");
if (signed) {
  for (const name of [
    "CSC_LINK",
    "CSC_KEY_PASSWORD",
    ...(platform === "mac"
      ? ["APPLE_ID", "APPLE_APP_SPECIFIC_PASSWORD", "APPLE_TEAM_ID"]
      : []),
  ])
    if (!process.env[name]) throw Error(`已启用签名，缺少环境变量 ${name}`);
}
process.env.CSC_IDENTITY_AUTO_DISCOVERY = signed ? "true" : "false";
// Never discover publisher tokens or upload an installer implicitly.

const template = JSON.parse(
  await readFile("electron-builder.json", "utf8"),
) as Configuration;
const pkg = JSON.parse(await readFile("package.json", "utf8"));
const electronVersion = JSON.parse(
  await readFile("node_modules/electron/package.json", "utf8"),
).version;
const staging = await mkdtemp(join(tmpdir(), "soundstage-package-"));
try {
  for (const folder of ["desktop-dist", "dist"])
    await cp(folder, join(staging, folder), { recursive: true });
  await writeFile(
    join(staging, "desktop-dist/config.json"),
    JSON.stringify({ api }),
  );
  await writeFile(
    join(staging, "package.json"),
    JSON.stringify(desktopMetadata(pkg), null, 2),
  );
  await mkdir(join(staging, "node_modules"));
  const config: Configuration = {
    ...template,
    directories: {
      app: staging,
      output: resolve("release"),
      buildResources: resolve("build"),
    },
    electronVersion,
    forceCodeSigning: signed,
    extraMetadata: {
      homepage: process.env.SOUNDSTAGE_HOMEPAGE || pkg.homepage || api,
    },
    win: {
      ...template.win,
      icon: resolve("build/icon.ico"),
      signExecutable: signed,
    },
    linux: { ...template.linux, icon: resolve("build/icon.png") },
    mac: {
      ...template.mac,
      icon: resolve("build/icon.icns"),
      ...(platform === "mac" && signed
        ? { identity: undefined, hardenedRuntime: true, notarize: true }
        : {}),
    },
    dmg: { ...template.dmg, sign: signed },
    ...(process.env.SOUNDSTAGE_ELECTRON_DIST
      ? { electronDist: resolve(process.env.SOUNDSTAGE_ELECTRON_DIST) }
      : {}),
  };
  const targetPlatform = {
    mac: Platform.MAC,
    win: Platform.WINDOWS,
    linux: Platform.LINUX,
  }[platform];
  const targetArch = arch === "arm64" ? Arch.arm64 : Arch.x64;
  const targets = unpacked ? ["dir"] : [...desktopTargets[platform]];
  console.log(
    `构建 Soundstage ${pkg.version} ${platform} ${arch}${signed ? "（启用发布签名）" : "（未使用发布证书）"}`,
  );
  const artifacts = await build({
    projectDir: staging,
    config,
    targets: targetPlatform.createTarget(targets, targetArch),
    publish: "never",
  });
  for (const artifact of artifacts) console.log(artifact);
} finally {
  await rm(staging, { recursive: true, force: true });
}
