# 02 · 岗位用例与业务操作

[01 的台灯场景](01-concept.md#典型场景)贯穿下表。业务操作（Action）指岗位希望完成的一件事。每行左侧列出发起人和前提，中间给出输入、交接和成功验收，右侧给出拒绝或恢复验收。所有操作都从单公司 ERP 网页发起。客户和供应商只作为往来方，询价和报价保存在应用内，不自动向外发送。

## 从订货到履约

| 用例与前提 | 操作、输入 → 可观察结果 | 分支、拒绝与恢复 |
| --- | --- | --- |
| U1 选品与建档。各岗位需找到具体规格，获商品创建权的成员可建档 | **查商品**，按模板名、SKU 或类型定位规格与单位。**新建模板**，给定名称、类型、单位、规格及适用追踪方式 → 无规格生成默认 SKU，黑白两规格生成两个 SKU，可分别下单 | 无创建权只读。名称或单位空、规格重复时保留表单，改后重试。服务无调拨，包装袋可收发但无结存，台灯按批次核算 |
| U2 采购员已有供应商、收货仓与具体 SKU | **查采购、保存询价、确认采购**。选往来方和仓库，按行填 SKU、数量、单价 → 原号保存，普通采购员确认低于阈值的订单直接生效，实物生成供应商 → 仓库的收货需求 | 行缺失、数量非正或单位被改拒绝。普通采购员达到阈值转 U3，不提前生成待入。采购经理直接确认可生效。服务金额参与合计，纯服务不产生收货单 |
| U3 采购经理处理待审批原单 | **查待审批采购、审批通过**。核对供应商、行金额、合计与阈值，选定原单通过 → 采购生效，实物交 U4。例，20 件 × 300 元、示例阈值 5,000 元，审批后待入 20，在手仍为 0 | 普通采购员不能审批。非待审批单不得再次审批，重新读取原单及已有收货单。阈值来自公司业务设置，示例值不规定正式金额 |
| U4 仓管员收到实物，已有生效收货需求 | **查收货单、验证收货**。选单，逐行录实收及追踪明细 → 批次 A 收 12，按下节选择建欠单，采购行已收 12、欠收 8。再验欠单 8 → 累计 20 | 缺批号或同 SKU 的同一序列号重复入库，整单不生效。修正明细再验。未获仓库执行权不能验证 |
| U5 销售员接到客户需求 | **查销售、保存报价、确认销售**。选客户、发货仓、SKU、数量与单价 → 可用和预测均为 0 时仍可确认 15 件。原号转销售单，实物生成仓库 → 客户的移动，尝试预占，预测变为 −15 | 缺客户或无有效行不能确认。缺货只提示缺口。服务行显示无需收发。无权查看的订单不返回行、金额或计数 |
| U6 仓管员需按现货交付，已有发货单 | **查发货单、检查可用量并预占、验证发货**。收货后再检查，预占 12，实发 A 批 10 → 已发 10、在手 2，建欠单 5 可预占 2。补货后再检查并发 5 → 已发 15 | 零预占且无实发时验证失败。预占不足仍可手填，在手 3、需求 4、实发 4 → 提示后可验证至 −1。无追踪明细仍拒绝。不能用负结存自动预占 |
| U7 仓管员从已完成的收货或发货明细接到退货 | **创建退货单、验证退货**。选原明细、退量及采购是否冲减 → 独立反向单保留原移动引用，创建时库存不变。单独验证客户退回 A 批 2 件 → 在手 5 变 7，净已发 13。采购退货转回供应商，勾选冲减才扣已收 | 未完成、超出原明细剩余可退量、追踪号不符均不能提交，预留待验退量防重复退。取消向导无新单，验证失败保留反向单，原流水不改 |
| U8 仓管员在本公司两仓间调货 | **新建内部调拨、预占并验证调拨**。选不同仓、计库存 SKU、需求和追踪明细 → 从甲仓 7 件中预占 3 件，验证后甲仓 4、乙仓 3，总数不变 | 同仓拒绝。未预占又未录数量不能验证。短缺可先补货再检查；手工超在手发货的决定只针对销售发货。内部移动不改订单 |
| U9 仓管员清点计库存实物 | **查盘点底数、录入实盘、应用差异**。按仓、SKU、批号或序列号取在手 4，实盘 3，显示 −1 → 应用才将 1 件从甲仓转入盘点调整库位，盘盈反向，零差异无移动 | 空白与实盘 0 分开。负实盘、序列号代表多件或盘点期间在手变化时不入账。保留实盘供复核，刷新底数后再核对 |
| U10 各岗位核对进度，仓管员追查实物流向 | **查履约、查结存、查流水**。按授权订单看订购、净收发及关联单。按仓和 SKU 看在手、预占、可用、预测。按批次或序列号查已完成明细 → A 批七笔流向合计甲 3、乙 3、客户 13、供应商 −20、盘点调整 1 | 无命中返回空集。未完成单不进流水，外部库位不计入仓库在手。无权跨单追溯时只返回获准摘要，读取失败可原条件重查 |

## 共同验收条件

依据 [Odoo 拆解报告](../../.local-artifacts/odoo-erp-analysis.md)第 2.2、2.6–2.12、4.4–4.9、5.1–5.4、6.2–6.4 节及 01 的四项决定。以下验收边界用于保证原单、执行单和结存能互相核对。

- **部分收发**。按移动汇总明细。同一单允许一行部分完成、另一行本次为零。至少有实际收发且仍有余量时，验证先询问。选「创建欠单」复制剩余需求到新号，保留原调拨单、原订单行和方向；选「不创建欠单」取消剩余作业并释放对应预占；选「返回修改」不落账。原移动按本次实绩完成，两种完成方式都保留订单订购量，欠单可继续分批。
- **分配和记账**。同一 SKU、库位及追踪号仅分配尚可用的数量，部分预占也可就绪。确认、审批和预占均不改变在手。执行时每个批次可拆明细，每个序列号只记一件；验证完成、释放对应预占、来源减与目标增、回写原行共同成功或共同失败。不计库存实物只记流向与实绩。预测量按 01 口径包含全部未完成需求，不重复扣预占。
- **拒绝与重试**。各行操作先核验有效成员、对象范围和当前状态。越权请求无业务副作用。两人同时处理同单，后提交者读回已变状态再决定；两单争用最后一件最多预占一次。提交结果未知先按原请求核对，不重复建档、派单、预占、记账或冲减。校验失败可修正再提交。
- **触发边界**。生成默认 SKU、派单、首次预占、欠单分拆和汇总回写随对应操作发生，无独立定时任务、外部事件或业务工具调用。授权按 [03](03-security-privacy.md) 分别检查读取与执行。

## Arcubase 资料库检索记录

2026-12-28 08:59:12–08:59:31（北京时间）通过 curl 只读访问 [Arcubase 资料库首页](https://www.arcubase.cn/library)和分类页面。下列 27 次请求均返回 HTTP 200，无失败。首页显示共 16 项，四类目录合计 16 项。表中资源名称省略统一前缀 `@arcubase-packages/`。

| 分类目录 | 目录列出的资源 | 逐词搜索无匹配 | 逐词搜索命中 |
| --- | --- | --- | --- |
| [应用模板](https://www.arcubase.cn/library/app-templates) | 暂无上架模板 | [ERP](https://www.arcubase.cn/library/app-templates?q=ERP)、[库存](https://www.arcubase.cn/library/app-templates?q=%E5%BA%93%E5%AD%98)、[inventory](https://www.arcubase.cn/library/app-templates?q=inventory) | 无 |
| [前端组件](https://www.arcubase.cn/library/frontend-components) | auth-react、kiosk-react、print | [ERP](https://www.arcubase.cn/library/frontend-components?q=ERP)、[库存](https://www.arcubase.cn/library/frontend-components?q=%E5%BA%93%E5%AD%98)、[inventory](https://www.arcubase.cn/library/frontend-components?q=inventory)、[表格](https://www.arcubase.cn/library/frontend-components?q=%E8%A1%A8%E6%A0%BC)、[table](https://www.arcubase.cn/library/frontend-components?q=table) | 无 |
| [后端组件](https://www.arcubase.cn/library/components)（含[第 2 页](https://www.arcubase.cn/library/components?page=2)） | api-keys、auditlog、batch-tasks、credits、idempotency、inbox、organization、permissions、tags、webhook-sender、workflow、workpool | [ERP](https://www.arcubase.cn/library/components?q=ERP)、[库存](https://www.arcubase.cn/library/components?q=%E5%BA%93%E5%AD%98)、[inventory](https://www.arcubase.cn/library/components?q=inventory) | 各命中同名包 1 项，[organization](https://www.arcubase.cn/library/components?q=organization)、[permissions](https://www.arcubase.cn/library/components?q=permissions)、[workflow](https://www.arcubase.cn/library/components?q=workflow)、[idempotency](https://www.arcubase.cn/library/components?q=idempotency)、[auditlog](https://www.arcubase.cn/library/components?q=auditlog) |
| [Skill](https://www.arcubase.cn/library/skills) | arcubase-system-design | [ERP](https://www.arcubase.cn/library/skills?q=ERP)、[库存](https://www.arcubase.cn/library/skills?q=%E5%BA%93%E5%AD%98)、[inventory](https://www.arcubase.cn/library/skills?q=inventory)、[设计](https://www.arcubase.cn/library/skills?q=%E8%AE%BE%E8%AE%A1) | [design](https://www.arcubase.cn/library/skills?q=design) → arcubase-system-design |

前端组件目录中，`kiosk-react` 的简介提到盘点（inventory checks），但直接搜索 `inventory` 返回 0 项。关键词检索结果仅反映该查询的返回内容。此次未逐项打开资源详情，未安装资源，也未验证其与 ERP 业务流程的适配性。

四类计划内检索均已执行，未执行项为各资源详情及目录关键词以外的扩展检索。五个后端组件仅供后续评估，目录命中不决定审批、授权或记账方式。
