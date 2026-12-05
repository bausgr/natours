// ESLint 9 flat config: TypeScript (type-checked) for the server,
// plain browser JS for public/js (bundled by Parcel 1), Prettier last.
import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  {
    ignores: [
      'node_modules/',
      'generated/',
      'public/js/bundle.js',
      'public/js/bundle.js.map',
      'dev-data/templates/',
      'dev-data/data/tour5.js',
      '.cache/',
      '.parcel-cache/',
      'coverage/',
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.ts'],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
      globals: globals.node,
    },
    rules: {
      'no-console': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_|^(req|res|next)$' },
      ],
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    files: ['eslint.config.js'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['public/js/**/*.js', 'public/admin/js/**/*.js'],
    // The course files start with /* eslint-disable */; leave them as they are
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    languageOptions: {
      sourceType: 'module',
      globals: globals.browser,
    },
  },
  prettier,
);
