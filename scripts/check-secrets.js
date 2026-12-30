// Fails when a secret could go into git: a non-blank .env.example value, or a secret-looking string in a tracked file.
// Run: node scripts/check-secrets.js   (CI and the pre-push hook run it too)
import { execSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';

const files = execSync('git ls-files --cached --others --exclude-standard', { encoding: 'utf8' }).split('\n').filter((f) => f && existsSync(f));
const problems = [];

for (const f of files.filter((f) => /(^|\/)\.env(\.[\w-]+)?$/.test(f) && !f.endsWith('.env.example'))) problems.push(`${f}: .env files must not be committed`);
for (const f of files.filter((f) => f.endsWith('.env.example'))) {
  readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (m && m[2].trim() !== '') problems.push(`${f}:${i + 1}: ${m[1]} must be blank in .env.example`);
  });
}
const patterns = [
  [/mongodb(\+srv)?:\/\/[^\s:@/]+:[^\s@]+@/, 'MongoDB connection string with a password'],
  [/\b\d{8,10}:[A-Za-z0-9_-]{35}\b/, 'Telegram bot token'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key'],
  [/\b(?:ghp|github_pat)_[A-Za-z0-9_]{20,}/, 'GitHub token'],
  [/discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]{20,}/, 'Discord webhook'],
];
for (const f of files.filter((f) => !/\.(png|ico|woff2|svg|lock)$|package-lock\.json$|check-secrets\.js$/.test(f))) {
  const text = readFileSync(f, 'utf8');
  for (const [re, what] of patterns) if (re.test(text)) problems.push(`${f}: looks like a ${what}`);
}
if (problems.length) {
  console.error('Secret check FAILED:\n - ' + problems.join('\n - '));
  process.exit(1);
}
console.log(`Secret check passed (${files.length} files).`);
