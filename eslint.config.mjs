import { defineConfig, globalIgnores } from "eslint/config";
import obsidianmd from "eslint-plugin-obsidianmd";
import { fileURLToPath } from "node:url";
export default defineConfig([
  globalIgnores(["node_modules/**", "dist/**", "test-results/**", "main.js"]),
  ...obsidianmd.configs.recommended,
  {
    files: ["src/**/*.js"],
    languageOptions: {
      sourceType: "module",
      globals: {
        module: "writable",
        exports: "writable",
        require: "readonly",
        Buffer: "readonly",
      },
    },
  },
  {
    files: ["src/**/*.js", "reader/**/*.js"],
    rules: {
      "import/no-extraneous-dependencies": [
        "warn",
        { packageDir: fileURLToPath(new URL(".", import.meta.url)) },
      ],
    },
  },
  // These names exist inside the isolated Obsidian renderer driven by Playwright.
  {
    files: ["scripts/test-app.mjs", "scripts/*.e2e.mjs"],
    languageOptions: {
      globals: {
        app: "readonly",
        p: "readonly",
        sharedPath: "readonly",
        oldTrack: "readonly",
      },
    },
    rules: { "no-restricted-globals": "off" },
  },
]);
