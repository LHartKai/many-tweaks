# Many Tweaks

A modular collection of independent quality-of-life improvements for Foundry Virtual Tabletop. The initial target is **Foundry VTT v14**.

Many Tweaks is designed as one package with independently managed features. Users should be able to enable only the changes they want without activating unrelated behavior.

## Project principles

- **Independent features:** every feature has its own setting and lifecycle.
- **Opt-in by default:** new features start disabled unless there is a documented reason to choose another default.
- **Client preferences by default:** interface and personal workflow options use the `client` settings scope. A feature that changes shared world behavior must explicitly justify using `world`.
- **Clean deactivation:** disabling a feature must remove its hooks, listeners, classes, and other runtime changes where possible.
- **Public APIs first:** prefer Foundry hooks and public APIs. Use wrappers only when a feature genuinely needs to intercept behavior that has no suitable hook.
- **No hidden coupling:** one feature must not depend on another unless the dependency is explicit and validated.
- **Compatibility is deliberate:** each feature must document its Foundry version assumptions, system/module conflicts, and permission requirements.

## Current foundation

- Foundry v14 module manifest and ES module entry point.
- Feature registry and lifecycle manager with isolated activation and cleanup.
- Custom ApplicationV2 settings window with category tabs, live search, enabled-feature counts, and independent toggles. The tabbed navigation follows the Paranormal Tweaks settings pattern while retaining Many Tweaks' existing colors.
- Independent Boolean settings for each registered feature.
- Portuguese (Brazilian) and English localizations, checked for missing keys.
- GitHub Actions validation and automated lifecycle tests.

All registered features are disabled by default. Open **Configure Features** in the Many Tweaks module settings to enable them.

## Feature lifecycle contract

Every feature is a small module that exports one definition:

```js
export const exampleFeature = Object.freeze({
  id: "example-feature",
  category: "tweaks",
  scope: "client",
  defaultEnabled: false,
  requiresReload: false,
  name: "MANY_TWEAKS.Features.Example.Name",
  hint: "MANY_TWEAKS.Features.Example.Hint",

  enable() {
    const hookId = Hooks.on("someHook", () => {
      // Feature behavior.
    });

    return () => {
      Hooks.off("someHook", hookId);
    };
  }
});
```

Both setup and cleanup must be synchronous. The `enable(context)` method returns either a cleanup function or `undefined`. Async activation is intentionally not accepted by the initial manager: Foundry lifecycle hooks are not generally awaited, and asynchronous setup could race with later initialization. When a feature needs asynchronous work, register its synchronous listeners first and manage the asynchronous task inside the feature with explicit error handling and cancellation.

Register new features in `scripts/features/index.js`. A feature must not register hooks, patch prototypes, or change the DOM at import time. All runtime behavior belongs inside `enable()`.

### Settings scopes

- `client`: personal interface and workflow preferences. This is the default.
- `world`: shared behavior that should be configured by the GM and applied consistently to the world.

Use `requiresReload: true` only when the feature cannot safely apply changes immediately. Its changed preference is saved, but runtime activation or deactivation is deferred until the next session initialization.

## Current features

| Category | Feature | Default | Scope |
| --- | --- | --- | --- |
| Tweaks | Chat Message Date and Time Tooltip | Off | Client |
| Tweaks | Click Anywhere to Close Main Menu | Off | Client |
| Tweaks | Dual Monitor Support | Off | Client |
| Tweaks | Folder Clearing | Off | World |
| Tweaks | Disguise Unreachable Links | Off | World |
| Tweaks | Added Module Information | Off | Client |\n| Tweaks | Configuration Organizer | Off | Client |
| Tweaks | Batch Select | Off | Client |
| Tweaks | One Journal Handout | Off | World |
| Core CSS | Better Thumbnails Display | Off | Client |
| Text Editor | Custom Fonts | Off | World |
| Text Editor | Text Editor Layout | Off | Client |

### One Journal Handout

When enabled, a **Share page with players** control appears in eligible Journal Entry sheet headers for GMs, even before a Players Journal destination has been selected. Clicking the control reports when the destination still needs configuration. Once configured, it copies the currently viewed page into that Journal, appending it after existing pages and recording a source flag to prevent duplicate copies. The source Journal can be restricted to one Journal or left open to all Journals.

All One Journal Handout options are collected in one **Configure page sharing** button in the Foundry module settings. Its window includes the source and players Journals, the action for the original page (keep, archive, or delete), whether the page also opens for the GM, and the excluded-player list. Excluding a player only prevents automatic opening; it does not change document permissions.

Player delivery uses Foundry v14's `Journal.show` API with the selected recipients. The players Journal still needs normal Foundry ownership permissions; this feature does not bypass access controls.

### Click Anywhere to Close Main Menu

When enabled, a primary-button click anywhere in the game interface closes the Foundry Main Menu if it was already open when the click began. The feature records whether the menu was open during the capture phase and requests closure in a microtask after the click dispatch completes. This still works when an inner control stops event propagation, while allowing the hotbar's menu button to open the Main Menu from the same click without immediately closing it. Right-clicks are ignored.

### Dual Monitor Support

Choose **None**, **Left**, or **Right** in the Many Tweaks module settings. When a new framed ApplicationV2 dialog or popup is opened without an explicit position, it is centered in the selected half of the Foundry window. Existing and explicitly positioned windows are left alone. The native Game Settings (`SettingsConfig`) follows the selected left/right placement only when `screen.isExtended` is true and the Foundry renderer is wider than the screen hosting its center. Merely connecting another display does not change its placement; on a single-screen viewport, Foundry's native CategoryBrowser centering is preserved. A cached default-centered instance adapts when the renderer is subsequently expanded, while a manually moved SettingsConfig remains under the user's control and native centering is restored when the viewport is no longer expanded.

The feature measures the viewport belonging to the application's own document. This supports the Foundry desktop application (which embeds Chromium) as well as browser clients, and avoids using the main renderer's dimensions for a detached ApplicationV2 window. To use the feature across two physical monitors, stretch the main Foundry window across both displays. It does not move native operating-system windows between monitors or detect the physical monitor arrangement.

### Better Thumbnails Display

Right-click an Actor in the Sidebar and choose **Adjust Sidebar portrait…** to set that Actor's zoom and horizontal/vertical focal position. The per-user client preference is reused by interface portraits which display the exact same `actor.img`, including Actor portraits inside chat cards. It also applies to the thumbnail rendered for each Combatant in the Combat Tracker, including Foundry's default token-image fallback. This is strictly a presentation adjustment on the tracker thumbnail: it does not change the scene token, the Prototype Token, their image paths, or any Actor/Token data. The Actor sheet's main image and the Prototype Token configuration preview are excluded.


### Folder Clearing

Right-click a folder in a Foundry sidebar directory and choose **Clear Folder Contents**. The action is available only to the GM and asks for confirmation before deleting any documents. It deletes only documents assigned directly to the selected folder; the folder itself and all nested folders are preserved, including their contents. Empty folders show an informational message, and compendium folders are ignored.

The operation uses the folder's Foundry v14 `documentCollection` and `documentClass.deleteDocuments` APIs. It re-checks which selected documents still belong to the folder after confirmation so a document moved elsewhere while the dialog was open is not deleted.

### Disguise Unreachable Links

When enabled by the GM, players see links to Actors, Journal Entries, and Journal Entry Pages as ordinary text when they do not have at least `LIMITED` permission on the target. The original link and its icon are removed, but the visible link text is preserved.

Both legacy ApplicationV1 and modern ApplicationV2 render hooks are supported. Compendium links are evaluated using the compendium pack's permissions. The GM is not affected. If a target cannot be resolved or its permission cannot be checked, the link is left unchanged rather than guessing.

This is a presentation improvement, not an access-control mechanism: Foundry's document permissions remain responsible for preventing unauthorized access.

### Custom Fonts

A dedicated **Manage fonts…** button appears in the Foundry module settings alongside **Configure Features**. It opens Foundry v14's native Font Configuration window. Mark fonts as available to the Text Editor and store their files at URLs the Foundry server can serve to every player. When the core `fonts` setting is updated, Many Tweaks calls Foundry's `FontConfig.loadFont` for newly-added or changed font definitions on connected clients. A Foundry restart is not required; an editor that was already open may need to be reopened to rebuild its font dropdown.

### Text Editor Layout

The H1–H6 styles are moved out of the general **Format** dropdown into a dedicated **Headings** dropdown. Structural, font, and insertion controls stay on the first row; bold, italic, underline, strike-through, and code are grouped on a second row. A **Font Size** dropdown applies a size from 8 px to 72 px to the selected text, or to text typed next when the selection is empty. Existing inline styles on the selected text are preserved.

### Configuration Organizer

When enabled, a folder-tree control is added to the native Game Settings window header. It opens a separate manager where each client can create, rename, and delete folders, then drag active module categories into folders or back into the unorganized list. The native category buttons and their original settings forms stay in their original DOM positions; grouping is applied through visual CSS ordering only, without reparenting CategoryBrowser tabs or replacing Foundry's tab handlers. The feature does not force a re-render of an already-open Game Settings window, avoiding interference with Foundry's window positioning; the header button is available on the next normal SettingsConfig render. Core and the active game system remain fixed outside user folders. Folders are alphabetically ordered by default; the manager also offers a Manual folder-order mode. Each folder has a numbered Position field: changing it moves that folder to the requested slot and shifts the others, so the most recently edited folder claims an occupied position. Modules inside each folder are also alphabetically sorted by default, with an optional manual drag-and-drop order per folder. Folder assignments, folder order, and per-folder sort modes are stored as a client preference, so a temporarily inactive module keeps its saved location and returns to it when active again. The native settings search temporarily expands collapsed folders so matching module categories remain reachable.

### Added Module Information

When enabled, the Foundry v14 **Manage Modules** window highlights required-module tags according to their status: green for installed and active, blue for installed but inactive, and red for missing. Modules that are required by other installed modules also receive a **Supports** line listing those dependents. Click a dependency or dependent tag to scroll to that module's entry. Existing Foundry dependency tags are reused and styled; a supplemental **Requires** line is added only when the manager does not already render a tag for a declared requirement.

This is a client-side presentation improvement. It does not install, enable, disable, or change dependencies; Foundry's normal module-management workflow remains in control.

### Batch Select

Hold **Ctrl + Shift** and click a document, folder, or compendium entry in a Sidebar directory to add it to the selection. Repeat the same gesture on a selected entry to remove it. On macOS, **Command + Shift** is also accepted.

Selected rows receive a subtle highlight. To move several documents together, drag one selected document onto a folder container, a document row inside a folder, a root-level document row, or an empty area of the same directory tab. Dropping onto a root-level row or empty directory area removes the folder assignment; dropping onto a document inside a folder moves the batch into that containing folder. The implementation recognizes Foundry v14 folder wrappers as well as document rows, and resolves the source directory by its Sidebar tab when the rendered application root is not the row's direct DOM ancestor. The move validates document permissions and avoids partial moves when a selected document is missing or cannot be updated.

When selected Actors are dragged onto the game canvas, Many Tweaks creates a token for every selected Actor, arranged in a compact formation around the drop point. Token prototype settings are preserved. When selected Items are dragged onto an Actor sheet, all selected Items are transferred as owned embedded Items in one operation. When a bulk creation reports at least one successful result, the source selection is cleared even if some entries failed; this prevents a retry from duplicating already-created Tokens or Items. Failed entries can be selected again individually after checking what was created. Canvas batch placement is limited to Actors; folder entries and compendium packs can be selected visually but are not included in document batch movement. Cross-directory moves, compendium imports, and group actions other than folder moves remain native Foundry behavior.

## Development

Clone the repository into a folder named `many-tweaks` inside Foundry's `Data/modules` directory:

```bash
git clone https://github.com/LHartKai/many-tweaks.git
```

The folder name must match the package ID in `module.json`.

Use Node.js 22 or newer:

```bash
npm run validate
npm test
```

Validation checks manifest paths, JSON files, translation-key coverage, and JavaScript syntax. The test suite covers feature registration, lifecycle management, and individual feature behavior. GitHub Actions runs both commands for pushes and pull requests targeting `main`.

## Planned feature groups

- Tweaks
- Core CSS
- Text Editor
- Scene Controls
- Tokens
- Actor Sidebar Tab
- Combat Sidebar Tab
- Actor Sheet
- Compendium Sidebar Tab
- Journal Sidebar Tab

## Reference projects and licensing

Monk's Little Details and the other repositories identified in the project brief are references for behavior and user experience. Before reusing any third-party implementation, review its license and record required attribution and notices.

No project license has been selected yet. A license file will be added once the owner chooses the terms under which Many Tweaks may be redistributed.
