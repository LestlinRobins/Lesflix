import "dotenv/config";
import fs from "fs";
import { S3Client, PutObjectCommand, GetObjectCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const s3 = new S3Client({
    region: process.env.B2_REGION,
    endpoint: process.env.B2_ENDPOINT,
    credentials: {
        accessKeyId: process.env.B2_KEY_ID,
        secretAccessKey: process.env.B2_APPLICATION_KEY,
    },
});

const BUCKET = process.env.B2_BUCKET_NAME;

async function run() {
    // 1. Upload a small test file (replace with a real .mp4 path later!)
    const testContent = Buffer.from("Lesflix Hot Tier connected successfully!");
    await s3.send(new PutObjectCommand({
        Bucket: BUCKET,
        Key: "test/hello.txt",
        Body: testContent,
        ContentType: "text/plain",
    }));
    console.log("Uploaded test/hello.txt");

    // 2. List objects in bucket & calculate total size
    const list = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET }));
    const totalBytes = (list.Contents || []).reduce((sum, obj) => sum + (obj.Size || 0), 0);
    console.log(`Bucket items: ${list.Contents?.length || 0} | Total size: ${totalBytes} bytes`);

    // 3. Generate a presigned streaming URL (valid for 1 hour)
    const url = await getSignedUrl(
        s3,
        new GetObjectCommand({ Bucket: BUCKET, Key: "test/hello.txt" }),
        { expiresIn: 3600 }
    );
    console.log("Presigned URL:\n", url);
}

run().catch(console.error);