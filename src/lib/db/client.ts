import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";

const globalForDynamo = globalThis as unknown as {
  dynamoDocClient?: DynamoDBDocumentClient;
};

export function getAwsRegion(): string {
  return process.env.AWS_REGION || "us-east-1";
}

export function getTableName(): string {
  return process.env.DYNAMODB_TABLE_NAME || "blanket-run";
}

export function getDynamoDocClient(): DynamoDBDocumentClient {
  if (!globalForDynamo.dynamoDocClient) {
    const client = new DynamoDBClient({
      region: getAwsRegion(),
    });
    globalForDynamo.dynamoDocClient = DynamoDBDocumentClient.from(client, {
      marshallOptions: {
        removeUndefinedValues: true,
      },
    });
  }
  return globalForDynamo.dynamoDocClient;
}
