# Publishing checklist (for the maintainer)

Nothing here has been done yet. Each step makes something public, so it's yours to run.

1. Create an empty GitHub repo named `whats-this` and push `main` (see HOW_TO_APPLY.md next to each patch).
2. Add `"repository"`, `"homepage"` and `"bugs"` to package.json with the repo's address.
3. Check the name is still free: `npm view whats-this` should say 404.
4. `npm login`, then `npm publish --access public`. `prepublishOnly` builds and runs all tests first.
5. Try it in a fresh Vite app: `npx whats-this init`, `npm install`, `npm run dev`, Alt + click.
