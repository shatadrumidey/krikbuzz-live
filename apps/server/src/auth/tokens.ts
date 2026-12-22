import { SignJWT, jwtVerify } from "jose";
import { JWT_SECRET } from "../config.js";

const TOKEN_TTL = "24h";
const key = new TextEncoder().encode(JWT_SECRET);

export const signToken = (userId: string) =>
  new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(userId).setIssuedAt().setExpirationTime(TOKEN_TTL).sign(key);

export async function verifyToken(token: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"] });
    return typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}
