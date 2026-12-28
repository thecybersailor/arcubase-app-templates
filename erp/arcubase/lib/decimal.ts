import { check } from "./errors.js";

function parts(value: string) {
  check(
    typeof value === "string" && /^-?\d+(?:\.\d+)?$/.test(value),
    "请填写有效的十进制数",
  );
  const [whole, fraction = ""] = value.split(".");
  return { units: BigInt(whole + fraction), scale: fraction.length };
}

function format(units: bigint, scale: number) {
  const digits = (units < 0n ? -units : units)
    .toString()
    .padStart(scale + 1, "0");
  const value = scale
    ? `${digits.slice(0, -scale)}.${digits.slice(-scale)}`
        .replace(/0+$/, "")
        .replace(/\.$/, "")
    : digits;
  return units < 0n ? `-${value}` : value;
}

export function decimal(value: string) {
  const { units, scale } = parts(value);
  return format(units, scale);
}

function align(left: string, right: string) {
  const first = parts(left),
    second = parts(right);
  const scale = Math.max(first.scale, second.scale);
  return {
    left: first.units * 10n ** BigInt(scale - first.scale),
    right: second.units * 10n ** BigInt(scale - second.scale),
    scale,
  };
}

export function add(left: string, right: string) {
  const pair = align(left, right);
  return format(pair.left + pair.right, pair.scale);
}
export function sub(left: string, right: string) {
  const pair = align(left, right);
  return format(pair.left - pair.right, pair.scale);
}
export function mul(left: string, right: string) {
  const first = parts(left),
    second = parts(right);
  return format(first.units * second.units, first.scale + second.scale);
}
export function cmp(left: string, right: string) {
  const pair = align(left, right);
  return pair.left === pair.right ? 0 : pair.left < pair.right ? -1 : 1;
}
export const min = (left: string, right: string) =>
  cmp(left, right) < 0 ? left : right;
export const max = (left: string, right: string) =>
  cmp(left, right) > 0 ? left : right;
export const sum = (values: readonly string[]) => values.reduce(add, "0");
