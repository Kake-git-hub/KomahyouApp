// 開発ダッシュボード(開発者画面)に出す【進行中テーマの台帳】= この 1 ファイルが唯一の正本。
// 正本仕様: docs/spec-developer-report.md §E-3。起点は途中作業の洗い出し docs/review-2026-09-25-work-in-progress-inventory.md。
//
// ★何を載せるか(2026-10-30 オーナー指示「開発ダッシュボードは機能の実装がまだのものや、開発・テスト教室だけしか実施していない機能、
//   やるべきこと(確認リスト以外で)などをわかり易い文章で表示して」)
//   - 開発・テスト教室だけで動いている機能(機能フラグが全教室でないもの)
//   - やること(オーナーの判断・作業、Claude の作業)
//   - まだ作っていないもの(計画だけ・保留)
//   を **1 テーマ 1 行**で持つ。終わったテーマは**すぐ消す**(git 履歴に残る)。確認リストの結果待ちだけの話は載せない
//   (確認リストパネルが正本・ダッシュボードと重複させない)。
//
// ★書き方(オーナー指示 2026-10-30「わかり易い文章で」・長さはテストで固定)
//   - title … 何のことか一目で分かる名前。社内用語・記号(P-9・Q40・tp-51 など)を入れない。
//   - summary … 何をするもの／今どうなっているかを 1〜2 文。専門用語は避ける。
//   - nextAction … 次に「誰が」「何を」するかを 1 文。
//   - notes … 経緯・決定記録・ファイル名など Claude 向けの詳しいメモ(任意・画面では「くわしく」で開く)。
//
// ★いつ更新するか(CLAUDE.md「進行中テーマ台帳を更新する」)
//   - 機能フラグの scope を変えた(昇格した)・ブランチをマージした・保留を解除した・済んだ → その行を書き換えるか消す。
//   - 新しい先行機能・作りかけの作業・オーナー判断待ちが生まれた → 行を足す。
//   - 機能フラグと紐づく行は、フラグの scope と stage が食い違うと developmentStatusLedger.test.ts が落ちる
//     (昇格したのに「開発用教室で先行中」のまま残るのを防ぐ)。
//
// このファイルは純データのみ(import は型と featureRollout のキー型だけ)。DOM / ネットワークには触らない。

import type { FeatureRolloutKey } from './featureRollout'

/**
 * テーマの段階。
 *  - development-only … 開発用教室(検証用教室)だけで動いている先行機能。次は確認 or 昇格判断。
 *  - awaiting-checklist … 実装済みで、確認リストの結果(OK/要改善)だけを待っている(ダッシュボードには出さない)。
 *  - awaiting-owner … 実装や調査は済んでいて、オーナーの判断・作業を待っている。
 *  - in-progress … 作りかけ(未マージのブランチなど)。
 *  - planned … 計画・仕様はあるが未着手。
 *  - on-hold … オーナー判断で保留(再開条件つき)。
 */
export const DEVELOPMENT_STATUS_STAGES = ['development-only', 'awaiting-checklist', 'awaiting-owner', 'in-progress', 'planned', 'on-hold'] as const
export type DevelopmentStatusStage = (typeof DEVELOPMENT_STATUS_STAGES)[number]

export const DEVELOPMENT_STATUS_STAGE_LABELS: Readonly<Record<DevelopmentStatusStage, string>> = {
  'development-only': '開発用教室で先行中',
  'awaiting-checklist': '確認リスト結果待ち',
  'awaiting-owner': 'オーナー判断待ち',
  'in-progress': '作りかけ',
  planned: '未着手',
  'on-hold': '保留',
}

/** 次の一手を持っている人。 */
export type DevelopmentStatusWho = 'owner' | 'claude'

export const DEVELOPMENT_STATUS_WHO_LABELS: Readonly<Record<DevelopmentStatusWho, string>> = {
  owner: 'オーナー',
  claude: 'Claude',
}

/** 画面で読みやすい長さの上限(テストで固定。超えたら notes へ移す)。 */
export const DEVELOPMENT_STATUS_TEXT_LIMITS = { title: 40, summary: 140, nextAction: 110 } as const

export type DevelopmentStatusEntry = {
  /** 一意の識別子(英小文字とハイフン)。 */
  id: string
  /** 画面に出す短い名前(社内用語・記号を入れない)。 */
  title: string
  stage: DevelopmentStatusStage
  /** 次の一手を持っている人。 */
  who: DevelopmentStatusWho
  /** 何をするもの／今どうなっているか(1〜2 文・平易に)。 */
  summary: string
  /** 次に誰が何をするか(1 文)。 */
  nextAction: string
  /** 経緯・決定記録・関係ファイルなど詳しいメモ(任意・画面では「くわしく」で開く)。 */
  notes?: string
  /** 紐づく機能フラグ(featureRollout.ts のキー)。scope と stage の整合はテストで固定。 */
  featureKeys?: readonly FeatureRolloutKey[]
  /** 根拠(docs のパス・Issue 番号・ブランチ名など)。`Issue #N` の形で書くと画面が Issue へのリンクにする。 */
  references: readonly string[]
  /** この行を最後に見直した日(YYYY-MM-DD)。 */
  updatedOn: string
}

export const DEVELOPMENT_STATUS_LEDGER: readonly DevelopmentStatusEntry[] = [
  // ── 開発・テスト教室だけで動いている機能 ───────────────────────────────────
  // 2026-11-08: 確認リストが全部 OK になり、オーナー指示「開発・テスト教室だけで動いている機能の 4 件を全教室展開して」で
  // テンプレ差分反映(templateDiffApply)・保護者向けQR(parentPortalQr)・講習の日程公開(lectureSchedulePublishToggle)・
  // 講師専用の特別講習(teacherOnlySpecialSession)を全教室へ昇格(v1.5.711・サーバーの PARENT_PORTAL_BASE_SCOPE も同じ push)。
  // 消した 4 行は git 履歴の v1.5.710 時点を参照。次の先行機能はここへ足す。
  // 2026-12-04: 分割保存の段階 C(変わった所だけ送る・weeklySplitDeltaSave)を開発用教室・テスト教室で先行。
  {
    id: 'classroom-snapshot-capacity',
    title: '保存をもっと速くする(変わった所だけ送る)',
    stage: 'development-only',
    who: 'owner',
    summary: '保存のとき変わった所だけ送り、保存時間を約 18 秒から数秒にする。開発用教室とテスト教室だけで試している。',
    nextAction: '開発用教室の確認は合格した。オーナーが、全教室へ出すかを決める。',
    notes: '2026-12-23: 確認リスト ds-1 は OK(12/4)。12/23 の保存 7 件を save-attempts-report で判定し、すべてよし(普段の差分 5 件・最大 66.2KB・通信の中央値 1347ms・食い違い 0・失敗 0)。週単位の分割保存は段階 B まで全教室(v1.5.656)。2026-12-04: 段階 C の保留を解除(docs/plan-2026-12-04-weekly-split-delta-save.md)。サーバーの受け口は v1.5.742 で全教室、端末の差分送信はフラグ weeklySplitDeltaSave(開発用教室・テスト教室だけ・v1.5.743)。確認は確認リスト ds-1(操作だけ)と、Claude が tools/save-attempts-report.mjs --workspace main --classroom v8OZ7zH8vONNHjjYVcR1 で saveAttempts を読む判定(普段の差分の保存〔週の部品 2 個以下〕の送った量 300KB 以下・保存の通信の合計(端末)の中央値 5 秒以内・食い違いのあと同じ saveId で成功・失敗の残りなし)。段階 D(古い週の整理)は別の行 snapshot-old-weeks-archive。spec-save-restore §9・INV-14。',
    featureKeys: ['weeklySplitDeltaSave'],
    references: ['docs/plan-2026-12-04-weekly-split-delta-save.md', 'docs/spec-save-restore.md §9', 'docs/spec-invariants.md INV-14', 'tools/save-attempts-report.mjs'],
    updatedOn: '2026-12-23',
  },
  {
    id: 'template-conflict-v2',
    title: 'テンプレ反映の古い説明を畳み、机の対応付けを 1 か所にまとめる',
    stage: 'planned',
    who: 'claude',
    summary: 'テンプレ反映の新しい規則(出自の印・2 行・講師の休み・丸ごと振替の付け替え)は 11/8 に全教室へ出した。残りは、置き換えた古い説明を「旧仕様」として畳むことと、管理データと盤面の机の対応付けが 3 か所に分かれているのを 1 つにまとめる内部の整理。',
    nextAction: 'Claude が古い説明を畳む。机の対応付けは、次にテンプレ周りを直すときに 1 か所へまとめる(急がない)。',
    notes: '2026-11-05 オーナー決定で §H(Q21〜Q42・決定記録 66 本)を docs/spec-template-conflict-v2.md に置き換え、段 1〜段 5 を v1.5.689〜v1.5.710 で開発用/テスト教室に出した(確認リスト v2-1〜v2-6・se-1〜se-10・mg-1/mg-2 OK)。2026-11-08 オーナー指示で templateDiffApply を all-classrooms へ(全教室昇格前の必須だった Q33-1=旧版タブのすき間は版が揃うまでの一時的なもの＝反映後のハードリロードで潰す・N-1=フラグを戻したときの保留の保護は 2026-11-08 に塞いだ(保留のある教室は OFF でも第 2 版・resolveTemplateDiffApplyActive)・既知の穴=同名講師の不動点は it.todo のまま)。残り: (1) spec-template-behavior.md §H を「旧仕様(2026-11-05 まで)」として畳み spec-template-conflict-v2.md を正本にする(§H の冒頭に注記は済み・本文の畳み込みは未)。(2) 監査(2026-11-06)の中期課題: 管理机↔盤面の机の対応付けが mergeManagedWeek・resolveBoardDeskIndexForManagedDesk・resolveAnchorCandidates(templateDeskOrderRestore)の 3 か所に分かれているので 1 つの権威関数へまとめる(6793374 型の食い違いを防ぐ)。(3) it.todo: 付け替えの移した先 D\' の休日設定・別の日へ動かして戻す往復・移した先から別の週へ動かした場合の暗黙の抑止キー。',
    references: ['docs/spec-template-conflict-v2.md', 'docs/spec-template-behavior.md §H(旧仕様)', 'src/components/schedule-board/templateDiffApply.ts', 'src/components/schedule-board/templateDeskOrderRestore.ts'],
    updatedOn: '2026-11-08',
  },
  // 2026-12-04: 学年ごとの講習期間(オーナー確定 Q1〜Q5)。作業 1〜6 を実装し、フラグ lectureGradePeriods(development-only)で開発用教室・テスト教室に先行。
  {
    id: 'lecture-grade-periods',
    title: '学年ごとの講習期間',
    stage: 'development-only',
    who: 'owner',
    summary: '1 つの講習の中で、学年ごとに期間を変えられる。中3 だけ延ばす、など。開発用教室とテスト教室で先に使える。',
    nextAction: 'オーナーが確認リストの学年ごとの期間の項目を見る。OK なら春期講習を作る前(2 月中旬まで)に全教室へ出す。',
    notes: '2026-12-23: gp-1 の要改善(学年の行に月送りが無い)を直した(v1.5.773)。gp-1〜gp-6 の結果待ち。2026-12-04 オーナー確定(Q1 案 A=標準の期間＋学年ごとの行・Q2 講習の開始日の学年・Q3 伸ばすときは確認と一覧だけ・Q4 講師は全体の期間・Q5 つなぎ機能は 2 段で撤去)。仕様 spec-special-session-submission §A-2、計画 docs/plan-2026-12-04-lecture-grade-periods.md(全 6 作業・実装済み)。作業 1: 型と純関数 lectureGradePeriods.ts。作業 2: 作成・編集欄・一覧の添え書き・Excel(列は増やさず開始日・終了日=標準の期間)・フラグ lectureGradePeriods(作成・編集欄だけ・読む側はデータで決まる)。作業 3: 未消化講習・自動割振・警告・振替も同時に。作業 4: 提出用QR(期間の書き直し・伸ばすときの確認)。作業 5: 生徒日程表。作業 6: 発行済みQRの書き直しの前回の記録を教室ごとに・休校日の色・確認リスト gp-1〜gp-5。全教室へ出すときはフラグの scope を all-classrooms にするだけ(読む側はデータで決まる)。Functions・ルールの変更なし。INV-09/07/06/02/04/08。',
    featureKeys: ['lectureGradePeriods'],
    references: ['docs/spec-special-session-submission.md §A-2', 'docs/plan-2026-12-04-lecture-grade-periods.md', 'src/components/special-data/lectureGradePeriods.ts'],
    updatedOn: '2026-12-23',
  },

  // 2026-12-17: 同席不可(生徒と講師の 1 対 1)。オーナー確定 D1〜D13。フラグ noCompanionSeat(development-only)で開発用教室・テスト教室に先行。
  {
    id: 'no-companion-seat',
    title: '同席不可（1 対 1 の机）',
    stage: 'development-only',
    who: 'owner',
    summary: 'テンプレで空いている席に「同席不可」を置くと、その机にはもう 1 人の生徒を手でも自動割当でも置けなくなる。開発用教室とテスト教室で先に使える。',
    nextAction: 'オーナーが開発用教室の確認リストで、同席不可の残り 3 つの項目を確かめる。',
    notes: '2026-12-23: 確認リスト nc-1・nc-5 は OK。残りは nc-2〜nc-4。仕様 docs/spec-template-conflict-v2.md §11、計画 docs/plan-2026-12-17-no-companion-seat.md。印はテンプレの通常授業 1 件に付ける(生徒の項目 noCompanion)。判定は src/components/schedule-board/noCompanion.ts の関数だけ。フラグは置く・解除するボタンだけを出し分け、席を閉じる判定はデータで決まる。Functions・ルールの変更なし。INV-02/03/06/09/10/12/13。',
    featureKeys: ['noCompanionSeat'],
    references: ['docs/spec-template-conflict-v2.md §11', 'docs/plan-2026-12-17-no-companion-seat.md', 'src/components/schedule-board/noCompanion.ts'],
    updatedOn: '2026-12-23',
  },

  // ── オーナー判断待ち ───────────────────────────────────────────────────────
  {
    id: 'checklist-auto-prep',
    title: '確認リストの準備をアプリが自動で作る',
    stage: 'development-only',
    who: 'owner',
    summary: '確認リストの「準備する」を押すと、体験や講師を置き、確認用の生徒や講師をテンプレに登録して保存するところまでアプリが行う。「後片づけ」で消せる。結果の文は短く、日付と名前は項目の文に出る。開発用教室とテスト教室だけ。',
    nextAction: 'オーナーが確認リストで、新しく準備を付けた項目を試す。',
    notes: 'フリーメモ 20261105-190026128・20261105-190336460(v1.5.689)。2026-11-06 オーナー選択: 案 C(段階導入)。計画 docs/plan-2026-11-06-checklist-auto-prep.md・仕様 spec-developer-report §E-2-4。第 1 段(v1.5.692): v2-1・tp-64 に autoPrep。純関数 checklistPrep.ts(置き場・操作・結果文)、一過性リクエスト checklistPrepRequest(App → ScheduleBoardScreen・Issue #46 同型・10 秒の保険タイマー・教室切り替えで取りやめ)、commitWeeks を 1 回通す(保存は手動)。会計中立(体験・メモ・手置き講師だけ・INV-06)。本番 3 校にはパネルも処理も出ない(isActingDevelopmentClassroom の二重ガード)。第 2 段(v1.5.694): tp-64 の準備がテンプレ登録と保存まで進み、後片づけ(ap-3)を足した。関数は checklistPrepTemplate.ts の ensureChecklistPrepStudents・assignChecklistPrepTemplateStudents・cleanupChecklistPrepBoard・removeChecklistPrepTemplateStudents、App の checklistPrepRequest(kind prep/cleanup)。次の段の候補: tp-71(同じ日の別の時限へ動かす)・v2-6(振替＝休み→在庫から配置・会計を伴う)・v2-3。v1.5.692 の確認(受付 20261105-234703564)で ap-1 OK・メモ「やることも手順ごとに準備と同じように自動化して」「準備ボタンは項目の左側に」→ ボタンの位置は v1.5.693 で直した(ap-2)。やることの自動化は懸案(確かめたい操作そのものを機械が行うと画面の不具合を見逃す・テンプレ保存の自動化は重い・項目ごとに専用の処理が要る)を示し、2026-11-06 オーナー選択: データ作りだけ自動化・テンプレ保存まで自動(確認画面と保存前 PDF は出さず詳細は結果の文へ)・確認用の生徒を名簿に作る・後片づけボタン・まず tp-64 だけ(仕様 spec-developer-report §E-2-4-2)。v2-1 は OK で確認リストから外したが準備の処理は残す。第 3 段(v1.5.696・2026-11-07 オーナー指示「他のテンプレにも準備するを適用して」): tp-59・tp-69・tp-70 に新しい置き方(テンプレの空き机へ講師も登録・印 checklistPrepTeacherId)、mn-1・tp-66 は tp-64 と同じ置き方。tp-64 は OK で外したが処理は残す。後片づけを各項目の準備の行にも出した(ap-3)。計画 docs/plan-2026-11-07-checklist-auto-prep-stage3.md・仕様 §E-2-4-3。第 4 段(v1.5.697・オーナー回答 2026-11-07): tp-71・tp-72・tp-75・v2-3・v2-6。確認用の生徒に限り休み・振替・移動を準備で行う(checklistPrepSequence.ts)。v2-5 は付けない。第119版(2026-11-07 オーナー指示「など細かい事象説明は不要。今のシンプルにした文に、いつの誰を追記して」): 成功の結果の文を 2 行にし、facts を項目の文の {{prep:キー}} へ差し込む(仕様 §E-2-4-4・確認リスト ap-4)。',
    references: ['docs/plan-2026-11-06-checklist-auto-prep.md', 'docs/spec-developer-report.md §E-2-4', 'src/components/schedule-board/checklistPrep.ts', 'src/components/developer-report/VerificationChecklistPanel.tsx'],
    updatedOn: '2026-11-07',
  },

  // ── やること(オーナー) ──────────────────────────────────────────────────────
  {
    id: 'template-duplicate-save-guard',
    title: '日大前校のテンプレで同じ生徒が 2 か所にいる(金曜 3限)',
    stage: 'awaiting-owner',
    who: 'owner',
    summary: '日大前校のテンプレの金曜 3限で、机 4 と机 7 に同じ生徒が入っている。次にテンプレを保存すると「保存できません」と止まり、片方を外せば保存できる。',
    nextAction: '室長へ先に「机 7 の生徒を外して保存し直して」と伝えるか、保存時の案内に任せるかをオーナーが決める。',
    notes: '確認リスト 2026-10-14 の質問「テンプレの講師が追従しない日がある」の調査で見つかった。テンプレ編集の同じコマの重複検査は全教室で有効(INV-12・templateEditorGuards.ts)。直せば 11/6 以降の金 3限で机 7 の講師が落ちる症状も直る。受付 20261014-062117803-c223100f。',
    references: ['docs/spec-invariants.md INV-12', 'src/components/schedule-board/templateEditorGuards.ts'],
    updatedOn: '2026-10-30',
  },
  {
    id: 'stale-branches-2026-06',
    title: '使っていない古いブランチを消す',
    stage: 'awaiting-owner',
    who: 'owner',
    summary: '不要と決まった古いブランチ 3 本と、取り込み済みのブランチがたくさん残っている。Claude の環境からは消せない。',
    nextAction: 'オーナーが GitHub の Actions →「Delete stale branches」を実行する(まず dry_run=true で一覧を確認 → false で実行)。',
    notes: '破棄が決まっているのは ci/functions-deploy-409-targeted・claude/test-procedure-docs-tm1y8t・agents/feature-data-integrity-checks(2026-09-28 オーナー判断)。済んだらこの行と .github/workflows/delete-stale-branches.yml を消す。',
    references: ['.github/workflows/delete-stale-branches.yml', 'docs/review-2026-09-25-work-in-progress-inventory.md §3'],
    updatedOn: '2026-10-30',
  },
  {
    id: 'contract-baseline-arch',
    title: 'アーチ社との契約時点の環境を固定して戻せるようにする(作りかけ)',
    stage: 'in-progress',
    who: 'owner',
    summary: '契約した時点の版に印を付け、いつでもその版へ戻せる手順と仕組みを足す内容。9 月 19 日からブランチに作りかけのまま。',
    nextAction: 'ブランチを取り込むか捨てるかをオーナーが決める(取り込むなら Claude が仕上げる)。',
    notes: 'ブランチ claude/arch-contract-recovery-plan-m7765e(5 コミット・未マージ)。release タグ自動付与・stable の印・復旧ワークフロー・runbook。CI ワークフローが増えるので慎重に。契約時タグの push はオーナー作業。',
    references: ['claude/arch-contract-recovery-plan-m7765e', 'docs/runbooks/contract-baseline-arch.md(ブランチ内)'],
    updatedOn: '2026-10-30',
  },
  {
    id: 'ui-text-review',
    title: '室長・保護者向け画面の言葉の見直し(Excel)',
    stage: 'in-progress',
    who: 'owner',
    summary: '画面の言葉から社内用語を減らす修正案を Excel にまとめてある(ブランチ内・まだ取り込んでいない)。',
    nextAction: 'オーナーが Excel に可否を書き込む → Claude が画面へ反映する。',
    notes: 'ブランチ claude/stoic-carson-srb4tr(4 コミット・docs のみ)。docs/ui-text-review-2026-09-18.md(ブランチ内)。',
    references: ['claude/stoic-carson-srb4tr', 'docs/ui-text-review-2026-09-18.md(ブランチ内)'],
    updatedOn: '2026-10-30',
  },
  {
    id: 'second-company-onboarding',
    title: '2 社目を受け入れる準備の残り',
    stage: 'awaiting-owner',
    who: 'owner',
    summary: '本番の 2 社目(仮会社)に教室 2 つと開発用教室を作り、2 教室へデモの生徒 30 人・講師 15 人・テンプレを入れた。会社名と室長は決まったら直す。',
    nextAction: 'オーナーが新しい会社のサイトで、開発用教室が開けることを確かめる。',
    notes: '2026-12-23: デモデータの確認 co-3 は OK。残りは co-2。デモデータ(2026-12-14・v1.5.755): 船橋芝山校・布佐校へ 生徒1〜30・講師1〜15・テンプレ 29 机(週 45 コマ・3〜5 限・反映日 12/14)を入れた。道具 tools/seed-demo-classroom.mjs(Actions の setup=seed-demo-data・dry_run・overwrite)。デモ室長としてサインインし、アプリと同じ保存の関数を 1 回呼ぶ。室長を本番の人へ差し替えた教室には書かない。確認は確認リスト co-3。12/15 の在籍生徒数の記録にデモの 30 人 × 2 教室が入る(請求から外すかはオーナー判断)。開発用教室(2026-12-14・v1.5.754): オーナー決定で「開発用教室は会社ごとに 1 つ」へ戻した(12/12 の「全社でひとつ」は取り消し。以下の古い記述より優先)。c002 に「開発用教室」を作り台帳 developmentClassroomRegistry へ登録(検証環境の demo も)。確認は確認リスト co-2。オーナーは 12/14 に 2 教室を開いて保存できたと報告(co-1 は外した)。自動バックアップは c002 でも 15 分ごとに出来ていることを読み取りで確認。開発者画面の Blaze 無料枠の目安は外した。教室の追加(2026-12-13・v1.5.753): オーナー指示で「スクールIE 船橋芝山校」「スクールIE 布佐校」をデモ室長つきで追加(道具 tools/provision-classrooms.mjs・Actions「Deploy Company Hosting」setup=add-demo-classrooms・先に検証環境の demo で同じ名前で試して緑)。デモ用アカウントは実在しない宛先のメールとランダムなパスワード(誰も知らない)。室長が決まったら開発者画面の教室カードで名前・メールを書き換えるか、差し替え先 UID で差し替える(runbook §7-2)。本番(2026-12-13): オーナー指示で会社キー c002・会社名「仮会社」(社名は後から決める)の会社を本番に作った。Actions「Deploy Company Hosting」を company_key=c002・target_project=komahyouapp-prod・setup=create-company-and-deploy・company_name=仮会社・confirm=c002 で 1 回流し、約 2 分で緑(run 49058835587)。会社の文書 workspaces/c002 → main の開発者 2 人を写して登録 → Hosting サイト komahyou-c002 を自動で作る → 配信 → ライブ検証。サイトは https://komahyou-c002.web.app。本番のサービスアカウントで会社とサイトを作れることを確認した。外形監視の対象に入れた。残り: (a) オーナーがそのサイトで教室を 2 つ追加(確認リスト co-1) (b) 会社名が決まったら profiles/c002.ts と会社の文書の companyName を直す (c) 請求先と標準単価を請求画面で入れる (d) 保護者 QR・講習 QR・共有リンクを会社のサイトで確かめる (e) main を更新しても会社のサイトは自動で更新されないので deploy-only を流す。以下は 12/12 の記録。 予行(2026-12-12): 検証環境(komahyouapp-staging)で架空の会社 demo(仮社名)を作った。Actions「Deploy Company Hosting」を作業ブランチから company_key=demo・target_project=komahyouapp-staging・setup=create-company-and-deploy で 1 回流し、約 2 分で緑(詰まりなし)。会社の文書 workspaces/demo を作る → main の開発者 1 人を写して登録 → Hosting サイト komahyou-demo-staging を自動で作る → 会社用の設定を STAGING_FIREBASE_WEB_ENV から作ってビルド → 配信 → ライブ検証まで 1 回で通った。サイトの住所は https://komahyou-demo-staging.web.app(版 1.5.749)。開発者は --developers-from main で写す。開発用教室は全社でひとつ(main の開発用教室・オーナー決定 2026-12-12)に改めた。残り: (1) オーナーがそのサイトで開発者としてログインし教室を 2 つ追加する(確認 co-1・手順書 §7)。(2) 本番は社名と会社キーが決まってから(setup=create-company-and-deploy・target_project=komahyouapp-prod・confirm に会社キー必須・本番のサービスアカウントに Firestore 書き込みと Hosting サイト作成の権限があるかは本番で初めて分かる)。(3) P-0(薬円台校の削除後の記述整理)。(4) 請求許可者の第 2 段(オーナーが会員文書に billingAllowed を立ててからメール固定を撤去)。確認 mc-1(タブ名)。',
    references: ['docs/plan-2026-09-18-second-company-onboarding.md §3/§8', 'docs/plan-2026-12-12-second-company-staging-rehearsal.md', 'docs/runbooks/company-onboarding.md', 'docs/spec-multi-tenant.md §11-1/§12/§13'],
    updatedOn: '2026-12-23',
  },

  // ── やること(Claude) ────────────────────────────────────────────────────────
  {
    id: 'ui-patrol-stage2',
    title: '画面の自動巡回の残り(指示待ち)',
    stage: 'awaiting-owner',
    who: 'owner',
    summary: '画面の自動巡回の第 2 段は全部済んだ。巡回が見つけた不具合のうち、テンプレ保存で講師日程表に生徒が二重に出る方は直した。古い丸ごと振替の日を休日にする方は来週以降に直す(別の行)。',
    nextAction: 'オーナーが、引き継ぎ文書の「気づいた点」と「ついでに直す候補」の扱いを決める。',
    notes: '第 2 段(台本 d・e・f・g・h・過去の事故の日の形 --incidents・変更前との自動比較 --baseline-ref・でたらめ操作 --random)は 2026-11-12 までに済み。既定の点検は約 10 分のまま(boot・c・b・e・f・a・d・オーナー決定 2026-11-11)。g・h・--incidents・--random は選んだときだけ流す。毎晩の自動実行はやらない(取り下げ)。でたらめ操作(2026-11-12): 部品を重みつき・種つきで選び 1 手ごとに点検(tools/ui-patrol/randomOps.mjs・同じ種なら同じ列・--random k で k 手目まで流し直せる)。でたらめ操作の実走で見つけた 2 件(主セッションが起票): Issue #88(v1.5.734 で修正・INV-01・s2・机に移動の記録と手入力の生徒が居て、テンプレでその生徒が同じコマの別の講師の担当のとき、テンプレ保存で机の講師の ID が消え講師日程表で 2 人の講師に出る・何も変えない保存でも出る・再現は日大前校の形で --scenario boot --random 30 --seed 1 の 28 手目・真因はテンプレの生徒が全員置かれない机で差分反映と再マージが非 manual の講師の ID を外していたこと)、Issue #89(来週〔11/16〕以降に直す・オーナー決定 2026-11-12・行 issue-89-whole-day-holiday-stock・INV-06・s3・古い作り方の丸ごと振替〔組の鍵が無い〕の振替先を休日にしたとき、テンプレでその曜日の科目か時限が変わっていると未消化振替が +2・今の本番データでは起きない・再現は日大前校の形で --seed 3 の 9 手目)。同じ 28 手目の「講師のいない机に座る生徒が増えた」は §9-15 で仕様どおり(巡回の点検を知らせるだけに直した)。残りは docs/plan-2026-11-11-ui-patrol-stage2-handoff.md の「気づいた点」と「ついでに直す候補」。設計は docs/test-strategy.md の層 5、手順は docs/runbooks/ui-patrol.md。',
    references: ['docs/plan-2026-11-11-ui-patrol-stage2-handoff.md', 'docs/test-strategy.md', 'docs/runbooks/ui-patrol.md'],
    updatedOn: '2026-11-12',
  },
  {
    id: 'issue-89-whole-day-holiday-stock',
    title: '古い丸ごと振替の日を休日にすると未消化の振替が多くなる',
    stage: 'planned',
    who: 'claude',
    summary: '古い作り方の丸ごと振替の振替先の日を休日にすると、テンプレでその曜日の科目か時限が変わっていたとき、未消化の振替が 1 回多くなる。今の本番データでは起きない。',
    nextAction: 'Claude が来週(11/16)以降に直す。',
    notes: 'Issue #89(INV-06・s3)。画面の自動巡回のでたらめ操作が 2026-11-12 に発見(日大前校の形で --scenario boot --random 30 --seed 3 の 9 手目の休日設定・在庫 +2)。古い作り方＝組の鍵 WHOLE_DAY_PAIR__ が無い丸ごと振替。テンプレの先の版を手前で当てたときに、自動発生の打ち消しが外れる。オーナー決定 2026-11-12: 全教室展開の週(11/9〜15)が明けてから直す。直るまで日大前校の形の --seed 3 はそこで止まる。',
    references: ['Issue #89', 'docs/plan-2026-11-11-ui-patrol-stage2-handoff.md', 'docs/runbooks/ui-patrol.md'],
    updatedOn: '2026-11-12',
  },
  {
    id: 'rollout-week-rollback-readiness',
    title: '全教室展開週の戻し準備と毎朝の健診',
    stage: 'in-progress',
    who: 'claude',
    summary: '11/8 に全教室へ出した 4 機能を 1 本ずつ止められるようにし、毎朝 7:40 に本番 2 校を読み取りだけで点検する。生徒ごとの経緯と保証台帳の違反を調べる道具も足した。',
    nextAction: '11/16 に健診を止め、この行を消す。調べる道具は続けて使う。',
    notes: '2026-11-08 オーナー採用: 案 1(フラグを即 OFF に戻せる準備)＋案 4(毎朝の自動健診)。見送り: 15 分バックアップの間引き停止・版履歴から復元 JSON を出すツール・元に戻すの永続化。N-1 は「保留のある教室はフラグ OFF でも第 2 版の経路」で塞いだ(resolveTemplateDiffApplyActive)。戻しは FEATURE_ROLLBACKS に記録し tools/feature-flag-rollback.mjs 1 本＋main マージ 1 回(昇格を固定するテストは記録を見る・保護者QRの範囲 ≦ 講習の公開の範囲は無条件の門番)。健診は tools/board-health-check.mjs と docs/runbooks/morning-health-check.md、Claude のスケジュール実行(新セッション・7:40 JST・11/9〜11/15・プッシュ通知)。計画 docs/plan-2026-11-08-rollback-readiness-week.md。 2026-11-09 オーナー指示「戻すより室長の質問への回答とバグ時の生徒の処理が優先」で追加: 保証台帳の違反の洗い出し tools/inv-audit.mjs(「決めつけずに保証台帳に違反しているものがバグ」・休日に残る授業もバグ・毎朝の健診に組み込み)、生徒ごとの経緯 tools/student-timeline.mjs と手順書 docs/runbooks/student-inquiry.md、自動処理(盤面を開いたときと基本データ変更時の再反映・起動時の自己修復・QR 提出の反映)を操作痕跡に残す(机が変わったときだけ・保存あたり 50 件)。計画 docs/plan-2026-11-09-student-tracing-and-inv-audit.md。',
    references: ['docs/plan-2026-11-08-rollback-readiness-week.md', 'docs/runbooks/feature-flag-rollback.md', 'docs/runbooks/morning-health-check.md'],
    updatedOn: '2026-11-09',
  },
  {
    id: 'auto-backup-per-classroom',
    title: '自動バックアップの取り残しを自動で消すか決める',
    stage: 'awaiting-owner',
    who: 'owner',
    summary: '教室ごとのバックアップへの切り替え(10/30)後、書きかけで残ったフォルダは 0 件だった(11/3 に Claude が数えた)。今は取り残しを「数えるだけ」の設定。',
    nextAction: '今後に備えて自動で消す設定にするかをオーナーが決める(するなら Claude が手順を案内する・急がない)。',
    notes: '2026-11-03 読み取り専用で実測: main は時点フォルダ 113・要約 176・要約の無いフォルダ 0(1 日以上前も新しいものも 0)。有効にするなら secret PROD_FUNCTIONS_ENV に WORKSPACE_BACKUP_ORPHAN_PRUNE_DRY_RUN=0 を足して Deploy Cloud Functions(オーナー作業)。secret 全文の貼り直しを避けたいなら、コードの既定を 0 に変える案もある(Claude・safe-release)。教室が増える前の重さの実測は backup-per-workspace の行。⚠️ Functions を v1.5.662 より前へ戻さない(rollback.md B-6)。仕様 docs/spec-save-restore.md §10。',
    references: ['docs/spec-save-restore.md §10', 'docs/plan-2026-10-28-per-classroom-auto-backup-handoff.md', 'functions/src/workspaceBackupLayoutConfig.ts', 'functions/src/index.ts pruneOrphanedWorkspaceBackupFolders'],
    updatedOn: '2026-11-03',
  },

  // ── まだ作っていないもの(計画あり) ──────────────────────────────────────────
  {
    id: 'lecture-cross-session-retire',
    title: '講習をまたぐ割振のチェックを撤去する',
    stage: 'planned',
    who: 'claude',
    summary: '冬期講習を 2 本に分けたときのつなぎの機能。学年ごとの講習期間ができたら要らなくなるので、2 回に分けて撤去する。',
    nextAction: '2/1 以降、学年ごとの講習期間が全教室に出たら、Claude がチェックを外す。赤い警告を出さない例外は春期講習の後に外す。',
    notes: 'つなぎ機能 = lectureCrossSessionAutoAssign(全教室・v1.5.745)・lectureCrossSessionAssign.ts・spec-auto-assign-rules §D-2。2026-12-04 オーナー確定 Q5: 第 1 段(2/1 以降・冬期講習 2 の終了後かつ学年ごとの期間が全教室)でチェック・フラグ・extendToOtherSessions・extraRanges を撤去、第 2 段(春期講習の終了後)で警告の例外と lectureCrossSessionAssign.ts を撤去。撤去前に本番 2 校で「冬期講習 2 の期間に置いた冬期講習 1 のコマ」の数を読み取りだけで数える。',
    references: ['docs/spec-auto-assign-rules.md §D-2', 'src/components/schedule-board/lectureCrossSessionAssign.ts'],
    updatedOn: '2026-12-04',
  },
  {
    id: 'issue-backlog-2026-07',
    title: '小さな改善の積み残し(8 件)',
    stage: 'planned',
    who: 'owner',
    summary: '教室追加をアプリだけで完結(#38)・消した振替を戻す画面(#39)・使っていない仕組みの撤去(#41・#43)・日程表の二重更新(#42)・出勤できない講師が置かれ続ける(#47)・残数のズレ(#48・#74)。どれも急ぎではない。',
    nextAction: 'オーナーが優先順を決め、Claude が 1 件ずつ直す。',
    references: ['Issue #38', 'Issue #39', 'Issue #41', 'Issue #42', 'Issue #43', 'Issue #47', 'Issue #48', 'Issue #74'],
    updatedOn: '2026-10-30',
  },
  {
    id: 'parent-portal-rate-limit',
    title: '保護者ページの使いすぎ防止(全体で 1 分 30 件まで)',
    stage: 'planned',
    who: 'owner',
    summary: '保護者向け QR は 11/8 に全教室へ出した。1 人の QR あたり 1 日 10 件・教室あたり 1 時間 60 件・読み取りは 10 分 60 回の上限はあるが、全体で 1 分 30 件までの上限はまだ作っていない(今はサーバーの台数の上限で代わりにしている)。',
    nextAction: '本番で使われ始めて不審なアクセスや費用の増えが見えたら、作るかをオーナーと決める(急がない)。',
    notes: 'docs/spec-parent-portal.md §0 P-4(トークンあたり 1 日 10 件・教室あたり 1 時間 60 件)・§0-2(GET はトークンあたり 10 分 60 回のインスタンス内スロットル)・§G。全体 1 分 30 件は maxInstances: 10 で代替。2026-11-08 の全教室昇格時はこのままで出した(オーナー指示は 4 件の展開のみ)。',
    references: ['functions/src/parentPortal.ts', 'docs/spec-parent-portal.md §G'],
    updatedOn: '2026-11-08',
  },
  {
    id: 'multi-company-phase2-3',
    title: '会社ごとに別版を作る仕組み・解約時の片付け手順',
    stage: 'planned',
    who: 'owner',
    summary: '会社ごとに専用の版を作るための雛形と、会社が解約したときのデータの片付け手順がまだ無い。',
    nextAction: '2 社目の要望の大きさを見て、別版を作るかをオーナーが決めてから着手する。',
    notes: 'フォーク用 CI 雛形(T2-2〜T2-4)、workspace のオフボーディング(T3-4)。バックアップ関数の分割(P-10)は backup-per-workspace の行。',
    references: ['docs/plan-2026-09-15-multi-company-architecture.md §7/§9-9', 'docs/spec-multi-tenant.md §7'],
    updatedOn: '2026-10-30',
  },

  // ── まだ作っていないもの(保留・再開条件つき) ─────────────────────────────────
  {
    id: 'snapshot-old-weeks-archive',
    title: '古い週のデータを読み込まないようにする',
    stage: 'on-hold',
    who: 'claude',
    summary: '教室データは週ごとに分けて保存しているが、開くときは過去の週も全部読む。古い週を読まずに済ませる仕組みはまだ作っていない。',
    nextAction: '変わった所だけ送る保存が全教室に出たあと、Claude が案(気になる点と妥協案)を出してオーナーと相談する。',
    notes: '週単位の分割保存の段階 D(過去週のアーカイブ・第 2 段の部品分割)。2026-12-04 に段階 C の行から分けた。容量 50% 通知 split-capacity-notice が来たら前倒し。測る時期の目安は来年の講習期。docs/plan-2026-10-27-weekly-split-snapshot-handoff.md・spec-save-restore §9・INV-14。',
    references: ['docs/plan-2026-10-27-weekly-split-snapshot-handoff.md', 'docs/spec-save-restore.md §9'],
    updatedOn: '2026-12-04',
  },
  {
    id: 'backup-per-workspace',
    title: 'バックアップ処理を会社ごとに分けて動かす',
    stage: 'on-hold',
    who: 'owner',
    summary: '教室が増えるとバックアップ 1 回にかかる時間が延びる。当面は使える時間とメモリを増やして間に合わせている。',
    nextAction: '1 回が 300 秒を超えるか 3 社目が来たら着手する(その前に Claude が重さを測る)。',
    notes: '2026-10-28 オーナー確定(Q7): 教室別化を先に、分割実行は条件つきで後回し。会社ごとの try/catch で「1 社の失敗が他社を止める」は解消済み(v1.5.662)。1 時点 約 3MB の見積りは backupRetentionEstimate.ts。',
    references: ['Issue #77', 'docs/spec-save-restore.md §10-12', 'docs/spec-multi-tenant.md §7-16'],
    updatedOn: '2026-10-30',
  },
  {
    id: 'classroom-feature-override-o1',
    title: '教室ごとに機能を ON/OFF する仕組み',
    stage: 'on-hold',
    who: 'owner',
    summary: '今は機能を「全教室」か「会社ごと」でしか切り替えられない。',
    nextAction: '教室ごとに切り替えたいという要望が複数出たら着手する。',
    notes: '機能スイッチは当面 2 段(基本スコープ → 会社既定)。3 段目が O-1(オーナー確定 2026-09-16)。',
    references: ['docs/plan-2026-09-11-five-requests.md §4', 'docs/spec-multi-tenant.md §7-1'],
    updatedOn: '2026-10-30',
  },
  {
    id: 'undo-redefinition',
    title: '「戻る」ボタンの作り直し',
    stage: 'on-hold',
    who: 'owner',
    summary: 'どの操作でも 1 つ前に戻せるようにする構想。今の「戻る」の不具合だけ直して保留中。',
    nextAction: 'オーナーが再開を決めたら着手する。',
    references: ['docs/plan-2026-09-11-five-requests.md §2'],
    updatedOn: '2026-10-30',
  },
  {
    id: 'schedule-react-view',
    title: '日程表を画面の横に並べて出す',
    stage: 'on-hold',
    who: 'owner',
    summary: '別ウィンドウだとドラッグが効かないため棚上げ。今の「別タブで開く」方式で足りている。',
    nextAction: '作らないと決めるなら、Claude が仕様書に「廃止」と書いてこの行を消す。',
    notes: 'React ビュー本体のコードは既に無い(scheduleViewData.ts / scheduleViewMove.ts は別タブ方式で現役)。',
    references: ['docs/handoff-popup-sync-and-dnd.md', 'docs/spec-schedule-interactive-view.md'],
    updatedOn: '2026-10-30',
  },
  {
    id: 'perf-multi-rule-all-students',
    title: '自動割振の高速化(ルールが多く対象が全員のとき)',
    stage: 'on-hold',
    who: 'owner',
    summary: '重くなる条件の教室がまだ無いので未着手。手順書は用意してある。',
    nextAction: '室長から「重い」と声が出たら着手する。',
    references: ['docs/perf-multi-rule-optimization-handoff.md'],
    updatedOn: '2026-10-30',
  },
]
