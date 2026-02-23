# AWS Building Blocks (Pulumi)

Reusable Pulumi TypeScript building blocks for AWS infrastructure.

## Included components

- `VpcDeployment`
- `SubnetDeployment`
- `SecurityGroupDeployment`
- `WebsiteDeployment` (private S3 + CloudFront OAC)
- `WorkerTaskDeployment` (SQS + Lambda + DLQ)
- `LoadBalancerDeployment` (ALB/NLB)
- `RdsInstanceDeployment`
- `AuroraClusterDeployment`

## Install

```bash
bun install
```

## Scripts

```bash
bun run build
bun run test
bun run check:examples
```

## Usage

```ts
import { WebsiteDeployment, WorkerTaskDeployment } from "aws-building-blocks";

const website = new WebsiteDeployment("website", {
  spaMode: true,
  enableAccessLogs: true,
});

const worker = new WorkerTaskDeployment("worker", {
  lambdaCodePath: "./lambda",
  handler: "index.handler",
});
```

## Security defaults

- S3 content buckets are private with public access block.
- CloudFront origin access uses OAC.
- SQS queues use SSE.
- Worker DLQ is enabled by default.
- RDS/Aurora use storage encryption and deletion protection defaults.
- Managed DB passwords are enabled by default (`manageMasterUserPassword=true`).

## Examples

- `examples/website`
- `examples/worker`
- `examples/full-stack`

Each example contains its own `Pulumi.yaml` and `src/index.ts` entrypoint.
