import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const reactHooksPlugin = nextVitals.find(c => c.plugins && c.plugins['react-hooks'])?.plugins['react-hooks'];
const reactPlugin = nextVitals.find(c => c.plugins && c.plugins['react'])?.plugins['react'];
const tsPlugin = nextTs.find(c => c.plugins && c.plugins['@typescript-eslint'])?.plugins['@typescript-eslint'] 
  || nextVitals.find(c => c.plugins && c.plugins['@typescript-eslint'])?.plugins['@typescript-eslint'];

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "website-desktop-app/**",
    "scripts/**",
    ".claude/**",
    "scratch/**",
    "import_menu.js",
  ]),
  {
    plugins: {
      ...(reactHooksPlugin ? { 'react-hooks': reactHooksPlugin } : {}),
      ...(reactPlugin ? { 'react': reactPlugin } : {}),
      ...(tsPlugin ? { '@typescript-eslint': tsPlugin } : {}),
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": "warn",
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/purity": "warn",
      "react-hooks/immutability": "warn",
      "react/no-unescaped-entities": "off",
      "prefer-const": "warn",
    },
  },
]);

export default eslintConfig;
