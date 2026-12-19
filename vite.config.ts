import { defineConfig } from "vite-plus";

const ignorePatterns = [
  "**/dist/**",
  "node_modules/**",
  "**/.astro/**",
  ".tmp/**",
  ".saqula/**",
  "docs/**",
  "packages/app/public/**",
  "packages/app-astro/public/**",
  "packages/app/src/styles/fonts.generated.css",
  "packages/app-astro/src/styles/fonts.generated.css",
  "content/**",
  "packages/app/site.config.json",
  "site.config.json",
];

export default defineConfig({
  fmt: {
    astro: true,
    ignorePatterns,
  },
  lint: {
    plugins: ["typescript", "unicorn", "oxc"],
    categories: {
      correctness: "error",
    },
    rules: {
      "typescript/no-explicit-any": "error",
      "typescript/no-redundant-type-constituents": "error",
      "typescript/no-unsafe-type-assertion": "error",
      "typescript/no-non-null-assertion": "error",
      "typescript/no-unnecessary-type-assertion": "error",
      "typescript/switch-exhaustiveness-check": "error",
    },
    env: {
      builtin: true,
    },
    ignorePatterns,
    overrides: [
      {
        files: ["**/tests/**", "**/*.test.ts"],
        rules: {
          "typescript/no-explicit-any": "off",
          "typescript/no-unsafe-type-assertion": "off",
          "typescript/no-non-null-assertion": "off",
          "typescript/no-unnecessary-type-assertion": "off",
        },
      },
      {
        files: [
          "packages/app/src/**",
          "packages/app-core/src/**",
          "packages/media/src/**",
          "packages/visibility/src/**",
          "packages/cosense/src/**",
          "packages/link-cards/src/**",
          "packages/og/src/**",
          "packages/dialects/src/ox/**",
        ],
        rules: {
          "typescript/no-unsafe-type-assertion": "off",
          "typescript/no-unnecessary-type-assertion": "off",
          "typescript/no-base-to-string": "off",
        },
      },
    ],
    options: {
      typeAware: true,
      typeCheck: false,
    },
  },
});
