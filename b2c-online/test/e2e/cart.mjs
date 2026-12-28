import assert from "node:assert/strict"
import { after, test } from "node:test"
import { createServer as httpServer } from "node:http"
import { createServer } from "vite"
import { chromium } from "playwright"

// Run the storefront drawer and checkout against deterministic cart responses.
const stubs = {
  "next/navigation":
    "export const useRouter=()=>({}),usePathname=()=>location.pathname,useSearchParams=()=>new URLSearchParams()",
  "./Catalog":
    "export const CatalogPage=()=>null,ProductPage=()=>null,collectionLabel=t=>t,SearchPage=({store})=>store.catalog.shop.name",
  "@arcubase-packages/auth-service-ts":
    "export const createServiceClient=()=>({getSession:()=>({user:{id:'buyer'}}),subscribe:()=>{}})",
  "@arcubase-packages/auth-react": "export const AuthConfig=()=>null,enUS={},zhCN={}",
}
const server = await createServer({
  configFile: false,
  cacheDir: "node_modules/.vite-cart",
  server: { middlewareMode: true, watch: null, hmr: false },
  esbuild: { jsx: "automatic" },
  optimizeDeps: {
    noDiscovery: true,
    include: [
      "react",
      "react-dom/client",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "lucide-react",
      "radix-ui",
      "cmdk",
      "arcubase/browser",
      "arcubase/server",
    ],
  },
  plugins: [
    {
      name: "cart-test",
      enforce: "pre",
      resolveId(id) {
        if (Object.hasOwn(stubs, id)) return "\0" + id
      },
      load(id) {
        return stubs[id.slice(1)]
      },
      configureServer(s) {
        s.middlewares.use((request, response, next) => {
          if (!/^\/(checkout|search)/.test(request.url)) return next()
          response.setHeader("Content-Type", "text/html")
          response.end(
            '<script>window.process={env:{NEXT_PUBLIC_AUTH_ISSUER:"test",NEXT_PUBLIC_AUTH_CLIENT_ID:"test"}}</script><div id="root"></div><script type="module" src="/cart-test.js"></script>',
          )
        })
      },
    },
  ],
})
const browser = await chromium.launch({ channel: "chrome" })
after(async () => {
  await browser.close()
  await server.close()
})
stubs["/cart-test.js"] = `
import { createElement } from "react"
import { createRoot } from "react-dom/client"
import { getFunctionName } from "arcubase/server"
import { App, Browse } from "/storefront/src/main.tsx"
import { client } from "/storefront/src/session.ts"
const mode = location.search.slice(1)
const prefix = "store:" + location.origin + ":cart:"
if (sessionStorage.seeded !== mode && mode !== "converted") {
  sessionStorage.clear()
  localStorage.clear()
  localStorage.setItem(prefix + "user:buyer", JSON.stringify({ cartId: "a" }))
  if (mode.startsWith("claim")) localStorage.setItem(prefix + "guest", JSON.stringify({cartId:"b",guestToken:"secret"}))
  sessionStorage.seeded = mode
}
const products = ["a","b"].map(_id=>({_id,title:"Mug "+_id,handle:_id,imageUrls:[],description:""}))
const variants = products.map(({_id})=>({_id,productId:_id,selectedOptions:[],priceMinor:1000n,available:2n,stocks:[],personalPrices:[]}))
const catalog = { shop:{name:"Store",currency:"USD",shippingMinor:0n},products,variants,locations:[],collections:[] }
const line = id => ({_id:id,variantId:id,quantity:1n})
const bags = {a:{lines:[line("a")]},b:{lines:[line("b")]}}
if (mode === "mixed") {
  variants[1].rules={markets:[{country:"CA",priceMinor:1400n,currency:"CAD"}]}
  bags.a.lines.push({...line("b"),selection:{country:"CA"}})
}
if(mode === "personal"){
  catalog.locations=[{_id:"a",name:"Shop A"}]
  variants[0].stocks=[{locationId:"a",available:2n}]
  variants[0].personalPrices=[{locationId:"a",priceMinor:700n}]
  bags.a.lines[0].selection={locationId:"a"}
}
if (mode === "removed") variants.shift()
if (mode === "stock" || mode === "limit" || mode === "minimum") bags.a.lines[0].quantity=5n
if (mode === "limit") Object.assign(variants[0], {available:10n,rules:{increment:2n,maximum:4n}})
if (mode === "minimum") variants[0].rules={minimum:3n}
if (mode === "converted") bags.b.orderId="order"
if (mode === "claim-converted") bags.a.orderId="order"
if (mode === "route") bags.a.lines[0].selection={service:"Expired"}

client.query = async (ref,{cartId})=>{
  const name=getFunctionName(ref).split(":").pop()
  if(name==="catalog") return catalog
  if(name==="account") return {addresses:[]}
  if(name==="profile") return {}
  const bag=bags[cartId]
  if(name==="getCart") return bag
  if(name==="quote"){
    if(mode==="conflict") throw Error("Insufficient inventory")
    if(bag.discountCode==="FREE") throw Error("Expected a positive order total")
    if(bag.discountCode==="FIXED") throw Error("Discount currency mismatch")
    const itemsMinor=bag.lines[0].quantity*1000n
    return {itemsMinor,currency:"USD",totalMinor:itemsMinor,shippingMinor:0n,items:[{key:cartId,kind:"merchandise",unitPriceMinor:1000n}]}
  }
  throw Error(name)
}
client.mutation=async (ref,{cartId,quantity,discountCode,selection})=>{
  if(quantity!==undefined) {
    const row=bags[cartId].lines[0]
    row.quantity=quantity
    row.selection=selection ?? row.selection
  }
  else if(discountCode!==undefined) bags[cartId].discountCode=discountCode
  else if(!sessionStorage.attempted) { sessionStorage.attempted="yes"; throw Error("Disconnected") }
  return cartId
}
createRoot(document.getElementById("root")).render(createElement(App,{initial:catalog,locale:false}, createElement(Browse,{search:true})))
`
const http = httpServer(server.middlewares)
await new Promise((resolve) => http.listen(0, "0.0.0.0", resolve))
after(() => http.close())
const url = "http://127.0.0.1:" + http.address().port + "/checkout?"
const page = await browser.newPage()
page.setDefaultTimeout(10000)
const errors = []
page.on("pageerror", (e) => errors.push(e.message))
after(() => assert.deepEqual(errors, []))
const click = (name) => page.getByRole("button", { name, exact: true }).click()
const open = async (mode) => {
  await page.goto(url + mode)
  if (mode.startsWith("claim")) await click("Retry")
  await page.locator(".checkout").waitFor()
}
test("mixed currencies and unavailable items have no false subtotal", async () => {
  for (const mode of ["mixed", "removed", "route"]) {
    await open(mode)
    const amounts = await page.locator("#summary-items li > span").allTextContents()
    if (mode === "mixed") {
      assert.match(amounts[0], /USD.*10/)
      assert.match(amounts[1], /CAD.*14/)
    } else assert.equal(amounts[0], "—")
    assert.equal(await page.getByText("Subtotal", { exact: true }).count(), 0)
    await click("Shopping bag")
    assert.equal(await page.locator(".bag-total b").count(), 0)
    assert.equal(await page.locator(".bag-total button").isDisabled(), true)
  }
})
test("decrease jumps to a legal quantity and blocks impossible changes", async () => {
  for (const [mode, count] of [
    ["stock", 2],
    ["limit", 3],
    ["minimum", 0],
  ]) {
    await open(mode)
    await click("Shopping bag")
    if (count) {
      await click("Decrease")
      await page.getByText("Shopping bag (" + count + ")").waitFor()
    } else {
      assert.equal(await page.getByRole("button", { name: "Decrease" }).isDisabled(), true)
      assert.match(await page.locator(".bag-row [role=alert]").innerText(), /remove/i)
    }
  }
})
test("failed discounts can be removed and inventory conflicts identify the bag", async () => {
  await open("discount")
  for (const [code, reason] of [
    ["FREE", /above zero/],
    ["FIXED", /currency/],
  ]) {
    await page.fill("[name=discountCode]", code)
    await click("Apply")
    await page.locator(".checkout-form [role=alert]").waitFor()
    assert.match(await page.locator(".checkout-form [role=alert]").innerText(), reason)
    await click("Remove discount")
    await page.locator(".checkout-submit:enabled").waitFor()
  }
  await open("conflict")
  await page.locator(".checkout-form [role=alert]").waitFor()
  assert.match(await page.locator(".checkout-form [role=alert]").innerText(), /stock/i)
})
test("claim retry preserves both bags across reloads and skips converted bags", async () => {
  await open("claim")
  await page.getByText("Mug b").waitFor()
  await click("Shopping bag")
  const bags = page.getByRole("combobox", { name: "Saved bags" })
  await bags.click()
  assert.equal(await page.getByRole("option").count(), 2)
  await page.getByRole("option").nth(0).click()
  await page.locator(".bag-row").getByText("Mug a").waitFor()
  await page.reload()
  await page.getByText("Mug a").waitFor()
  await click("Shopping bag")
  await bags.click()
  assert.equal(await page.getByRole("option").count(), 2)
  await page.getByRole("option").nth(1).click()
  await page.locator(".bag-row").getByText("Mug b").waitFor()
  await page.goto(url + "converted")
  await page.getByText("Mug a").waitFor()
  await click("Shopping bag")
  assert.equal(await bags.count(), 0)
})

test("clearing a location persists the regular price", async () => {
  await open("personal")
  await click("Shopping bag")
  await page.locator(".bag-total b").getByText("$7").waitFor()
  await click("Change delivery")
  await page.getByRole("combobox", { name: /^Location/ }).click()
  await page.getByRole("option", {name:"Any location"}).click()
  await click("Save delivery")
  await page.locator(".bag-total b").getByText("$10").waitFor()
  await click("Close")
  await page.locator(".checkout-submit:enabled").waitFor()
  await click("Shopping bag")
  await page.locator(".bag-total b").getByText("$10").waitFor()
})
test("public search page has the storefront context", async () => {
  await page.goto(new URL("/search", url).href)
  await page.locator("main").getByText("Store").waitFor()
})

test("claim excludes a previously converted member bag", async () => {
  await open("claim-converted")
  await page.getByText("Mug b").waitFor()
  await click("Shopping bag")
  assert.equal(await page.getByLabel("Saved bags").count(), 0)
})
