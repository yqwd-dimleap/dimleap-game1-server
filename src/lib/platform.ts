import { AppError } from "./errors.js";

export type LoginProvider = "wx" | "tt";
export type PlatformFetch = (input: string | URL, init?: RequestInit) => Promise<Response>;

export interface PlatformExchangeOptions {
  fetcher?: PlatformFetch;
  timeoutMs?: number;
}

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as JsonRecord) : undefined;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 && value.length <= 128 ? value : undefined;
}

function numberValue(value: unknown): number | string | undefined {
  return typeof value === "number" || typeof value === "string" ? value : undefined;
}

function providerMessage(value: unknown, fallback: string, redact: readonly string[] = []): string {
  if (typeof value !== "string") return fallback;
  let message = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  for (const secret of redact) {
    if (secret) message = message.replaceAll(secret, "[redacted]");
  }
  message = message.slice(0, 120);
  return message || fallback;
}

async function readJson(response: Response, providerName: string): Promise<JsonRecord> {
  try {
    const data = asRecord(await response.json());
    if (data) return data;
  } catch {
    // Provider diagnostics are intentionally not exposed or logged here.
  }
  throw new AppError(502, "PLATFORM_UNAVAILABLE", `${providerName}登录服务返回了无效数据`);
}

async function requestProvider(
  providerName: string,
  request: PlatformFetch,
  input: string | URL,
  init: RequestInit,
): Promise<Response> {
  let response: Response;
  try {
    response = await request(input, init);
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    if (name === "AbortError" || name === "TimeoutError") {
      throw new AppError(504, "PLATFORM_TIMEOUT", `${providerName}登录请求超时，请稍后重试`);
    }
    throw new AppError(502, "PLATFORM_UNAVAILABLE", `${providerName}登录服务暂时不可用`);
  }
  if (!response.ok) {
    throw new AppError(
      502,
      "PLATFORM_UNAVAILABLE",
      `${providerName}登录服务暂时不可用（HTTP ${response.status}）`,
    );
  }
  return response;
}

export async function exchangePlatformCode(
  provider: LoginProvider,
  code: string,
  credentials: { appId: string | undefined; appSecret: string | undefined },
  options: PlatformExchangeOptions = {},
): Promise<string> {
  if (!credentials.appId || !credentials.appSecret) {
    throw new AppError(503, "PLATFORM_NOT_CONFIGURED", `${provider} 登录尚未配置`);
  }
  const request = options.fetcher ?? fetch;
  const timeout = AbortSignal.timeout(
    Math.max(1_000, Math.min(30_000, Math.trunc(options.timeoutMs ?? 8_000))),
  );
  if (provider === "wx") {
    const url = new URL("https://api.weixin.qq.com/sns/jscode2session");
    url.searchParams.set("appid", credentials.appId);
    url.searchParams.set("secret", credentials.appSecret);
    url.searchParams.set("js_code", code);
    url.searchParams.set("grant_type", "authorization_code");
    const response = await requestProvider("微信", request, url, { signal: timeout, cache: "no-store" });
    const data = await readJson(response, "微信");
    const openid = stringValue(data.openid);
    if (!openid) {
      const providerCode = numberValue(data.errcode) ?? "unknown";
      throw new AppError(
        401,
        "PLATFORM_LOGIN_FAILED",
        `微信登录失败：${providerMessage(data.errmsg, `错误码 ${String(providerCode)}`, [credentials.appSecret])}`,
      );
    }
    return openid;
  }

  // Douyin's current mini-game endpoint is a GET request. The legacy v2 endpoint
  // returned a nested { data: { openid } } envelope; tolerate it during migration.
  const url = new URL("https://minigame.zijieapi.com/mgplatform/api/apps/jscode2session");
  url.searchParams.set("appid", credentials.appId);
  url.searchParams.set("secret", credentials.appSecret);
  url.searchParams.set("code", code);
  const response = await requestProvider("抖音", request, url, {
    method: "GET",
    headers: { accept: "application/json" },
    signal: timeout,
    cache: "no-store",
  });
  const data = await readJson(response, "抖音");
  const nested = asRecord(data.data);
  const openid = stringValue(data.openid) ?? stringValue(nested?.openid);
  if (!openid) {
    const providerCode = numberValue(data.error) ?? numberValue(data.errcode) ?? numberValue(data.err_no) ?? "unknown";
    const message = data.errmsg ?? data.message ?? data.err_tips;
    throw new AppError(
      401,
      "PLATFORM_LOGIN_FAILED",
      `抖音登录失败：${providerMessage(message, `错误码 ${String(providerCode)}`, [credentials.appSecret])}`,
    );
  }
  return openid;
}
