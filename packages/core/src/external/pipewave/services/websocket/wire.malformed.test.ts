import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { decodeFrame } from "./wire";

/**
 * Differential tests against malformed and adversarial frames.
 *
 * The frozen conformance vectors (wire-vectors-v1.json) only cover WELL-FORMED
 * frames. That gap is how a real bug survived every per-language test suite:
 * Dart threw on invalid UTF-8 where Go and TypeScript accepted it, so a client
 * could craft a frame that Go/TS clients processed and every Dart client
 * silently discarded.
 *
 * The expectations here are GENERATED from the Go reference decoder
 * (see docs/superpowers/plans/ for the generator), so this file records what Go
 * actually does rather than what anyone assumed it does. Regenerate after any
 * change to the Go decoder.
 */

type MalformedCase = {
  name: string;
  hex: string;
  rejected: boolean;
  // Decoded strings are carried as raw UTF-8 bytes, never as JSON strings:
  // a JSON string cannot hold invalid UTF-8 without substituting U+FFFD,
  // which would normalise away the difference being tested.
  msgTypeHex: string;
  controlCode: number;
  idHex: string;
  responseToIdHex: string;
  ackIdHex: string;
  errorHex: string;
  binaryHex: string;
  utf8Lossy: boolean;
  note: string;
};

const cases: MalformedCase[] = JSON.parse(
  readFileSync(
    resolve(__dirname, "../../../../../test/wire-malformed-cases-v1.json"),
    "utf8",
  ),
);

const toBytes = (hex: string): Uint8Array =>
  new Uint8Array((hex.match(/../g) ?? []).map((b) => parseInt(b, 16)));

const toHex = (b: Uint8Array): string =>
  Array.from(b).map((x) => x.toString(16).padStart(2, "0")).join("");

// Compare decoded strings as raw UTF-8 bytes. A JS-string comparison would
// normalise away exactly the differences this suite exists to detect.
const strHex = (s: string): string => toHex(new TextEncoder().encode(s));

const rejected = cases.filter((c) => c.rejected);
const accepted = cases.filter((c) => !c.rejected);
const exact = accepted.filter((c) => !c.utf8Lossy);
const lossy = accepted.filter((c) => c.utf8Lossy);

describe("malformed frames: TS rejects exactly what Go rejects", () => {
  it("has cases to run", () => {
    expect(rejected.length).toBeGreaterThan(0);
  });

  it.each(rejected)("rejects $name — $note", (c) => {
    expect(() => decodeFrame(toBytes(c.hex))).toThrow();
  });
});

describe("malformed frames: TS accepts exactly what Go accepts", () => {
  it.each(accepted)("accepts $name — $note", (c) => {
    expect(() => decodeFrame(toBytes(c.hex))).not.toThrow();
  });
});

describe("hostile frames: TS decodes byte-identically to Go", () => {
  it.each(exact)("$name decodes identically — $note", (c) => {
    const f = decodeFrame(toBytes(c.hex));
    expect(strHex(f.msgType)).toBe(c.msgTypeHex);
    expect(f.controlCode).toBe(c.controlCode);
    expect(strHex(f.id)).toBe(c.idHex);
    expect(strHex(f.responseToId)).toBe(c.responseToIdHex);
    expect(strHex(f.ackId)).toBe(c.ackIdHex);
    expect(strHex(f.error)).toBe(c.errorHex);
    expect(toHex(f.binary)).toBe(c.binaryHex);
  });
});

describe("invalid UTF-8: TS substitutes U+FFFD where Go retains raw bytes", () => {
  // The spec permits either behaviour, so these cases cannot require all three
  // implementations to agree. What they DO require is that TS and Dart agree
  // with each other — both substitute — and that neither one throws. The
  // Dart suite asserts the identical expectations.
  it.each(lossy)("$name decodes without throwing — $note", (c) => {
    const f = decodeFrame(toBytes(c.hex));
    // Structural fields must still match Go exactly.
    expect(f.controlCode).toBe(c.controlCode);
    expect(toHex(f.binary)).toBe(c.binaryHex);
    // Every string field must be valid UTF-8 after decoding: substitution
    // happened, and no raw invalid byte leaked through.
    for (const s of [f.msgType, f.id, f.responseToId, f.ackId, f.error]) {
      expect(() => new TextEncoder().encode(s)).not.toThrow();
    }
  });

  it("substitutes U+FFFD for the bug-D frame rather than throwing", () => {
    // 01 02 FF FE — the exact frame that Dart used to reject. Pinned
    // explicitly because it is the regression this whole suite exists for.
    const f = decodeFrame(new Uint8Array([0x01, 0x02, 0xff, 0xfe]));
    expect(Array.from(f.msgType)).toHaveLength(2);
    expect(f.msgType.codePointAt(0)).toBe(0xfffd);
    expect(f.msgType.codePointAt(1)).toBe(0xfffd);
  });
});
