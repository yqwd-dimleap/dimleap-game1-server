import { describe, expect, it, vi } from "vitest";
import { exchangePlatformCode, type PlatformFetch } from "../src/lib/platform.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("platform code exchange", () => {
  it("uses Douyin's current code2session endpoint and parses a flat response", async () => {
    let requestedUrl = "";
    let requestInit: RequestInit | undefined;
    const fetcher: PlatformFetch = async (input, init) => {
      requestedUrl = String(input);
      requestInit = init;
      return jsonResponse({
        error: 0,
        openid: "douyin-openid",
        session_key: "server-only-session-key",
        unionid: "douyin-unionid",
      });
    };

    await expect(exchangePlatformCode(
      "tt",
      "login-code",
      { appId: "tt-test-app", appSecret: "test-secret" },
      { fetcher },
    )).resolves.toBe("douyin-openid");

    const url = new URL(requestedUrl);
    expect(`${url.origin}${url.pathname}`).toBe(
      "https://minigame.zijieapi.com/mgplatform/api/apps/jscode2session",
    );
    expect(url.searchParams.get("appid")).toBe("tt-test-app");
    expect(url.searchParams.get("secret")).toBe("test-secret");
    expect(url.searchParams.get("code")).toBe("login-code");
    expect(requestInit?.method).toBe("GET");
  });

  it("accepts the legacy nested Douyin response shape", async () => {
    const fetcher: PlatformFetch = async () => jsonResponse({
      err_no: 0,
      err_tips: "success",
      data: { openid: "legacy-openid" },
    });

    await expect(exchangePlatformCode(
      "tt",
      "login-code",
      { appId: "tt-test-app", appSecret: "test-secret" },
      { fetcher },
    )).resolves.toBe("legacy-openid");
  });

  it("returns a stable login error when Douyin rejects the code", async () => {
    const fetcher: PlatformFetch = async () => jsonResponse({
      errcode: 40018,
      errmsg: "invalid code for test-secret",
    });

    await expect(exchangePlatformCode(
      "tt",
      "used-code",
      { appId: "tt-test-app", appSecret: "test-secret" },
      { fetcher },
    )).rejects.toMatchObject({
      statusCode: 401,
      code: "PLATFORM_LOGIN_FAILED",
      message: "抖音登录失败：invalid code for [redacted]",
    });
  });

  it("does not expose credentials or network details when the provider is unreachable", async () => {
    const fetcher: PlatformFetch = async () => {
      throw new Error("socket failed for https://example.invalid/?secret=test-secret");
    };

    const error = await exchangePlatformCode(
      "tt",
      "login-code",
      { appId: "tt-test-app", appSecret: "test-secret" },
      { fetcher },
    ).catch((reason: unknown) => reason);

    expect(error).toMatchObject({
      statusCode: 502,
      code: "PLATFORM_UNAVAILABLE",
      message: "抖音登录服务暂时不可用",
    });
    expect(String((error as Error).message)).not.toContain("test-secret");
  });

  it("rejects platform login before network access when credentials are missing", async () => {
    const fetcher = vi.fn<PlatformFetch>();

    await expect(exchangePlatformCode(
      "tt",
      "login-code",
      { appId: "tt-test-app", appSecret: undefined },
      { fetcher },
    )).rejects.toMatchObject({
      statusCode: 503,
      code: "PLATFORM_NOT_CONFIGURED",
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("keeps WeChat code exchange behind the existing server-side endpoint", async () => {
    let requestedUrl = "";
    const fetcher: PlatformFetch = async (input) => {
      requestedUrl = String(input);
      return jsonResponse({ openid: "wechat-openid", session_key: "server-only" });
    };

    await expect(exchangePlatformCode(
      "wx",
      "wechat-code",
      { appId: "wx-test-app", appSecret: "wx-test-secret" },
      { fetcher },
    )).resolves.toBe("wechat-openid");

    const url = new URL(requestedUrl);
    expect(`${url.origin}${url.pathname}`).toBe("https://api.weixin.qq.com/sns/jscode2session");
    expect(url.searchParams.get("js_code")).toBe("wechat-code");
  });
});
