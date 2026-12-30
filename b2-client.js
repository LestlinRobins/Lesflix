import "dotenv/config";
import {
    S3Client,
    ListObjectsV2Command,
    ListObjectVersionsCommand,
    DeleteObjectCommand,
    GetObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { S3Client, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";

export const BUCKET = process.env.B2_BUCKET_NAME;

export const s3 = new S3Client({
    region: process.env.B2_REGION,
    endpoint: process.env.B2_ENDPOINT,
    credentials: {
        accessKeyId: process.env.B2_KEY_ID,
        secretAccessKey: process.env.B2_APPLICATION_KEY,
    },
});

export async function getBucketUsageBytes() {
    const list = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET }));
    return (list.Contents || []).reduce((sum, obj) => sum + (obj.Size || 0), 0);
}

export async function deleteFromB2(key) {
    const versions = await s3.send(
        new ListObjectVersionsCommand({ Bucket: BUCKET, Prefix: key })
    );

    const targets = [
        ...(versions.Versions || []).filter((v) => v.Key === key),
        ...(versions.DeleteMarkers || []).filter((m) => m.Key === key),
    ];

    for (const item of targets) {
        await s3.send(
            new DeleteObjectCommand({
                Bucket: BUCKET,
                Key: key,
                VersionId: item.VersionId,
            })
        );
    }
}

export async function getStreamUrl(key, expiresIn = 3600) {
    return getSignedUrl(
        s3,
        new GetObjectCommand({ Bucket: BUCKET, Key: key }),
        { expiresIn }
    );
}

export async function deleteFile(key) {
    const command = new DeleteObjectCommand({
        Bucket: process.env.B2_BUCKET_NAME,
        Key: key,
    });
    await s3Client.send(command);
    return { deleted: key };
}