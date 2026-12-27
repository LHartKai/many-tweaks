# Many Tweaks

A modular collection of independent quality-of-life improvements for Foundry Virtual Tabletop. The initial target is **Foundry VTT v14**.

Many Tweaks is designed as one package with independently managed features. Users should be able to enable only the changes they want without activating unrelated behavior.

## Project principles

- **Independent features:** every feature has its own setting and lifecycle.
- **Opt-in by default:** new features start disabled unless there is a documented reason to choose another default.
- **Choose the correct persistence scope:** feature activation toggles are client preferences, while personal data tied to a world (such as Actor crops and folder layouts) uses Foundry's `user` scope so it is isolated per user and world. Shared world behavior uses `world`.
- **Clean deactivation:** disabling a feature must remove its hooks, listeners, classes, and other runtime changes where possible.
- **Public APIs first:** prefer Foundry hooks and public APIs. Use wrappers only when a feature genuinely needs to intercept behavior that has no suitable hook.
- **No hidden coupling:** one feature must not depend on another unless the dependency is explicit and validated.
- **Compatibility is deliberate:** each feature must document its Foundry version assumptions, system/module conflicts, and permission requirements.

## Current foundation

- Foundry v14 module manifest and ES module entry point.
- Feature registry and lifecycle manager with isolated activation and cleanup.
- Native Foundry module settings for enabling or disabling each feature with independent Boolean options.
- Portuguese (Brazilian) and English localizations, checked for missing keys.
- GitHub Actions validation and automated lifecycle tests.

All registered features are disabled by default. Open Foundry's standard **Settings → Configure Settings → Module Settings → Many Tweaks** section and enable each feature with its native checkbox. Changes are saved through Foundry's normal settings flow.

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

- `client`: browser/client-level preferences. Many Tweaks uses this for feature activation toggles, so enabling a feature follows that client across worlds.
- `user`: personal preferences stored inside the active world, separately for each Foundry user. Use this for personal organization and per-Actor display adjustments.
- `world`: shared behavior that should be configured by the GM and applied consistently to everyone in the world.

The feature table below lists the scope of each feature's **activation toggle**. Feature data can use a different scope; the current per-world data settings are listed here:

| Data setting | Scope | Purpose |
| --- | --- | --- |
| Configuration Organizer layout | User | Personal module folders in each world |
| Actor Sheet image adjustments | User | Per-Actor sheet framing in each world |
| Actor Sidebar portrait adjustments | User | Per-Actor Sidebar, chat, and Combat Tracker framing in each world |

Use `requiresReload: true` only when the feature cannot safely apply changes immediately. Its changed preference is saved, but runtime activation or deactivation is deferred until the next session initialization.

## Current features

| Category | Feature | Default | Scope |
| --- | --- | --- | --- |
| Tweaks | Batch Select | Off | Client |
| Tweaks | Configuration Organizer | Off | Client |
| Core CSS | Better Thumbnails Display | Off | Client |
| Tweaks | Actor Sheet Image Framing | Off | Client |
| Tweaks | Easy Prototype Token | Off | Client |
| Tweaks | Actor Type Filtering and Search | Off | Client |
| Tweaks | Private Messages | Off | World |
### Better Thumbnails Display

Right-click an Actor in the Sidebar and choose **Adjust Sidebar portrait…** to set that Actor's zoom and horizontal/vertical focal position. The per-user, per-world preference is reused by interface portraits which display the exact same `actor.img`, including Actor portraits inside chat cards. The editor includes **Restore original framing**, which resets the live preview and all three controls before saving. It also applies to the thumbnail rendered for each Combatant in the Combat Tracker, including Foundry's default token-image fallback. This is strictly a presentation adjustment on the tracker thumbnail: it does not change the scene token, the Prototype Token, their image paths, or any Actor/Token data. The Actor sheet's main image and the Prototype Token configuration preview are excluded.

### Private Messages

Hides private ChatLog entries from users who are not involved in the interaction. **Private to Gamemasters** messages and rolls are visible only to their author and the GM recipients. **Blind to Gamemasters** content remains visible to GMs, while its author sees Foundry's native hidden-content placeholder; other players see no chat card. **Self Only** content remains visible to its author, GMs see only Foundry's native placeholder, and other players see nothing. Ordinary whispers between selected users are limited to the sender and recipients; GMs do not gain implicit access to messages that do not include them.

The feature is world-scoped so the GM can enable the behavior consistently for everyone. Each GM can separately enable **Hide other users' Self Only messages** as a personal, per-world preference. In the native module settings, this option is indented directly beneath **Private Messages** and remains disabled until the parent feature is enabled. The feature filters the ChatLog display and notifications; it does not change ChatMessage data, the selected Foundry roll mode, or server-side permissions.

### Actor Sheet Image Framing

Use the crop icon in the header of an open Actor sheet to adjust the main portrait's zoom and horizontal/vertical focal position. The editor provides a live preview and a **Restore original framing** action. The crop is saved as a personal, per-world preference for that Actor and is independent of **Better Thumbnails Display**. It does not modify the source image, `actor.img`, Sidebar framing, Prototype Token, or placed Token images. The image's normal click-to-select behavior remains unchanged.

### Easy Prototype Token

Moves the native **Prototype Token** action out of the Actor sheet's three-dot overflow menu and places it directly in the header beside the menu. The button reuses Foundry's native `configurePrototypeToken` action, so it opens the official Prototype Token configuration with the same permission checks and behavior. All other overflow-menu actions remain unchanged.

### Actor Type Filtering and Search

Adds a compact, dedicated row of icon-only controls immediately below the **Actors** Sidebar search header and above the document list, matching Monk's Little Details' Compendium filters and Foundry's native `action-buttons` / `inline-control icon` styling. Available types are discovered dynamically from the active system's `CONFIG.Actor.typeLabels` and `CONFIG.Actor.typeIcons`, as well as the Actors present in the world. Explicit, type-specific system icons take priority; generic defaults are deferred so semantic recognition can map type IDs and localized labels to relevant icons in Portuguese and English, including accented and camelCase names. This includes the Ordem Paranormal 2 types **Personagem**, **NPC**, **Investigação**, and **Cena**. Unknown types receive distinct fallback icons. Buttons keep accessible labels for assistive technology and use Foundry's native `data-tooltip` behavior. The icons share the full available row width without changing glyph size; when they cannot all fit, the row scrolls horizontally instead of shrinking them. Multiple types can be selected at once, and clicking a selected icon turns that filter off. The filter wraps Foundry's native `DocumentDirectory._onSearchFilter`: the built-in search runs first, then the selected Actor types are applied to the remaining visible entries. Matching folder paths are expanded while filtering, and folders without matching Actors are hidden. The existing search field is not replaced or duplicated.
### Configuration Organizer

When enabled, the same **per-user, per-world** folder layout is applied in two native Foundry windows: **Game Settings** and **Controls Configuration**. Each user's organization is saved separately inside each world, so it does not follow the browser into other worlds or Foundry installations. A folder assignment belongs to the module ID, so placing Dice So Nice in a folder such as Tweaks in either view places that same module in Tweaks in the other view as well. Folder order, per-folder module order, and collapsed state are shared between the two windows within that user's current world.

The folder manager is available from the header of both windows. It lists all installed modules, including inactive ones, so their assignments can be prepared in advance. Core and the active game system remain fixed outside user folders. Folders are alphabetically ordered by default, with an optional manual order and numbered Position field. Modules inside each folder are also alphabetically sorted by default, with an optional manual drag-and-drop order per folder.

The integration keeps each menu's native presentation: CategoryBrowser navigation in Game Settings and Controls Configuration is grouped by visual CSS ordering without replacing Foundry's tab buttons or tab handlers. Search continues to work, and collapsed folders temporarily expand while searching.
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
