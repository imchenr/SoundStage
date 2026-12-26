import type { Page, WebSocketRoute } from "playwright-core";
// Run against a disposable rehearsal database. This check edits the current program.
import { _electron } from "playwright-core";
import { resolve } from "node:path";
import { mkdtemp, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
const profile = await mkdtemp(resolve(".local/media-test-"));
const executablePath = process.env.APP_PATH;
const app = await _electron.launch({
  executablePath,
  args: ["--user-data-dir=" + profile, ...(executablePath ? [] : ["."])],
});
try {
  const admin = await app.firstWindow();
  await admin.getByRole("button", { name: "保存并进入", exact: true }).click();
  admin.setDefaultTimeout(15000);
  await admin.locator("input[type=password]").fill("stage2026");
  await admin.locator(".primary").click();
  try {
    await admin.locator(".workspace").waitFor();
  } catch (error) {
    console.error(await admin.locator("body").innerText());
    await admin.screenshot({ path: ".local/media-login-failure.png" });
    throw error;
  }
  const stage = app.windows().find((p) => p !== admin);
  const video = await admin.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 180;
    const ctx = canvas.getContext("2d"),
      frames = canvas.captureStream(20);
    const audio = new AudioContext(),
      oscillator = audio.createOscillator(),
      destination = audio.createMediaStreamDestination();
    const gain = audio.createGain();
    gain.gain.value = 0.001;
    oscillator.connect(gain);
    gain.connect(destination);
    oscillator.start();
    destination.stream.getAudioTracks().forEach((t) => frames.addTrack(t));
    const recorder = new MediaRecorder(frames, { mimeType: "video/webm" }),
      chunks: Blob[] = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    const done = new Promise((ok) => (recorder.onstop = ok));
    recorder.start();
    for (let i = 0; i < 30; i++) {
      ctx.fillStyle = `rgb(20,${i * 7},120)`;
      ctx.fillRect(0, 0, 320, 180);
      await new Promise((r) => setTimeout(r, 80));
    }
    recorder.stop();
    await done;
    oscillator.stop();
    await audio.close();
    return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()));
  });
  await writeFile(profile + "/demo.webm", Buffer.from(video));
  await admin.locator(".current header button").click();
  for (const [button, file] of [
    ["上传选手照片", resolve("public/art/sea.webp")],
    ["上传背景图片", resolve("public/art/dawn.webp")],
    ["导入节目视频或图片", profile + "/demo.webm"],
  ]) {
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [file],
      });
    }, file);
    await admin.getByRole("button", { name: button, exact: true }).click();
    await admin.waitForTimeout(200);
  }
  await admin.getByText("保存节目", { exact: true }).click();
  await admin.locator(".dialog-programs .list-photo").first().waitFor();
  await admin.keyboard.press("Escape");
  await admin.getByRole("button", { name: "节目背景", exact: true }).click();
  await stage.locator(".contestant-photo").waitFor();
  const positions = await stage.evaluate(() => ({
    copy: document.querySelector(".program-copy").getBoundingClientRect().right,
    photo: document
      .querySelector<HTMLImageElement>(".contestant-photo")
      .getBoundingClientRect().left,
  }));
  assert(positions.photo > positions.copy, "节目背景照片应位于文字右侧");
  await stage.screenshot({ path: ".local/program-photo-right.png" });
  assert.equal(
    await stage
      .locator(".contestant-photo")
      .evaluate((e: HTMLImageElement) => e.naturalWidth),
    1920,
  );
  await admin
    .getByRole("button", { name: "节目视频 / 图片", exact: true })
    .click();
  await stage.locator(".performance-video").waitFor();
  await stage.waitForFunction(
    () =>
      document.querySelector<HTMLVideoElement>(".performance-video")
        ?.videoWidth === 320,
  );
  const state = await stage
    .locator(".performance-video")
    .evaluate(
      (e: HTMLVideoElement & { webkitAudioDecodedByteCount?: number }) => ({
        muted: e.muted,
        loop: e.loop,
        paused: e.paused,
        volume: e.volume,
        audio: e.webkitAudioDecodedByteCount,
      }),
    );
  assert.equal(state.muted, false);
  assert.equal(state.loop, false);
  assert.equal(state.volume, 1);
  assert.equal(await stage.locator(".overlay").count(), 0);
  assert.equal(
    await admin
      .locator(".performance-video")
      .evaluate((e: HTMLVideoElement) => e.muted),
    true,
  );
  await stage.waitForFunction(
    () => document.querySelector<HTMLVideoElement>(".performance-video")?.ended,
  );
  assert(
    (await stage
      .locator(".performance-video")
      .evaluate(
        (e: HTMLVideoElement & { webkitAudioDecodedByteCount?: number }) =>
          e.webkitAudioDecodedByteCount,
      )) > 0,
  );
  await admin.getByRole("button", { name: "节目背景", exact: true }).click();
  await stage.locator(".contestant-photo").waitFor();
  await admin
    .getByRole("button", { name: "副屏与投票入口", exact: true })
    .click();
  const entries = admin.locator(".entry");
  for (let i = 0; i < 2; i++) {
    const entry = entries.nth(i),
      value = await entry.locator("input").inputValue();
    await entry.getByRole("button", { name: "复制链接", exact: true }).click();
    assert.equal(
      await app.evaluate(({ clipboard }) => clipboard.readText()),
      value,
    );
  }
  await admin.keyboard.press("Escape");
  await admin.getByRole("navigation").getByText("评委管理").click();
  await admin
    .getByRole("button", { name: "二维码", exact: true })
    .first()
    .click();
  const link = await admin.locator(".entry input").inputValue();
  await admin.getByRole("button", { name: "复制链接", exact: true }).click();
  assert.equal(
    await app.evaluate(({ clipboard }) => clipboard.readText()),
    link,
  );
  await admin.keyboard.press("Escape");
  // Select another program and create a score so this check is independent of earlier runs.
  const scoredProgram =
    (await admin.locator(".current .now strong").textContent()) === "起风了"
      ? "海阔天空"
      : "起风了";
  await admin.getByRole("button", { name: "节目管理", exact: true }).click();
  await admin
    .locator(".dialog-programs .line")
    .filter({ hasText: scoredProgram })
    .getByRole("button", { name: "设为当前" })
    .click();
  await admin
    .locator(".dialog-confirm")
    .getByRole("button", { name: "确认", exact: true })
    .click();
  await admin.locator(".current header button").click();
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [file],
    });
  }, resolve("public/art/sea.webp"));
  await admin
    .getByRole("button", { name: "上传选手照片", exact: true })
    .click();
  await admin.waitForTimeout(200);
  const columnBounds = await admin
    .locator(".edit-columns > div")
    .evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().x));
  assert(columnBounds[1] > columnBounds[0], "节目视频设置应单独占一列");
  await admin.getByRole("button", { name: "保存节目", exact: true }).click();
  await admin.locator(".dialog-programs").waitFor();
  await admin.keyboard.press("Escape");
  await admin.locator(".shade").waitFor({ state: "hidden" });
  await admin.getByRole("button", { name: "手动录分", exact: true }).click();
  const scoreDialog = admin.locator(".dialog-manualScore");
  for (const input of await scoreDialog.locator('input[type="number"]').all()) {
    await input.fill("90");
  }
  const overwrite = scoreDialog.locator('input[type="checkbox"]');
  if (await overwrite.count()) await overwrite.check();
  await scoreDialog
    .getByRole("button", { name: "确认录入", exact: true })
    .click();
  await scoreDialog.waitFor({ state: "hidden" });
  await admin.getByRole("button", { name: "分数揭晓", exact: true }).click();
  await admin
    .locator(".dialog-reveal")
    .getByRole("button", { name: "公布分数", exact: true })
    .click();
  const confirmDialog = admin.locator(".dialog-confirm");
  const revealedPhoto = stage.locator(".score-layout .contestant-photo");
  await Promise.race([confirmDialog.waitFor(), revealedPhoto.waitFor()]);
  if (await confirmDialog.isVisible()) {
    await confirmDialog
      .getByRole("button", { name: "确认", exact: true })
      .click();
  }
  await revealedPhoto.waitFor();
  const scorePositions = await stage.evaluate(() => ({
    copy: document.querySelector(".score-copy").getBoundingClientRect().right,
    photo: document
      .querySelector<HTMLImageElement>(".contestant-photo")
      .getBoundingClientRect().left,
  }));
  assert(
    scorePositions.photo > scorePositions.copy,
    "分数揭晓照片应位于分数右侧",
  );
  await stage.screenshot({ path: ".local/reveal-photo-right.png" });
  console.log(
    "本地照片、背景、完整视频音轨解码、预览静音、无文字遮挡及三类入口复制通过",
  );
} finally {
  await app.close();
}
