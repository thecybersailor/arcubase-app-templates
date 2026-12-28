import { App } from "../main"
import { catalog, isChinese } from "../server"
export const dynamic = "force-dynamic"
export async function generateMetadata() {
  return { title: (await catalog()).shop.name }
}
export default async function Layout({ children }: { children: React.ReactNode }) {
  const [zh, initial] = await Promise.all([isChinese(), catalog()])
  return (
    <html lang={zh ? "zh-CN" : "en"}>
      <body>
        <App initial={initial} locale={zh}>
          {children}
        </App>
      </body>
    </html>
  )
}
