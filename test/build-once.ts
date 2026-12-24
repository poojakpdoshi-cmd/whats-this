import { execSync } from 'node:child_process'

export default function setup() {
  execSync('npm run --silent build', { stdio: 'inherit' })
}
