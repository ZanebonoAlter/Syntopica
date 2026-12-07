## Context

弹窗 `front/app/features/tags/components/console/LaneConstraintDialog.vue` 现状：

- 输入即搜（300ms 防抖，`GET /api/topic-tags/search?q=`，全库 `label ILIKE '%词%'`），`options` 在搜到结果时**只**装结果、零结果时才装一条「直接创建」。
- `submit()` 没有点选（`selection` 为空）直接返回；「添加」按钮 `:disabled="disabled || !selection"`；回车 `choose(activeIndex)` 在无高亮项（-1）时等于没按。
- 父层 `useLaneCorrection.addConstraint(term, mode, selection)` 只把行推进草稿，`selection` 唯一用途是草稿行上的「新建词」徽标；落库后的锚来源以接口返回为准。
- 后端 `resolveLaneConstraintAnchor`：先在本版块标签里找同名/同别名且有向量的，找到就复用，找不到才用裸词算——这条不在本次范围内，弹窗放开创建入口后它照常工作。

## Goals / Non-Goals

**Goals**

- 输入的词随时能直接创建，不用等「一条都搜不到」。
- 现有标签仍然优先：排在前面的照旧可点选；完全同名时自动按「用这条标签」走。
- 键盘路径不被打断：方向键能走到「直接创建」，回车没高亮项就是提交。

**Non-Goals**

- 不改后端锚向量的复用范围；不做系统自动生成主体词；不改新建泳道模式的辅助标签块；不改草稿 + 保存流程。

## Decisions

### D1. 「直接创建」由 `options` 统一拼在末项，只有同名结果已存在时才省掉

- **结论**: 下拉展开且输入非空时，`options` = （搜索完成时的）结果列表 + `{ label: 输入词, tag: null }`；结果里有完全同名标签时不再追加这一项。搜索中 / 搜索失败时结果为空，列表里就只有这一项。
- **落点**: `front/app/features/tags/components/console/LaneConstraintDialog.vue:options`
- **取舍**: 否决「零结果才给创建项」（现状）——把「模糊搜索有没有命中」当成「有没有可用的辅助标签」，而模糊搜索几乎总有命中，创建入口等于不存在；否决「搜索失败时才放开」——有结果时用户照样可能要建自己的词（用户截图正是这种情况）。

### D1b. 失焦只收下拉、不丢已完成的搜索结果

- **结论**: `dismissSearch()` 不再清 `results`（只关下拉、清高亮、`generation++` 作废在途请求）；`results` 只在发起新一轮搜索（`queueSearch()`）与 `clearForm()` 时清空。
- **落点**: `front/app/features/tags/components/console/LaneConstraintDialog.vue:dismissSearch`
- **取舍**: 否决「在「添加」按钮上加 `@mousedown.prevent` 保住焦点」——用户用 Tab 移到按钮再按空格/回车照样会失焦，只堵鼠标一条路；否决「另存一份同名命中」——多一份状态要同步，不如让已完成的结果活到下一次搜索。来源：review R-1（鼠标按下按钮时输入框先失焦，同名判定被清空后错标「新建词」）。

### D2. 提交判定：显式点选 > 同名结果 > 新建

- **结论**: `submit()` 里 `selection` 为空时，在 `results` 里找与输入词同名（trim + 小写相等）的标签：找到按 `'tag'`，找不到按 `'new'`。
- **落点**: Scenario「输入词与现有标签同名时按选中处理」
- **取舍**: 否决「不点选默认取首条结果」——首条是文章数最多的模糊匹配，输入「冲突」时首条是「内心冲突」，回车即误选长事件标签（用户 2026-12-07 在两种形态里没选它）；否决「不点选一律新建」——同名时会错标「新建词」，和「有辅助标签优先用」相悖。

### D3. 「添加」可用条件放宽为「输入非空」，回车无高亮项走提交

- **结论**: 按钮 `:disabled="disabled || !term.trim()"`；回车在有高亮项时 `choose(activeIndex)`，否则调 `submit()`。
- **落点**: `front/app/features/tags/components/console/LaneConstraintDialog.vue:submit` 与模板里的回车分支（`onSearchKeydown`）
- **取舍**: 否决「只加创建项、按钮仍须点选」——用户还是得多点一下，且搜索中 / 搜索失败时列表里明明有创建项却按不动，状态难解释；统一成「输入非空即可」最直白。

### D3b. 方向键只在搜索完成后移动高亮

- **结论**: `searchState !== 'ready'` 时方向键直接返回、不产生高亮；高亮只可能存在于 ready 态，而任何离开 ready 态的路径（新搜索 / 失焦 / 清表单）都会走 `dismissSearch()` 把 `activeIndex` 归 -1。
- **落点**: `front/app/features/tags/components/console/LaneConstraintDialog.vue:onSearchKeydown`
- **取舍**: 否决「按选项身份（标签 id / 创建项）记录高亮」——多一套键控高亮逻辑，只为堵一个时序；否决「结果返回时把高亮重置」——搜索中明明高亮过创建项，结果一回来高亮凭空消失更难解释。ready 前唯一可达的「直接创建」靠回车 / 「添加」照样能提交，不让方向键可达没有损失。来源：review R-2（搜索中高亮了创建项，结果返回后下标 0 变成首条标签，回车选错词）。

### D4. 规范里写反的「逐条即时落库」整条退役后重写（不改代码）

- **结论**: 旧 requirement「辅助标签约束的弹窗入口」REM掉（Reason / Migration 写明），拆成两条 ADDED：「入口与草稿保存」按 2026-12-05 起的实际行为写（进草稿、右栏顶部「保存」统一落库、失败项保留在草稿并提示），「优先现有标签并常驻直接创建」承载本次新契约。
- **落点**: Scenario「增删进草稿并在保存后回显计数」
- **取舍**: 否决「MODIFIED 整块改写」——旧场景标题「增删即时落库并回显计数」本身写反了，而校验器不允许 MODIFIED 丢场景，留着错标题比换标题更糟；也否决「不碰旧句、只 ADDED」——那会让主 spec 继续自相矛盾。

## 核心逻辑（伪代码）

```ts
sameName(a, b) = a.trim().toLowerCase() === b.trim().toLowerCase()

options:
  typed = term.trim()
  if (!expanded || !typed) return []
  list = (searchState === 'ready') ? results.map(tag => ({ label: tag.label, tag })) : []
  if (results.some(tag => sameName(tag.label, typed))) return list   // 同名已在列表里，不重复给创建项
  return [...list, { label: typed, tag: null }]                     // 「直接创建」常驻末项

dismissSearch():          // 失焦 / Esc / 选定后都会走
  generation++              // 作废在途请求
  searchState = 'closed'; activeIndex = -1     // 不清 results：已完成的同名证据留到下一次搜索

queueSearch():
  dismissSearch()
  if (!canSearch || !query || selection || composing) return
  results = []; searchState = 'loading'        // 结果只在这里和 clearForm() 清空

submit():
  value = term.trim()
  if (!value || !canSearch) return            // 弹窗没开 / 读取中 / 读取失败 / 只读：不提交
  if (rows.some(row => row.term === value)) { duplicate = true; return }
  pick = selection                            // 显式点选优先：'tag' | 'new'
       ?? (results.some(tag => sameName(tag.label, value)) ? 'tag' : 'new')
  emit('add', value, mode, pick)
  clearForm()

onSearchKeydown(ArrowUp / ArrowDown):
  if (searchState !== 'ready') return           // 搜索中 / 失败：不产生高亮，避免结果返回后高亮换位
  （ready 时按原逻辑在 options 里轮转，含末项「直接创建」）

onSearchKeydown(Enter):
  if (!expanded) 走表单默认提交 → submit()
  else if (activeIndex >= 0) choose(activeIndex)   // 选中高亮项（含末项「直接创建」）
  else submit()                                    // 无高亮项 = 未点选提交

边界:
- 输入变化 → 清空点选并重新搜索（results 清空）→ 搜索中列表只有「直接创建」
- 失焦（点「添加」前鼠标按下）→ dismissSearch：下拉收起、results 保留 → 随后 submit 仍能判同名
- 搜索失败 → results 为空、状态文案提示可直接创建；提交的是裸词，后端照常解析锚
- 搜索中按方向键 → 无高亮；结果返回后回车 = 未点选提交，不会被首条标签替换
- 输入为空 → 按钮禁用、列表为空
- 拼字输入（composition）期间不搜索、不响应回车（沿用现状）
```

## Risks / Trade-offs

- **点「添加」时输入框先失焦**（review R-1）：失焦只收下拉、不清已完成的搜索结果，同名判定不受影响；否则鼠标一点就错标「新建词」。
- **搜索中按方向键**（review R-2）：搜索完成前不产生高亮，结果返回后不会出现「高亮从创建项跳到首条标签」的换位。
- **回车不点选 = 新建，会不会误建？** 只有完全同名才会自动按标签走；「包含」关系（「冲突」对「内心冲突」）不会自动选中，所以回车永远提交用户亲手输入的词，不会偷偷换成别的标签名。
- **搜索失败也能创建**：搜索只是帮用户挑现成标签名的辅助，提交后后端仍按本版块同名标签解析锚——失败不该把人堵死。代价是失败态下用户看不到候选，文案已提示可直接创建。
- **同名判定只看本次搜索结果**：搜索失败时同名标签查不到，会按新建走并标「新建词」；落库后锚来源以接口返回为准，草稿徽标只是临时标记，不影响结果。
- **新建泳道模式的辅助标签块没有搜索**：那边本来就是纯手输、可以直接创建，不存在本次修的门槛；两处体验不一致是既有现状，不在本次范围。
