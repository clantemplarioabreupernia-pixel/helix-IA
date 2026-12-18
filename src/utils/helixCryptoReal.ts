import { ed25519 } from '@noble/curves/ed25519.js';
import { sha512 } from '@noble/hashes/sha2.js';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';

/**
 * Capa de Criptografía Real Auditada (I11):
 * - Ed25519 (RFC 8032) via @noble/curves v2.5.1
 * - AES-256-GCM (NIST SP 800-38D) via WebCrypto SubtleCrypto estándar
 * - ML-KEM-768 (FIPS 203 / Kyber) via @noble/post-quantum v0.8.0
 * - ML-DSA-65 (FIPS 204 / Dilithium) via @noble/post-quantum v0.8.0
 * - NIZK Schnorr sobre Ed25519 (Fiat–Shamir SHA-512)
 */

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/^0x/i, '').replace(/\s+/g, '');
  if (clean.length % 2 !== 0) throw new Error('Hex inválido (longitud impar).');
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function toArrayBuffer(u8: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(u8.byteLength);
  copy.set(u8);
  return copy.buffer;
}

// ---------------------------------------------------------------------------
// 1. Ed25519 (RFC 8032)
// ---------------------------------------------------------------------------

export function ed25519Sign(message: Uint8Array, secretKey: Uint8Array): Uint8Array {
  return ed25519.sign(message, secretKey);
}

export function ed25519Verify(
  signature: Uint8Array,
  message: Uint8Array,
  publicKey: Uint8Array,
): boolean {
  return ed25519.verify(signature, message, publicKey);
}

export function verifyRfc8032Ed25519Vectors(): {
  test1Pass: boolean;
  test2Pass: boolean;
  test1SigHex: string;
} {
  // RFC 8032 §7.1 TEST 1 (mensaje vacío)
  const sk1 = hexToBytes('9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60');
  const pk1 = hexToBytes('d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a');
  const msg1 = new Uint8Array(0);
  const expectedSig1 =
    'e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e06522490155' +
    '5fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b';
  const sig1 = ed25519Sign(msg1, sk1);
  const sig1Hex = bytesToHex(sig1);
  const test1Pass =
    bytesToHex(ed25519.getPublicKey(sk1)) === bytesToHex(pk1) &&
    sig1Hex === expectedSig1 &&
    ed25519Verify(sig1, msg1, pk1) &&
    !ed25519Verify(sig1, new Uint8Array([0x01]), pk1);

  // RFC 8032 §7.1 TEST 2 (mensaje 0x72)
  const sk2 = hexToBytes('4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb');
  const pk2 = hexToBytes('3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c');
  const msg2 = hexToBytes('72');
  const expectedSig2 =
    '92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da' +
    '085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00';
  const sig2 = ed25519Sign(msg2, sk2);
  const test2Pass =
    bytesToHex(ed25519.getPublicKey(sk2)) === bytesToHex(pk2) &&
    bytesToHex(sig2) === expectedSig2 &&
    ed25519Verify(sig2, msg2, pk2);

  return { test1Pass, test2Pass, test1SigHex: sig1Hex };
}

// ---------------------------------------------------------------------------
// 2. AES-256-GCM (NIST SP 800-38D) via SubtleCrypto
// ---------------------------------------------------------------------------

export async function aes256GcmEncrypt(
  keyBytes: Uint8Array,
  ivBytes: Uint8Array,
  plaintext: Uint8Array,
  aad?: Uint8Array,
): Promise<Uint8Array> {
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    toArrayBuffer(keyBytes),
    { name: 'AES-GCM' },
    false,
    ['encrypt'],
  );
  const params: AesGcmParams = {
    name: 'AES-GCM',
    iv: toArrayBuffer(ivBytes),
    tagLength: 128,
    ...(aad ? { additionalData: toArrayBuffer(aad) } : {}),
  };
  const ct = await globalThis.crypto.subtle.encrypt(params, key, toArrayBuffer(plaintext));
  return new Uint8Array(ct);
}

export async function aes256GcmDecrypt(
  keyBytes: Uint8Array,
  ivBytes: Uint8Array,
  ciphertextAndTag: Uint8Array,
  aad?: Uint8Array,
): Promise<Uint8Array> {
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    toArrayBuffer(keyBytes),
    { name: 'AES-GCM' },
    false,
    ['decrypt'],
  );
  const params: AesGcmParams = {
    name: 'AES-GCM',
    iv: toArrayBuffer(ivBytes),
    tagLength: 128,
    ...(aad ? { additionalData: toArrayBuffer(aad) } : {}),
  };
  const pt = await globalThis.crypto.subtle.decrypt(
    params,
    key,
    toArrayBuffer(ciphertextAndTag),
  );
  return new Uint8Array(pt);
}

export async function verifyNistAes256GcmVector(): Promise<{
  passed: boolean;
  ciphertextTagHex: string;
}> {
  // Vector oficial NIST SP 800-38D Test Case 14 (key=0^256, iv=0^96, pt=0^128)
  const key = hexToBytes('0000000000000000000000000000000000000000000000000000000000000000');
  const iv = hexToBytes('000000000000000000000000');
  const pt = hexToBytes('00000000000000000000000000000000');
  const expectedCt = 'cea7403d4d606b6e074ec5d3baf39d18';
  const expectedTag = 'd0d1c8a799996bf0265b98b5d48ab919';

  const ctWithTag = await aes256GcmEncrypt(key, iv, pt);
  const hex = bytesToHex(ctWithTag);
  const recovered = await aes256GcmDecrypt(key, iv, ctWithTag);

  let tamperRejected = false;
  try {
    const bad = ctWithTag.slice();
    bad[0] ^= 0x01;
    await aes256GcmDecrypt(key, iv, bad);
  } catch {
    tamperRejected = true;
  }

  return {
    passed: hex === expectedCt + expectedTag && bytesToHex(recovered) === bytesToHex(pt) && tamperRejected,
    ciphertextTagHex: hex,
  };
}

// ---------------------------------------------------------------------------
// 3. Poscuántico: ML-KEM-768 (FIPS 203) y ML-DSA-65 (FIPS 204)
// ---------------------------------------------------------------------------

export function verifyMlKem768RoundTrip(): {
  passed: boolean;
  publicKeyBytes: number;
  cipherTextBytes: number;
  sharedSecretBytes: number;
  sharedSecretMatch: boolean;
} {
  const keys = ml_kem768.keygen();
  const enc = ml_kem768.encapsulate(keys.publicKey);
  const dec = ml_kem768.decapsulate(enc.cipherText, keys.secretKey);
  const sharedSecretMatch = bytesToHex(enc.sharedSecret) === bytesToHex(dec);
  return {
    passed: sharedSecretMatch && enc.sharedSecret.length === 32,
    publicKeyBytes: keys.publicKey.length,
    cipherTextBytes: enc.cipherText.length,
    sharedSecretBytes: enc.sharedSecret.length,
    sharedSecretMatch,
  };
}

export function verifyMlDsa65SignAndAcl(messageText: string): {
  passed: boolean;
  publicKeyBytes: number;
  signatureBytes: number;
  validAccepted: boolean;
  tamperedRejected: boolean;
} {
  const msg = new TextEncoder().encode(messageText);
  const tampered = new TextEncoder().encode(messageText + '|TAMPER');
  const keys = ml_dsa65.keygen();
  const sig = ml_dsa65.sign(msg, keys.secretKey);
  const validAccepted = ml_dsa65.verify(sig, msg, keys.publicKey);
  const tamperedRejected = !ml_dsa65.verify(sig, tampered, keys.publicKey);
  return {
    passed: validAccepted && tamperedRejected,
    publicKeyBytes: keys.publicKey.length,
    signatureBytes: sig.length,
    validAccepted,
    tamperedRejected,
  };
}

// ---------------------------------------------------------------------------
// 4. NIZK mínimo: Prueba de conocimiento cero Schnorr (Fiat-Shamir / Ed25519)
// ---------------------------------------------------------------------------

const ED25519_L =
  0x1000000000000000000000000000000014def9dea2f79cd65812631a5cf5d3edn;

function modL(x: bigint): bigint {
  const r = x % ED25519_L;
  return r >= 0n ? r : r + ED25519_L;
}

function leBytesToBigInt(bytes: Uint8Array): bigint {
  let out = 0n;
  for (let i = bytes.length - 1; i >= 0; i--) {
    out = (out << 8n) | BigInt(bytes[i]);
  }
  return out;
}

function fiatShamirChallenge(
  rBytes: Uint8Array,
  pkBytes: Uint8Array,
  context: Uint8Array,
): bigint {
  const buf = new Uint8Array(rBytes.length + pkBytes.length + context.length);
  buf.set(rBytes, 0);
  buf.set(pkBytes, rBytes.length);
  buf.set(context, rBytes.length + pkBytes.length);
  return modL(leBytesToBigInt(sha512(buf)));
}

export interface SchnorrNizkProof {
  readonly commitmentHex: string; // R = k·B
  readonly response: bigint; // s = (k + c·x) mod L
  readonly publicKeyHex: string; // A = x·B
}

export function schnorrNizkProve(
  secretScalar: bigint,
  nonceScalar: bigint,
  context: Uint8Array,
): SchnorrNizkProof {
  const x = modL(secretScalar);
  const k = modL(nonceScalar);
  if (x === 0n || k === 0n) throw new Error('Schnorr NIZK: escalar nulo inválido.');

  const G = ed25519.Point.BASE;
  const A = G.multiply(x);
  const R = G.multiply(k);
  const rBytes = R.toBytes();
  const pkBytes = A.toBytes();
  const c = fiatShamirChallenge(rBytes, pkBytes, context);
  const s = modL(k + c * x);

  return {
    commitmentHex: bytesToHex(rBytes),
    response: s,
    publicKeyHex: bytesToHex(pkBytes),
  };
}

export function schnorrNizkVerify(
  proof: SchnorrNizkProof,
  context: Uint8Array,
): boolean {
  try {
    const rBytes = hexToBytes(proof.commitmentHex);
    const pkBytes = hexToBytes(proof.publicKeyHex);
    const R = ed25519.Point.fromBytes(rBytes);
    const A = ed25519.Point.fromBytes(pkBytes);
    const c = fiatShamirChallenge(rBytes, pkBytes, context);
    const lhs = ed25519.Point.BASE.multiply(modL(proof.response));
    const rhs = R.add(A.multiply(c));
    return lhs.equals(rhs);
  } catch {
    return false;
  }
}

export function verifySchnorrNizkVector(): {
  passed: boolean;
  validProofAccepted: boolean;
  wrongContextRejected: boolean;
  wrongResponseRejected: boolean;
  publicKeyHex: string;
  commitmentHex: string;
} {
  const ctx = new TextEncoder().encode('HELIX_P33_NIZK_SCHNORR_V1');
  const badCtx = new TextEncoder().encode('HELIX_P33_NIZK_SCHNORR_TAMPERED');
  // Escalares deterministas de vector de prueba (NO usar claves fijas en producción)
  const x = 0x123456789abcdef0123456789abcdef0123456789abcdef0123456789abcden;
  const k = 0x0fedcba9876543210fedcba9876543210fedcba9876543210fedcba987654321n;
  const proof = schnorrNizkProve(x, k, ctx);
  const validProofAccepted = schnorrNizkVerify(proof, ctx);
  const wrongContextRejected = !schnorrNizkVerify(proof, badCtx);
  const wrongResponseRejected = !schnorrNizkVerify(
    { ...proof, response: modL(proof.response + 1n) },
    ctx,
  );
  return {
    passed: validProofAccepted && wrongContextRejected && wrongResponseRejected,
    validProofAccepted,
    wrongContextRejected,
    wrongResponseRejected,
    publicKeyHex: proof.publicKeyHex,
    commitmentHex: proof.commitmentHex,
  };
}

/**
 * Reemplazo ejecutable del antiguo stub SEGURIDAD_PQC_ACL (SET pqc_verified 1):
 * ejecuta realmente ML-DSA-65 + Ed25519 RFC 8032 + verificación de integridad.
 */
export function executeHelixSecurityPqcAcl(payload: string): {
  pqcVerified: boolean;
  mlDsa65Ok: boolean;
  mlKem768Ok: boolean;
  ed25519RfcOk: boolean;
  nizkOk: boolean;
  signatureBytes: number;
} {
  const dsa = verifyMlDsa65SignAndAcl(payload);
  const kem = verifyMlKem768RoundTrip();
  const ed = verifyRfc8032Ed25519Vectors();
  const nizk = verifySchnorrNizkVector();
  return {
    pqcVerified: dsa.passed && kem.passed && ed.test1Pass && ed.test2Pass && nizk.passed,
    mlDsa65Ok: dsa.passed,
    mlKem768Ok: kem.passed,
    ed25519RfcOk: ed.test1Pass && ed.test2Pass,
    nizkOk: nizk.passed,
    signatureBytes: dsa.signatureBytes,
  };
}
