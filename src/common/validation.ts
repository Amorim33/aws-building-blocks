import * as pulumi from "@pulumi/pulumi";

export function assertCondition(
  condition: boolean,
  message: string,
): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

export function parseArnRegion(arn: string): string | undefined {
  const parts = arn.split(":");
  if (parts.length < 6 || parts[0] !== "arn") {
    return undefined;
  }

  return parts[3] || undefined;
}

export function validateCloudFrontCertificateArnRegion(
  certificateArn: pulumi.Input<string>,
): pulumi.Output<string> {
  if (typeof certificateArn === "string") {
    const region = parseArnRegion(certificateArn);
    if (!region) {
      throw new Error(`Invalid certificate ARN: ${certificateArn}`);
    }

    if (region !== "us-east-1") {
      throw new Error(
        `CloudFront certificates must be in us-east-1. Received ARN in ${region}.`,
      );
    }

    return pulumi.output(certificateArn);
  }

  const output = pulumi.output(certificateArn).apply((arn) => {
    const region = parseArnRegion(arn);
    if (!region) {
      throw new Error(`Invalid certificate ARN: ${arn}`);
    }

    if (region !== "us-east-1") {
      throw new Error(
        `CloudFront certificates must be in us-east-1. Received ARN in ${region}.`,
      );
    }

    return arn;
  });

  return output;
}

export function assertUnique(values: string[], label: string): void {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) {
      throw new Error(`Duplicate ${label}: ${value}`);
    }

    seen.add(value);
  }
}
