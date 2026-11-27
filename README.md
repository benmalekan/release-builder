# Release Builder

A working draft of a tool for preparing documentary participant appearance releases with plain-English explanations.

Open `index.html` in a browser (Chrome or Edge work best). For each participant you fill in their details, choose optional clauses, save a master copy, and export a packet: a signing copy (PDF or Word), an annotated copy (PDF or Word), and a read-only interactive copy. Everything runs in the browser; nothing entered is uploaded anywhere.

**Draft for review. Not legal advice.** The release text and notes need review by counsel before use.

## Files

- `index.html` — the built tool (this is what the website serves)
- `src/state.json` — the clause library, notes, key terms, and defaults
- `src/builder.js` — the tool's code
- `src/style.css`, `src/reset.css` — styles
- `vendor/` — PDF and Word libraries (see `vendor/LICENSES.md`)
- `build.py` — rebuilds `index.html` from `src/` and `vendor/`: `python3 build.py`
