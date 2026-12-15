// Value normalisation shared by the canary generator and the matcher, so a
// canary written one way is still found after a leaker reformats it.

export type FieldKind = "id" | "name" | "email" | "phone" | "city" | "date" | "number" | "text";

export function normEmail(v: string): string {
  return v.trim().toLowerCase().replace(/^mailto:/, "");
}

// Nigerian numbers: 0803..., +234803..., 234 803 ..., (0803) ... all become
// the 10 digit national number 803....
export function normPhone(v: string): string {
  let d = v.replace(/\D/g, "");
  if (d.startsWith("234") && d.length >= 13) d = d.slice(3);
  if (d.startsWith("0") && d.length === 11) d = d.slice(1);
  return d;
}

export function normName(v: string): string {
  return v
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .sort()
    .join(" ");
}

export function normText(v: string): string {
  return v.trim().toLowerCase().replace(/\s+/g, " ");
}

export function normId(v: string): string {
  return v.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function normalize(kind: FieldKind, v: string): string {
  switch (kind) {
    case "email":
      return normEmail(v);
    case "phone":
      return normPhone(v);
    case "name":
      return normName(v);
    case "id":
      return normId(v);
    case "number":
      return v.replace(/[^\d.-]/g, "");
    default:
      return normText(v);
  }
}

// Guesses what a column holds from its header and sample values.
export function detectKind(header: string, samples: string[]): FieldKind {
  const h = header.toLowerCase();
  const vals = samples.filter((s) => s.trim() !== "").slice(0, 50);
  const share = (re: RegExp) => (vals.length ? vals.filter((v) => re.test(v.trim())).length / vals.length : 0);

  if (/e-?mail/.test(h) || share(/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i) > 0.8) return "email";
  if (/phone|mobile|msisdn|tel/.test(h) || share(/^\+?[\d\s()-]{10,16}$/) > 0.8) return "phone";
  if (/(^|_)id$|_id|^id_|number$|ref/.test(h) && share(/^[A-Z]{1,4}-?\d{3,}$/i) > 0.6) return "id";
  if (/name/.test(h)) return "name";
  if (/city|town|state|lga|address/.test(h)) return "city";
  if (/date|_on$|_at$|time/.test(h) || share(/^\d{4}-\d{2}-\d{2}/) > 0.8) return "date";
  if (share(/^-?[\d,]+(\.\d+)?$/) > 0.8) return "number";
  return "text";
}
