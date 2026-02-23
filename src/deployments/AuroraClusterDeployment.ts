import * as aws from "@pulumi/aws";
import * as pulumi from "@pulumi/pulumi";

import { resourceName } from "../common/naming";
import { childResourceOptions } from "../common/options";
import { toSecret } from "../common/secrets";
import { mergeTags, type Tags } from "../common/tags";
import { assertCondition } from "../common/validation";

export interface AuroraClusterServerlessV2Scaling {
  minCapacity: number;
  maxCapacity: number;
}

export interface AuroraClusterDeploymentArgs {
  subnetIds: pulumi.Input<string>[];
  vpcSecurityGroupIds: pulumi.Input<string>[];
  engine?: "aurora-postgresql" | "aurora-mysql";
  engineVersion?: string;
  instanceClass: string;
  instanceCount?: number;
  dbName?: string;
  masterUsername: string;
  manageMasterUserPassword?: boolean;
  masterPassword?: pulumi.Input<string>;
  backupRetentionPeriod?: number;
  deletionProtection?: boolean;
  storageEncrypted?: boolean;
  serverlessV2Scaling?: AuroraClusterServerlessV2Scaling;
  tags?: Tags;
}

const DEFAULT_TAGS: Tags = {
  ManagedBy: "pulumi",
  BuildingBlock: "AuroraClusterDeployment",
};

export class AuroraClusterDeployment extends pulumi.ComponentResource {
  public readonly clusterArn: pulumi.Output<string>;
  public readonly clusterIdentifier: pulumi.Output<string>;
  public readonly writerEndpoint: pulumi.Output<string>;
  public readonly readerEndpoint: pulumi.Output<string>;
  public readonly port: pulumi.Output<number>;

  constructor(
    name: string,
    args: AuroraClusterDeploymentArgs,
    opts?: pulumi.ComponentResourceOptions,
  ) {
    super(
      "aws-building-blocks:deployments:AuroraClusterDeployment",
      name,
      args,
      opts,
    );

    assertCondition(args.subnetIds.length > 0, "subnetIds must not be empty.");
    assertCondition(
      args.vpcSecurityGroupIds.length > 0,
      "vpcSecurityGroupIds must not be empty.",
    );
    assertCondition(
      args.masterUsername.trim().length > 0,
      "masterUsername is required.",
    );

    const instanceCount = args.instanceCount ?? 2;
    assertCondition(instanceCount > 0, "instanceCount must be greater than zero.");

    const manageMasterUserPassword = args.manageMasterUserPassword ?? true;

    assertCondition(
      manageMasterUserPassword || !!args.masterPassword,
      "masterPassword is required when manageMasterUserPassword=false.",
    );

    assertCondition(
      !(manageMasterUserPassword && args.masterPassword),
      "masterPassword cannot be set when manageMasterUserPassword=true.",
    );

    const childOpts = childResourceOptions(this, opts);
    const tags = mergeTags(DEFAULT_TAGS, args.tags);

    const subnetGroup = new aws.rds.SubnetGroup(
      resourceName(name, "cluster-subnet-group", 64),
      {
        subnetIds: args.subnetIds,
        tags,
      },
      childOpts,
    );

    const engine = args.engine ?? "aurora-postgresql";

    const cluster = new aws.rds.Cluster(
      resourceName(name, "cluster", 64),
      {
        engine,
        engineVersion: args.engineVersion,
        databaseName: args.dbName,
        masterUsername: args.masterUsername,
        manageMasterUserPassword,
        masterPassword: toSecret(args.masterPassword),
        backupRetentionPeriod: args.backupRetentionPeriod ?? 7,
        deletionProtection: args.deletionProtection ?? true,
        storageEncrypted: args.storageEncrypted ?? true,
        dbSubnetGroupName: subnetGroup.name,
        vpcSecurityGroupIds: args.vpcSecurityGroupIds,
        finalSnapshotIdentifier: resourceName(name, "cluster-final-snapshot", 60),
        skipFinalSnapshot: false,
        serverlessv2ScalingConfiguration: args.serverlessV2Scaling
          ? {
              minCapacity: args.serverlessV2Scaling.minCapacity,
              maxCapacity: args.serverlessV2Scaling.maxCapacity,
            }
          : undefined,
        tags,
      },
      childOpts,
    );

    for (let index = 0; index < instanceCount; index += 1) {
      new aws.rds.ClusterInstance(
        resourceName(name, `instance-${index + 1}`, 64),
        {
          clusterIdentifier: cluster.id,
          instanceClass: args.instanceClass,
          engine,
          engineVersion: args.engineVersion,
          dbSubnetGroupName: subnetGroup.name,
          publiclyAccessible: false,
          tags: mergeTags(tags, { InstanceIndex: `${index + 1}` }),
        },
        childOpts,
      );
    }

    this.clusterArn = cluster.arn;
    this.clusterIdentifier = cluster.clusterIdentifier;
    this.writerEndpoint = cluster.endpoint;
    this.readerEndpoint = cluster.readerEndpoint;
    this.port = cluster.port;

    this.registerOutputs({
      clusterArn: this.clusterArn,
      clusterIdentifier: this.clusterIdentifier,
      writerEndpoint: this.writerEndpoint,
      readerEndpoint: this.readerEndpoint,
      port: this.port,
    });
  }
}
