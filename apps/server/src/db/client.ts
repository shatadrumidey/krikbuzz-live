import { connect } from "@krikbuzz/db";
import { DATABASE_URL } from "../config.js";

export const { db, sql } = connect(DATABASE_URL, 10);
