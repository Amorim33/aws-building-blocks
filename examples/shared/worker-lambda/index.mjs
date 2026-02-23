export const handler = async (event) => {
  const records = event?.Records ?? [];
  for (const record of records) {
    console.log("Processing message", record.messageId);
  }

  return {
    batchItemFailures: [],
  };
};
