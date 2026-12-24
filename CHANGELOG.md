# Changelog

## Unreleased

- Fixed Batch Select to remove successfully deleted documents from its selection while retaining failed items for retry, and to report unexpected deletion errors.
- Avoid applying an arbitrary Actor's crop to chat portraits when multiple Actors share the same image and the message provides no matching name.

- Added Module Information: color-coded required-module status in Manage Modules and clickable lists of dependent modules, adapted to Foundry v14 ApplicationV2.

- Added Actor Portrait Framing: per-Actor zoom and focal positioning for Sidebar, chat, and Combat Tracker portraits without modifying source images or token data.

- Added Folder Clearing: a GM-only folder context-menu action that confirms and deletes direct contents while preserving the folder and all subfolders.

- Added Dual Monitor Support for centering new ApplicationV2 dialogs and popups on the left or right half of the current Foundry viewport, including the desktop application.

- Fixed batch drag identity when a directory row exposes both its document ID and parent folder ID.
- Recognize Foundry v14 `.folder` wrappers and root-level `.directory-item` rows as multi-drop destinations; no longer fall back to single-item native drops on these targets.
- Resolve drag source context by Sidebar tab when the rendered application root and row are not in the same DOM subtree.

- Added multi-Item drag-and-drop into character sheets, creating all selected Items as embedded owned Items.
- Expanded directory-root drop recognition beyond the list area so dropping in the header/root area also moves the entire selection out of folders.
- Synchronized Configuration Organizer folder assignments across Game Settings, Controls Configuration, and Module Management while retaining each menu's native layout.
- Removed the custom Many Tweaks settings popup; feature activation now uses native Boolean checkboxes in Foundry's module settings.

## 0.1.0 — Foundation

- Added the Foundry VTT v14 module manifest and ES module entry point.
- Added independent Boolean activation settings for each feature in Foundry's native module settings.
- Added the feature registry, lifecycle manager, compatibility check, and logger.
- Added Portuguese (Brazilian) and English localization.
- Added the Chat timestamp tooltip as the first opt-in feature.
- Added Click Anywhere to Close Main Menu as an independently configurable feature.
- Added Batch Select for multi-selecting Sidebar directory entries with Ctrl + Shift + click.
- Added static validation, automated feature tests, and GitHub Actions.
