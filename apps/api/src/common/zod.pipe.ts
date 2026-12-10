import { BadRequestException, type PipeTransform } from "@nestjs/common";

interface SafeParseResult<T> {
  success: boolean;
  data?: T;
  error?: { issues: unknown };
}

interface SchemaLike<T> {
  safeParse: (value: unknown) => SafeParseResult<T>;
}

/**
 * Validates a request part against a Zod schema and returns the parsed value.
 * Structural typing keeps this independent of the Zod major version.
 */
export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: SchemaLike<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (!result.success || result.data === undefined) {
      throw new BadRequestException({
        message: "validation failed",
        issues: result.error?.issues ?? [],
      });
    }
    return result.data;
  }
}
