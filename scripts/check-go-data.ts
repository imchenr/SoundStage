import assert from "node:assert/strict";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { gunzipSync } from "node:zlib";
import pg from "pg";
import WebSocket from "ws";
import type {
  EventState,
  AdminSnapshot,
  MobileSnapshot,
} from "../shared/types";
const sourceURL = process.env.TEST_DATABASE_URL;
if (!sourceURL) throw Error("请设置 TEST_DATABASE_URL，测试仅在随机新库运行");
const database = "go_compat_" + randomUUID().replaceAll("-", "");
const source = new pg.Client({ connectionString: sourceURL });
const conn = new URL(sourceURL);
conn.pathname = "/" + database;
const fixture = JSON.parse(
  await readFile("tests/fixtures/legacy-auth.json", "utf8"),
);
const fixtures = JSON.parse(
  gunzipSync(await readFile("tests/fixtures/go-compat.json.gz")).toString(),
) as { base: EventState };
const mediaDir = await mkdtemp(join(tmpdir(), "soundstage-go-compat-"));
const env = {
  ...process.env,
  DATABASE_URL: String(conn),
  MEDIA_DIR: mediaDir,
  SEED_DEMO: "1",
  ADMIN_PASSWORD: "unused-password",
  DEMO_JUDGE_PASSWORD: "unused-password",
  BIND: "127.0.0.1",
};
const binary = resolve(
  ".local/bin/soundstage" + (process.platform === "win32" ? ".exe" : ""),
);
const children: ChildProcess[] = [];
await source.connect();
await source.query("CREATE DATABASE " + database);
const db = new pg.Client({ connectionString: String(conn) });
try {
  await db.connect();
  // Install the exact SQL schema retained from the previous TypeScript release.
  await db.query(await readFile("internal/backend/schema.sql", "utf8"));
  const s = structuredClone(fixtures.base),
    live = structuredClone(fixtures.base);
  live.epoch = randomUUID();
  s.current = s.programs[2].id;
  s.scene = "scoring";
  s.ends = 0;
  s.config.mainLeft = "旧版主办方";
  s.config.mainRightImage = "server:12345678-1234-1234-1234-123456789012.png";
  s.voteAdjustments[s.current] = { likes: 7, dislikes: 2 };
  s.lottery.prizes = [
    {
      id: randomUUID(),
      title: "旧版奖项",
      name: "旧版奖品",
      image: "",
      count: 1,
    },
  ];
  s.lottery.history = [
    {
      id: randomUUID(),
      title: "旧版奖项",
      prize: s.lottery.prizes[0],
      count: 1,
      repeat: false,
      eligible: 1,
      status: "finished",
      startedAt: 1000,
      finishedAt: 2000,
      winners: ["000042"],
    },
  ];
  await db.query(
    "INSERT INTO judge.live(mode,body,rev) VALUES('rehearsal',$1,17)",
    [JSON.stringify({ rehearsal: s, live })],
  );
  await db.query(
    "INSERT INTO vote.gate(epoch,program,deadline,editable) VALUES($1,$2,0,false)",
    [s.epoch, s.current],
  );
  await db.query(
    "INSERT INTO judge.accounts VALUES('admin','admin',$1,0,null)",
    [fixture.adminHash],
  );
  for (const j of s.judges)
    await db.query(
      "INSERT INTO judge.accounts VALUES('rehearsal',$1,$2,0,null)",
      [j.id, fixture.hash],
    );
  await db.query(
    "INSERT INTO judge.sessions VALUES($1,'admin','admin',now()+interval '12 hours')",
    [fixture.adminDigest],
  );
  await db.query("INSERT INTO vote.devices(token,audience_no) VALUES($1,42)", [
    fixture.deviceDigest,
  ]);
  await db.query(
    "SELECT setval(pg_get_serial_sequence('vote.devices','audience_no'),42)",
  );
  await db.query("INSERT INTO vote.participants VALUES($1,$2,now())", [
    s.epoch,
    fixture.deviceDigest,
  ]);
  await db.query(
    "INSERT INTO vote.ballots(epoch,program,device,choice) VALUES($1,$2,$3,'like')",
    [s.epoch, s.current, fixture.deviceDigest],
  );
  await db.query(
    "INSERT INTO judge.history(mode,action,detail) VALUES('rehearsal','legacyFixture','preserve history')",
  );
  const before = await db.query("SELECT mode,body,rev FROM judge.live");
  for (let i = 0; i < 2; i++) execFileSync(binary, ["migrate"], { env });
  assert.deepEqual(
    (await db.query("SELECT mode,body,rev FROM judge.live")).rows,
    before.rows,
  );
  async function start(role: string, port: number) {
    const child = spawn(binary, [role], {
      env: { ...env, PORT: String(port) },
      stdio: ["ignore", "pipe", "inherit"],
    });
    children.push(child);
    await new Promise<void>((ok, no) => {
      child.stdout!.once("data", () => ok());
      child.once("exit", (code) => no(Error("server exit " + code)));
    });
  }
  await start("judge", 45300);
  await start("vote", 45310);
  async function api(path: string, body: unknown, key: string, port = 45300) {
    const r = await fetch(`http://127.0.0.1:${port}/api/${path}`, {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + key,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    assert.equal(r.status, 200, await r.clone().text());
    return r.json();
  }
  async function snapshot<T>(role: string, key: string): Promise<T> {
    return new Promise((ok, no) => {
      const ws = new WebSocket(
        `ws://127.0.0.1:${role === "vote" ? 45310 : 45300}/ws`,
      );
      const timeout = setTimeout(() => {
        ws.terminate();
        no(Error("snapshot timeout"));
      }, 7000);
      ws.on("open", () => ws.send(JSON.stringify({ role, token: key })));
      ws.once("message", (data) => {
        clearTimeout(timeout);
        ok(JSON.parse(data.toString()));
        ws.close();
      });
      ws.on("error", no);
    });
  }
  const admin = await snapshot<AdminSnapshot>("admin", fixture.adminToken);
  assert.equal(admin.config.mainLeft, "旧版主办方");
  assert.deepEqual(admin.programs, s.programs);
  assert.deepEqual(admin.scores, s.scores);
  assert.equal(admin.voteTotals[s.current].likes, 8);
  assert.equal(admin.voteTotals[s.current].rawLikes, 1);
  assert.deepEqual(admin.lotteryHistory, s.lottery.history);
  assert.deepEqual(admin.lotteryPrizes, s.lottery.prizes);
  assert.deepEqual(await api("device", {}, fixture.device, 45310), {
    token: fixture.device,
    number: "000042",
  });
  assert.equal(
    (await api("choice", null, fixture.device, 45310)).choice,
    "like",
  );
  const newDevice = await api("device", {}, "", 45310);
  assert.equal(newDevice.number, "000043");
  const judge = await api(
    "login",
    { role: "judge", id: "J01", password: fixture.password },
    "",
  );
  const j = await snapshot<MobileSnapshot>("judge", judge.token);
  assert.equal(j.program.id, s.current);
  await api(
    "score",
    { epoch: s.epoch, program: s.current, parts: [94.5] },
    judge.token,
  );
  for (const child of children) child.kill();
  await Promise.all(
    children.map((child) => new Promise((ok) => child.once("exit", ok))),
  );
  children.length = 0;
  await start("judge", 45300);
  await start("vote", 45310);
  assert.equal(
    (await snapshot<MobileSnapshot>("judge", judge.token)).pending.value,
    94.5,
  );
  await delay(10300);
  assert.equal(
    (await snapshot<MobileSnapshot>("judge", judge.token)).own.value,
    94.5,
  );
  assert.deepEqual(await api("device", {}, fixture.device, 45310), {
    token: fixture.device,
    number: "000042",
  });
  const logs = await api("audit", null, fixture.adminToken);
  assert(logs.some((x: { action: string }) => x.action === "legacyFixture"));
  const hashes = await db.query(
    "SELECT hash FROM judge.accounts WHERE scope='admin'",
  );
  assert.equal(hashes.rows[0].hash, fixture.adminHash);
  console.log(
    "旧版密码、已有会话、设备凭证与编号、原始票据和人工调整、两种场次、节目素材、历史分数、奖品及中奖记录兼容通过，迁移可重复，待确认评分跨重启恢复通过",
  );
} finally {
  for (const child of children) child.kill();
  await Promise.all(
    children
      .filter((c) => c.exitCode === null)
      .map((child) => new Promise((ok) => child.once("exit", ok))),
  );
  await db.end();
  await source.query("DROP DATABASE " + database + " WITH (FORCE)");
  await source.end();
  await rm(mediaDir, { recursive: true, force: true });
}
