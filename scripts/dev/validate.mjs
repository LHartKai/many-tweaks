import { readdir, readFile, access } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";
import process from "node:process";

const root = process.cwd();
const ignoredDirectories = new Set([".git", "node_modules", ".github"]);
const failures = [];

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!ignoredDirectories.has(entry.name)) files.push(...await walk(fullPath));
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }
  return files;
}

async function parseJson(filePath) {
  try {
    return JSON.parse(await readFile(filePath, "utf8"));
  } catch (error) {
    failures.push(`Invalid JSON in ${path.relative(root, filePath)}: ${error.message}`);
    return null;
  }
}

const manifest = await parseJson(path.join(root, "module.json"));

if (manifest) {
  if (manifest.id !== "many-tweaks") failures.push('module.json: id must be "many-tweaks".');

  const requiredPaths = [
    ...(manifest.esmodules ?? []),
    ...(manifest.styles ?? []),
    ...(manifest.languages ?? []).map((language) => language.path)
  ];

  for (const relativePath of requiredPaths) {
    try {
      await access(path.join(root, relativePath));
    } catch {
      failures.push(`module.json references a missing file: ${relativePath}`);
    }
  }
}

const allFiles = await walk(root);
for (const filePath of allFiles.filter((file) => file.endsWith(".json"))) {
  await parseJson(filePath);
}

const javascriptFiles = allFiles.filter((file) => file.endsWith(".js") || file.endsWith(".mjs"));
for (const filePath of javascriptFiles) {
  try {
    execFileSync(process.execPath, ["--check", filePath], { stdio: "pipe" });
  } catch (error) {
    failures.push(
      `JavaScript syntax check failed for ${path.relative(root, filePath)}: ${error.stderr?.toString() ?? error.message}`
    );
  }
}

if (failures.length > 0) {
  console.error("Many Tweaks validation failed:");
  for (const failure of failures) console.error(` - ${failure}`);
  process.exitCode = 1;
} else {
  console.log(
    `Many Tweaks validation passed: manifest paths, JSON files, and ${javascriptFiles.length} JavaScript files checked.`
  );
}
