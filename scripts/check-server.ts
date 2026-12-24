import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { _electron, type ElectronApplication } from "playwright-core";
import { normalizeServerAddress } from "../shared/server-address";

for (const value of [
  "",
  "wrong",
  "http://example.com",
  "https://user:pass@example.com",
  "https://example.com/api",
  "https://example.com?x=1",
  "https://example.com/#x",
  "file:///etc/passwd",
  "https://example.com\\api",
]) {
  assert.throws(() => normalizeServerAddress(value), value);
}
assert.equal(
  normalizeServerAddress(" https://JUDGE.example.com:8443/ "),
  "https://judge.example.com:8443",
);
assert.equal(
  normalizeServerAddress("http://localhost:4300"),
  "http://localhost:4300",
);
await mkdir(resolve(".local"), { recursive: true });
const profile = await mkdtemp(resolve(".local/server-test-"));
const requests: string[] = [];
async function mock(
  service: string,
): Promise<{ server: Server; origin: string }> {
  const server = createServer((req, res) => {
    requests.push(service + " " + req.url);
    assert.equal(req.url, "/api/health", "地址配置不得发送登录凭证或比赛请求");
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: true, service }));
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  return {
    server,
    origin: "http://127.0.0.1:" + (server.address() as { port: number }).port,
  };
}
const judge = await mock("judge");
const vote = await mock("vote");
let app: ElectronApplication;
async function launch() {
  app = await _electron.launch({
    executablePath: process.env.APP_PATH,
    args: [
      "--user-data-dir=" + profile,
      ...(process.env.APP_PATH ? [] : ["."]),
    ],
  });
  assert.equal(
    await app.evaluate(({ app }) => app.getName()),
    "soundstage-live",
  );
  if (process.env.APP_PATH) {
    assert(await app.evaluate(({ app }) => app.isPackaged));
    assert.equal(await app.evaluate(() => process.arch), process.arch);
    assert.equal(await app.evaluate(() => process.platform), process.platform);
  }
  assert.equal(
    await app.evaluate(({ app }) => app.getPath("userData")),
    profile,
    "使用隔离的测试目录，不读取现场用户配置",
  );
  await app.context().routeWebSocket("**/ws*", () => {});
  const page = await app.firstWindow();
  page.setDefaultTimeout(8000);
  await page
    .getByRole("heading", { name: "服务端地址", exact: true })
    .waitFor();
  await page.route("**/api/**", (route) =>
    route.fulfill({ json: { webBackdrop: "" } }),
  );
  return page;
}
try {
  let page = await launch();
  assert.equal(app.windows().length, 1, "启动配置完成前不打开背投");
  await page
    .getByRole("textbox", { name: "服务端地址", exact: true })
    .fill("https://judge.example.com/api");
  await page.getByRole("button", { name: "保存并进入", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "不要包含" }).waitFor();
  await page
    .getByRole("textbox", { name: "服务端地址", exact: true })
    .fill(vote.origin);
  await page.getByRole("button", { name: "测试连接", exact: true }).click();
  await page
    .getByRole("status")
    .filter({ hasText: "不是可用的评委服务" })
    .waitFor();
  await page
    .getByRole("textbox", { name: "服务端地址", exact: true })
    .fill(judge.origin);
  await page.getByRole("button", { name: "测试连接", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "连接成功" }).waitFor();
  await page.screenshot({ path: ".local/server-settings.png" });
  await page.getByRole("button", { name: "保存并进入", exact: true }).click();
  await page
    .getByRole("heading", { name: "操作员登录", exact: true })
    .waitFor();
  assert.equal(await page.evaluate(() => window.soundstage.base), judge.origin);
  assert.deepEqual(
    JSON.parse(await readFile(resolve(profile, "connection.json"), "utf8")),
    { api: judge.origin },
  );
  const stage =
    app.windows().find((w) => w !== page) ||
    (await app.waitForEvent("window", { timeout: 15000 }));
  await stage.waitForLoadState();
  await stage.waitForFunction(() => !!window.soundstage);
  assert.equal(
    await stage.evaluate(() => window.soundstage.base),
    judge.origin,
  );
  assert(
    await stage.evaluate(() =>
      window.soundstage.server("save", "http://127.0.0.1:4300").then(
        () => false,
        () => true,
      ),
    ),
    "背投不能修改地址",
  );
  // A credential belonging to the first origin must never be reused for the next one.
  await page.evaluate(() =>
    localStorage.setItem(
      "soundstage.admin.@" + window.soundstage.base,
      "first-server-token",
    ),
  );
  await page
    .getByRole("button", { name: "配置服务端地址", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "服务端地址", exact: true })
    .fill("http://127.0.0.1:1");
  await page.getByRole("button", { name: "测试连接", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "连接失败" }).waitFor();
  await page.getByRole("button", { name: "取消", exact: true }).click();
  assert.equal(await page.evaluate(() => window.soundstage.base), judge.origin);
  await page
    .getByRole("button", { name: "配置服务端地址", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "服务端地址", exact: true })
    .fill("http://127.0.0.1:2");
  await page.getByRole("button", { name: "保存并进入", exact: true }).click();
  await page.waitForFunction(
    () => window.soundstage.base === "http://127.0.0.1:2",
  );
  await page
    .getByRole("heading", { name: "操作员登录", exact: true })
    .waitFor();
  await stage.waitForFunction(
    () => window.soundstage.base === "http://127.0.0.1:2",
  );
  await app.close();
  app = null;
  page = await launch();
  assert.equal(
    await page
      .getByRole("textbox", { name: "服务端地址", exact: true })
      .inputValue(),
    "http://127.0.0.1:2",
  );
  await app.close();
  app = null;
  await writeFile(resolve(profile, "connection.json"), "invalid-json");
  page = await launch();
  await page.getByRole("status").filter({ hasText: "配置无法读取" }).waitFor();
  assert(
    requests.includes("judge /api/health") &&
      requests.includes("vote /api/health"),
  );
  console.log(
    "启动配置、地址校验、连接测试、保存恢复、双窗口切换、凭证隔离、背投权限和损坏配置恢复通过，未写入比赛数据",
  );
} finally {
  await app?.close();
  await Promise.all(
    [judge, vote].map(
      ({ server }) => new Promise<void>((ok) => server.close(() => ok())),
    ),
  );
}
