// Independent Vite configuration for Siwa Palace.
//
// This replaces the former hosted-platform config wrapper. It wires the
// official plugins directly: Tailwind CSS 4, TypeScript path aliases,
// TanStack Start (SSR with the custom src/server.ts entry), Nitro for the
// production Node.js server build, and the React plugin.
//
// Production target: a normal Node.js server (Nitro "node-server" preset),
// intended for self-hosting on a VPS. Vercel preview deployments are also
// supported from the same codebase through Nitro's provider auto-detection.
// No hosted editor, sandbox, or CDN integration is required to develop,
// build, test, or deploy this app.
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
        // Dual-deployment preset selection. Nitro automatically detects
        // known hosting providers from the build environment, so Vercel
        // builds use the "vercel" preset. Everywhere else, including
        // Hostinger VPS production and local builds, the default is the
        // standalone Node.js server ("node-server"). Setting the
        // NITRO_PRESET environment variable explicitly overrides both
        // automatic detection and this default.
        defaultPreset: "node-server",
        // Pre-compress public assets (JS/CSS/fonts) at build time.
        // Without this the Node server ships ~1 MB of uncompressed
        // script on the home page; gzip/brotli cut transfer roughly
        // threefold with zero runtime cost.
        compressPublicAssets: { gzip: true, brotli: true },
        // Nitro serves static assets before src/server.ts, so static files
        // need the same baseline headers at the Nitro layer. Dynamic HTML
        // and API responses also get them from security-headers.server.ts.
        routeRules: {
          "/**": {
            headers: {
              "content-security-policy":
                "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self' https://accounts.google.com https://appleid.apple.com; script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob: https:; media-src 'self' blob: https:; connect-src 'self' https: wss:; frame-src https://challenges.cloudflare.com; worker-src 'self' blob:; manifest-src 'self'; upgrade-insecure-requests",
              "cross-origin-opener-policy": "same-origin",
              "cross-origin-resource-policy": "same-origin",
              "permissions-policy":
                "accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()",
              "referrer-policy": "strict-origin-when-cross-origin",
              "strict-transport-security": "max-age=31536000; includeSubDomains",
              "x-content-type-options": "nosniff",
              "x-frame-options": "DENY",
              ...(process.env["APP_ENV"] === "staging"
                ? { "x-robots-tag": "noindex, nofollow, noarchive" }
                : {}),
            },
          },
        },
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
