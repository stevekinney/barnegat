import { defineConfig, devices } from '@playwright/test';

// `scripts/test-browser.ts` says which application to test.
const address = process.env['APPLICATION_ADDRESS'];
if (address === undefined) {
  throw new Error('Run the browser tests with "bun run test:browser".');
}

export default defineConfig({
  testDir: 'tests/browser',
  outputDir: '../../tmp/test-browser',
  // The tests share one development server with whoever is working in this checkout.
  workers: 2,
  fullyParallel: true,
  forbidOnly: true,
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: address,
    // The development server's certificate is Portless's own.
    ignoreHTTPSErrors: true,
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'bun src/testing/shell-fixture-server.ts',
    // The port is whichever was free, so the server says where it is.
    wait: { stdout: /Shell fixture at (?<shell_fixture_address>\S+)/ },
  },
});
