// Writes the RELEASE_NOTES.md entry for a version with the Gemini API, from
// the commits since the last release. Used by the Release workflow when no
// entry exists yet; does nothing if one does, so notes you commit yourself win.
// Usage: GEMINI_API_KEY=... node scripts/generate-release-notes.js [version]
// GEMINI_MODEL overrides the model. --dry-run prints the prompt and exits.
import {execSync} from 'child_process';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {isVersionHeading} from './release-notes.js';

const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const NOTES = path.join(rootDir, 'RELEASE_NOTES.md');
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.6-flash';
const MAX_CHARS = 500;
const EM_DASH = /\u2014|&mdash;/;

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const version =
  args.find((a) => !a.startsWith('--')) ||
  JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'))
    .version;
const notes = fs.readFileSync(NOTES, 'utf8');

if (notes.split('\n').some((l) => isVersionHeading(l, version))) {
  console.log(`RELEASE_NOTES.md already has ${version}; keeping it.`);
  process.exit(0);
}
if (!process.env.GEMINI_API_KEY && !dryRun) {
  console.error(
    `RELEASE_NOTES.md has no entry for ${version} and GEMINI_API_KEY isn't set. Add the notes by hand or set the secret.`
  );
  process.exit(1);
}

const git = (cmd) =>
  execSync(`git ${cmd}`, {
    cwd: rootDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 64 * 1024 * 1024,
  }).trim();

// Last release: the newest v* tag, else the newest "Release ..." commit
function lastRelease() {
  try {
    return git("describe --tags --abbrev=0 --match 'v*' HEAD");
  } catch {
    return git("log -1 --format=%H --grep='^Release v\\?[0-9]' HEAD") || null;
  }
}

const base = lastRelease();
const range = base ? `${base}..HEAD` : 'HEAD';
// Subject plus the start of each body; trailers and release commits dropped
const SEP = '\u0001';
const commits = git(`log ${range} --no-merges --format='%s%n%b${SEP}'`)
  .split(SEP)
  .map((c) => c.trim())
  .filter((c) => c && !/^Release v?\d/.test(c))
  .map((c) => {
    const [subject, ...rest] = c.split('\n');
    const body = rest
      .filter(
        (l) =>
          l.trim() && !/^(Co-Authored-By|Claude-Session|Signed-off-by)/i.test(l)
      )
      .join(' ')
      .slice(0, 300);
    return body ? `- ${subject}\n  ${body}` : `- ${subject}`;
  })
  .join('\n');

// Recent entries as style examples
const examples = notes
  .split(/\n(?=## )/)
  .filter((s) => s.startsWith('## '))
  .slice(0, 4)
  .join('\n\n');

const prompt = `You write release notes for Lost Kitties, a two-player card game with cat art for iPhone, iPad and the web (solo against the computer, pass and play, online rooms, several card art decks). The notes appear in the App Store, TestFlight and GitHub.

Write the notes for version ${version} from these commits since the last release:

${commits || '(no commits)'}

Rules:
- At most ${MAX_CHARS} characters in total.
- 2 to 4 bullets, each starting with "- " and a bolded sentence-case category, e.g. "- **Cards:** Added ...".
- Sentence case. Describe what players notice, not code. Merge related commits; skip tooling, tests, docs and refactors unless nothing else changed.
- If no change is visible to players, write one bullet: "- **Under the hood:** Smoother performance and small fixes." or similar.
- Never mention other games or brands.
- Never use em dashes; use commas, colons or hyphens.
- Output only the bullets: no heading, no version number, no code fences.

Recent entries, for style:

${examples}`;

if (dryRun) {
  console.log(prompt);
  process.exit(0);
}

async function generate(extra = '') {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': process.env.GEMINI_API_KEY,
      },
      body: JSON.stringify({
        contents: [{role: 'user', parts: [{text: prompt + extra}]}],
        generationConfig: {temperature: 0.3},
      }),
      signal: AbortSignal.timeout(120000),
    }
  );
  if (!res.ok) {
    throw new Error(
      `Gemini API ${res.status}: ${(await res.text()).slice(0, 500)}`
    );
  }
  const data = await res.json();
  const text = (data.candidates?.[0]?.content?.parts || [])
    .map((p) => p.text || '')
    .join('')
    .replace(/^```\w*\n?|\n?```$/g, '')
    .trim();
  return text
    .split('\n')
    .map((l) => l.trimEnd())
    .filter((l) => l.trim())
    .map((l) => l.replace(/^[*•]\s+/, '- '))
    .join('\n');
}

const fits = (body) =>
  body.startsWith('- ') && body.length <= MAX_CHARS && !EM_DASH.test(body);

let body = await generate();
if (!fits(body)) {
  body = await generate(
    `\n\nYour previous answer was ${body.length} characters, badly formatted or used an em dash. Keep it under ${MAX_CHARS - 50} characters, "- " bullets only, no em dashes.`
  );
}
if (!fits(body)) {
  console.error(
    `Generated notes don't fit the rules (${body.length} chars):\n${body}`
  );
  process.exit(1);
}

const entry = `## ${version}\n\n${body}\n\n`;
const updated = notes.replace(/^(# Release notes\s*\n\n)/, `$1${entry}`);
if (updated === notes) {
  console.error('RELEASE_NOTES.md has no "# Release notes" heading');
  process.exit(1);
}
fs.writeFileSync(NOTES, updated);
console.log(`Wrote release notes for ${version} with ${MODEL}:\n\n${body}`);
