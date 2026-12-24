/** Turbopack and webpack both run this on your files in `next dev`. The work is in next-tag.ts. */
function loader(this: any, code: string) {
  const done = this.async()
  const file = './next-tag.js'
  import(file).then(
    ({ tagNextFile }) => {
      const result = tagNextFile(code, this.resourcePath, this.getOptions())
      result ? done(null, result.code, result.map) : done(null, code)
    },
    // Never break someone's app because of WhatsThis.
  ).catch(() => done(null, code))
}

export = loader
