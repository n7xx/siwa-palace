import type { Plugin } from 'vite';
export interface AssetPointer { project_id: string; url: string; size: number; original_filename: string }
export function assetSourceUrl(pointer: Pick<AssetPointer, 'project_id' | 'url'>): URL;
export function listAssetPointers(root: string): Promise<Array<AssetPointer>>;
export function portableAssetsPlugin(): Plugin;