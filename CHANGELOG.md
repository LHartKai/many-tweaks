# Changelog

## Unreleased

- Fixed Batch Select to remove successfully deleted documents from its selection while retaining failed items for retry, and to report unexpected deletion errors.
- Avoid applying an arbitrary Actor's crop to chat portraits when multiple Actors share the same image and the message provides no matching name.
- Validate One Journal Handout source, players, archive, and sharing-mode combinations before saving settings.

- Added Custom Fonts: a GM-only shortcut to Foundry's native world font manager from the Text Editor's Font dropdown.
- Added Text Editor Layout: a dedicated Headings dropdown, prioritized common formatting controls, and a 14-step font-size selector (8–72 px).

- Added Module Information: color-coded required-module status in Manage Modules and clickable lists of dependent modules, adapted to Foundry v14 ApplicationV2.

- Added Actor Portrait Framing: per-Actor zoom and focal positioning for Sidebar, chat, and Combat Tracker portraits without modifying source images or token data.

- Added Folder Clearing: a GM-only folder context-menu action that confirms and deletes direct contents while preserving the folder and all subfolders.

- Added Dual Monitor Support for centering new ApplicationV2 dialogs and popups on the left or right half of the current Foundry viewport, including the desktop application.

- Added One Journal Handout: share the current Journal page into a dedicated players Journal, with keep/archive/delete source modes, a player opening blacklist, and optional GM opening.

- Fixed batch drag identity when a directory row exposes both its document ID and parent folder ID.
- Recognize Foundry v14 `.folder` wrappers and root-level `.directory-item` rows as multi-drop destinations; no longer fall back to single-item native drops on these targets.
- Resolve drag source context by Sidebar tab when the rendered application root and row are not in the same DOM subtree.

- Added multi-Item drag-and-drop into character sheets, creating all selected Items as embedded owned Items.
- Expanded directory-root drop recognition beyond the list area so dropping in the header/root area also moves the entire selection out of folders.
- Restored feature cards under category tabs and constrained vertical scrolling to the category content pane.

## 0.1.0 — Foundation

- Added the Foundry VTT v14 module manifest and ES module entry point.
- Added independent feature settings and a grouped ApplicationV2 settings window.
- Added the feature registry, lifecycle manager, compatibility check, and logger.
- Added Portuguese (Brazilian) and English localization.
- Added the Chat timestamp tooltip as the first opt-in feature.
- Added Click Anywhere to Close Main Menu as an independently configurable feature.
- Added Disguise Unreachable Links for player-facing Actor and Journal sheets.
- Added Batch Select for multi-selecting Sidebar directory entries with Ctrl + Shift + click.
- Added static validation, automated feature tests, and GitHub Actions.
