import { HttpException, HttpStatus, Inject, Injectable } from "@nestjs/common";
import { sha256Hex } from "@rfapp/crypto";
import type Redis from "ioredis";
import { REDIS } from "../../redis/redis.module.js";

const WINDOW_SECONDS = 15 * 60;
const MAX_ATTEMPTS = 10;

/**
 * Login throttling backed by Valkey.
 *
 * Ten failed attempts for the same email in fifteen minutes lock password
 * authentication for the remainder of the window. The counter is keyed by the
 * lower-cased email (not the raw input), so case games do not bypass it, and a
 * successful login clears it. Activation attempts share the same bucket
 * because they are also password-adjacent unauthenticated endpoints.
 *
 * This is deliberately coarse: it stops credential stuffing and online
 * guessing without locking out a whole office behind one NAT address.
 */
@Injectable()
export class LoginThrottleService {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async assertAllowed(email: string): Promise<void> {
    const key = this.key(email);
    const attempts = await this.redis.get(key);
    if (attempts && Number(attempts) >= MAX_ATTEMPTS) {
      const ttl = await this.redis.ttl(key);
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          message: "too many failed attempts; try again later",
          retryAfterSeconds: ttl > 0 ? ttl : WINDOW_SECONDS,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  async recordFailure(email: string): Promise<void> {
    const key = this.key(email);
    await this.redis.eval(
      "local c = redis.call('INCR', KEYS[1]); if c == 1 then redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1])) end; return c",
      1,
      key,
      String(WINDOW_SECONDS),
    );
  }

  async clear(email: string): Promise<void> {
    await this.redis.del(this.key(email));
  }

  private key(email: string): string {
    const normalized = email.trim().toLowerCase();
    return `login:fail:${sha256Hex(normalized)}`;
  }
}
