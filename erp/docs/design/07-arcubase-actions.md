# 07 · ERP 数据模型、状态与业务操作契约

## 应用边界

按 [01 的典型场景](01-concept.md#典型场景)，销售确认 15 件时可以没有现货。采购经理通过 20 件采购时，只增加待入。直到仓管员验证首批 12 件，甲仓在手才从 0 变为 12。订单负责约定，调拨单组织作业，已完成移动明细证明交接，结存回答当前数量。这四层共属一个单公司 Arcubase 根应用。

业务操作编号沿用 [02 的 U1–U10](02-use-cases.md)。四岗通过 [04 的单一网页](04-site-architecture.md)发起，客户、供应商只是档案。服务端按 [03 读写矩阵](03-security-privacy.md)、[05 逐页操作](05-page-layout.md)及 [06 批准的原型](prototype/index.html)裁定结果。以下表名、索引、函数名与并发控制是为落实这些约束设计的工程契约，尚未部署。业务 Action 表示用户意图。Arcubase 的 `action` 用于外部调用，本期无此需求，也无业务 HTTP 路由、附件、业务工具、定时任务、异步派单或外发通知。

## 数据模型与访问路径

依据[项目后端原则](../principles/arcubase.md)、[Arcubase 0.1.28 发布包](https://registry.npmjs.org/arcubase/-/arcubase-0.1.28.tgz)内的 `docs/schema.md`、`database.md`、`functions.md`。根表由 `arcubase/schema.ts` 定义，五个后端组件各自维护私有表。组织与权限分别来自 [@arcubase-packages/organization](https://www.npmjs.com/package/@arcubase-packages/organization) 和 [@arcubase-packages/permissions](https://www.npmjs.com/package/@arcubase-packages/permissions)，流程、请求回执和审计分别由 @arcubase-packages/workflow、@arcubase-packages/idempotency、@arcubase-packages/auditlog 维护。每个部署仅一家公司，根表与本部署的组织实例共同限定归属，无客户端公司参数。所有引用必须在本应用对应表或指定实例中找到，逐层校验上下级、方向及类型，不允许跨环境拼接标识。

**读表约定。** 每行自带服务端 `_id` 和 `_creationTime`。大写代号指向表第一列，表内引用按 `v.id("表名")` 校验。S 为字符串，B 为布尔，N 为非负安全整数（版本、序号或服务端毫秒时间），D 为规范十进制字符串，枚举仅取列明值，尾缀 ? 表示可缺省，其余必填。组织成员、工作流实例跨组件存字符串并用相应生成引用回查。所有 `version` 初始为 1，持久化内容改变时递增。索引括号内为声明顺序，★ 表示业务唯一键。普通索引与 `.unique()` 不提供唯一约束，所有写入口在同一 mutation 中先按完整键查重，再插入或复用，重复数据报错，竞争时重读。查询按索引等值前缀缩小范围，同序按创建时间和记录标识稳定排序。

| 根表与维护者 | 存储字段 | 索引与用途 |
| --- | --- | --- |
| C · companySettings，公司配置 | key 固定 default，name:S，purchaseThreshold:D（元，初值 5000），version:N，updatedAt:N | ★by_key(key)，公司唯一记录，确认采购时读取 |
| P · partners，共享往来方 | name:S，同一档案可用于采购和销售，不存联系人 | by_name(name)，授权选项按名称升序，同名按 ID 区分 |
| W · warehouses，仓库 | name:S，code:S | ★by_code(code)，仓库选项、盘点底数 |
| L · locations，库位 | kind 为 internal、supplier、customer、adjustment，warehouseId:W?，name:S | ★by_kind_warehouse(kind,warehouseId)，内部必有仓，虚拟必无仓，每仓一内部库位、每种虚拟库位一条 |
| T · productTemplates，获授权者创建 | name:S，kind 为 service、physical、stock，unit:S，tracking 为 none、lot、serial，createdBy:S | by_name(name)，by_kind_name(kind,name)，目录与类型筛选 |
| K · skus，跟随模板创建 | templateId:T，spec:S，code:S | ★by_template_spec(templateId,spec)，★by_code(code)，展开规格和按编码定位 |
| H · trackingNumbers，随首次合法实绩建立 | skuId:K，code:S | ★by_sku_code(skuId,code)，同一规格复用批号或单件身份，追踪方式来自模板 |
| O · orders，采购与销售共用单头 | no:S，kind 为 purchase、sales，partnerId:P，warehouseId:W，owner:S 或 null，createdBy:S，status 为询价、报价、待审批、已确认，version:N，createdAt:N，threshold:D?，processId:S?，approvedBy:S?，approvedAt:N? | ★by_no(no)，by_kind_time(kind,createdAt)，by_kind_status_time(kind,status,createdAt)，by_owner_time(kind,owner,createdAt)，by_owner_status_time(kind,owner,status,createdAt)，by_process(processId) 对有值项查重 |
| I · orderLines，随原单保存 | orderId:O，position:N，skuId:K，qty:D，unitPrice:D，net:D | ★by_order_pos(orderId,position)，逐行回写，包括同一 SKU 多行。服务行 net 固定 0 且不展示数量进度 |
| J · pickings，派单或仓管建单 | no:S，kind 为收货、发货、内部调拨、采购退货、客户退货，fromId:L，toId:L，orderId:O?，parentId:J?，relation 为首次、欠单、退货，offset:B?，status 为等待、就绪、已完成，version:N，createdAt:N，doneAt:N? | ★by_no(no)，by_time(createdAt)，by_status_time(status,createdAt)，by_kind_time(kind,createdAt)，by_parent(parentId,relation)，by_order(orderId,relation)。同一原单最多一张首次作业，同一父单最多一张直接欠单，退货可多张 |
| M · moves，每条需求或盘点移动 | pickingId:J?，adjustmentId:A?，position:N，orderLineId:I?，skuId:K，fromId:L，toId:L，demand:D，state 见下表，originMoveId:M?，originDetailId:F?，splitFromId:M? | ★by_picking_pos(pickingId,position) 仅限作业，★by_adjustment(adjustmentId) 仅限调整，by_line(orderLineId)，by_origin(originDetailId)，by_from(skuId,fromId,state)，by_to(skuId,toId,state) |
| F · moveDetails，分配或实绩 | moveId:M，skuId:K，fromId:L，toId:L，trackingId:H?，qty:D，phase 为预占、完成，doneAt:N? | by_move(moveId,phase)，by_allocation(skuId,fromId,trackingId,phase)，by_done(phase,doneAt)，by_trace(phase,skuId,trackingId,doneAt)，by_source(phase,fromId,doneAt)，by_dest(phase,toId,doneAt) |
| Q · quants，库存记账维护 | skuId:K，locationId:L，trackingId:H?，onHand:D，reserved:D，balanceVersion:N | ★by_key(skuId,locationId,trackingId)，by_location(locationId,skuId,trackingId)，by_serial(skuId,trackingId,locationId)，查整仓、单批与跨仓单件 |
| A · adjustments，仓管应用非零差异 | no:S，skuId:K，locationId:L，trackingId:H?，base:D，actual:D，appliedBy:S，appliedAt:N | ★by_no(no)，按 ID 从调整移动回查凭据，作业列表不含调整 |
| sequences，根应用取号 | series:S，last:N | ★by_series(series)，事务内递增，采购、销售、商品、作业、盘点分序列，五类作业共用作业序列 |

**取值与归属。** 按原型 `addProduct`、`addOrder`、`validate` 的输入，名称、单位、规格、追踪号去首尾空白，必填内容不能为空。无规格只生成一条空规格的默认 SKU，显式规格去重。商品编码和 PO、SO、IN、OUT、INT、RTV、RMA、ADJ 单号由服务端生成，展示号不替代主键。单据路径使用不含个人资料的标识，详情按 ID 定位并检查类别。公司初始化提供仓库、库位及往来方，四岗无维护入口。原单与已完成明细保留，已引用的类型、单位、追踪方式和关系不可重写，无删除入口。局部更新只传更改字段，省略保留，显式 undefined 清除可选字段，只有 owner 允许 null。

为避免小数误差改变审批边界，数量、人民币单价及阈值按十进制精确计算，拒绝空白、非数和无穷值。订单数量、调拨需求和有效明细量为正，单价与阈值非负，序列号需求为整数。单位取 SKU 所属模板，禁止换算。行金额为数量乘单价，合计包含服务，比较前不做显示舍入，金额按原型显示两位小数。金额、可用量、预测量、移动预占与实绩和调拨单统计均可重算。net 是行级履约汇总，随验证事务更新，以已完成明细复核。实盘输入、余量选择、搜索和未提交实际数仅留在当前页面上下文。

## 状态转换和数量不变量

| 初态与触发 | 同一事务的条件、结果和伴随写入 | 不满足时 |
| --- | --- | --- |
| 新建模板 → 保存 | service 仅订单，physical 收发但无追踪、预占和结存，stock 可按三种方式追踪。模板与全部 SKU 一起生成 | 规格重复、非法追踪不留半个模板 |
| 无单 → 保存询价或报价 | 有往来方、仓、有效行，原单初态分别为询价或报价，owner 取当前成员，按 position 固化行 | 缺行、篡改计算结果或单位均拒绝 |
| 询价 → 确认采购 | 记录确认时公司阈值。普通采购员金额 ≥ 阈值转待审批并启动一个流程，无待入。低于阈值或经理直接确认转已确认 | 设置版本已变先重查。重复确认不再启动流程 |
| 待审批 → 经理审批通过 | 原流程当前任务通过并完成，写审批人和时间，原号转已确认。采购生效时仅实物行生成供应商 → 收货仓需求 | 无权、任务不匹配或已处理不派单 |
| 报价 → 确认销售 | 查本人或未分配范围，原号转已确认，实物生成发货仓 → 客户需求并尽量预占，缺货可确认 | 越权、非报价不改变需求。两类纯服务单均无作业 |
| 新建作业或检查可用量 | 需预占的移动按已分配量为零、介于零与需求之间、等于需求，分别记等待、部分预占、全部预占。外部来源和不计库存行记无需预占。任一行可执行即就绪，否则等待 | 零现货仍可等待，检查不能多占或扣在手 |
| 等待或就绪 → 验证 | 有正实绩才完成。零实绩行本次取消，部分行仅完成实际部分，余额按选择拆分或取消。全部本次移动终结后原作业已完成，欠单独立计算状态 | 全空、追踪错误、版本过期或余量未决不记账。不存在整单取消按钮 |
| 已完成收发明细 → 生成反向单 → 单独验证 | 原单保持完成，退货先占可退额度，验证才完成反向移动。采购按 offset 冲减，客户退货必冲减 | 不得退未完成、已退尽、内部调拨、调整或退货本身 |
| 盘点草稿 → 应用 | 复核底数和版本，非零差异直接建调整及已完成移动，零差异成功且无移动 | 负实盘、单件重复或过期均保留输入，不覆盖结存 |

**关联约束。** M 只属于 J 或 A 之一。M、F 的商品、方向、订单行必须逐层一致。内部调拨和盘点没有订单行。欠单按 `parentId + splitFromId` 引用上次作业和逐行来源，继承方向及原订单行。退货按 `parentId + originMoveId + originDetailId` 锁定已完成明细并交换两端，沿用 SKU、原追踪号和订单行。采购冲减标志仅采购退货适用，向导默认勾选。可退量 = 原明细实绩 − 已完成退量 − 待验退货需求，按 by_origin 计算。可退额度和来源仓现货预占分别核对，不能互相替代。

**分配与实绩。** 依据原型的 `reserve`、`reconcile`、`validate` 和 [02 共同验收条件](02-use-cases.md#共同验收条件)。在每个 Q 键上只增加 min(剩余需求，max(0，在手 − 已预占))，按稳定的结存创建次序取货，采购退货只取指定追踪号。预占明细合计必须等于该键 reserved，虚拟库位不预占。重复检查只补缺口。预占作为编辑初值，明确改成零的行不能被自动填回。收货和客户退货不依赖虚拟来源的余额。

1. 验证时重读作业、全部移动与明细，拒绝漏行、重复移动或外单行。跳过实际量为零的明细，正量按行汇总。批次可拆，不追踪禁止填号。序列号每条恰好 1，整单按 SKU 与号码去重，来源仓必须实有，入仓不能与任一仓在库单件重复。退货只用反向单已锁定的明细与数量。
2. 同键跨行合并核对。内部调拨与采购退货不得超过该来源追踪范围的在手量，内部调拨也不接受超计划实绩。仅销售发货可手填超过在手的实发量，序列号实有约束仍有效。对将变负的键展示数量警示，基于最新在手重算，变化后让操作者重核。虚拟库位负数是复式对方余额。
3. 各行余量为 max(需求 − 实际，0)。若部分完成，先列余量。返回修改不提交，创建欠单则新号承接各正余量，不创建则终止余量。保留原 demand 和订购量，完成页展示本次实绩。释放本单全部预占，删除对应的 F 预占行并等额减 Q.reserved，写入独立的完成明细，完成明细不可编辑。取消部分不进入待出或待入。
4. 对每条 stock 明细按同一 SKU 与追踪号给来源 Q 减实际数、目标 Q 等量增加，缺行按零建，余额变化递增 balanceVersion，零余额保留以识别盘点期间先增后减。physical 只留流向与履约。盘盈从调整库位入仓，盘亏反向。流水直接读 phase 为完成的 F，一笔双边移动显示一行，不再生成第二套流水。
5. 在手减少后按原型先保留较早作业的预占，按作业创建次序、行序收缩超过正现货的部分，缩减或删除对应 F 预占行，同步更新受影响明细、Q、移动状态和作业版本，再为新欠单尽量预占。补货后旧单按「检查可用量并预占」补足。重算原行 net = 正向完成量 − 对应已完成冲减量。更新原单版本及相关作业的可见结果，不改订购量。
6. 按内部库位、SKU 汇总，在手减预占为可用。在手加全部未终结待入、减全部未终结待出为整仓预测，覆盖欠单、退货和调拨两端，不再扣预占。原型无截止日控件，取全部未结需求。批次行展示同一整仓预测，不相加，不摊派未指定批次的需求。没有结存的计库存 SKU 也按仓显示零行。

## 业务操作与 Arcubase 函数

以下名称均指 ERP 拟建函数。依据 [03 的权限边界](03-security-privacy.md) 和 [06 评审覆盖表](06-style-and-prototype.md#评审覆盖表)，网页只用本项目生成的公开 `api`。Q读 表示公开 query，M读 表示为记录访问审计而使用的公开 mutation，M写 表示公开业务 mutation。函数路径采用「模块.导出名」。同一行列出的多个页面共用契约，绝不根据客户端传来的岗位或方向授权。

**入口检查顺序。** `arcubase/lib/authz.ts` 在每次调用内用 `ctx.auth.getUserIdentity()` 核实应用身份，用 `tokenIdentifier` 调用 `components.organization.api.getMemberByIdentity({identityKey})` 并要求 active。再用 `components.permissions.api.check` 或 `checkMany` 核对成员、权限点及 scopes，用 `listMemberRoles` 核对有效岗位。四岗均有 product.read、stock.read。采购员和采购经理有 purchase.read、purchase.write，另限经理持 purchase.approve 才能审批或走经理直接确认。销售员持 sales.read、sales.write，始终限制本人或 owner 为空，不能通过扩大角色范围绕过。仓管员有 operations.read、operations.execute、counts.read、counts.apply、ledger.read。product.create 单独授予。公司级操作要求对应权限含 all，销售订单要求 self 或 all 并取本人及未分配范围与业务上限的交集。未在 03 定义的部门或下属范围不扩权。组合岗位逐入口取对应权限，仓库响应仍无价格。未登录先清屏，身份失效、停用或未绑定不返回业务数据。直接地址、按号查找、计数和重放也先检查范围。无权和不存在统一返回「记录不可用或无权访问」。

**共同返回。** 业务入口显式校验参数和结果。成功返回 ok、data，预期拒绝返回 ok=false、code、requestId 和允许公开的字段提示。未登录、不可用、校验、冲突分别触发登录、返回工作区、原位纠正、保留草稿与重读。列表 q?:S 去首尾空白、忽略大小写匹配允许字段的子串，缺省筛选表示全部。先按表列索引界定可见记录，再取关联显示字段、过滤、排序、计数。列表返回 rows 和匹配数 total，零命中为 [] 和 0。按 05 小规模清单整组返回，不接受页码、游标或自定义排序；不得截断后冒充全集，超运行资源上限时提示缩小条件并保留筛选。正式容量在 09 验收。

### 读取、订阅与纯页面操作

为使直接调函数也能审计敏感访问，业务数据读取走 M读（附 requestId:S），只写访问审计。两条 Q读 只订阅当前身份及可见数据是否变化，不提供可绕过审计的详情读取。使用本节相同的授权、索引、筛选和投影。订阅失败立即撤下受保护内容，恢复后按原条件重新授权。

| 编号、用例、发起位置 | 函数与输入 | 访问路径与可见结果 |
| --- | --- | --- |
| R0 四岗登录、切换身份 | Q读 `session.me({})` | 身份及两组件核验，返回未登录、不可用或有效成员显示名、岗位、可用权限、公司名与首页。无商业数据 |
| R1 U1–U10 页面激活、条件改变 | Q读 `session.watch(view)` | view 只允许下列 R2–R9 的固定业务视图类别，不接收记录 ID、关键词或筛选。仅返回整个获准范围的修订摘要，无权与无记录同为空标识，不能用它试探指定记录是否存在 |
| R2 U1 四岗商品目录、打开模板 | M读 `products.list(q?,kind?)`、`products.get(templateId:T)` | T.by_kind_name 或 by_name，K.by_template_spec，按模板名、规格名或编码查。列表给模板 ID、名称、类型、单位、追踪、规格和编码，详情加 SKU ID，模板和规格升序 |
| R3 U2/U5/U8 打开新单和改选商品 | M读 `options.forForm(kind)`，kind 为采购、销售、调拨，数量提示复用 R8 | 相应写权，P.by_name、W.by_code、T 和 K，返回 ID、名称、编码、单位、类型、追踪。调拨只给仓和 stock 规格，不给往来方。无选项时明确缺项，不自动建档 |
| R4 U2/U3/U10 采购列表、待审批筛选、原单 | M读 `purchase.list(q?,status?)`、`purchase.get(orderId:O)` | 公司采购，O.by_kind_time 或 by_kind_status_time 倒序，按单号、供应商、商品筛。详情核对 C.by_key、原单阈值和设置版本，待审批关联流程，经理可见能否通过 |
| R5 U5/U10 销售列表、原单 | M读 `sales.list(q?,status?)`、`sales.get(orderId:O)` | O.by_owner_time 或 by_owner_status_time 分别查当前成员和 null，合并去重倒序，按单号、客户、商品筛。详情重新核 owner，报价缺口用 R8 |
| R6 U4/U6/U7/U8/U10 仓库作业、统计卡、类型与状态筛选 | M读 `operations.list(q?,kind?,status?)` | J.by_time、by_status_time 或 by_kind_time 倒序，欠单筛 relation，余项在范围内过滤。按作业号、来源号、商品查。返回 ID、号、方向、类型、来源、欠单标识、商品、数量和单位或行数、状态。四张卡计授权全部、等待、就绪、完成数，独立于筛选结果数 |
| R7 同上，仓管打开作业、父子链接、退货向导 | M读 `operations.get(pickingId:J)` | J 按 ID、by_parent，M.by_picking_pos、by_origin，F.by_move、Q.by_key 按 SKU 和来源仓前缀取所有追踪键，供手填其他批次时核对。加版本、父子作业 ID 与关联号、逐行 ID、需求、预占、可编辑初值或只读实绩、单位、追踪、在手与底数版本、逐明细可退量、冲减选择。只给必要来源摘要 |
| R8 U9/U10 结存、盘点底数、行内供货提示 | M读 `stock.list(warehouseId?:W,skuId?:K,q?)`、`counts.list(warehouseId?:W,q?)` | W、L、K、H、Q.by_location 或 by_key，M.by_from、by_to。仓、编码、名称、追踪号定位，按商品、仓、追踪号升序。四岗见在手、预占、可用、整仓预测，盘点只给仓管底数、键、单位、balanceVersion。无行版本为 0。行内按仓及 SKU 取数，前端算缺口 |
| R9 U10 仓管流水与作业回看 | M读 `ledger.list(warehouseId?:W,skuId?:K,trackingId?:H,q?)` | F.by_done 或 by_trace 限完成态，按仓合并 by_source、by_dest 并按明细 ID 去重，按完成时间倒序。按作业号、调整号、名称、编码、追踪号查，返回作业或调整号、商品、单位、追踪、两端与量，只有作业带 J 链接 |

R4、R5 均通过 I.by_order_pos 取行，列表显示 ID、原号、往来方、仓、状态、总额、逐行 net/订购与单位或无需收发。详情加版本、SKU、单价、行金额，按 J.by_order 和 M.by_line 汇总首次、欠单和退货的关系类别、作业类型、单号、方向、状态、预占和实际数。查履约随授权原单读取，不能借摘要进入 R7。R1 的版本依赖包括主记录版本、集合成员变化、相关订单与作业版本、结存数量变化（含仅预占变化）、完成明细新增、公司设置及授权变化。无业务权限时不读目标。标识只反映授权投影的变化，不能从全公司序列推断他人订单。忽略审计和回执变化，避免读取循环。先订阅，取得初始标识后做一次 M读，筛选或标识变化时重取；退出取消订阅并忽略旧响应。

关闭、返回、取消、恢复焦点、切换窄屏菜单、增删草稿行、输入实盘与显示差额、金额试算、添加追踪行、余量弹窗及「返回修改」均为本地交互。清筛选触发相应列表重读。原型的切岗、重置及固定示例值不生成生产函数。

### 提交与派生操作

每个 M写 必带 requestId:S。下表 `V` 表示 expectedVersion:N，id 的类型由表代号确定。写入成功返回 requestId、目标 ID、适用的显示号和新版本，另加表中结果；只返回当前入口有权查看的摘要。服务端先按最新数据完成下表校验，成功后页面按新 ID 打开详情或留在原页刷新。条件冲突时不替换用户输入。

| 编号与入口 | M写 函数、调用者及业务输入 | 原子效果、结果及特有拒绝 |
| --- | --- | --- |
| W1 U1 商品目录「保存商品」 | `products.create(name:S,kind,unit:S,tracking,specs:S[])`，有创建权成员 | 校验 T、K，取号建模板及规格，返回模板和 SKU 标识。空名、空单位、重复规格整批拒绝 |
| W2 U2 保存询价、W5 U5 保存报价 | `purchase.save(partnerId:P,warehouseId:W,lines)`、`sales.save` 同参，分别限采购员或采购经理、销售员 | lines 为有序非空数组，每项 skuId:K、qty:D、unitPrice:D。核 P/W/K/T，创建 O、I，返回原号、初态与合计。禁止外传 owner、金额、单位或审批状态 |
| W3 U2 询价详情「确认采购」 | `purchase.confirm(orderId:O,V,settingsVersion:N)`，采购员或经理 | 读 O/I/C 和有效岗位，重算金额。达到送审条件走下节流程，否则调用派单逻辑。返回待审批或已确认及可选收货号。设置过期、无有效行拒绝 |
| W4 U3 原单「审批通过」 | `purchase.approve(orderId:O,V)`，仅采购经理 | 用 O.processId 找任务，复查待审批、金额、原单和流程归属，通过后派单，返回已确认及可选收货号。禁止传任务身份、改金额或重复审批 |
| W6 U5 报价详情「确认销售」 | `sales.confirm(orderId:O,V)`，范围内销售员 | 核 O/I、仓和实物类型，派单并预占，返回已确认、可选发货号和分配摘要。零现货仍可成功 |
| W7 U6/U8 作业「检查可用量并预占」 | `operations.reserve(pickingId:J,V)`，仓管员 | 仅未完成发货或内部调拨。按 J/M/F/Q 补预占，返回状态和逐行已占、缺口，零增量不重复分配。收货无此按钮 |
| W8 U4/U6/U8 验证收货、发货、内部调拨 | `operations.validate(pickingId:J,V,lines,remainder?,balances)`，仓管员 | 由 J 判方向并按上节第 1–6 步执行。返回完成号、实绩、可选欠单号。输入不全、超量调拨、重复单件、底数变化不给部分结果 |
| W9 U7 已完成作业「生成反向单」 | `returns.create(pickingId:J,V,detailId:F,qty:D,offset?:B)`，仓管员 | 锁定原 F→M→J，重算可退量。采购须明确冲减选择，销售禁止传。建反向 J/M，采购退货尽量预占，同步原作业版本，返回反向号、状态。无在手变化 |
| W10 U7 反向单「验证退货」 | `returns.validate(pickingId:J,V)`，仓管员 | 只读待验单锁定的原明细与数量，再验额度（排除本单占用）、方向、追踪和来源。共用记账与回写，返回完成号。失败保留待验单和额度，不重建 |
| W11 U8「创建调拨单」 | `operations.transfer(fromWarehouseId:W,toWarehouseId:W,skuId:K,qty:D)`，仓管员 | 查两方内部 L 和 stock 资格，异仓正需求才建 J/M 并预占。返回调拨号与等待或就绪，不写订单 |
| W12 U9 盘点「确认应用」 | `counts.apply(warehouseId:W,skuId:K,trackingCode?:S,base:D,balanceVersion:N,actual:D)`，仓管员 | 比较 Q 最新底数及版本，检查非负、追踪和跨仓单件唯一，序列号实盘只允许 0 或 1。差异为零只回当前值，否则写 A/M/F/Q 并收缩相关预占。返回差异、在手及可选调整号 |

W8 的 lines 每项为 moveId:M、details 数组（trackingCode?:S、qty:D），按作业覆盖每一行，允许空数组表达本次实际数量为零。balances 为内部来源本次各计库存键的 skuId、trackingCode?、balanceVersion，缺行按 0 处理，收货传空数组。按实填内容显示预计负数，服务端核对键和版本，禁止用客户端余额记账。remainder 仅部分完成时取 create 或 cancel。页面先计算余量并询问，服务端复算发现缺选择时返回需选择及逐行余量，不消耗成功回执。实绩变化重新询问。

**后台调用边界。** 首次派单、预占、分拆、记账、库存再分配和回写均为根应用同事务内的 TypeScript 函数，传入已核验的上下文，无公开入口。不为它们拆出多次客户端请求。配置维护使用 `settings.setPurchaseThreshold`（internalMutation，输入 amount:D、V、requestId:S），仅受控的公司配置维护流程可调用。由受信执行上下文核实维护授权与来源，缺失即拒绝，不能由浏览器传成员号代替。校验、更新唯一 C、写审计、返回新阈值和版本。单公司初始化写默认 5,000 元，后续更新不覆盖已送审单的阈值。03 未授四岗配置权，04 无设置页，故不增加岗位、公网页面或四岗写接口。实际环境启用前核实维护身份与授权，禁止开放匿名初始化。

## 工作流、幂等和审计

**采购审批。** 按 [workflow 说明](https://www.npmjs.com/package/@arcubase-packages/workflow)和 `src/store.ts`、`src/engine.ts`。W3 只在需要送审且没有流程 ID 时，通过根应用 `registerHandlers` 定义的单一 `step.approve` 节点调用 `start`，仅开放 approve。owner 为发起成员，data 仅含原单标识，金额与阈值从原单读取。用本公司固定采购经理岗位键作为共享待办的 assignee，根应用用 `getRoleByKey`、有效岗位及权限校验映射，禁止浏览器指定该键。W4 重验当前经理身份后以该岗位键在 `components.purchaseWorkflow.api.inbox` 找到该 processId 的 pending 任务，核 `api.get` 的原单和节点，再以同一岗位键为流程 actor、真实成员为 approvedBy 和审计操作者，调用 `approve`。仅 completed 才使采购生效。岗位交接不把审批权留给已撤权成员。W3、W4 各一次提交，流程变更和当次单据写入共用根事务。失败抛出则全部回滚，保留旧流程定义和处理器以处理存量单，不引入驳回、转交或定时审批。

**同次请求。** 按 [idempotency 说明](https://www.npmjs.com/package/@arcubase-packages/idempotency)及其 `src/component/api.ts`。所有业务写入依次执行以下步骤。

1. 先查身份、操作权限与当前记录可见性。由根应用将公司和成员构成 scope，函数名及目标 ID 构成 operation，新建使用固定创建目标，key 使用同次 requestId（1–128 个可见 ASCII 字符）。采用无歧义编码，遵守组件长度限制。服务端对规范化业务输入（含目标、版本、按序行、明确的零及选择）计算确定性摘要。组件本身不比较输入。
2. 通过 `components.idempotency.api.get` 查已有结果，命中时先比较摘要，再按最新权限投影已成功结果，不用原版本拦截合法重放。异参拒绝。未命中才校验当前状态、版本、现货、原明细余量和底数。在任何业务写之前处理预期拒绝。
3. 调 `begin`，仅 started 执行业务写入，replayed 走相同摘要核对。完成业务与成功审计后以 recordId、attemptCount 调 `complete`，保存摘要和最小结果引用或数量快照，低于默认 60 KiB，不存整张表单，成功回执不自动过期。上述步骤同一 mutation 完成。意外异常直接抛出，回滚占用、业务、流程、审计与回执，不在失败事务内另写已提交的 fail。
4. 结果未知时，原调用者用 M读 `requests.lookup(operation,targetId?,requestId)` 核对，operation 只接受 W1–W12 的操作名，目标按原类型检查，成员和作用域由服务端恢复。只返未找到、处理中或已提交及当前可读结果。已提交重读详情，处理中等待复核，未找到可用原输入原键重试；新意图和纠正后的提交用新键。另一请求竞争同单按最新版本与状态拒绝，竞争同一库存、可退量、序列号或唯一键时在新快照重新核算，无法完成则报冲突，绝不拆开提交。

**留痕与失败边界。** 按 [auditlog 说明](https://www.npmjs.com/package/@arcubase-packages/auditlog)和 [03 数据去向与恢复](03-security-privacy.md#数据去向与恢复)。通过 `components.auditlog.api.record` 追加小写域名与动作名（如 purchase.approve）、成员 actor、requestId、目标引用、摘要、结果与必要数量，时间由服务端给出。无可识别成员时记录系统拒绝事件，不伪造成员。列表和无法定位对象的拒绝统一关联固定视图目标（如 type 为 view、id 为 purchase），不记录猜测的单号，保持 targets 非空。负库存另记实发及键对应的前后余额。写成功只记一次，重放另记复核结果。禁止凭据、完整请求、搜索词、往来方资料、价格和完整追踪号进日志。按请求或目标复核时再限审计授权、原资源范围及关联目标，不公开组件查询。

M读 在同一事务完成授权、投影和敏感访问记录，记录失败不交付数据。M读 和 M写 的可预见拒绝或冲突在业务落笔前只追加审计并返回受控失败，避免抛错回滚拒绝记录。写入开始后遇到异常，整笔中止，按运行日志与请求号诊断，不能声称留下同事务拒绝记录。Q读 只返回会话或变化信号，无业务数据读取捷径，不写日志。进入处理器之前的凭据、参数或运行时错误需由目标环境核验平台日志覆盖，与业务审计分开检查。无外部业务副作用需补偿。
