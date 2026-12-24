import { normalizeServerAddress } from "./server-address";

export const desktopPlatforms = ["mac", "win", "linux"] as const;
export const desktopArchitectures = ["x64", "arm64"] as const;
export type DesktopPlatform = (typeof desktopPlatforms)[number];
export type DesktopArch = (typeof desktopArchitectures)[number];
export const desktopTargets = {
  mac: ["dmg", "zip"],
  win: ["nsis", "zip"],
  linux: ["AppImage", "deb"],
} as const;

export function desktopBuildOptions(
  args: string[],
  hostPlatform: string = process.platform,
  hostArch: string = process.arch,
) {
  const host = { darwin: "mac", win32: "win", linux: "linux" }[hostPlatform];
  let platform = host as DesktopPlatform;
  let arch = hostArch as DesktopArch;
  let unpacked = false;
  let selectedPlatform = false;
  let selectedArch = false;
  for (const arg of args) {
    if (desktopPlatforms.some((p) => arg === `--${p}`)) {
      if (selectedPlatform) throw Error("一次构建只能选择一种操作系统");
      platform = arg.slice(2) as DesktopPlatform;
      selectedPlatform = true;
    } else if (desktopArchitectures.some((a) => arg === `--${a}`)) {
      if (selectedArch) throw Error("一次构建只能选择一种架构");
      arch = arg.slice(2) as DesktopArch;
      selectedArch = true;
    } else if (arg === "--dir") {
      unpacked = true;
    } else {
      throw Error(`不支持的打包参数 ${arg}`);
    }
  }
  if (!desktopPlatforms.includes(platform)) throw Error("不支持当前操作系统");
  if (!desktopArchitectures.includes(arch))
    throw Error("只支持 x64 和 ARM64 架构");
  if (platform === "mac" && host !== "mac")
    throw Error("macOS 安装包需要在 macOS 上构建");
  return { platform, arch, unpacked };
}

export function desktopMetadata(pkg: Record<string, unknown>) {
  const { name, version, description, author, main } = pkg;
  if (
    typeof version !== "string" ||
    !/^\d+\.\d+\.\d+(?:-[\da-zA-Z.-]+)?$/.test(version)
  )
    throw Error("package.json 中的版本号无效");
  return {
    name,
    version,
    description,
    author,
    main,
    private: true,
    type: "module",
  };
}

export function desktopAPIAddress(value?: string) {
  return normalizeServerAddress(value || "http://127.0.0.1:4300");
}
