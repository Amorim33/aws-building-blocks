import * as aws from "@pulumi/aws";
import * as pulumi from "@pulumi/pulumi";

import { resourceName } from "../common/naming";
import { childResourceOptions } from "../common/options";
import { toSecret } from "../common/secrets";
import { mergeTags, type Tags } from "../common/tags";
import { assertCondition } from "../common/validation";

export interface RdsInstanceDeploymentArgs {
  subnetIds: pulumi.Input<string>[];
  vpcSecurityGroupIds: pulumi.Input<string>[];
  engine: "postgres" | "mysql" | "mariadb";
  engineVersion?: string;
  instanceClass: string;
  allocatedStorage?: number;
  storageType?: string;
  dbName?: string;
  username: string;
  manageMasterUserPassword?: boolean;
  password?: pulumi.Input<string>;
  multiAz?: boolean;
  backupRetentionPeriod?: number;
  deletionProtection?: boolean;
  skipFinalSnapshot?: boolean;
  publiclyAccessible?: boolean;
  storageEncrypted?: boolean;
  performanceInsightsEnabled?: boolean;
  tags?: Tags;
}

const DEFAULT_TAGS: Tags = {
  ManagedBy: "pulumi",
  BuildingBlock: "RdsInstanceDeployment",
};

export class RdsInstanceDeployment extends pulumi.ComponentResource {
  public readonly dbInstanceArn: pulumi.Output<string>;
  public readonly dbInstanceIdentifier: pulumi.Output<string>;
  public readonly endpoint: pulumi.Output<string>;
  public readonly port: pulumi.Output<number>;

  constructor(
    name: string,
    args: RdsInstanceDeploymentArgs,
    opts?: pulumi.ComponentResourceOptions,
  ) {
    super("aws-building-blocks:deployments:RdsInstanceDeployment", name, args, opts);

    assertCondition(args.subnetIds.length > 0, "subnetIds must not be empty.");
    assertCondition(
      args.vpcSecurityGroupIds.length > 0,
      "vpcSecurityGroupIds must not be empty.",
    );
    assertCondition(
      args.username.trim().length > 0,
      "username is required for RDS instance.",
    );

    const manageMasterUserPassword = args.manageMasterUserPassword ?? true;

    assertCondition(
      manageMasterUserPassword || !!args.password,
      "password is required when manageMasterUserPassword=false.",
    );

    assertCondition(
      !(manageMasterUserPassword && args.password),
      "password cannot be set when manageMasterUserPassword=true.",
    );

    const skipFinalSnapshot = args.skipFinalSnapshot ?? false;
    const finalSnapshotIdentifier = skipFinalSnapshot
      ? undefined
      : resourceName(name, "final-snapshot", 60);

    const childOpts = childResourceOptions(this, opts);
    const tags = mergeTags(DEFAULT_TAGS, args.tags);

    const subnetGroup = new aws.rds.SubnetGroup(
      resourceName(name, "subnet-group", 64),
      {
        subnetIds: args.subnetIds,
        tags,
      },
      childOpts,
    );

    const dbInstance = new aws.rds.Instance(
      resourceName(name, "instance", 64),
      {
        engine: args.engine,
        engineVersion: args.engineVersion,
        instanceClass: args.instanceClass,
        allocatedStorage: args.allocatedStorage ?? 20,
        storageType: args.storageType ?? "gp3",
        dbName: args.dbName,
        username: args.username,
        manageMasterUserPassword,
        password: toSecret(args.password),
        dbSubnetGroupName: subnetGroup.name,
        vpcSecurityGroupIds: args.vpcSecurityGroupIds,
        multiAz: args.multiAz ?? false,
        backupRetentionPeriod: args.backupRetentionPeriod ?? 7,
        deletionProtection: args.deletionProtection ?? true,
        skipFinalSnapshot,
        finalSnapshotIdentifier,
        publiclyAccessible: args.publiclyAccessible ?? false,
        storageEncrypted: args.storageEncrypted ?? true,
        performanceInsightsEnabled: args.performanceInsightsEnabled ?? true,
        tags,
      },
      childOpts,
    );

    this.dbInstanceArn = dbInstance.arn;
    this.dbInstanceIdentifier = dbInstance.identifier;
    this.endpoint = dbInstance.endpoint;
    this.port = dbInstance.port;

    this.registerOutputs({
      dbInstanceArn: this.dbInstanceArn,
      dbInstanceIdentifier: this.dbInstanceIdentifier,
      endpoint: this.endpoint,
      port: this.port,
    });
  }
}
