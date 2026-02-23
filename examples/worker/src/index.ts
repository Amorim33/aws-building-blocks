import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { WorkerTaskDeployment } from "../../../src/index";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const lambdaCodePath = resolve(__dirname, "../../shared/worker-lambda");

const worker = new WorkerTaskDeployment("worker", {
  lambdaCodePath,
  handler: "index.handler",
});

export const queueArn = worker.queueArn;
export const functionArn = worker.functionArn;
