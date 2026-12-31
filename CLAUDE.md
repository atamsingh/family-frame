# Family Frame

- `SPEC.md` is the design. `contributions/` is for people who make modules and themes: `modules.md` and `themes.md` are
  the guides, `reference.md` lists everything a module can use, and `starter/` is a working module to copy.
- **Keep `contributions/` up to date.** Any change to what a module or theme can do, or how one is made, installed
  or shared, updates it in the same commit. That covers `src/contract.ts`, `src/themes.ts`, the manifest checks, settings,
  shared types and limits. When something under "Not built yet" is built, move it to where it belongs. Add new modules and themes
  to `src/catalog.ts`, the ready-made list in Settings, and to the lists in `README.md`. `test/contributions.test.ts` catches missing and outdated names, not wrong explanations.
- `themes/` holds the themes that come with the frame, in the same format as any other.
- `modules/` holds copies. Change a module in its own repo, then copy it here.
