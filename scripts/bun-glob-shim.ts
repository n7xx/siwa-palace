// @ts-nocheck
import { plugin } from 'bun';
plugin({ name: 'glob', setup(b) { b.onLoad({ filter: /src\/lib\/locales\.ts$/ }, async a => ({ contents: (await Bun.file(a.path).text()).replace('import.meta.glob<{ default: Record<string, string> }>("./locales/*.json")', '({})'), loader: 'ts' })); } });
