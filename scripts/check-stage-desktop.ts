import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, stat } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { resolve } from "node:path";
import { _electron } from "playwright-core";

// Native file import and projection regression, with every event request mocked.
const profile = await mkdtemp(resolve(".local/stage-desktop-"));
const fixture = JSON.parse(
  gunzipSync(await readFile("tests/fixtures/go-compat.json.gz")).toString(),
);
const base = fixture.views.find(
  (v: { role: string }) => v.role === "admin",
).result;
Object.assign(base, {
  now: Date.now(),
  ends: 0,
  scene: "main",
  mainTitle: "年度音乐盛典",
  backgroundEffect: "particles",
});
const app = await _electron.launch({
  args: ["--user-data-dir=" + profile, "."],
});
const errors: string[] = [];
try {
  const context = app.context();
  const sockets = new Map<string, (data: any) => void>();
  let uploads = 0;
  await context.route("**/api/**", (route) => {
    if (route.request().url().endsWith("/api/media")) uploads++;
    return route.fulfill({ json: { webBackdrop: "", ok: true } });
  });
  await context.routeWebSocket("**/ws*", (ws) => {
    ws.onMessage((raw) => {
      const message = JSON.parse(raw.toString());
      if (message.role)
        sockets.set(message.role, (data) => ws.send(JSON.stringify(data)));
      ws.send(
        JSON.stringify(message.t ? { pong: message.t, now: Date.now() } : base),
      );
    });
  });
  const admin = await app.firstWindow();
  admin.on("pageerror", (error) => errors.push(error.message));
  await admin.getByRole("button", { name: "保存并进入", exact: true }).click();
  await admin.locator(".server-settings").waitFor({ state: "detached" });
  await admin.evaluate(() =>
    localStorage.setItem(
      "soundstage.admin.@" + window.soundstage.base,
      "stage-desktop-test",
    ),
  );
  await admin.reload();
  await admin.locator(".workspace").waitFor();
  const stage =
    app.windows().find((page) => page !== admin) ||
    (await app.waitForEvent("window"));
  stage.on("pageerror", (error) => errors.push(error.message));
  await stage.locator(".main-title").waitFor();
  assert.equal(await stage.locator(".main-title").innerText(), "年度音乐盛典");
  assert.equal(await stage.locator(".effect-particles i").count(), 24);

  async function pick(file: string) {
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async (_window: any, options?: any) => {
        (globalThis as any).stagePickerOptions = options;
        return { canceled: false, filePaths: [file] };
      };
    }, file);
    return admin.evaluate(() => window.soundstage.pick("video", ""));
  }
  const selected = await pick(resolve("public/art/sea.webp"));
  assert.match(selected, /^local:[a-f0-9-]{36}\.webp$/);
  assert.equal(
    (await stat(resolve(profile, "backgrounds", selected.slice(6)))).size,
    (await stat("public/art/sea.webp")).size,
  );
  const options = await app.evaluate(
    () => (globalThis as any).stagePickerOptions,
  );
  for (const extension of ["jpg", "jpeg", "png", "webp", "mp4", "webm", "mov"])
    assert(options.filters[0].extensions.includes(extension));
  for (const send of sockets.values())
    send({ ...base, scene: "video", video: selected });
  await stage.waitForFunction(
    () =>
      document.querySelector<HTMLImageElement>(".performance-image")
        ?.naturalWidth === 1920,
  );
  assert.equal(
    await stage.locator(".overlay, .stage-effects, video").count(),
    0,
  );
  assert.equal(uploads, 0, "local presentation image stays local");

  const large = resolve(profile, "too-large.png");
  await writeFile(large, Buffer.alloc(12000001));
  await assert.rejects(() => pick(large), /12 MB/);

  // Generate a silent test clip from canvas frames, without external media.
  const bytes = await admin.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 180;
    const stream = canvas.captureStream(15);
    const recorder = new MediaRecorder(stream, { mimeType: "video/webm" });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => chunks.push(event.data);
    const finished = new Promise<void>(
      (done) => (recorder.onstop = () => done()),
    );
    recorder.start();
    for (let i = 0; i < 12; i++) {
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = i % 2 ? "#254f72" : "#38674f";
      ctx.fillRect(0, 0, 320, 180);
      await new Promise((done) => setTimeout(done, 70));
    }
    recorder.stop();
    await finished;
    stream.getTracks().forEach((track) => track.stop());
    return [...new Uint8Array(await new Blob(chunks).arrayBuffer())];
  });
  const clip = resolve(profile, "test.webm");
  await writeFile(clip, Buffer.from(bytes));
  const video = await pick(clip);
  for (const send of sockets.values()) send({ ...base, scene: "video", video });
  await stage.waitForFunction(
    () =>
      document.querySelector<HTMLVideoElement>(".performance-video")
        ?.videoWidth === 320,
  );
  assert.equal(
    await stage
      .locator(".performance-video")
      .evaluate((node: HTMLVideoElement) => node.muted),
    false,
  );
  assert.equal(
    await admin
      .locator(".performance-video")
      .evaluate((node: HTMLVideoElement) => node.muted),
    true,
  );
  assert.equal(
    await stage.locator(".overlay, .stage-effects, .performance-image").count(),
    0,
  );
  await stage.waitForFunction(
    () => document.querySelector<HTMLVideoElement>(".performance-video")?.ended,
  );
  assert.equal(
    await stage
      .locator(".performance-video")
      .evaluate((node: HTMLVideoElement) => node.loop),
    false,
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS native image/video import, size limit, local persistence, unobstructed projection, preview mute and video final frame; no event writes",
  );
} finally {
  await app.close();
}
