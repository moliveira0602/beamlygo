import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/release/**', '**/node_modules/**', 'legacy/**', '**/test-results/**', '**/*.cjs', '**/coverage/**', 'apps/site/assets/vendor/**'] },
  { languageOptions: { globals: { ...globals.node, ...globals.browser } } },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'off', // mensagens IPC/WS são validadas com Zod nas fronteiras
      'no-restricted-globals': ['error', { name: 'eval' }],
      'no-eval': 'error',
      'no-implied-eval': 'error',
    },
  },
);
