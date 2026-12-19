import { randomUUID } from "node:crypto";
import {
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getAwsRegion } from "@/lib/db/client";

const globalForS3 = globalThis as unknown as {
  s3Client?: S3Client;
};

function assertOrganizationId(orgId: string): void {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(orgId)) throw new Error("FORBIDDEN: Invalid organization.");
}

export function getArchiveBucketName(): string {
  const bucket = process.env.S3_ARCHIVE_BUCKET;
  if (!bucket) {
    throw new Error("SERVER_CONFIG: S3_ARCHIVE_BUCKET is not configured.");
  }
  return bucket;
}

function getS3Client(): S3Client {
  if (!globalForS3.s3Client) {
    globalForS3.s3Client = new S3Client({ region: getAwsRegion() });
  }
  return globalForS3.s3Client;
}

export async function archiveShiftHandoffToS3(params: {
  orgId: string;
  actor: string;
  snapshot: Record<string, unknown>;
  expiresInSeconds?: number;
}): Promise<{
  bucket: string;
  key: string;
  presignedUrl: string;
  expiresInSeconds: number;
}> {
  assertOrganizationId(params.orgId);
  const bucket = getArchiveBucketName();
  const expiresInSeconds = params.expiresInSeconds ?? 60;
  const now = new Date();
  const datePart = now.toISOString().slice(0, 10);
  const key = `handoffs/${params.orgId}/${datePart}/handoff-${now.getTime()}-${randomUUID().slice(0, 8)}.json`;

  const s3 = getS3Client();
  const body = JSON.stringify(
    {
      schema: "blanket-run.shift-handoff.v1",
      archivedAt: now.toISOString(),
      archivedBy: params.actor,
      orgId: params.orgId,
      ...params.snapshot,
    },
    null,
    2
  );

  await s3.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: "application/json",
      ServerSideEncryption: "AES256",
    })
  );

  const presignedUrl = await getSignedUrl(
    s3,
    new GetObjectCommand({ Bucket: bucket, Key: key }),
    { expiresIn: expiresInSeconds }
  );

  return { bucket, key, presignedUrl, expiresInSeconds };
}

export interface ArchivedHandoffEntry {
  key: string;
  lastModified: string;
  sizeBytes: number;
  presignedUrl: string;
  expiresInSeconds: number;
}

export async function listShiftHandoffsFromS3(params: {
  orgId: string;
  limit?: number;
  expiresInSeconds?: number;
}): Promise<{ bucket: string; items: ArchivedHandoffEntry[] }> {
  assertOrganizationId(params.orgId);
  const bucket = getArchiveBucketName();
  const expiresInSeconds = params.expiresInSeconds ?? 60;
  const limit = Math.min(Math.max(params.limit ?? 10, 1), 25);
  const s3 = getS3Client();

  const listed = await s3.send(
    new ListObjectsV2Command({
      Bucket: bucket,
      Prefix: `handoffs/${params.orgId}/`,
      MaxKeys: 100,
    })
  );

  const sorted = (listed.Contents ?? [])
    .filter((obj): obj is NonNullable<typeof obj> & { Key: string } =>
      Boolean(obj.Key)
    )
    .sort((a, b) => {
      const ta = a.LastModified ? a.LastModified.getTime() : 0;
      const tb = b.LastModified ? b.LastModified.getTime() : 0;
      return tb - ta;
    })
    .slice(0, limit);

  const items: ArchivedHandoffEntry[] = await Promise.all(
    sorted.map(async (obj) => {
      const presignedUrl = await getSignedUrl(
        s3,
        new GetObjectCommand({ Bucket: bucket, Key: obj.Key }),
        { expiresIn: expiresInSeconds }
      );
      return {
        key: obj.Key,
        lastModified: obj.LastModified
          ? obj.LastModified.toISOString()
          : new Date(0).toISOString(),
        sizeBytes: obj.Size ?? 0,
        presignedUrl,
        expiresInSeconds,
      };
    })
  );

  return { bucket, items };
}
