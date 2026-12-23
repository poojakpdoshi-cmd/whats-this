import fs from 'node:fs'

// A skipped browser test looks green. Refuse to run without a browser, so nobody takes a skip for a pass.
export default function setup() {
  const path = process.env.WT_CHROMIUM
  if (!path || !fs.existsSync(path)) {
    throw new Error(
      '\n\nNo browser, so the real-browser tests did NOT run.\n' +
      'Set WT_CHROMIUM to a Chrome or Chromium program, for example:\n' +
      '  WT_CHROMIUM=/usr/bin/google-chrome npm run test:e2e\n' +
      '  WT_CHROMIUM="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" npm run test:e2e\n',
    )
  }
  console.log(`Real-browser tests use: ${path}`)
}
