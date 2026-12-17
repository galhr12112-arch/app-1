// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', '.expo/*', 'coverage/*', 'src/features/video/webview/rendererHtml.generated.ts', 'supabase/functions/**'],
  },
  {
    // React Three Fiber elements (<mesh>, <meshStandardMaterial>, …) take Three.js props, not DOM props.
    files: ['src/components/studio/**/*.tsx'],
    rules: { 'react/no-unknown-property': 'off' },
  },
]);
