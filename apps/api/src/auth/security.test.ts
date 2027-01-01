import assert from "node:assert/strict";
import test from "node:test";
import {
  createSessionToken,
  hashSessionToken,
  SESSION_COOKIE,
  SESSION_DURATION_MS,
} from "./security.js";

test("session token uses URL-safe random token format", () => {
  const token = createSessionToken();
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(token, createSessionToken());
});

test("session token hash is deterministic SHA-256 hex", () => {
  const token = "test-session-token";
  const first = hashSessionToken(token);
  assert.equal(first, hashSessionToken(token));
  assert.match(first, /^[a-f0-9]{64}$/);
  assert.notEqual(first, token);
});

test("session policy constants remain explicit", () => {
  assert.equal(SESSION_COOKIE, "settle_session");
  assert.equal(SESSION_DURATION_MS, 7 * 24 * 60 * 60 * 1000);
});
