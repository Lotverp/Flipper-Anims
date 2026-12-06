const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8", { fatal: false });

export function concatBytes(...arrays) {
  let total = 0;
  for (const a of arrays) total += a.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

export function encodeVarint(value) {
  let v = typeof value === "bigint" ? value : BigInt(value);
  if (v < 0n) {
    v = (1n << 64n) + v;
  }
  const out = [];
  do {
    let byte = Number(v & 0x7fn);
    v >>= 7n;
    if (v !== 0n) byte |= 0x80;
    out.push(byte);
  } while (v !== 0n);
  return new Uint8Array(out);
}

export function decodeVarint(buf, offset = 0) {
  let result = 0n;
  let shift = 0n;
  let pos = offset;
  while (pos < buf.length) {
    const b = buf[pos++];
    result |= BigInt(b & 0x7f) << shift;
    if ((b & 0x80) === 0) {
      return { value: Number(result), bigValue: result, nextOffset: pos };
    }
    shift += 7n;
    if (shift > 64n) {
      throw new Error("Malformed protobuf varint (> 64 bits)");
    }
  }
  return null;
}

export function fieldVarint(fieldNum, value) {
  return concatBytes(encodeVarint((fieldNum << 3) | 0), encodeVarint(value));
}

export function fieldBytes(fieldNum, data) {
  return concatBytes(encodeVarint((fieldNum << 3) | 2), encodeVarint(data.length), data);
}

export function fieldString(fieldNum, str) {
  return fieldBytes(fieldNum, textEncoder.encode(str));
}

export function bytesToString(bytes) {
  return textDecoder.decode(bytes);
}

export function stringToBytes(str) {
  return textEncoder.encode(str);
}

export function decodeFields(buf) {
  const fields = [];
  let pos = 0;
  while (pos < buf.length) {
    const tag = decodeVarint(buf, pos);
    if (!tag) throw new Error("Truncated protobuf field tag");
    pos = tag.nextOffset;
    const field = Number(tag.bigValue >> 3n);
    const wireType = Number(tag.bigValue & 7n);

    if (wireType === 0) {
      const val = decodeVarint(buf, pos);
      if (!val) throw new Error("Truncated protobuf varint value");
      pos = val.nextOffset;
      fields.push({ field, wireType, value: val.value, bigValue: val.bigValue });
    } else if (wireType === 1) {
      if (pos + 8 > buf.length) throw new Error("Truncated fixed64 field");
      fields.push({ field, wireType, value: buf.subarray(pos, pos + 8) });
      pos += 8;
    } else if (wireType === 2) {
      const len = decodeVarint(buf, pos);
      if (!len) throw new Error("Truncated length-delimited header");
      pos = len.nextOffset;
      if (pos + len.value > buf.length) throw new Error("Truncated length-delimited payload");
      fields.push({ field, wireType, value: buf.subarray(pos, pos + len.value) });
      pos += len.value;
    } else if (wireType === 5) {
      if (pos + 4 > buf.length) throw new Error("Truncated fixed32 field");
      fields.push({ field, wireType, value: buf.subarray(pos, pos + 4) });
      pos += 4;
    } else {
      throw new Error(`Unsupported protobuf wire type: ${wireType}`);
    }
  }
  return fields;
}

export function frameMessage(payload) {
  return concatBytes(encodeVarint(payload.length), payload);
}
