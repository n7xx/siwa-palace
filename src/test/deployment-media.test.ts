import { describe, expect, it, vi } from 'vitest';
import { brandImageMetadata, socialImageUrl } from '@/lib/social-metadata';
import { assetSourceUrl, listAssetPointers, portableAssetsPlugin } from '../../scripts/deployment-assets.mjs';

describe('Deployment media', () => {
  it('creates absolute matching branded social tags', () => {
    const tags = brandImageMetadata();
    expect(tags.find(tag => tag.property === 'og:image')?.content).toMatch(/^https:\/\//);
    expect(tags.find(tag => tag.property === 'og:image')?.content).toBe(tags.find(tag => tag.name === 'twitter:image')?.content);
    expect(socialImageUrl('https://hotel.example')).toMatch(/^https:\/\/hotel\.example\/__l5e\//);
    expect(socialImageUrl('not-a-url')).toMatch(/^https:\/\//);
  });
  it('resolves images using their owning project, not a previous remix', () => {
    const url = '/__l5e/assets-v1/96b35eb6-2c18-47c8-94a6-aaf1e28204db/apple-signin-logo-dark.png';
    expect(assetSourceUrl({ project_id: 'e41d6a76-71be-4294-b599-1a3db1c3cfa8', url }).href)
      .toBe(`https://id-preview--e41d6a76-71be-4294-b599-1a3db1c3cfa8.lovable.app${url}`);
    expect(assetSourceUrl({ project_id: '1127bb12-f59c-4b45-95a0-cb09c7a03785', url }).href)
      .toBe(`https://id-preview--1127bb12-f59c-4b45-95a0-cb09c7a03785.lovable.app${url}`);
  });
  it('rejects invalid source projects and paths', () => {
    expect(() => assetSourceUrl({ project_id: 'untrusted.example', url: '/__l5e/assets-v1/logo.png' })).toThrow('Unexpected asset pointer project');
    expect(() => assetSourceUrl({ project_id: 'e41d6a76-71be-4294-b599-1a3db1c3cfa8', url: 'https://untrusted.example/logo.png' })).toThrow('Unexpected asset pointer path');
  });
  it('finds image pointers in subfolders such as the property photo gallery', async () => {
    const urls = new Set((await listAssetPointers(process.cwd())).map(pointer => pointer.url));
    const { readdir, readFile } = await import('node:fs/promises');
    const galleryFiles = (await readdir('src/assets/booking')).filter(file => file.endsWith('.asset.json'));
    expect(galleryFiles.length).toBeGreaterThan(0);
    for (const file of galleryFiles) {
      const pointer = JSON.parse(await readFile(`src/assets/booking/${file}`, 'utf8'));
      expect(urls.has(pointer.url)).toBe(true);
    }
  });
  it('packages every pointer from its owning project at the same static path', async () => {
    const pointers = await listAssetPointers(process.cwd());
    const emitted: Array<{ fileName: string }> = [];
    const plugin = portableAssetsPlugin() as any;
    vi.stubGlobal('fetch', vi.fn(async (url: URL) => {
      const pointer = pointers.find(item => item.url === url.pathname);
      const ok = pointer !== undefined && url.origin === `https://id-preview--${pointer.project_id}.lovable.app`;
      return { ok, status: ok ? 200 : 404, arrayBuffer: async () => new ArrayBuffer(pointer?.size ?? 0) };
    }));
    try {
      plugin.configResolved({ root: process.cwd() });
      await plugin.generateBundle.call({ environment: { name: 'client' }, emitFile: (file: { fileName: string }) => emitted.push(file) });
      expect(emitted.map(file => `/${file.fileName}`).sort()).toEqual(pointers.map(pointer => pointer.url).sort());
    } finally { vi.unstubAllGlobals(); }
  });
  it('still fails explicitly when an image is missing', async () => {
    const plugin = portableAssetsPlugin() as any;
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404 })));
    try {
      plugin.configResolved({ root: process.cwd() });
      await expect(plugin.generateBundle.call({ environment: { name: 'client' }, emitFile: vi.fn() }))
        .rejects.toThrow(/Cannot package image .*: 404/);
    } finally { vi.unstubAllGlobals(); }
  });
  it('rejects incomplete image downloads rather than emitting broken files', async () => {
    const plugin = portableAssetsPlugin() as any;
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) })));
    try {
      plugin.configResolved({ root: process.cwd() });
      await expect(plugin.generateBundle.call({ environment: { name: 'client' }, emitFile: vi.fn() }))
        .rejects.toThrow('Incomplete image download');
    } finally { vi.unstubAllGlobals(); }
  });
});