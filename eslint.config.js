import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'node_modules', '.idea'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
);
