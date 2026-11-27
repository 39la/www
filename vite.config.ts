import { defineConfig } from "vite-plus";

const ignorePatterns = [
  "dist/**",
  "node_modules/**",
  ".astro/**",
  ".tmp/**",
  ".saqula/**",
  "public/**",
  "content/**",
  "site.config.json",
];

export default defineConfig({
  fmt: {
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
      typeCheck: true,
    },
  },
});
