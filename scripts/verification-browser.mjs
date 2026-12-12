import { chromium, firefox, webkit } from 'playwright';
import { chromiumOptions } from './chromium-options.mjs';

export function launchVerificationBrowser(name = process.env.DECK_BROWSER || 'chromium') {
  const engines = { chromium, firefox, webkit };
  if (!Object.hasOwn(engines, name)) throw new Error('Choose chromium, firefox or webkit with DECK_BROWSER');
  return engines[name].launch(name === 'chromium' ? chromiumOptions : {});
}
