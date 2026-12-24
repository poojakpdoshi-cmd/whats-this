/** Starts a real Chromium for the end-to-end tests. Set WT_CHROMIUM to a Chrome or Chromium binary. */
import { chromium, type Browser } from 'playwright-core'
import fs from 'node:fs'

export const CHROMIUM = process.env.WT_CHROMIUM ?? ''
export const hasBrowser = !!CHROMIUM && fs.existsSync(CHROMIUM)

// Small containers have no GPU process or sandbox to spare, so Chromium needs these to start there.
// The full Google Chrome on GitHub's runners is the opposite: software graphics fail to start inside
// the main process, and with --in-process-gpu that takes the whole browser down.
const CONTAINER_ARGS = ['--no-zygote', '--disable-setuid-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--in-process-gpu']

export function launch(): Promise<Browser> {
  return chromium.launch({
    executablePath: CHROMIUM,
    args: ['--no-sandbox', '--font-render-hinting=none', ...(process.env.GITHUB_ACTIONS ? [] : CONTAINER_ARGS)],
  })
}
