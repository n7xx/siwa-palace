// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- Bun preload shim; the `bun` module types are not installed, so this file stays unchecked on purpose.
// @ts-nocheck
import { plugin } from "bun";
plugin({
  name: "glob",
  setup(b) {
    b.onLoad({ filter: /src\/lib\/locales\.ts$/ }, async (a) => ({
      contents: (await Bun.file(a.path).text()).replace(
        'import.meta.glob<{ default: Record<string, string> }>("./locales/*.json")',
        "({})",
      ),
      loader: "ts",
    }));
  },
});
