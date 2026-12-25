import assert from "node:assert/strict";
import test from "node:test";

import { calculateNextVersion } from "../.github/scripts/calculate-version.mjs";

test("patch, minor, and major increments produce stable versions", () => {
  assert.equal(calculateNextVersion("0.1.0", "patch", false), "0.1.1");
  assert.equal(calculateNextVersion("0.1.0", "minor", false), "0.2.0");
  assert.equal(calculateNextVersion("0.1.0", "major", false), "1.0.0");
});

test("prerelease builds append the beta suffix", () => {
  assert.equal(calculateNextVersion("0.1.0", "patch", true), "0.1.1-beta");
  assert.equal(calculateNextVersion("0.1.0", "minor", "true"), "0.2.0-beta");
});

test("a beta patch release can be promoted to stable", () => {
  assert.equal(calculateNextVersion("0.2.0-beta", "patch", false), "0.2.0");
  assert.equal(calculateNextVersion("0.2.0-beta.2", "patch", false), "0.2.0");
});

test("bumping from a beta creates a new beta version", () => {
  assert.equal(calculateNextVersion("0.2.0-beta", "patch", true), "0.2.1-beta");
  assert.equal(calculateNextVersion("0.2.0-beta", "major", true), "1.0.0-beta");
});

test("invalid versions and bump types are rejected", () => {
  assert.throws(() => calculateNextVersion("v0.1.0", "patch", false), /Invalid semantic version/);
  assert.throws(() => calculateNextVersion("0.1.0", "build", false), /Unknown bump type/);
});
