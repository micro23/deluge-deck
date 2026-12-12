// Use Playwright's pinned browser in CI. Developers with Chrome already
// installed can run the same checks without downloading another copy.
import { existsSync } from 'node:fs';
import { chromium } from 'playwright';

export const chromiumOptions = process.env.CHROME_PATH
  ? { executablePath: process.env.CHROME_PATH }
  : process.env.CI || existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' };
