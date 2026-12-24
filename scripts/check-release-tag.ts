import { readFileSync } from "node:fs";
const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const tag = process.env.GITHUB_REF_NAME;
if (tag !== `v${version}`)
  throw Error(`版本标签 ${tag} 与 package.json 的 ${version} 不一致`);
console.log(`版本标签 ${tag} 校验通过`);
