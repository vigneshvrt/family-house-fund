import { getStore } from "@netlify/blobs";
import { handle } from "../lib/core.mjs";
import { sendActivityMail } from "../lib/mail.mjs";

const env = (k) => process.env[k];

export default async (req, context) =>
  handle(req, getStore({ name: "housefund", consistency: "strong" }), env, {
    // After every change, email the family. A failed email never blocks saving.
    onActivity: (entry, state, origin) => {
      const p = sendActivityMail(entry, state, origin, env).catch((e) => console.error("Email failed:", e?.message || e));
      if (context?.waitUntil) context.waitUntil(p); // send in the background so the app stays quick
      else return p;
    },
  });

export const config = { path: "/api/*" };
