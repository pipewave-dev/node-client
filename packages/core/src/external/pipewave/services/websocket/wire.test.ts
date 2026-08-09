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
});
