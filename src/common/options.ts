import * as pulumi from "@pulumi/pulumi";

export function childResourceOptions(
  parent: pulumi.ComponentResource,
  opts?: pulumi.ComponentResourceOptions,
): pulumi.CustomResourceOptions {
  const { providers: _ignoredProviders, parent: _ignoredParent, ...rest } =
    (opts ?? {}) as pulumi.ComponentResourceOptions & { providers?: unknown };

  return {
    ...(rest as pulumi.CustomResourceOptions),
    parent,
  };
}
