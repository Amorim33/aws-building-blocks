import * as pulumi from "@pulumi/pulumi";

export function toSecret(
  value: pulumi.Input<string> | undefined,
): pulumi.Input<string> | undefined {
  if (value === undefined) {
    return undefined;
  }

  return pulumi.secret(value);
}
