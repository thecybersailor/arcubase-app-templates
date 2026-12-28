import type { FunctionArgs, FunctionResult } from "arcubase/server"
import type { api } from "../arcubase/_generated/api.js"

const collections = ["Coffee & Tea", "Tableware", "Drinkware", "New Arrivals"]
const palette = {
  Sandstone: ["砂岩", "#d4c3b4"],
  Chestnut: ["栗棕", "#5f453c"],
  Black: ["墨黑", "#282935"],
  Ivory: ["象牙白", "#e6e1d7"],
  Cream: ["米黄", "#ded0ab"],
  Smoke: ["烟灰", "#565c53"],
  Amber: ["琥珀", "#b86614"],
  Clear: ["透明", "#eeeeee"],
  Moss: ["苔绿", "#78876e"],
  Navy: ["深蓝", "#40526b"],
  Coral: ["珊瑚", "#cd8678"],
  Burgundy: ["酒红", "#582724"],
} as const

type Color = keyof typeof palette
type Item = {
  id: number
  collection: number
  title: string
  zh: string
  size: string
  price: number
  colors: [Color, number][]
  description: string
  descriptionZh: string
}
const catalog: Item[] = [
  {
    id: 36,
    collection: 1,
    title: "CLK-151 Ceramic Teapot",
    zh: "CLK-151 陶瓷茶壶",
    size: "500 ml",
    price: 468,
    colors: [
      ["Ivory", 0],
      ["Cream", 1],
      ["Black", 3],
    ],
    description:
      "The unglazed clay base meets a smooth glaze. A wide opening makes it easy to add loose leaves and rinse the pot.",
    descriptionZh: "壶底保留粗粝的陶土质感，与温润釉面相接。宽阔的壶口方便放入整叶茶，也便于清洗。",
  },
  {
    id: 28,
    collection: 1,
    title: "LUX Glass Mug",
    zh: "LUX 玻璃马克杯",
    size: "360 ml",
    price: 189,
    colors: [
      ["Smoke", 2],
      ["Amber", 4],
      ["Clear", 0],
    ],
    description:
      "Light shines through the glass and thick base to reveal layers of espresso and milk. A square handle leaves room for a comfortable grip.",
    descriptionZh: "透光杯壁与厚实的杯底，映出咖啡和牛奶分层的色泽。方形把手让握持更加轻松。",
  },
  {
    id: 53,
    collection: 1,
    title: "MUI Ceramic Cup and Saucer",
    zh: "MUI 陶瓷杯碟组",
    size: "300 ml",
    price: 238,
    colors: [
      ["Sandstone", 0],
      ["Chestnut", 1],
    ],
    description: "A wide cup rests on a matching saucer with room for a teaspoon and a biscuit.",
    descriptionZh: "宽口杯搭配同色小碟，留出放茶匙和一块饼干的位置。",
  },
  {
    id: 128,
    collection: 3,
    title: "PLAY Insulated Straw Tumbler",
    zh: "PLAY 吸管保温杯",
    size: "480 ml",
    price: 268,
    colors: [
      ["Moss", 2],
      ["Coral", 1],
      ["Ivory", 0],
      ["Navy", 3],
    ],
    description: "Carry the tumbler by its loop and flip up the straw for an easy sip on a walk.",
    descriptionZh: "圆环提手方便携带，翻盖吸管让散步时也能轻松补水。",
  },
  {
    id: 50,
    collection: 2,
    title: "MUI Deep Bowl",
    zh: "MUI 深碗",
    size: "180 mm",
    price: 198,
    colors: [
      ["Sandstone", 0],
      ["Chestnut", 1],
    ],
    description:
      "Soft curves sweep from the base to the rim, with plenty of room for noodles, salads or grains.",
    descriptionZh: "柔和的弧度从碗底延伸到碗沿，适合盛放汤面、沙拉与谷物。",
  },
  {
    id: 52,
    collection: 1,
    title: "MUI Ceramic Mug",
    zh: "MUI 陶瓷马克杯",
    size: "260 ml",
    price: 138,
    colors: [
      ["Chestnut", 1],
      ["Sandstone", 0],
    ],
    description:
      "A fine matte finish and curved handle make this a comfortable choice for the first coffee of the day.",
    descriptionZh: "细腻的哑光表面，搭配贴合手指的把手，适合每天的第一杯咖啡。",
  },
  {
    id: 114,
    collection: 3,
    title: "WATER Insulated Travel Tumbler",
    zh: "WATER 随行保温杯",
    size: "550 ml",
    price: 298,
    colors: [
      ["Ivory", 0],
      ["Burgundy", 1],
      ["Moss", 2],
      ["Navy", 3],
    ],
    description:
      "A slim profile and built-in handle make this tumbler easy to carry on a commute or day trip.",
    descriptionZh: "纤细瓶身与一体式提手，适合通勤或短途出行。",
  },
  {
    id: 67,
    collection: 2,
    title: "MUI Dinner Plate",
    zh: "MUI 主餐盘",
    size: "265 mm",
    price: 248,
    colors: [
      ["Sandstone", 0],
      ["Chestnut", 1],
    ],
    description:
      "A flat center and slightly raised rim leave space to arrange pasta and roasted vegetables.",
    descriptionZh: "平坦的盘面配上略高的边缘，为意面与烤蔬菜留出摆盘空间。",
  },
  {
    id: 119,
    collection: 1,
    title: "CAST Glass Teapot with Strainer",
    zh: "CAST 玻璃滤茶壶",
    size: "450 ml",
    price: 208,
    colors: [["Clear", 0]],
    description:
      "Watch tea leaves unfurl through the clear glass. A strainer in the lid catches the leaves as you pour.",
    descriptionZh: "透明壶身可以观察茶叶舒展，壶盖内的滤网让倒茶更从容。",
  },
  {
    id: 55,
    collection: 2,
    title: "MUI Ceramic Storage Jar",
    zh: "MUI 陶瓷储物罐",
    size: "180 ml",
    price: 168,
    colors: [
      ["Sandstone", 0],
      ["Chestnut", 1],
    ],
    description:
      "Store tea leaves or spices in this small lidded jar that pairs with the rest of the MUI tableware.",
    descriptionZh: "带盖的小罐适合收纳茶叶与调味料，和同系列餐具自然相配。",
  },
  {
    id: 70,
    collection: 3,
    title: "TRAIL Lightweight Water Bottle",
    zh: "TRAIL 轻量水瓶",
    size: "600 ml",
    price: 158,
    colors: [
      ["Amber", 1],
      ["Moss", 2],
      ["Navy", 3],
      ["Clear", 0],
    ],
    description:
      "The translucent bottle shows how much water remains. Use the loop to clip it to a backpack.",
    descriptionZh: "半透明瓶身能随时查看余量，提环可轻松挂在背包上。",
  },
  {
    id: 64,
    collection: 2,
    title: "MUI Dessert Plate",
    zh: "MUI 点心盘",
    size: "200 mm",
    price: 158,
    colors: [
      ["Chestnut", 1],
      ["Sandstone", 0],
    ],
    description:
      "A light, shallow plate for toast, afternoon pastries or a serving of fresh fruit.",
    descriptionZh: "轻盈的浅盘适合早餐吐司、下午茶点和一人份水果。",
  },
  {
    id: 116,
    collection: 1,
    title: "UNITEA Glass Cup and Saucer",
    zh: "UNITEA 玻璃杯碟组",
    size: "230 ml",
    price: 108,
    colors: [["Clear", 0]],
    description: "Clear glass and a rounded profile reveal the color of each infusion.",
    descriptionZh: "通透的玻璃与圆润的轮廓，能清晰欣赏每一泡茶的颜色。",
  },
  {
    id: 69,
    collection: 3,
    title: "TRAIL Large Water Bottle",
    zh: "TRAIL 大容量水瓶",
    size: "900 ml",
    price: 198,
    colors: [
      ["Navy", 3],
      ["Clear", 0],
      ["Amber", 1],
      ["Moss", 2],
    ],
    description: "A generous capacity for long hikes and a narrow mouth for drinking on the move.",
    descriptionZh: "充足的容量适合长距离徒步，窄口瓶身方便随时饮用。",
  },
  {
    id: 54,
    collection: 2,
    title: "MUI Creamer",
    zh: "MUI 奶盅",
    size: "130 ml",
    price: 118,
    colors: [
      ["Sandstone", 0],
      ["Chestnut", 1],
    ],
    description:
      "A pointed spout gives you control as you pour milk or syrup from this small ceramic pitcher.",
    descriptionZh: "小巧的陶瓷奶盅，尖嘴便于控制牛奶或糖浆的用量。",
  },
  {
    id: 31,
    collection: 1,
    title: "LUX Tall Glass",
    zh: "LUX 玻璃高杯",
    size: "400 ml",
    price: 168,
    colors: [
      ["Amber", 5],
      ["Smoke", 2],
      ["Clear", 0],
    ],
    description:
      "A slender glass with room for bubbles, ice and fruit. Ideal for iced tea and cold brew.",
    descriptionZh: "修长杯身给气泡、冰块和水果留出空间，适合冰茶与冷萃。",
  },
]

type Admin = typeof api.admin & Pick<typeof api.benefits, "configure" | "publish">
type Operation =
  | "snapshot"
  | "createLocation"
  | "saveProduct"
  | "createCollection"
  | "configure"
  | "publish"
type Manager = <K extends Operation>(
  name: K,
  args: FunctionArgs<Admin[K]>,
) => Promise<FunctionResult<Admin[K]>>

export async function importHibi(manager: Manager) {
  const before = await manager("snapshot", {})
  const shop = before.shops[0]
  if (
    before.role !== "manager" ||
    shop?.currency !== "CNY" ||
    shop.name !== "hibi" ||
    [before.products, before.locations, before.collections, before.discounts, before.orders].some(
      (rows) => rows.length,
    )
  ) {
    throw Error("An empty hibi store in CNY and a manager account are required.")
  }
  const locationId = await manager("createLocation", { name: "Portland Studio", code: "PDX" })
  const second = await manager("createLocation", { name: "Seattle Warehouse", code: "SEA" })
  const items = []
  for (const [i, p] of catalog.entries()) {
    const option = "Color"
    const media = p.colors.map(([value, index]) => ({
      option,
      value,
      kind: "image" as const,
      url: "/hibi/" + p.id + "-" + index + ".webp",
      alt: p.title + " · " + value,
    }))
    const result = await manager("saveProduct", {
      title: p.title,
      handle: "hibi-" + p.id,
      description: p.description,
      status: "active",
      collectionIds: [],
      options: [{ name: option, values: media.map((m) => m.value) }],
      details: {
        brand: "hibi",
        subtitle: p.size,
        media,
        swatches: media.map(({ value }) => ({ option, value, color: palette[value][1] })),
        translations: [
          {
            locale: "zh-CN",
            title: p.zh,
            description: p.descriptionZh,
            subtitle: p.size,
            options: [
              { source: option, text: "颜色" },
              ...media.map(({ value }) => ({ option, source: value, text: palette[value][0] })),
            ],
          },
        ],
      },
      variants: media.map(({ value, url }) => ({
        sku: "HIBI-" + p.id + "-" + value.toUpperCase(),
        priceMinor: BigInt(p.price) * 100n,
        imageUrl: url,
        active: true,
        selectedOptions: [{ name: option, value }],
        stock: [
          { locationId, onHand: BigInt([24, 9, 42, 18, 3, 85][i] ?? 24) },
          { locationId: second, onHand: BigInt(i * 2) },
        ],
      })),
    })
    items.push(result)
  }
  for (const [index, title] of collections.entries()) {
    const productIds = items
      .filter((_, i) => (index === 3 ? i < 8 : catalog[i].collection === index + 1))
      .map((item) => item.productId)
    await manager("createCollection", { title, productIds })
  }
  await manager("configure", {
    standardMinor:1200n, freeFromMinor:39900n, expressMinor:2500n,
    earnPerUnit:1n, pointsPerUnit:100n, capPercent:20n,
    tiers:[{name:"hibi",fromMinor:0n},{name:"Silver",fromMinor:100000n},{name:"Gold",fromMinor:300000n}]
  })
  await manager("publish", {
    audience:"first", name:"Welcome", minimumMinor:0n,
    code: "HIBI10",
    rule: { kind: "percentage", basisPoints: 1000n },
  })
  for(const [code,name,amountMinor,minimumMinor] of [
    ["DAILY20","Daily essentials",2000n,15000n],
    ["TABLE50","Table refresh",5000n,39900n],
    ["MEMBER80","Member special",8000n,69900n]
  ] as const) await manager("publish",{code,name,audience:"claim",minimumMinor,rule:{kind:"fixed",amountMinor}})
  return items
}

export function hibiModule(name:string) {
  return name==="configure"||name==="publish"?"benefits":"admin"
}
