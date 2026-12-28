# 06 · 进销存交互原型

**实现基线。** [离线原型](prototype/index.html)用于核对进销存业务流程、交互和状态反馈。原型数据均为虚构，操作只在本次网页会话中生效。正式应用的布局和配色见[视觉与状态](#视觉与状态)。按 [05 的一致性检查](05-page-layout.md#0005-一致性检查) 与 [项目验证原则](../principles/validation.md) 复核以下路径。

**业务默认项。** 仅销售发货允许手工填写超过在手量的实发量并产生负库存，内部调拨不允许手工超量。采购超额审批阈值默认为 5,000 元，可在公司设置中配置。普通采购员确认金额达到或超过阈值的采购单时须送审，采购经理可直接确认。

## 评审覆盖表

| 岗位与用例 | 页面与路由 | 原型入口 | 步骤与预期结果 | 状态与边界 |
| --- | --- | --- | --- | --- |
| 获创建权的仓管员 U1 | /products 及详情 | 商品目录 | 新建无规格模板和多规格模板，核对默认 SKU、类型、单位和追踪方式 | 重复规格、只读岗位、无匹配 |
| 采购员与采购经理 U2、U3 | /purchase 及详情 | 采购订单 | 保存询价、确认，切经理审批，查原单关联收货 | 采购员确认时，低于阈值直接生效，达到或超过阈值进入待审批。原型固定为 5,000 元，正式应用默认 5,000 元，可在公司设置中调整 |
| 销售员 U5 | /sales 及详情 | 销售订单 | 缺货报价仍确认，再看预占和净已发 | 服务无作业，包装袋有作业无结存 |
| 仓管员 U4、U6 | /operations 及详情 | 仓库作业 | 先尝试空发，再分批收、检查可用量、分批发，核对欠单与原单 | 零预占、部分就绪、缺批号、放弃余量。仅销售手工发货可在警示后超出在手量，产生负库存 |
| 仓管员 U7 | /operations/:id | 已完成收发单 | 指定明细退货，查反向单再验证，核对净量 | 超退拒绝、采购冲减与不冲减 |
| 仓管员 U8 | /operations | 新建内部调拨 | 甲仓转乙仓，查预占与完成后两仓在手 | 同仓拒绝，按追踪明细核对来源仓在手量，不允许手工超量调拨 |
| 仓管员 U9 | /counts | 库存盘点 | 核对在手、实盘和差异，清除或应用 | 盘盈、盘亏、零差异、空值 |
| 四岗及仓管员 U10 | /stock、/ledger、订单详情 | 库存结存、库存流水、原订单 | 按 SKU、批次或序列号查数量和双边流向，返回关联作业 | 按岗位限制价格和流水，真实鉴权不在离线环境验证 |

## 场景检索与取舍

2026-12-28 在本机核对 Codex 配置和会话可调用工具。**shadcnuikit-aizhizao 已连接**。实际暴露八项工具，使用了 `list_dashboards`、`list_categories`、`search_catalog`、`get_item_code`；另有 `get_dashboard`、`plan_page`、`list_my_components`、`get_my_component`，本次未调用。连接证据为 [厂商 MCP](https://shadcnuikit.com/docs/mcp-server) 目录响应、搜索结果与两次源码返回，非 Registry 配置推断。速查表旧分类 `blocks/dashboard-ui/dashboard-shell` 返回 Unknown category。按 `list_categories(kind=block)` 返回的 `blocks/dashboard-ui/app-shell` 重新检索成功，共 31 项。目录参数已核实，无待恢复的连接或鉴权错误。

`list_dashboards(query=orders)` 返回 POS App、电商看板、[Orders](https://shadcnuikit.com/dashboard/pages/orders) 与销售看板。仅用这些条目定位场景。下表的分类参数除 components/sheet 外都以 `blocks/dashboard-ui/` 开头。按隔离目录 components.json 的 `new-york` 风格，用 `get_item_code` 分两组读取前三项和后四项的源码、依赖及响应式处理。

| 页面与用途 | search_catalog 条件及源码候选 | 采用的官方 shadcn/ui 组合与适配依据 |
| --- | --- | --- |
| 各页工作区 | app-shell → [dashboard-shell1](https://shadcnuikit.com/blocks/dashboard-ui/app-shell/1) | 参考 SidebarProvider、SidebarInset、页首路径和窄屏收起次级路径。保留岗位导航，去掉项目进度、消息和命令搜索 |
| 结存、盘点、商品、流水 | 搜 inventory 命中 4 项，含 tables4、list-block29、form-layout21 和 [tables18](https://shadcnuikit.com/blocks/dashboard-ui/tables/18) | 读 tables18 的查询、筛选和行编辑状态。用 Input、NativeSelect、Table、Button 组合，保留 SKU 和数量，手机端按记录重排；少量数据无需批量编辑、导出或引入候选的 TanStack Table |
| 订单、仓库作业 | tables → [tables1](https://shadcnuikit.com/blocks/dashboard-ui/tables/1) | 参考状态计数与受控筛选联动，用 Button、Badge、Table 展示状态和流向。保留业务字段，去掉账单与付款操作 |
| 商品建档、订单明细 | form-layouts 及同类下搜 product → [form-layout13](https://shadcnuikit.com/blocks/dashboard-ui/form-layouts/13)、form-layout21 | 读前者规格分组、分步校验及双列布局。用 Input、NativeSelect 和带标签的字段合并为一次录入，窄屏单列。无图片上传和发布步骤，不引入表单向导依赖 |
| 详情与收发 | components/sheet → [sheet1](https://shadcnuikit.com/components/sheet/1) | 采用 Sheet 标题、描述和关闭行为；按路由控制开合，加宽以便并排核对追踪号与实绩 |
| 欠单、退货、盘点应用 | modal-dialogs 及同类下搜 confirm → [Modal Dialog 16](https://shadcnuikit.com/blocks/dashboard-ui/modal-dialogs/16)（源码标识 `dashboard-modal12`） | 读取受控 Dialog 与页脚。单一知悉按钮不足以表达余量选择，改为明确的三个出口；采购退货组合 Checkbox |
| 空态与纠错 | empty-state → [empty-state2](https://shadcnuikit.com/blocks/dashboard-ui/empty-state/2) | 采用 Empty 和清空搜索的操作，去掉头像、邀请链接与瞬时通知，错误用 Alert 持续呈现 |

场景组合取自第三方 shadcnuikit，基础控件来自[官方 shadcn/ui](https://ui.shadcn.com/docs/components)。隔离目录用 npm 和官方 shadcn CLI 4.23.1 添加 sidebar、button、badge、input、table、sheet、dialog、alert、empty、checkbox、native-select 及所需依赖。React 与 TypeScript 组织交互，Tailwind CSS 编译样式，Lucide 提供图标。用 esbuild 打包并内联，不分发第三方候选源码，不引用在线字体、远程接口或 Arcubase Library 安装包。

## 视觉与状态

[工作区](../../src/components/Workspace.tsx)按 [05 共用工作区](05-page-layout.md#共用工作区)组织分组导航、成员身份和业务内容。桌面导航宽 224 像素，画布为浅灰色（#F5F5F4），当前菜单以白色胶囊和加粗文字标识。白色工作区上、右、下各留 8 像素，圆角 16 像素。页首高 48 像素，内容内边距 20 像素。页标题 24 像素，正文 13–14 像素，辅助字 12 像素。主操作使用黑色胶囊按钮，焦点和统计选中描边使用紫色（#7054E8）。工作区尺寸和断点见[统一后台布局样式](../../src/components/workspace-layout.css)，业务表格及详情见[进销存样式](../../src/index.css)。

[业务列表](../../src/components/Records.tsx)将筛选、记录和结果数放入同一块圆角 14 像素的面板，桌面表格行高约 56 像素。详情最大宽 540 像素，窄屏占满视口。[仓库作业](../../src/pages/Operations.tsx)按全仓作业状态计数，白色统计卡在浅灰底上排成四列，窄屏两列。等待用琥珀色，就绪用蓝色，完成用绿色，状态均有文字。负数、错误和库存不足用符号与提示共同说明。

## 推荐评审路径

先点右上角「重置演示」，同一页签内切换岗位，关闭详情后可操作页首。下面的单号以重置后按此顺序操作为准。若另外创建了单据，以原单显示的关联号为准。

1. **从缺货接单开始。** 切到销售员，新建报价，保留黑色台灯 LAMP-BK、甲仓和 15 件。保存并确认销售。切回仓管员，打开 OUT0013，留空验证，核对错误和库存不变。
2. **分两次收发。** 采购员新建询价，保留 20 件 × 300 元，确认后切采购经理，打开 PO0007 审批。仓管员在 IN0014 录入批次 A、实收 12，验证并创建欠单。打开 OUT0013，检查可用量并预占，改实发为 10，验证并创建欠单。IN0015 再收 A 批 8 件，OUT0016 重新预占并发 5 件。
3. **看退货何时生效。** 从 OUT0013 创建 2 件退货，先看 RMA0017 状态，单独验证。切销售员打开 SO0005，核对净已发 13 件。仓管员新建内部调拨，甲仓转乙仓 3 件并验证。盘点筛 LAMP-BK，甲仓在手 4、实盘填 3，应用差异 −1。流水查 LAMP-BK 应有 7 笔。
4. **试销售手工超量发货。** 接上一步，新报价订同款 4 件并确认。仓管员打开 OUT0019，预占 3 件，手填 4 件，核对警示，验证后查甲仓 −1 件。
5. **单独看其他分支。** 重置后打开 OUT0010，两个序列号改成相同值验证。打开已完成收货单 IN0003，可对比采购退货是否冲减。商品目录可新建不同类型与规格，在订单上同时选包装袋、安装服务和台灯核对实物流向。手机从左上角打开导航。

## 浏览器验证与限制

2026-12-28，隔离构建通过 TypeScript 类型检查。使用 Playwright 1.66.1 控制无头 Google Chrome 159.0.8154.113，在断网浏览器上下文直接打开交付的 file:// 页面。核对 1440 × 900 与 390 × 844 两个视口。两组脚本均通过，未捕获控制台错误、警告、页面异常或本地入口以外的资源请求。

| 实测路径 | 结果及可复核证据 |
| --- | --- |
| 销售 → 超额采购 → 分批履约 | 缺货仍能确认，空发与漏填批次均报错，采购员没有审批按钮，经理通过后才有收货单。验证余量选择、返回修改、创建及不创建欠单。截图 02–05 |
| 反向单 → 调拨 → 盘点 → 再发货 | 超退被拒，创建与验证分开，销售净已发 13 件。同仓调拨被拒。七笔流水按 01 顺序发生，甲乙两仓各 3 件。手填 4 件后甲仓 −1 件。截图 06–10 |
| 其他边界 | 实测等于阈值进入审批、低额直接生效、采购退货两种冲减口径、重复规格与重复序列号拒绝、无规格自动建 SKU、服务与包装袋混合单、盘盈、零差异、底数冲突、无匹配清筛选、角色越权直达和重置。截图 11–12 及验证日志 |
| 手机视口 | 打开作业、查看两批明细、进入报价并取消、通过折叠菜单查结存。另核对商品、采销、盘点及流水的窄屏布局。截图 13–16 与 mobile 系列 |

本机复核材料在项目外。截图目录为 `/tmp/erp-06-shots/`。原型源文件 main.tsx、model.ts、src.css、构建脚本 build.sh、验证脚本 verify.cjs 与 extras.cjs、结果 final-test.log 与 final-extras.log 均在 `/tmp/erp-prototype-build/`。临时目录可能被系统清理，打开交付的 HTML 不需要这些文件。

**验证限度。** 只演示单页签内存状态，刷新或重置会还原。以固定往来方、两仓、每岗一位虚构成员和样例价格演示。原型仅验证固定阈值 5,000 元下的采购审批分支，未验证在公司设置中修改阈值后的审批行为。没有真实登录、持久化、多人并发、网络异常恢复、外部通知或审计写入；无网络等待，未模拟加载超时。岗位切换和拒绝页仅验证界面反馈。未在实体手机或其他浏览器验证。

**实现范围。** 页面按本章视觉与状态实现，交互按离线原型核对，业务规则以 [02 用例](02-use-cases.md) 和 [05 页面布局](05-page-layout.md) 为准。正式应用仍须按[项目验证原则](../principles/validation.md)验收。
