# Third-party references

The projects below are references for feature behavior, user experience, or implementation research. Their code and assets are not automatically available for reuse in Many Tweaks.

- [Monk's Little Details](https://github.com/ironmonk108/monks-little-details): reference for Foundry VTT quality-of-life features and settings organization, including Dual Monitor positioning, Folder Clearing, full-image thumbnail fitting, Scene artwork previews, and adjustable directory padding for nested folders, and module dependency status/dependent-module navigation in Manage Modules. Its repository identifies its license as GNU GPLv3 supplemented by the Commons Clause. Many Tweaks reimplements these behaviors independently; no upstream source code or assets were copied.
- [Disguise Unreachable Links](https://github.com/farling42/fvtt-disguise-unreachable-links): MIT-licensed reference for hiding player-facing links to documents without LIMITED permission. Many Tweaks implements this behavior through its own feature lifecycle and Foundry v14 generic render hooks. The original MIT notice is preserved in `licenses/fvtt-disguise-unreachable-links-MIT.txt`.
- [One Journal Handouts](https://github.com/mech-tools/one-journal-handouts): MIT-licensed behavior reference for collecting handouts in one players Journal and sharing the currently viewed page from the Journal header. Many Tweaks reimplements this workflow against the Foundry v14 Journal APIs; no upstream implementation code or assets were copied. The original MIT notice is retained in `licenses/one-journal-handouts-MIT.txt`.
- [Journal Styler](https://github.com/bb46003/Journal-Styler): behavior and interface reference for local font management, a dedicated heading selector, reordered text-formatting controls, and font-size selection. Many Tweaks uses Foundry v14's native FontConfig and ProseMirror hooks for an independent implementation; no upstream source code or assets were copied.
- Individual feature references (including Actor Token Portraits and Journal Thumbnails) must each be reviewed separately before code or assets are incorporated.

No third-party source files or assets have been copied into Many Tweaks at this stage.

The Many Tweaks project license has not been selected yet.
