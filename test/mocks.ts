import * as pulumi from "@pulumi/pulumi";

export interface MockedResource {
  type: string;
  name: string;
  inputs: Record<string, unknown>;
}

const resources: MockedResource[] = [];
let initialized = false;

function defaultArn(type: string, name: string): string {
  return `arn:aws:mock:us-east-1:123456789012:${type}:${name}`;
}

export function initializePulumiMocks(): void {
  if (initialized) {
    return;
  }

  pulumi.runtime.setMocks(
    {
      newResource: (args) => {
        const id = `${args.name}-id`;
        const state: Record<string, unknown> = {
          ...args.inputs,
          id,
          arn: (args.inputs as { arn?: string }).arn ?? defaultArn(args.type, args.name),
          name: (args.inputs as { name?: string }).name ?? args.name,
        };

        if (args.type === "aws:s3/bucket:Bucket") {
          const bucketName =
            (args.inputs as { bucket?: string }).bucket ?? `${args.name}-bucket`;
          state.bucket = bucketName;
          state.bucketRegionalDomainName = `${bucketName}.s3.us-east-1.amazonaws.com`;
          state.bucketDomainName = `${bucketName}.s3.amazonaws.com`;
        }

        if (args.type === "aws:cloudfront/distribution:Distribution") {
          state.domainName = `${args.name}.cloudfront.net`;
        }

        if (args.type === "aws:sqs/queue:Queue") {
          state.url = `https://sqs.us-east-1.amazonaws.com/123456789012/${args.name}`;
        }

        if (args.type === "aws:lb/loadBalancer:LoadBalancer") {
          state.dnsName = `${args.name}.elb.amazonaws.com`;
          state.zoneId = "ZMOCK123";
        }

        if (args.type === "aws:rds/instance:Instance") {
          state.identifier = `${args.name}-identifier`;
          state.endpoint = `${args.name}.db.local`;
          state.port = 5432;
        }

        if (args.type === "aws:rds/cluster:Cluster") {
          state.clusterIdentifier = `${args.name}-cluster`;
          state.endpoint = `${args.name}.writer.db.local`;
          state.readerEndpoint = `${args.name}.reader.db.local`;
          state.port = 5432;
        }

        resources.push({
          type: args.type,
          name: args.name,
          inputs: state,
        });

        return {
          id,
          state,
        };
      },
      call: (args) => {
        if (args.token === "aws:iam/getPolicyDocument:getPolicyDocument") {
          return {
            id: "mock-policy-document",
            json: JSON.stringify({ Version: "2012-10-17", Statement: [] }),
          };
        }

        if (args.token === "aws:ec2/getSubnet:getSubnet") {
          return {
            id: args.inputs.id,
            vpcId: "vpc-mocked",
          };
        }

        return args.inputs;
      },
    },
    "aws-building-blocks-test-project",
    "unit-test",
    false,
  );

  initialized = true;
}

export function resetMockedResources(): void {
  resources.length = 0;
}

export function getMockedResourcesByType(type: string): MockedResource[] {
  return resources.filter((resource) => resource.type === type);
}

export function getAllMockedResources(): MockedResource[] {
  return [...resources];
}

export async function waitForOutput<T>(
  output: pulumi.Output<T>,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error("Timed out waiting for Pulumi output to resolve."));
    }, 5000);

    output.apply((value) => {
      clearTimeout(timeout);
      resolve(value);
      return value;
    });
  });
}

export async function flushPulumiWork(): Promise<void> {
  let stableIterations = 0;
  let previousCount = -1;

  while (stableIterations < 2) {
    await new Promise<void>((resolve) => {
      setTimeout(() => resolve(), 0);
    });

    if (resources.length === previousCount) {
      stableIterations += 1;
    } else {
      stableIterations = 0;
      previousCount = resources.length;
    }
  }
}
