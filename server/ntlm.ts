import crypto from 'node:crypto';

// Pure RFC 1320 MD4 implementation (Node 22 / OpenSSL 3 disables built-in md4)
export function md4(input: Buffer): Buffer {
  const bitLen = BigInt(input.length) * 8n;
  const padLen = (56 - ((input.length + 1) % 64) + 64) % 64;
  const padded = Buffer.alloc(input.length + 1 + padLen + 8);
  input.copy(padded, 0);
  padded[input.length] = 0x80;
  padded.writeBigUInt64LE(bitLen, padded.length - 8);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  const rotl = (x: number, s: number) => ((x << s) | (x >>> (32 - s))) >>> 0;
  const F = (x: number, y: number, z: number) => ((x & y) | (~x & z)) >>> 0;
  const G = (x: number, y: number, z: number) => ((x & y) | (x & z) | (y & z)) >>> 0;
  const H = (x: number, y: number, z: number) => (x ^ y ^ z) >>> 0;

  const X = new Uint32Array(16);

  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i++) {
      X[i] = padded.readUInt32LE(offset + i * 4);
    }

    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;

    // Round 1
    const r1s = [3, 7, 11, 19];
    for (let i = 0; i < 16; i++) {
      const s = r1s[i % 4];
      const mod = i % 4;
      if (mod === 0) A = rotl((A + F(B, C, D) + X[i]) >>> 0, s);
      else if (mod === 1) D = rotl((D + F(A, B, C) + X[i]) >>> 0, s);
      else if (mod === 2) C = rotl((C + F(D, A, B) + X[i]) >>> 0, s);
      else B = rotl((B + F(C, D, A) + X[i]) >>> 0, s);
    }

    // Round 2
    const r2idx = [0, 4, 8, 12, 1, 5, 9, 13, 2, 6, 10, 14, 3, 7, 11, 15];
    const r2s = [3, 5, 9, 13];
    for (let i = 0; i < 16; i++) {
      const k = r2idx[i];
      const s = r2s[i % 4];
      const mod = i % 4;
      if (mod === 0) A = rotl((A + G(B, C, D) + X[k] + 0x5a827999) >>> 0, s);
      else if (mod === 1) D = rotl((D + G(A, B, C) + X[k] + 0x5a827999) >>> 0, s);
      else if (mod === 2) C = rotl((C + G(D, A, B) + X[k] + 0x5a827999) >>> 0, s);
      else B = rotl((B + G(C, D, A) + X[k] + 0x5a827999) >>> 0, s);
    }

    // Round 3
    const r3idx = [0, 8, 4, 12, 2, 10, 6, 14, 1, 9, 5, 13, 3, 11, 7, 15];
    const r3s = [3, 9, 11, 15];
    for (let i = 0; i < 16; i++) {
      const k = r3idx[i];
      const s = r3s[i % 4];
      const mod = i % 4;
      if (mod === 0) A = rotl((A + H(B, C, D) + X[k] + 0x6ed9eba1) >>> 0, s);
      else if (mod === 1) D = rotl((D + H(A, B, C) + X[k] + 0x6ed9eba1) >>> 0, s);
      else if (mod === 2) C = rotl((C + H(D, A, B) + X[k] + 0x6ed9eba1) >>> 0, s);
      else B = rotl((B + H(C, D, A) + X[k] + 0x6ed9eba1) >>> 0, s);
    }

    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const out = Buffer.alloc(16);
  out.writeUInt32LE(a0, 0);
  out.writeUInt32LE(b0, 4);
  out.writeUInt32LE(c0, 8);
  out.writeUInt32LE(d0, 12);
  return out;
}

function hmacMd5(key: Buffer, data: Buffer): Buffer {
  return crypto.createHmac('md5', key).update(data).digest();
}

const NTLMSSP_SIGNATURE = Buffer.from('NTLMSSP\0', 'ascii');
const NTLMSSP_NEGOTIATE_UNICODE = 0x00000001;
const NTLMSSP_REQUEST_TARGET = 0x00000004;
const NTLMSSP_NEGOTIATE_NTLM = 0x00000200;
const NTLMSSP_NEGOTIATE_ALWAYS_SIGN = 0x00008000;
const NTLMSSP_NEGOTIATE_EXTENDED_SESSIONSECURITY = 0x00080000;
const NTLMSSP_NEGOTIATE_TARGET_INFO = 0x00800000;

const TYPE1_FLAGS =
  NTLMSSP_NEGOTIATE_UNICODE |
  NTLMSSP_REQUEST_TARGET |
  NTLMSSP_NEGOTIATE_NTLM |
  NTLMSSP_NEGOTIATE_ALWAYS_SIGN |
  NTLMSSP_NEGOTIATE_EXTENDED_SESSIONSECURITY;

export function createNtlmType1Base64(): string {
  const buf = Buffer.alloc(32);
  NTLMSSP_SIGNATURE.copy(buf, 0);
  buf.writeUInt32LE(1, 8); // MessageType = 1 (Negotiate)
  buf.writeUInt32LE(TYPE1_FLAGS, 12);
  // Domain & Workstation security buffers left empty (0 len)
  return buf.toString('base64');
}

export interface NtlmType2Challenge {
  targetName: string;
  flags: number;
  serverChallenge: Buffer;
  targetInfo: Buffer;
  serverTimestamp: Buffer | null;
}

function extractMsvAvTimestamp(targetInfo: Buffer): Buffer | null {
  let offset = 0;
  while (offset + 4 <= targetInfo.length) {
    const avId = targetInfo.readUInt16LE(offset);
    const avLen = targetInfo.readUInt16LE(offset + 2);
    offset += 4;
    if (avId === 0) break; // MsvAvEOL
    if (offset + avLen > targetInfo.length) break;
    if (avId === 7 && avLen === 8) {
      return targetInfo.subarray(offset, offset + 8);
    }
    offset += avLen;
  }
  return null;
}

export function parseNtlmType2Base64(base64Challenge: string): NtlmType2Challenge {
  const buf = Buffer.from(base64Challenge.trim(), 'base64');
  if (buf.length < 32 || !buf.subarray(0, 8).equals(NTLMSSP_SIGNATURE)) {
    throw new Error('伺服器回傳的 NTLM Type 2 挑戰格式無效');
  }
  const msgType = buf.readUInt32LE(8);
  if (msgType !== 2) {
    throw new Error(`預期的 NTLM Type 2 訊息，但收到類型 ${msgType}`);
  }

  const targetLen = buf.readUInt16LE(12);
  const targetOffset = buf.readUInt32LE(16);
  const flags = buf.readUInt32LE(20);
  const serverChallenge = Buffer.from(buf.subarray(24, 32));

  let targetName = '';
  if (targetLen > 0 && targetOffset + targetLen <= buf.length) {
    const rawTarget = buf.subarray(targetOffset, targetOffset + targetLen);
    targetName =
      flags & NTLMSSP_NEGOTIATE_UNICODE
        ? rawTarget.toString('utf16le')
        : rawTarget.toString('latin1');
  }

  let targetInfo: Buffer = Buffer.alloc(0);
  if ((flags & NTLMSSP_NEGOTIATE_TARGET_INFO) && buf.length >= 48) {
    const tiLen = buf.readUInt16LE(40);
    const tiOffset = buf.readUInt32LE(44);
    if (tiLen > 0 && tiOffset + tiLen <= buf.length) {
      targetInfo = Buffer.from(buf.subarray(tiOffset, tiOffset + tiLen));
    }
  }

  const serverTimestamp = targetInfo.length > 0 ? extractMsvAvTimestamp(targetInfo) : null;

  return {
    targetName,
    flags,
    serverChallenge,
    targetInfo,
    serverTimestamp,
  };
}

function writeSecurityBuffer(
  buf: Buffer,
  fieldOffset: number,
  dataLen: number,
  dataOffset: number
): void {
  buf.writeUInt16LE(dataLen, fieldOffset);
  buf.writeUInt16LE(dataLen, fieldOffset + 2);
  buf.writeUInt32LE(dataOffset, fieldOffset + 4);
}

export function createNtlmType3Base64(
  type2Base64: string,
  rawUsername: string,
  password: string,
  explicitDomain?: string,
  workstation = 'LEGACYMAILBOX'
): string {
  const challenge = parseNtlmType2Base64(type2Base64);

  // Support DOMAIN\user, user@domain (UPN), or bare username
  let username = rawUsername.trim();
  let domain = (explicitDomain || '').trim();

  if (username.includes('\\')) {
    const [domPart, userPart] = username.split('\\', 2);
    domain = domPart;
    username = userPart;
  } else if (username.includes('@')) {
    // UPN format: keep domain empty unless explicitly specified
    domain = domain || '';
  } else if (!domain) {
    // Bare AD username: adopt Exchange server's advertised NetBIOS target domain (e.g. "AD")
    domain = challenge.targetName || '';
  }

  // NTOWFv2: HMAC_MD5(MD4(UTF16LE(password)), UTF16LE(UPPER(user) + domain))
  const ntHash = md4(Buffer.from(password, 'utf16le'));
  const userDomBuf = Buffer.from(username.toUpperCase() + domain, 'utf16le');
  const responseKeyNt = hmacMd5(ntHash, userDomBuf);

  const clientChallenge = crypto.randomBytes(8);

  // Use server's MsvAvTimestamp if provided to eliminate clock-skew failures
  const timestampBuf = Buffer.alloc(8);
  if (challenge.serverTimestamp) {
    challenge.serverTimestamp.copy(timestampBuf, 0);
  } else {
    const fileTime = (BigInt(Date.now()) + 11644473600000n) * 10000n;
    timestampBuf.writeBigUInt64LE(fileTime, 0);
  }

  const avPairs =
    challenge.targetInfo.length > 0 ? challenge.targetInfo : Buffer.from([0, 0, 0, 0]);

  // NTLMv2 client challenge blob (temp)
  const temp = Buffer.alloc(28 + avPairs.length + 4);
  temp[0] = 0x01; // RespType
  temp[1] = 0x01; // HiRespType
  // bytes 2..7 reserved (0)
  timestampBuf.copy(temp, 8);
  clientChallenge.copy(temp, 16);
  // bytes 24..27 reserved (0)
  avPairs.copy(temp, 28);
  // trailing 4 zero bytes

  const ntProofStr = hmacMd5(responseKeyNt, Buffer.concat([challenge.serverChallenge, temp]));
  const ntChallengeResponse = Buffer.concat([ntProofStr, temp]);

  const lmProof = hmacMd5(
    responseKeyNt,
    Buffer.concat([challenge.serverChallenge, clientChallenge])
  );
  const lmChallengeResponse = Buffer.concat([lmProof, clientChallenge]);

  const domainBuf = Buffer.from(domain, 'utf16le');
  const userBuf = Buffer.from(username, 'utf16le');
  const workstationBuf = Buffer.from(workstation, 'utf16le');
  const sessionKeyBuf = Buffer.alloc(0);

  const headerLen = 64;
  const domainOffset = headerLen;
  const userOffset = domainOffset + domainBuf.length;
  const workstationOffset = userOffset + userBuf.length;
  const lmOffset = workstationOffset + workstationBuf.length;
  const ntOffset = lmOffset + lmChallengeResponse.length;
  const sessionKeyOffset = ntOffset + ntChallengeResponse.length;
  const totalLen = sessionKeyOffset + sessionKeyBuf.length;

  const msg = Buffer.alloc(totalLen);
  NTLMSSP_SIGNATURE.copy(msg, 0);
  msg.writeUInt32LE(3, 8); // MessageType = 3 (Authenticate)

  writeSecurityBuffer(msg, 12, lmChallengeResponse.length, lmOffset);
  writeSecurityBuffer(msg, 20, ntChallengeResponse.length, ntOffset);
  writeSecurityBuffer(msg, 28, domainBuf.length, domainOffset);
  writeSecurityBuffer(msg, 36, userBuf.length, userOffset);
  writeSecurityBuffer(msg, 44, workstationBuf.length, workstationOffset);
  writeSecurityBuffer(msg, 52, sessionKeyBuf.length, sessionKeyOffset);

  const type3Flags =
    TYPE1_FLAGS | (challenge.targetInfo.length > 0 ? NTLMSSP_NEGOTIATE_TARGET_INFO : 0);
  msg.writeUInt32LE(type3Flags, 60);

  domainBuf.copy(msg, domainOffset);
  userBuf.copy(msg, userOffset);
  workstationBuf.copy(msg, workstationOffset);
  lmChallengeResponse.copy(msg, lmOffset);
  ntChallengeResponse.copy(msg, ntOffset);

  return msg.toString('base64');
}
