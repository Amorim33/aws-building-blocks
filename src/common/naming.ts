const NON_ALPHANUMERIC = /[^a-z0-9-]+/g;
const DUPLICATE_DASHES = /-+/g;

function stableHash(value: string): string {
  let hash = 5381;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 33) ^ value.charCodeAt(index);
  }
  return (hash >>> 0).toString(16).padStart(8, "0").slice(0, 8);
}

export function toKebabCase(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/_/g, "-")
    .replace(NON_ALPHANUMERIC, "-")
    .replace(DUPLICATE_DASHES, "-")
    .replace(/^-+|-+$/g, "");
}

export function resourceName(
  baseName: string,
  suffix: string,
  maxLength = 63,
): string {
  const base = toKebabCase(baseName);
  const child = toKebabCase(suffix);
  const candidate = [base, child].filter(Boolean).join("-");

  if (!candidate) {
    throw new Error("Resource name cannot be empty.");
  }

  if (candidate.length <= maxLength) {
    return candidate;
  }

  const hash = stableHash(candidate);
  const reserved = hash.length + 1;
  const trimmed = candidate.slice(0, Math.max(1, maxLength - reserved));
  return `${trimmed}-${hash}`;
}
