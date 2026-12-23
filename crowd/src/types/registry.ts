import type { FanType } from "./index.js";
import { chatter } from "./chatter.js";
import { lastsecond } from "./lastsecond.js";
import { rusher } from "./rusher.js";
import { slowphone } from "./slowphone.js";
import { steady } from "./steady.js";
import { tunnel } from "./tunnel.js";
import { troll } from "./troll.js";

export const FAN_TYPES: Record<string, FanType> = { steady, rusher, tunnel, lastsecond, chatter, slowphone, troll };
