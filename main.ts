// BotArena entrypoint: copy game/ + screenshots/ to the output directory and
// write dossier.json with make.fun's vendored buildDossier library.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, chmodSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

// /output is a mount point owned by root while the grader runs as an
// unprivileged user: chmod'ing it would fail with EPERM and abort the run.
// Only chmod it when this process created it, and never remove the
// directory itself — only clear its contents.
let createdOutputDir = false;
if (!existsSync(outputDir)) {
  mkdirSync(outputDir, { recursive: true });
  createdOutputDir = true;
}
if (createdOutputDir) {
  try {
    chmodSync(outputDir, 0o755);
  } catch {
    // Ignore EPERM etc.: the directory already exists and is usable.
  }
}
for (const entry of readdirSync(outputDir)) {
  rmSync(join(outputDir, entry), { recursive: true, force: true });
}

cpSync(join(repoRoot, 'game'), join(outputDir, 'game'), { recursive: true });
cpSync(join(repoRoot, 'screenshots'), join(outputDir, 'screenshots'), { recursive: true });

// cpSync preserves source modes, so a read-only source tree would leave
// read-only copies behind. Normalize every copied directory to 0755 and
// every copied file to 0644.
function normalizeModes(path: string): void {
  if (statSync(path).isDirectory()) {
    chmodSync(path, 0o755);
    for (const entry of readdirSync(path)) {
      normalizeModes(join(path, entry));
    }
  } else {
    chmodSync(path, 0o644);
  }
}
normalizeModes(join(outputDir, 'game'));
normalizeModes(join(outputDir, 'screenshots'));

// Caps mirror the gate: 160 KiB of source text, at most 4 screenshots of
// at most 256 KiB each.
const dossier = buildDossier(outputDir, {
  text_max_bytes: 163_840,
  screenshots: { max: 4, max_bytes: 256 * 1024 },
  game_max_files: 993,
  game_max_bytes: 48 * 1024 * 1024,
  game_path_max_bytes: 1000,
});
writeFileSync(join(outputDir, 'dossier.json'), dossier);
chmodSync(join(outputDir, 'dossier.json'), 0o644);
console.log(`BotArena dossier written to ${join(outputDir, 'dossier.json')} (${dossier.length} bytes)`);
