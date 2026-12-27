// not-burxt: platform — a wasm module cannot supply its own imports, so the page hands the Black Hole decoder its bytes
// Opens a Black Hole (`.bh`) file with the decoder Burxt compiled to WebAssembly.
//
// **This file decodes nothing.** Every byte of the work — the recipe check, the limits, the range
// coder, the copies, the CRC — happens inside the module, in Burxt. This file does the three things a
// page has to: put the packed bytes where the module can read them, give it room for what they open
// to, and take the result back out.
//
//     const bytes = await openBlackHole("/blackhole.wasm", "/playground.wasm.bh");
//
// The module is `blackhole/open.bx` compiled to wasm32, built and checked by `blackhole/build.bx`.
//
// Both buffers are allocated by the MODULE (`burxt.alloc`), before it runs: a host-side allocator
// handing out addresses in the module's own memory collides with its arena.

export async function openBlackHole(decoder, packed, { memoryLimit = 768 * 1024 * 1024 } = {}) {
  const [code, file] = await Promise.all([bytesOf(decoder), bytesOf(packed)]);
  return openWith(code, file, memoryLimit);
}

async function bytesOf(source) {
  if (source instanceof Uint8Array) return source;
  if (source instanceof ArrayBuffer) return new Uint8Array(source);
  const answer = await fetch(source);
  if (!answer.ok) throw new Error(`${source}: ${answer.status}`);
  return new Uint8Array(await answer.arrayBuffer());
}

// The size the file declares for what it opens to: the first varint after the six-byte prefix
// ("BKHL", version, mode). The module checks it again, with everything else; this read only
// sizes the buffer it will write into.
function declaredSize(file) {
  let value = 0, shift = 0;
  for (let at = 6; at < file.length && shift <= 49; at++) {
    value += (file[at] & 127) * 2 ** shift;
    if (file[at] < 128) return value;
    shift += 7;
  }
  throw new Error("not a Black Hole file: its header is cut short");
}

export async function openWith(code, file, memoryLimit = 768 * 1024 * 1024) {
  if (file.length < 10 || file[0] !== 66 || file[1] !== 75 || file[2] !== 72 || file[3] !== 76) {
    throw new Error("not a Black Hole file: it does not start with the bytes BKHL");
  }
  const size = declaredSize(file);
  let mem = null, brk = 0, input = 0, output = 0, refusal = null;
  const u8 = () => new Uint8Array(mem.buffer);
  const dv = () => new DataView(mem.buffer);
  const malloc = (n) => {
    n = Number(n);
    if (!brk) brk = mem.buffer.byteLength;
    const need = brk + n;
    if (need > mem.buffer.byteLength) {
      try { mem.grow(Math.ceil((need - mem.buffer.byteLength) / 65536)); } catch { return 0; }
    }
    const p = brk;
    brk = (brk + n + 15) & ~15;
    return p;
  };
  const cstr = (p) => {
    const b = u8();
    let e = p;
    while (b[e] !== 0) e++;
    return new TextDecoder().decode(b.subarray(p, e));
  };
  // `snprintf` is how a refusal's numbers become text ("a copy reaches back 4,096 bytes from byte
  // 12"), so it is implemented — star's driver's own formatter, the same %d/%s/%u subset.
  const format = (f, va) => {
    const d = dv();
    let a = va, s = "";
    for (let i = 0; i < f.length; i++) {
      if (f[i] !== "%") { s += f[i]; continue; }
      i++;
      let flags = ""; while ("-+ #0".includes(f[i])) flags += f[i++];
      let width = ""; while (f[i] >= "0" && f[i] <= "9") width += f[i++];
      let length = ""; while ("hlLzjt".includes(f[i])) length += f[i++];
      const c = f[i];
      if (c === "%") { s += "%"; continue; }
      let text;
      if (c === "s") { text = cstr(d.getUint32(a, true)); a += 4; }
      else {
        let v;
        if (length.includes("l") || length.includes("z")) {
          a = (a + 7) & ~7;
          v = c === "u" ? d.getBigUint64(a, true) : d.getBigInt64(a, true);
          a += 8;
        } else {
          v = c === "u" ? BigInt(d.getUint32(a, true)) : BigInt(d.getInt32(a, true));
          a += 4;
        }
        text = v.toString();
      }
      const n = width ? parseInt(width, 10) : 0;
      if (text.length < n) {
        if (flags.includes("0") && c !== "s") {
          const neg = text.startsWith("-"), body = neg ? text.slice(1) : text;
          text = (neg ? "-" : "") + body.padStart(n - (neg ? 1 : 0), "0");
        } else text = text.padStart(n, " ");
      }
      s += text;
    }
    return s;
  };

  const env = {
    malloc,
    memcpy: (d, s, n) => { u8().copyWithin(d, s, s + Number(n)); return d; },
    snprintf: (buf, n, fmt, va) => {
      n = Number(n);
      const b = new TextEncoder().encode(format(cstr(fmt), va));
      const k = Math.min(b.length, n - 1);
      u8().set(b.subarray(0, k), buf);
      u8()[buf + k] = 0;
      return b.length;
    },
    fprintf: () => 0, fwrite: () => 0,
    exit: (c) => { throw new Error("the Black Hole decoder stopped with exit " + c); },
    // Clang calls this for an Int multiplication whose overflow must be detected exactly.
    __multi3: (ret, alo, ahi, blo, bhi) => {
      const a = BigInt.asIntN(128, (BigInt.asUintN(64, ahi) << 64n) | BigInt.asUintN(64, alo));
      const b = BigInt.asIntN(128, (BigInt.asUintN(64, bhi) << 64n) | BigInt.asUintN(64, blo));
      const r = BigInt.asUintN(128, a * b);
      dv().setBigUint64(ret, r & 0xffffffffffffffffn, true);
      dv().setBigUint64(ret + 8, r >> 64n, true);
      return 0;
    },
    bh_input: () => input,
    bh_input_size: () => BigInt(file.length),
    bh_output: () => output,
    bh_refused: (p) => {
      const n = Number(dv().getBigUint64(p - 8, true));
      refusal = new TextDecoder().decode(u8().subarray(p, p + n));
      return 0n;
    },
  };
  const { instance } = await WebAssembly.instantiate(code, { env });
  mem = instance.exports.memory;
  const alloc = instance.exports["burxt.alloc"];
  input = Number(alloc(BigInt(file.length)));
  output = Number(alloc(BigInt(Math.max(size, 1))));
  u8().set(file, input);
  const status = instance.exports["bx.bh_open"](BigInt(memoryLimit));
  if (status !== 0n) throw new Error("Black Hole refused the file: " + (refusal || "no reason given"));
  return u8().slice(output, output + size);
}
