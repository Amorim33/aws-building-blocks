import * as aws from "@pulumi/aws";
import * as pulumi from "@pulumi/pulumi";

import { resourceName } from "../common/naming";
import { childResourceOptions } from "../common/options";
import { mergeTags, type Tags } from "../common/tags";
import { assertCondition } from "../common/validation";

export interface SecurityGroupIngressRule {
  protocol: string;
  fromPort: number;
  toPort: number;
  cidrBlocks?: string[];
  sourceSecurityGroupId?: pulumi.Input<string>;
}

export interface SecurityGroupEgressRule {
  protocol: string;
  fromPort: number;
  toPort: number;
  cidrBlocks?: string[];
  destinationSecurityGroupId?: pulumi.Input<string>;
}

export interface SecurityGroupDeploymentArgs {
  vpcId: pulumi.Input<string>;
  description: string;
  ingressRules?: SecurityGroupIngressRule[];
  egressRules?: SecurityGroupEgressRule[];
  tags?: Tags;
}

const DEFAULT_TAGS: Tags = {
  ManagedBy: "pulumi",
  BuildingBlock: "SecurityGroupDeployment",
};

function mapIngressRules(
  ingressRules: SecurityGroupIngressRule[] | undefined,
): aws.types.input.ec2.SecurityGroupIngress[] | undefined {
  return ingressRules?.map((rule) => {
    assertCondition(
      (rule.cidrBlocks?.length ?? 0) > 0 || rule.sourceSecurityGroupId !== undefined,
      "Each ingress rule must have cidrBlocks or sourceSecurityGroupId.",
    );

    return {
      protocol: rule.protocol,
      fromPort: rule.fromPort,
      toPort: rule.toPort,
      cidrBlocks: rule.cidrBlocks,
      securityGroups: rule.sourceSecurityGroupId
        ? [rule.sourceSecurityGroupId]
        : undefined,
    };
  });
}

function mapEgressRules(
  egressRules: SecurityGroupEgressRule[] | undefined,
): aws.types.input.ec2.SecurityGroupEgress[] | undefined {
  if (egressRules === undefined) {
    return [
      {
        protocol: "-1",
        fromPort: 0,
        toPort: 0,
        cidrBlocks: ["0.0.0.0/0"],
        ipv6CidrBlocks: ["::/0"],
      },
    ];
  }

  return egressRules.map((rule) => {
    assertCondition(
      (rule.cidrBlocks?.length ?? 0) > 0 ||
        rule.destinationSecurityGroupId !== undefined,
      "Each egress rule must have cidrBlocks or destinationSecurityGroupId.",
    );

    return {
      protocol: rule.protocol,
      fromPort: rule.fromPort,
      toPort: rule.toPort,
      cidrBlocks: rule.cidrBlocks,
      securityGroups: rule.destinationSecurityGroupId
        ? [rule.destinationSecurityGroupId]
        : undefined,
    };
  });
}

export class SecurityGroupDeployment extends pulumi.ComponentResource {
  public readonly securityGroupId: pulumi.Output<string>;

  constructor(
    name: string,
    args: SecurityGroupDeploymentArgs,
    opts?: pulumi.ComponentResourceOptions,
  ) {
    super("aws-building-blocks:network:SecurityGroupDeployment", name, args, opts);

    assertCondition(
      args.description.trim().length > 0,
      "description is required for SecurityGroupDeployment.",
    );

    const childOpts = childResourceOptions(this, opts);
    const tags = mergeTags(DEFAULT_TAGS, args.tags);

    const securityGroup = new aws.ec2.SecurityGroup(
      resourceName(name, "sg", 32),
      {
        vpcId: args.vpcId,
        description: args.description,
        ingress: mapIngressRules(args.ingressRules),
        egress: mapEgressRules(args.egressRules),
        tags,
      },
      childOpts,
    );

    this.securityGroupId = securityGroup.id;

    this.registerOutputs({
      securityGroupId: this.securityGroupId,
    });
  }
}
