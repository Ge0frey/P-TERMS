// Preloaded by the team scripts (node --import ./scripts/node-hooks.ts).
// @pm-amm/sdk's ESM build imports `BN` by name from @anchor-lang/core, whose
// Node entry is CommonJS and doesn't expose that name to ESM importers. The
// SDK's CommonJS build has no such problem, so Node loads that one. The web
// app is bundled by Next.js and doesn't need this.
import { createRequire, registerHooks } from "node:module";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@pm-amm/sdk" || specifier === "@pm-amm/sdk/math") {
      return { url: pathToFileURL(require.resolve(specifier)).href, format: "commonjs", shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
