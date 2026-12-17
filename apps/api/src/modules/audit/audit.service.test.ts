import { canonicalJson, sha256Hex } from "@rfapp/crypto";
import { describe, expect, it } from "vitest";
import { AuditService } from "./audit.service.js";

function makeFakeDb(rows: unknown[]) {
  return {
    select: () => ({
      from: () => ({
        where: () => ({
          orderBy: async () => rows,
        }),
      }),
    }),
  };
}

describe("AuditService.verifyChain", () => {
  const tenantId = "11111111-1111-4111-8111-111111111111";
  const hash1 = sha256Hex(
    canonicalJson({
      tenantId,
      actorId: null,
      action: "employee.create",
      resource: "employee:1",
      detail: { code: "EMP001" },
      prevHash: null,
    }),
  );
  const hash2 = sha256Hex(
    canonicalJson({
      tenantId,
      actorId: "user-1",
      action: "payroll.period.lock",
      resource: "payroll:2026-12",
      detail: null,
      prevHash: hash1,
    }),
  );

  it("returns valid=true for an intact hash chain", async () => {
    const db = makeFakeDb([
      {
        id: "e1",
        tenantId,
        actorId: null,
        action: "employee.create",
        resource: "employee:1",
        detail: { code: "EMP001" },
        prevHash: null,
        hash: hash1,
      },
      {
        id: "e2",
        tenantId,
        actorId: "user-1",
        action: "payroll.period.lock",
        resource: "payroll:2026-12",
        detail: null,
        prevHash: hash1,
        hash: hash2,
      },
    ]);
    const service = new AuditService(db as never);
    const res = await service.verifyChain(tenantId);
    expect(res).toEqual({ valid: true, checked: 2, brokenAtId: null, headHash: hash2 });
  });

  it("detects a tampered entry and returns brokenAtId", async () => {
    const db = makeFakeDb([
      {
        id: "e1",
        tenantId,
        actorId: null,
        action: "employee.create",
        resource: "employee:1",
        detail: { code: "EMP001" },
        prevHash: null,
        hash: hash1,
      },
      {
        id: "e2",
        tenantId,
        actorId: "user-1",
        action: "payroll.period.lock",
        resource: "payroll:2026-12",
        detail: { tampered: true },
        prevHash: hash1,
        hash: hash2,
      },
    ]);
    const service = new AuditService(db as never);
    const res = await service.verifyChain(tenantId);
    expect(res).toEqual({ valid: false, checked: 2, brokenAtId: "e2", headHash: hash1 });
  });
});
