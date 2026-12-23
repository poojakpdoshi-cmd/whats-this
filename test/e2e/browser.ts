/** Starts a real Chromium for the end-to-end tests. Set WT_CHROMIUM to a Chrome or Chromium binary. */
import { chromium, type Browser } from 'playwright-core'
import fs from 'node:fs'

export const CHROMIUM = process.env.WT_CHROMIUM ?? ''
export const hasBrowser = !!CHROMIUM && fs.existsSync(CHROMIUM)

export function launch(): Promise<Browser> {
  return chromium.launch({
    executablePath: CHROMIUM,
    args: ['--no-sandbox', '--no-zygote', '--disable-setuid-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--in-process-gpu', '--font-render-hinting=none'],
  })
}
