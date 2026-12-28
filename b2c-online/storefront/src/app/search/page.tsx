import { Browse } from "../../main"

export const metadata = { robots: { index: false, follow: true } }

export default function Search() {
  return <Browse search />
}
