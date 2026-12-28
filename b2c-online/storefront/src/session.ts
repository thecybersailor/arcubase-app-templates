import { createServiceClient } from "@arcubase-packages/auth-service-ts"
import { ArcubaseHttpClient } from "arcubase/browser"
import { api } from "../../arcubase/_generated/api"
import type { Id } from "../../arcubase/_generated/dataModel"
import { randomKey, type Cart } from "./store"

const issuer = process.env.NEXT_PUBLIC_AUTH_ISSUER
const clientId = process.env.NEXT_PUBLIC_AUTH_CLIENT_ID
const endpoint =
  process.env.NEXT_PUBLIC_ARCUBASE_URL ||
  (typeof window === "undefined" ? "http://localhost" : location.origin)
export const auth =
  typeof window !== "undefined" && issuer && clientId && window.isSecureContext
    ? createServiceClient({ issuer, clientId })
    : null
export const sf = api.storefront
export const client = new ArcubaseHttpClient(endpoint, {
  fetch: async (input, init) => {
    const session = auth?.getSession()
    if (!session || !auth) return fetch(input, init)
    const token = await auth.fetchToken({ forceRefreshToken: false })
    if (!token || session.user.id !== auth.getSession()?.user.id) throw Error("Session changed")
    const headers = new Headers(init?.headers)
    headers.set("Authorization", "Bearer " + token)
    return fetch(input, { ...init, headers, redirect: "error" })
  },
})
const prefix = "store:" + endpoint + ":"
export const guestOrders = () =>
  JSON.parse(localStorage.getItem(prefix + "orders") || "{}") as Record<string, string>
const directKey = (user?: string) => prefix + "purchase:" + (user ? "user:" + user : "guest")
export async function startPurchase(user?: string) {
  const guestToken = user ? undefined : randomKey()
  const cartId = await client.mutation(sf.createCart, { guestToken })
  const cart = { cartId, guestToken }
  sessionStorage.setItem(directKey(user), JSON.stringify(cart))
  return cart
}
const cartKey = (user?: string) => prefix + "cart:" + (user ? "user:" + user : "guest")
function remember(cart: Cart, id: Id<"orders">, user?: string) {
  if (cart.guestToken)
    localStorage.setItem(prefix + "orders", JSON.stringify({ ...guestOrders(), [id]: cart.guestToken }))
  const direct = sessionStorage.getItem(directKey(user))
  if (direct && JSON.parse(direct).cartId === cart.cartId) {
    sessionStorage.removeItem(directKey(user))
    return
  }
  const saved = readCart(user)
  if (!saved) return
  const ids = saved.ids.filter((id) => id !== cart.cartId)
  if (!ids.length) localStorage.removeItem(cartKey(user))
  else if (user) selectCart(user, saved.cart.cartId === cart.cartId ? ids[0] : saved.cart.cartId, ids)
}
function readCart(user?: string) {
  const entry: (Cart & { ids?: Cart["cartId"][] }) | null = JSON.parse(
    localStorage.getItem(cartKey(user)) || "null",
  )
  if (!entry) return null
  const { ids, ...cart } = entry
  return { cart, ids: ids ?? [cart.cartId] }
}
export function selectCart(user: string, cartId: Cart["cartId"], ids = readCart(user)?.ids ?? []) {
  if (ids.includes(cartId)) localStorage.setItem(cartKey(user), JSON.stringify({ cartId, ids }))
}
export async function createCart(user?: string) {
  const guestToken = user ? undefined : randomKey()
  const cartId = await client.mutation(sf.createCart, { guestToken })
  const cart = { cartId, guestToken }
  localStorage.setItem(cartKey(user), JSON.stringify(cart))
  return cart
}
export function complete(cart: Cart, id: Id<"orders">, user?: string) {
  remember(cart, id, user)
  return "/orders/" + encodeURIComponent(id)
}
export async function loadShop(direct = false) {
  const session = auth?.getSession()
  const profile = session ? await client.query(sf.profile, {}) : null
  const user = profile ? session?.user.id : undefined
  const [catalog, account] = await Promise.all([
    client.query(sf.catalog, {}),
    user ? client.query(sf.account, {}) : null,
  ])
  if (direct) {
    const anonymous = sessionStorage.getItem(directKey())
    if (user && anonymous) {
      const guest: Cart = JSON.parse(anonymous)
      const saved = await client.query(sf.getCart, guest)
      if (saved.orderId) remember(guest, saved.orderId)
      else if (guest.guestToken) {
        const cartId = await client.mutation(sf.claimCart, {
          cartId: guest.cartId,
          guestToken: guest.guestToken,
        })
        sessionStorage.setItem(directKey(user), JSON.stringify({ cartId }))
        sessionStorage.removeItem(directKey())
      }
    }
    const raw = sessionStorage.getItem(directKey(user))
    if (raw) {
      const cart: Cart = JSON.parse(raw)
      const data = await client.query(sf.getCart, cart)
      if (!data.orderId)
        return {
          user,
          catalog,
          account,
          cart,
          ids: [],
          lines: data.lines,
          discountCode: data.discountCode ?? "",
        }
      remember(cart, data.orderId, user)
    }
    return { user, catalog, account, cart: null, ids: [], lines: [], discountCode: "" }
  }
  const guest = readCart()?.cart
  if (user && guest?.guestToken) {
    const data = await client.query(sf.getCart, guest)
    if (data.orderId) remember(guest, data.orderId)
    else if (data.lines.length) {
      const member = readCart(user)?.cart
      if (member) {
        const existing = await client.query(sf.getCart, member)
        if (existing.orderId) remember(member, existing.orderId, user)
      }
      const cartId = await client.mutation(sf.claimCart, {
        cartId: guest.cartId,
        guestToken: guest.guestToken,
      })
      const ids = readCart(user)?.ids ?? []
      if (!ids.includes(cartId)) selectCart(user, cartId, [...ids, cartId])
      if (readCart()?.cart.cartId === guest.cartId) localStorage.removeItem(cartKey())
    }
  }
  let saved = readCart(user)
  while (saved) {
    const { cart, ids } = saved
    const data = await client.query(sf.getCart, cart)
    if (!data.orderId)
      return { user, catalog, account, cart, ids, lines: data.lines, discountCode: data.discountCode ?? "" }
    remember(cart, data.orderId, user)
    saved = readCart(user)
  }
  return { user, catalog, account, cart: null, ids: [], lines: [], discountCode: "" }
}
