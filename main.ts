// BotArena entrypoint: copy game/ + screenshots/ to the output directory and
// write dossier.json with make.fun's vendored buildDossier library.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, chmodSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

// /output is a mount point: create it if needed, chmod it, but never remove
// or chmod-away the directory itself — only clear its contents.
if (!existsSync(outputDir)) mkdirSync(outputDir, { recursive: true });
chmodSync(outputDir, 0o755);
for (const entry of readdirSync(outputDir)) {
  rmSync(join(outputDir, entry), { recursive: true, force: true });
}

cpSync(join(repoRoot, 'game'), join(outputDir, 'game'), { recursive: true });
cpSync(join(repoRoot, 'screenshots'), join(outputDir, 'screenshots'), { recursive: true });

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
console.log(`BotArena dossier written to ${join(outputDir, 'dossier.json')} (${dossier.length} bytes)`);
