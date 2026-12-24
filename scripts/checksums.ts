import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";

const dir = resolve(process.argv[2] || "release");
const files = (await readdir(dir, { withFileTypes: true }))
  .filter(
    (entry) =>
      entry.isFile() && /\.(exe|dmg|zip|AppImage|deb)$/.test(entry.name),
  )
  .map((entry) => entry.name)
  .sort();
if (!files.length) throw Error("没有可生成校验值的安装包");
const lines: string[] = [];
for (const name of files) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(join(dir, name)))
    hash.update(chunk);
  lines.push(`${hash.digest("hex")}  ${name}`);
}
await writeFile(join(dir, "SHA256SUMS.txt"), lines.join("\n") + "\n");
console.log(`已生成 ${files.length} 个安装包的 SHA-256 校验值`);
