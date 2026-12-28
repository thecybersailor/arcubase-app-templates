# 08 · ERP 独立包、技术选型与目录

## 独立应用与版本依据

[01 的应用边界](01-concept.md)只需要一个单公司 Arcubase 根应用和一个 React 网页。工程根为仓库的 `packages/app-templates/erp/`，下文相对路径均从该目录起算。[独立包清单](../../package.json)、[锁文件](../../package-lock.json)、[后端配置](../../arcubase/arcubase.config.ts)与[生成引用](../../arcubase/_generated/api.ts)均在该目录中。环境绑定与用户凭据不随模板分发。

参照 [CRM 清单](../../../crm/package.json)、[后端目录配置](../../../crm/arcubase.json)、[组合配置](../../../crm/arcubase/arcubase.config.ts)、[根表](../../../crm/arcubase/schema.ts)和 [Vite 配置](../../../crm/vite.config.ts)。采用私有 ES 模块包 `@arcubase-templates/erp`、npm 独立安装与自身 `package-lock.json`。所有依赖使用 npm 注册表语义化版本，不依赖仓库工作区、相对路径、本地压缩包或相邻模板的安装目录。首次实现用 npm install 生成锁文件，后续干净环境用 npm ci。不得复制 CRM 业务表、角色、标签、客户移交审批或首次访问自授管理权逻辑。

**版本核对。** 2026-12-28 读取 CRM 清单及其安装目录的 `arcubase/AGENTS.md`、`docs/what-to-use-when.md` 和 `docs/index.md`。CRM 声明 0.1.28，本机该目录实装 0.1.22，低于五个后端组件的对等依赖要求。以 [npm 的 arcubase 0.1.28 发布包](https://registry.npmjs.org/arcubase/-/arcubase-0.1.28.tgz)中的上述文件、README 和 docs 下 schema、database、functions、components、auth、auth-service、react、quickstart 为接口依据。逐个核对下表 Arcubase 包的本仓清单及 npm 同版元数据，五个后端包都要求 arcubase ^0.1.23。选 Node.js 24，满足该发布包的引擎要求。[独立包锁文件](../../package-lock.json)在 Node.js 24.22.3、npm 11.19.1 的干净目录中通过 `npm ci` 和 `npm ls --depth=0`。依据 [07 的请求摘要与重放规则](07-arcubase-actions.md)，[后端请求校验](../../arcubase/lib/idempotency.ts)使用 @noble/hashes 2.5.1。仅[独立登录的并发验证](../../test/e2e/recovery.mjs)直接使用开发依赖 axios 1.23.0，以匹配已登记的本机应用来源。

| npm 依赖与版本 | 安装位置、运行职责及依据 |
| --- | --- |
| `arcubase` 0.1.28 | 根应用函数注册、参数校验、React 客户端、命令行和类型生成，版本跟随 CRM 清单 |
| [@arcubase-packages/organization](../../../../components/organization/package.json) 0.1.3 | 实例 organization 用 members.by_identity 绑定应用身份，成员离职立即失去业务访问 |
| [@arcubase-packages/permissions](../../../../components/permissions/package.json) 0.1.3 | 实例 permissions 用 memberRoles.by_member、roles.by_key 和 rolePermissions.by_role_permission 提供岗位与权限范围，ERP 负责记录及字段检查 |
| [@arcubase-packages/workflow](../../../../components/workflow/package.json) 0.1.3 | 实例 purchaseWorkflow 管理采购流程定义、流程状态和 tasks.by_inbox 待办，根应用掌握订单金额和派单规则 |
| [@arcubase-packages/idempotency](../../../../components/idempotency/package.json) 0.2.2 | 实例 idempotency 用 by_scope_operation_key 保存同次提交回执，参数一致性由 07 的根函数判断 |
| [@arcubase-packages/auditlog](../../../../components/auditlog/package.json) 0.1.3 | 实例 auditlog 追加事件和关联目标，按 by_request、by_target 核查，不直接向浏览器开放 |
| [@arcubase-packages/auth-react](../../../../frontend-components/auth-react/package.json) 0.1.6、[@arcubase-packages/auth-service-ts](../../../../sdks/auth-service-ts/package.json) 0.1.5 | 前端登录与会话桥接，后者由网页直接创建客户端，显式列依赖。前者兼容 React 与 React DOM ^19.0.0、arcubase ^0.1.17 |

五个后端包按 `@arcubase-packages/包名/arcubase.config.js` 的默认导出，在 `arcubase/arcubase.config.ts` 通过 `defineApp`、`app.use` 分别挂载上表实例。实例名决定数据归属，不能靠改名迁移。按 [CRM 授权实现](../../../crm/arcubase/lib/authz.ts)与[工作流适配](../../../crm/arcubase/lib/transferWorkflow.ts)的边界，根应用持有业务表和授权职责，向组件传已核实的标识，不传访问令牌。工作流通过根应用处理器连接岗位检查，组件间不直读对方表。审批不复用 CRM 的直属上级规则。

**网页依赖。** 核对 [06](06-style-and-prototype.md) 指向的隔离构建清单、锁文件、components.json、main.tsx、src.css 和组件导入。采用原型已用的 React、React DOM 19.3.1，lucide-react 1.96.0、radix-ui 1.10.1、class-variance-authority 0.7.1、cn 0.4.0、tw-animate-css 1.5.0。沿用 CRM 的 Vite ^6.3.0、@vitejs/plugin-react ^4.5.0、TypeScript ~5.9.3。Tailwind CSS 与 @tailwindcss/vite 同取 4.3.5。类型开发依赖采用 @types/react ^19.3.4、@types/react-dom ^19.3.0、@types/node ^24.0.0。按 [React 根节点说明](https://react.dev/reference/react-dom/client/createRoot) 及 [shadcn/ui 的 Vite 指南](https://ui.shadcn.com/docs/installation/vite) 配置单根、React 插件、Tailwind 插件与 TypeScript、Vite 一致的 `@/* → src/*`。沿用官方 shadcn CLI 4.23.1 和 new-york 样式维护本地组件源码，不把第三方场景示例作为运行依赖。选用开发依赖 playwright 1.66.1 复核浏览器，prettier 3.5.3 做手写源码格式检查，自动化断言沿用 CRM 的 Node.js 测试运行器。

**设计工具。** [Arcubase 系统设计技能](../../../../skills/arcubase-system-design/SKILL.md)以[仓库版本 0.1.5](../../../../skills/arcubase-system-design/package.json)和本机安装副本核对设计顺序、权限及交付条件，仅需读参考资料、运行本地检测并写指定设计文档。06 的 shadcnuikit-aizhizao 仅用目录与候选源码读取权限。Context7 只读查询 React、shadcn/ui 官方资料，未匹配 Arcubase，后者查发布包原文。本机 Superpowers 的流程、计划编写与交付验证技能只用于组织设计和复核，各本机技能未单列可核实版本。以上工具不进入 ERP 包清单，不需业务账号、部署权限或生产凭据。

## 目录与依赖方向

以下按 [07 的业务操作](07-arcubase-actions.md)拆分。文件名并列表示同级文件。生成目录由 Arcubase 命令行维护，测试与模拟数据不进生产页面。

| 路径 | 职责与调用方向 |
| --- | --- |
| `package.json`、`package-lock.json`、`index.html`、`vite.config.ts`、`components.json`、`tsconfig.json`、`tsconfig.backend.json`、`.env.example` | 独立入口与锁定依赖，前端含 DOM 和 JSX，后端含 arcubase 与 test，两侧严格类型检查，环境示例只写变量名与用途 |
| `arcubase.json`、`arcubase/{schema,arcubase.config,auth.config}.ts` | sourceDir 明定为 arcubase，根表、实例挂载和身份信任各自独立 |
| `arcubase/_generated/{api,server,dataModel}.ts` | 公开、内部和组件引用，根函数注册与上下文、表文档和 ID 类型。生成内容以目标版命令行为准 |
| `arcubase/{session,requests,settings}.ts`、`arcubase/lib/{authz,audit,idempotency}.ts` | R0、R1、结果核对、内部公司设置。所有入口共用鉴权、审计与请求处理，订阅与数据读取复用范围选择逻辑 |
| `arcubase/{products,options,purchase,sales}.ts`、`arcubase/lib/{orders,purchaseWorkflow,decimal}.ts` | R2–R5、W1–W6。订单校验与十进制运算、审批图、实物派单。商务字段只在授权订单投影出现 |
| `arcubase/{operations,returns,stock,counts,ledger}.ts`、`arcubase/lib/{picking,reservation,posting,fulfillment}.ts` | R6–R9、W7–W12。订单调用派单，作业调用分配、复式记账及行级回写，内部函数共享 mutation 上下文，不反调公开入口 |
| `src/{main,App}.tsx`、`src/lib/clients.ts`、`src/components/{AuthGate,Workspace}.tsx` | 客户端、认证、路径与历史、菜单和默认入口。无权清屏，身份变化撤销订阅和草稿 |
| `src/pages/{Products,Purchase,Sales,Operations,Stock,Counts,Ledger}.tsx` | 对应 04 七个列表；前四个处理带标识的详情。通过 `src/lib/useView.ts` 管理 R1 和获准业务读取，事件调用相应写函数 |
| `src/components/{ProductSheet,OrderSheet,PickingSheet,BackorderDialog,ReturnDialog,CountDialog}.tsx` | 复用订单明细、仓库作业、余量选择和实盘核对。只管理输入及反馈，不在网页中保存正式余额或完成审批 |
| [统一后台布局](../../src/components/workspace-layout.tsx)、[布局样式](../../src/components/workspace-layout.css)、[业务列表](../../src/components/Records.tsx) | AppShell 渲染工作区、导航和身份。Records 组合 PageHeader、Panel 和 Toolbar，接收业务页提供的操作、统计、筛选和记录 |
| `src/components/ui/`、`src/lib/utils.ts`、`src/index.css` | 官方基础控件、cn 类名合并、主题变量和表格响应式样式。基础控件不依赖业务页面 |
| `test/harness.ts`、`test/*.test.ts`、`test/clients.test.mjs`、`test/e2e/*.mjs` | 隔离组件数据和身份，分别验证领域规则、客户端配置、真实 Arcubase Local 与网页。参考 [CRM 测试环境](../../../crm/test/harness.ts)，模拟回滚不代替真实事务验收 |

## 登录、类型生成与网页实现

1. 对照 [CRM 浏览器客户端](../../../crm/src/lib/clients.ts)、[React 入口](../../../crm/src/main.tsx)、[登录保护](../../../crm/src/components/AuthGate.tsx) 和[根应用身份配置](../../../crm/arcubase/auth.config.ts)。在 React 树外创建一份 `createServiceClient` 和一份启用 expectAuth 的 `ArcubaseReactClient`，由 `@arcubase-packages/auth-react/arcubase` 的 ServiceProvider 桥接。AuthConfig 使用 zhCN，开发用 Password。保留原工作区页首，演示切岗和重置不进入生产。
2. 依 [Arcubase 登录组件说明](../../../../frontend-components/auth-react/README.md)，从 src/index.css 将 `../node_modules/@arcubase-packages/auth-react/dist` 纳入 Tailwind 的 @source。默认访问和刷新凭据按签发方及客户端隔离在浏览器 localStorage，同源脚本可读，限制执行来源。业务身份令牌只在内存中。检查安全上下文、Web Locks、BroadcastChannel 和存储可用性。存储失败给出可见错误，断网或认证端 503 时等待恢复再验证，退出或换号清除各页签旧数据并关闭旧业务客户端。
3. 每次改根表、实例、参数、返回值或可见性后，从 ERP 包根运行 `npm run codegen`（`npx arcubase codegen` 的本地脚本等价入口）。检查生成的 server、dataModel 与 api 差异。后端从生成的 server 注册函数，从 api 取 components 或 internal，网页只导入公开 api 与必要类型，不复制 CRM 绑定、不手写路径字符串替代函数引用。运行后端构建再生成一次，确认无漂移，先查后端类型再接入消费者，最后双端类型检查和集成复测。
4. React 的 useArcubaseAuth 未核验前受保护查询传 `"skip"`。useQuery 先取 api.session.me，再只按获准视图类别订阅 api.session.watch，筛选和详情标识仅交给有审计的业务读取。初次 undefined 显示骨架，授权变化清理受限状态。07 的 M读 用 useMutation 发起带访问审计的读取，按身份、视图、筛选与版本丢弃晚到结果。异常边界处理订阅异常，按钮事件处理提交失败，未知结果先调 api.requests.lookup。空集区分暂无数据与无匹配，清筛选可恢复；版本冲突同时保留原输入和最新值。
5. 对照 [06 视觉与状态](06-style-and-prototype.md#视觉与状态)。仓库作业使用 MetricTray 排列状态筛选按钮，Badge 同时显示状态颜色与文字。Input、NativeSelect、Button、Table 组合筛选与行编辑，Sheet 最大宽 540 像素，Dialog 处理欠单、退货及盘点，Checkbox 处理采购冲减，Alert 持续显示错误，Empty 提供恢复入口。Skeleton 显示加载状态。详情支持 Esc 关闭并将焦点恢复到触发记录。
6. 按[统一布局样式](../../src/components/workspace-layout.css)，页首高 48 像素，767 像素及以下统计卡变两列、导航移入抽屉。按[业务样式](../../src/index.css)，640 像素及以下详情全宽、表单单列，作业按三列网格重排，其余表按两个字段为一组并显示字段名。保持 04 的固定路径与单一动态段，不把过滤条件或敏感数据写入地址。关闭回所属列表保留筛选，浏览器后退回来源，直达无历史也能退出。静态托管需把合法深链接回落到网页入口。

## 运行、验证与部署准备

以下命令对应 [ERP 独立包脚本](../../package.json)和[本机运行说明](../../README.md#local-demo)。所有测试与浏览器验收在本地或指定隔离环境执行，持续集成只打包。

| 顺序与工作目录 | 命令及期望 |
| --- | --- |
| ERP 根目录，Node.js 24 | `node --version`、`npm --version`、`npm ci`、`npm ls --depth=0`。初次无锁时按上文建锁，检查版本与对等依赖，无失效依赖 |
| 生成、静态检查与测试 | `npm run codegen`、`npm run build:backend`（arcubase build）、`npm run codegen`，核对第二次生成无差异。`npm run format:check` 以 Prettier 检查手写源码，`npm run typecheck` 对两份 tsconfig 分别执行 tsc --noEmit，`npm test` 编译后端测试到 .test-dist 并以 node --test 执行，与客户端配置测试均零失败 |
| 前端与本机联调 | `npm run build`（vite build）应生成 dist。`npm run dev:backend`（arcubase dev）只指向选中的隔离开发实例。另一终端 `npm run dev -- --host 0.0.0.0`，构建预览用 `npm run preview -- --host 0.0.0.0`。`npm run test:e2e` 运行 [test/e2e](../../test/e2e) 下的 Playwright 脚本，断言真实登录、跨客户端回写及两种视口 |

**环境归属。** 前端构建负责人设置公开的 VITE_ARCUBASE_URL（应用调用地址）、VITE_AUTH_ISSUER（应用身份签发方）、VITE_AUTH_CLIENT_ID（公开客户端标识）、VITE_AUTH_PASSWORD（密码表单开关）。后端环境负责人在目标实例配置 OIDC_ISSUER 与 OIDC_CLIENT_ID，`auth.config.ts` 从生成的 env 读取后分别设为 providers 的 domain、applicationID。两端签发方和受众严格一致，缺配置停止显示业务区。OpenID Connect 登录使用 openid、profile，用户名和显示名不作授权凭据。禁止把密钥写进网页、示例、仓库或构建日志。公司阈值存 C 表，不能由浏览器环境变量覆盖。

- **本机开发。** 以 Arcubase Local 实际输出确认应用调用地址、控制台与签发方，按 Local Console 配置创建应用用户，登记浏览器精确来源，客户端 ID 为 local。用 `npx arcubase variables set OIDC_ISSUER "$OIDC_ISSUER" --dev` 和 `npx arcubase variables set OIDC_CLIENT_ID local --dev` 写公开配置。所有本机预览监听 0.0.0.0，查当前 Tailscale 地址、核对监听并实访后才给出预览地址。浏览器跨设备使用时须保证应用调用地址和签发方可达，认证需要安全上下文时使用受信 HTTPS。未核实地址前不指定固定端口或主机。
- **Arcubase Cloud。** 部署负责人在 ERP 根目录用 `npx arcubase cloud auth login` 登录开发者账号。核对应用及目标环境，未绑定才用 `npx arcubase cloud app create APP` 或 `npx arcubase cloud app link APP`。以实际名称替代 APP、ENV。执行 `npx arcubase cloud app env list`，仅在缺失时 `npx arcubase cloud app env create ENV`，再 `npx arcubase cloud app env use ENV`，用 `npx arcubase cloud app env get ENV` 核实 ready。先在非生产环境验证，生产独立核对。
- **发布次序。** 身份管理员为目标 Arcubase Auth Cloud 实例准备用户、公开客户端、HTTPS 签发方、允许的前端来源及适用回调。通过标准输入分别执行 `npx arcubase cloud app variables set NAME --input -` 配置两个后端变量。授权发布时运行 `npx arcubase deploy cloud`，用返回的 url 配置网页调用地址，consoleUrl 仅供管理。环境不自动复制本机账号、业务记录或变量，单独核验成员绑定、权限、仓库、虚拟库位、往来方、阈值与流程定义后再构建并投放网页。
- **恢复。** 对已有环境核对表兼容、索引、实例名、旧流程处理器与备份可恢复性。先发布兼容后端，再切网页。失败则停止切换，保留上个兼容构建和数据，核查目标、变量、运行日志与业务回执。恢复兼容版本后以两名应用用户和未登录会话复验。不得靠重放收发或重置公司数据恢复。真实环境地址、成员名册、可用认证方法和配置维护身份由目标环境提供，本轮无生产验证结论。

## 00–08 与当前原型一致性检查

**检查范围与依据。** 2026-12-28 按[技能检查清单](../../../../skills/arcubase-system-design/references/design-consistency-checks.md)重新核对下列正文和实际交互。00 无独立文件，完整覆盖 [rules](../principles/rules.md) 的决策边界、[design-docs-playbook](../principles/design-docs-playbook.md) 的设计顺序、[arcubase](../principles/arcubase.md) 的身份与事务、[ui-aboutface](../principles/ui-aboutface.md) 的工作区、键盘、纠错及响应式原则、[delivery-workflow](../principles/delivery-workflow.md) 的依赖次序与 [validation](../principles/validation.md) 的验收证据要求。实读 [01 术语、关系与七笔场景](01-concept.md)、[02 U1–U10 及共同验收](02-use-cases.md)、[03 读写矩阵与恢复](03-security-privacy.md)、[04 路由与返回](04-site-architecture.md)、[05 逐页操作及首次检查](05-page-layout.md)、[06 批准范围与评审路径](06-style-and-prototype.md)、[07 表、状态、读写与审计契约](07-arcubase-actions.md)和本章的目录、依赖、运行与环境约定。已核对本地链接目标与章节锚点。

**原型依据。** 本轮对话明确给出 2026-12-28「确认， 执行」及批准的两个默认项。直接读取 [prototype/index.html](prototype/index.html)，与 06 所指隔离构建入口逐字节一致，内联样式和脚本分别与 out.css、经结束标签转义的 out.js 一致。交叉阅读 main.tsx 的 nav、roleChange、orderView、opView、Dialog、列表与筛选，model.ts 的 confirm、reserve、reconcile、validate、reverse、count、metrics、net 及 src.css 断点。原型未改动。厂商目录与源码均把 dashboard-modal12 标为 [Modal Dialog 16](https://shadcnuikit.com/blocks/dashboard-ui/modal-dialogs/16)，06 链接显示标题与地址一致，欠单仍保留三个出口。

在离线 Chrome 159.0.8154.113 上用 Playwright 1.66.1 对交付 HTML 重跑 06 的 verify.cjs、extras.cjs 断言，停用截图写盘。1440 × 900 主流程与 390 × 844 窄屏路径均通过，输出 PASS main、PASS extras、PASS extra boundaries，无页面异常、控制台警告或额外网络请求。另实测零库存手填内部调拨、销售只读商品、经理直接确认与纯服务单。下表最后一列为原型观察，工程列为设计核对，未把模拟结果当成真实授权或持久化测试。

| 用例、岗位、04 路由与 05 操作 | 07 函数 → 08 网页与后端模块 | 关键索引、授权与提交边界 | 实际交互与验收依据 |
| --- | --- | --- | --- |
| U1 四岗 /products、/:id 查模板，附加权建档 | R2 products.list/get、W1 products.create → Products、ProductSheet、products | by_kind_name、by_template_spec、by_code，模板和规格一起提交 | 重复规格保留输入，黑白两规格可查，无规格产生一个 SKU。销售只读无新建按钮 |
| U2 采购两岗 /purchase、/:id 询价与确认 | R3/R4/R8、W2/W3 → Purchase、OrderSheet、options、purchase、orders | by_kind_time、by_order_pos、by_key，授权采购字段，确认锁定原号和阈值 | 低额直接确认、经理 6,000 元直接生效。纯服务无作业，混合单只派实物 |
| U3 经理 /purchase 待审批筛选与原单通过 | R4、W4 → Purchase、purchase、purchaseWorkflow | by_kind_status_time、by_process、by_inbox，当前经理核任务，流程完成与派单同事务 | 20 × 250 元也送审。采购员无通过按钮，经理通过 PO0007 才出现 IN0014 |
| U4 仓管 /operations、/:id 收货、余量选择 | R6/R7、W8 → Operations、PickingSheet、BackorderDialog、operations、posting | by_picking_pos、by_move、by_key、by_line，仓管无价格，记账与回写共同提交 | 缺批次拒绝，A 批收 12 留 8，返回修改不落账，建 IN0015 再补 8。另测不创建欠单 |
| U5 销售 /sales、/:id 报价、看缺口与确认 | R3/R5/R8、W5/W6 → Sales、OrderSheet、sales、reservation | by_owner_time、by_owner_status_time、by_order，限本人或未分配，确认与首次预占同事务 | 无货仍接 15 件，OUT0013 等待。越权直达采购原单仅见统一提示 |
| U6 仓管 /operations/:id 检查预占与发货 | R6/R7、W7/W8 → PickingSheet、operations、reservation、posting | by_allocation、by_key、by_serial，先重核明细，释放、完成、拆余量与行级回写一起提交 | 空发失败，预占 12 发 10，OUT0016 补到 5 后发完。重复序列号拒绝。另单现货 3 手填 4，警示后为 −1 |
| U7 仓管从已完成作业退货再验 | R7、W9/W10 → ReturnDialog、PickingSheet、returns、fulfillment | by_origin、by_parent、by_line，生成和验证两次提交，逐次检查原明细与可退额度 | 超退 11 拒绝，RMA0017 退 2 单独验证后净发 13。采购勾选冲减及不冲减均复核 |
| U8 仓管 /operations 建单、预占、验证 | R3/R6/R7/R8、W11/W7/W8 → Operations、operations、picking、posting | by_kind_warehouse、by_key，异仓、实有、无订单回写 | 同仓拒绝。甲 7 转 3 后甲 4 乙 3。独立零库存场景手填 3 被拒，两仓在手均 0，未结调拨预测分别 −3 和 3 |
| U9 仓管 /counts 录实盘、清除、应用 | R8、W12 → Counts、CountDialog、counts、posting | by_location、by_key、by_adjustment，原底数和版本同验，调整不造作业 | 4 盘为 3 产生盘亏 1，取消、清除、盘盈、零差异与底数变化各有反馈 |
| U10 原单可读者看履约，四岗 /stock，仓管 /ledger | R4/R5/R8/R9 → Purchase、Sales、Stock、Ledger、stock、ledger | by_line、by_from、by_to、by_done、by_trace、by_source、by_dest。只读获准投影，审计与读取同事务 | LAMP-BK 七笔，甲乙各 3。按 01 独立重算客户 13、供应商 −20、调整 1，五库位和为 0。原型结存页只列内部仓 |

**反向复核与处理结果。**

- 00–05 复查覆盖七个列表、四类详情、三组导航及四岗首页。经理默认待审批，窄屏折叠菜单能到结存。作业父子单、流水回看、无链接的盘点调整、关闭与后退均有出口。空集、清筛选、取消、返回修改、错误保留和越权清屏分别对应 05。恢复焦点、统计四列变两列、两批明细、窄屏取消报价有原型控件或运行路径支撑。加载骨架、断线与重连依 05 和本章补齐，06 明列离线限制。
- 02 的 5,000 元用于举例，正式默认值与可配置性依据 06 明确批准。复核 C.by_key → W3 确认快照 → W4 原单审批，内部配置入口不改变四岗权限。01 所说的手工超在手对应销售发货，结合 02 U8、05 作业和 06 复核 W8，内部调拨及采购退货均按追踪键受限，序列号始终一号一件。
- 对照 03 复查 R0/R1、R2–R9 和所有写入。变化订阅只取授权视图范围，不接受单号或追踪号探测，筛选、敏感详情及结果核对走带审计的入口。重核 R7 返回可手填批次的底数版本、父子 ID，R9 支持作业号定位，W8 释放预占明细，W12 限制单件实盘。拒绝与冲突在业务写前留痕，未知结果按 requests.lookup 核对。全量小列表无分页控件，关联摘要不授予跳转权限。
- 默认 SKU、派单、首次分配、欠单、重算和回写均在 07 所列事务内触发。外部业务调用、后台定时作业、文件和业务工具无 01–02 需求，不适用。核过五个后端组件与两个认证包的版本、生成入口和调用方向。每行均由同一生成流程接入公开 api，内部配置由 internal 引用隔离。独立安装、真实性能、双客户端并发、实际审计及云端部署属于实施验收，不能由原型证明。

**结论：通过。** 00–08 与当前获批原型的设计映射完整，未发现尚未处理的范围、业务或权限冲突，无阻断 09 的未决设计项。结论只覆盖设计一致性和上述离线复核。
