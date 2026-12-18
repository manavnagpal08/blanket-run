import { randomUUID } from "node:crypto";
import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getAwsRegion } from "@/lib/db/client";

const globalForS3 = globalThis as unknown as {
  s3Client?: S3Client;
};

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
