import { Inject, Injectable } from "@nestjs/common";
import { canonicalJson, sha256Hex } from "@rfapp/crypto";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { type Database, DB } from "../../db/db.module.js";
import { auditLog, employees } from "../../db/schema.js";

export interface AuditInput {
  tenantId: string;
  actorId?: string | null;
  action: string;
  resource: string;
  detail?: Record<string, unknown> | null;
}

export interface AuditEntry {
  id: string;
  action: string;
  resource: string;
  actorId: string | null;
  actorName: string | null;
  detail: Record<string, unknown> | null;
  prevHash: string | null;
  hash: string;
  createdAt: string;
}

/**
 * Append-only, hash-chained audit log. Each entry commits to the previous one
 * for the same tenant, so silent edits or deletions are detectable.
 */
@Injectable()
export class AuditService {
  constructor(@Inject(DB) private readonly db: Database) {}

  async record(input: AuditInput): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`audit:${input.tenantId}`}))`);

      const [last] = await tx
        .select({ hash: auditLog.hash })
        .from(auditLog)
        .where(eq(auditLog.tenantId, input.tenantId))
        .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
        .limit(1);

      const prevHash = last?.hash ?? null;
      const actorId = input.actorId ?? null;
      const detail = input.detail ?? null;

      const hash = sha256Hex(
        canonicalJson({
          tenantId: input.tenantId,
          actorId,
          action: input.action,
          resource: input.resource,
          detail,
          prevHash,
        }),
      );

      await tx.insert(auditLog).values({
        tenantId: input.tenantId,
        actorId,
        action: input.action,
        resource: input.resource,
        detail,
        prevHash,
        hash,
      });
    });
  }

  async list(tenantId: string, limit = 100): Promise<AuditEntry[]> {
    const capped = Math.min(Math.max(limit, 1), 500);
    const rows = await this.db
      .select({ entry: auditLog, actorName: employees.fullName })
      .from(auditLog)
      .leftJoin(
        employees,
        and(eq(employees.userId, auditLog.actorId), eq(employees.tenantId, auditLog.tenantId)),
      )
      .where(eq(auditLog.tenantId, tenantId))
      .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
      .limit(capped);

    return rows.map(({ entry, actorName }) => ({
      id: entry.id,
      action: entry.action,
      resource: entry.resource,
      actorId: entry.actorId,
      actorName: actorName ?? null,
      detail: entry.detail,
      prevHash: entry.prevHash,
      hash: entry.hash,
      createdAt: entry.createdAt.toISOString(),
    }));
  }

  /**
   * Re-walk the tenant's entire audit log in chronological order and verify
   * every prevHash link and SHA-256 payload digest.
   */
  async verifyChain(tenantId: string): Promise<{
    valid: boolean;
    checked: number;
    brokenAtId: string | null;
    headHash: string | null;
  }> {
    const rows = await this.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.tenantId, tenantId))
      .orderBy(asc(auditLog.createdAt), asc(auditLog.id));

    let expectedPrev: string | null = null;
    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index]!;
      if (row.prevHash !== expectedPrev) {
        return {
          valid: false,
          checked: index + 1,
          brokenAtId: row.id,
          headHash: expectedPrev,
        };
      }
      const computed = sha256Hex(
        canonicalJson({
          tenantId: row.tenantId,
          actorId: row.actorId,
          action: row.action,
          resource: row.resource,
          detail: row.detail,
          prevHash: row.prevHash,
        }),
      );
      if (computed !== row.hash) {
        return {
          valid: false,
          checked: index + 1,
          brokenAtId: row.id,
          headHash: expectedPrev,
        };
      }
      expectedPrev = row.hash;
    }

    return {
      valid: true,
      checked: rows.length,
      brokenAtId: null,
      headHash: expectedPrev,
    };
  }
}
