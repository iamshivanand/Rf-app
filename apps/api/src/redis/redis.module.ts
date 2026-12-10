import { Global, Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import Redis from "ioredis";

export const REDIS = Symbol("RFAPP_REDIS");

@Global()
@Module({
  providers: [
    {
      provide: REDIS,
      inject: [ConfigService],
      useFactory: (config: ConfigService): Redis => {
        const url = config.getOrThrow<string>("REDIS_URL");
        return new Redis(url, {
          maxRetriesPerRequest: null,
          enableReadyCheck: true,
          retryStrategy: (attempt) => Math.min(attempt * 200, 3_000),
        });
      },
    },
  ],
  exports: [REDIS],
})
export class RedisModule {}
