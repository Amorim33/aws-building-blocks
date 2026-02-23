import { beforeEach, describe, expect, test } from "bun:test";

import { WorkerTaskDeployment } from "../src/index";
import {
  flushPulumiWork,
  getMockedResourcesByType,
  initializePulumiMocks,
  resetMockedResources,
  waitForOutput,
} from "./mocks";

initializePulumiMocks();

describe("WorkerTaskDeployment", () => {
  beforeEach(() => {
    resetMockedResources();
  });

  test("creates queue, DLQ, lambda and event source mapping with safe defaults", async () => {
    const deployment = new WorkerTaskDeployment("worker", {
      lambdaCodePath: "./examples/shared/worker-lambda",
      handler: "index.handler",
      timeoutSeconds: 30,
      queue: {
        visibilityTimeoutSeconds: 10,
      },
    });

    await waitForOutput(deployment.eventSourceMappingId);
    await flushPulumiWork();

    const queues = getMockedResourcesByType("aws:sqs/queue:Queue");
    const mappings = getMockedResourcesByType(
      "aws:lambda/eventSourceMapping:EventSourceMapping",
    );

    expect(queues.length).toBe(2);
    expect(mappings.length).toBe(1);

    const workerQueue = queues.find((queue) => queue.inputs.redrivePolicy !== undefined);
    expect(workerQueue).toBeDefined();
    expect(workerQueue?.inputs.visibilityTimeoutSeconds).toBe(180);

    const mapping = mappings[0];
    expect(mapping?.inputs.functionResponseTypes).toEqual([
      "ReportBatchItemFailures",
    ]);
  });

  test("does not create DLQ when disabled", async () => {
    const deployment = new WorkerTaskDeployment("worker-no-dlq", {
      lambdaCodePath: "./examples/shared/worker-lambda",
      handler: "index.handler",
      dlq: {
        enabled: false,
      },
    });

    await waitForOutput(deployment.queueArn);
    await flushPulumiWork();

    const queues = getMockedResourcesByType("aws:sqs/queue:Queue");

    expect(queues.length).toBe(1);
    expect(queues[0]?.inputs.redrivePolicy).toBeUndefined();
  });
});
