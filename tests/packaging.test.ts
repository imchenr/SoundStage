import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { parse } from "yaml";
import {
  desktopAPIAddress,
  desktopBuildOptions,
  desktopMetadata,
  desktopTargets,
} from "../shared/desktop-build";

const pkg = JSON.parse(await readFile("package.json", "utf8"));
const config = JSON.parse(await readFile("electron-builder.json", "utf8"));
const workflow = parse(
  await readFile(".github/workflows/desktop-build.yml", "utf8"),
);

test("desktop build arguments cover six targets and reject ambiguous arguments", () => {
  for (const platform of ["mac", "win", "linux"] as const) {
    for (const arch of ["x64", "arm64"] as const) {
      assert.deepEqual(
        desktopBuildOptions([`--${platform}`, `--${arch}`], "darwin", "arm64"),
        { platform, arch, unpacked: false },
      );
      assert(
        pkg.scripts[`package:${platform}:${arch}`].includes(
          `--${platform} --${arch}`,
        ),
      );
    }
  }
  assert.deepEqual(desktopBuildOptions(["--dir"], "win32", "x64"), {
    platform: "win",
    arch: "x64",
    unpacked: true,
  });
  for (const args of [
    ["--mac", "--win"],
    ["--arm64", "--x64"],
    ["--ia32"],
    ["--publish"],
    ["--all"],
  ])
    assert.throws(() => desktopBuildOptions(args, "darwin", "arm64"));
  assert.throws(() => desktopBuildOptions(["--mac"], "linux", "x64"));
  assert.throws(() => desktopBuildOptions([], "linux", "arm"));
});

test("desktop metadata excludes credentials, dependencies and developer commands", () => {
  const metadata = desktopMetadata({
    ...pkg,
    ADMIN_PASSWORD: "must-not-ship",
    COS_SECRET_KEY: "must-not-ship",
  });
  assert.equal(metadata.name, "soundstage-live");
  assert.equal(metadata.main, "desktop-dist/main.cjs");
  assert(
    !("dependencies" in metadata) &&
      !("devDependencies" in metadata) &&
      !("scripts" in metadata),
  );
  assert(!JSON.stringify(metadata).includes("must-not-ship"));
  assert.throws(() => desktopMetadata({ version: "bad" }));
  assert.equal(desktopAPIAddress(), "http://127.0.0.1:4300");
  assert.equal(
    desktopAPIAddress(" https://judge.example.com/ "),
    "https://judge.example.com",
  );
  for (const value of [
    "http://judge.example.com",
    "https://user:password@example.com",
    "https://example.com/api",
    "https://example.com/?key=secret",
  ])
    assert.throws(() => desktopAPIAddress(value));
});

test("builder configuration names artifacts per platform and architecture", async () => {
  assert.equal(config.appId, "live.soundstage.control");
  assert.equal(config.publish, null);
  assert.equal(config.npmRebuild, false);
  assert.equal(config.asar, true);
  assert.equal(
    config.artifactName,
    "${productName}-${version}-${os}-${arch}.${ext}",
  );
  assert.deepEqual(config.files, [
    "desktop-dist/**/*",
    "dist/**/*",
    "package.json",
  ]);
  for (const platform of ["mac", "win", "linux"] as const)
    assert.deepEqual(config[platform].target, [...desktopTargets[platform]]);
  assert.equal(config.nsis.deleteAppDataOnUninstall, false);
  assert.equal(config.nsis.perMachine, false);
  assert.equal(config.win.signExecutable, false);
  assert.equal(config.mac.notarize, false);
  assert.equal(config.mac.identity, "-");
  const png = await readFile("build/icon.png");
  assert.equal(png.subarray(1, 4).toString(), "PNG");
  assert.equal(png.readUInt32BE(16), 512);
  assert.equal(
    (await readFile("build/icon.icns")).subarray(0, 4).toString(),
    "icns",
  );
  assert.equal((await readFile("build/icon.ico")).readUInt16LE(2), 1);
});

test("workflow has six native runners, read-only permissions and artifact uploads", () => {
  assert(
    workflow.on.push &&
      workflow.on.pull_request !== undefined &&
      workflow.on.workflow_dispatch,
  );
  assert.deepEqual(workflow.permissions, { contents: "read" });
  const matrix = workflow.jobs.package.strategy.matrix.include;
  assert.equal(matrix.length, 6);
  assert.equal(
    new Set(matrix.map((entry: any) => `${entry.platform}-${entry.arch}`)).size,
    6,
  );
  assert.deepEqual(
    new Set(matrix.map((entry: any) => entry.runner)),
    new Set([
      "windows-2025",
      "windows-11-arm",
      "macos-15-intel",
      "macos-15",
      "ubuntu-24.04",
      "ubuntu-24.04-arm",
    ]),
  );
  assert.equal(workflow.jobs.package.needs, "validate");
  assert.equal(workflow.jobs.package.env.SOUNDSTAGE_SIGN, "0");
  assert(
    !JSON.stringify(workflow).includes("secrets."),
    "unsigned builds do not need signing credentials",
  );
  const steps = workflow.jobs.package.steps;
  assert(steps.some((s: any) => s.run === "npm ci"));
  assert(steps.some((s: any) => s.run === "npm run check:package"));
  assert(steps.some((s: any) => s.run === "xvfb-run -a npm run check:package"));
  assert(steps.some((s: any) => s.run === "npm run package:checksums"));
  const upload = steps.find((s: any) =>
    s.uses?.startsWith("actions/upload-artifact@"),
  );
  assert.equal(upload.with["if-no-files-found"], "error");
  assert.equal(upload.with["retention-days"], 30);
  for (const job of Object.values(workflow.jobs) as any[])
    for (const step of job.steps)
      if (step.uses)
        assert(
          /@[a-f0-9]{40}$/.test(step.uses),
          `action must be pinned ${step.uses}`,
        );
  assert(!pkg.scripts.package.includes("build:server"));
  assert(!pkg.scripts["build:client"].includes("build:server"));
});

test("checksum command covers release files and ignores unpacked or debug files", async () => {
  const dir = await mkdtemp(join(tmpdir(), "soundstage-checksums-"));
  try {
    await writeFile(join(dir, "Soundstage-1.0.0-win-x64.zip"), "abc");
    await writeFile(join(dir, "builder-debug.yml"), "must-not-hash");
    execFileSync(process.execPath, [
      "--import",
      "tsx",
      resolve("scripts/checksums.ts"),
      dir,
    ]);
    assert.equal(
      await readFile(join(dir, "SHA256SUMS.txt"), "utf8"),
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad  Soundstage-1.0.0-win-x64.zip\n",
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("release tag must match package version", () => {
  execFileSync(
    process.execPath,
    ["--import", "tsx", "scripts/check-release-tag.ts"],
    {
      env: { ...process.env, GITHUB_REF_NAME: `v${pkg.version}` },
    },
  );
  assert.throws(() =>
    execFileSync(
      process.execPath,
      ["--import", "tsx", "scripts/check-release-tag.ts"],
      {
        env: { ...process.env, GITHUB_REF_NAME: "v99.0.0" },
        stdio: "pipe",
      },
    ),
  );
});
