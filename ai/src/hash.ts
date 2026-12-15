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
