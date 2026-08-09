import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { encodeFrame, decodeFrame, type Frame } from "./wire";

type Vector = {
  name: string;
  frame: {
    msgType?: string;
    controlCode?: number;
    id?: string;
    responseToId?: string;
    ackId?: string;
    error?: string;
    binaryHex: string;
  };
  hex: string;
};

const vectors: Vector[] = JSON.parse(
  readFileSync(resolve(__dirname, "../../../../../test/wire-vectors-v1.json"), "utf8"),
);

const toBytes = (hex: string): Uint8Array =>
  new Uint8Array((hex.match(/../g) ?? []).map((b) => parseInt(b, 16)));

const toHex = (b: Uint8Array): string =>
  Array.from(b).map((x) => x.toString(16).padStart(2, "0")).join("");

const frameOf = (v: Vector): Partial<Frame> => ({
  msgType: v.frame.msgType ?? "",
  controlCode: v.frame.controlCode ?? 0,
  id: v.frame.id ?? "",
  responseToId: v.frame.responseToId ?? "",
  ackId: v.frame.ackId ?? "",
  error: v.frame.error ?? "",
  binary: toBytes(v.frame.binaryHex),
});

describe("wire v1 conformance", () => {
  it.each(vectors)("encodes $name", (v) => {
    expect(toHex(encodeFrame(frameOf(v)))).toBe(v.hex.toLowerCase());
  });

  it.each(vectors)("decodes $name", (v) => {
    const got = decodeFrame(toBytes(v.hex));
    const want = frameOf(v);
    expect(got.msgType).toBe(want.msgType);
    expect(got.controlCode).toBe(want.controlCode);
    expect(got.id).toBe(want.id);
    expect(got.responseToId).toBe(want.responseToId);
    expect(got.ackId).toBe(want.ackId);
    expect(got.error).toBe(want.error);
    expect(toHex(got.binary)).toBe(toHex(want.binary as Uint8Array));
  });

  it.each(vectors)("round-trips $name", (v) => {
    const once = encodeFrame(frameOf(v));
    expect(toHex(encodeFrame(decodeFrame(once)))).toBe(toHex(once));
  });
});

describe("wire v1 rejects malformed input", () => {
  const bad: Record<string, number[]> = {
    empty: [],
    one_byte: [0x01],
    unknown_version: [0x09, 0x00, 0xca],
    control_missing_code: [0x01, 0x00],
    msgtype_truncated: [0x01, 0x05, 0x68],
    id_body_truncated: [0x11, 0x01, 0x74, 0x05, 0x61],
    error_body_truncated: [0x81, 0x01, 0x74, 0x00, 0x05, 0x61],
  };
  for (const [name, bytes] of Object.entries(bad)) {
    it(`rejects ${name}`, () => {
      expect(() => decodeFrame(new Uint8Array(bytes))).toThrow();
    });
  }
});

describe("utf8 handling", () => {
  it("round-trips a multi-byte msgType", () => {
    const f = encodeFrame({ msgType: "héllo", binary: new Uint8Array() });
    expect(decodeFrame(f).msgType).toBe("héllo");
  });

  it("round-trips a 4-byte astral character msgType", () => {
    const f = encodeFrame({ msgType: "🚀", binary: new Uint8Array() });
    expect(decodeFrame(f).msgType).toBe("🚀");
  });
});

describe("wire v1 accepts non-canonical frames (flag set, length 0)", () => {
  // Go's decoder accepts a flag bit set with a declared length of 0 and
  // decodes it to an empty field rather than rejecting it. TS MUST match —
  // an attacker (or a slightly-off future server build) can send exactly
  // this, and diverging here would mean TS and Go disagree on the same
  // bytes. This pins that behavior so it can't regress via a future
  // "tighten validation" refactor.

  it("accepts id-flag set with id-length 0, decoding id to empty string", () => {
    // 0x11 = version 1 | FLAG_ID; msgType len 1 ("t"); id len 0.
    const bytes = new Uint8Array([0x11, 0x01, 0x74, 0x00]);
    const f = decodeFrame(bytes);
    expect(f.msgType).toBe("t");
    expect(f.id).toBe("");
  });

  it("accepts error-flag set with a 2-byte error-length of 0, decoding error to empty string", () => {
    // 0x81 = version 1 | FLAG_ERROR; msgType len 1 ("t"); error len 0x0000.
    const bytes = new Uint8Array([0x81, 0x01, 0x74, 0x00, 0x00]);
    const f = decodeFrame(bytes);
    expect(f.msgType).toBe("t");
    expect(f.error).toBe("");
  });
});

describe("wire v1 encoder rejects fields exceeding length limits", () => {
  it("rejects a msgType whose UTF-8 byte length exceeds 255 (JS .length is code-unit length, not byte length)", () => {
    // "あ".repeat(100) is 100 UTF-16 code units but 300 UTF-8 bytes — this is
    // exactly the trap where JS string .length diverges from wire byte
    // length. Must be rejected, or the frame would be unparseable by Go.
    const msgType = "あ".repeat(100);
    expect(() => encodeFrame({ msgType, binary: new Uint8Array() })).toThrow();
  });

  it("rejects an error field exceeding 65535 bytes", () => {
    const error = "e".repeat(65536);
    expect(() => encodeFrame({ error, binary: new Uint8Array() })).toThrow();
  });
});
