import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
// Value import: ConfigService is constructor-injected (see scripts/check-di-imports.mjs).
import { ConfigService } from "@nestjs/config";
import { buildStepUpSignedPayload, type PublicJwk, verifyEcdsaP256 } from "@rfapp/crypto";
import { isRole, type Role } from "@rfapp/policy";
import {
  ACTION_REQUIREMENTS,
  type ActivateAccountRequest,
  AssuranceLevel,
  type DeviceRegisterRequest,
  type FaceEnrollRequest,
  isProtectedAction,
  type LoginRequest,
  type StepUpChallengeRequest,
  type StepUpChallengeResponse,
  type StepUpVerifyRequest,
  type StepUpVerifyResponse,
  type TokenPair,
} from "@rfapp/shared";
import { and, eq } from "drizzle-orm";
import { type Database, DB } from "../../db/db.module.js";
import {
  actionTokens,
  biometricEnrollments,
  devices,
  employees,
  refreshSessions,
  sites,
  tenants,
  userRoles,
  users,
} from "../../db/schema.js";
import type { AuthContext } from "../../security/auth-context.js";
// Value imports for injected classes: `import type` erases the metadata Nest
// needs to resolve them (see scripts/check-di-imports.mjs).
import { TokenService, ttlToSeconds } from "../../security/token.service.js";
import { inviteCodeMatches } from "../admin/invite.js";
import { AuditService } from "../audit/audit.service.js";
import { SelfieStoreService } from "../storage/selfie-store.service.js";
import { ChallengeService } from "./challenge.service.js";
import { GeofenceService } from "./geofence.js";
import { LoginThrottleService } from "./login-throttle.service.js";
import { hashPassword, verifyPassword } from "./password.js";
import { ProofStore } from "./proof.store.js";
import { VerificationService } from "./verification.service.js";

@Injectable()
export class IdentityService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly config: ConfigService,
    private readonly tokens: TokenService,
    private readonly challenges: ChallengeService,
    private readonly proofs: ProofStore,
    private readonly verification: VerificationService,
    private readonly geofence: GeofenceService,
    private readonly throttle: LoginThrottleService,
    private readonly selfies: SelfieStoreService,
    private readonly audit: AuditService,
  ) {}

  // ---------------------------------------------------------------- session

  async login(input: LoginRequest): Promise<TokenPair> {
    const email = input.email.trim().toLowerCase();
    await this.throttle.assertAllowed(email);

    const where = input.tenantSlug
      ? and(eq(users.email, email), eq(tenants.slug, input.tenantSlug))
      : eq(users.email, email);

    const rows = await this.db
      .select({ user: users })
      .from(users)
      .innerJoin(tenants, eq(users.tenantId, tenants.id))
      .where(where)
      .limit(2);

    if (rows.length === 0) {
      await this.throttle.recordFailure(email);
      throw new UnauthorizedException("invalid credentials");
    }
    if (rows.length > 1) {
      throw new BadRequestException(
        "this email exists in multiple organisations; provide tenantSlug",
      );
    }

    const user = rows[0]!.user;
    if (user.status !== "active") {
      throw new ForbiddenException("account is not active");
    }

    const passwordOk = await verifyPassword(input.password, user.passwordHash);
    if (!passwordOk) {
      await this.throttle.recordFailure(email);
      throw new UnauthorizedException("invalid credentials");
    }

    await this.throttle.clear(email);
    const roles = await this.loadRoles(user.id);
    return this.issueSession(user.id, user.tenantId, roles);
  }

  /**
   * Employee self-activation.
   *
   * HR created the record as "invited" and handed over a one-time code. The
   * employee proves possession of that code and chooses their own password;
   * only then does the account become usable. Nothing biometric happens here —
   * device keys and face templates are created later, on the employee's phone.
   */
  async activate(input: ActivateAccountRequest): Promise<TokenPair> {
    const email = input.email.trim().toLowerCase();
    await this.throttle.assertAllowed(email);

    const where = input.tenantSlug
      ? and(eq(users.email, email), eq(tenants.slug, input.tenantSlug))
      : eq(users.email, email);

    const rows = await this.db
      .select({ user: users })
      .from(users)
      .innerJoin(tenants, eq(users.tenantId, tenants.id))
      .where(where)
      .limit(2);

    if (rows.length === 0) {
      await this.throttle.recordFailure(email);
      throw new UnauthorizedException("invalid email or invite code");
    }
    if (rows.length > 1) {
      throw new BadRequestException(
        "this email exists in multiple organisations; provide tenantSlug",
      );
    }

    const user = rows[0]!.user;
    if (user.status !== "invited" || !user.inviteCodeHash) {
      throw new ForbiddenException("this account is not awaiting activation");
    }
    if (!user.inviteExpiresAt || user.inviteExpiresAt.getTime() <= Date.now()) {
      throw new ForbiddenException("the invite code has expired; ask HR for a new one");
    }
    if (!inviteCodeMatches(input.inviteCode, user.inviteCodeHash)) {
      await this.throttle.recordFailure(email);
      throw new UnauthorizedException("invalid email or invite code");
    }

    await this.throttle.clear(email);

    await this.db
      .update(users)
      .set({
        passwordHash: await hashPassword(input.password),
        status: "active",
        inviteCodeHash: null,
        inviteExpiresAt: null,
      })
      .where(eq(users.id, user.id));

    await this.audit.record({
      tenantId: user.tenantId,
      actorId: user.id,
      action: "employee.activate",
      resource: `user:${user.id}`,
      detail: { email: user.email },
    });

    const roles = await this.loadRoles(user.id);
    return this.issueSession(user.id, user.tenantId, roles);
  }

  async refresh(refreshToken: string): Promise<TokenPair> {
    const claims = await this.tokens.verifyRefresh(refreshToken);

    // Rotation with revocation: every refresh token exists exactly once in
    // refresh_sessions. A missing row means the token was minted before this
    // feature or the session was cleaned up; a revoked row means it was
    // already rotated (reuse) or explicitly revoked. Either way: reject.
    const [session] = await this.db
      .select()
      .from(refreshSessions)
      .where(eq(refreshSessions.jti, claims.jti))
      .limit(1);

    if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
      await this.audit.record({
        tenantId: session?.tenantId ?? claims.tid,
        actorId: claims.sub,
        action: "auth.refresh_reuse",
        resource: `refresh_session:${claims.jti}`,
        detail: { revoked: Boolean(session?.revokedAt) },
      });
      throw new UnauthorizedException("refresh token is no longer valid");
    }

    // Removal/suspension must cut the refresh path immediately; an access
    // token still lives for its short TTL, but every renewal is blocked here.
    const [user] = await this.db
      .select({ status: users.status })
      .from(users)
      .where(eq(users.id, claims.sub))
      .limit(1);
    if (!user) throw new UnauthorizedException("user no longer exists");
    if (user.status !== "active") {
      throw new UnauthorizedException("account is no longer active");
    }

    const roles = await this.loadRoles(claims.sub);
    const access = await this.tokens.signAccess({
      sub: claims.sub,
      tid: claims.tid,
      roles,
      aal: AssuranceLevel.AAL1,
    });
    const nextRefresh = await this.tokens.signRefresh({ sub: claims.sub, tid: claims.tid });

    await this.db
      .update(refreshSessions)
      .set({ revokedAt: new Date(), replacedByJti: nextRefresh.jti })
      .where(eq(refreshSessions.id, session.id));
    await this.db.insert(refreshSessions).values({
      tenantId: claims.tid,
      userId: claims.sub,
      jti: nextRefresh.jti,
      expiresAt: nextRefresh.expiresAt,
    });

    return {
      accessToken: access.token,
      refreshToken: nextRefresh.token,
      accessExpiresAt: access.expiresAt.toISOString(),
      refreshExpiresAt: nextRefresh.expiresAt.toISOString(),
      aal: AssuranceLevel.AAL1,
    };
  }

  async me(userId: string): Promise<{
    user: { id: string; email: string; tenantId: string };
    roles: Role[];
    employee: { id: string; employeeCode: string; fullName: string; siteId: string | null } | null;
    /** AAL2 needs a face template; the client uses this to prompt for enrolment. */
    faceEnrolled: boolean;
  }> {
    const [user] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) throw new UnauthorizedException("user no longer exists");

    const roles = await this.loadRoles(user.id);
    const [employee] = await this.db
      .select({
        id: employees.id,
        employeeCode: employees.employeeCode,
        fullName: employees.fullName,
        siteId: employees.siteId,
      })
      .from(employees)
      .where(eq(employees.userId, user.id))
      .limit(1);

    const [face] = await this.db
      .select({ id: biometricEnrollments.id })
      .from(biometricEnrollments)
      .where(
        and(
          eq(biometricEnrollments.userId, user.id),
          eq(biometricEnrollments.kind, "face"),
          eq(biometricEnrollments.active, true),
        ),
      )
      .limit(1);

    return {
      user: { id: user.id, email: user.email, tenantId: user.tenantId },
      roles,
      employee: employee ?? null,
      faceEnrolled: Boolean(face),
    };
  }

  // ---------------------------------------------------------------- devices

  async registerDevice(
    auth: AuthContext,
    input: DeviceRegisterRequest,
  ): Promise<{ deviceId: string }> {
    const [device] = await this.db
      .insert(devices)
      .values({
        tenantId: auth.tenantId,
        userId: auth.userId,
        platform: "android",
        publicKeyJwk: input.publicKeyJwk as unknown as PublicJwk,
        keyAttestationChain: input.keyAttestationChain ?? null,
        hardwareBacked: input.hardwareBacked,
      })
      .returning({ id: devices.id });

    if (!device) throw new BadRequestException("could not register device");
    return { deviceId: device.id };
  }

  // -------------------------------------------------------------- enrolment

  async enrollFace(auth: AuthContext, input: FaceEnrollRequest): Promise<{ enrollmentId: string }> {
    await this.db
      .update(biometricEnrollments)
      .set({ active: false })
      .where(
        and(
          eq(biometricEnrollments.userId, auth.userId),
          eq(biometricEnrollments.kind, "face"),
          eq(biometricEnrollments.active, true),
        ),
      );

    const [row] = await this.db
      .insert(biometricEnrollments)
      .values({
        tenantId: auth.tenantId,
        userId: auth.userId,
        kind: "face",
        embedding: input.embedding,
        modelVersion: input.modelVersion,
        quality: input.quality === undefined ? null : String(input.quality),
      })
      .returning({ id: biometricEnrollments.id });

    if (!row) throw new BadRequestException("could not store face enrollment");
    return { enrollmentId: row.id };
  }

  // ---------------------------------------------------------------- step-up

  async stepUpChallenge(
    auth: AuthContext,
    input: StepUpChallengeRequest,
  ): Promise<StepUpChallengeResponse> {
    if (!isProtectedAction(input.action)) {
      throw new BadRequestException(`unknown protected action: ${input.action}`);
    }
    const requirement = ACTION_REQUIREMENTS[input.action];
    if (requirement.aal < AssuranceLevel.AAL2) {
      throw new BadRequestException("this action does not require a step-up");
    }

    const device = await this.requireOwnedDevice(auth.userId, input.deviceId);
    const ttlSeconds = this.config.get<number>("STEP_UP_CHALLENGE_TTL") ?? 120;

    const challenge = await this.challenges.create(
      {
        userId: auth.userId,
        deviceId: device.id,
        action: input.action,
        payloadHash: input.payloadHash,
      },
      ttlSeconds,
    );

    return {
      challengeId: challenge.challengeId,
      nonce: challenge.nonce,
      expiresAt: challenge.expiresAt.toISOString(),
      requiredAal: 2,
      locationPolicy: requirement.locationPolicy,
      selfieRequired: requirement.selfie,
    };
  }

  async stepUpVerify(auth: AuthContext, input: StepUpVerifyRequest): Promise<StepUpVerifyResponse> {
    const record = await this.challenges.consume(input.challengeId);
    if (!record) {
      throw new UnauthorizedException("challenge expired or already used");
    }
    if (record.userId !== auth.userId) {
      throw new ForbiddenException("challenge belongs to a different user");
    }
    if (!this.challenges.verifyNonce(record, input.nonce)) {
      throw new UnauthorizedException("invalid nonce");
    }
    if (record.deviceId !== input.assertion.deviceId) {
      throw new ForbiddenException("assertion device does not match the challenge");
    }

    const device = await this.requireOwnedDevice(auth.userId, input.assertion.deviceId);
    const enrollment = await this.requireFaceEnrollment(auth.userId);

    const signedPayload = buildStepUpSignedPayload({
      challengeId: input.challengeId,
      nonce: input.nonce,
      payloadHash: record.payloadHash,
      deviceId: input.assertion.deviceId,
      signedAt: input.assertion.signedAt,
      location: input.location,
      livenessScore: input.assertion.livenessScore,
      faceEmbedding: input.faceEmbedding,
    });

    const signatureValid = verifyEcdsaP256({
      publicKeyJwk: device.publicKeyJwk as unknown as PublicJwk,
      data: signedPayload,
      signatureB64: input.assertion.signatureB64,
      format: input.assertion.signatureFormat,
    });
    if (!signatureValid) {
      throw new UnauthorizedException("device signature verification failed");
    }

    if (input.location.isMocked) {
      throw new ForbiddenException("mock location detected");
    }
    if (!this.verification.livenessAcceptable(input.assertion.livenessScore)) {
      throw new ForbiddenException("liveness check failed");
    }

    const match = this.verification.matchFace(
      input.faceEmbedding,
      enrollment.embedding,
      enrollment.modelVersion,
    );
    if (!match.matched) {
      throw new ForbiddenException("face does not match the enrolled biometric");
    }

    if (!isProtectedAction(record.action)) {
      throw new BadRequestException("unknown protected action");
    }
    const requirement = ACTION_REQUIREMENTS[record.action];

    const presence = await this.geofence.evaluate(
      auth.tenantId,
      input.location,
      requirement.locationPolicy === "geofence_required"
        ? await this.requireAssignedSite(auth)
        : null,
    );
    if (requirement.locationPolicy === "geofence_required" && !presence.accepted) {
      throw new ForbiddenException(
        "punch rejected: you are outside the premises of your assigned office",
      );
    }

    const actionToken = await this.tokens.signAction({
      userId: auth.userId,
      tenantId: auth.tenantId,
      deviceId: device.id,
      action: record.action,
      payloadHash: record.payloadHash,
    });

    const actionTtlSeconds = ttlToSeconds(this.tokens.actionTtl);

    await this.db.insert(actionTokens).values({
      jti: actionToken.jti,
      tenantId: auth.tenantId,
      userId: auth.userId,
      deviceId: device.id,
      action: record.action,
      payloadHash: record.payloadHash,
      aal: 2,
      expiresAt: actionToken.expiresAt,
    });

    await this.db.update(devices).set({ lastSeenAt: new Date() }).where(eq(devices.id, device.id));

    // Retention: when object storage is configured, keep the verified frame
    // with cryptographic metadata and hand only its key to the ledger.
    const selfieKey = requirement.selfie
      ? await this.selfies.saveSelfie({
          tenantId: auth.tenantId,
          userId: auth.userId,
          deviceId: device.id,
          action: record.action,
          selfieB64: input.selfieB64,
          occurredAt: new Date(),
        })
      : null;

    await this.proofs.save(
      actionToken.jti,
      {
        tenantId: auth.tenantId,
        userId: auth.userId,
        deviceId: device.id,
        action: record.action,
        faceScore: match.score,
        livenessScore: input.assertion.livenessScore,
        location: input.location,
        inGeofence: presence.inGeofence,
        siteId: presence.siteId,
        selfieKey,
      },
      actionTtlSeconds,
    );

    return {
      actionToken: actionToken.token,
      expiresAt: actionToken.expiresAt.toISOString(),
      aal: 2,
    };
  }

  // ---------------------------------------------------------------- helpers

  private async issueSession(userId: string, tenantId: string, roles: Role[]): Promise<TokenPair> {
    const access = await this.tokens.signAccess({
      sub: userId,
      tid: tenantId,
      roles,
      aal: AssuranceLevel.AAL1,
    });
    const refresh = await this.tokens.signRefresh({ sub: userId, tid: tenantId });

    // Every refresh token is a tracked session. Rotation revokes the old row,
    // so a stolen refresh token dies the moment the real client renews.
    await this.db.insert(refreshSessions).values({
      tenantId,
      userId,
      jti: refresh.jti,
      expiresAt: refresh.expiresAt,
    });

    return {
      accessToken: access.token,
      refreshToken: refresh.token,
      accessExpiresAt: access.expiresAt.toISOString(),
      refreshExpiresAt: refresh.expiresAt.toISOString(),
      aal: AssuranceLevel.AAL1,
    };
  }

  private async loadRoles(userId: string): Promise<Role[]> {
    const rows = await this.db
      .select({ role: userRoles.role })
      .from(userRoles)
      .where(eq(userRoles.userId, userId));
    return rows.map((row) => row.role).filter(isRole);
  }

  private async requireOwnedDevice(userId: string, deviceId: string) {
    const [device] = await this.db
      .select()
      .from(devices)
      .where(
        and(eq(devices.id, deviceId), eq(devices.userId, userId), eq(devices.status, "active")),
      )
      .limit(1);
    if (!device) {
      throw new UnauthorizedException("device is not registered to this account");
    }
    return device;
  }

  /**
   * The office an employee is assigned to decides where they may punch.
   *
   * A missing or deactivated office is refused explicitly rather than falling
   * back to "any tenant site": otherwise moving someone's site in the portal
   * would silently widen or break their geofence.
   */
  private async requireAssignedSite(auth: AuthContext): Promise<string> {
    const [row] = await this.db
      .select({ siteId: employees.siteId, siteActive: sites.active })
      .from(employees)
      .leftJoin(sites, eq(sites.id, employees.siteId))
      .where(and(eq(employees.userId, auth.userId), eq(employees.tenantId, auth.tenantId)))
      .limit(1);

    if (!row) {
      throw new ForbiddenException("no employee record is linked to this account");
    }
    if (!row.siteId) {
      throw new ForbiddenException(
        "no office is assigned to your account; ask HR to assign one before punching",
      );
    }
    if (!row.siteActive) {
      throw new ForbiddenException(
        "your assigned office is not active; ask HR to review your office location",
      );
    }
    return row.siteId;
  }

  private async requireFaceEnrollment(userId: string) {
    const [enrollment] = await this.db
      .select()
      .from(biometricEnrollments)
      .where(
        and(
          eq(biometricEnrollments.userId, userId),
          eq(biometricEnrollments.kind, "face"),
          eq(biometricEnrollments.active, true),
        ),
      )
      .limit(1);
    if (!enrollment) {
      throw new ForbiddenException("no active face enrollment; enrol before punching");
    }
    return enrollment;
  }
}
