import fs from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { ZipArchive } from "archiver";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, "..");
const extensionDir = path.join(rootDir, "extension");
const outputDir = path.join(rootDir, "artifacts");

function slugify(value) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const manifest = JSON.parse(
  await readFile(path.join(extensionDir, "manifest.json"), "utf8"),
);

const archiveBaseName = slugify(manifest.name || "extension");
const archiveName = `${archiveBaseName}-${manifest.version}.zip`;
const outputPath = path.join(outputDir, archiveName);

await mkdir(outputDir, { recursive: true });

const output = fs.createWriteStream(outputPath);
const archive = new ZipArchive({ zlib: { level: 9 } });

const completion = new Promise((resolve, reject) => {
  output.on("close", resolve);
  output.on("error", reject);
  archive.on("warning", (error) => {
    if (error.code === "ENOENT") {
      console.warn(error.message);
      return;
    }

    reject(error);
  });
  archive.on("error", reject);
});

archive.pipe(output);
archive.glob("**/*", {
  cwd: extensionDir,
  ignore: ["generate-icons.html"],
});
await archive.finalize();
await completion;

console.log(`Packed extension to ${path.relative(rootDir, outputPath)}`);