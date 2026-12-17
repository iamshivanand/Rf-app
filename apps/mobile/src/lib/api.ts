import type {
  ActivateAccountRequest,
  AssignedSiteSummary,
  ChangePasswordRequest,
  DeviceRegisterRequest,
  FaceEnrollRequest,
  ForgotPasswordRequest,
  LeaveApplyRequest,
  LeaveBalanceView,
  LeaveCancelRequest,
  LeaveDecisionRequest,
  LeaveRequestView,
  LeaveTypeView,
  LoginRequest,
  MyPayslipSummary,
  PunchRequest,
  PunchResponse,
  RefreshRequest,
  RegularisationDecisionRequest,
  RegularisationSubmitRequest,
  RegularisationView,
  ResetPasswordRequest,
  ShiftSwapView,
  StepUpChallengeRequest,
  StepUpChallengeResponse,
  StepUpVerifyRequest,
  StepUpVerifyResponse,
  TokenPair,
} from "@rfapp/shared";
import { API_BASE } from "./config";
import { hasInternet, OFFLINE_MESSAGE } from "./network";

export class ApiError extends Error {
  readonly status: number;
  readonly detail: unknown;
  readonly code?: string;
  readonly meta?: Record<string, unknown>;

  constructor(message: string, status: number, detail?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
    if (detail && typeof detail === "object") {
      const record = detail as { code?: unknown; meta?: unknown };
      if (typeof record.code === "string") this.code = record.code;
      if (record.meta && typeof record.meta === "object") {
        this.meta = record.meta as Record<string, unknown>;
      }
    }
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  token?: string;
  actionToken?: string;
  timeoutMs?: number;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  // Online-only by design: fail immediately with a clear message instead of
  // letting a request hang until the timeout when the phone has no data.
  if (!(await hasInternet())) throw new ApiError(OFFLINE_MESSAGE, 0);

  const method = options.method ?? "GET";
  const maxAttempts = method === "GET" ? 2 : 1;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 20_000);

    const headers: Record<string, string> = { accept: "application/json" };
    if (options.body !== undefined) headers["content-type"] = "application/json";
    if (options.token) headers.authorization = `Bearer ${options.token}`;
    if (options.actionToken) headers["x-action-token"] = options.actionToken;

    try {
      const response = await fetch(`${API_BASE}${path}`, {
        method,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: controller.signal,
      });

      const text = await response.text();
      let data: unknown = null;
      if (text) {
        try {
          data = JSON.parse(text) as unknown;
        } catch {
          data = null;
        }
      }

      if (!response.ok) {
        const detail = data as { message?: string | string[] } | null;
        const message = Array.isArray(detail?.message)
          ? detail.message.join(", ")
          : (detail?.message ?? `Request failed (${response.status})`);
        throw new ApiError(message, response.status, data);
      }

      return data as T;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (error instanceof Error && error.name === "AbortError") {
        throw new ApiError("The server took too long to respond.", 0);
      }
      // Android OkHttp can drop idle keep-alive sockets after modal/biometric pauses.
      // Retry idempotent GETs once before surfacing a network error.
      if (attempt < maxAttempts) {
        await new Promise<void>((resolve) => setTimeout(resolve, 350));
        continue;
      }
      throw new ApiError(
        `Cannot reach the server at ${API_BASE}. Check that the API is running.`,
        0,
        error,
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  throw new ApiError(`Cannot reach the server at ${API_BASE}. Check that the API is running.`, 0);
}

export interface MeResponse {
  user: { id: string; email: string; tenantId: string };
  roles: string[];
  employee: { id: string; employeeCode: string; fullName: string; siteId: string | null } | null;
  site?: AssignedSiteSummary | null;
  /** False until a face template exists; AAL2 actions fail closed without one. */
  faceEnrolled: boolean;
}

export interface AttendanceEvent {
  id: string;
  eventType: string;
  occurredAt: string;
  recordedAt: string;
  inGeofence: boolean | null;
  offlineVerified: boolean;
  hash: string;
  /** "device" for AAL2 punches, "hr_manual" for portal corrections. */
  source: string;
  manualReason: string | null;
  recordedByName: string | null;
}

export const api = {
  login: (body: LoginRequest) => request<TokenPair>("/auth/login", { method: "POST", body }),

  activate: (body: ActivateAccountRequest) =>
    request<TokenPair>("/auth/activate", { method: "POST", body }),

  forgotPassword: (body: ForgotPasswordRequest) =>
    request<{ ok: boolean }>("/auth/password/forgot", { method: "POST", body }),

  resetPassword: (body: ResetPasswordRequest) =>
    request<{ ok: boolean }>("/auth/password/reset", { method: "POST", body }),

  changePassword: (token: string, body: ChangePasswordRequest) =>
    request<{ ok: boolean }>("/auth/password/change", { method: "POST", token, body }),

  refresh: (body: RefreshRequest) => request<TokenPair>("/auth/refresh", { method: "POST", body }),

  logout: (body: RefreshRequest) =>
    request<{ ok: boolean }>("/auth/logout", { method: "POST", body }),

  me: (token: string) => request<MeResponse>("/auth/me", { token }),

  registerDevice: (token: string, body: DeviceRegisterRequest) =>
    request<{ deviceId: string }>("/devices/register", { method: "POST", token, body }),

  enrollFace: (token: string, body: FaceEnrollRequest) =>
    request<{ enrollmentId: string }>("/enrollment/face", { method: "POST", token, body }),

  stepUpChallenge: (token: string, body: StepUpChallengeRequest) =>
    request<StepUpChallengeResponse>("/auth/step-up/challenge", {
      method: "POST",
      token,
      body,
    }),

  stepUpVerify: (token: string, body: StepUpVerifyRequest) =>
    request<StepUpVerifyResponse>("/auth/step-up/verify", { method: "POST", token, body }),

  punch: (token: string, actionToken: string, body: PunchRequest) =>
    request<PunchResponse>("/attendance/punch", {
      method: "POST",
      token,
      actionToken,
      body,
    }),

  attendanceHistory: (token: string, limit = 50) =>
    request<AttendanceEvent[]>(`/attendance/me?limit=${limit}`, { token }),

  leaveTypes: (token: string) => request<LeaveTypeView[]>("/leave/types", { token }),

  leaveBalances: (token: string, year?: number) =>
    request<LeaveBalanceView[]>(`/leave/balances${year ? `?year=${year}` : ""}`, { token }),

  myLeave: (token: string, limit = 50) =>
    request<LeaveRequestView[]>(`/leave/me?limit=${limit}`, { token }),

  pendingLeave: (token: string) => request<LeaveRequestView[]>("/leave/pending", { token }),

  applyLeave: (token: string, actionToken: string, body: LeaveApplyRequest) =>
    request<LeaveRequestView>("/leave/requests", {
      method: "POST",
      token,
      actionToken,
      body,
    }),

  cancelLeave: (token: string, actionToken: string, body: LeaveCancelRequest) =>
    request<LeaveRequestView>("/leave/requests/cancel", {
      method: "POST",
      token,
      actionToken,
      body,
    }),

  decideLeave: (token: string, actionToken: string, body: LeaveDecisionRequest) =>
    request<LeaveRequestView>("/leave/requests/decision", {
      method: "POST",
      token,
      actionToken,
      body,
    }),

  myRegularisations: (token: string, limit = 50) =>
    request<RegularisationView[]>(`/attendance/regularisations/me?limit=${limit}`, { token }),

  pendingRegularisations: (token: string) =>
    request<RegularisationView[]>("/attendance/regularisations/pending", { token }),

  submitRegularisation: (token: string, actionToken: string, body: RegularisationSubmitRequest) =>
    request<RegularisationView>("/attendance/regularisations", {
      method: "POST",
      token,
      actionToken,
      body,
    }),

  decideRegularisation: (token: string, actionToken: string, body: RegularisationDecisionRequest) =>
    request<RegularisationView>("/attendance/regularisations/decision", {
      method: "POST",
      token,
      actionToken,
      body,
    }),

  myPayslips: (token: string) => request<MyPayslipSummary[]>("/payroll/me/payslips", { token }),

  payslipDownloadLink: (token: string, periodId: string) =>
    request<{ token: string; expiresInSeconds: number }>(
      `/payroll/me/payslips/${encodeURIComponent(periodId)}/download-link`,
      { method: "POST", token },
    ),

  shiftSwapColleagues: (token: string) =>
    request<Array<{ id: string; fullName: string; employeeCode: string }>>(
      "/attendance/shift-swaps/colleagues",
      { token },
    ),

  myShiftSwaps: (token: string, limit = 50) =>
    request<ShiftSwapView[]>(`/attendance/shift-swaps/me?limit=${limit}`, { token }),

  pendingShiftSwaps: (token: string) =>
    request<ShiftSwapView[]>("/attendance/shift-swaps/pending", { token }),

  submitShiftSwapPortal: (
    token: string,
    body: {
      targetEmployeeId: string;
      requesterDate: string;
      targetDate?: string | null;
      reason: string;
      clientRequestId: string;
    },
  ) => request<ShiftSwapView>("/attendance/shift-swaps/portal", { method: "POST", token, body }),

  decideShiftSwapTargetPortal: (
    token: string,
    body: { requestId: string; decision: "accept" | "decline"; note: string },
  ) =>
    request<ShiftSwapView>("/attendance/shift-swaps/target-decision/portal", {
      method: "POST",
      token,
      body,
    }),

  decideShiftSwapHrPortal: (
    token: string,
    body: { requestId: string; decision: "approve" | "reject"; note: string },
  ) =>
    request<ShiftSwapView>("/attendance/shift-swaps/decision/portal", {
      method: "POST",
      token,
      body,
    }),
};
