# Third-party libraries

Both are bundled and embedded into `index.html` by `build.py`.

| File | Library | Version | License |
| --- | --- | --- | --- |
| `pdfmake.min.js` | [pdfmake](https://github.com/bpampuch/pdfmake) | 0.2.15 | MIT |
| `docx.iife.js` | [docx](https://github.com/dolanmiu/docx) | 9.5.1 | MIT |

**Local change:** in `docx.iife.js`, embedded-font keys are upper-cased (`uniqueUuid().toUpperCase()` in `FontWrapper`) so Word's schema accepts documents with an embedded font.
