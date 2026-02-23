import { beforeEach, describe, expect, test } from "bun:test";

import {
  SecurityGroupDeployment,
  SubnetDeployment,
  VpcDeployment,
} from "../src/index";
import {
  flushPulumiWork,
  getMockedResourcesByType,
  initializePulumiMocks,
  resetMockedResources,
  waitForOutput,
} from "./mocks";

initializePulumiMocks();

describe("network building blocks", () => {
  beforeEach(() => {
    resetMockedResources();
  });

  test("VpcDeployment creates a VPC and internet gateway by default", async () => {
    const deployment = new VpcDeployment("test-vpc", {
      cidrBlock: "10.0.0.0/16",
    });

    await waitForOutput(deployment.vpcId);
    await flushPulumiWork();

    const vpcs = getMockedResourcesByType("aws:ec2/vpc:Vpc");
    const gateways = getMockedResourcesByType("aws:ec2/internetGateway:InternetGateway");

    expect(vpcs.length).toBe(1);
    expect(gateways.length).toBe(1);
  });

  test("SubnetDeployment creates per-az NAT gateways when configured", async () => {
    const deployment = new SubnetDeployment("test-subnets", {
      vpcId: "vpc-123",
      internetGatewayId: "igw-123",
      natGateway: {
        enabled: true,
        strategy: "per-az",
      },
      subnets: [
        {
          name: "public-a",
          cidrBlock: "10.0.1.0/24",
          availabilityZone: "us-east-1a",
          type: "public",
        },
        {
          name: "public-b",
          cidrBlock: "10.0.2.0/24",
          availabilityZone: "us-east-1b",
          type: "public",
        },
        {
          name: "private-a",
          cidrBlock: "10.0.11.0/24",
          availabilityZone: "us-east-1a",
          type: "private",
        },
        {
          name: "private-b",
          cidrBlock: "10.0.12.0/24",
          availabilityZone: "us-east-1b",
          type: "private",
        },
      ],
    });

    await Promise.all(deployment.privateSubnetIds.map((id) => waitForOutput(id)));
    await flushPulumiWork();

    const natGateways = getMockedResourcesByType("aws:ec2/natGateway:NatGateway");
    const routeTables = getMockedResourcesByType("aws:ec2/routeTable:RouteTable");

    expect(natGateways.length).toBe(2);
    expect(routeTables.length).toBeGreaterThanOrEqual(3);
  });

  test("SubnetDeployment supports single NAT gateway strategy", async () => {
    const deployment = new SubnetDeployment("test-subnets-single-nat", {
      vpcId: "vpc-123",
      internetGatewayId: "igw-123",
      natGateway: {
        enabled: true,
        strategy: "single",
        singleNatSubnetName: "public-a",
      },
      subnets: [
        {
          name: "public-a",
          cidrBlock: "10.1.1.0/24",
          availabilityZone: "us-east-1a",
          type: "public",
        },
        {
          name: "private-a",
          cidrBlock: "10.1.11.0/24",
          availabilityZone: "us-east-1a",
          type: "private",
        },
      ],
    });

    await Promise.all(deployment.privateSubnetIds.map((id) => waitForOutput(id)));
    await flushPulumiWork();

    const natGateways = getMockedResourcesByType("aws:ec2/natGateway:NatGateway");
    expect(natGateways.length).toBe(1);
  });

  test("SecurityGroupDeployment applies default allow-all egress when egressRules is undefined", async () => {
    const securityGroupDeployment = new SecurityGroupDeployment("sg-default-egress", {
      vpcId: "vpc-123",
      description: "default egress security group",
      ingressRules: [
        {
          protocol: "tcp",
          fromPort: 80,
          toPort: 80,
          cidrBlocks: ["10.0.0.0/16"],
        },
      ],
    });

    await waitForOutput(securityGroupDeployment.securityGroupId);
    await flushPulumiWork();

    const [securityGroup] = getMockedResourcesByType("aws:ec2/securityGroup:SecurityGroup");
    expect(securityGroup).toBeDefined();

    const egress = securityGroup!.inputs.egress as Array<Record<string, unknown>>;
    expect(egress.length).toBe(1);
    expect(egress[0]?.protocol).toBe("-1");
  });

  test("SecurityGroupDeployment keeps egress empty when egressRules is []", async () => {
    const securityGroupDeployment = new SecurityGroupDeployment("sg-empty-egress", {
      vpcId: "vpc-123",
      description: "empty egress security group",
      egressRules: [],
    });

    await waitForOutput(securityGroupDeployment.securityGroupId);
    await flushPulumiWork();

    const [securityGroup] = getMockedResourcesByType("aws:ec2/securityGroup:SecurityGroup");
    expect(securityGroup).toBeDefined();

    const egress = securityGroup!.inputs.egress as Array<Record<string, unknown>>;
    expect(egress.length).toBe(0);
  });
});
