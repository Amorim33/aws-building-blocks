import { beforeEach, describe, expect, test } from "bun:test";

import { LoadBalancerDeployment } from "../src/index";
import {
  flushPulumiWork,
  getMockedResourcesByType,
  initializePulumiMocks,
  resetMockedResources,
  waitForOutput,
} from "./mocks";

initializePulumiMocks();

describe("LoadBalancerDeployment", () => {
  beforeEach(() => {
    resetMockedResources();
  });

  test("requires security groups for ALB", () => {
    expect(() => {
      new LoadBalancerDeployment("alb-invalid", {
        kind: "alb",
        subnetIds: ["subnet-1"],
        securityGroupIds: [],
        targetGroups: [
          {
            name: "app",
            port: 80,
            protocol: "HTTP",
          },
        ],
        listeners: [
          {
            port: 80,
            protocol: "HTTP",
            defaultTargetGroup: "app",
          },
        ],
      });
    }).toThrow();
  });

  test("rejects lambda target type for NLB", () => {
    expect(() => {
      new LoadBalancerDeployment("nlb-invalid", {
        kind: "nlb",
        subnetIds: ["subnet-1"],
        targetGroups: [
          {
            name: "lambda-target",
            port: 9000,
            protocol: "TCP",
            targetType: "lambda" as never,
          },
        ],
        listeners: [
          {
            port: 9000,
            protocol: "TCP",
            defaultTargetGroup: "lambda-target",
          },
        ],
      });
    }).toThrow();
  });

  test("creates ALB, target group and listener", async () => {
    const deployment = new LoadBalancerDeployment("alb-valid", {
      kind: "alb",
      subnetIds: ["subnet-1", "subnet-2"],
      securityGroupIds: ["sg-1"],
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

    await waitForOutput(deployment.loadBalancerArn);
    await flushPulumiWork();

    const loadBalancers = getMockedResourcesByType(
      "aws:lb/loadBalancer:LoadBalancer",
    );
    const targetGroups = getMockedResourcesByType("aws:lb/targetGroup:TargetGroup");
    const listeners = getMockedResourcesByType("aws:lb/listener:Listener");

    expect(loadBalancers.length).toBe(1);
    expect(targetGroups.length).toBe(1);
    expect(listeners.length).toBe(1);
  });
});
