# Family Frame

- `SPEC.md` is the design. `contributions/` is for people who build modules: `README.md` is the guide, `reference.md`
  lists everything a module can use, and `starter/` is a working module to copy.
- **Keep `contributions/` up to date.** Any change to what a module can do, or how one is built, installed or shared,
  updates it in the same commit. That covers `src/contract.ts`, the manifest checks, settings, theme variables, shared
  types and limits. When something under "Not built yet" is built, move it to where it belongs. Add new modules to the
  guide's list. `test/contributions.test.ts` catches missing and outdated names, not wrong explanations.
- `modules/` holds copies. Change a module in its own repo, then copy it here.
