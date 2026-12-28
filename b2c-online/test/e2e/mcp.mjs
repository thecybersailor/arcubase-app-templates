import assert from "node:assert/strict"
import { randomBytes, createHash, randomUUID } from "node:crypto"
import { once } from "node:events"
import { createServer } from "node:http"
import { chromium } from "playwright"
const protocolVersion = "2025-11-25"
const nonce = () => randomBytes(32).toString("base64url")
async function rpc(backend, token, method, params = {}, status = 200) {
  const id = method.startsWith("notifications/") ? undefined : randomUUID()
  const r = await fetch(backend + "/mcp", {
    method: "POST",
    redirect: "error",
    headers: {
      ...(token ? { authorization: "Bearer " + token } : {}),
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": protocolVersion,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  })
  assert.equal(r.status, status, method)
  if (status !== 200) return r.headers
  const response = await r.json()
  assert.equal(response.id, id)
  assert.ok(!response.error, JSON.stringify(response.error))
  return response.result
}
export async function verifyMerchantMcp({ backend, origin, password, identity, shipment }) {
  const server = createServer((req, res) => res.end("OK")).listen(0, "0.0.0.0")
  await once(server, "listening")
  const redirect_uri = "http://127.0.0.1:" + server.address().port + "/complete"
  const browser = await chromium.launch({ channel: "chrome" })
  const client_name = "Merchant test client"
  async function connect(user, deny = false) {
    const page = await browser.newPage({
      locale: user === "merchant" ? "zh-CN" : "en-US",
      deviceScaleFactor: 2,
      viewport: { width: 1440, height: 900 },
    })
    page.setDefaultTimeout(10000)
    const metadata = await (await fetch(backend + "/.well-known/oauth-protected-resource/mcp")).json()
    assert.equal(metadata.resource, backend + "/mcp")
    const info = await (await fetch(backend + "/.well-known/oauth-authorization-server")).json()
    assert.equal(info.registration_endpoint, backend + "/oauth/register")
    assert.equal(info.authorization_endpoint, backend + "/oauth/authorize")
    assert.equal(info.token_endpoint, backend + "/oauth/token")
    const reg = await fetch(info.registration_endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_name,
        redirect_uris: [redirect_uri],
        token_endpoint_auth_method: "none",
      }),
    })
    assert.equal(reg.status, 201)
    const { client_id } = await reg.json()
    const state = nonce(),
      verifier = nonce()
    const common = { client_id, redirect_uri, resource: metadata.resource }
    await page.goto(
      info.authorization_endpoint +
        "?" +
        new URLSearchParams({
          ...common,
          state,
          response_type: "code",
          scope: "mcp",
          code_challenge_method: "S256",
          code_challenge: createHash("sha256").update(verifier).digest("base64url"),
        }),
    )
    assert.equal(new URL(page.url()).origin, origin)
    assert.equal(new URL(page.url()).pathname, "/mcp-connect")
    await page.locator("[autocomplete=username]").fill(user)
    await page.locator("[autocomplete=current-password]").fill(password)
    await page.locator("form button[type=submit]").click()
    if (user === "buyer") {
      await page.getByText(/Unable to open this store/).waitFor()
      assert.equal(await page.getByTestId("mcp-approve").count(), 0)
      console.log("Consumer blocked")
      return
    }
    await page.getByTestId("mcp-approve").waitFor()
    assert.equal(await page.locator(".ws-side,.ws-top").count(), 0)
    const text = await page.locator("body").innerText()
    assert(!text.includes(redirect_uri) && !text.includes("http") && text.includes(user))
    assert(text.includes(user === "merchant" ? "店铺管理员" : "Fulfillment staff"))
    if (deny) {
      await page.mouse.move(0, 0)
      await page.evaluate(() => document.fonts.ready)
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
        await page.waitForTimeout(380)
        assert.equal(await page.evaluate(() => document.body.scrollWidth), width)
      }
      const a = await page.getByTestId("mcp-approve").boundingBox(),
        d = await page.getByTestId("mcp-deny").boundingBox()
      assert(a.y === d.y && a.width === d.width && a.width > 145 && a.y + a.height < 844)
    }
    await page.getByTestId(deny ? "mcp-deny" : "mcp-approve").click()
    await page.waitForURL(redirect_uri + "?**")
    const params = new URL(page.url()).searchParams
    assert.equal(params.get("state"), state)
    if (deny) {
      assert.equal(params.get("error"), "access_denied")
      return
    }
    const resp = await fetch(info.token_endpoint, {
      method: "POST",
      body: new URLSearchParams({
        ...common,
        grant_type: "authorization_code",
        code: params.get("code"),
        code_verifier: verifier,
      }),
    })
    assert.equal(resp.status, 200)
    const { access_token: token } = await resp.json()
    const send = (...args) => rpc(backend, token, ...args)
    await send("initialize", {
      protocolVersion,
      capabilities: {},
      clientInfo: { name: client_name, version: "1" },
    })
    await send("notifications/initialized", {}, 202)
    const list = await send("tools/list")
    assert(list.tools.some((t) => t.name === "call_function"))
    async function call(path, args = {}, denied = false) {
      const result = await send("tools/call", { name: "call_function", arguments: { path, args } })
      assert.equal(!!result.isError, denied, path + " " + JSON.stringify(result.structuredContent.error))
      if (denied) assert.match(JSON.stringify(result.structuredContent.error), /Staff access denied/)
      return result.structuredContent.result
    }
    async function revoke() {
      await page.goto(origin + "/#MCP")
      const details = page.locator("main details")
      await details.locator("summary").click()
      await page.getByTestId("mcp-revoke").last().click()
      await page.getByTestId("mcp-revoke").last().waitFor({ state: "detached" })
      await send("tools/list", {}, 401)
    }
    return { page, call, revoke }
  }
  try {
    await connect("merchant", true)
    await connect("buyer")
    const manager = await connect("merchant")
    const stock = await connect("warehouse")
    const snap = await manager.call("admin:snapshot"),
      limited = await stock.call("admin:snapshot")
    assert.equal(snap.role, "manager")
    assert.equal(limited.role, "fulfillment")
    assert(snap.customers.length > 0 && limited.customers.length === 0 && limited.staffMembers.length === 0)
    assert.deepEqual(snap.orders[0].totalMinor, { $arcubase: ["int64", "5000"] })
    const code = randomUUID().slice(0, 6).toUpperCase(),
      name = "Central " + code
    await stock.call("admin:createLocation", { code, name }, true)
    await manager.call("admin:createLocation", { code, name })
    await manager.page.goto(origin + "/#Inventory")
    await manager.page.getByText(name, { exact: true }).first().waitFor({ state: "attached" })
    console.log("Write visible in store")
    const args = {
      ...shipment,
      lines: shipment.lines.map((line) => ({
        ...line,
        quantity: { $arcubase: ["int64", String(line.quantity)] },
      })),
    }
    const shipmentId = await stock.call("admin:ship", args)
    assert.equal(await stock.call("admin:ship", args), shipmentId)
    assert((await manager.call("admin:snapshot")).fulfillments.some((f) => f._id === shipmentId))
    const set = (role, active) => manager.call("admin:setStaff", { identity, role, active })
    try {
      await set("manager", true)
      assert.equal((await stock.call("admin:snapshot")).role, "manager")
      await set("fulfillment", true)
      assert.equal((await stock.call("admin:snapshot")).role, "fulfillment")
      await set("fulfillment", false)
      await stock.call("admin:snapshot", {}, true)
    } finally {
      await set("fulfillment", true)
    }
    console.log("Role change, downgrade and deactivation passed")
    await stock.revoke()
    await manager.revoke()
    console.log("Revocation passed")
  } finally {
    server.close()
    await browser.close()
  }
}
