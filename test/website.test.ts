import { beforeEach, describe, expect, test } from "bun:test";

import { WebsiteDeployment } from "../src/index";
import {
  flushPulumiWork,
  getMockedResourcesByType,
  initializePulumiMocks,
  resetMockedResources,
  waitForOutput,
} from "./mocks";

initializePulumiMocks();

describe("WebsiteDeployment", () => {
  beforeEach(() => {
    resetMockedResources();
  });

  test("creates private bucket, OAC and CloudFront distribution", async () => {
    const deployment = new WebsiteDeployment("website", {
      enableAccessLogs: true,
    });

    await waitForOutput(deployment.distributionId);
    await flushPulumiWork();

    const buckets = getMockedResourcesByType("aws:s3/bucket:Bucket");
    const distributions = getMockedResourcesByType(
      "aws:cloudfront/distribution:Distribution",
    );
    const oacs = getMockedResourcesByType(
      "aws:cloudfront/originAccessControl:OriginAccessControl",
    );

    expect(buckets.length).toBeGreaterThanOrEqual(2);
    expect(distributions.length).toBe(1);
    expect(oacs.length).toBe(1);
  });

  test("throws when aliases are provided without certificateArn", () => {
    expect(() => {
      new WebsiteDeployment("website-missing-cert", {
        aliases: ["www.example.com"],
      });
    }).toThrow();
  });

  test("throws when certificateArn is outside us-east-1", () => {
    expect(() => {
      new WebsiteDeployment("website-invalid-cert-region", {
        aliases: ["www.example.com"],
        certificateArn:
          "arn:aws:acm:us-west-2:123456789012:certificate/abc12345-1111-2222-3333-def456789000",
      });
    }).toThrow();
  });
});
