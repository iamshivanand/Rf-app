import { createHash, createHmac } from "node:crypto";

/**
 * Minimal AWS Signature V4 client for S3-compatible object storage
 * (Cloudflare R2, MinIO, AWS S3). Implemented with node:crypto on purpose:
 * the SDK bundle is heavy, and R2 only needs PUT + presigned GET.
 *
 * Presigned URLs are built with query signing and `UNSIGNED-PAYLOAD`, which
 * R2 and S3 both accept, so a browser can download the selfie directly
 * without the file ever passing through this API again.
 */

export interface SigV4Config {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

function sha256Hex(payload: string | Uint8Array): string {
  return createHash("sha256").update(payload).digest("hex");
}

function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac("sha256", key).update(data).digest();
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

export function parseConfigFromEnv(env: Record<string, string | undefined>): SigV4Config | null {
  const endpoint = env.S3_ENDPOINT?.trim();
  const bucket = env.S3_BUCKET?.trim();
  const accessKeyId = env.S3_ACCESS_KEY_ID?.trim() ?? env.S3_ACCESS_KEY?.trim();
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY?.trim() ?? env.S3_SECRET_KEY?.trim();
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return null;
  return {
    endpoint: endpoint.replace(/\/$/, ""),
    region: env.S3_REGION?.trim() || "auto",
    bucket,
    accessKeyId,
    secretAccessKey,
  };
}

function scopeOf(now: Date, region: string): string {
  const date = now.toISOString().slice(0, 10).replaceAll("-", "");
  return `${date}/${region}/s3/aws4_request`;
}

function signingKey(now: Date, region: string, secret: string): Buffer {
  const date = now.toISOString().slice(0, 10).replaceAll("-", "");
  return hmac(hmac(hmac(hmac(`AWS4${secret}`, date), region), "s3"), "aws4_request");
}

/** PUT the payload to `key`. Returns the object key on success. */
export async function putObject(
  config: SigV4Config,
  key: string,
  body: Buffer,
  contentType: string,
  metadata: Record<string, string>,
): Promise<void> {
  const now = new Date();
  const amzDate = `${now.toISOString().replaceAll("-", "").replaceAll(":", "").split(".")[0]}Z`;
  const payloadHash = sha256Hex(body);

  const canonicalUri = `/${config.bucket}/${key.split("/").map(encodeRfc3986).join("/")}`;
  const metadataHeaders: Record<string, string> = {};
  for (const [metaKey, value] of Object.entries(metadata)) {
    metadataHeaders[`x-amz-meta-${metaKey.toLowerCase()}`] = value;
  }

  const headers: Record<string, string> = {
    host: new URL(config.endpoint).host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
    ...metadataHeaders,
  };
  const sortedHeaders = Object.keys(headers).sort();
  const canonicalHeaders = sortedHeaders.map((name) => `${name}:${headers[name]}\n`).join("");
  const signedHeaders = sortedHeaders.join(";");
  const canonicalRequest = [
    "PUT",
    canonicalUri,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const scope = scopeOf(now, config.region);
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256Hex(canonicalRequest)].join("\n");
  const signature = createHmac("sha256", signingKey(now, config.region, config.secretAccessKey))
    .update(stringToSign)
    .digest("hex");

  const url = `${config.endpoint}${canonicalUri}`;
  const response = await fetch(url, {
    method: "PUT",
    headers: {
      ...headers,
      "content-type": contentType,
      authorization: `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    },
    body: new Uint8Array(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`object store PUT failed (${response.status}): ${text.slice(0, 300)}`);
  }
}

/** Presigned GET URL valid for `expiresSeconds` (R2 max 604800). */
export function presignGet(config: SigV4Config, key: string, expiresSeconds = 600): string {
  const now = new Date();
  const amzDate = `${now.toISOString().replaceAll("-", "").replaceAll(":", "").split(".")[0]}Z`;
  const scope = scopeOf(now, config.region);
  const canonicalUri = `/${config.bucket}/${key.split("/").map(encodeRfc3986).join("/")}`;

  const query: Record<string, string> = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${config.accessKeyId}/${scope}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(Math.min(Math.max(expiresSeconds, 1), 604_800)),
    "X-Amz-SignedHeaders": "host",
  };
  const canonicalQuery = Object.keys(query)
    .sort()
    .map((name) => {
      const value = query[name];
      return `${encodeRfc3986(name)}=${encodeRfc3986(value ?? "")}`;
    })
    .join("&");
  const canonicalRequest = [
    "GET",
    canonicalUri,
    canonicalQuery,
    `host:${new URL(config.endpoint).host}\n`,
    "host",
    "UNSIGNED-PAYLOAD",
  ].join("\n");

  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256Hex(canonicalRequest)].join("\n");
  const signature = createHmac("sha256", signingKey(now, config.region, config.secretAccessKey))
    .update(stringToSign)
    .digest("hex");

  return `${config.endpoint}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}
