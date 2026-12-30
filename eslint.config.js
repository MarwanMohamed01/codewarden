import tseslint from 'typescript-eslint';
import security from 'eslint-plugin-security';

export default tseslint.config(
  { ignores: ['node_modules', '**/dist', '**/.wrangler', 'coverage'] },
  ...tseslint.configs.strictTypeChecked,
  security.configs.recommended,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  },
  // These commands read and write the files that their user names.
  { files: ['tools/**/*.ts'], rules: { 'security/detect-non-literal-fs-filename': 'off' } },
  { files: ['**/*.js'], ...tseslint.configs.disableTypeChecked },
);
