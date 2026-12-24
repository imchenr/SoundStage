import assert from "node:assert/strict";
import { readFileSync, mkdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { chromium, type Page, type WebSocketRoute } from "playwright-core";

// All requests and state changes are mocked. No event or audience data is created.
const origin = process.env.LOCAL_ORIGIN || "http://127.0.0.1:5173";
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ||
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
const fixtures = JSON.parse(
  gunzipSync(readFileSync("tests/fixtures/go-compat.json.gz")).toString(),
);
const base = fixtures.views.find(
  (v: { role: string }) => v.role === "admin",
).result;
const errors: string[] = [];
const image = "server:11111111-1111-4111-8111-111111111111.png";
const picture = readFileSync("public/art/sea.webp");
const commands: any[] = [];
let uploads = 0;
const context = await browser.newContext();
await context.addInitScript(() => {
  localStorage.setItem("soundstage.admin.", "appearance-test");
  localStorage.setItem("soundstage.judge.J01", "appearance-test");
});
await context.route("**/api/**", async (route) => {
  const path = new URL(route.request().url()).pathname;
  if (path === "/api/control") commands.push(route.request().postDataJSON());
  if (path === "/api/media") uploads++;
  const json: unknown =
    path === "/api/device"
      ? { token: "appearance-device", number: "000123" }
      : path === "/api/choice"
        ? { choice: null }
        : path === "/api/media"
          ? { media: image }
          : path === "/api/appearance"
            ? { webBackdrop: image, webBackdropFit: "height" }
            : { ok: true };
  await route.fulfill({ json });
});
await context.route("**/media/**", (route) =>
  route.fulfill({ contentType: "image/webp", body: picture }),
);
mkdirSync(".local/appearance", { recursive: true });
async function open(path: string, data: any, width = 390, height = 844) {
  const page = await context.newPage();
  await page.setViewportSize({ width, height });
  page.setDefaultTimeout(10000);
  page.on("pageerror", (e) => errors.push(e.message));
  let socket: WebSocketRoute;
  await page.routeWebSocket("**/ws*", (ws) => {
    socket = ws;
    ws.onMessage((message) => {
      const value = JSON.parse(message.toString());
      ws.send(
        JSON.stringify(value.t ? { pong: value.t, now: Date.now() } : data),
      );
    });
  });
  await page.goto(origin + path);
  return {
    page,
    update: async (data: any) => {
      socket.send(JSON.stringify(data));
      await page.waitForTimeout(100);
    },
  };
}
async function fillGeometry(page: Page, mode: "width" | "height") {
  await page.locator(".bg.fit-" + mode).waitFor();
  await page.waitForFunction(() =>
    [...document.querySelectorAll<HTMLImageElement>(".bg:not(.ambient)")].every(
      (i) => i.complete && i.naturalWidth > 0,
    ),
  );
  const g = await page
    .locator(".bg.fit-" + mode)
    .evaluate((node: HTMLImageElement) => {
      const r = node.getBoundingClientRect();
      const p = node.parentElement.getBoundingClientRect();
      return {
        w: r.width,
        h: r.height,
        pw: p.width,
        ph: p.height,
        ratio: node.naturalWidth / node.naturalHeight,
        cx: r.x + r.width / 2,
        cy: r.y + r.height / 2,
        px: p.x + p.width / 2,
        py: p.y + p.height / 2,
      };
    });
  assert(
    Math.abs(mode === "width" ? g.w - g.pw : g.h - g.ph) < 1,
    JSON.stringify(g),
  );
  assert(
    Math.abs(g.w / g.h - g.ratio) < 0.01,
    "background must preserve aspect ratio",
  );
  assert(
    Math.abs(g.cx - g.px) < 1 && Math.abs(g.cy - g.py) < 1,
    "background must be centered",
  );
}
try {
  const mobile = {
    ...base,
    now: Date.now(),
    ends: 0,
    webBackdrop: image,
    webBackdropFit: "width",
    webLeftImage: image,
    webRightImage: image,
    webBottomImage: image,
    own: null,
    pending: null,
    dimensions: [],
    scoring: true,
    scale: 100,
  };
  for (const role of ["vote", "judge"]) {
    const { page, update } = await open(
      role === "vote" ? "/vote" : "/judge?id=J01",
      mobile,
    );
    await page.locator(".cover").waitFor();
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [430, 932],
      [844, 390],
    ]) {
      await page.setViewportSize({ width, height });
      await fillGeometry(page, "width");
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        "no horizontal overflow",
      );
      const positions = await page.evaluate(() => {
        const card = document
          .querySelector(".mobile > .card")
          .getBoundingClientRect();
        const left = document
          .querySelector(".web-image-left")
          .getBoundingClientRect();
        const bottom = document
          .querySelector(".web-image-bottom")
          .getBoundingClientRect();
        return {
          top: card.top,
          headerEnd: left.bottom,
          end: card.bottom,
          bottom: bottom.top,
        };
      });
      assert(
        positions.top >= positions.headerEnd &&
          positions.end <= positions.bottom,
        JSON.stringify(positions),
      );
    }
    await update({ ...mobile, webBackdropFit: "height" });
    await fillGeometry(page, "height");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: `.local/appearance/${role}.png`,
      fullPage: true,
    });
    await page.close();
  }
  const side = {
    ...base,
    now: Date.now(),
    scene: undefined,
    main: false,
    voteScene: true,
    webBackdrop: image,
    webBackdropFit: "height",
    webLeftImage: image,
    webRightImage: image,
    webBottomImage: image,
  };
  const { page: sidePage, update: updateSide } = await open(
    "/side",
    side,
    1920,
    1080,
  );
  await sidePage.locator(".qr").waitFor();
  assert.equal(await sidePage.locator(".stage-images img").count(), 3);
  await fillGeometry(sidePage, "height");
  await updateSide({ ...side, main: true });
  await sidePage.locator(".overlay.main").waitFor();
  assert.equal(
    await sidePage.locator(".stage img:not(.bg)").count(),
    3,
    "no duplicated side images",
  );
  // Desktop projection and side screen share a 4% horizontal logo inset at every size.
  const { page: stagePage } = await open(
    "/stage",
    {
      ...base,
      now: Date.now(),
      scene: "main",
      mainLeftImage: image,
      mainRightImage: image,
    },
    1920,
    1080,
  );
  await stagePage.locator(".main-left img").waitFor();
  for (const [width, height] of [
    [1920, 1080],
    [1280, 720],
    [900, 700],
  ]) {
    await stagePage.setViewportSize({ width, height });
    await sidePage.setViewportSize({ width, height });
    const inset = async (page: Page, left: string, right: string) =>
      page.evaluate(
        ({ left, right }) => {
          const stage = document
            .querySelector(".stage")
            .getBoundingClientRect();
          const l = document.querySelector(left).getBoundingClientRect();
          const r = document.querySelector(right).getBoundingClientRect();
          return [
            (l.left - stage.left) / stage.width,
            (stage.right - r.right) / stage.width,
          ];
        },
        { left, right },
      );
    const desktop = await inset(stagePage, ".main-left img", ".main-right img");
    const sideInsets = await inset(
      sidePage,
      ".web-image-left",
      ".web-image-right",
    );
    for (let i = 0; i < 2; i++) {
      assert(
        Math.abs(desktop[i] - 0.04) < 0.001,
        "desktop logo inset must be 4%",
      );
      assert(
        Math.abs(desktop[i] - sideInsets[i]) < 0.001,
        "desktop and side logo margins must match",
      );
    }
  }
  await stagePage.screenshot({
    path: ".local/appearance/stage-logo-margins.png",
  });
  await stagePage.close();
  await sidePage.screenshot({ path: ".local/appearance/side.png" });
  const { page: admin } = await open(
    "/",
    { ...base, now: Date.now() },
    1440,
    900,
  );
  await admin.getByRole("navigation").getByText("比赛设置").click();
  const settings = admin.locator(".dialog-settings");
  const vote = settings
    .locator("details")
    .filter({ has: admin.locator("summary", { hasText: "观众端" }) });
  const sideSettings = settings
    .locator("details")
    .filter({ has: admin.locator("summary", { hasText: "副屏" }) });
  const judge = settings
    .locator("details")
    .filter({ has: admin.locator("summary", { hasText: "评委端" }) });
  assert.equal(await settings.locator("details").count(), 3);
  // Browser uploads exercise all four audience fields plus independent side and judge backgrounds.
  for (let i = 0; i < 4; i++)
    await vote.locator("input[type=file]").nth(i).setInputFiles({
      name: "background.webp",
      mimeType: "image/webp",
      buffer: picture,
    });
  await sideSettings.locator("summary").click();
  await sideSettings.locator("input[type=file]").first().setInputFiles({
    name: "side.webp",
    mimeType: "image/webp",
    buffer: picture,
  });
  await judge.locator("summary").click();
  await judge.locator("input[type=file]").first().setInputFiles({
    name: "judge.webp",
    mimeType: "image/webp",
    buffer: picture,
  });
  await judge.locator(".ant-select").click();
  await admin
    .getByText("按高度填充（等比缩放）", { exact: true })
    .last()
    .click();
  await settings.getByRole("button", { name: "保存设置", exact: true }).click();
  await admin.waitForTimeout(100);
  const config = commands.at(-1).config;
  assert.equal(config.voteAppearance.backdrop, image);
  assert.equal(config.voteAppearance.leftImage, image);
  assert.equal(config.voteAppearance.rightImage, image);
  assert.equal(config.voteAppearance.bottomImage, image);
  assert.equal(config.judgeAppearance.fit, "height");
  assert.equal(config.sideAppearance.backdrop, image);
  assert.equal(config.mainLeftImage, base.config.mainLeftImage);
  assert.equal(uploads, 6);
  assert.deepEqual(errors, []);
  console.log(
    "Independent appearance UI passed. Checked mobile width and height fill, image spacing, side overlay, settings uploads and independent save.",
  );
} finally {
  await browser.close();
}
