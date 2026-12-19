import { access, readFile } from "node:fs/promises";
import { constants } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));

async function exists(path) {
  try {
    await access(path, constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

const manifestPath = join(root, "manifest.json");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));

if (!/^\d+\.\d+\.\d+$/.test(manifest.version)) {
  throw new Error(`Invalid manifest version: ${manifest.version}`);
}

const requiredFiles = ["manifest.json"];

if (manifest.background?.service_worker) {
  requiredFiles.push(manifest.background.service_worker);
}
if (manifest.side_panel?.default_path) {
  requiredFiles.push(manifest.side_panel.default_path);
}
for (const size of ["16", "48", "128"]) {
  const icon = manifest.icons?.[size];
  if (icon) requiredFiles.push(icon);
  const actionIcon = manifest.action?.default_icon?.[size];
  if (actionIcon) requiredFiles.push(actionIcon);
}
for (const script of manifest.content_scripts ?? []) {
  requiredFiles.push(...(script.js ?? []));
}

const missing = [];
for (const file of new Set(requiredFiles)) {
  if (!(await exists(join(root, file)))) missing.push(file);
}

if (missing.length) {
  throw new Error(`Missing manifest files: ${missing.join(", ")}`);
}

console.log(`Validated ${manifest.name} v${manifest.version}`);
