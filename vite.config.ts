// Independent Vite configuration for Siwa Palace.
//
// This replaces the former hosted-platform config wrapper. It wires the
// official plugins directly: Tailwind CSS 4, TypeScript path aliases,
// TanStack Start (SSR with the custom src/server.ts entry), Nitro for the
// production Node.js server build, and the React plugin.
//
// Production target: a normal Node.js server (Nitro "node-server" preset),
// intended for self-hosting on a VPS. No hosted preview, sandbox, or CDN
// integration is required to develop, build, test, or deploy this app.
import { defineConfig, loadEnv, type PluginOption } from "vite";
import tailwindcss from "@tailwindcss/vite";
import tsConfigPaths from "vite-tsconfig-paths";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";

/**
 * Server-only import protection. Exported so tests can inspect the exact
 * effective options structurally instead of matching config source text.
 * Client code must never import *.server.* modules, anything under a
 * server/ directory, or the server-only specifiers; violations are build
 * errors in every mode, with no include/exclude exceptions.
 */
export const importProtectionOptions = {
  enabled: true as const,
  behavior: "error" as const,
  client: {
    files: ["**/*.server.*", "**/server/**"],
    specifiers: ["server-only", "@tanstack/react-start/server-only"],
  },
};

export default defineConfig(async ({ command, mode }) => {
  const plugins: PluginOption[] = [
    tailwindcss(),
    tsConfigPaths({ projects: ["./tsconfig.json"] }),
    tanstackStart({
      importProtection: importProtectionOptions,
      // Redirect TanStack Start's bundled server entry to src/server.ts
      // (our SSR error wrapper). Nitro builds from this entry.
      server: { entry: "server" },
    }),
  ];

  if (command === "build") {
    const { nitro } = await import("nitro/vite");
    plugins.push(
      nitro({
        // Explicit Node.js server preset for VPS self-hosting. The
        // NITRO_PRESET environment variable can still override it for
        // local verification, but the default never targets a hosted
        // edge platform.
        preset: process.env["NITRO_PRESET"] || "node-server",
      }),
    );
  }

  plugins.push(viteReact());

  // Expose VITE_* variables to import.meta.env at build time, matching
  // Vite's documented env handling for client code.
  const loadedEnv = loadEnv(mode, process.cwd(), "VITE_");
  const envDefine: Record<string, string> = {};
  for (const [key, value] of Object.entries(loadedEnv)) {
    envDefine[`import.meta.env.${key}`] = JSON.stringify(value);
  }

  return {
    define: envDefine,
    css: { transformer: "lightningcss" as const },
    resolve: {
      alias: { "@": `${process.cwd()}/src` },
      dedupe: [
        "react",
        "react-dom",
        "react/jsx-runtime",
        "react/jsx-dev-runtime",
        "@tanstack/react-query",
        "@tanstack/query-core",
      ],
    },
    optimizeDeps: {
      include: [
        "react",
        "react-dom",
        "react-dom/client",
        "react/jsx-runtime",
        "react/jsx-dev-runtime",
      ],
      ignoreOutdatedRequests: true,
    },
    server: {
      host: "::",
      port: 8080,
      watch: {
        awaitWriteFinish: { stabilityThreshold: 1000, pollInterval: 100 },
      },
    },
    plugins,
  };
});
