import { useCallback, useRef } from "react"
import type { FunctionReference } from "arcubase/server"
import { api } from "../arcubase/_generated/api"
import type { Session } from "./ui"

const queries: Record<string, FunctionReference<"query">> = {
  "benefits.settings": api.benefits.settings,
  "orders.aftercare": api.orders.aftercare,
  "care.manage": api.care.manage,
  "care.invoiceFile": api.care.invoiceFile,
  "experience.banners": api.experience.banners,
}
const mutations: Record<string, FunctionReference<"mutation">> = {
  "benefits.configure": api.benefits.configure,
  "benefits.publish": api.benefits.publish,
  "benefits.issue": api.benefits.issue,
  "care.replyReview": api.care.replyReview,
  "care.decideInvoice": api.care.decideInvoice,
  "care.issueInvoice": api.care.issueInvoice,
  "orders.configureReceipt": api.orders.configureReceipt,
  "orders.decideClaim": api.orders.decideClaim,
  "experience.saveBanner": api.experience.saveBanner,
  "experience.removeBanner": api.experience.removeBanner,
}
export function useCommerceCall(session: Session) {
  const current = useRef(session)
  current.current = session
  return useCallback((method: string, args: Record<string, unknown>) => {
    const name = method.replace(":", ".")
    if (Object.hasOwn(queries, name)) return current.current.query(queries[name], args)
    if (Object.hasOwn(mutations, name)) return current.current.run(mutations[name], args)
    throw Error("Unknown store operation")
  }, [])
}
