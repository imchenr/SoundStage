import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, stat } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { resolve } from "node:path";
import { _electron, type ElectronApplication } from "playwright-core";
const profile = await mkdtemp(resolve(".local/sound-test-"));
const file = resolve(profile, "掌声.wav");
// A quiet three-second tone exercises the local audio pipeline.
const sampleRate = 8000;
const pcm = Buffer.alloc(44 + sampleRate * 3 * 2);
pcm.write("RIFF");
pcm.writeUInt32LE(pcm.length - 8, 4);
pcm.write("WAVEfmt ", 8);
pcm.writeUInt32LE(16, 16);
pcm.writeUInt16LE(1, 20);
pcm.writeUInt16LE(1, 22);
pcm.writeUInt32LE(sampleRate, 24);
pcm.writeUInt32LE(sampleRate * 2, 28);
pcm.writeUInt16LE(2, 32);
pcm.writeUInt16LE(16, 34);
pcm.write("data", 36);
pcm.writeUInt32LE(pcm.length - 44, 40);
for (let i = 0; i < sampleRate * 3; i++)
  pcm.writeInt16LE(
    Math.round(Math.sin((i / sampleRate) * Math.PI * 880) * 300),
    44 + i * 2,
  );
await writeFile(file, pcm);
const snapshot = JSON.parse(
  gunzipSync(await readFile("tests/fixtures/go-compat.json.gz")).toString(),
).views.find((v: { role: string }) => v.role === "admin").result;
snapshot.now = Date.now();
async function launch() {
  const app = await _electron.launch({
    executablePath: process.env.APP_PATH,
    args: [
      "--user-data-dir=" + profile,
      ...(process.env.APP_PATH ? [] : ["."]),
    ],
  });
  const page = await app.firstWindow();
  await page.getByRole("button", { name: "保存并进入", exact: true }).click();
  await page.locator(".server-settings").waitFor({ state: "detached" });
  await page.route("**/api/**", (route) =>
    route.fulfill({ json: { webBackdrop: "" } }),
  );
  await page.routeWebSocket("**/ws*", (ws) =>
    ws.onMessage((message) => {
      const data = JSON.parse(message.toString());
      ws.send(
        JSON.stringify(data.t ? { pong: data.t, now: Date.now() } : snapshot),
      );
    }),
  );
  await page.evaluate(() =>
    localStorage.setItem(
      "soundstage.admin.@" + window.soundstage.base,
      "sound-test",
    ),
  );
  await page.reload();
  await page.locator(".workspace").waitFor();
  return { app, page };
}
let current: ElectronApplication;
try {
  let { app, page } = await launch();
  current = app;
  await app.evaluate(({ dialog }, selected) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [selected],
    });
  }, file);
  await page.getByRole("button", { name: "播放音效", exact: true }).click();
  await page.getByRole("button", { name: "导入本地音效", exact: true }).click();
  const play = page.getByRole("button", {
    name: "播放音效 掌声.wav",
    exact: true,
  });
  await play.waitFor();
  await page.waitForTimeout(400);
  await page.screenshot({ path: ".local/sounds-desktop.png" });
  let sounds = await page.evaluate(() => window.soundstage.sounds("list"));
  assert.equal(sounds.length, 1);
  assert.equal(
    (await stat(resolve(profile, "backgrounds", sounds[0].file))).size,
    pcm.length,
  );
  assert.equal(
    await page.evaluate(() => window.soundstage.media("../secret.wav")),
    "",
  );
  await page.getByRole("slider", { name: "音效音量" }).fill("35");
  await play.click();
  await page.getByRole("button", { name: "音效播放中", exact: true }).waitFor();
  await page.getByRole("button", { name: "关闭音效面板", exact: true }).click();
  await page.waitForTimeout(350);
  assert.equal(
    await page.getByRole("button", { name: "音效播放中", exact: true }).count(),
    1,
  );
  await page.getByRole("button", { name: "停止音效", exact: true }).click();
  await page.getByRole("button", { name: "播放音效", exact: true }).waitFor();
  await page.getByRole("button", { name: "播放音效", exact: true }).click();
  await play.click();
  await page.getByRole("button", { name: "音效播放中", exact: true }).waitFor();
  await page
    .getByRole("button", { name: "播放音效", exact: true })
    .waitFor({ timeout: 6000 });
  const stage = app.windows().find((window) => window !== page);
  await stage.waitForLoadState();
  assert(
    await stage.evaluate(() =>
      window.soundstage.sounds("list").then(
        () => false,
        () => true,
      ),
    ),
    "背投窗口不能修改本地音效",
  );
  await app.close();
  current = null;
  ({ app, page } = await launch());
  current = app;
  sounds = await page.evaluate(() => window.soundstage.sounds("list"));
  assert.equal(sounds.length, 1, "重启后音效配置保留");
  assert.equal(
    await page.evaluate(() => localStorage.getItem("soundstage.soundVolume")),
    "35",
  );
  await page.getByRole("button", { name: "播放音效", exact: true }).click();
  await page
    .getByRole("button", { name: "播放音效 掌声.wav", exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: "移除音效 掌声.wav", exact: true })
    .click();
  await page.getByText("尚未配置音效", { exact: false }).waitFor();
  assert.equal(
    (await page.evaluate(() => window.soundstage.sounds("list"))).length,
    0,
  );
  await assert.rejects(stat(resolve(profile, "backgrounds", sounds[0].file)));
  await page.getByRole("button", { name: "关闭音效面板", exact: true }).click();
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "比赛设置", exact: true })
    .click();
  await page.locator(".settings-columns").waitFor();
  await page.waitForTimeout(400);
  await page.screenshot({ path: ".local/settings-desktop.png" });
  console.log(
    "本地音效导入、播放、停止、自动结束、音量与重启恢复、移除、窗口权限检查通过，使用独立测试目录和模拟比赛状态",
  );
} finally {
  await current?.close();
}
