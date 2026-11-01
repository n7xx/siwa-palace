import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

// Build-time only; each pointer identifies its owner, including across remixes.
// Preserve original paths so saved local demo photo records still work.
export function assetSourceUrl(pointer) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(pointer.project_id)) {
    throw new Error('Unexpected asset pointer project');
  }
  if (!pointer.url.startsWith('/__l5e/assets-v1/')) throw new Error('Unexpected asset pointer path');
  return new URL(pointer.url, `https://id-preview--${pointer.project_id}.lovable.app`);
}

// Recursive: photos live in subfolders (e.g. src/assets/booking) and must ship too.
export async function listAssetPointers(root) {
  const directory = path.join(root, 'src/assets');
  const entries = await readdir(directory, { recursive: true });
  const files = entries.filter(file => file.endsWith('.asset.json'));
  return Promise.all(files.map(async file => JSON.parse(await readFile(path.join(directory, file), 'utf8'))));
}

export function portableAssetsPlugin() {
  let root;
  return {
    name: 'siwa-portable-assets',
    apply: 'build',
    configResolved(config) { root = config.root; },
    async generateBundle() {
      if (this.environment?.name !== 'client') return;
      const pointers = await listAssetPointers(root);
      await Promise.all(pointers.map(async pointer => {
        const response = await fetch(assetSourceUrl(pointer), { signal: AbortSignal.timeout(60000) });
        if (!response.ok) throw new Error(`Cannot package image ${pointer.original_filename}: ${response.status}`);
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (bytes.length !== pointer.size) throw new Error(`Incomplete image download: ${pointer.original_filename}`);
        this.emitFile({ type: 'asset', fileName: pointer.url.slice(1), source: bytes });
      }));
    },
  };
}