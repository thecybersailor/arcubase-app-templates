import type { translator } from "./index";

type Translate = ReturnType<typeof translator>;

// These strings are assembled by the MES backend. Keep the dynamic fields intact.
export function errorMessage(tr: Translate, message: string) {
  const translated = tr(message);
  if (translated !== message) return translated;
  for (const prefix of ["请填写有效的 ", "无效数字 ", "请填写", "请重新选择"]) {
    if (message.startsWith(prefix))
      return tr(prefix) + message.slice(prefix.length);
  }
  for (const suffix of [" 可用库存不足", " 应为数字", " 应为日期时间"]) {
    if (message.endsWith(suffix))
      return message.slice(0, -suffix.length) + tr(suffix);
  }
  return message;
}

export function inboxTitle(tr: Translate, title: string) {
  for (const suffix of [
    " 审批通过",
    " 审批驳回",
    " 工单下发",
    " 已分配给你",
    " 待接单",
    " 报工待审批",
  ]) {
    if (title.endsWith(suffix))
      return title.slice(0, -suffix.length) + tr(suffix);
  }
  for (const separator of [" 暂停：", " 已低于安全库存，剩余 "]) {
    const index = title.indexOf(separator);
    if (index >= 0)
      return (
        title.slice(0, index) +
        tr(separator) +
        title.slice(index + separator.length)
      );
  }
  return title;
}
