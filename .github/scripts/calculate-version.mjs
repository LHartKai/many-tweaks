/**
 * Calculates and writes the next Many Tweaks release version.
 *
 * Beta builds use a fixed "-beta" suffix. Further beta builds advance the
 * selected version component so each published tag remains unique.
 */

import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

export function calculateNextVersion(current, bump, prerelease) {
  const match = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-beta(?:\.[0-9]+)?)?$/.exec(String(current));
  if (!match) throw new Error("Invalid semantic version: " + current);
  if (!["patch", "minor", "major"].includes(bump)) {
    throw new Error("Unknown bump type: " + bump);
  }

  let major = Number(match[1]);
  let minor = Number(match[2]);
  let patch = Number(match[3]);
  const isBeta = /-beta(?:\.[0-9]+)?$/.test(String(current));
  const isPrerelease = prerelease === true || prerelease === "true";

  // Promote the current beta candidate to stable without changing its number.
  if (isBeta && !isPrerelease && bump === "patch") {
    return major + "." + minor + "." + patch;
  }

  if (bump === "major") {
    major += 1;
    minor = 0;
    patch = 0;
  } else if (bump === "minor") {
    minor += 1;
    patch = 0;
  } else {
    patch += 1;
  }

  const core = major + "." + minor + "." + patch;
  return isPrerelease ? core + "-beta" : core;
}

function run() {
  const [current, bump, prerelease] = process.argv.slice(2);

  if (!current || !bump || !["true", "false"].includes(prerelease)) {
    throw new Error("Usage: calculate-version.mjs <current-version> <patch|minor|major> <true|false>");
  }

  if (!process.env.GITHUB_REPOSITORY) {
    throw new Error("GITHUB_REPOSITORY is not available.");
  }
  if (!process.env.GITHUB_OUTPUT) {
    throw new Error("GITHUB_OUTPUT is not available; run this script inside GitHub Actions.");
  }

  const version = calculateNextVersion(current, bump, prerelease);
  const repository = process.env.GITHUB_REPOSITORY;
  const manifest = JSON.parse(fs.readFileSync("module.json", "utf8"));

  manifest.version = version;
  manifest.manifest = "https://raw.githubusercontent.com/" + repository + "/main/module.json";
  manifest.download = "https://github.com/" + repository + "/releases/download/v" + version + "/many-tweaks.zip";
  fs.writeFileSync("module.json", JSON.stringify(manifest, null, 2) + "\n");
  fs.appendFileSync(process.env.GITHUB_OUTPUT, "version=" + version + "\ntag=v" + version + "\n");

  console.log("Next Many Tweaks release version: " + version);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run();
}
