# core: the extension's pricing code, unchanged

`src/rules.js` and `src/forms.js` are byte-for-byte copies of the extension (0.30.0). They are plain CommonJS files (`package.json` here says so), so the same file runs in the browser extension and on the server. **Do not edit them here.** `SOURCE.json` holds their hashes; `npm test` in `backend` fails if one changes.

- `test/`  the extension's own tests, copied unchanged. Run: `node test/rules.test.js && node test/forms.test.js`
- `golden/corpus-ext-0.30.0.json.gz`  1279 requests with the output the ORIGINAL extension code gave (offers, skips, prices, delivery, messages, API payloads, chat plans, hash of merged settings).
- `tools/golden.cjs`  `verify` compares this copy against the corpus; `record` regenerates a corpus from an extension folder.

When the extension changes: copy the new files, refresh `SOURCE.json`, record a new corpus from the extension folder (`node tools/golden.cjs record <extensionRoot> golden/<name>.json.gz` after gzip), and make `npm test` green.
