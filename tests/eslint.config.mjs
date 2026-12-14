// Lint rules for the automatic checks (.github/workflows/checks.yml): React's rules for hooks,
// and no unused code.
import tseslint from "typescript-eslint";
import hooks from "eslint-plugin-react-hooks";

// The code mentions a Next.js lint rule in a few places (plain <img> for photos is deliberate);
// it's known here so those mentions aren't errors.
const next = { rules: { "no-img-element": { create: () => ({}) } } };

export default [
  {
    files: ["**/*.ts", "**/*.tsx"],
    languageOptions: { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } },
    linterOptions: { reportUnusedDisableDirectives: "off" },
    plugins: { "react-hooks": hooks, "@typescript-eslint": tseslint.plugin, "@next/next": next },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" }],
    },
  },
];
