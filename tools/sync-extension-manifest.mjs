import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, "..");
const packageJsonPath = path.join(rootDir, "package.json");
const manifestPath = path.join(rootDir, "extension", "manifest.json");

const packageJson = JSON.parse(await readFile(packageJsonPath, "utf8"));
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));

const nextManifest = {
  ...manifest,
  name: packageJson.extension?.name ?? manifest.name,
  version: packageJson.version,
  description: packageJson.extension?.description ?? packageJson.description,
};

await writeFile(manifestPath, `${JSON.stringify(nextManifest, null, 2)}\n`, "utf8");
console.log(
  `Synced extension manifest to ${nextManifest.name} v${nextManifest.version}`,
);