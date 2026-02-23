import * as pulumi from "@pulumi/pulumi";

import { WebsiteDeployment } from "../../../src/index";

const config = new pulumi.Config();
const aliases = config.getObject<string[]>("aliases") ?? [];
const certificateArn = config.get("certificateArn") ?? undefined;

const website = new WebsiteDeployment("website", {
  aliases,
  certificateArn,
  enableAccessLogs: true,
  spaMode: true,
});

export const bucketName = website.bucketName;
export const distributionDomainName = website.distributionDomainName;
