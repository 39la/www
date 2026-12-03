import { defineConfig } from "vite-plus";

const ignorePatterns = [
  "**/dist/**",
  "node_modules/**",
  "**/.astro/**",
  ".tmp/**",
  ".saqula/**",
  "packages/app/public/**",
  "packages/app/src/styles/fonts.generated.css",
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
    env: {
      builtin: true,
    },
    ignorePatterns,
    options: {
      typeAware: true,
      typeCheck: false,
    },
  },
});
