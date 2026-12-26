import { describe, expect, it } from "vitest";
import { isPushEndpoint } from "@krikbuzz/shared";

describe("push addresses", () => {
  it("accepts the browsers' push services", () => {
    for (const url of ["https://fcm.googleapis.com/fcm/send/abc", "https://web.push.apple.com/Qx1", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://db5p.notify.windows.com/w/?token=1"]) {
      expect(isPushEndpoint(url), url).toBe(true);
    }
  });

  it("refuses anything that could point the worker elsewhere", () => {
    for (const url of ["http://fcm.googleapis.com/x", "https://localhost/x", "https://169.254.169.254/latest", "https://fcm.googleapis.com.evil.example/x",
      "https://evilpush.apple.com.example/x", "https://fcm.googleapis.com:6379/x", "https://user@fcm.googleapis.com/x", "nonsense"]) {
      expect(isPushEndpoint(url), url).toBe(false);
    }
  });
});
