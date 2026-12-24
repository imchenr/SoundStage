import { build } from "vite";
import { readFile, writeFile, unlink } from "node:fs/promises";
const web = process.argv.includes("web");
process.env.VITE_DESKTOP = web ? "0" : "1";
const outDir = web ? "web-dist" : "dist";
await build({
  base: "./",
  build: {
    outDir,
    emptyOutDir: true,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "antd",
              test: /node_modules\/(?:antd|@ant-design|@rc-component|rc-)/,
              priority: 10,
            },
            {
              name: "react",
              test: /node_modules\/(?:react|react-dom|scheduler)\//,
              priority: 20,
            },
          ],
        },
      },
      onLog(level, log, handler) {
        if (
          log.code === "MODULE_LEVEL_DIRECTIVE" &&
          log.message.includes("use client")
        )
          return;
        handler(level, log);
      },
    },
  },
});
const html = await readFile(outDir + "/index.html", "utf8");
if (web) {
  for (const role of ["judge", "side", "vote"])
    await writeFile(
      outDir + "/" + role + ".html",
      html.replace("<html ", '<html data-role="' + role + '" '),
    );
  await unlink(outDir + "/index.html");
} else {
  await writeFile(
    outDir + "/index.html",
    html.replace(
      "<head>",
      `<head><meta http-equiv="Content-Security-Policy" content="default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: file: https: http://localhost:* http://127.0.0.1:*; media-src 'self' file:; connect-src https: wss: http://localhost:* http://127.0.0.1:* ws://127.0.0.1:* ws://localhost:*">`,
    ),
  );
}
