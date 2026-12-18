import eslintConfig from '@cic-it-nancy/eslint-config-typescript/recommended';
import { defineConfig } from 'eslint/config';
import globals from 'globals';

export default defineConfig({
    extends: [eslintConfig],
    files: ['**/*.{js,mjs,ts,mts}'],
    languageOptions: {
        ecmaVersion: 2022,
        globals: {
            ...globals.browser,
            ...globals.node,
        },
        parserOptions: {
            project: ['./tsconfig.eslint.json', './tsconfig.json'],
            tsconfigRootDir: import.meta.dirname,
        },
    },
    plugins: {},
    rules: {
        'import/no-unresolved': 'off',
    },
});
