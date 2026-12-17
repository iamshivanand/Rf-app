import { z } from "zod";

export const EnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    API_PORT: z.coerce.number().int().positive().default(4100),
    API_PUBLIC_URL: z.string().min(1).default("http://localhost:4100"),
    WEB_PUBLIC_URL: z.string().optional(),
    DATABASE_URL: z.string().min(1),
    REDIS_URL: z.string().min(1),
    JWT_ACCESS_SECRET: z.string().min(16),
    JWT_REFRESH_SECRET: z.string().min(16),
    JWT_ACCESS_TTL: z.string().default("15m"),
    JWT_REFRESH_TTL: z.string().default("30d"),
    ACTION_TOKEN_TTL: z.string().default("120s"),
    STEP_UP_CHALLENGE_TTL: z.coerce.number().int().positive().default(120),
    FACE_MATCH_THRESHOLD: z.coerce.number().min(0).max(1).default(0.72),
    LIVENESS_THRESHOLD: z.coerce.number().min(0).max(1).default(0.85),
    S3_ENDPOINT: z.string().optional(),
    S3_REGION: z.string().optional(),
    S3_BUCKET: z.string().optional(),
    ATTESTATION_MIN_LEVEL: z.enum(["none", "software", "tee", "strongbox"]).default("none"),
    ATTESTATION_REQUIRE_TRUSTED_ROOT: z.coerce.boolean().default(false),
    ATTESTATION_EXTRA_ROOT_SHA256: z.string().optional(),
    PLAY_INTEGRITY_PACKAGE_NAME: z.string().optional(),
    PLAY_INTEGRITY_SERVICE_ACCOUNT_EMAIL: z.string().optional(),
    PLAY_INTEGRITY_PRIVATE_KEY: z.string().optional(),
    PLAY_INTEGRITY_ENFORCE: z.coerce.boolean().default(false),
    RATE_LIMIT_MAX: z.coerce.number().int().positive().optional(),
    RATE_LIMIT_WINDOW_SEC: z.coerce.number().int().positive().default(60),
    METRICS_TOKEN: z.string().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.NODE_ENV === "production") {
      if (val.JWT_ACCESS_SECRET.startsWith("dev-only-change-me")) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["JWT_ACCESS_SECRET"],
          message: "must not use dev default in production",
        });
      }
      if (val.JWT_REFRESH_SECRET.startsWith("dev-only-change-me")) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["JWT_REFRESH_SECRET"],
          message: "must not use dev default in production",
        });
      }
    }
  });

export type Env = z.infer<typeof EnvSchema>;

export function validateEnv(config: Record<string, unknown>): Record<string, unknown> {
  const parsed = EnvSchema.safeParse(config);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment: ${issues}`);
  }
  return { ...config, ...parsed.data };
}
