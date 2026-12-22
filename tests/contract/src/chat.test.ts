import { describe, expect, it } from "vitest";
import { api, connect, latestSeq, newUser } from "./helpers.js";

const url = "/api/matches/demo/chat";

describe("chat", () => {
  it("a message reaches a second socket", async () => {
    const fan = await newUser("chat");
    const text = `what a shot ${Math.random().toString(36).slice(2, 8)}`;
    const listener = connect("demo", await latestSeq());
    await listener.open;
    const sent = await api(url, { token: fan.token, body: { text } });
    expect(sent.status).toBe(201);
    const batch = await listener.waitFor(
      (m) => m.type === "chat_batch" && m.messages.some((x: { text: string }) => x.text === text),
      3000,
    );
    expect(batch.messages.length).toBeLessThanOrEqual(8);
    listener.close();
    const history = await api(url);
    expect(history.status).toBe(200);
    expect(history.json.messages.some((m: { text: string }) => m.text === text)).toBe(true);
  });

  it("the sixth message in 10 s is 429", async () => {
    const fan = await newUser("rate");
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) {
      codes.push((await api(url, { token: fan.token, body: { text: `rate test message ${i}` } })).status);
    }
    expect(codes.slice(0, 5)).toEqual([201, 201, 201, 201, 201]);
    expect(codes[5]).toBe(429);
  });

  it("an abusive message is 422 and not shown", async () => {
    const fan = await newUser("abuse");
    const r = await api(url, { token: fan.token, body: { text: "you are a worthless piece of shit, go die" } });
    expect(r.status).toBe(422);
    expect(JSON.stringify(r.json)).not.toMatch(/shit/i);
    const history = await api(url);
    expect(JSON.stringify(history.json)).not.toMatch(/worthless piece/i);
  });

  it("rejects an empty or very long message with 400", async () => {
    const fan = await newUser("size");
    expect((await api(url, { token: fan.token, body: { text: "   " } })).status).toBe(400);
    expect((await api(url, { token: fan.token, body: { text: "a".repeat(500) } })).status).toBe(400);
  });
});
