import * as aws from "@pulumi/aws";
import * as pulumi from "@pulumi/pulumi";

import { childResourceOptions } from "../common/options";
import { resourceName } from "../common/naming";
import { mergeTags, type Tags } from "../common/tags";
import { assertCondition } from "../common/validation";

export interface VpcDeploymentArgs {
  cidrBlock: string;
  enableDnsHostnames?: boolean;
  enableDnsSupport?: boolean;
  createInternetGateway?: boolean;
  tags?: Tags;
}

const DEFAULT_TAGS: Tags = {
  ManagedBy: "pulumi",
  BuildingBlock: "VpcDeployment",
};

export class VpcDeployment extends pulumi.ComponentResource {
  public readonly vpcId: pulumi.Output<string>;
  public readonly internetGatewayId?: pulumi.Output<string>;

  constructor(
    name: string,
    args: VpcDeploymentArgs,
    opts?: pulumi.ComponentResourceOptions,
  ) {
    super("aws-building-blocks:network:VpcDeployment", name, args, opts);

    assertCondition(args.cidrBlock.length > 0, "cidrBlock is required.");

    const childOpts = childResourceOptions(this, opts);
    const tags = mergeTags(DEFAULT_TAGS, args.tags);

    const vpc = new aws.ec2.Vpc(
      resourceName(name, "vpc", 32),
      {
        cidrBlock: args.cidrBlock,
        enableDnsHostnames: args.enableDnsHostnames ?? true,
        enableDnsSupport: args.enableDnsSupport ?? true,
        tags,
      },
      childOpts,
    );

    const createInternetGateway = args.createInternetGateway ?? true;
    const internetGateway = createInternetGateway
      ? new aws.ec2.InternetGateway(
          resourceName(name, "igw", 32),
          {
            vpcId: vpc.id,
            tags,
          },
          childOpts,
        )
      : undefined;

    this.vpcId = vpc.id;
    this.internetGatewayId = internetGateway?.id;

    this.registerOutputs({
      vpcId: this.vpcId,
      internetGatewayId: this.internetGatewayId,
    });
  }
}
