import type * as pulumi from "@pulumi/pulumi";

export type Tags = Record<string, pulumi.Input<string>>;

export function mergeTags(
  defaults: Tags | undefined,
  specific: Tags | undefined,
): Tags | undefined {
  if (!defaults && !specific) {
    return undefined;
  }

  return {
    ...(defaults ?? {}),
    ...(specific ?? {}),
  };
}
