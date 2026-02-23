import * as aws from "@pulumi/aws";
import * as pulumi from "@pulumi/pulumi";

import { resourceName } from "../common/naming";
import { childResourceOptions } from "../common/options";
import { mergeTags, type Tags } from "../common/tags";
import { assertCondition, assertUnique } from "../common/validation";

export interface SubnetDefinition {
  name: string;
  cidrBlock: string;
  availabilityZone: string;
  type: "public" | "private";
}

export interface NatGatewayStrategy {
  enabled: boolean;
  strategy?: "single" | "per-az";
  singleNatSubnetName?: string;
}

export interface SubnetDeploymentArgs {
  vpcId: pulumi.Input<string>;
  subnets: SubnetDefinition[];
  createPublicRouteTable?: boolean;
  internetGatewayId?: pulumi.Input<string>;
  natGateway?: NatGatewayStrategy;
  tags?: Tags;
}

interface ManagedSubnet {
  config: SubnetDefinition;
  resource: aws.ec2.Subnet;
}

const DEFAULT_TAGS: Tags = {
  ManagedBy: "pulumi",
  BuildingBlock: "SubnetDeployment",
};

export class SubnetDeployment extends pulumi.ComponentResource {
  public readonly subnetIds: Record<string, pulumi.Output<string>>;
  public readonly publicSubnetIds: pulumi.Output<string>[];
  public readonly privateSubnetIds: pulumi.Output<string>[];
  public readonly routeTableIds: Record<string, pulumi.Output<string>>;
  public readonly natGatewayIds?: Record<string, pulumi.Output<string>>;

  constructor(
    name: string,
    args: SubnetDeploymentArgs,
    opts?: pulumi.ComponentResourceOptions,
  ) {
    super("aws-building-blocks:network:SubnetDeployment", name, args, opts);

    assertCondition(args.subnets.length > 0, "At least one subnet must be provided.");
    assertUnique(
      args.subnets.map((subnet) => subnet.name),
      "subnet name",
    );

    const childOpts = childResourceOptions(this, opts);
    const tags = mergeTags(DEFAULT_TAGS, args.tags);

    const managedSubnets: ManagedSubnet[] = args.subnets.map((subnetConfig) => {
      const subnet = new aws.ec2.Subnet(
        resourceName(name, subnetConfig.name, 32),
        {
          vpcId: args.vpcId,
          cidrBlock: subnetConfig.cidrBlock,
          availabilityZone: subnetConfig.availabilityZone,
          mapPublicIpOnLaunch: subnetConfig.type === "public",
          tags: mergeTags(tags, {
            Name: subnetConfig.name,
            SubnetType: subnetConfig.type,
          }),
        },
        childOpts,
      );

      return {
        config: subnetConfig,
        resource: subnet,
      };
    });

    const subnetIds: Record<string, pulumi.Output<string>> = {};
    for (const subnet of managedSubnets) {
      subnetIds[subnet.config.name] = subnet.resource.id;
    }

    const publicSubnets = managedSubnets.filter(
      (subnet) => subnet.config.type === "public",
    );
    const privateSubnets = managedSubnets.filter(
      (subnet) => subnet.config.type === "private",
    );

    const createPublicRouteTable = args.createPublicRouteTable ?? true;

    const routeTableIds: Record<string, pulumi.Output<string>> = {};

    if (publicSubnets.length > 0 && createPublicRouteTable) {
      assertCondition(
        args.internetGatewayId !== undefined,
        "internetGatewayId is required when public route tables are enabled.",
      );

      const publicRouteTable = new aws.ec2.RouteTable(
        resourceName(name, "public-rt", 32),
        {
          vpcId: args.vpcId,
          routes: [
            {
              cidrBlock: "0.0.0.0/0",
              gatewayId: args.internetGatewayId,
            },
          ],
          tags: mergeTags(tags, { RouteTableType: "public" }),
        },
        childOpts,
      );

      routeTableIds.public = publicRouteTable.id;

      publicSubnets.forEach((subnet) => {
        new aws.ec2.RouteTableAssociation(
          resourceName(name, `${subnet.config.name}-public-assoc`, 32),
          {
            routeTableId: publicRouteTable.id,
            subnetId: subnet.resource.id,
          },
          childOpts,
        );
      });
    }

    const privateDefaultRoutes = new Map<string, pulumi.Input<string>>();
    let natGatewayIds: Record<string, pulumi.Output<string>> | undefined;

    const natGatewayEnabled = args.natGateway?.enabled ?? false;
    if (natGatewayEnabled) {
      assertCondition(
        publicSubnets.length > 0,
        "natGateway requires at least one public subnet.",
      );

      assertCondition(
        createPublicRouteTable,
        "natGateway requires createPublicRouteTable=true.",
      );

      assertCondition(
        args.internetGatewayId !== undefined,
        "natGateway requires internetGatewayId.",
      );

      const createNatGateway = (
        key: string,
        subnetId: pulumi.Input<string>,
      ): aws.ec2.NatGateway => {
        const eip = new aws.ec2.Eip(
          resourceName(name, `${key}-eip`, 32),
          {
            domain: "vpc",
            tags: mergeTags(tags, { NatGatewayKey: key }),
          },
          childOpts,
        );

        return new aws.ec2.NatGateway(
          resourceName(name, `${key}-nat`, 32),
          {
            subnetId,
            allocationId: eip.id,
            tags: mergeTags(tags, { NatGatewayKey: key }),
          },
          childOpts,
        );
      };

      natGatewayIds = {};
      const strategy = args.natGateway?.strategy ?? "per-az";

      if (strategy === "single") {
        const singleNatSubnetName = args.natGateway?.singleNatSubnetName;
        assertCondition(
          !!singleNatSubnetName,
          "singleNatSubnetName is required when natGateway.strategy is 'single'.",
        );

        const singlePublicSubnet = publicSubnets.find(
          (subnet) => subnet.config.name === singleNatSubnetName,
        );

        assertCondition(
          !!singlePublicSubnet,
          `singleNatSubnetName '${singleNatSubnetName}' must reference a public subnet.`,
        );

        const natGateway = createNatGateway(
          "single",
          singlePublicSubnet.resource.id,
        );

        natGatewayIds.single = natGateway.id;

        for (const privateSubnet of privateSubnets) {
          privateDefaultRoutes.set(privateSubnet.config.name, natGateway.id);
        }
      } else {
        const publicSubnetByAz = new Map<string, ManagedSubnet>();
        for (const publicSubnet of publicSubnets) {
          if (!publicSubnetByAz.has(publicSubnet.config.availabilityZone)) {
            publicSubnetByAz.set(publicSubnet.config.availabilityZone, publicSubnet);
          }
        }

        const firstPublicSubnet = publicSubnets[0];
        assertCondition(!!firstPublicSubnet, "At least one public subnet is required.");

        const natGatewayByAz = new Map<string, aws.ec2.NatGateway>();

        for (const privateSubnet of privateSubnets) {
          const chosenPublicSubnet =
            publicSubnetByAz.get(privateSubnet.config.availabilityZone) ??
            firstPublicSubnet;
          const natAzKey = chosenPublicSubnet.config.availabilityZone;

          let natGateway = natGatewayByAz.get(natAzKey);
          if (!natGateway) {
            natGateway = createNatGateway(
              `az-${natAzKey}`,
              chosenPublicSubnet.resource.id,
            );
            natGatewayByAz.set(natAzKey, natGateway);
            natGatewayIds[natAzKey] = natGateway.id;
          }

          privateDefaultRoutes.set(privateSubnet.config.name, natGateway.id);
        }
      }
    }

    for (const privateSubnet of privateSubnets) {
      const natGatewayId = privateDefaultRoutes.get(privateSubnet.config.name);

      const privateRouteTable = new aws.ec2.RouteTable(
        resourceName(name, `${privateSubnet.config.name}-rt`, 32),
        {
          vpcId: args.vpcId,
          routes: natGatewayId
            ? [
                {
                  cidrBlock: "0.0.0.0/0",
                  natGatewayId,
                },
              ]
            : undefined,
          tags: mergeTags(tags, {
            RouteTableType: "private",
            SubnetName: privateSubnet.config.name,
          }),
        },
        childOpts,
      );

      routeTableIds[`private-${privateSubnet.config.name}`] = privateRouteTable.id;

      new aws.ec2.RouteTableAssociation(
        resourceName(name, `${privateSubnet.config.name}-private-assoc`, 32),
        {
          subnetId: privateSubnet.resource.id,
          routeTableId: privateRouteTable.id,
        },
        childOpts,
      );
    }

    this.subnetIds = subnetIds;
    this.publicSubnetIds = publicSubnets.map((subnet) => subnet.resource.id);
    this.privateSubnetIds = privateSubnets.map((subnet) => subnet.resource.id);
    this.routeTableIds = routeTableIds;
    this.natGatewayIds = natGatewayIds;

    this.registerOutputs({
      subnetIds: this.subnetIds,
      publicSubnetIds: this.publicSubnetIds,
      privateSubnetIds: this.privateSubnetIds,
      routeTableIds: this.routeTableIds,
      natGatewayIds: this.natGatewayIds,
    });
  }
}
