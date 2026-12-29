# 玩家段位认证 V63.1 · v3 / v4 服务端对接

以下为 V63.1 对接约定，新增字段需服务端支持。默认 API 根地址为 https://api.mugzone.net/api，可由 VITE_API_BASE 覆盖。

## 资料与偏好

- GET /player/info?touid=100704 保留现有字段，在**响应体顶层平铺**增加 showDanCertification 和 showDanRating：该接口是平铺结构（code、uid、username 同级），没有 data 包裹；只有 /player/profile 是 {"code":0,"data":{...}}，两者资料字段同源。取值为数字 1 开启、0 隐藏、null 默认开启。不要返回字符串。缺少前者时不请求段位，缺少后者时不显示能力分析。
- POST /player/info 沿用现有表单和鉴权，保存上述两个字段，未传保持原值，只允许本人修改。成功返回 {"code":0}。资料和段位缓存同步更新。
- 隐藏认证时，公开查询不得返回成绩或能力数据。仅隐藏能力时，移除各系列 rating（包含后光）。直接请求也应执行权限检查：前端 getJson 默认注入 key 与 uid，实际请求为 /player/dan?touid=...&key=...&uid=...，服务端以 community token 解出查看者 uid 与 touid 比对。
- 隐私拒绝或玩家无成绩时返回 {"code":0,"data":{"uid":<touid>,"sets":[]}}，不要用负业务码：fetchPlayerDan 未开 allowBizError，负码会被当作请求失败静默吞掉。

## GET /player/dan?touid=100704

成功响应示例，所有 ID 和成绩仅作结构示意，不能用于正式映射。

```json
{
  "code": 0,
  "data": {
    "uid": 100704,
    "sets": [{
      "series": "v3", "mode": 0, "keyCount": 4, "version": "v3",
      "courses": [{
        "cid": 12345, "label": "Ex-Final", "mark": "EX-FINAL", "group": "Extra",
        "standard": {
          "status": "PASS", "line": 96,
          "play": {"client":"Malody V","judge":"D","rawJudge":"D","normalizedJudge":"D","mods":[],"acc":96.77,"date":"2026-12-23","stats":[13599395,1513,10975,589,120,109]},
          "best": {"client":"Malody V","judge":"D","rawJudge":"D","normalizedJudge":"D","mods":[],"acc":97.01,"date":"2026-12-24"},
          "singles": [{"skill":"Jack","cid":12346,"title":"Example","status":"NONE","line":96}]
        },
        "gokou": {"status":"NONE","line":96}
      }]
    }]
  }
}
```

- data.uid 必须为数字且与 touid 相同。空 sets 会隐藏整个模块。要展示未挑战的段位，返回完整课程及 NONE。
- series / mode / keyCount / SID 分别为 v3 / 0 / 4 / 5000、6000，6k / 0 / 6 / 17340，ring / 6 / 省略 / 5210，catch / 3 / 省略 / 6767。4K v4 由前端预留。SID 用于后端定位谱集，整段和单谱分别按真实 CID 关联。
- courses 必须按段位从低到高排列，常规在前、发狂在后。最后一条 PASS 为生涯最高。mark 使用 REG-00 至 REG-10、EX-01 至 EX-09、EX-FINAL，无字标时省略并使用 label。
- standard 必填，gokou 仅适用于支持后光的系列。play 为首次合格记录，未过时可给最佳尝试。best 为对应轨道更高的历史最佳。singles 保存各单谱结果，first 可附首次结果。stats 顺序为总分、最大连击、BEST、COOL、GOOD、MISS。acc 和 line 均用百分数数值。
- 服务端核验判定、原始精度和 MOD。Ring 要求 E 判 ≥97%，6K 与 Catch 要求 C 判 ≥96%。4K v3 常规 C 95%、发狂 C 96%。v4 常规 C 96%、发狂 D 96%。后光均为等效 E，沿用所在档位的 ACC 线，无高阶加成。
- rating 可选。lifetime 为生涯，year 为近一年，gokou 下同。评分算法需与维护者确认。不要向正式接口写入演示成绩。

## V63.1 统一 MOD 白名单

4K v3（标准及后光）、6K、Ring、Catch 共用。4K v4 开放后同样适用。仅调整 MOD 条件，判定档位和准度基准不变。仅检查实际使用的游戏 MOD，判定、客户端等独立字段不属于 MOD。

- 允许无 MOD 或 Const、Flip、Dash、Rush、Random、Death 任意组合。只要存在 Slow 或任意其他 MOD，该次成绩无效，即使 ACC 达线。不得用字符串包含判断。
- 服务端先按客户端版本将原始标记解码为完整的 MOD 名称列表，保留未知位。空数组代表确定未使用 MOD。历史字段缺失时回查原始数据，无法确认时标为待核实，不得当作空数组或直接判 FAIL。不要从准度、日期、判定等级推测 MOD。
- 对每条整段和独立单谱成绩先过滤非法 MOD，再按原有判定、ACC、客户端和轨道规则选择首次合格、历史最佳和能力统计。非法高分不得覆盖较低的有效合格成绩。只有展示的失败尝试确因非法 MOD 失效时返回 failReason = INVALID_MOD，不能判为 Choke。
- play、best 及单谱 play 可带 mods。例：合法 ["Flip","Rush"]，非法 ["Flip","Slow"]。旧接口缺少 mods 时前端不显示 MOD 信息，仍以服务端 status 为准。
- 上线时重算历史记录并更新缓存。排行榜只有单条最高纪录时，需补查历史，不能据此断言玩家从未合格。

服务端判定示意（输入为已解码的完整列表）：

```js
const allowed = new Set(['const', 'flip', 'dash', 'rush', 'random', 'death'])
function checkMods(mods) {
  if (!Array.isArray(mods)) return 'UNKNOWN'
  return mods.every(m => typeof m === 'string' && allowed.has(m.trim().toLowerCase()))
    ? 'OK' : 'INVALID_MOD'
}
```

## V50 在线排行榜状态

服务端根据官方排行榜配置，在 data.sets 每个系列上返回布尔值 leaderboardOpen。6K、Ring、Catch 分别判断。关闭时仍须返回系列，courses 传空数组，省略 rating。以下为关闭示例，并非实际开放状态。

```json
[
  {"series":"6k","mode":0,"keyCount":6,"version":"v1","leaderboardOpen":false,"courses":[]},
  {"series":"ring","mode":6,"version":"v1","leaderboardOpen":false,"courses":[]},
  {"series":"catch","mode":3,"version":"v1","leaderboardOpen":false,"courses":[]}
]
```

false 显示“该段位未开放在线排行榜，暂时无法获取段位成绩”，忽略残留成绩和评分。true 按原协议返回可用成绩或 NONE。缺字段兼容旧接口，不推断关榜。请求失败、隐私隐藏和玩家无成绩均不能当作关榜。不要省略关闭的系列或只返回空 sets。4K v3 不受影响，4K v4 继续预留。

## 前端类型原文

```ts
export type DanSource = {
  client: string
  platform?: 'pc' | 'mobile'
  judge: 'A' | 'B' | 'C' | 'D' | 'E'
  rawJudge?: DanSource['judge']
  normalizedJudge?: DanSource['judge']
  scoreId?: number
  timestamp?: number
  legacy437Overwritten?: boolean
}
export type DanPlay = DanSource & {
  mods?: string[]
  acc: number
  date: string
  stats?: [number, number, number, number, number, number]
}
export type DanResult = {
  verifiedSource?: DanSource
  failReason?: string
  status: 'PASS' | 'Choke' | 'FAIL' | 'NONE'
  line: number
  play?: DanPlay
}
export type DanRecord = Omit<DanResult, 'status'> & {
  status: DanResult['status'] | 'GOKOU_ONLY'
  reason?: string
  lastAttempt?: DanResult
  best?: DanPlay
  singles?: (DanResult & { skill: string; cid: number; title: string; first?: DanResult })[]
}
export type DanRating = {
  score: string
  max: number
  axes: { name: string; value: number; label: string; cid: number }[]
}
export type DanSet = {
  leaderboardOpen?: boolean
  series?: 'v3' | 'v4' | '6k' | 'ring' | 'catch'
  name?: string
  mode: number
  keyCount?: number
  version: string
  courses: {
    cid: number
    label: string
    mark?: string
    group?: string
    standard: DanRecord
    gokou?: DanRecord
  }[]
  rating?: { lifetime?: DanRating; year?: DanRating; gokou?: { lifetime?: DanRating; year?: DanRating } }
}
```

## V52 展示与联调

沿用现有接口。4K v3/v4 按 API line 展示，缺失时按版本和 mark 回退，v3 常规 95，其余已知档位 96。返回其他数值时记录 mismatch，禁止静默覆盖。前端不改写 status，不推断 MOD，不互相补算标准和后光。

FAIL 且准度达线时提示核查资格，INVALID_MOD 优先显示明确原因。服务端仍需核查历史认证来源、合格线及 MOD。若 PASS 无 play，保留合格状态并显示详情缺失。

本地开发时在玩家页 URL 加 ?danDebug=1，展开段位详情内的 API 区块查看当前轨道记录。请勿提交玩家原始数据。
回归测试使用 Node 22.13+ 或 24，运行 node --experimental-strip-types --test scripts/danDisplay.test.mjs。

## V53 段位概览

无需新增接口。按各轨道返回的有效记录计算合格数及总数，不根据 ACC 改判。最高段位按等级排序，时间轴仅列有日期的合格记录。best 沿用服务端对应轨道的有效最佳，首次详情缺失时仍可展示，首次详情存在时仅显示更高 ACC。

开发模式 ?danDebug=1 提供当前响应原文及仅含汇总计数的 dan-summary.json。统计按标准与后光分别计入记录数，同一段位可能计两次。字段未返回不能证明服务端未实现。原始数据可能包含个人信息，请勿公开提交。

## V54 标准与后光独立登记

先发布支持新枚举的前端，再按版本开关启用服务端。旧版前端会过滤未知状态。仅针对支持后光的段位。

1. 仅由服务端从可信历史或认证表判定。按 UID、系列、版本、整段 CID 校验归属，依据客户端映射判定，查原始 MOD 位、原始 ACC、完整通关标志与谱面版本。复用各版本实际规则。缺少证据时待核实，禁止把未查询或接口故障当作无记录。
2. 优先保留已有可信标准 PASS，即使详情丢失。确认无可验证标准合格且有已核验后光 PASS，才返回下例。禁止依据最高分、E 字母、客户端提交的状态或缺少 play 推断。旧接口的展示规则见 V56。
3. standard 不填后光 play/best。可在 standard.lastAttempt 保留真实标准 FAIL 或 Choke 详情。GOKOU_ONLY 计入综合 PASS 和最高段位，不生成标准成绩。无后光挑战时 gokou.status 为 NONE，禁止将 C 成绩复制为后光 FAIL。
4. 在排行榜最高分去重之前消费每条已验证成绩。按 (uid,series,version,cid,track) 分轨持久化，事务中按事件 ID 幂等处理，首次取最早有效通过，最佳取同轨最高有效 ACC。重复、乱序、并发和低分不得覆盖其他轨道。提交后刷新资料和段位缓存。旧认证标记需核查来源，无法追溯的标准成绩不伪造日期。仅有最高分接口无法完成补录。
5. 回归验收包括 E 99.72 后再打 C 96.57（Malody V 9th），两轨均 PASS，反序同理。非法 MOD、未知位、未完成或不匹配 CID 不可登记。只有后端能保存低分补录后才可上线重新挑战提示。沿用隐私权限。
 
示例为模拟数据。
```json
{"cid":113074,"label":"9th Dan","mark":"REG-09","standard":{"status":"GOKOU_ONLY","line":95,"reason":"NO_VERIFIABLE_STANDARD_RECORD"},"gokou":{"status":"PASS","line":95,"play":{"client":"Malody V","judge":"E","acc":99.72,"date":"2026-08-15","mods":[]}}}
```

## V55 列表展示

标题栏切换标准与后光。未合格筛选合并 FAIL 和 Choke，原始状态及单条展示不变。移除双栏进度卡，无新增接口要求。

## V56 合格资格合并，成绩分轨保存（优先于旧版展示约定）

每系列每 CID 返回一条记录。标准页 PASS 和最高段位采用 standard PASS 或 gokou PASS 的并集。已取得后光合格是 PASS 的子集，不能再相加。未合格、无记录均排除已后光合格的段位。时间轴仍按各轨道实际合格日期展示。
旧接口标准 FAIL、Choke 或 NONE 同时后光 PASS 时，仅显示已取得后光合格，不推断历史缺失，也不改写原始记录。只有服务端正式确认 GOKOU_ONLY 才提示重打。两轨均通过时标准栏展示标准成绩及后光标记，后光栏展示后光成绩。
无 MOD 必须接受，已确认无 MOD 返回空数组。字段缺失不等于空数组。Malody V 4K v3 全部及 v4 常规允许 C/D，v4 发狂允许 D 独立补录标准成绩，E 记录后光。旧客户端按既有映射。按原始精度核验，列表仅显示判定和 ACC，详情保留合格线。

## V58 段位 MOD 图标

顶部固定列出 Const、Flip、Dash、Rush、Random、Death。图标和单个 MOD 的分数倍率取自官网 ModIcons，Random 沿用 Luck 图标。此处不计算总倍率，不修改 ACC、状态或资格。
每一条 play 或 best 分别返回该次实际使用的 mods 字符串数组，例如 ["Flip","Dash"]。单项、后光和标准成绩不可互相借用。空数组表示确定无 MOD，旧数据缺失则不猜测。失败记录也应返回实际 MOD，包括不允许的 Slow 等。不能识别的名称保留文字。

## V59 后光来源及覆盖（优先于 V52、V56 的无详情兼容规则）

仅 4K v3/v4。Malody V（含 PC V）及移动端仅 E 可进入后光。旧 PC 4.3.7 原始 D 或 E 判可进入后光。先判客户端，再判原始判定。非后光尝试不作为后光 FAIL / Choke。符合后光判定但准度不够的真实尝试仍显示。无对应记录保留段位行，状态 NONE。

后端按 UID、系列、版本及实际 CID，使用权威的成绩替换事件和被替换记录 ID 判断覆盖。在 V 或移动端确实覆盖旧 PC 4.3.7 后，将被覆盖的旧记录从降档认证候选中移除，再重算两轨首次、最佳、失败尝试、单项、峰值及能力统计并刷新缓存。禁止从日期、ACC、同时存在两轨或登录设备推断覆盖。新成绩按自身客户端独立核验，不能继承旧判定。不要删除原始历史。

建议直接返回重算后的记录。过渡期可在每个被替换的旧 play、best 或 verifiedSource 上标记 legacy437Overwritten:true。没有 play 时，后端可在可信认证记录上返回 verifiedSource，例如 {"client":"Malody V","platform":"mobile","judge":"E"}。必须使用真实核验结果。没有来源证据时保留服务端认证状态，不补造分数。旧 client 为 4.3.7 且未提供 platform 时按 PE 解释（明确 PC 标识除外）。客户端仅能过滤已返回的记录，不能回查历史或重算服务器评级。


## V61 客户端兼容与认证展示（优先于 V59 冲突条款）

- 4.3.7 无可靠平台证据时按 PE 保留原判定。仅明确旧 PC 进行一次映射。
- 前端保留服务端 PASS、FAIL、Choke 及成绩；后光来源不一致时提示核实，不自行授予或撤销认证。PASS 缺少 play 或 verifiedSource 仍保留 PASS，不伪造明细。明确标记 legacy437Overwritten 的旧成绩继续按 V59 移除。
- 服务端必须按实际成绩独立核验标准及后光；不应将非后光尝试复制到后光轨道。若旧接口仍返回该记录，前端保留并提示核实。NONE 表示无对应挑战，不用于掩盖来源未知的记录。
- FAIL 达线不自动改 PASS；未知 MOD 不等于无 MOD。服务端需排查原始成绩 ID、认证成绩 ID、判定、平台、MOD 及 failReason。

## V63.1 定稿 · 4K v3 / v4 判定与上线

本节统一两版客户端映射及分轨方式，各版独立设置标准判定与 ACC 门槛。v4 开放由实际谱集配置控制。无需 pro 字段。6K、Ring、Catch 维持原认证规则，同步六项 MOD 白名单。

### 后端字段

GET /player/dan 的 standard、gokou、singles、lastAttempt 按各自成绩返回 line（百分数）、requiredJudge（等效最低档）、status。play、best、verifiedSource 使用同一来源定义。新核验的完整成绩必须提供以下信息，旧记录缺失时允许省略，严禁补造。

|字段|取值与含义|
|---|---|
|client / platform|规范输出 4.3.7、PE、Malody V。平台仅 pc、mobile 或省略。明确旧 PC 必须有平台证据。旧 PC 别名由后端归一，平台冲突待查。|
|judge / rawJudge|均为原始 A–E，二者必须相等，UI 展示原始档。|
|normalizedJudge|按下表映射一次。前端不据此二次降档。|
|scoreId / timestamp|真实成绩 ID（安全整数）、Unix 秒，关联覆盖事件及排序。|
|acc / mods|原始百分数，不按展示精度判断。解码后完整 MOD 数组，无 MOD 为 []。|
|legacy437Overwritten|仅有可信替换证据时为 true。新响应优先直接移除该候选。|

### 映射与分轨

|来源|原始 A|原始 B|原始 C|原始 D|原始 E|
|---|---|---|---|---|---|
|明确 PC 4.3.7|B|C|D|E|E|
|PE、平台不明的 4.3.7、Malody V（含 PC）|A|B|C|D|E|

等效 E 只进入后光轨。其余只进入标准轨，低于最低判定为 FAIL。旧 PC 原始 C 因等效 D，满足两版所有标准判定门槛。旧 PC 原始 D、E 均可获后光。真正未知来源待核实，不授予新增认证。后光 PASS 计入综合合格，不复制标准成绩。

|4K 段位|标准等效最低|后光等效|两轨 ACC ≥|
|---|---|---|---|
|v3 常规|C|E|95%|
|v3 发狂|C|E|96%|
|v4 常规|C|E|96%|
|v4 发狂|D|E|96%|

已核实归属、通关、合法 MOD、判定够档后，差值 0 < line − ACC ≤ 0.05 个百分点为 Choke，超过为 FAIL。非法 MOD 优先 INVALID_MOD。待核实、被覆盖是内部处理结果，不向 status 增加新枚举。后端更新 danAllowedModNames、来源核验、归一化及 danLineFor，删除旧 PC E 阻塞项。

### 历史重算和缓存

1. 保存旧规则版本和聚合快照。全量重算 v3/v4，不限于旧 PC 和 Death。单列 v3 常规 95% 至不足 96%、发狂等效 C、原高阶加成取消后的资格变动，验证 v4 不受影响。按 UID 范围分批读取完整原始事件，包含曾因 Death 或旧 PC E 被拒的成绩，不限于榜首。记录批次水位和缺失证据清单。
2. 按 UID、系列、版本、真实 CID 隔离，先按事件 ID 去重并关联权威替换记录，再按新规则分轨。按 timestamp、scoreId 升序选首次，最佳取最高有效原始 ACC，同分取最早。重新汇总单项、失败尝试、综合峰值、后光数和能力统计。缺失数据保留可信认证并排查。
3. 写入影子版本并补放水位后的新增事件。验证重跑幂等、顺序无关、合法低分补录、隐私隔离及新旧差异。异常时停止切换，保留原始数据。
4. 事务提交后切换规则版本，递增受影响 UID 的缓存代次，失效所有节点的 /player/dan、资料摘要及相关榜单。键包含规则版本、UID、权限范围、代次。读缓存前先鉴权。TTL 300 秒，不滑动续期。写入、覆盖、隐私调整后立即失效，不等 5 分钟。旧请求不得回填当前代次。失效失败持久化重试，期间绕过旧缓存。
5. 验收冷读、299.999 秒命中、300 秒重新加载、更新后立即可见、并发旧回填被丢弃。回滚时切回旧聚合并再次递增代次，补放增量。线上验证通过后才合并 UI。
