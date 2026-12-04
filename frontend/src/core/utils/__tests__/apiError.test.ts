import { describe, it, expect } from "vitest";
import { extractApiErrorInfo } from "../apiError";

describe("extractApiErrorInfo", () => {
  it("never leaks raw Axios/console/stack errors to the user", () => {
    const axiosRaw = { message: "Request failed with status code 500", response: { status: 500, data: {} } };
    expect(extractApiErrorInfo(axiosRaw).message).toBe(
      "Something went wrong on our end. Please try again shortly."
    );

    const networkErr = { code: "ERR_NETWORK", message: "Network Error" };
    expect(extractApiErrorInfo(networkErr).message).toBe(
      "Connection failed. Please check your internet and try again."
    );

    const techLeak = {
      response: { status: 400, data: { error: "TypeError: Cannot read properties of undefined" } },
    };
    expect(extractApiErrorInfo(techLeak, "Invalid request").message).toBe("Invalid request");
  });

  it("extracts retryAfterSeconds and formats clear wait time on 429 rate limits", () => {
    const rateLimited = {
      response: {
        status: 429,
        data: { error: "Too many login attempts.", retryAfterSeconds: 75 },
      },
    };
    const info = extractApiErrorInfo(rateLimited);
    expect(info.isRateLimited).toBe(true);
    expect(info.retryAfterSeconds).toBe(75);
    expect(info.message).toBe("Too many login attempts. Please try again in 1m 15s.");
  });
});
