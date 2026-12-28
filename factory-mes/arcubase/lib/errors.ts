export const unavailable = "记录不可用或无权访问";

export class Refusal extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

export function check(
  condition: unknown,
  message = unavailable,
  code = message === unavailable ? "UNAVAILABLE" : "INVALID",
): asserts condition {
  if (!condition) throw new Refusal(message, code);
}

export function version(doc: { version: number }, expectedVersion: number) {
  check(
    Number.isSafeInteger(expectedVersion) && doc.version === expectedVersion,
    "记录已更新，请重新核对后提交",
    "CONFLICT",
  );
}
