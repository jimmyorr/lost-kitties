// Prints the RELEASE_NOTES.md entry for a version, so the Release workflow can
// reuse it for the GitHub Release, TestFlight and the App Store "What's New".
// Usage: node scripts/release-notes.js [version] [--plain]
// version defaults to package.json's. --plain strips Markdown for the stores.
// Exits 1 if RELEASE_NOTES.md has no entry for the version.
// Headings look like "## 1.3.4".
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';

const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

export function isVersionHeading(line, version) {
  return line.trim() === `## ${version}`;
}

export function releaseNotesFor(version, {plain = false} = {}) {
  const notes = fs.readFileSync(path.join(rootDir, 'RELEASE_NOTES.md'), 'utf8');
  const lines = notes.split('\n');
  const start = lines.findIndex((l) => isVersionHeading(l, version));
  if (start === -1) return null;
  let end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
  if (end === -1) end = lines.length;

  let body = lines
    .slice(start + 1, end)
    .join('\n')
    .trim();
  if (plain) {
    body = body
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
  }
  return body;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const version =
    args.find((a) => !a.startsWith('--')) ||
    JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'))
      .version;
  const body = releaseNotesFor(version, {plain: args.includes('--plain')});
  if (body === null) {
    console.error(
      `RELEASE_NOTES.md has no entry for ${version}. Add "## ${version}" to the top of RELEASE_NOTES.md and commit it, or set GEMINI_API_KEY so the Release workflow writes one.`
    );
    process.exit(1);
  }
  process.stdout.write(body + '\n');
}
