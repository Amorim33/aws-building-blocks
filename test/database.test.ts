import { beforeEach, describe, expect, test } from "bun:test";

import { AuroraClusterDeployment, RdsInstanceDeployment } from "../src/index";
import {
  flushPulumiWork,
  getMockedResourcesByType,
  initializePulumiMocks,
  resetMockedResources,
  waitForOutput,
} from "./mocks";

initializePulumiMocks();

describe("database deployments", () => {
  beforeEach(() => {
    resetMockedResources();
  });

  test("RdsInstanceDeployment validates password requirements", () => {
    expect(() => {
      new RdsInstanceDeployment("db-invalid", {
        subnetIds: ["subnet-1"],
        vpcSecurityGroupIds: ["sg-1"],
        engine: "postgres",
        instanceClass: "db.t4g.micro",
        username: "admin",
        manageMasterUserPassword: false,
      });
    }).toThrow();
  });

  test("RdsInstanceDeployment and AuroraClusterDeployment create resources with defaults", async () => {
    const rds = new RdsInstanceDeployment("db-valid", {
      subnetIds: ["subnet-1", "subnet-2"],
      vpcSecurityGroupIds: ["sg-1"],
      engine: "postgres",
      dbName: "appdb",
      instanceClass: "db.t4g.micro",
      username: "admin",
    });

    const aurora = new AuroraClusterDeployment("aurora-valid", {
      subnetIds: ["subnet-1", "subnet-2"],
      vpcSecurityGroupIds: ["sg-1"],
      instanceClass: "db.t4g.medium",
      masterUsername: "clusteradmin",
      dbName: "clusterdb",
      instanceCount: 2,
    });

    await waitForOutput(rds.dbInstanceIdentifier);
    await waitForOutput(aurora.clusterIdentifier);
    await flushPulumiWork();

    const subnetGroups = getMockedResourcesByType("aws:rds/subnetGroup:SubnetGroup");
    const instances = getMockedResourcesByType("aws:rds/instance:Instance");
    const clusters = getMockedResourcesByType("aws:rds/cluster:Cluster");
    const clusterInstances = getMockedResourcesByType(
      "aws:rds/clusterInstance:ClusterInstance",
    );

    expect(subnetGroups.length).toBe(2);
    expect(instances.length).toBe(1);
    expect(clusters.length).toBe(1);
    expect(clusterInstances.length).toBe(2);

    expect(instances[0]?.inputs.manageMasterUserPassword).toBe(true);
    expect(clusters[0]?.inputs.manageMasterUserPassword).toBe(true);
  });

  test("provided passwords are transformed before reaching provider inputs", async () => {
    const deployment = new RdsInstanceDeployment("db-secret", {
      subnetIds: ["subnet-1", "subnet-2"],
      vpcSecurityGroupIds: ["sg-1"],
      engine: "postgres",
      instanceClass: "db.t4g.micro",
      username: "admin",
      manageMasterUserPassword: false,
      password: "super-secret-password",
    });

    await waitForOutput(deployment.dbInstanceIdentifier);
    await flushPulumiWork();

    const [instance] = getMockedResourcesByType("aws:rds/instance:Instance");
    expect(instance).toBeDefined();
    expect(typeof instance!.inputs.password).not.toBe("string");
  });
});
