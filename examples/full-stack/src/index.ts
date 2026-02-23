import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  AuroraClusterDeployment,
  LoadBalancerDeployment,
  RdsInstanceDeployment,
  SecurityGroupDeployment,
  SubnetDeployment,
  VpcDeployment,
  WebsiteDeployment,
  WorkerTaskDeployment,
} from "../../../src/index";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const lambdaCodePath = resolve(__dirname, "../../shared/worker-lambda");

const vpc = new VpcDeployment("core-vpc", {
  cidrBlock: "10.42.0.0/16",
});

if (!vpc.internetGatewayId) {
  throw new Error("VpcDeployment did not produce an internetGatewayId.");
}

const subnets = new SubnetDeployment("core-subnets", {
  vpcId: vpc.vpcId,
  internetGatewayId: vpc.internetGatewayId,
  subnets: [
    {
      name: "public-a",
      cidrBlock: "10.42.1.0/24",
      availabilityZone: "us-east-1a",
      type: "public",
    },
    {
      name: "public-b",
      cidrBlock: "10.42.2.0/24",
      availabilityZone: "us-east-1b",
      type: "public",
    },
    {
      name: "private-a",
      cidrBlock: "10.42.11.0/24",
      availabilityZone: "us-east-1a",
      type: "private",
    },
    {
      name: "private-b",
      cidrBlock: "10.42.12.0/24",
      availabilityZone: "us-east-1b",
      type: "private",
    },
  ],
  natGateway: {
    enabled: true,
    strategy: "per-az",
  },
});

const albSecurityGroup = new SecurityGroupDeployment("alb-sg", {
  vpcId: vpc.vpcId,
  description: "ALB ingress",
  ingressRules: [
    {
      protocol: "tcp",
      fromPort: 80,
      toPort: 80,
      cidrBlocks: ["0.0.0.0/0"],
    },
  ],
});

const appSecurityGroup = new SecurityGroupDeployment("app-sg", {
  vpcId: vpc.vpcId,
  description: "Application ingress from ALB",
  ingressRules: [
    {
      protocol: "tcp",
      fromPort: 80,
      toPort: 80,
      sourceSecurityGroupId: albSecurityGroup.securityGroupId,
    },
  ],
});

const workerSecurityGroup = new SecurityGroupDeployment("worker-sg", {
  vpcId: vpc.vpcId,
  description: "Worker lambda egress",
});

const databaseSecurityGroup = new SecurityGroupDeployment("db-sg", {
  vpcId: vpc.vpcId,
  description: "Database ingress from app and worker",
  ingressRules: [
    {
      protocol: "tcp",
      fromPort: 5432,
      toPort: 5432,
      sourceSecurityGroupId: appSecurityGroup.securityGroupId,
    },
    {
      protocol: "tcp",
      fromPort: 5432,
      toPort: 5432,
      sourceSecurityGroupId: workerSecurityGroup.securityGroupId,
    },
  ],
});

const alb = new LoadBalancerDeployment("app-alb", {
  kind: "alb",
  subnetIds: subnets.publicSubnetIds,
  securityGroupIds: [albSecurityGroup.securityGroupId],
  targetGroups: [
    {
      name: "app-http",
      port: 80,
      protocol: "HTTP",
      targetType: "ip",
    },
  ],
  listeners: [
    {
      port: 80,
      protocol: "HTTP",
      defaultTargetGroup: "app-http",
    },
  ],
});

const nlb = new LoadBalancerDeployment("app-nlb", {
  kind: "nlb",
  subnetIds: subnets.publicSubnetIds,
  targetGroups: [
    {
      name: "tcp-service",
      port: 9000,
      protocol: "TCP",
      targetType: "ip",
    },
  ],
  listeners: [
    {
      port: 9000,
      protocol: "TCP",
      defaultTargetGroup: "tcp-service",
    },
  ],
});

const website = new WebsiteDeployment("website", {
  spaMode: true,
  enableAccessLogs: true,
});

const worker = new WorkerTaskDeployment("worker", {
  lambdaCodePath,
  handler: "index.handler",
  vpcConfig: {
    subnetIds: subnets.privateSubnetIds,
    securityGroupIds: [workerSecurityGroup.securityGroupId],
  },
});

const rds = new RdsInstanceDeployment("app-rds", {
  subnetIds: subnets.privateSubnetIds,
  vpcSecurityGroupIds: [databaseSecurityGroup.securityGroupId],
  engine: "postgres",
  dbName: "appdb",
  username: "appadmin",
  instanceClass: "db.t4g.micro",
});

const aurora = new AuroraClusterDeployment("app-aurora", {
  subnetIds: subnets.privateSubnetIds,
  vpcSecurityGroupIds: [databaseSecurityGroup.securityGroupId],
  dbName: "clusterdb",
  masterUsername: "clusteradmin",
  instanceClass: "db.t4g.medium",
});

export const albDnsName = alb.loadBalancerDnsName;
export const nlbDnsName = nlb.loadBalancerDnsName;
export const websiteDomain = website.distributionDomainName;
export const workerQueueArn = worker.queueArn;
export const rdsEndpoint = rds.endpoint;
export const auroraWriterEndpoint = aurora.writerEndpoint;
