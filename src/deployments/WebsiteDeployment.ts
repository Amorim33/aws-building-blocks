import * as aws from "@pulumi/aws";
import * as pulumi from "@pulumi/pulumi";

import { resourceName } from "../common/naming";
import { childResourceOptions } from "../common/options";
import { mergeTags, type Tags } from "../common/tags";
import {
  assertCondition,
  validateCloudFrontCertificateArnRegion,
} from "../common/validation";

export type CloudFrontPriceClass =
  | "PriceClass_100"
  | "PriceClass_200"
  | "PriceClass_All";

export interface WebsiteDeploymentArgs {
  indexDocument?: string;
  errorDocument?: string;
  spaMode?: boolean;
  priceClass?: CloudFrontPriceClass;
  aliases?: string[];
  certificateArn?: pulumi.Input<string>;
  wafWebAclArn?: pulumi.Input<string>;
  enableAccessLogs?: boolean;
  tags?: Tags;
}

const DEFAULT_TAGS: Tags = {
  ManagedBy: "pulumi",
  BuildingBlock: "WebsiteDeployment",
};

const CLOUDFRONT_CACHING_OPTIMIZED_POLICY_ID =
  "658327ea-f89d-4fab-a63d-7e88639e58f6";

export class WebsiteDeployment extends pulumi.ComponentResource {
  public readonly bucketName: pulumi.Output<string>;
  public readonly bucketArn: pulumi.Output<string>;
  public readonly distributionId: pulumi.Output<string>;
  public readonly distributionArn: pulumi.Output<string>;
  public readonly distributionDomainName: pulumi.Output<string>;
  public readonly accessLogsBucketName?: pulumi.Output<string>;

  constructor(
    name: string,
    args: WebsiteDeploymentArgs,
    opts?: pulumi.ComponentResourceOptions,
  ) {
    super("aws-building-blocks:deployments:WebsiteDeployment", name, args, opts);

    const aliases = args.aliases ?? [];
    assertCondition(
      aliases.length === 0 || !!args.certificateArn,
      "certificateArn is required when aliases are configured.",
    );

    const certificateArn = args.certificateArn
      ? validateCloudFrontCertificateArnRegion(args.certificateArn)
      : undefined;

    const indexDocument = args.indexDocument ?? "index.html";
    const errorDocument = args.errorDocument ?? "error.html";
    const spaMode = args.spaMode ?? true;

    const childOpts = childResourceOptions(this, opts);
    const tags = mergeTags(DEFAULT_TAGS, args.tags);

    const contentBucket = new aws.s3.Bucket(
      resourceName(name, "content", 63),
      {
        forceDestroy: false,
        tags,
      },
      childOpts,
    );

    new aws.s3.BucketPublicAccessBlock(
      resourceName(name, "content-pab", 63),
      {
        bucket: contentBucket.id,
        blockPublicAcls: true,
        blockPublicPolicy: true,
        ignorePublicAcls: true,
        restrictPublicBuckets: true,
      },
      childOpts,
    );

    new aws.s3.BucketOwnershipControls(
      resourceName(name, "content-ownership", 63),
      {
        bucket: contentBucket.id,
        rule: {
          objectOwnership: "BucketOwnerEnforced",
        },
      },
      childOpts,
    );

    new aws.s3.BucketServerSideEncryptionConfiguration(
      resourceName(name, "content-sse", 63),
      {
        bucket: contentBucket.id,
        rules: [
          {
            applyServerSideEncryptionByDefault: {
              sseAlgorithm: "AES256",
            },
          },
        ],
      },
      childOpts,
    );

    let accessLogsBucket: aws.s3.Bucket | undefined;

    if (args.enableAccessLogs ?? true) {
      accessLogsBucket = new aws.s3.Bucket(
        resourceName(name, "logs", 63),
        {
          forceDestroy: false,
          tags: mergeTags(tags, { Purpose: "cloudfront-access-logs" }),
        },
        childOpts,
      );

      const logsOwnership = new aws.s3.BucketOwnershipControls(
        resourceName(name, "logs-ownership", 63),
        {
          bucket: accessLogsBucket.id,
          rule: {
            objectOwnership: "ObjectWriter",
          },
        },
        childOpts,
      );

      new aws.s3.BucketAcl(
        resourceName(name, "logs-acl", 63),
        {
          bucket: accessLogsBucket.id,
          acl: "log-delivery-write",
        },
        {
          ...childOpts,
          dependsOn: [logsOwnership],
        },
      );

      new aws.s3.BucketPublicAccessBlock(
        resourceName(name, "logs-pab", 63),
        {
          bucket: accessLogsBucket.id,
          blockPublicAcls: true,
          blockPublicPolicy: true,
          ignorePublicAcls: true,
          restrictPublicBuckets: true,
        },
        childOpts,
      );

      new aws.s3.BucketServerSideEncryptionConfiguration(
        resourceName(name, "logs-sse", 63),
        {
          bucket: accessLogsBucket.id,
          rules: [
            {
              applyServerSideEncryptionByDefault: {
                sseAlgorithm: "AES256",
              },
            },
          ],
        },
        childOpts,
      );
    }

    const originAccessControl = new aws.cloudfront.OriginAccessControl(
      resourceName(name, "oac", 32),
      {
        name: resourceName(name, "oac", 64),
        originAccessControlOriginType: "s3",
        signingBehavior: "always",
        signingProtocol: "sigv4",
      },
      childOpts,
    );

    const originId = `${name}-s3-origin`;

    const distribution = new aws.cloudfront.Distribution(
      resourceName(name, "cdn", 32),
      {
        enabled: true,
        aliases: aliases.length > 0 ? aliases : undefined,
        defaultRootObject: indexDocument,
        priceClass: args.priceClass ?? "PriceClass_100",
        origins: [
          {
            originId,
            domainName: contentBucket.bucketRegionalDomainName,
            originAccessControlId: originAccessControl.id,
            s3OriginConfig: {
              originAccessIdentity: "",
            },
          },
        ],
        defaultCacheBehavior: {
          targetOriginId: originId,
          allowedMethods: ["GET", "HEAD", "OPTIONS"],
          cachedMethods: ["GET", "HEAD"],
          cachePolicyId: CLOUDFRONT_CACHING_OPTIMIZED_POLICY_ID,
          compress: true,
          viewerProtocolPolicy: "redirect-to-https",
        },
        customErrorResponses: spaMode
          ? [
              {
                errorCode: 403,
                responseCode: 200,
                responsePagePath: `/${indexDocument}`,
              },
              {
                errorCode: 404,
                responseCode: 200,
                responsePagePath: `/${indexDocument}`,
              },
            ]
          : [
              {
                errorCode: 404,
                responseCode: 404,
                responsePagePath: `/${errorDocument}`,
              },
            ],
        restrictions: {
          geoRestriction: {
            restrictionType: "none",
          },
        },
        loggingConfig: accessLogsBucket
          ? {
              bucket: accessLogsBucket.bucketDomainName,
              includeCookies: false,
              prefix: "cloudfront/",
            }
          : undefined,
        viewerCertificate:
          aliases.length > 0 && certificateArn
            ? {
                acmCertificateArn: certificateArn,
                sslSupportMethod: "sni-only",
                minimumProtocolVersion: "TLSv1.2_2021",
              }
            : {
                cloudfrontDefaultCertificate: true,
              },
        webAclId: args.wafWebAclArn,
        tags,
      },
      childOpts,
    );

    const bucketPolicyDocument = aws.iam.getPolicyDocumentOutput({
      statements: [
        {
          sid: "AllowCloudFrontReadOnly",
          effect: "Allow",
          principals: [
            {
              type: "Service",
              identifiers: ["cloudfront.amazonaws.com"],
            },
          ],
          actions: ["s3:GetObject"],
          resources: [pulumi.interpolate`${contentBucket.arn}/*`],
          conditions: [
            {
              test: "StringEquals",
              variable: "AWS:SourceArn",
              values: [distribution.arn],
            },
          ],
        },
      ],
    });

    new aws.s3.BucketPolicy(
      resourceName(name, "content-policy", 63),
      {
        bucket: contentBucket.id,
        policy: bucketPolicyDocument.json,
      },
      childOpts,
    );

    this.bucketName = contentBucket.bucket;
    this.bucketArn = contentBucket.arn;
    this.distributionId = distribution.id;
    this.distributionArn = distribution.arn;
    this.distributionDomainName = distribution.domainName;
    this.accessLogsBucketName = accessLogsBucket?.bucket;

    this.registerOutputs({
      bucketName: this.bucketName,
      bucketArn: this.bucketArn,
      distributionId: this.distributionId,
      distributionArn: this.distributionArn,
      distributionDomainName: this.distributionDomainName,
      accessLogsBucketName: this.accessLogsBucketName,
    });
  }
}
