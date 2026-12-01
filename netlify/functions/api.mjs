import { getStore } from "@netlify/blobs";
import { handle } from "../lib/core.mjs";

export default async (req) =>
  handle(req, getStore({ name: "housefund", consistency: "strong" }), (k) => process.env[k]);

export const config = { path: "/api/*" };
