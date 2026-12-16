import { createHash, randomBytes } from "node:crypto";

export function sha256Hex(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

export function newSalt(): string {
  return randomBytes(16).toString("hex");
}

// Same normalisation as normalizeDigests in realm/leaktrace.gno: lowercase,
// trim, drop empties, join with commas.
export function normalizeDigests(digests: string[] | string): string {
  const list = Array.isArray(digests) ? digests : digests.split(",");
  return list
    .map((d) => d.trim().toLowerCase())
    .filter((d) => d !== "")
    .join(",");
}

// Same as ComputeCommitment in the realm: sha256(salt + ":" + digests).
export function computeCommitment(salt: string, digests: string[] | string): string {
  return sha256Hex(salt + ":" + normalizeDigests(digests));
}

// The partner's one-time request for their copy. The partner's browser makes
// a random nonce and signs sha256("leaktrace-copy-v1:" + copyHash + ":" + nonce)
// on-chain with AcknowledgeCopy, which only the licensed partner can call.
// Showing the nonce later proves that signature was for this exact copy.
export function copyTicket(copyHash: string, nonce: string): string {
  return sha256Hex(`leaktrace-copy-v1:${copyHash.toLowerCase()}:${nonce.toLowerCase()}`);
}
