// Read-only inventory for planning a tenant migration; does not establish isolation.
import { DynamoDBClient, ScanCommand } from '@aws-sdk/client-dynamodb';

const tableName = process.argv[2];
if (!tableName) {
  console.error('Usage: node scripts/audit-tenant-scope.mjs TABLE_NAME');
  process.exit(2);
}
const client = new DynamoDBClient({ region: process.env.AWS_REGION || 'us-east-1' });
const counts = new Map();
let start;
try {
  do {
    const page = await client.send(new ScanCommand({
      TableName: tableName,
      ProjectionExpression: 'entityType, organizationId',
      ExclusiveStartKey: start,
    }));
    for (const item of page.Items || []) {
      const type = item.entityType?.S || 'UNKNOWN';
      const entry = counts.get(type) || { scoped: 0, unscoped: 0 };
      if (item.organizationId?.S?.trim()) entry.scoped++;
      else entry.unscoped++;
      counts.set(type, entry);
    }
    start = page.LastEvaluatedKey;
  } while (start);
  console.log(JSON.stringify({ tableName, counts: Object.fromEntries(counts), note: 'Counts do not verify tenant isolation or authorize migration.' }, null, 2));
} catch (error) {
  console.error('Tenant scope audit failed:', error.name);
  process.exitCode = 1;
}
