# 取り込み用 JSON(schema v2)の最小例

「設定 → 帳簿を開く / 帳簿ファイルを取り込む(置き換え)」で読める帳簿ファイルの書き方。外部ツールで帳簿データを作るときの参照用。
読込時に `Calc.validateLedger`(`app.name === "pta-kaikei"`, `schemaVersion ≤ 2`)→ `Calc.normalize`(欠けたフィールドの補完・型の正規化・v1 からの移行)が走るので、**必須なのは下の「最小骨格」だけ**で、他は省略可。

## 最小骨格

```json
{
  "schemaVersion": 2,
  "app": { "name": "pta-kaikei", "version": "1.4.0" },
  "org": { "name": "○○小学校PTA", "fiscalYearLabel": "2026年度", "startDate": "2026-04-01", "endDate": "2027-03-31" },
  "funds": [{ "id": "general", "name": "一般会計", "type": "general" }],
  "categories": [{ "id": "c_act", "side": "expense", "name": "活動費", "order": 1 }],
  "accountsChart": [
    { "id": "a_gyoji", "code": "201", "side": "expense", "fundId": "general", "categoryId": "c_act", "name": "行事費", "active": true, "order": 1 },
    { "id": "a_shomo", "code": "202", "side": "expense", "fundId": "general", "categoryId": "c_act", "name": "消耗品費", "active": true, "order": 2 },
    { "id": "a_kaihi", "code": "101", "side": "income", "fundId": "general", "categoryId": null, "name": "会費", "active": true, "order": 3 }
  ],
  "bankAccounts": [
    { "id": "b_futsu", "name": "○○銀行 普通", "kind": "ordinary", "openingBalance": 100000, "memo": "" },
    { "id": "cash", "name": "現金(手許金)", "kind": "cash", "openingBalance": 5000, "memo": "" }
  ],
  "advancePeople": [{ "id": "p_a", "name": "立替者A", "affiliation": "3年2組 学級委員" }],
  "budget": {}, "entries": [], "advances": { "settlements": [] }, "reconciliations": [], "tombstones": []
}
```

- `id` は帳簿内で一意な任意の文字列(自分で付けてよい)。伝票は `id` で科目・口座・立替者を参照する。
- `kind` は `ordinary | fixed | cash`。`side` は `income | expense`。

## 伝票(`entries[]`)の形

```
Voucher = { id, no, date, type, payment, bankAccountId, toBankAccountId, advance, desc, receipt, memo, lines, amount }
Line    = { id, fundId, accountId, detailId, amount, desc }
```

- `type`: `income | expense | transfer | settlement`。`payment`: `bank | advance | none`(`none` は収入のみ)。
- `lines`: 収入・支出は 1 本以上。振替と立替精算の出金伝票は `[]`。
- `amount`: 伝票合計。`lines` があれば読込時に合計で上書きされるので省略可。振替・立替精算は**必須**(ここが金額)。
- `no`: `V-0001` 形式。省略すると日付順に自動採番。

### 1. 口座払いの支出(明細 1 本)

```json
{ "id": "v1", "no": "V-0001", "date": "2026-05-10", "type": "expense", "payment": "bank", "bankAccountId": "cash",
  "desc": "○○文具店 コピー用紙", "receipt": true, "memo": "",
  "lines": [{ "id": "v1l1", "fundId": "general", "accountId": "a_shomo", "detailId": null, "amount": 1200, "desc": "A4 コピー用紙" }] }
```

### 2. 複数行(1 レシートに科目 2 つ)+ マイナス行(値引き)

```json
{ "id": "v2", "no": "V-0002", "date": "2026-06-12", "type": "expense", "payment": "bank", "bankAccountId": "b_futsu",
  "desc": "○○ストア 運動会の買い出し", "receipt": true, "memo": "レシート 1 枚",
  "lines": [
    { "id": "v2l1", "fundId": "general", "accountId": "a_gyoji", "detailId": null, "amount": 32000, "desc": "参加賞" },
    { "id": "v2l2", "fundId": "general", "accountId": "a_shomo", "detailId": null, "amount": 8500, "desc": "ガムテープ・ゴミ袋" },
    { "id": "v2l3", "fundId": "general", "accountId": "a_gyoji", "detailId": null, "amount": -500, "desc": "クーポン値引き" }
  ] }
```

- マイナス行は許容される(伝票合計 40,000)。画面のフォームからは 1 円以上しか入力できないが、取り込みでは通る。合計が 0 以下の伝票は作らない。
- `detailId` は予算行の内訳 `budget.<fundId>.<side>[].details[].id` を指す(任意。無ければ `null`)。

### 3. 立替(未精算)

```json
{ "id": "v3", "no": "V-0003", "date": "2026-05-15", "type": "expense", "payment": "advance", "bankAccountId": null,
  "desc": "第1回役員会 お茶", "receipt": true, "memo": "",
  "advance": { "person": "立替者A", "personId": "p_a", "status": "unsettled", "settledDate": null, "settledBankAccountId": null, "settlementId": null },
  "lines": [{ "id": "v3l1", "fundId": "general", "accountId": "a_gyoji", "detailId": null, "amount": 2640, "desc": "" }] }
```

- 口座残高は動かず「未精算立替」に積まれる(整合チェック: 口座残高合計 = 繰越金 + 未精算立替)。
- `personId` は `advancePeople[].id`(任意。名簿にない人は `null` で `person` の名前だけ)。

### 4. 立替(精算済)+ 精算書 + 出金伝票 — 3 点セットで入れる

精算済みを JSON から直接入れるときは、次の **3 つ全部**が必要。欠けると「未精算に戻る」「口座残高が合わない」「精算書に金額が出ない」のいずれかになる。

```json
"entries": [
  { "id": "v4", "no": "V-0004", "date": "2026-06-12", "type": "expense", "payment": "advance", "bankAccountId": null,
    "desc": "運動会 景品", "receipt": true, "memo": "",
    "advance": { "person": "立替者A", "personId": "p_a", "status": "settled", "settledDate": "2026-06-25", "settledBankAccountId": "b_futsu", "settlementId": "s1" },
    "lines": [{ "id": "v4l1", "fundId": "general", "accountId": "a_gyoji", "detailId": null, "amount": 58900, "desc": "" }] },

  { "id": "v5", "no": "V-0005", "date": "2026-06-25", "type": "settlement", "payment": "bank", "bankAccountId": "b_futsu", "toBankAccountId": null,
    "amount": 58900, "lines": [], "desc": "立替精算 立替者A(No.2026-001)", "receipt": false, "memo": "", "advance": null, "settlementId": "s1" }
],
"advances": { "settlements": [
  { "id": "s1", "no": "2026-001", "person": "立替者A", "affiliation": "3年2組 学級委員", "entryIds": ["v4"],
    "createdAt": "2026-06-20", "requestDate": "2026-06-20", "period": { "from": "2026-06-12", "to": "2026-06-12" },
    "approvals": [{ "role": "会計", "checked": true, "date": "2026-06-22" }, { "role": "会長", "checked": true, "date": "2026-06-23" }],
    "settledDate": "2026-06-25", "settledBankAccountId": "b_futsu", "payoutEntryId": "v5" }
] }
```

| 要素 | 必須フィールド | 役割 |
|---|---|---|
| 立替伝票 `v4` | `advance.status = "settled"`, `advance.settledDate`, `advance.settledBankAccountId`, `advance.settlementId = "s1"` | 支出実績(発生日で計上)。`settled` なので未精算一覧に出ない |
| 出金伝票 `v5` | `type = "settlement"`, `amount`(= 精算書合計), `bankAccountId`, `settlementId = "s1"`, `lines = []` | 口座残高を減らす(通帳の 1 行)。支出実績には**含めない**(二重計上防止) |
| 精算書 `s1` | `entryIds = ["v4"]`, `settledDate`, `settledBankAccountId`, `payoutEntryId = "v5"` | 画面の精算書一覧・請求書/受領書の印刷。`requestDate`(請求日)と `affiliation`(氏名／所属)は印刷に使う(省略時は `createdAt` / 空欄) |

- 整合: `v5.amount` = `v4` の伝票合計(複数伝票を 1 精算書にまとめた場合はその合計)。
- 未精算のまま精算書だけ作ってある状態(承認待ち)は、`v4.advance.status = "unsettled"`、`settlementId = "s1"`、`s1.settledDate = null`、`v5` なし。
- `s1.entryIds` が 1 件だけなら、アプリの「日々の記録」の伝票フォーム(精算ブロック)から精算済/未精算を切り替えられ、出金伝票 `v5` は自動で作成・更新・削除される(1伝票=1精算書)。`entryIds` が 2 件以上(まとめ精算)なら「立替」タブで扱う。`s1.formIssued`(精算書を作成した、省略可・既定 false)は伝票フォームのチェック欄。一覧では `v5` は `v4` の下の従属行「↳ 精算 …」として表示される(独立行には出ない。CSV には出る)。

### 5. 振替(口座間の移動。明細行なし)

```json
{ "id": "v6", "no": "V-0006", "date": "2026-08-20", "type": "transfer", "payment": "bank",
  "bankAccountId": "b_futsu", "toBankAccountId": "cash", "amount": 30000, "lines": [], "desc": "小口現金の補充", "receipt": false, "memo": "", "advance": null }
```

### 6. 前年度繰越金(期首残高に含まれる収入。口座を動かさない)

```json
{ "id": "v0", "no": "V-0000", "date": "2026-04-01", "type": "income", "payment": "none", "bankAccountId": null,
  "desc": "前年度繰越金", "receipt": false, "memo": "",
  "lines": [{ "id": "v0l1", "fundId": "general", "accountId": "a_kurikoshi", "detailId": null, "amount": 105000, "desc": "" }] }
```

(`a_kurikoshi` は `isCarryover: true` の収入科目。金額 = 口座の `openingBalance` 合計にすると整合チェックが「一致」になる)

## 取り込み後に確認すること

1. ホームの警告一覧に「不完全な伝票」が出ていないか(id の綴り違い・存在しない科目/口座を参照していると出る。理由つきで一覧→クリックで修正できる)。
2. 「予算実績対比(決算)」の整合チェックが「一致」か。
3. 立替タブで精算済み/未精算の件数が意図どおりか。
