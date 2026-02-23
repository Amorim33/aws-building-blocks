# Component Notes

## Network

### `VpcDeployment`
Creates a VPC and, by default, an internet gateway.

### `SubnetDeployment`
Creates public/private subnets and route tables. Supports optional NAT gateways with:

- `single`
- `per-az` (default when NAT is enabled)

### `SecurityGroupDeployment`
Creates a security group with explicit ingress/egress rules.

Egress semantics:

- `egressRules === undefined` -> allow-all egress
- `egressRules === []` -> no egress rules

## Application

### `WebsiteDeployment`
Creates private S3 + CloudFront distribution with OAC. Optional custom domain support validates ACM certificate region (`us-east-1`).

### `WorkerTaskDeployment`
Creates SQS queue, optional DLQ, Lambda worker, and event source mapping.

Visibility timeout is enforced to be at least `6 * timeoutSeconds`.

### `LoadBalancerDeployment`
Supports ALB and NLB through a discriminated union API. Creates load balancer, target groups, and listeners.

### `RdsInstanceDeployment`
Creates DB subnet group + RDS instance. Defaults to managed master password.

### `AuroraClusterDeployment`
Creates DB subnet group + Aurora cluster + cluster instances. Defaults to managed master password.
