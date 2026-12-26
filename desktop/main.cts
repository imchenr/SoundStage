import type { LocalSound } from "../shared/types";
import type { BrowserWindowConstructorOptions } from "electron";
import {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  screen,
  powerSaveBlocker,
  session,
  clipboard,
} from "electron";
const path = require("node:path");
const {
  copyFile,
  mkdir,
  readFile,
  stat,
  writeFile,
  rename,
  unlink,
} = require("node:fs/promises");
const { randomUUID } = require("node:crypto");
const { pathToFileURL } = require("node:url");
import { normalizeServerAddress } from "../shared/server-address";
// Keep profiles, local media and server settings compatible with earlier packages.
app.setName("soundstage-live");
let base: URL;
const serverConfig = path.join(app.getPath("userData"), "connection.json");
let configError = "";
let serverOperation = false;
const page = path.join(__dirname, "../dist/index.html");
const media = path.join(app.getPath("userData"), "backgrounds");
let admin: BrowserWindow, stage: BrowserWindow | null;
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");
function create(role: string, opts: BrowserWindowConstructorOptions) {
  const win = new BrowserWindow({
    ...opts,
    backgroundColor: "#0d0f14",
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      additionalArguments: [
        "--role=" + role,
        "--api=" + base.origin,
        "--media=" + pathToFileURL(media).href + "/",
      ],
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.loadFile(page, {
    query: {
      api: base.origin,
      setup: role === "admin" ? "1" : "0",
      configError,
    },
  });
  return win;
}
// Native macOS fullscreen moves the projection to another Space and depends on focus.
const simple = process.platform === "darwin";
function isFull() {
  return (
    !!stage && (simple ? stage.isSimpleFullScreen() : stage.isFullScreen())
  );
}
function status() {
  if (admin && !admin.isDestroyed())
    admin.webContents.send("status", { opened: !!stage, full: isFull() });
}
function fullscreen(full: boolean) {
  if (!stage) return;
  if (simple) stage.setSimpleFullScreen(full);
  else stage.setFullScreen(full);
  if (!full && !isFull()) windowed();
  status();
}
function windowed() {
  if (!stage) return;
  if (stage.isMaximized()) stage.unmaximize();
  const { x, y, width, height } = screen.getDisplayMatching(
    stage.getBounds(),
  ).workArea;
  const w = Math.floor(Math.min(width * 0.78, height * 1.35, 1152)),
    h = Math.round((w * 9) / 16);
  stage.setBounds({
    x: Math.round(x + (width - w) / 2),
    y: Math.round(y + (height - h) / 2),
    width: w,
    height: h,
  });
  status();
}
function output(cmd = "open") {
  if (stage) {
    if (cmd === "toggle") fullscreen(!isFull());
    else stage.show();
    return;
  }
  const secondary = screen
    .getAllDisplays()
    .find((d) => d.id !== screen.getPrimaryDisplay().id);
  const bounds = (secondary || screen.getPrimaryDisplay()).workArea;
  stage = create("stage", {
    x: bounds.x + 25,
    y: bounds.y + 30,
    width: Math.min(1024, bounds.width - 60),
    height: Math.min(576, bounds.height - 80),
    title: "声场 · 背投",
    alwaysOnTop: false,
    fullscreenable: !simple,
  });
  stage.once("ready-to-show", () => {
    if (!stage) return;
    stage.showInactive();
    if (secondary || cmd === "toggle") fullscreen(true);
    status();
  });
  stage.on("closed", () => {
    stage = null;
    status();
  });
  stage.on("enter-full-screen", status);
  stage.on("leave-full-screen", windowed);
}
ipcMain.on("shortcut", (e, key) => {
  if (e.sender === stage?.webContents && key === "Escape") fullscreen(false);
  if (
    (e.sender === stage?.webContents || e.sender === admin.webContents) &&
    key === "F11"
  )
    output("toggle");
});
ipcMain.handle("output", (e, cmd) => {
  if (e.sender === admin.webContents) output(cmd);
});
ipcMain.on("status", status);
ipcMain.handle("copy", async (e, value) => {
  if (
    e.sender !== admin?.webContents ||
    typeof value !== "string" ||
    value.length > 100000
  )
    throw Error("复制失败");
  await clipboard.writeText(value);
  return (await clipboard.readText()) === value;
});
ipcMain.handle("pick", async (e, kind = "background", token = "") => {
  if (e.sender !== admin.webContents) return;
  const extensions =
    kind === "video"
      ? ["webm", "mp4", "mov", "jpg", "jpeg", "png", "webp"]
      : ["jpg", "jpeg", "png", "webp"];
  const {
    filePaths: [file],
  } = await dialog.showOpenDialog(admin, {
    title:
      kind === "video"
        ? "选择节目视频或图片"
        : kind === "prize"
          ? "选择奖品图片"
          : kind === "photo"
            ? "选择选手照片"
            : "选择本地背景图片",
    properties: ["openFile"],
    filters: [{ name: kind === "video" ? "视频或图片" : "图片", extensions }],
  });
  if (!file) return;
  const ext = path.extname(file).slice(1).toLowerCase();
  if (!extensions.includes(ext)) return;
  if (
    !["webm", "mp4", "mov"].includes(ext) &&
    (await stat(file)).size > 12000000
  )
    throw Error("图片不能超过 12 MB");
  const id = randomUUID() + "." + (ext === "jpeg" ? "jpg" : ext);
  await mkdir(media, { recursive: true });
  await copyFile(file, path.join(media, id));
  if (kind !== "video") {
    if (!/^[a-f0-9]{64}$/.test(token)) throw Error("请先登录再上传图片");
    const result = await fetch(base.origin + "/api/media", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": (
          { jpg: "image/jpeg", png: "image/png", webp: "image/webp" } as Record<
            string,
            string
          >
        )[id.split(".").pop()],
        "X-Media-Id": id,
      },
      body: await readFile(file),
    });
    if (!result.ok)
      throw Error(
        (await result.json().catch((): null => null))?.error ||
          "图片同步服务器失败，请重试",
      );
  }
  return "local:" + id;
});
// Sound effects stay on this computer and never enter competition state.
const soundIndex = path.join(app.getPath("userData"), "sounds.json");
const audioExtensions = ["mp3", "wav", "ogg", "m4a", "aac", "flac"];
let soundOperation = Promise.resolve();
ipcMain.handle("sounds", (event, action: string, id?: string) => {
  if (event.sender !== admin?.webContents) throw Error("无权管理本地音效");
  const operation = soundOperation.then(async () => {
    let sounds: LocalSound[] = [];
    try {
      sounds = JSON.parse(await readFile(soundIndex, "utf8"));
      if (!Array.isArray(sounds)) throw Error("音效配置格式错误");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    if (action === "list") return sounds;
    if (action === "import") {
      const { filePaths } = await dialog.showOpenDialog(admin, {
        title: "选择本地音效",
        properties: ["openFile", "multiSelections"],
        filters: [{ name: "音频", extensions: audioExtensions }],
      });
      if (!filePaths.length) return sounds;
      for (const file of filePaths) {
        if (
          !audioExtensions.includes(path.extname(file).slice(1).toLowerCase())
        )
          throw Error("请选择支持的音频格式");
        if ((await stat(file)).size > 100000000)
          throw Error("单个音效不能超过 100 MB");
      }
      await mkdir(media, { recursive: true });
      const added: LocalSound[] = [];
      try {
        for (const file of filePaths) {
          const id = randomUUID();
          const name = id + path.extname(file).toLowerCase();
          await copyFile(file, path.join(media, name));
          added.push({ id, name: path.basename(file), file: name });
        }
        const next = [...sounds, ...added];
        await writeFile(soundIndex + ".tmp", JSON.stringify(next));
        await rename(soundIndex + ".tmp", soundIndex);
        return next;
      } catch (error) {
        await Promise.all(
          added.map((sound) =>
            unlink(path.join(media, sound.file)).catch(() => {}),
          ),
        );
        throw error;
      }
    }
    if (action === "remove") {
      const removed = sounds.find((sound) => sound.id === id);
      const next = sounds.filter((sound) => sound.id !== id);
      await writeFile(soundIndex + ".tmp", JSON.stringify(next));
      await rename(soundIndex + ".tmp", soundIndex);
      if (
        removed &&
        /^[a-f0-9-]{36}\.(mp3|wav|ogg|m4a|aac|flac)$/.test(removed.file)
      )
        await unlink(path.join(media, removed.file)).catch(() => {});
      return next;
    }
    throw Error("未知音效操作");
  });
  soundOperation = operation.then(
    () => {},
    () => {},
  );
  return operation;
});
ipcMain.handle("server", async (event, action: string, address: string) => {
  if (
    event.sender !== admin?.webContents ||
    event.senderFrame !== admin.webContents.mainFrame
  )
    throw Error("无权修改服务端地址");
  if (!["test", "save"].includes(action)) throw Error("未知连接配置操作");
  const origin = normalizeServerAddress(address);
  if (action === "test") {
    let response: Response;
    try {
      response = await fetch(origin + "/api/health", {
        signal: AbortSignal.timeout(5000),
        redirect: "error",
      });
    } catch {
      throw Error("连接失败，请检查服务端地址、证书和网络");
    }
    const result = await response.json().catch((): null => null);
    if (!response.ok || result?.ok !== true || result?.service !== "judge")
      throw Error(
        "此地址不是可用的评委服务，请填写控制台对应的 judge-api 地址",
      );
    return { address: origin };
  }
  if (serverOperation) throw Error("正在保存连接配置");
  serverOperation = true;
  try {
    await mkdir(path.dirname(serverConfig), { recursive: true });
    await writeFile(serverConfig + ".tmp", JSON.stringify({ api: origin }), {
      mode: 0o600,
    });
    await rename(serverConfig + ".tmp", serverConfig);
    base = new URL(origin);
    // Reload both local pages so API, WebSocket and media all change together.
    setTimeout(() => {
      void admin.loadFile(page, { query: { api: origin, setup: "0" } });
      if (stage && !stage.isDestroyed())
        void stage.loadFile(page, { query: { api: origin, setup: "0" } });
      else output();
      serverOperation = false;
    }, 100);
    return { address: origin };
  } catch (error) {
    serverOperation = false;
    throw error;
  }
});
app.whenReady().then(async () => {
  let address = process.env.SOUNDSTAGE_API || require("./config.json").api;
  try {
    address = JSON.parse(await readFile(serverConfig, "utf8")).api;
  } catch (error) {
    if (error.code !== "ENOENT")
      configError = "保存的地址配置无法读取，请重新填写";
  }
  try {
    base = new URL(normalizeServerAddress(address));
  } catch {
    base = new URL("http://127.0.0.1:4300");
    configError = "原服务端地址无效，请重新填写";
  }

  powerSaveBlocker.start("prevent-display-sleep");
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) =>
    cb(false),
  );
  admin = create("admin", {
    title: "声场 · 现场控制",
    width: 1440,
    height: 940,
    minWidth: 1024,
    minHeight: 720,
  });
  admin.once("ready-to-show", () => {
    admin.show();
  });
  admin.on("closed", () => app.quit());
});
app.on("window-all-closed", () => app.quit());
