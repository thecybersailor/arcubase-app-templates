export const numeric = (s: string) => /^\d+(?:\.\d+)?$/.test(s);
export const positive = (s: string) => numeric(s) && /[1-9]/.test(s);

function parts(value: string) {
  const [whole, fraction = ""] = (
    /^-?(?:\d+\.?\d*|\.\d+)$/.test(value) ? value : "0"
  ).split(".");
  return { n: BigInt(whole + fraction), scale: fraction.length };
}

function render(n: bigint, scale: number) {
  if (!scale) return String(n);
  const digits = (n < 0n ? -n : n).toString().padStart(scale + 1, "0");
  return (
    (n < 0n ? "-" : "") +
    digits.slice(0, -scale) +
    ("." + digits.slice(-scale)).replace(/0+$/, "").replace(/\.$/, "")
  );
}

function combine(x: string, y: string, sign: bigint) {
  const a = parts(x),
    b = parts(y);
  const scale = Math.max(a.scale, b.scale);
  return render(
    a.n * 10n ** BigInt(scale - a.scale) +
      sign * b.n * 10n ** BigInt(scale - b.scale),
    scale,
  );
}

export const add = (x: string, y: string) => combine(x, y, 1n);
export const sub = (x: string, y: string) => combine(x, y, -1n);
export function mul(x: string, y: string) {
  const a = parts(x),
    b = parts(y);
  return render(a.n * b.n, a.scale + b.scale);
}

export function money(value: string, locale = "zh-CN") {
  const { n, scale } = parts(value);
  const [whole, fraction = ""] = render(n < 0n ? -n : n, scale).split(".");
  return (
    (n < 0n ? "-¥" : "¥") +
    BigInt(whole).toLocaleString(locale) +
    "." +
    fraction.padEnd(2, "0")
  );
}
