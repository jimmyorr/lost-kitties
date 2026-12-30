import { execSync } from 'node:child_process';

// Stops a release that would pick up uncommitted changes.
function getGitStatus() {
  try {
    const output = execSync('git status --porcelain', {
      encoding: 'utf-8',
    });
    if (!output.trim()) return [];
    return output.split('\n').filter((line) => line.length > 0);
  } catch (error) {
    console.error('Failed to run git status:', error.message);
    process.exit(1);
  }
}

const statusLines = getGitStatus();
if (statusLines.length === 0) {
  process.exit(0);
}

console.error('\n❌ Release check failed:');
console.error(
  'Uncommitted changes or untracked files detected in repository:'
);
statusLines.forEach((line) => console.error(`  ${line}`));
console.error(
  '\nPlease commit or stash all changes before creating a release.\n'
);
process.exit(1);
