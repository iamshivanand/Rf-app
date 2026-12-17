import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module.js";
import { SelfieStoreService } from "../storage/selfie-store.service.js";
import { AttestationService } from "./attestation.service.js";
import { ChallengeService } from "./challenge.service.js";
import { GeofenceService } from "./geofence.js";
import { IdentityController } from "./identity.controller.js";
import { IdentityService } from "./identity.service.js";
import { LoginThrottleService } from "./login-throttle.service.js";
import { PlayIntegrityService } from "./play-integrity.service.js";
import { ProofStore } from "./proof.store.js";
import { VerificationService } from "./verification.service.js";

@Module({
  imports: [AuditModule],
  controllers: [IdentityController],
  providers: [
    IdentityService,
    ChallengeService,
    ProofStore,
    VerificationService,
    GeofenceService,
    LoginThrottleService,
    SelfieStoreService,
    AttestationService,
    PlayIntegrityService,
  ],
  exports: [IdentityService, ProofStore, VerificationService, GeofenceService],
})
export class IdentityModule {}
