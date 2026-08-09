/**
 * Pipewave WebSocket wire protocol v1.
 * Spec: pipewave-gopkg/docs/wire-protocol-v1.md
 * Conformance vectors: test/wire-vectors-v1.json (shared with Go and Dart).
 */

const VERSION = 0x1;
const FLAG_ID = 0x10;
const FLAG_RESPONSE_TO_ID = 0x20;
const FLAG_ACK_ID = 0x40;
const FLAG_ERROR = 0x80;

const MAX_SHORT_FIELD = 255;
const MAX_ERROR_LEN = 65535;

export const CONTROL_HEARTBEAT = 0xca;
export const CONTROL_ACK = 0xcb;

export interface Frame {
  msgType: string;
  controlCode: number;
  id: string;
  responseToId: string;
  ackId: string;
  error: string;
  binary: Uint8Array;
}

const encoder = new TextEncoder();
// fatal: false matches Go's string([]byte) conversion, which never errors on
// invalid UTF-8 — a decoder that threw here would diverge from Go on input
// Go accepts. Residual asymmetry: JS substitutes invalid sequences with
// U+FFFD, so decode(encode(x)) is not always byte-stable for invalid UTF-8
// the way Go's is. Unobservable in practice: these fields are server-
// generated ASCII (ids, msgTypes), never round-tripped from arbitrary bytes.
const decoder = new TextDecoder("utf-8", { fatal: false });

export function encodeFrame(input: Partial<Frame>): Uint8Array<ArrayBuffer> {
  const msgType = encoder.encode(input.msgType ?? "");
  const id = encoder.encode(input.id ?? "");
  const responseToId = encoder.encode(input.responseToId ?? "");
  const ackId = encoder.encode(input.ackId ?? "");
  const error = encoder.encode(input.error ?? "");
  const binary = input.binary ?? new Uint8Array();

  for (const [name, f] of [
    ["msgType", msgType], ["id", id],
    ["responseToId", responseToId], ["ackId", ackId],
  ] as const) {
    if (f.length > MAX_SHORT_FIELD) {
      throw new Error(`wire: ${name} exceeds ${MAX_SHORT_FIELD} bytes`);
    }
  }
  if (error.length > MAX_ERROR_LEN) {
    throw new Error(`wire: error exceeds ${MAX_ERROR_LEN} bytes`);
  }

  let flags = 0;
  if (id.length) flags |= FLAG_ID;
  if (responseToId.length) flags |= FLAG_RESPONSE_TO_ID;
  if (ackId.length) flags |= FLAG_ACK_ID;
  if (error.length) flags |= FLAG_ERROR;

  const isControl = msgType.length === 0;
  let size = 1 + 1 + (isControl ? 1 : msgType.length) + binary.length;
  if (id.length) size += 1 + id.length;
  if (responseToId.length) size += 1 + responseToId.length;
  if (ackId.length) size += 1 + ackId.length;
  if (error.length) size += 2 + error.length;

  const out = new Uint8Array(size);
  let pos = 0;
  out[pos++] = VERSION | flags;

  if (isControl) {
    out[pos++] = 0;
    out[pos++] = input.controlCode ?? 0;
  } else {
    out[pos++] = msgType.length;
    out.set(msgType, pos);
    pos += msgType.length;
  }

  // Order matches flag-bit order; decoders rely on it.
  for (const f of [id, responseToId, ackId]) {
    if (!f.length) continue;
    out[pos++] = f.length;
    out.set(f, pos);
    pos += f.length;
  }
  if (error.length) {
    out[pos++] = (error.length >> 8) & 0xff;
    out[pos++] = error.length & 0xff;
    out.set(error, pos);
    pos += error.length;
  }

  out.set(binary, pos);
  return out;
}

export function decodeFrame(data: Uint8Array): Frame {
  if (data.length < 2) throw new Error("wire: frame too short");
  if ((data[0] & 0x0f) !== VERSION) throw new Error("wire: unsupported version");
  const flags = data[0] & 0xf0;

  const frame: Frame = {
    msgType: "", controlCode: 0, id: "",
    responseToId: "", ackId: "", error: "",
    binary: new Uint8Array(),
  };

  let pos = 1;
  const msgTypeLen = data[pos++];
  if (msgTypeLen === 0) {
    if (pos >= data.length) throw new Error("wire: truncated control code");
    frame.controlCode = data[pos++];
  } else {
    if (pos + msgTypeLen > data.length) throw new Error("wire: truncated msgType");
    frame.msgType = decoder.decode(data.subarray(pos, pos + msgTypeLen));
    pos += msgTypeLen;
  }

  const readShort = (name: string): string => {
    if (pos >= data.length) throw new Error(`wire: truncated ${name} length`);
    const n = data[pos++];
    if (pos + n > data.length) throw new Error(`wire: truncated ${name}`);
    const s = decoder.decode(data.subarray(pos, pos + n));
    pos += n;
    return s;
  };

  if (flags & FLAG_ID) frame.id = readShort("id");
  if (flags & FLAG_RESPONSE_TO_ID) frame.responseToId = readShort("responseToId");
  if (flags & FLAG_ACK_ID) frame.ackId = readShort("ackId");
  if (flags & FLAG_ERROR) {
    if (pos + 2 > data.length) throw new Error("wire: truncated error length");
    const n = (data[pos] << 8) | data[pos + 1];
    pos += 2;
    if (pos + n > data.length) throw new Error("wire: truncated error");
    frame.error = decoder.decode(data.subarray(pos, pos + n));
    pos += n;
  }

  // subarray is a view, not a copy: it aliases data's backing buffer. Callers
  // must not mutate frame.binary, and should not retain it past the point
  // data itself can be released — on the long-polling path in particular,
  // `data` is one element sliced out of an entire msgpack-decoded batch
  // buffer, so holding onto a single frame's `binary` keeps the WHOLE batch
  // (every other message in that /lp response) alive in memory.
  if (pos < data.length) frame.binary = data.subarray(pos);
  return frame;
}
