import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import {
  addedModuleInformation,
  analyzeModuleRelationships,
  enhanceModuleManagement,
  getDependencyStatus,
  revealModuleRow
} from "../scripts/features/tweaks/added-module-information.js";

class FakeClassList {
  #values = new Set();
  add(...values) { for (const value of values) this.#values.add(value); }
  remove(...values) { for (const value of values) this.#values.delete(value); }
  contains(value) { return this.#values.has(value); }
  toString() { return [...this.#values].join(" "); }
}

class FakeElement {
  constructor(tagName, ownerDocument) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = ownerDocument;
    this.classList = new FakeClassList();
    this.dataset = {};
    this.attributes = new Map();
    this.children = [];
    this.parentElement = null;
    this.listeners = new Map();
    this.textContent = "";
    this.scrollCount = 0;
  }

  set className(value) {
    this.classList = new FakeClassList();
    for (const token of String(value).split(/\s+/).filter(Boolean)) this.classList.add(token);
  }
  get className() { return this.classList.toString(); }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
    if (name === "data-package-id") this.dataset.packageId = String(value);
    if (name === "data-module-id") this.dataset.moduleId = String(value);
    if (name === "data-package") this.dataset.package = String(value);
  }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  hasAttribute(name) { return this.attributes.has(name); }
  removeAttribute(name) {
    this.attributes.delete(name);
    if (name === "data-package-id") delete this.dataset.packageId;
    if (name === "data-module-id") delete this.dataset.moduleId;
    if (name === "data-package") delete this.dataset.package;
  }

  appendChild(child) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  remove() {
    if (!this.parentElement) return;
    this.parentElement.children = this.parentElement.children.filter((child) => child !== this);
    this.parentElement = null;
  }

  #descendants() {
    return this.children.flatMap((child) => [child, ...child.#descendants()]);
  }
  #hasMetadataAncestor(element) {
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      if (parent.classList.contains("package-metadata")) return true;
      if (parent === this) break;
    }
    return false;
  }
  querySelectorAll(selector) {
    const descendants = this.#descendants();
    if (selector === "[data-package-id], [data-module-id], [data-package]") {
      return descendants.filter((node) => node.dataset.packageId || node.dataset.moduleId || node.dataset.package);
    }
    if (selector === "[data-package-id], [data-module-id]") {
      return descendants.filter((node) => node.dataset.packageId || node.dataset.moduleId);
    }
    if (selector === ".package-metadata .tag") {
      return descendants.filter((node) => node.classList.contains("tag") && this.#hasMetadataAncestor(node));
    }
    if (selector.startsWith(".")) {
      const className = selector.slice(1);
      return descendants.filter((node) => node.classList.contains(className));
    }
    return [];
  }
  querySelector(selector) {
    if (selector.startsWith(".")) {
      const className = selector.slice(1);
      return this.#descendants().find((node) => node.classList.contains(className)) ?? null;
    }
    return null;
  }
  matches(selector) {
    if (selector === "[data-package-id], [data-module-id], [data-package]") {
      return Boolean(this.dataset.packageId || this.dataset.moduleId || this.dataset.package);
    }
    if (selector === "[data-package-id], [data-module-id]") {
      return Boolean(this.dataset.packageId || this.dataset.moduleId);
    }
    return false;
  }
  closest(selector) {
    if (selector !== "[data-many-tweaks-module-target]") return null;
    for (let node = this; node; node = node.parentElement) {
      if (node.hasAttribute("data-many-tweaks-module-target")) return node;
    }
    return null;
  }
  contains(element) {
    for (let node = element; node; node = node.parentElement) if (node === this) return true;
    return false;
  }
  addEventListener(name, callback) {
    if (!this.listeners.has(name)) this.listeners.set(name, new Set());
    this.listeners.get(name).add(callback);
  }
  removeEventListener(name, callback) { this.listeners.get(name)?.delete(callback); }
  dispatch(name, event) {
    for (const callback of this.listeners.get(name) ?? []) callback(event);
  }
  scrollIntoView() { this.scrollCount += 1; }
}

class FakeDocument {
  createElement(tagName) { return new FakeElement(tagName, this); }
}

function makePackage(document, id, { existingTags = [] } = {}) {
  const row = document.createElement("li");
  row.setAttribute("data-package-id", id);
  row.classList.add("package");

  const metadata = document.createElement("ul");
  metadata.classList.add("package-metadata");
  for (const value of existingTags) {
    const tag = document.createElement("span");
    tag.classList.add("tag");
    tag.textContent = value;
    metadata.appendChild(tag);
  }
  row.appendChild(metadata);
  return { row, metadata };
}

let hookCallbacks;
let moduleManagerClass;

before(() => {
  hookCallbacks = new Map();
  moduleManagerClass = class ModuleManagement {};
  globalThis.foundry = {
    applications: { sidebar: { apps: { ModuleManagement: moduleManagerClass } } }
  };
  globalThis.Hooks = {
    on(name, callback) {
      hookCallbacks.set(name, callback);
      return name;
    },
    off(name) { hookCallbacks.delete(name); }
  };
});

describe("Added Module Information — dependency analysis", () => {
  const modules = [
    { id: "alpha", active: true, relationships: { requires: [{ id: "beta" }, { id: "gamma" }, { id: "missing" }] } },
    { id: "beta", active: true, relationships: { requires: [] } },
    { id: "gamma", active: false, relationships: { requires: [] } }
  ];

  it("builds both the required modules and reverse dependent lists", () => {
    const result = analyzeModuleRelationships(modules);
    assert.deepEqual(result.requiredByModule.get("alpha"), ["beta", "gamma", "missing"]);
    assert.deepEqual(result.dependentsByModule.get("beta").map((module) => module.id), ["alpha"]);
    assert.deepEqual(result.dependentsByModule.get("gamma").map((module) => module.id), ["alpha"]);
    assert.equal(result.dependentsByModule.get("missing").length, 1);
  });

  it("reads required modules from the manifest relationship fallback", () => {
    const result = analyzeModuleRelationships([
      { id: "alpha", manifest: { relationships: { requires: [{ id: "beta" }] } } },
      { id: "beta", relationships: { requires: [] } }
    ]);
    assert.deepEqual(result.requiredByModule.get("alpha"), ["beta"]);
    assert.deepEqual(result.dependentsByModule.get("beta").map((module) => module.id), ["alpha"]);
  });

  it("accepts module relationships and ignores explicit system/world dependencies", () => {
    const result = analyzeModuleRelationships([
      { id: "alpha", relationships: { requires: [
        "beta", { id: "beta" }, { id: "external-system", type: "system" },
        { id: "external-world", type: "world" }, null, {}
      ] } },
      { id: "beta", relationships: { requires: [] } }
    ]);
    assert.deepEqual(result.requiredByModule.get("alpha"), ["beta"]);
  });

  it("reads dependency relationship collections as iterables", () => {
    const result = analyzeModuleRelationships([
      { id: "alpha", relationships: { requires: new Set([{ id: "beta" }, { id: "gamma" }]) } },
      { id: "beta", relationships: { requires: new Map([["gamma", { id: "gamma" }]]) } },
      { id: "gamma", relationships: { requires: [] } }
    ]);
    assert.deepEqual(result.requiredByModule.get("alpha"), ["beta", "gamma"]);
    assert.deepEqual(result.requiredByModule.get("beta"), ["gamma"]);
  });

  it("distinguishes active, installed inactive, and missing dependencies", () => {
    const result = analyzeModuleRelationships(modules);
    assert.equal(getDependencyStatus("beta", result.modulesById), "active");
    assert.equal(getDependencyStatus("gamma", result.modulesById), "inactive");
    assert.equal(getDependencyStatus("missing", result.modulesById), "missing");
  });
});

describe("Added Module Information — rendered module manager", () => {
  it("colors native dependency tags and adds clickable Supports tags", () => {
    const document = new FakeDocument();
    const root = document.createElement("section");
    const source = makePackage(document, "alpha", { existingTags: ["beta"] });
    const dependency = makePackage(document, "beta");
    root.appendChild(source.row);
    root.appendChild(dependency.row);

    const modules = [
      { id: "alpha", active: true, relationships: { requires: [{ id: "beta" }] } },
      { id: "beta", active: true, relationships: { requires: [] } }
    ];

    const cleanup = enhanceModuleManagement(root, modules);
    const nativeTag = source.metadata.children[0];
    assert.equal(nativeTag.classList.contains("success"), true);
    assert.equal(nativeTag.getAttribute("data-many-tweaks-module-target"), "beta");
    assert.equal(nativeTag.getAttribute("role"), "link");
    assert.equal(nativeTag.getAttribute("tabindex"), "0");

    const supportsLine = dependency.metadata.children.find((child) => child.classList.contains("many-tweaks-module-info-supports"));
    assert.ok(supportsLine);
    const dependentBadge = supportsLine.children[1];
    assert.equal(dependentBadge.textContent, "alpha");

    root.dispatch("click", {
      target: dependentBadge,
      preventDefault() {},
      stopPropagation() {}
    });
    assert.equal(source.row.scrollCount, 1);

    cleanup();
    assert.equal(nativeTag.classList.contains("success"), false);
    assert.equal(nativeTag.hasAttribute("data-many-tweaks-module-target"), false);
    assert.equal(dependency.metadata.children.includes(supportsLine), false);
    assert.equal(root.listeners.get("click").size, 0);
  });

  it("clears search, resets the module filter, and reveals a hidden destination", () => {
    const searchEvents = [];
    const searchInput = {
      value: "beta",
      ownerDocument: { defaultView: { Event: class { constructor(type, options) { this.type = type; this.options = options; } } } },
      dispatchEvent(event) { searchEvents.push(event); }
    };
    let allClicks = 0;
    const allFilter = { click() { allClicks += 1; } };
    const root = {
      querySelectorAll(selector) {
        return selector.includes("input[type") ? [searchInput] : [];
      },
      querySelector(selector) {
        return selector.includes('data-filter="all"') ? allFilter : null;
      }
    };
    const classes = new Set(["hidden"]);
    const row = {
      hidden: true,
      classList: {
        contains: (name) => classes.has(name),
        remove: (name) => classes.delete(name)
      },
      hasAttribute: (name) => name === "hidden",
      removeAttribute(name) { if (name === "hidden") this.hidden = false; },
      getAttribute: () => "true",
      scrollIntoView() {}
    };

    assert.equal(revealModuleRow(root, row), true);
    assert.equal(searchInput.value, "");
    assert.equal(searchEvents[0].type, "input");
    assert.equal(allClicks, 1);
    assert.equal(row.hidden, false);
    assert.equal(classes.has("hidden"), false);
  });

  it("accepts the package identifier alias used by alternate ModuleManagement markup", () => {
    const result = analyzeModuleRelationships([
      { id: "alpha", relationships: { requires: [{ id: "beta" }] } },
      { id: "beta", relationships: { requires: [] } }
    ]);
    assert.equal(result.modulesById.has("alpha"), true);
  });

  it("adds a red Requires badge for an uninstalled dependency", () => {
    const document = new FakeDocument();
    const root = document.createElement("section");
    const source = makePackage(document, "alpha");
    root.appendChild(source.row);

    const cleanup = enhanceModuleManagement(root, [
      { id: "alpha", active: true, relationships: { requires: [{ id: "not-installed" }] } }
    ]);

    const requiresLine = source.row.querySelector(".many-tweaks-module-info-requires");
    assert.ok(requiresLine);
    const missingBadge = requiresLine.children[1];
    assert.equal(missingBadge.textContent, "not-installed");
    assert.equal(missingBadge.classList.contains("danger"), true);
    assert.equal(missingBadge.hasAttribute("data-many-tweaks-module-target"), false);
    cleanup();
  });

  it("places supplemental module information in the visible package overview when metadata is absent", () => {
    const document = new FakeDocument();
    const root = document.createElement("section");
    const source = document.createElement("li");
    source.setAttribute("data-module-id", "alpha");
    const overview = document.createElement("div");
    overview.classList.add("package-overview");
    source.appendChild(overview);
    root.appendChild(source);

    const cleanup = enhanceModuleManagement(root, [
      { id: "alpha", relationships: { requires: [{ id: "missing" }] } }
    ]);

    const line = overview.querySelector(".many-tweaks-module-info-requires");
    assert.ok(line);
    assert.equal(line.children[1].textContent, "missing");
    cleanup();
    assert.equal(overview.querySelector(".many-tweaks-module-metadata"), null);
  });

  it("does not duplicate decorations when a render is cleaned and applied again", () => {
    const document = new FakeDocument();
    const root = document.createElement("section");
    const source = makePackage(document, "alpha");
    const dependency = makePackage(document, "beta");
    root.appendChild(source.row);
    root.appendChild(dependency.row);
    const modules = [
      { id: "alpha", relationships: { requires: [{ id: "beta" }] } },
      { id: "beta", relationships: { requires: [] } }
    ];

    const firstCleanup = enhanceModuleManagement(root, modules);
    firstCleanup();
    const secondCleanup = enhanceModuleManagement(root, modules);
    assert.equal(dependency.metadata.children.filter((node) => node.classList.contains("many-tweaks-module-info-supports")).length, 1);
    secondCleanup();
    assert.equal(dependency.metadata.children.length, 0);
  });
});

describe("Added Module Information — feature lifecycle", () => {
  it("registers ApplicationV2 render and close hooks and removes them on cleanup", () => {
    const cleanup = addedModuleInformation.enable();
    assert.equal(hookCallbacks.has("renderApplicationV2"), true);
    assert.equal(hookCallbacks.has("closeApplicationV2"), true);
    cleanup();
    assert.equal(hookCallbacks.has("renderApplicationV2"), false);
    assert.equal(hookCallbacks.has("closeApplicationV1"), false);
    assert.equal(hookCallbacks.has("closeApplicationV2"), false);
  });

  it("decorates the actual ModuleManagement application class", () => {
    const cleanup = addedModuleInformation.enable();
    const document = new FakeDocument();
    const root = document.createElement("section");
    const source = makePackage(document, "alpha");
    root.appendChild(source.row);
    const modules = [{
      id: "alpha",
      relationships: { requires: [{ id: "missing" }] }
    }];
    globalThis.game = { modules };
    const application = new moduleManagerClass();
    application.element = root;
    hookCallbacks.get("renderApplicationV2")(application, root);
    const requiresLine = source.row.querySelector(".many-tweaks-module-info-requires");
    assert.ok(requiresLine);
    cleanup();
    assert.equal(source.row.querySelector(".many-tweaks-module-info-requires"), null);
  });

  it("unwraps a legacy jQuery element when the ModuleManagement render hook fires", () => {
    const cleanup = addedModuleInformation.enable();
    const document = new FakeDocument();
    const root = document.createElement("section");
    const source = makePackage(document, "alpha");
    root.appendChild(source.row);
    globalThis.game = {
      modules: [{
        id: "alpha",
        relationships: { requires: [{ id: "missing" }] }
      }]
    };
    const application = new moduleManagerClass();
    application.element = { 0: root, get: (index) => index === 0 ? root : null };

    hookCallbacks.get("renderModuleManagement")(application, application.element);
    assert.ok(source.row.querySelector(".many-tweaks-module-info-requires"));
    cleanup();
    assert.equal(source.row.querySelector(".many-tweaks-module-info-requires"), null);
  });

  it("refreshes metadata when the same root element is rendered again", () => {
    const cleanup = addedModuleInformation.enable();
    const document = new FakeDocument();
    const root = document.createElement("section");
    const source = makePackage(document, "alpha");
    root.appendChild(source.row);
    globalThis.game = {
      modules: [{
        id: "alpha",
        relationships: { requires: [{ id: "missing-one" }] }
      }]
    };
    const application = new moduleManagerClass();
    application.element = root;
    const render = hookCallbacks.get("renderApplicationV2");

    render(application, root);
    let line = source.row.querySelector(".many-tweaks-module-info-requires");
    assert.equal(line.children[1].textContent, "missing-one");

    globalThis.game.modules = [{
      id: "alpha",
      relationships: { requires: [{ id: "missing-two" }] }
    }];
    render(application, root);
    line = source.row.querySelector(".many-tweaks-module-info-requires");
    assert.equal(line.children[1].textContent, "missing-two");

    cleanup();
    assert.equal(source.row.querySelector(".many-tweaks-module-info-requires"), null);
  });

  it("ignores ApplicationV2 applications other than ModuleManagement", () => {
    const cleanup = addedModuleInformation.enable();
    const render = hookCallbacks.get("renderApplicationV2");
    let called = false;
    const fakeRoot = {
      querySelectorAll() { called = true; return []; },
      addEventListener() {},
      ownerDocument: { createElement() {} }
    };
    render({ constructor: { name: "OtherApplication" } }, fakeRoot, {});
    assert.equal(called, false);
    cleanup();
  });
});
