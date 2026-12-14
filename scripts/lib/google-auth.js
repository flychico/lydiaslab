#!/usr/bin/env node
"use strict";

/**
 * Zero-dependency Google Cloud Service Account OAuth2 JWT auth for Node 20+.
 * Uses built-in crypto (RS256) and global fetch() to exchange a signed JWT
 * for a short-lived Google OAuth2 access token.
 */

const crypto = require("crypto");

const DEFAULT_TOKEN_URI = "https://oauth2.googleapis.com/token";

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), "utf8");
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

/**
 * Parse a Google Cloud service account JSON string (or base64-encoded JSON string).
 * Validates required fields and normalizes escaped newlines in private_key.
 */
function parseServiceAccount(raw) {
  if (!raw || typeof raw !== "string" || !raw.trim()) {
    throw new Error("Missing GCP_SERVICE_ACCOUNT_JSON secret.");
  }
  let text = raw.trim();
  if (!text.startsWith("{")) {
    try {
      const decoded = Buffer.from(text, "base64").toString("utf8").trim();
      if (decoded.startsWith("{")) text = decoded;
    } catch (_) {}
  }
  let creds;
  try {
    creds = JSON.parse(text);
  } catch (err) {
    throw new Error(`Invalid GCP_SERVICE_ACCOUNT_JSON: ${err.message}`);
  }
  if (!creds.client_email || !creds.private_key) {
    throw new Error("GCP_SERVICE_ACCOUNT_JSON must contain client_email and private_key.");
  }
  return {
    client_email: String(creds.client_email).trim(),
    private_key: String(creds.private_key).replace(/\\n/g, "\n"),
    token_uri: String(creds.token_uri || DEFAULT_TOKEN_URI).trim(),
    project_id: creds.project_id ? String(creds.project_id).trim() : null,
  };
}

/**
 * Build a signed RS256 JWT assertion for Google OAuth2 service account exchange.
 */
function createSignedJwt(creds, scopes, nowSec = Math.floor(Date.now() / 1000)) {
  const scopeStr = Array.isArray(scopes) ? scopes.join(" ") : String(scopes || "");
  if (!scopeStr.trim()) throw new Error("At least one OAuth scope is required.");

  const header = { alg: "RS256", typ: "JWT" };
  const payload = {
    iss: creds.client_email,
    scope: scopeStr,
    aud: creds.token_uri || DEFAULT_TOKEN_URI,
    iat: nowSec,
    exp: nowSec + 3600,
  };

  const signingInput = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(JSON.stringify(payload))}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(signingInput);
  signer.end();
  const signature = signer.sign(creds.private_key);
  return `${signingInput}.${base64UrlEncode(signature)}`;
}

/**
 * Exchange a Google Cloud service account key for a short-lived OAuth2 access token.
 */
async function getAccessToken(creds, scopes, fetchImpl = globalThis.fetch) {
  if (typeof fetchImpl !== "function") {
    throw new Error("Global fetch() is required (Node 18+).");
  }
  const assertion = createSignedJwt(creds, scopes);
  const body = new URLSearchParams({
    grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
    assertion,
  });

  const res = await fetchImpl(creds.token_uri || DEFAULT_TOKEN_URI, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });

  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch (_) {
    json = null;
  }

  if (!res.ok || !json || !json.access_token) {
    const detail = (json && (json.error_description || json.error)) || text.slice(0, 300);
    throw new Error(`Google OAuth token exchange failed (${res.status}): ${detail}`);
  }
  return json.access_token;
}

module.exports = {
  DEFAULT_TOKEN_URI,
  base64UrlEncode,
  parseServiceAccount,
  createSignedJwt,
  getAccessToken,
};
