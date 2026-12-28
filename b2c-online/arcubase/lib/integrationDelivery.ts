import { signWebhookPayload, validateCallbackUrl } from "@arcubase-packages/webhook-sender"

export function callbacks(value?: string) {
  return (value ?? "")
    .split(",")
    .map((url) => url.trim())
    .filter((url) => {
      const result = validateCallbackUrl(url)
      return result.ok && result.url === url && !url.includes("?")
    })
}

export async function sendWebhook(
  job: { url: string; signingSecret: string; payloadJson: string; eventId: string },
  approved?: string,
  send = fetch,
) {
  if (!callbacks(approved).includes(job.url))
    return { errorClass: "invalid_target" as const, retryable: false }
  const { headers } = await signWebhookPayload({
    secret: job.signingSecret,
    eventId: job.eventId,
    timestamp: Math.floor(Date.now() / 1000),
    body: job.payloadJson,
  })
  try {
    const response = await send(job.url, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: job.payloadJson,
      // Arcubase Action fetch disables redirects in the host HTTP client.
    })
    return { statusCode: response.status }
  } catch {
    return { errorClass: "network" as const }
  }
}
