// Proof that the server prices exactly like the extension.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const core = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../core');
const source = JSON.parse(readFileSync(path.join(core, 'SOURCE.json'), 'utf8'));
// Line endings are ignored (a Windows checkout may turn LF into CRLF); any real edit still changes the hash.
const sha = (file) => createHash('sha256').update(readFileSync(file, 'utf8').replace(/\r\n/g, '\n')).digest('hex');
const node = (args, env = {}) => execFileSync(process.execPath, args, { cwd: core, env: { ...process.env, ...env }, encoding: 'utf8' });

test('core files are byte-for-byte the extension files (hash check)', () => {
  for (const [file, hash] of Object.entries(source.files)) {
    assert.equal(sha(path.join(core, file)), hash, `${file} was changed`);
  }
  for (const [file, hash] of Object.entries(source.releaseIntegrity)) assert.equal(source.files[file], hash, `${file} differs from the released extension`);
});

test("the extension's own tests pass on the server copy, unchanged", () => {
  assert.match(node(['test/rules.test.js']), /all rules tests passed/);
  assert.match(node(['test/forms.test.js']), /forms tests passed/);
  assert.match(node(['test/topups.test.js']), /top-up tests passed/); // the items/top-ups bot code, same file the extension ships
  assert.match(node(['test/importer.test.js']), /importer tests passed/); // the importer code, same file the extension ships
});

for (const tz of ['UTC', 'Asia/Riyadh', 'Pacific/Kiritimati']) {
  test(`golden corpus: 0 differences from the extension output (TZ=${tz})`, () => {
    const out = node(['tools/golden.cjs', 'verify', 'golden/corpus-ext-0.30.0.json.gz'], { TZ: tz, LANG: 'ar_SA.UTF-8' });
    assert.match(out, /verified 1279 cases against extension 0\.30\.0: 0 differences/);
  });
}

test('the ES-module backend can import the CommonJS core', async () => {
  const { default: R } = await import('../core/src/rules.js');
  const { default: F } = await import('../core/src/forms.js');
  assert.equal(typeof R.computeOffer, 'function');
  assert.ok(F.hasGame(17));
  const s = R.mergeSettings({});
  const req = R.parseRequest({ id: 'x', gameId: 17, boostingCategoryId: 5, boostingCategoryTitle: 'Rank Boost', buyerUsername: 'Bob' }, { boostingRequestDetails: { descriptionValues: [['Current Rank', 'Gold IV'], ['Desired Rank', 'Gold I'], ['Region', 'EUW']].map(([label, value]) => ({ label, value })) }, sellerDetails: { offers: [] } });
  assert.equal(R.computeOffer(req, s).price, 10.5);
});

test('WORKER=on (and 1, true, yes) turns the boost engine on; anything else leaves it off', async () => {
  const { loadConfig } = await import('../src/config.js');
  for (const v of ['on', 'ON', '1', 'true', 'yes']) assert.equal(loadConfig({ WORKER: v }).workerOn, true, v);
  for (const v of [undefined, '', 'off', '0', 'no']) assert.equal(loadConfig({ WORKER: v }).workerOn, false, String(v));
});
