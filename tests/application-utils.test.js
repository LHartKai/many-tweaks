import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { getApplicationElement, getOpenApplications } from "../scripts/core/application-utils.js";

beforeEach(() => {
  globalThis.ui = { windows: {} };
  globalThis.foundry = { applications: { api: { ApplicationV2: { *instances() {} } } } };
});

describe("Open application discovery", () => {
  it("combines ApplicationV2 instances and legacy windows without duplicates", () => {
    const v2 = { element: { nodeType: 1 } };
    const v1 = { element: { 0: { nodeType: 1 }, get(index) { return this[index]; } } };
    const other = { element: null };
    globalThis.foundry.applications.api.ApplicationV2.instances = function* () {
      yield v2;
      yield v1;
    };
    globalThis.ui.windows = { one: v1, two: other };
    assert.deepEqual(getOpenApplications(), [v2, v1, other]);
  });

  it("supports a Map-backed legacy window registry", () => {
    const app = {};
    globalThis.ui.windows = new Map([["one", app]]);
    assert.deepEqual(getOpenApplications(), [app]);
  });

  it("unwraps both HTMLElement-like and jQuery-like application elements", () => {
    const dom = { nodeType: 1, querySelectorAll() {} };
    assert.equal(getApplicationElement({ element: dom }), dom);
    assert.equal(getApplicationElement({ element: { 0: dom, get: (index) => index === 0 ? dom : null } }), dom);
    assert.equal(getApplicationElement({ element: null }), null);
  });
});
