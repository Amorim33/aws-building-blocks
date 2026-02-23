import * as aws from "@pulumi/aws";
import * as pulumi from "@pulumi/pulumi";

import { resourceName } from "../common/naming";
import { childResourceOptions } from "../common/options";
import { mergeTags, type Tags } from "../common/tags";
import { assertCondition } from "../common/validation";

export interface WorkerTaskQueueArgs {
  visibilityTimeoutSeconds?: number;
  messageRetentionSeconds?: number;
  fifo?: boolean;
}

export interface WorkerTaskDlqArgs {
  enabled?: boolean;
  maxReceiveCount?: number;
  messageRetentionSeconds?: number;
}

export interface WorkerTaskVpcConfig {
  subnetIds: pulumi.Input<string>[];
  securityGroupIds: pulumi.Input<string>[];
}

export interface WorkerTaskDeploymentArgs {
  lambdaCodePath: string;
  handler: string;
  runtime?: pulumi.Input<aws.types.enums.lambda.Runtime | string>;
  timeoutSeconds?: number;
  memorySize?: number;
  environment?: Record<string, pulumi.Input<string>>;
  batchSize?: number;
  maximumBatchingWindowSeconds?: number;
  queue?: WorkerTaskQueueArgs;
  dlq?: WorkerTaskDlqArgs;
  reservedConcurrentExecutions?: number;
  vpcConfig?: WorkerTaskVpcConfig;
  tags?: Tags;
}

const DEFAULT_TAGS: Tags = {
  ManagedBy: "pulumi",
  BuildingBlock: "WorkerTaskDeployment",
};

export class WorkerTaskDeployment extends pulumi.ComponentResource {
  public readonly queueUrl: pulumi.Output<string>;
  public readonly queueArn: pulumi.Output<string>;
  public readonly dlqArn?: pulumi.Output<string>;
  public readonly functionName: pulumi.Output<string>;
  public readonly functionArn: pulumi.Output<string>;
  public readonly eventSourceMappingId: pulumi.Output<string>;

  constructor(
    name: string,
    args: WorkerTaskDeploymentArgs,
    opts?: pulumi.ComponentResourceOptions,
  ) {
    super("aws-building-blocks:deployments:WorkerTaskDeployment", name, args, opts);

    assertCondition(
      args.lambdaCodePath.trim().length > 0,
      "lambdaCodePath is required.",
    );
    assertCondition(args.handler.trim().length > 0, "handler is required.");

    const timeoutSeconds = args.timeoutSeconds ?? 30;
    const minimumVisibilityTimeout = timeoutSeconds * 6;
    const requestedVisibilityTimeout = args.queue?.visibilityTimeoutSeconds;
    const effectiveVisibilityTimeout = Math.max(
      requestedVisibilityTimeout ?? minimumVisibilityTimeout,
      minimumVisibilityTimeout,
    );

    if (
      requestedVisibilityTimeout !== undefined &&
      requestedVisibilityTimeout < minimumVisibilityTimeout
    ) {
      pulumi.log.warn(
        `visibilityTimeoutSeconds (${requestedVisibilityTimeout}) was increased to ${effectiveVisibilityTimeout} to satisfy Lambda+SQS minimum (${minimumVisibilityTimeout}).`,
        this,
      );
    }

    const childOpts = childResourceOptions(this, opts);
    const tags = mergeTags(DEFAULT_TAGS, args.tags);

    const fifo = args.queue?.fifo ?? false;

    const makeQueueName = (suffix: string): string => {
      const base = resourceName(name, suffix, fifo ? 75 : 80);
      return fifo ? `${base}.fifo` : base;
    };

    const dlqEnabled = args.dlq?.enabled ?? true;

    const deadLetterQueue = dlqEnabled
      ? new aws.sqs.Queue(
          resourceName(name, "dlq", 32),
          {
            name: makeQueueName("dlq"),
            fifoQueue: fifo,
            contentBasedDeduplication: fifo ? true : undefined,
            messageRetentionSeconds: args.dlq?.messageRetentionSeconds ?? 1209600,
            sqsManagedSseEnabled: true,
            tags: mergeTags(tags, { QueueType: "dead-letter" }),
          },
          childOpts,
        )
      : undefined;

    const queue = new aws.sqs.Queue(
      resourceName(name, "queue", 32),
      {
        name: makeQueueName("queue"),
        fifoQueue: fifo,
        contentBasedDeduplication: fifo ? true : undefined,
        visibilityTimeoutSeconds: effectiveVisibilityTimeout,
        messageRetentionSeconds: args.queue?.messageRetentionSeconds ?? 345600,
        sqsManagedSseEnabled: true,
        redrivePolicy: deadLetterQueue
          ? pulumi.jsonStringify({
              deadLetterTargetArn: deadLetterQueue.arn,
              maxReceiveCount: args.dlq?.maxReceiveCount ?? 5,
            })
          : undefined,
        tags: mergeTags(tags, { QueueType: "worker" }),
      },
      childOpts,
    );

    const assumeRolePolicy = aws.iam.getPolicyDocumentOutput({
      statements: [
        {
          actions: ["sts:AssumeRole"],
          principals: [
            {
              type: "Service",
              identifiers: ["lambda.amazonaws.com"],
            },
          ],
        },
      ],
    });

    const workerRole = new aws.iam.Role(
      resourceName(name, "worker-role", 64),
      {
        assumeRolePolicy: assumeRolePolicy.json,
        tags,
      },
      childOpts,
    );

    new aws.iam.RolePolicyAttachment(
      resourceName(name, "worker-basic-attachment", 64),
      {
        role: workerRole.name,
        policyArn:
          "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole",
      },
      childOpts,
    );

    if (args.vpcConfig) {
      new aws.iam.RolePolicyAttachment(
        resourceName(name, "worker-vpc-attachment", 64),
        {
          role: workerRole.name,
          policyArn:
            "arn:aws:iam::aws:policy/service-role/AWSLambdaVPCAccessExecutionRole",
        },
        childOpts,
      );
    }

    const queueAccessPolicy = aws.iam.getPolicyDocumentOutput({
      statements: [
        {
          effect: "Allow",
          actions: [
            "sqs:ReceiveMessage",
            "sqs:DeleteMessage",
            "sqs:GetQueueAttributes",
            "sqs:ChangeMessageVisibility",
          ],
          resources: [queue.arn],
        },
      ],
    });

    new aws.iam.RolePolicy(
      resourceName(name, "worker-queue-policy", 64),
      {
        role: workerRole.id,
        policy: queueAccessPolicy.json,
      },
      childOpts,
    );

    const workerFunction = new aws.lambda.Function(
      resourceName(name, "worker-lambda", 64),
      {
        role: workerRole.arn,
        runtime: args.runtime ?? aws.lambda.Runtime.NodeJS20dX,
        handler: args.handler,
        timeout: timeoutSeconds,
        memorySize: args.memorySize ?? 512,
        reservedConcurrentExecutions: args.reservedConcurrentExecutions,
        environment: args.environment
          ? {
              variables: args.environment,
            }
          : undefined,
        code: new pulumi.asset.FileArchive(args.lambdaCodePath),
        vpcConfig: args.vpcConfig
          ? {
              subnetIds: args.vpcConfig.subnetIds,
              securityGroupIds: args.vpcConfig.securityGroupIds,
            }
          : undefined,
        tags,
      },
      childOpts,
    );

    const eventSourceMapping = new aws.lambda.EventSourceMapping(
      resourceName(name, "worker-esm", 64),
      {
        eventSourceArn: queue.arn,
        functionName: workerFunction.arn,
        batchSize: args.batchSize ?? 10,
        maximumBatchingWindowInSeconds: args.maximumBatchingWindowSeconds ?? 5,
        functionResponseTypes: ["ReportBatchItemFailures"],
      },
      childOpts,
    );

    this.queueUrl = queue.url;
    this.queueArn = queue.arn;
    this.dlqArn = deadLetterQueue?.arn;
    this.functionName = workerFunction.name;
    this.functionArn = workerFunction.arn;
    this.eventSourceMappingId = eventSourceMapping.id;

    this.registerOutputs({
      queueUrl: this.queueUrl,
      queueArn: this.queueArn,
      dlqArn: this.dlqArn,
      functionName: this.functionName,
      functionArn: this.functionArn,
      eventSourceMappingId: this.eventSourceMappingId,
    });
  }
}
