import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const v8 = require("node:v8");

try {
  v8.setFlagsFromString("--allow-natives-syntax");
} catch {
  // Bun does not currently implement this API. Pulumi invokes this exact flag
  // while loading closure serialization internals, so we patch only this call.
  const original = v8.setFlagsFromString.bind(v8);
  v8.setFlagsFromString = (flags: string) => {
    if (flags === "--allow-natives-syntax") {
      return;
    }

    return original(flags);
  };
}
