import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Worker threads work in Windows sandboxes where process spawning is denied.
    pool: 'threads',
    // Local reference checkouts and solver data are not app code.
    exclude: [...configDefaults.exclude, '.gtopen/**', '.study-data/**'],
  },
});
