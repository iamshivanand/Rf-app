import { Body, Controller, Get, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Permission } from "@rfapp/policy";
import {
  type ActivateAccountRequest as ActivateAccountInput,
  ActivateAccountRequest,
  type ChangePasswordRequest as ChangePasswordInput,
  ChangePasswordRequest,
  type DeviceRegisterRequest as DeviceRegisterInput,
  DeviceRegisterRequest,
  type FaceEnrollRequest as FaceEnrollInput,
  FaceEnrollRequest,
  type ForgotPasswordRequest as ForgotPasswordInput,
  ForgotPasswordRequest,
  type LoginRequest as LoginInput,
  LoginRequest,
  RefreshRequest,
  type ResetPasswordRequest as ResetPasswordInput,
  ResetPasswordRequest,
  type StepUpChallengeRequest as StepUpChallengeInput,
  StepUpChallengeRequest,
  type StepUpVerifyRequest as StepUpVerifyInput,
  StepUpVerifyRequest,
} from "@rfapp/shared";
import { ZodPipe } from "../../common/zod.pipe.js";
import type { AuthContext } from "../../security/auth-context.js";
import { CurrentAuth, Public, RequirePermission } from "../../security/decorators.js";
// Value import: IdentityService is constructor-injected (see scripts/check-di-imports.mjs).
import { IdentityService } from "./identity.service.js";

@ApiTags("identity")
@Controller()
export class IdentityController {
  constructor(private readonly identity: IdentityService) {}

  @Public()
  @Post("auth/login")
  @ApiOperation({ summary: "Password login. Establishes an AAL1 session." })
  login(@Body(new ZodPipe(LoginRequest)) body: LoginInput) {
    return this.identity.login(body);
  }

  @Public()
  @Post("auth/refresh")
  @ApiOperation({ summary: "Rotate an AAL1 session using a refresh token." })
  refresh(@Body(new ZodPipe(RefreshRequest)) body: RefreshRequest) {
    return this.identity.refresh(body.refreshToken);
  }

  @Public()
  @Post("auth/logout")
  @ApiOperation({ summary: "Revoke a refresh session on sign-out." })
  logout(@Body(new ZodPipe(RefreshRequest)) body: RefreshRequest) {
    return this.identity.logout(body.refreshToken);
  }

  @Public()
  @Post("auth/activate")
  @ApiOperation({
    summary: "Activate an invited account with HR's one-time code and a self-chosen password.",
  })
  activate(@Body(new ZodPipe(ActivateAccountRequest)) body: ActivateAccountInput) {
    return this.identity.activate(body);
  }

  @Public()
  @Post("auth/password/forgot")
  @ApiOperation({ summary: "Request a one-time password reset code via email." })
  forgotPassword(@Body(new ZodPipe(ForgotPasswordRequest)) body: ForgotPasswordInput) {
    return this.identity.forgotPassword(body);
  }

  @Public()
  @Post("auth/password/reset")
  @ApiOperation({ summary: "Reset password using an emailed one-time code." })
  resetPassword(@Body(new ZodPipe(ResetPasswordRequest)) body: ResetPasswordInput) {
    return this.identity.resetPassword(body);
  }

  @Post("auth/password/change")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Change password while signed in." })
  changePassword(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(ChangePasswordRequest)) body: ChangePasswordInput,
  ) {
    return this.identity.changePassword(auth, body);
  }

  @Get("auth/me")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Current user, roles and employee record." })
  me(@CurrentAuth() auth: AuthContext) {
    return this.identity.me(auth.userId);
  }

  @Post("devices/register")
  @ApiBearerAuth()
  @RequirePermission(Permission.PROFILE_WRITE_SELF)
  @ApiOperation({ summary: "Bind a hardware-backed device key to this account." })
  registerDevice(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(DeviceRegisterRequest)) body: DeviceRegisterInput,
  ) {
    return this.identity.registerDevice(auth, body);
  }

  @Post("enrollment/face")
  @ApiBearerAuth()
  @RequirePermission(Permission.PROFILE_WRITE_SELF)
  @ApiOperation({ summary: "Store (or replace) the active face template." })
  enrollFace(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(FaceEnrollRequest)) body: FaceEnrollInput,
  ) {
    return this.identity.enrollFace(auth, body);
  }

  @Post("auth/step-up/challenge")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Request a single-use step-up challenge for an AAL2 action." })
  stepUpChallenge(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(StepUpChallengeRequest)) body: StepUpChallengeInput,
  ) {
    return this.identity.stepUpChallenge(auth, body);
  }

  @Post("auth/step-up/verify")
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Verify device signature + liveness + face match, and mint an action token.",
  })
  stepUpVerify(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(StepUpVerifyRequest)) body: StepUpVerifyInput,
  ) {
    return this.identity.stepUpVerify(auth, body);
  }
}
