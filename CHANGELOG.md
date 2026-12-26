# 更新リスト (CHANGELOG)

コマ表アプリの変更履歴。**編集ごとに必ず追記する**(回帰防止の記録)。
運用ルールは `.claude/skills/solo-git-workflow/SKILL.md` の「編集前チェックと更新リスト」を参照。

- バージョンは CI が main への push ごとに自動で patch +1 する。**手動で `package.json` を書き換えない。**
- 作業中は `## 未リリース` に1行ずつ追記する。
- main にマージ(= デプロイ)する直前に `## 未リリース` を、次にデプロイされる版
  (`= package.json の version の patch +1`)でラベル付けし、新しい空の `## 未リリース` を上に作る。
- 書式: `- <種別>: <何を・なぜ>`(種別 = `feat` / `fix` / `refactor` / `style` / `docs` / `chore`)。
  触ったファイル名や関連コミットIDを括弧で添えると後追いが速い。

---

## 未リリース

## v1.5.781 (2026-12-27)
- fix: 講習の提出（`lectureSubmissions`）の読み書きと講師日程共有の書き込みの Firestore ルールを、会員として登録された室長・開発者に絞った（オーナー承認・2026-12-27）。画面・QR からの提出・配ったリンクは不変。会社を足すときはルールへ 1 行足す（足し忘れは `memberRuleCoverage.test.ts` が検出）。ルールのテスト 5 件と確認リスト ls-1 を追加、spec-multi-tenant §5-3-5・§10-6 と company-onboarding §4 を更新。INV 該当なし（画面の動きは変わらない）
- docs: 「利用者が何も操作せず使用感も変わらない直しは進めてよい」のオーナー方針を記憶に追加（`komahyou-invisible-fix-policy.md`）

## v1.5.780 (2026-12-26)
- fix: 講師日程共有（`boardShares`）の Firestore ルールを、リンクを知る人が 1 件ずつ開く形だけに絞った（オーナー承認・2026-12-26）。配ったリンク・画面・データは不変。`npm run test:rules` に 4 件追加、確認リスト bs-4 を追加、spec-multi-tenant §5-3-5 を更新。INV 該当なし（教室の画面の動きは変わらない）

## v1.5.779 (2026-12-23)
- fix: 生徒日程表・講師日程表の学年だけ 4/1 生まれを 1 学年上に数えていたのを、盤面・基本データと同じ数え方（4/2 以降の生まれと同じ学年）にそろえた（オーナー確認・2026-12-23）。4/1 生まれ以外の表示は不変・データは不変。学年の境目が全経路で一致することをテストで固定。INV 該当なし（台帳に学年の表示の保証は無い）（scheduleViewData.ts・scheduleHtml.ts・studentGradeSubject.test.ts・spec-basic-data §B・確認リスト gd-2）

## v1.5.778 (2026-12-23)
- fix: v1.5.777 の「4/1 生まれを 3 月生まれと同じ学年に数える」変更を取りやめ、4/1 生まれは 4/2 以降の生まれと同じ学年（v1.5.776 まで）に戻した（オーナー指示・2026-12-23・実際の学年と合わなかったため）。盤面・基本データ・自動割振・卒業日・在籍判定・保護者QR を戻し、確認リスト gd-1 を外した。生徒日程表・講師日程表の学年は以前から 4/1 生まれを 1 学年上に数えており、今回も変えていない。学年の計算に該当する INV は無し・抑止と未消化のキーは v1.5.776 と同じ（INV-06）（studentGradeSubject.ts・parentSchedule.ts・monthlyStudentCount.ts ほか・spec-basic-data §B）

## v1.5.777 (2026-12-23)
- fix: 4/1 生まれの生徒だけ学年が 1 つ下になっていたのを、3/31 以前の生まれと同じ学年に直した（オーナー指示・2026-12-23・同じ学年は 4/2〜翌 4/1 生まれ）。盤面・基本データ・自動割振・卒業日・在籍判定（請求の人数・毎月15日の記録・保護者QR）をそろえ、3/31・4/1・4/2 の境界を全経路のテストで固定。4/1 生まれ以外の結果と確定済みの在籍数の記録は不変。4/1 生まれで既に卒業の年を過ぎている生徒は、教室を開いたときに退塾日 3/31 が自動で入る（既にある退塾日・自動入力の印がある生徒は触らない＝INV-02 のまま。学年の計算自体に該当する INV は無し）。4/1 生まれで、テンプレの反映日の年度に小6→中1 と変わる生徒（2026 年度は 2014-04-01 生まれ）は、通常授業の「算」が「数」に変わり、未消化の振替と通常授業の抑止のキーも変わる（INV-06・計画書の作業 2）。本番 2 校を 2026-12-23 に読み取りで数え、この 2 つに当たる生徒はどちらも 0 件。講習QRの選べる科目・集団授業の対象・学年ごとの講習期間も正しい学年に従う（studentGradeSubject.ts・parentSchedule.ts・monthlyStudentCount.ts ほか・spec-basic-data §B・確認リスト gd-1）

## v1.5.776 (2026-12-23)
- test: 画面を押すテストの時間切れの上限を広げた（遅い機械で 30 秒を超えて誤って失敗したため・確認内容は不変）。
- refactor: コマ表ファイルの計算部分の引っ越しを完了（作業 7 の 5 段目＝移動と欠席・自動割振、と全体のまとめ）。生徒・講師の移動と入れ替え・休みと振替の配置などを `boardMoveAbsence.ts`（宣言 32 個）、自動割振の点数と制約・警告の判定・講習の登録と解除を `boardAutoAssign.ts`（宣言 68 個）へ、本文を変えずに移した。全体では宣言 337 個を 7 ファイル（`boardFoundation.ts` / `boardManagedWeek.ts` / `boardWholeDayTransfer.ts` / `boardHolidayWithdraw.ts` / `boardTemplateReapply.ts` / `boardMoveAbsence.ts` / `boardAutoAssign.ts`）へ分け、`ScheduleBoardScreen.tsx` は 19360 行 → 10865 行。計算の直しで画面のファイル全体を触らずに済むようにするため。元のファイルの export 名は再 export で不変・テストの期待値も不変。関数の置き場所の案内（CLAUDE.md・`docs/spec-invariants.md`・`docs/test-strategy.md` ほか）を更新。挙動は不変（INV-01 / INV-02 / INV-03 / INV-06 / INV-09 / INV-12 / INV-13）
- refactor: コマ表ファイルの計算部分の引っ越し 4 段目（テンプレ再反映・作業 7）。テンプレの保存（差分反映）の本体・保存前のテンプレの行の選び方・机の並びの復元・盤面を開いたときの初期の週・保留の机の解決（採用・下段を捨てる）の計算を `boardTemplateReapply.ts` へ、本文を変えずに移した（宣言 40 個・`ScheduleBoardScreen.tsx` は 14349 行 → 13276 行）。再マージの本体（`remergeBoardWeeksWithManagedData` / `mergeManagedWeek`）は丸ごと振替・退塾も使うので 1 段目の `boardManagedWeek.ts` のまま。元のファイルの export 名は再 export で不変。配線テストの読む範囲に移した先を足し、範囲が狭まる「無いこと」の検査 1 か所は画面と移した先の全体で調べるようにした（`templateSlotChangeFollow.wiring.test.ts`・期待値は変えていない）。挙動は不変（INV-01 / INV-02 / INV-03 / INV-06 / INV-12 / INV-13）
- refactor: コマ表ファイルの計算部分の引っ越し 3 段目（休日と退塾・作業 7）。休日設定の記録への置き換え・休日解除の席への復元と抑止の鍵・退塾した生徒の掃除・その日の生徒を全コマ削除の計算を `boardHolidayWithdraw.ts` へ、本文を変えずに移した（宣言 17 個・`ScheduleBoardScreen.tsx` は 15284 行 → 14349 行）。在庫返却の本体 `reconcileHolidayDeskStockReturns` は丸ごと振替も使うので 1 段目の `boardFoundation.ts` のまま。元のファイルの export 名は再 export で不変。配線テストの読む範囲に移した先を足した（期待値は変えていない）。挙動は不変（INV-02 / INV-03 / INV-06 / INV-12）
- refactor: コマ表ファイルの計算部分の引っ越し 2 段目（丸ごと振替・作業 7）。丸ごと振替・同じ曜日の付け替えの組と解除・断る理由の判定・確認の文言を `boardWholeDayTransfer.ts` へ、本文を変えずに移した（宣言 23 個・`ScheduleBoardScreen.tsx` は 16156 行 → 15284 行）。元のファイルの export 名は再 export で不変。配線テストの読む範囲に移した先を足し、移動で広がった切り出し 1 か所（`teacherRest.wiring.test.ts`）は元の範囲に戻した（期待値は変えていない）。挙動は不変（INV-01 / INV-06 / INV-12 / INV-13）
- refactor: コマ表ファイルの計算部分の引っ越し 1 段目（土台・作業 7）。週やコマの複製・鍵作り・在庫台帳の足し引き・席の状態などを `boardFoundation.ts`、管理データの週の生成と再マージを `boardManagedWeek.ts` へ、本文を変えずに移した（宣言 157 個・`ScheduleBoardScreen.tsx` は 19360 行 → 16156 行）。元のファイルの export 名は再 export で不変。ソースを読む配線テストは移した先も合わせて読む（`boardSource.fixture.ts`・層の向きは `boardSource.wiring.test.ts` で固定・期待値は変えていない）。挙動は不変（INV-01 / INV-02 / INV-06 / INV-12）
- chore: コマ表の画面を実際に押すテストに 7 本を追加（生徒の追加・編集・未消化へ戻す・別の週への移動・講師の設定と休み・休日設定と解除・丸ごと振替と解除）。コマ表ファイルの計算部分を別ファイルへ移す前の安全網。アプリのコードは不変（`ScheduleBoardScreen.interaction.test.tsx`・INV-02 / INV-06）。

## v1.5.775 (2026-12-23)
- chore: コマ表の画面を実際に押すテストを追加（移動・休み・元に戻す・テンプレ保存の 4 操作で、画面の表示と App への保存通知の両方を確かめる・`ScheduleBoardScreen.interaction.test.tsx`）。ボタンと処理のつなぎ方の間違いを毎 push で見つけるため。アプリの動きは変わらない
- feat: 変わった所だけ送る保存を全教室へ（`weeklySplitDeltaSave` を all-classrooms に・INV-14）。保存のたびに教室データ全体（約 8MB）を送るのをやめ、保存を速くするため。根拠は開発用教室の 2026-12-04 以降の記録（差分 19 件・最大 77KB・通信の合計の中央値 1302ms・失敗 0）とオーナー指示（2026-12-23）。旧形式の教室・初めて保存する教室・別会社・古い版の端末との混在で正しく保存できることをテストで固定（`saveClassroomSnapshotPartsSave.test.ts`）。戻し手順（`flag:rollback`）にこのフラグを追加、台帳の行を消し、確認リストは ds-1 を ds-2 に置き換え
- refactor: 盤面の操作を軽くした（INV-02 / INV-06・挙動は不変）。生徒の移動・入れ替え・休み・削除・追加・メモ・講師の変更などは触る週だけを複製し、「元に戻す」の履歴は週を複製せず共有、操作の記録は前後が同じ週を読まない（要約の文は 1 文字も変わらない）。授業の履歴が長い教室ほど 1 操作ごとの計算が増えていたため（移動の計算・記録・履歴の合計 156 週で約 350ms → 約 2ms）。共有した週を誰も書き換えないことは、凍らせた盤面の上で操作列を流すテストで固定（`weekStructuralSharing.test.ts`・`ScheduleBoardScreen.interaction.test.tsx`・`operationTrace.test.ts`）

## v1.5.774 (2026-12-23)
- feat: 生徒日程表で、学年ごとの期間がある講習を「講習期間を表示」で選んで「最新表示」を押すと、選んだ生徒の期間で表示するようにした（オーナー要望 2026-12-23）。日付を手で入れたとき・学年の期間が無い講習・講師日程表・全員分の印刷は今までどおり。INV-09・INV-04（期間の判定は resolveStudentLecturePeriod の 1 本のまま）（scheduleHtml.ts・spec-special-session-submission §A-2-4・確認リスト gp-7・gp-5 の操作も書き換え）。

## v1.5.773 (2026-12-23)
- fix: 特別講習データの「学年ごとに期間を変える」で、足した学年の行のカレンダーにも「前月」「次月」を付けた（確認リスト gp-1 の要改善・受付 20261223-071844150）。押した行だけ月が変わり、講習データの形は不変。INV 該当なし（画面の表示月だけ）（SpecialSessionScreen.tsx・spec-special-session-submission §A-2-3）。
- chore: 確認リストから OK の 29 件を外し、gp-1 を月送りの確認つきに、nc-2 を外した nc-1 に頼らない操作に書き換えた（版は据え置き）。進行中テーマ台帳も更新（分割保存の段階 C は 12/23 の保存の記録で判定がすべて合格・全教室へ出すかはオーナー判断待ち）（verificationChecklist.ts・developmentStatusLedger.ts）。

## v1.5.772 (2026-12-23)
- chore: 使っていない初期データを撤去し（初期値は見本の名簿だけ。戻らないことを `src/noImportedMasterData.test.ts` で固定）、文書・コメント・テストに残っていた人名を「生徒A」「講師A」などへ伏せ字化。アプリの動きは変わらない（App.tsx ほか）
- chore: 本番配信（画面・関数・会社別）を、lint・型・単体テスト・build に合格した後だけ進むようにした。Firestore ルールは教室分離テストの合格後だけ反映。それまでは CI の結果を待たずに配信していた。配信の道具 firebase-tools は 15.40.0 に固定（版なしだと 16.0 で Java 25 が必須になり `test:rules` が起動しなくなった）。戻りは `tools/deploy-gates.test.mjs` が検出（.github/workflows/quality-gate.yml ほか）

## v1.5.771 (2026-12-23)
- fix: 定休日（日曜）を営業日にしても、発行済みの講習提出用QRが「休校日」のままだったのを直した（緑が丘校の報告）。後追い反映が個別休日しか書かず、定休日と強制開校日は発行時のままだった。生徒・講師の日程表を開くと 3 つとも書き直す（空でも書く・提出内容は書かない）。INV 該当なし（台帳に提出ページの開校判定の保証は無い・INV-07/08 の契約は不変）（lectureSubmission.ts の buildSubmissionDistributionPatch・App.tsx の ensureScheduleSubmissionTokens・spec-special-session-submission §B・確認リスト sh-1）。

## v1.5.770 (2026-12-22)
- fix: 盤面で、講師のいない机に手で置いた生徒名が手入力の青字に隠れて「講師なし」の赤にならなかったのを、赤が勝つように直した（日大前校の依頼・2026-12-22・v1.5.769 の ✖ の赤の続き）。本番 12/21 時点で日大前の今日以降に 2 件（緑が丘 0 件）。講師の休みの机の生徒も同じく赤。表示だけの変更でデータは不変。INV 該当なし（INV-09 の判定は不変・表示の優先だけ）（placementOrigin.ts の shouldShowManualOriginColor の引数を nameWarning に・BoardGrid.tsx・spec-template-conflict-v2 §5・確認リスト ur-2）。

## v1.5.769 (2026-12-21)
- fix: 盤面で、講師・生徒が ✖ にしたコマに手で置いた講師名・生徒名が手入力の青字に隠れて赤にならなかったのを、✖ の赤が勝つように直した（日大前校の依頼・2026-12-21）。本番 12/21 時点で日大前は ✖ のコマに講師が入った机 85 件中 83 件が青で隠れていた。表示だけの変更でデータは不変。INV 該当なし（INV-09 の判定は不変・表示の優先だけ）（placementOrigin.ts の shouldShowManualOriginColor・BoardGrid.tsx・spec-template-conflict-v2 §5・確認リスト ur-1）。

## v1.5.768 (2026-12-17)
- fix: 同じ生徒が同じ日に同じ科目を 2 コマ持ち、両方を別々の日へ振り替え、片方が同じ日の別の時限へ動かしてから振り替えたコマのとき、生徒日程表の振替授業欄が「1/19 4限 → 1/8 5限」「1/19 5限 → 1/8 5限」になり 1/14 が出なかった(盤面の「休」に添える日付・保護者QRのお休みの振替先も同じ)のを直した(Issue #95)。緑が丘の報告(2026-12-17・v1.5.762 で直した 2 行表示)の調査中に見つけた穴で、報告の生徒にも本番 2 校にもこの形はまだ起きていない(本番で表示が変わるのは、休みの記録が別の授業の振替先を指していた 1 件が「振替先なし」に直るだけ)。リンク解決(`buildLinkedLessonDestinationMap`)が記録ごとに「時限つき → 時限なし」で日付の早い振替コマを先着で拾い、2 つの記録が同じ振替コマを共有していたため。記録と振替コマをできるだけ 1 対 1 に結ぶ(手掛かりの順: 記録の移動先の位置 → 時限つき → 同日移動の元の時限 → 時限なし)。決まらない記録は従来の結び付きに戻す(記録の移動先の位置で別の記録に確定した振替コマは除く)。保護者QRの写し(`parentSchedule.ts`・functions へ複製・Functions の再デプロイが要る)も同じ規則で、取り合いに加わる起点の種類(holiday を含む)まで揃えた(権威と写しのパリティテストつき)。表示だけの修正で在庫は不変。INV-04(spec-makeup-stock §1-B・spec-schedule-pdf §E-1-1・確認リスト mk-3)。

## v1.5.767 (2026-12-17)

- chore: 確認リストの同席不可 nc-1〜nc-5 をテスト教室にも出す（オーナー指示・第162版・項目は不変・版は据え置き）

## v1.5.766 (2026-12-17)

- docs: 同席不可で Claude が決めた 5 点にオーナーの確認(「このままでよい」)を記録（spec-template-conflict-v2 §11-6・記憶メモ）

## v1.5.765 (2026-12-17)

- docs: 保証台帳 INV-02・INV-12 に、同席不可で足したマトリクスの行を記録（行を足しただけ・保証文は不変。v1.5.764 の push で INV 改定ガードが赤になったのはこの記録もれ） INV-02 INV-12
- docs: 同席不可の記憶メモを追加（.claude/memory/komahyou-no-companion-seat.md・索引に 1 行）

## v1.5.764 (2026-12-17)
- test: 確認リストに nc-5 を追加（同席不可の机で席が 2 行〔保留〕でも「この日だけ同席可にする」で隣が普通の空席になる・版は v1.5.711 据え置き）（INV-02/13）
- test: 同席不可の机の保留で「手入力を採用」は今までどおり通る（確認文のうえでテンプレの同席不可の生徒を取り下げ・手入力の生徒が 1 人で座る・違反なし）ことを固定し、日付メニューの丸ごと振替は「この日だけ同席可」も机ごと運ぶことと併せて spec §11-6 の 11・12 に記載（INV-02/13・noCompanionPendingAdopt.test.ts）
- fix: 同席不可の最終レビューの直し。丸ごと振替・時限変更の追従で別の日・時限へ運んだ授業からは「この日だけ同席可」を外す（手の移動と同じ・その日のその机だけ。外した後の印で相方の居ない机を先に選ぶ）。保留のある机の閉じた席を押したときに開く保留のメニューにも「この日だけ同席可にする」を出す（フラグ ON の教室だけ・空欄メニューと同じ判定）。休日解除で同席不可の席から下段へ戻したときの案内を「この日だけ同席可にする」か動かす、に（採用を勧めない）。進行中テーマ台帳の次の一手をオーナーの確認へ（INV-02/06/13・templateTransferFollow.ts / ScheduleBoardScreen.tsx / noCompanion.ts）
- docs: 同席不可の仕様に実装中の Claude の判断を追記（spec-template-conflict-v2 §11-6 実装で決めたこと 8 項・§11-5-2 限界 4 件・§8-1 に INV-06/13 を追加・計画書の状態を実装済みへ）。オーナー未確認の判断として分けて記載
- test: 同席不可を外の出力に出さないことを固定（配布用盤面の写し・保護者 QR の日程・生徒/講師日程表の元データと回数・盤面 PDF の席の文字が、印のある入力でも印の無い入力と同じ）。確認リストに nc-1〜nc-4（第161版・版は v1.5.711 据え置き）（INV-04・D10）
- fix: 同席不可の反映と追従の仕上げ。テンプレ保存の反映は同席不可の生徒が出席済みの机の閉じた席も避ける（applyRulesToDesk に出欠記録を渡す）・carryNoCompanionRelease の印の直読みを外す・振替の追従は移動元の記録の置き場を Task 5 より前の判定に戻し（生徒の置き場だけ閉じた席を避ける）・印の効いている生徒は相方の居ない机を先に選ぶ（丸ごと振替の追従と時限の追従。無ければ今までどおり置く）。行ごと消した保存・時限の追従・丸ごと振替の作成/解除（手入力を残す）をテストで固定（INV-02/03・templateConflictRules.ts / templateTransferFollow.ts）
- fix: 同席不可のテンプレ作成の画面と再マージの仕上げ。テンプレの「編集」で生徒を別の生徒へ替えたら印を落とす（科目・メモだけなら残す）・フラグ OFF の教室の閉じた席を押したときの判定を純関数に・日程表の予定で手動追加を回す先を盤面の再マージと同じ机へ戻す（Task 4 の「閉じた席を後回し」を取り消し・講師の帰属の食い違いを防ぐ）・「この日だけ同席可」を引き継ぐ相手を同じ生徒で同じ科目に絞る（INV-02/03・ScheduleBoardScreen.tsx / regularLessonTemplate.ts）
- feat: 機能フラグ noCompanionSeat（development-only）と進行中テーマ台帳の行「同席不可（1 対 1 の机）」を追加。まだ呼ぶ所は無く挙動は不変（INV-12・src/utils/featureRollout.ts / developmentStatusLedger.ts）
- feat: 同席不可の判定の純関数 noCompanion.ts と生徒の項目 noCompanion / noCompanionReleased（休みの控えにも noCompanion）を追加。まだ呼ぶ所は無く挙動は不変（INV-02/03/09・src/components/schedule-board/noCompanion.ts / types.ts）
- feat: 同席不可のテンプレ側。テンプレの生徒に印 noCompanion（1 人の机だけ・正規化/往復/Excel〔空いている側に「同席不可」〕/授業行 RegularLessonRow.noCompanion へ運ぶ）、テンプレ作成の空欄メニューに「同席不可」「同席不可を解除」（フラグ noCompanionSeat の教室だけ）、閉じた席への追加・移動を止める、盤面とテンプレ作成の画面の閉じた席にグレーの「同席不可」（PDF は外す）。印だけ変えた保存も「変えたコマ」に数える。印の無いデータは今と同じ（INV-02/03/13・regularLessonTemplate.ts / templateDefinitionDiff.ts / BoardGrid.tsx / ScheduleBoardScreen.tsx / BasicDataScreen.tsx / pdf.ts）
- feat: 同席不可をテンプレから盤面へ展開。生徒 1 人の行の印を盤面の生徒に付け、再マージはテンプレのとおりに付け直す（外せば「この日だけ同席可」も一緒に消える・付いている間は盤面の「この日だけ同席可」を保つ）。隣の手入力は消さず動かさない。日程表の予定で手動追加を回すときは閉じた席を後回しに。「この日だけ同席可」の週は間引かない（INV-02/03/10・ScheduleBoardScreen.tsx / boardWeekTrim.ts）
- feat: 同席不可をテンプレ保存の反映（差分反映）と振替の追従に通した。新テンプレで置き直す生徒に盤面の「この日だけ同席可」を引き継ぎ（印が消えたら一緒に消す・再マージと同じ applyTemplateNoCompanionMark）、手入力を閉じた席へ回さない（上段に居た手入力は元の席のまま・D4）、保留の下段を閉じた席へ戻さない、振替の追従の置き先にしない（INV-02/03/13・templateConflictRules.ts / templateDiffApply.ts / templateTransferFollow.ts・テスト noCompanionDiffApply.test.ts と INV-02 マトリクスに行を追加）
- feat: 同席不可を盤面で生徒を置く手動の経路すべてに通した（生徒追加・体験・メモ・移動・入れ替え・保留の下段の移動・日程表のコマ組み・未消化振替/講習の配置・休日解除の席の復元・丸ごと振替で押し出した授業・確認リストの準備・自動割当の席の候補 isStudentSlotBlocked）。移動と入れ替えは結果の机で違反が増えるときだけ止める（D4 の同席の机の中は止めない）。休みの記録に印を控えて解除で戻す（D5）。盤面の空欄メニューに「この日だけ同席可にする」「同席不可に戻す」（フラグ ON の教室だけ・元に戻す 1 回で戻る）。noCompanion.ts は席番号 0・1 以外を対象外に（INV-02・INV-12・noCompanionRoutes.test.ts）
- feat: 同席不可を自動割当と警告に通した。自動割当は閉じた席を候補にしない（isStudentSlotBlocked で確認）・「講師1人に生徒2人配置」は同席不可の生徒に出さない（shouldWarnTwoStudentsPerTeacher）・同席不可の生徒の隣に人が居る机はその生徒に「同席不可の机に同席の生徒がいます」（黄色・制約違反にはしない）。出席にした同席不可の生徒の隣は閉じたまま（出席＝その場に居る・出席の記録に「この日だけ同席可」も控え、出席の間も解除・戻すが効く）。休み・振無休・移動元・休日の記録は今までどおり隣が開く（INV-09/02/06・noCompanion.ts / ScheduleBoardScreen.tsx / noCompanionAutoAssign.test.ts）
- fix: 同席不可の「この日だけ同席可」を、印のある生徒のすべての出欠記録（出席・休み・振無休・移動元・休日）へ控え、記録を外して席へ戻すと戻すようにした。休み→解除・振無休→解除・休日設定→休日解除で同じ机へ戻るのに解除が消え、室長が許した机が閉じ直る／隣と違反になっていた。隣が開くかの判定は変えない（出席の記録だけが閉じる）（INV-02・ScheduleBoardScreen.tsx buildStudentStatusEntry / buildStudentEntryFromStatus・noCompanionAutoAssign.test.ts）
- docs: 新機能「同席不可（生徒と講師の 1 対 1）」の仕様を正本へ追加（オーナー承認 2026-12-17・D1〜D13・§1-1 に行 18/19・§8-1 に触れる INV 02/03/09/10/12・保証台帳の本文は不変）（docs/spec-template-conflict-v2.md §11）
- docs: 同席不可（生徒と講師の 1 対 1・テンプレで置く印）の実装計画を追加。オーナーの承認待ちで、コードは未変更（docs/plan-2026-12-17-no-companion-seat.md）

## v1.5.763 (2026-12-17)
- fix: 保護者用QRのページで、通常授業を同じ日の別の時限へ動かしてから(例 5限 → 4限)別の日へ振り替えると、お休みが動かす前の 5限に出ていたのを、生徒日程表(「休」も振替授業欄も 4限)に合わせて記録が載っている 4限に出すようにした(Issue #96・オーナー決定 2026-12-17)。移動元の記録(`moved`)は行にならず、補うお休みの限を振替コマの `makeupSourceLabel`(動かす前の限)から取っていたため。科目・リンク解決済みの振替先・記録の移動先が一致する移動元の記録がちょうど 1 つならその記録の限を使い、振替をさらに別の日へ動かして記録の移動先が古いときは、移動先が空いている記録に限りリンク解決済みの振替先だけで照合する。決まらなければ従来どおり(同じ日・同じ科目 2 件の取り違え Issue #95 を悪化させない)。限が変わらないふつうの別日移動は従来の挙動のまま。表示だけの修正で、休み連絡の対象コマ・振替の行・在庫は不変(`parentSchedule.ts`・functions へ複製・Functions の再デプロイが要る)。INV-04(spec-parent-portal・確認リスト mk-2)。

## v1.5.762 (2026-12-17)
- fix: 生徒日程表の「振替授業」欄に、同じ 1 件の振替が「数 1/19 5限 → 1/8 5限」「数 1/19 4限 → 1/8 5限」の 2 行で出ていたのを 1 行にした(緑が丘報告 2026-12-17・本番実測 緑が丘 5 件/4 人・日大前 1 件/1 人)。授業を同じ日の別の時限へ動かしてから別の日へ振り替えると、休み/移動元の記録は動かした先の時限、振替コマの `makeupSourceLabel` は動かす前の時限を持ち、表記だけの重複排除では別物に見えていた。記録のリンク先が振替コマ自身(科目・元日付も同じ)なら同じ 1 件とし、記録が載っているコマの時限を残す(`scheduleHtml.ts` の `collectStudentMakeupRows`・同じ規則の写し `scheduleViewData.ts`)。同じ日に同じ科目を 2 つ別々に振り替えたときは 2 行のまま。兄弟監査で保護者QRの日程(`parentSchedule.ts`・functions へ複製)にも同じ形の二重の「お休み」行を見つけ、振替先まで同じお休みの行があれば補わないようにした(Functions の再デプロイが要る)。表示だけの修正で在庫・`makeupSourceLabel` の作り方は不変。INV-04(spec-schedule-pdf §E-1-1・spec-parent-portal・確認リスト mk-1)。

## v1.5.761 (2026-12-17)
- fix: 講師日程共有(配布用盤面)に、退塾日の翌日以降の机の講師名と、基本データから削除した講師(名簿に居ない講師・日付によらず)の名前が出続けていたのを、共有するデータを作る段で空にした(オーナー承認 2026-12-17「退塾日後は隠す」「基本データから講師削除した講師も見えないようにして」)。退塾の判定は盤面と同じ純関数 `isDeskTeacherWithdrawnOnDate`(`basicDataModel.ts`・盤面の displayCells もこれを呼ぶ・盤面の挙動は不変)、削除は共有だけの決まり(盤面は名前をそのまま出す)で `shouldHideBoardShareDeskTeacher`(`boardShare.ts`)。公開 2 経路と署名用 compact の 3 か所に名簿(`teacherRoster`・ドキュメントには載せない)を渡し、名簿の変更(退塾日・削除など)だけでも同じ教室なら追い公開する。名簿が空なら何もしない。生徒・記録・机は残す。「自分の予定」の講師一覧からも消える。INV-04(spec-schedule-pdf §P-9・確認リスト my-2・テスト `boardShareWithdrawnTeacher.test.ts`)。

## v1.5.760 (2026-12-17)
- style: 講師日程共有の「自分の予定」で、同じ日の 2 行目以降の日付を薄くするのをやめ、全行を同じ濃さにした(オーナー指示 2026-12-17。日の区切りの太い線はそのまま・`src/App.css`・spec-schedule-pdf §P)。INV 対象外(見た目だけ)。

## v1.5.759 (2026-12-17)
- style: 講師日程共有の「自分の予定」を 1 コマ 1 行にしてスクロール量を減らす(オーナー指示 2026-12-17)。左に日付と何限＋始まりの時刻・右に生徒 2 欄、日付の見出しの帯はやめ日が変わる行の上に太い線、席番は行の title へ(BoardShareMySchedulePanel.tsx・boardShareMySchedule.ts・App.css・spec-schedule-pdf §P・INV 対象外)。

## v1.5.758 (2026-12-17)
- feat: 講師日程共有の「自分の予定」に休み・振無休・移・休日などの記録の席も出す(オーナー指示 2026-12-17)。コマ表が出す席は全部並べ、記録の席は印(「(休」など・振替元の休)表示設定)と日付の札もコマ表と同じ関数で決め、薄く見分けをつける。講師名だけで生徒も記録も無い机は従来どおり出さない(`boardShareMySchedule.ts`・説明書 8-3・確認リスト my-1・spec-schedule-pdf §P)。INV 対象外(見るだけの画面)。

## v1.5.757 (2026-12-17)
- feat: 講師日程共有(QR の共有ページ)のいちばん上に切り替え「コマ表｜自分の予定」を足した(講師の要望・オーナー確定 2026-12-17・全教室・機能フラグなし)。講師が自分の名前を選ぶと、今日から共有データの最後の日までで自分が机に居て生徒が 1 人以上いるコマ(と担当の集団授業)を日付順・月ごとのページで出す。下の操作バーは自分の予定側では「◀前の月｜YYYY年M月｜次の月▶」。1 コマの中身は共有のコマ表と同じ関数で決める(`src/components/board-share/boardShareMySchedule.ts`・`BoardShareMySchedulePanel.tsx`)。選んだ講師と開いていた側は端末にトークンごとに覚える。共有データ・公開処理・ルール・functions は変えない。仕様 spec-schedule-pdf §P・説明書 8-3・確認リスト my-1。出席にした席は出す(名前の後ろに「(出」)。INV 対象外(見るだけの画面の追加)。

## v1.5.756 (2026-12-17)
- fix: 提出用QR(生徒)で「通常授業のみ」と講習の希望コマ数を排他にした(案A・オーナー承認 2026-12-17)。両方入ったまま提出でき、アプリが通常のみを優先して講習の申込を取りこぼしていた(本番 緑が丘 2 件)。チェック時に合計コマ数つきで確認→希望コマ数・授業時間を空にし、チェック中は入力を無効化・送信時も空で送る(`src/components/submission/regularOnlyExclusion.ts`)。サーバーの講習提出 POST は生徒の通常のみ＋コマ数 1 以上を 400 で拒否し何も書かない(古い画面対策・`functions/src/lectureSubmissionRegularOnly.ts`・Functions デプロイ要)。既存の矛盾データとアプリ側の読み方は変えない。仕様 spec-special-session-submission §D・説明書 6-2・確認リスト ro-1。INV 対象外(入力画面の排他)。

## v1.5.755 (2026-12-14)

- chore: c002 の 2 教室へデモデータを入れる記録。確認リストに co-3(2 教室のデモの生徒と講師を見る)を足し、台帳 second-company-onboarding と記憶を更新(INV 対象外)
- 道具: デモ教室へ架空の生徒 30 人・講師 15 人・通常授業テンプレ(今週の月曜から)を入れる `tools/seed-demo-classroom.mjs` と Actions「Deploy Company Hosting」の `setup=seed-demo-data` を追加。2 社目のデモ 2 教室に見本のデータを入れるため(オーナー指示 2026-12-14)。書き込みは教室のデモ室長として `saveClassroomSnapshot` を呼ぶ 1 本だけ。データ作りは純関数 `src/utils/demoClassroomSeed.ts`(テンプレ保存と同じ関数を呼ぶ・テストで保証台帳の違反 0 を確認)。デモ室長でない教室・中身のある教室(`--overwrite` なし)・`main` は止める。アプリの挙動は変えない(INV 対象外)
- 道具 `tools/seed-demo-classroom.mjs` のレビュー指摘を修正: 版数の無い教室でも `baseVersion: 0` を送って版数照合を効かせる(読んでから保存までに室長が保存したら STALE で止まる)/全教室ぶんのデモデータ作りと、全教室の室長のサインイン＋Auth 側(`accounts:lookup`)のメールと UID の確認を、書く前に済ませる(1 つでも駄目なら保存 0 本)/Actions に `dry_run` 入力(保存の callable だけ呼ばない)/リージョンの形の検査・鍵の JSON が読めないときに中身を出さない/講師の表示名を画面と同じ `deriveManagedDisplayName` で作る(結果は同じ)/テンプレ保存の写し元の項目の並びを配線テストで見張る。本番 c002 へ流す前に、別の人のアカウントの教室へ書かないことを Auth 側でも確かめるため(INV 対象外)

## v1.5.754 (2026-12-14)

- chore: 台帳 second-company-onboarding と記憶を新しい決定(開発用教室は会社ごとに 1 つ)へ更新。台帳コメントの個人情報を伏せ字に。昇格で落ちるテストを実在フラグ名に頼らない形へ(レビュー指摘)
- feat: 開発用教室を会社ごとに 1 つにし、2 社目 c002(本番 `UzeM5oUdGKRB4IuGrcTS`)と検証環境の会社 demo(`8sn3WBVIGyfhsZLS6uZW`)の開発用教室を台帳へ登録した(オーナー決定 2026-12-14「main の開発者画面と同じように c002 にも」・12/12 の「全社でひとつ」は取り消し)。判定は (会社キー, 教室 ID) の完全一致のままで、main の行は不変。他教室バックアップの読み込みの権限判定を純関数 `functions/src/developmentBackupAccess.ts` へ切り出し(挙動は同じ)、同じ会社の中だけで動くことをテストで固定。仕様 spec-multi-tenant §7-14・runbook company-onboarding §8・計画 D-4 を改定。確認リスト co-1 は OK 済みで外し co-2 を追加(INV 対象外・会社の壁は spec-multi-tenant §4-2)。
- chore: 開発者画面から「Blaze 無料枠の目安」を外した(オーナー指示 2026-12-14・全社共通)。見積りの計算(教室データ全体を文字列にして大きさを測る useMemo)も App.tsx から消した。`backupRetentionEstimate.ts` は保持期間のスペックロックとして残す。確認リスト ad-1(INV 対象外)。

## v1.5.753 (2026-12-13)

- feat: 既存の会社へデモ室長つきの教室を Actions から足せるようにした(オーナー指示 2026-12-13「デモ用アカウントも作って教室を追加して・あとで差し替えられるように」)。新しい道具 tools/provision-classrooms.mjs(教室ごとにデモ用アカウント〔パスワードは誰も知らない〕と室長会員・教室・空の教室データを 1 回で作る・同じ名前の教室は飛ばす・失敗したら作ったアカウントを消す・UID/メールは出力しない)と、Actions「Deploy Company Hosting」の setup=add-demo-classrooms(入力 classroom_names)。空の初期データは App.tsx から src/utils/emptyClassroomPayload.ts へ挙動を変えずに切り出し、道具用の写し tools/empty-classroom-payload.json との一致をテストで固定。手順は docs/runbooks/company-onboarding.md §7-2
- chore: 本番の 2 社目 c002 に教室 2 つ(船橋芝山校・布佐校)をデモ室長つきで追加した記録。確認リスト co-1 を「追加済みの教室を開いて保存する」に書き換え、台帳 second-company-onboarding を更新(verificationChecklist.ts・developmentStatusLedger.ts・INV 対象外)

## v1.5.752 (2026-12-13)

- feat: 2 社目の会社 c002(会社名は仮の「仮会社」・オーナー指示 2026-12-13)を登録し、本番に作成した(src/company/profiles/c002.ts・tools/company-sites.json・.firebaserc・firebase.json)。Actions「Deploy Company Hosting」(setup=create-company-and-deploy・run 49058835587)で会社の文書・main の開発者 2 人・サイト komahyou-c002 を作り配信まで 1 回で通った。外形監視の対象に追加。確認リスト co-1 を本番の会社のサイト向けに書き換え、台帳・手順書に記録

## v1.5.751 (2026-12-12)

- docs: Claude の記憶に「2 社目の受け入れ」を追加(.claude/memory/komahyou-second-company-onboarding.md・オーナー決定 2026-12-12 と会社の作成〜配信の流れ。アプリの動きは変わらない)

## v1.5.750 (2026-12-12)

- feat: 会社サイトの配信ワークフロー(deploy-company-hosting.yml)をオーナーの手作業なしで通せるようにした。会社ごとの secret が無ければ既存の FIREBASE_WEB_ENV / STAGING_FIREBASE_WEB_ENV から workspace キーと会社キーの 2 行だけ置き換えて作る(company-deploy-guard.mjs の deriveCompanyEnvText / --derive-env・同じ env 検査を通す)。入力 setup=create-company-and-deploy で、ビルド前に会社の文書の作成と main の開発者の写し(provision-workspace.mjs --developers-from main)・Hosting サイトが無ければ作成を行う。company-sites.json の「本番のサイト必須」を monitor: true の会社だけにし、検証環境だけの架空の会社 demo(仮社名・komahyou-demo-staging)を登録(profiles/demo.ts・.firebaserc・firebase.json)。main のビルド出力・URL・配信経路は不変(計画 plan-2026-12-12-second-company-staging-rehearsal Task 2・spec-multi-tenant §12)
- feat: 会社作成ツールに `--developers-from <会社キー>` を追加。既存の会社の会員一覧を読むだけで developer を新しい会社へ写す(表示名・小文字メール・billingAllowed だけ写し、ほかの項目は写さない)。GitHub Actions(公開ログ)から流すとき UID・メールを入力や出力に出さないため。ガードは写し元の会員一覧の GET 1 つだけ許可を足し、写し元への書き込みと集合外の UID への書き込みは拒否・エラー文の UID は伏せ字・トークンは FIRESTORE_ACCESS_TOKEN を優先(tools/provision-workspace.mjs の buildCopiedDeveloperMemberDocs / provisionWorkspace・計画 plan-2026-12-12-second-company-staging-rehearsal Task 1)
- fix: `npm run emulators:firebase` を `--only auth,firestore,hosting:main` に(firebase.json に会社 demo の hosting を足したので、`hosting` 全部を起動すると「Deploy target demo not configured」で止まるため)。`tools/provision-workspace.mjs` の実行後の案内文も、今の流れ(リポジトリ側の登録 → Actions「Deploy Company Hosting」・サイト作成と secret 登録は不要)に直した。
- docs: 2 社目の受け入れを今の流れに更新。runbook company-onboarding を Actions 1 回(`setup=create-company-and-deploy`)の流れに書き直し、2026-12-12 の検証環境の予行(架空の会社 demo・約 2 分・詰まりなし)を記録。開発用教室は全社でひとつ(`main` のもの)に改定(spec-multi-tenant §7-14・§6-2・§12-1・計画 D-4)。台帳 second-company-onboarding と確認リスト co-1(検証環境の会社のサイトで教室を 2 つ追加・版は v1.5.711 据え置き)を更新。

## v1.5.749 (2026-12-11)

- feat: 基本データの生徒一覧の「在籍生徒」「退塾生徒」ボタンに人数を表示(例「在籍生徒 123人」)。退塾処理のあとに人数が合っているかその場で確かめられる。数えるのは一覧に出る行数(削除済みは含まない・絞り込みでは変わらない)。表示だけで在籍判定は不変(Issue #94・BasicDataScreen.tsx・basicDataModel.ts の formatStudentRosterTabLabel・確認リスト rc-1)

## v1.5.748 (2026-12-10)

- fix: 保存のたびのトークン取り直しが一瞬の回線切れ(`auth/network-request-failed`)で落ちると、3 回の自動やり直しに入らず 1 回で保存失敗になっていた。`isTransientFirebaseSyncError` の一時エラー判定へ追加(容量超過・差分保存の印は従来どおり再試行しない。Issue #93・`src/utils/saveProgressMessages.ts`)(INV-02)

## v1.5.747 (2026-12-07)

- feat: 空フォーマット印刷に「集団授業の行を入れる」チェック(集団コマのある期間だけ・初めは選んだ生徒が中3のときだけオン・オフで集団の行と集理・集社を画面と印刷から消す)と、コマ・時限・日付を押して灰色(授業なし)に塗る機能(空フォーマット専用の localStorage に保持・「塗りをすべて消す」)を足した。資料請求用に中3以外の形と授業のない時間を刷りたいという質問への対応・全教室同時・フラグなし(Issue #92・scheduleHtml.ts の openEmptyFormatPrintWindow/buildEmptyFormatShadingScript・scheduleHtml.emptyFormat.test.ts・確認リスト ef-1/ef-2・spec-schedule-pdf §I-1・spec-group-lesson §E・user-manual 8-2)

## v1.5.746 (2026-12-04)

- chore: 学年ごとの講習期間(§A-2)の作業 6(仕上げ)。確認リストに gp-1〜gp-5(開発用教室だけ・v1.5.746 で入る・版は据え置き)、進行中テーマ台帳の行を「開発用教室・テスト教室で先行中・確認リストの結果待ち」に、仕様 §A-2 の見出しを先行中にして実装で決まった点(一覧の表記・Excel の列・編集完了まで保存しない・確認と取り消し・Excel 取り込みは確認なし・灰色は画面でも印刷でも・つなぎ機能は全体の期間・教室の切り替えでは書き直さない)を §A-2-8 に追記(INV-09/07/08)。
- fix: 学年ごとの講習期間(§A-2)の作業 6(レビュー指摘)。発行済みQRを書き直す effect の「前回の記録」を開いている教室ごとにし、教室を切り替えただけでは(同じ講習 ID を持つ開発用教室へのコピー等でも)期間・日程公開の違いで書き直さない(判定 selectLectureSubmissionRewriteSessionIds・INV-08)。生徒日程表で生徒の期間外の日が休校日でもあるときは休校日の色だけにする(画面と紙の色を揃える・INV-09)。名簿で引けない生徒は標準の期間で警告を判定すること・一括切り替えの範囲検査をテストで固定。
- feat: 学年ごとの講習期間(§A-2)の作業 5。生徒日程表の登録モーダルの見出し・置けるコマ数・不可コマを付けられる範囲をその生徒の期間にし、講習の期間内でもその生徒の期間の外の日を薄い灰色(is-outside-lecture-period)にする。講習集計結果の見出しに学年ごとの期間(例「（中3: 〜4/14）」)を添える。生徒の期間は TS 側(buildStudentLecturePeriodsPayload → resolveStudentLecturePeriod・開始日の学年)で計算し payload の studentLecturePeriods で渡す(埋め込みスクリプトは読むだけ)。生徒日程表と印刷用生徒日程表の両方の経路で同じ。学年の期間を使わない講習では payload に項目を作らず今と同じ。期間の帯・期間セレクト・回数表の希望数・講師日程表は変えない(scheduleHtml.ts・INV-04 / INV-09)
- fix: 学年ごとの講習期間(§A-2-5)の伸ばすときの確認に、人数に加えて期間が伸びる提出済みの生徒の表示名の一覧を添える(先頭 10 人＋「ほか N 人」・仕様の「人数と一覧を見せる」に合わせる。lecturePeriodChange.ts の buildExtendedStudentNamesLine・App.tsx・INV-07)
- feat: 学年ごとの講習期間(§A-2)の作業 4。提出用QRの生徒の文書の期間と、QR を出す生徒の在籍判定をその生徒の期間(resolveStudentLecturePeriod・INV-09)にし、講師は全体の期間。期間を後から変えたら発行済みQRの sessionStartDate / sessionEndDate を書き直す(後追い反映 buildSubmissionDistributionPatch に期間を足し、期間の署名が変わった講習を日程公開の切り替えと同じ所で書き直す。以前は発行時に凍結され、学年の期間を使わない講習でも期間を変えても QR が変わらなかった穴の修正。提出内容は書かない・INV-07／操作中の教室だけ・INV-08)。「編集完了」で提出済みの生徒の期間が伸びるときだけ確認を出し、断ると編集前へ戻す(lecturePeriodChange.ts)。
- feat: 学年ごとの講習期間(§A-2)の作業 3。未消化講習の項目の期間をその生徒の期間(resolveStudentLecturePeriod)にし、自動割振の候補日・週の用意・モーダルの期間表示が追従する。警告「絶対事項: 講習期間内割振」と「未消化振替も同時に」の候補日もその生徒の期間で見る(生徒×講習で結果を使い回す)。つなぎ機能(ほかの講習期間への割振)はそのまま併用。項目の無い講習・生徒を渡さない呼び出しは今と同じで、残数の数と消化順は変えない(lectureStock.ts / ScheduleBoardScreen.tsx / studentLessonLedger.ts・INV-09 / INV-06)
- feat: 学年ごとの講習期間(§A-2)の作業 2。フラグ lectureGradePeriods(開発用・テスト教室)の教室だけ、特別講習の作成・編集欄に折りたたみ「学年ごとに期間を変える」(学年ボタン＋期間＋行の追加/削除・新学年の注記・講師の期間)を出す。保存は行の検査→全体の期間の計算→全体の期間で重なり検査。一覧に学年ごとの期間を添え、Excel は列を増やさず開始日・終了日=標準の期間として往復し既存講習の行を残す。フラグ OFF の教室でも項目のある講習の編集保存で項目を落とさない。編集保存の直前の確認の差し込み口 confirmStudentPeriodChange を用意(SpecialSessionScreen.tsx・INV-09)
- feat: 学年ごとの講習期間(§A-2)の作業 1。講習に任意項目 studentBasePeriod / gradePeriods の型を足し、生徒の期間を決める 1 本の関数 resolveStudentLecturePeriod(開始日の学年を生年月日だけで引く)・全体の期間の計算・行の検査・一覧の添え書き・新学年の注記を純関数で用意(lectureGradePeriods.ts＋テスト)。まだどこからも呼ばないので動作は変わらない(INV-09)
- docs: 学年ごとの講習期間をオーナー確定(2026-12-04・Q1〜Q5 すべておすすめ)。正本 spec-special-session-submission §A-2 を新設し、実装計画 docs/plan-2026-12-04-lecture-grade-periods.md を作成。設計案の写しは削除。spec-auto-assign-rules §D-2 につなぎ機能の 2 段の撤去予定を追記、spec-index と進行中テーマ台帳(2 行)を追随(コードの動作は変えない)

## v1.5.745 (2026-12-04)

- feat: 講習の自動割振の「ほかの講習期間にも割り振る」チェック(lectureCrossSessionAutoAssign)を開発用教室・テスト教室だけから全教室へ昇格(確認リスト lx-1 OK のため・動作コードは変えずフラグの scope だけ・台帳の行を消し確認リストは lx-1 を外して lx-3 を追加)
## v1.5.744 (2026-12-04)

- test/chore: 他講習期間への割振のテストを 2 件足した(戻した在庫も extraRanges で B の期間の日に置ける・B に科目数を出し直すと対象から外れ警告が戻る＝データで決まる)。確認リストに lx-2(非公開の講習のコマが別の公開中の講習の提出ページに出ない)を足した(動作コードは変えない)
- feat: 講習の自動割振をほかの講習期間へも広げる。未消化講習のモーダルにチェック「ほかの講習期間にも割り振る（講習名）」(既定 OFF・開くたび OFF・新フラグ lectureCrossSessionAutoAssign=開発用教室・テスト教室だけ)。入れたときだけ、その生徒が出席不可日だけ(希望コマ 0・提出済み・講師専用でない)を出した別の講習の期間も候補にし、週も用意する。コマは元の講習の分のまま(台帳・戻し先・登録解除は元の講習に閉じる＝INV-06 に触らない)。盤面の警告「講習期間内割振」も同じ判定 1 本で、その期間のコマには出さない(フラグに関係なくデータで決まる・INV-09)。チェック OFF なら今と同じ(lectureCrossSessionAssign.ts・ScheduleBoardScreen.tsx・featureRollout.ts・確認リスト lx-1・spec-auto-assign-rules §D-2・オーナー決定 2026-12-04) INV-06 / INV-09
- fix: 提出用QRの「組まれたコマ」に、公開中の講習の期間へ置いた非公開の講習のコマが載っていた穴を塞ぐ。講習コマはコマ自身の講習(specialSessionId)も公開のときだけ載せる(保護者QR の isLectureEntrySessionPublished と同じ)。ID の無い古いコマ・フラグ OFF の教室は今どおり(submissionOccupiedSlots.ts・App.tsx・spec-special-session-submission B-2)

## v1.5.743 (2026-12-04)

- feat: 分割保存 段階 C の端末の台帳(教室ごとの「サーバーの目次の部品ハッシュ」・メモリだけ)を追加。読込で目次の教室だけ記録(旧形式の教室は記録しない・INV-14)、保存成功の応答の partHashes を版数と組で記録(無ければその教室を消す・失敗では触らない)、ログアウト・教室を開く・各種の復元・JSON 読込・Feature B 読込・初期設定のリセットで消す(INV-08)。送り方はまだ変えない(classroomSnapshotPartsLedger.ts・workspaceStore.ts・adminFunctions.ts・App.tsx)
- feat: 分割保存 段階 C の端末の差分送信。開発用教室・テスト教室だけ(新フラグ weeklySplitDeltaSave・development-only)、保存を「変わった部品だけ」(partsSave)で送る。送る部品は毎回手元の中身から分割＋全部品のハッシュで決め(参照で省かない・INV-02)、ハッシュはサーバーと同じ計算(実データ形で突合・INV-14)。食い違いは同じ saveId・同じ中身で 1 回目=返された部品を足して、2 回目=全量、3 回目はあきらめて通常の失敗(INV-03・App の一時エラー 3 回とは別に数える)。非対応・形の不正・手元の検査に落ちた・準備に失敗したときは従来の形(教室データ全体)で 1 回送り直し、保存を止めない。本番の教室は従来の形のまま。失敗時の控え・JSON 退避は従来どおり(INV-07 に触れない)(snapshotPartsSaveRequest.ts・adminFunctions.ts・saveProgressMessages.ts・featureRollout.ts・developmentStatusLedger.ts・INV-14 マトリクス +2 行) INV-02 / INV-03 / INV-07 / INV-14
- feat: 分割保存 段階 C の確認の道具 `tools/save-attempts-report.mjs`(読み取りだけ・Firestore の runQuery だけ・`--workspace`・`--classroom` 必須)。保存の記録(saveAttempts)を 1 保存 1 行(時刻・版数・送り方・送った部品・送った量・サーバーの時間・保存の通信の合計(端末)〔次の保存の記録から〕・送り直し・結果)で出し、普段の差分の保存(週の部品 2 個以下・テンプレの保存などは「判定の対象外(参考)」)の送った量 300KB 以下・保存の通信の合計の中央値 5 秒以内・食い違いのあと同じ saveId で成功・失敗の残りなしを判定(終了コード 0 / 1 / 2)。出す項目は白リストだけ(UID・端末情報・エラー文は出さない)。オーナーは開発用教室でいつもどおり保存するだけ・数字は Claude が読む(オーナー指示 2026-12-04・純関数 save-attempts-report.lib.mjs とテスト)
- fix: 分割保存 段階 C の端末の軽い直し(Task 5 のレビュー)。食い違いの送り直しで部品の組み直し(圧縮など)に失敗したら、準備の失敗と同じく従来の形で 1 回送る(保存を止めない)。端末の診断の数値も端末で 0〜600000 に収め、送り直しの buildMs は組み直しの時間だけと明記(snapshotPartsSaveRequest.ts) INV-03
- chore: 確認リストに分割保存 段階 C の確認 ds-1(開発用教室・コマを動かして保存 → テンプレを変えて保存 → もう一度動かして保存を 2 回くり返し読み込み直す〔計 4 回・普段の保存の時間が次の記録に入るように〕。数字は求めない・版は据え置き)。進行中テーマ台帳の classroom-snapshot-capacity を「開発・テスト教室だけの機能」へ移し(次の一手=オーナーが 4 回保存 → Claude が記録を読む → 全教室へ)、段階 D(古い週の整理)を保留の別の行 snapshot-old-weeks-archive に分けた。仕様 §9 の見出し・§9-17(照合の順・buildMs・確認の道具)、戻し手順(Functions の反映は授業時間外に)・監視の手順(道具の使い方)、記憶を今の状態に更新

## v1.5.742 (2026-12-04)

- feat: 週単位の分割保存 段階 C のサーバー配線(Functions)。保存の関数が「変わった部品だけ」の保存(partsSave)を受けられるようにした(端末はまだ従来の形だけを送るので、いつもの保存の書く文書・目次・判定の順は変わらない・応答に compositeHash / partHashes〔読み戻した目次から〕/ sendMode が増える)。送らない部品の申告ハッシュは目次と同じトランザクションの中で照合し、食い違えば何も書かずに PARTS_BASE_MISMATCH(記録 base-mismatch・通知なし)、目次の無い教室へは PARTS_FORMAT_UNSUPPORTED、部品の不正は invalid-argument＋開発者へ parts-invalid。同じ saveId の照合は分割形式で書く保存では全体ハッシュに(デプロイ前の記録とも照合して再送を already-exists にしない)、0 件の core を送る保存は事前にも止める、受け付けの大きさ(32MiB)と解凍後の大きさ(64MiB)に上限。確認用に saveAttempts へ sendMode・送った部品・受けた量・serverMs・mismatchKeys・前回の試行・端末の診断(clientDiag)を記録(INV-14 / INV-03 / INV-07・functions/src/index.ts・snapshotPartsWriter.ts・snapshotStorageFormat.ts・saveFailureAlert.ts)。

- feat: 週単位の分割保存 段階 C の下ごしらえ(サーバー側・保存の挙動は変わらない)。変わった部品だけ送る保存リクエストを受けるための純関数を足した: 送られた部品の検査・解凍・中身からのハッシュ計算(端末の申告ハッシュは送っていない部品にだけ使う・ui の形も検査)と、送っていない部品の申告ハッシュを目次と照合して違えば何も書かずに「送り直して」と返す判定(版数照合のあと・目次が旧形式/無い/壊れているときも同じ)。core を送らない保存は目次の管理データ件数を引き継ぎ、空データ上書き拒否は core を送ったときだけ効く。従来の形の保存は同じ道を同じ結果で通る(INV-14・INV-03・INV-07・functions/src/snapshotPartsWriter.ts・件数の数え方は中身を変えずに functions/src/classroomManagementCount.ts へ移した・テスト snapshotPartsWriter.test.ts・仕様 spec-save-restore §9-4)
- feat: 週単位の分割保存 段階 C(変わった部品だけ送る)の下ごしらえとして、共有の純関数を足した(アプリの挙動は変わらない・まだどこからも呼ばない)。差分の保存リクエストの形の検査(部品キーが送る／送らないにちょうど 1 回ずつ・週キーの書式と番号の付け方・ハッシュの書式)、送られた週の中身と申告キーの照合、並びから全体ハッシュの入力を作る関数、食い違いのあとの送り直しの判定(1 回目=キーを足した差分・2 回目=全量・3 回目=あきらめる)。後続のサーバー・端末の作業がこれを使う(src/utils/classroomSnapshotParts.ts・functions へ複製・テスト classroomSnapshotParts.test.ts・仕様 spec-save-restore §9-4)

## v1.5.741 (2026-12-03)

- fix: メモリの使いすぎを減らした(利用者から「ブラウザが Out of Memory の画面になる」と報告 2026-12-03 への対策。落ちたときの操作は未確認)。計測(日大前校の形・手元): 常駐 155→42MB・週送りを続けたときの山 約 1,000→150MB・生徒日程表タブを開いた後 265→77MB。未保存判定の等価関係は変えていない(INV-02・内部の変更)。App.tsx に全文の署名を戻さない配線テストつき。未保存判定のデータ署名が教室データ全体の JSON 文字列(本番大の教室で 1 本 15〜17MB)で、何世代も残って常駐ヒープ約 155MB のうち約 114MB を占め、盤面を 1 回変える・週を送るたびに約 90MB のごみを出していた。署名の各部分を JSON 文字列の短い要約(長さ＋53bit ハッシュ 2 本)にして署名を数百文字にした。比較(等しいか)にしか使わないので未保存判定の挙動は変わらない。配布用盤面の公開署名(前回と同じなら公開しない)も同じく要約にした(token・教室名・外部生は署名に残す)(新規 src/utils/dataSignatureDigest.ts・src/App.tsx・回帰テスト dataSignatureDigest.test.ts)

## v1.5.740 (2026-12-01)

- feat: 保護者用QRの「全員分印刷」で並べ方を 3 択から選べるようにした（1人1枚／A4に8人（すき間あり・切り取り線・中央寄せ）／A4に10人（市販の A4 名刺用紙 10 面と同じ位置・上下 11mm 左右 14mm））。確認の所のラジオで毎回選び、押すたびに「1人1枚」へ戻す（覚えない）。紙の枚数と、詰める形のときだけ「倍率 100%」の案内を出す。1人1枚の出力・発行の流れ・INV-08 の中止は不変で、並べ方は最後の HTML 組み立てにだけ効く（オーナー回答 2026-12-01・spec-parent-portal §K-6・全教室・フラグなし・確認リスト pc-3）(parentPortalQr.ts・ParentPortalQrModal.tsx・BasicDataScreen.tsx・App.css)

## v1.5.739 (2026-12-01)

- feat: QR で開くページ(保護者QR `/p/{token}` と講師日程共有)に「ホーム画面に追加すると、次から QR を読まずに開けます」の帯を出し、ホーム画面のアイコンから開くと全画面になるようにした(アイコンの有効範囲 manifest scope はそのページだけ＝`/p/`・`/board-share/`。教室アプリ本体・講習の提出 QR `/s/` は範囲の外。共有 QR の `/share.html?token=…` は share.html で開いたときだけ `history.replaceState` で `/board-share/{token}/` へ付け替え・resolveBoardShareCanonicalPath・useInstallGuide のテスト追加)(オーナー選択 案 1・計画 docs/plan-2026-11-30-qr-page-install-guide.md・全教室・フラグなし)。Service Worker は入れない(main.tsx の登録解除・キャッシュ掃除はそのまま)。manifest はトークン入りの URL(`/p/{token}/manifest.webmanifest`・`/board-share/{token}/manifest.webmanifest`)で差し込み、firebase.json の rewrite で静的な public/parent-portal.webmanifest・board-share.webmanifest へ回す(start_url "." でアイコンがトークン付きの URL を覚える)。帯は日程・共有データが出たときだけ(無効・失効の画面では出さない)・閉じたら出さない・全画面で開いたら出さない。保護者ページの起動 URL `/p/{token}/` は resolveParentPortalLaunchRedirect で `/p/{token}` へ付け替える(経路判定の前後固定は緩めない)。共有のアイコンの起動 URL `/board-share/{token}/` は share.html へ rewrite(index.html だと共有ページの CSS が無く崩れるため・計画からの調整)。仕様 spec-parent-portal §0-9・spec-schedule-pdf §O・確認リスト ig-1〜ig-3(版は v1.5.711 据え置き)(installGuide.ts・useInstallGuide.ts・InstallGuideBanner.tsx・ParentPortalPage.tsx・BoardShareScreen.tsx・main.tsx・parentPortalRoute.ts・firebase.json)

## v1.5.738 (2026-11-28)

- feat: 講師日程共有(配布用盤面 boardShares)で送る週を「今日を含む週以降」から「先月の同じ日を含む週以降」へ広げた。講師が過去の週の予定を確かめたいという室長の質問に応えるため(Issue #91・オーナー確定 2026-11-28・全教室・フラグなし)。先月に同じ日が無いときは先月末日に丸める・該当なしは全週を送る(従来どおり)・開く日は今日のまま・振替先日付の解決(全週)と署名・圧縮は不変。App の非公開関数を `boardShare.ts` の `selectBoardShareCells` / `resolveBoardSharePastLimitDateKey` へ移してテスト(`boardShareCells.test.ts`)。仕様 spec-schedule-pdf §N-1・確認リスト bs-3。大きさは本番実測で緑が丘 約 12%・日大前 約 23%(1MiB 比)。あわせて共有画面の最初の日付を `resolveBoardShareInitialDateKey` に切り出し、端末に保存した前回の日が今週(月曜はじまり)より前なら今日から開くようにした(過去へ戻って閉じても次は今日から・今週の中の日と未来の日の復元は従来どおり・`boardShareInitialDate.test.ts`)。過去 1 か月の週を直したときも共有が更新される。

## v1.5.737 (2026-11-25)

- fix: 講師の提出用QRで、机の生徒1が休み(席が空になり記録は別欄へ移る)で生徒2が授業を受けるコマが空きに見えていた(INV-04・本番日大前で 4 件)。講師のラベルを生徒1(studentSlots[0])だけで決めていたため ''になっていたのを、席順(生徒1→生徒2)で最初にいる生徒の種別で決めるようにした。生徒1がいる机の結果・講習非公開時の分岐・生徒側マップは不変。生徒が 1 人もいない机とメモだけの机は今までどおり空きに見える(空のラベルも書かなくなった・テストで固定)。確認リスト sq-1(submissionOccupiedSlots.ts・verificationChecklist.ts)

## v1.5.736 (2026-11-15)

- style: 講師日程共有のページ(講師がスマホで開く BoardShareScreen)を 1 行 1 机(席番｜講師｜生徒｜生徒・コマ表と同じ並び)にし、生徒の欄をコマ表と同じ 2 段(上=名前と日付の札、下=授業の印・学年・科目・講師の種別)・字を大きくした(オーナー指示 2026-11-15・spec-schedule-pdf §N・見た目だけ)。旧形は講師の帯 10px・生徒 9px 固定で小さかった。字は机の行をコンテナにして行の高さと幅から CSS だけで決める(名前 11〜22px・下段 9〜16px・コンテナクエリ非対応は画面の高さ ÷ 机の数から 11〜14px/9〜11px・行が低いと講師名は 1 行)。記録の印「(休」は名前と別の欄にして長い名前の「…」に巻き込まない。2 段の文字は純関数 resolveBoardShareSeatLines に切り出し、生徒の居る席に記録の印を付けない INV-04 の規則(resolveBoardShareSeatView)はそのまま通す。共有データ・日付ラベル・フッター・layoutNonce は不変。確認リスト bs-2(BoardShareScreen.tsx・App.css・boardShareSeatLines/boardShareRowLayout.test.ts)

## v1.5.735 (2026-11-14)

- fix: 全員分印刷のレビュー指摘を反映(同じ版の feat の手直し)。確認は window.confirm をやめモーダル内の「印刷する」「やめる」へ(クリックの中で印刷ウィンドウを開く)、開いた直後に「作成中…」を書き、書く前に閉じられていないかを確かめる、本体を runParentPortalQrBulkPrint へ切り出して例外でも投げ返さず画面側も finally で進み具合を必ず消す(モーダルが閉じられなくならない)、走らせるたびの番号と押した時点の教室を握り、閉じた・画面を離れた・教室が変わったら残りを投げず写しも反映せず印刷の画面を閉じる(INV-08)、対象は行の QR ボタンと同じ在籍一覧(削除済みを除き学年→名前順・spec K-6 を書き換え)、失敗した生徒名は一覧の順。1 人分の印刷 HTML の完全一致テストを足した(parentPortalQr.ts・ParentPortalQrModal.tsx・BasicDataScreen.tsx・App.css・確認リスト pc-2 の操作文)
- feat: 保護者用QRのモーダルに「全員分印刷」を足した(オーナー指示 2026-11-14・spec-parent-portal §K-6)。今日在籍中の生徒全員(行の QR 判定 resolveParentPortalQrRowState が hidden 以外・名簿順)を 1 人 A4 1 枚で印刷し、各ページは 1 人分と同じ名刺(CSS・ロゴ・連絡先・発行日を共有し、1 人分の出力は 1 文字も変えていない)。保存待ちの生徒がいれば押せない・確認で人数と未発行の人数を出す・未発行はその場で発行し全員 getOrIssue(reissue:false・4 並列)で権威トークンを確かめる・押した直後に印刷ウィンドウを開く(ポップアップ回避)・「作成中 n/N」・一部失敗は成功分だけ印刷して名前を出す・全員失敗は印刷しない。確認リスト pc-2(parentPortalQr.ts・ParentPortalQrModal.tsx・BasicDataScreen.tsx・App.css)

## v1.5.734 (2026-11-13)

- fix: テンプレ保存で、テンプレの生徒を別の日へ移した(移)の記録)机に手入力の生徒が居ると、机の講師の ID が消え、講師日程表でその生徒が机の講師と基本データの担当講師の 2 人に出ていた(INV-01・Issue #88・画面の自動巡回のでたらめ操作が発見・何も変えない保存でも出た)。テンプレの生徒が全員置かれない机で、差分反映(`templateConflictRules.ts`)・揃え(`alignTeacherIdentityWithRemerge`)・再マージ(`mergeManagedWeek` の管理授業でない机の枝)の 3 か所が非 manual の講師の ID を外していたのを、授業か記録が残る講師名のある机では保つようにした(どの机に誰を置くか・保留・知らせは不変・再マージの不動点も保つ=INV-03)。マトリクス 4 行・確認リスト ti-1・Issue #89 を台帳へ(来週以降に直す)。

## v1.5.733 (2026-11-12)

- chore: でたらめ操作の手直し 1。テンプレ保存の §9-15(手置きの講師 X が別の講師 W の授業の机に居て W が新しいテンプレに居る)で X のテンプレの机の生徒が講師なしで残るのは知らせるだけに(誤報・台本 a・d にも効く)、休日解除で残る科目の抑止はテンプレのその曜日・時限の科目と照合、振替の借りの鍵は「振替元を 1 つ足したときの残の増え方」を期待値にして比べる、読み込み直しは保存ボタンが clean になるまで待つ(手の列を時間差でずらさない)、元に戻すの上限を読めなければ流さない。見つけたアプリの不具合 Issue #88(INV-01)・#89(INV-06)は未修正(tools/ui-patrol/checks.ts・stock.ts・scenarios.mjs・randomOps.mjs)
- chore: 画面の自動巡回のでたらめ操作(`--random <n>`)を育てた(第 2 段の最後・既定では流さない)。台本 b・d・e・f・g の操作を部品にし、重みつき・種つきで選んで 1 手ごとに点検(出欠の解除・講師の休みの解除を部品に足し、台本の操作は `scenarios.mjs` の共有の関数へ外へ出した)。同じ種なら同じ列・`--random <k>` で k 手目まで流し直せる・`--baseline-ref` で列が違い始めた手を出す。実走で分かった点検の誤報 3 つを最小に直した(アプリの元に戻すの履歴は 10 まで・休日解除で科目だけ編集したテンプレの授業の振替の抑止が残るのは仕様・振替の借りのある生徒は休日の +1 を比べない)。アプリは変えていない(tools/ui-patrol/randomOps.mjs・scenarios.mjs・checks.ts・stock.ts・driver.mjs・baseline.mjs・report.mjs・docs/runbooks/ui-patrol.md・docs/test-strategy.md)

## v1.5.732 (2026-11-12)

- fix: 丸ごと振替で、元の日の手置きの講師 X が振替先の同じ時限の**別の机**にも居ると、作成のあと振替先のそのコマで X が 2 机になっていた(INV-01・Issue #87・画面の自動巡回の台本 g が発見)。重なりの検査が同じ番号の机どうししか見ていなかったため。オーナー決定(2026-11-12「作る前に止める」・spec-template-conflict-v2 §3・§9-28)で、作成の結果の盤面(差分反映と再マージの後)でそのコマの同じ講師が新しく 2 机になるなら作らずに理由の画面を出す(同じ講師かは講師の一意の権威 `isTeacherElsewhereInCell`・埋め草・休みの記録だけの机・削除記録は数えない・操作の前から 2 机だった分は数えない)。結果が 1 机に収まる形(振替先自身のテンプレの X が処分で外れる・元の日のテンプレの X が手置きの X に譲る)は今どおり作れる。兄弟の解除(作成で移した X を元の日へ戻す時限の別の机に、あとから X を置いた)も同じ考えで止める(文は「振替元の日に後から置いた講師を外してから、解除してください」)。前から 2 机のコマに 3 机目ができる形も止める。画面の自動巡回の台本 g は、振替先が全部断られたら次の振替元を試す(`otherSources`)。確認リスト wd-1(`ScheduleBoardScreen.tsx` の `collectNewDuplicateTeachersInCells`・`wholeDayTransferPairTeacherUnique.test.ts`・`inv01-teacher-attribution.matrix.test.ts`・`tools/ui-patrol/dayOps.ts`・`scenarios.mjs`)。

## v1.5.731 (2026-11-12)

- chore(道具): `--incidents` の手直し(レビュー)。件に「流す日」(`today`)を持たせ、道具の今日とブラウザの中のアプリの時計(Playwright の `clock.install`・その日の JST 9:00 から本物の速さで進む)をその日にして流す(実際の今日で流すと台本の反映日が進み、緑が丘の件の事故の印は 11/23 以降 0 件になっていた。`--baseline-ref` の変更前も同じ日。種データの保存時刻もブラウザの時計で付ける)。固定した日で修正前のアプリが事故の印 8 件を出すことを確かめた。変更前との突き合わせを 2 段にした(手順の題名まで同じ組が先・残りを台本の記号＋所見の鍵で「前から(別の手順)」に。候補の数・順のずれで誤って「新しい」が出ない)。変を出したあと途中で止まった件も全体の 1 に数える。台本 g の点検の誤報を直した: 休日の解除のあと、仕様で消えた手入力の講師が同じコマの講師の居なかった机にテンプレの講師として入った分は知らせるだけ(`holiday-teacher-template-placed`・手で動いた・別の講師・生徒の居る机は止めるまま)。緑が丘 11/11 03:00 の形の台本 g は、丸ごと振替で同じ講師が 1 コマに 2 机になるアプリの不具合(INV-01・Issue #87)の 2 件だけで止まる(アプリは直していない)(tools/ui-patrol/incidents.mjs・driver.mjs・baseline.mjs・checks.ts・report.mjs・tools/ui-patrol.mjs)
- chore(道具): 画面の自動巡回に「過去の事故の日の形を決まった一覧で流す」`--incidents` を足した(第 2 段の順 2・**既定では流さない**=既定は最新のデータだけ・約 10 分のまま。テンプレ・再反映・保存/読み込みを触った変更のときに足す)。一覧 `tools/ui-patrol-incidents.json`(名前・時点・教室・事故の形・台本・備考。実名と生徒/講師の ID は検査が断る)に、緑が丘 2026-11-10T03-00(テンプレ保存の事故・v1.5.715〜717)と日大前 2026-11-11T03-00(Issue #84・v1.5.719)の 2 件。件ごとに時点が教室別の形かを GET で確かめ、その時点のデータ・教室・台本で流して `<out>/<名前>/` に報告(見出しに件の名前と時点)・まとめ `incidents.txt`。全体の終了コードは どれかに変 1(流せない件があっても変を 2 に隠さない)・変なしでどれか流せず 2・全部 0。`--baseline-ref` と一緒なら件ごとに比べる(`--key`・`--seed-file`・`--classroom`・`--scenario`・`--baseline`・`--json` とは併用を断る)。今のコードは 2 件とも変 0、修正前のアプリでは変 26 件・50 件(消えた変として見える)。ついで: `--baseline <report.json>` は台本・移動の数・種・でたらめ・今日・データの時点・教室の違う報告と、条件の記録の無い古い報告を断る(報告に `conditions`)。変更前との比較の鍵に手順の題名と何本目かを入れ、同じ台本の別の手順の同じ文の所見を「前から」に数えなくした。アプリの挙動は変えていない(INV-02 の事故の形の見張り・tools/ui-patrol/incidents.mjs・options.mjs・baseline.mjs・fetchData.mjs・report.mjs・tools/ui-patrol.mjs・runbook ui-patrol §6)

## v1.5.730 (2026-11-12)

- chore(道具): 画面の自動巡回に台本 h(講習の自動割振)を足した(既定では流さない・`--scenario h`)。「未消化講習」の生徒の行から講習だけ／未消化振替も同時に、を 1 回ずつ押し、置いた席のほかが変わらない(INV-02)・期間・講師のいた机・同じコマに 1 席(INV-01)・出席不可と制約事項(確かめられる範囲)・在庫が置いた数だけ減る(INV-06)・2 回目は何も変えない(INV-03)・元に戻す・保存→読み込み直しを点検(tools/ui-patrol/autoAssign.ts・checks.ts・stock.ts の lectureRows)。期間の終わりが今日以降の行だけ選ぶので、講習の提出の前の今は 2 校とも候補なしで飛ばす(選んだときだけ流す台本 g・h は候補なしを中断にせず飛ばし、選んだ台本がどの教室でも候補なしのときだけ終了コード 2・既定＋h で前の台本の「変」を隠さない)。週の選択でコマの無い日(休日)の週も開けるようにし、データに無い間の週は注に出して続ける。丸ごと振替でできた休みの講師の知らせの文を「今のまま」(オーナー決定 2026-11-11)に直した。アプリは変えていない。

## v1.5.729 (2026-11-12)

- fix(文言): テンプレ保存の確認画面の「詳細」で、テンプレの講師 X の机に手で置いた別の講師 Y が居るのに「講師欄は空のままです」と出ていた行を「講師欄は手で置いた講師 Y のままです」にした(オーナー決定 2026-11-11「文を事実に合わせる」・講師欄が本当に空の机は今の文のまま・置き方・保留・知らせの種類と件数は不変・文言だけなので INV 完了定義は免除・確認リスト te-1)。
- docs: オーナー回答 2026-11-11 の 8 問を文書へ反映(画面の自動巡回は約 10 分のまま・毎晩の自動実行はやらない・丸ごと振替の先の講師の休み／休日の往復で戻らないメモと講師／反映日だけ手前の保存の文／保留の机への合流は今のまま=spec-template-conflict-v2 §2-4・§9-25〜27・spec-makeup-stock §B-2-2c・振替元が辿れない出席済み振替は調査済みで実害なし)。進行中テーマ台帳 ui-patrol-stage2 を Claude が進める段階へ戻した。

## v1.5.728 (2026-11-11)

- fix: 未消化振替から置いた振替の生徒が居る日を休日にして、保存 → 読み込み直しのあと休日を解除すると、未消化振替の台帳の振替元が 1 つ消えていたのを直した(INV-06・Issue #86・画面の自動巡回の台本 g が発見)。休日設定の席の授業の返却が台帳を見ずに同じ振替元をもう 1 つ積み、読み込みで 1 つに畳まれたあと解除が 1 つ外していた。休日設定だけ、台帳に振替元がある振替(在庫由来・手動追加でない)は積まず控えを none にする(出欠記録の側・格納と同じ判定 `resolveStoreMakeupOriginDate`。休日直後の残・移動由来/通常/講習/手動追加・全コマ削除などは不変)。この修正より前の版で休日にした在庫由来の振替の記録は解除で振替元を 1 つ外したまま(本番 2 校は 0 件・席へ戻った振替は移動由来と同じ形になり、格納・休み・休日設定で振替元日を積み直すので残の見え方は変わらない)。(`ScheduleBoardScreen.tsx` の `reconcileHolidayDeskStockReturns`・`inv06-holiday-record-retention.matrix.test.ts` の describe「Issue #86」・配線テスト・spec-makeup-stock §B-2-2c・spec-invariants INV-06・確認リスト hd-1)

## v1.5.727 (2026-11-11)

- feat: 画面の自動巡回に台本 g「休日設定と解除・丸ごと振替(作成と解除)」を足した。**既定では流さない**(`--scenario` で g を挙げたときだけ・例 `--scenario c,b,e,f,a,d,g`。所要時間がオーナー決定の 5 分前後を超えて決め直し待ちのため既定を延ばさない)。来週から 4 週を開き、今日より後の日を --seed で選ぶ(tools/ui-patrol/dayOps.ts)。日付の見出しのメニューで 休日設定(元に戻す → やり直しも)→ 保存 → 読み込み直し → 見出しを押して解除、丸ごと振替 → 同じ曜日の振替先(断られたら次の候補)→ 保存 → 読み込み直し → 丸ごと振替を解除。操作した日の机のほかが変わらない・休日はその日の席が空き「休)」が付き在庫が通常・振替の生徒 1 人につき未消化振替 +1(数えるのはアプリの関数・数え方が別の生徒の鍵と講習は比べない)・丸ごと振替は振替先の同じ席に振替元の生徒と講師が乗り在庫は全部 ±0・解除のあとは作る前と盤面・部分・在庫が全部同じ、を見る(INV-06・INV-02・INV-03・§9-20)。休日にした日のメモ・生徒の居ない机の手入力の講師が休日のまま読み込み直すと消えて戻らない(休日にした時点では残る)のと、解除でその日の抑止キーが出入りするのは仕様なので知らせるだけ(休日のコマは記録のある机の講師だけ引き継ぐ・inv06 マトリクスで固定)。丸ごと振替でできた「休みの記録があるコマにその講師が居る」も知らせるだけ(§9-25 の対象外・オーナー判断待ち)。止めた所見の差分ファイルに、前後で違う部分(台帳・抑止キーなど)の中身も残すようにした。本番 2 校の形で流すと、緑が丘校の形で「休日設定 → 保存 → 読み込み直し → 解除 で台帳の振替元が 1 つ減る」が出た(アプリの不具合の疑い・直していない・docs/plan-2026-11-11-ui-patrol-stage2-handoff.md の「気づいた点」)。アプリは変えていない(tools/ui-patrol/dayOps.ts・checks.ts・scenarios.mjs・driver.mjs・selectors.mjs・options.mjs・entry.ts・docs/runbooks/ui-patrol.md・docs/test-strategy.md)

## v1.5.726 (2026-11-11)

- feat: 画面の自動巡回に台本 f「講師の移動・入れ替え・講師の休み」を足した(講師欄の長押しドラッグで 講師の移動〔同じコマの講師の居ない机へ〕→ 講師だけ入替 → 生徒ごと席入替 → 講師メニューで講師を替える → 講師 X を休み → その机に代わりの講師 Y → X を同じコマの別の机へ手で置く → 元に戻す 1 回 → 休み → 同じボタンで解除。コマ・机・講師は --seed で選び仮名と講師 ID で報告)。操作のたびに、操作した机のほかが変わらない・机ごとに仕様の形(講師・入った講師は手入力・休みの記録・中身が残る/入れ替わる)・そのコマに X の休みの記録が残らない(§9-25)・元に戻すで X の配置と記録が戻る・在庫が全部の鍵で ±0・保存と読み込み直しで変わらない、を見る。あわせて、どの台本のあとでも「休みの記録があるコマにその講師が居る」(§9-25)と「同じ講師が 1 コマに 2 机」(INV-01)が新しくできたら止める点検を足した(判定はアプリの isTeacherRestedInCell・isTeacherElsewhereInCell。種データに前からある形は起動で知らせるだけ)。e のあと a の前に流し、手で置いた講師・休みの講師をテンプレ保存(a・d)がどう扱うかも見える。講師の操作の一意(INV-01)・上書き(INV-02)・休みの解除の不動点(INV-03)を画面の操作で見張るため(第 2 段・作業 B 順 1 の講師)。全体の所要時間は約 10 分(+約 2 分)。アプリは変えていない(tools/ui-patrol/boardFacts.ts・checks.ts・scenarios.mjs・driver.mjs・selectors.mjs・options.mjs・docs/runbooks/ui-patrol.md・docs/test-strategy.md)
- chore: 台本 f の手直し(レビュー): 講師どうしの照合(休みの講師を置いたときに消えてよい記録・そのコマに居る講師)を名前の一致からアプリの isSameTeacherRecord・doesTeacherRestMatch に替え、消えてよいのは置いた講師の休みの記録だけにした。まとめる行の所見の種類を形ごとに直した。所要時間がオーナー決定(5 分前後)を超えた件と、ローカルモードだけで起きる端末の控えの罠を、オーナー判断待ちとして文書と台帳に書いた(tools/ui-patrol/・docs/・developmentStatusLedger.ts)

## v1.5.725 (2026-11-11)

- feat: 画面の自動巡回に台本 e「出欠」を足した(生徒メニューで 通常の休み〔元に戻す・やり直しも〕→ その休みで増えた振替を未消化振替の一覧から別のコマの空いた席へ置く → 振無休 → 出席 → 振替の休み → 講習の出席。生徒は --seed で選び仮名と ID で報告)。操作のたびに、操作した席のほかが変わらない・記録が付いた・在庫の増減が仕様どおり(休み +1・振無休 ±0・出席 ±0・振替先へ置く −1・数えるのはアプリの関数で、入力の作り方は保証台帳の洗い出しと共有)・保存と読み込み直しで盤面と在庫が変わらない、を見る。a の前に流し、テンプレ保存(a・d)が出欠記録(休み・振無休・出席・「移)」。判定はテンプレ保存と同じ isTemplateBlockingRecordStatus)のコマに生徒を置き直したら止める点検も足した(§2-4 記録が勝つ)。出欠の会計(INV-06)と記録の上書き(INV-02)を画面の操作で見張るため(第 2 段・作業 B 順 1 の (b))。アプリは変えていない(tools/ui-patrol/stock.ts・checks.ts・scenarios.mjs・driver.mjs・selectors.mjs・options.mjs・tools/invAuditEntry.ts は在庫の入力の作り方を関数に切り出しただけ・docs/runbooks/ui-patrol.md)

## v1.5.724 (2026-11-11)

- feat: 画面の自動巡回に台本 d「テンプレを実際に変えて保存」を足した(生徒を 1 人足す・講師を替える・机を消す を 1 回の保存に 1 種類ずつ。変えた机で起きるはずの変化と保存したテンプレの中身も点検し、手入力が消える・ずれる・講師なしになるは今までどおり止める。机・生徒・講師は --seed で選び仮名と ID で報告)。事故が続いたテンプレ保存の周りを厚くするため(第 2 段・作業 B 順 1 の (a))。あわせて、確認の画面の「保留 n机」を「増えた数」と取り違えていた点検の誤報を直した(前から保留のある盤面で出た。反映日以降の開いている日のコマの保留を数えて等号で比べる)。講師を替える台本は、そのコマに居ない講師が選べなければ飛ばす。アプリは変えていない(tools/ui-patrol/templateEdit.ts・checks.ts・scenarios.mjs・driver.mjs・selectors.mjs・options.mjs・docs/runbooks/ui-patrol.md)

## v1.5.723 (2026-11-11)

- fix: **講師の休み §9-25(オーナー決定 2026-11-11・案 1)**: 休みにした講師を同じコマのどこかの机へ手で置いたら、そのコマのその講師の休みの記録を全部消す(講師メニューの「保存」・確認リストの準備・講師の D&D／入れ替え・保留の下の行の講師の採用)。代わりの講師の机に休みの記録が残り「休みなのに盤面に居る」形が作れて、テンプレ保存の合流が 1 回目と 2 回目で食い違う穴になっていたため。自動配置(再マージ・差分反映・講習の自動割振・QR 提出)と丸ごと振替の付け替えでは消さない。INV-02・INV-01・INV-03。(`teacherRest.ts` `releaseTeacherRestInCellIfSameTeacherPlaced`=権威関数 1 本・`deskTeacherAssignment.ts`・`ScheduleBoardScreen.tsx` `computeTeacherMove`／講師メニュー・`checklistPrep.ts`・`templatePendingResolution.ts`・テスト `teacherRest.test.ts`・`teacherRest.wiring.test.ts`・`inv02-manual-edit-persistence.matrix.test.ts`・確認リスト rs-1(版は v1.5.711 据え置き))

## v1.5.722 (2026-11-11)

- 進行中テーマ台帳から「対応が済んだ Issue を閉じる」を削除(#64〜#66・#69・#70・#76 を GitHub で閉じた。#62・#63 は 11/3 に閉じ済み)。

## v1.5.721 (2026-11-11)

- docs: 次のセッションへの引き継ぎ `docs/plan-2026-11-11-ui-patrol-stage2-handoff.md` を足した(オーナー回答 2026-11-11: 休みにした講師を同じコマの別の机へ手で置いたら休みを解除する=案 1／画面の自動巡回の第 2 段の残りは推奨順)。進行中テーマ台帳の 2 行を「オーナー判断待ち」から「これから作る」へ直した。アプリの挙動は変えていない。

## v1.5.720 (2026-11-11)

- feat: 画面の自動巡回に**変更前との自動比較**を足した(第 2 段の 2・オーナー指示「2 から進めて」)。`--baseline-ref <git の ref>` で、その ref のアプリを `git archive` で出力先へ取り出して同じ種データ・同じ台本で先に流し、今の作業ツリーの結果と比べて「変」を 新しい(`[変・新]`)／前から(`[変・前]`)／消えた(`[消えた]`)に分ける。作業ツリー・index・ブランチには触らない(手で `git stash` して流し直す手順をなくす)。`--baseline <report.json>` は報告どうし。新しい変が 0 なら前からの変が残っていても終了コード 0。同じ種データ(指紋)でないと比べない・依存が違う ref と読み口の無い版は断る(2)。所要時間は約 2 倍(2 校で約 7 分)。(`tools/ui-patrol/baseline.mjs`・`baselineApp.mjs`・`tools/ui-patrol.mjs`・`report.mjs`・`options.mjs`＋テスト)
- feat: 画面の自動巡回で、**室長が講師を消した机に置かれたテンプレの生徒**を「知らせるだけ」に下げた(オーナー決定 2026-11-11「講師を消した机にテンプレ生徒を置く」・Issue #85・`docs/spec-template-conflict-v2.md` §9-24)。条件は、その机が講師の削除記録・生徒の出自がテンプレ・そのコマで操作が削除記録を増やしていない、の 3 つ。手入力の生徒・削除記録の無い講師なしの机は今までどおり止める。A の修正前(v1.5.718)と比べると日大前校の形で「消えた変 50 件」＝A が再発すれば止まることを確かめた。本番 2 校の形の止める所見は 0 件。(`tools/ui-patrol/boardFacts.ts`・`checks.ts`＋テスト)
- fix: 画面の自動巡回の小さな直し。相対の `--out` を最初に絶対 path にする(`--baseline-ref` で取り出し先がずれていた)／変更前の巡回の最中に止めても一時フォルダを残さない／`--seed-file` で新しい出力先のとき画面写真が書けなかったのを直す。(`tools/ui-patrol.mjs`・`baselineApp.mjs`)
- docs: 巡回の手順書・テスト方針(層 5)・リリース前チェックリスト・CLAUDE.md・メモを今の事実に合わせた(「変」が出たら `--baseline-ref origin/main` で道具に分けさせる・初回の 2 つの形のその後)。進行中テーマ台帳は、第 2 段の「変更前と比べる」を済みにし、**休みにした講師を同じコマの別の机に手で置いたときの扱い**(仕様の空き・今は「来ている」扱い)をオーナー判断待ちとして足した。
- test: 手で入れた講師 X の机を X の机へ合流させる所(§9-23・v1.5.719)のテストを足した。マトリクス(本番の経路)に、生徒が X と W に分かれる形(保留 0・知らせ 0・再保存で同じ)と、§9-15 で講師なしの机が残るときの理由の行(ちょうど 2 件)、休みの兄弟 2 行(X の休みの記録が残る机に別の講師を手で置いたコマでは、今の挙動どおり X の机へ合流・再保存で同じ)。単体に「X の机の番号を先に取られたら W の机へ」ほか。休みの判定は替えていない(権威関数 `isTeacherRestedInCell` への入れ替えは、1 回目の保存で離れ 2 回目で戻る INV-03 の穴が出るので取り下げ・挙動は v1.5.719 のまま・`templateDeskOrderRestore.ts` はコメントだけ)。「休みにした講師を同じコマの別の机に手で置いた形」の扱いはオーナー判断待ち。確認リスト tf-4 の操作 2 の文面(「(無ければ足す)」「講師Wは外すか別の生徒に」)。Issue #84・INV-02。

## v1.5.719 (2026-11-11)

- fix: 別の講師 W の授業に手で講師 X を入れた机(手で講師を替えた机・下段の X を採用した机)で、テンプレが W を外して同じコマに X を置くと、保存で X だけが空き机へ 1 人で移り、テンプレの生徒が講師なし(赤字)で残っていた(確認の画面にも出なかった・日大前の今のデータの形で 29 机・画面の自動巡回の所見 A)。W がいなくて X がいれば、また §9-15 の例外として新しいテンプレが X の机にその机のテンプレの生徒を持たせていれば W が居ても(日大前 11/19・11/26 木 3限の型)、X の新しいテンプレの机へ合流させる(v1.5.717 の合流と同じ扱い・それ以外で W がいれば §9-15 のまま・W も X もいない／X が休み／X の机が保留／X の机の番号を先に取られたときは今までどおり下の空き机へ・確認の画面に新しい知らせは出さない)。オーナー決定 2026-11-11「A をなおして」・spec §9-23・Issue #84・INV-02・INV-01(INV-03 の再保存も固定)・主セッションの裁定(追加 1)。`templateDeskOrderRestore.ts` の `resolveDeskTeacherClue`(手がかりに `fallback` を足す)・`restoreTemplateDeskOrderWithMoves`(W がいないとき X の机へ)。確認リスト tf-4。
- docs: **講師を消した机にはテンプレの生徒を置く**(講師は置かない・講師なしの赤字のまま)を仕様として確定(オーナー決定 2026-11-11・Issue #85・spec-template-conflict-v2 §9-24・§1-1 #14・§2-3 の表)。今の挙動のままで、アプリは変えていない。Issue #84 の決定(§9-23)とマトリクスに足した 13 行は保証台帳 spec-invariants の INV-01・INV-02 に記録(保証文・既存行・既存 assert の変更なし)。進行中テーマ台帳から「テンプレ保存で講師と生徒が離れる形が残っている」の行を消した(A は修正・B は仕様確定)。

## v1.5.718 (2026-11-11)

- feat: **画面の自動巡回**(第 1 段・オーナー指示「ユーザーが操作したときに変じゃないか、が一番大事」)。本番 2 校の形のデータ(読み取りだけで取得し名前を伏せる)を手元のアプリ(ローカルモード)に入れ、Playwright で室長と同じ画面操作(保存→読み込み直し・生徒の長押しドラッグ→元に戻す→やり直し・テンプレを何も変えずに保存)を行い、操作のたびに点検する道具 `tools/ui-patrol.mjs`(約 3 分半・終了コード 0=変なし／1=変あり／2=流せなかった／130=途中で止めた)。点検は「変わってよい範囲の外が変わっていないか」・手入力の生徒の講師・講師なしの机・手入力の消失・保証台帳(`tools/invAuditEntry.ts` の権威関数)・元に戻す/やり直し/保存/読み込み直しで同じ状態か・確認の画面の保留の数と実際。盤面や画面を変えた修正を main へ入れる前に Claude が回す(safe-release・リリース前チェックリスト・CLAUDE.md。毎朝の健診には入れない＝オーナー決定 2026-11-11)。でたらめ操作の土台 `--random <n>`(試験的・既定 0)つき。設計 docs/test-strategy.md 層 5・手順 docs/runbooks/ui-patrol.md・計画 docs/plan-2026-11-11-ui-patrol.md。アプリ本体は、盤面の状態を外から読む口 `window.__komahyouUiPatrol`(`src/utils/uiPatrolHook.ts`・**開発用ビルド かつ ローカルモードだけ**)を足しただけで挙動は不変。本番ビルドに読み口の文字が入るとビルドが失敗する番人 `tools/check-dist-dev-hooks.mjs` を `npm run build` の最後に足した。確認リストの項目なし(本番の画面に変化が無い)。触れる INV: なし(INV-01・INV-02・INV-12 などを点検する側)。
- chore: 巡回が今のコード(v1.5.717)で見つけた所見を進行中テーマ台帳に載せた(オーナー判断待ち・`template-save-teacher-detached`)。先の反映日のテンプレが保存済みの教室で反映日を手前へ動かして保存すると、(A) 別の講師の授業に手で入れた講師が、新しいテンプレでも同じ机なのに 1 人で空き机へ移り、テンプレの生徒が講師なしで残る(日大前校の形で 29 机・確認の画面に出ない) (B) 室長が講師を消した机へテンプレの生徒が講師なしで置かれる(日大前校 10 机・緑が丘校の 11/10 朝の形で 9 件)。**アプリは直していない**(直し方はオーナーが決める)。効くことの確かめ: 緑が丘校の 11/10 朝の形で、修正前(v1.5.714)は「手入力の生徒の講師が変わった」8 件を含む 29 件で止まり、今のコードではその所見は 0 件。第 2 段の案も台帳に(`ui-patrol-stage2`)。

## v1.5.717 (2026-11-10)

- fix: 盤面で講師 X を手で置いた机があるコマで、テンプレが別の机に同じ X を置いて保存すると、「手置きが勝つ」でテンプレの X が置かれず、その机のテンプレの生徒が講師なし(赤字)になっていたのを、同じ講師として 1 つの机へまとめるよう直した(オーナー決定 2026-11-10・§9-1 の改定・緑が丘の報告「テンプレで入れた先生が消えちゃう」・INV-01・INV-02)。保存の直前の並べ直しで、机のテンプレの授業の手がかりが無い手置き講師の机(手置き・QR・講師名を固定しただけ)を、その講師の名前で新しいテンプレの同じ講師の机へ手入力ごと移す(講師欄は X の 1 行・手入力の生徒は席がぶつかれば 2 行)。今の番号が同じ講師のテンプレの机なら押し出さない(v1.5.716 では手入力だけの机として空き机へ押し出していた)。別の講師の授業に X を入れた机は従来どおりその講師について行く(§9-15)。旧規則で講師なしになっていた机は、次のテンプレ保存で合流して直る(全教室で次のテンプレ保存のときに手置き講師の机が動く)。行き先の机が保留(2 行)の机のときは合流できず、従来どおり手置きが勝つ(その机のテンプレの生徒は講師なしのまま・既知の制約)。旧 §9-1 を固定していた tp-59・v2-3 の受け入れテストは期待値を改め、保存前の行を渡さない差分反映単体の行は「合流できないときの保険」と明示して本番経路の対を足した。回帰テスト(INV-02 マトリクス 16 行・INV-01 マトリクス 3 行・restoreTemplateDeskOrder の単体)。確認リスト tf-3(templateDeskOrderRestore.ts resolveDeskTeacherClue)

## v1.5.716 (2026-11-10)

- fix: テンプレで講師の机番号を変えて保存すると、手入力の生徒・メモ・出欠記録が元の机番号(新しいテンプレでは別の講師の机)に取り残され、2 行(緑)や別の講師の担当になっていたのを、手入力が講師について行くよう直した(オーナー決定 2026-11-10・緑が丘の報告・INV-02・INV-01)。保存の直前の並べ直しの基準を「保存前のテンプレの並び」から「新しいテンプレの講師の位置」へ移す(机の講師は足場講師の名前、手置き講師・入れ替えた講師の机は机のテンプレの授業が保存前のテンプレで乗っていた机の講師、講師名を固定しただけの机〔manualTeacher の印だけ。手で置いた講師は §9-15 のまま〕はその講師、削除記録・休みの机は消した・休んだ講師。手置き講師の机は同じ講師の足場講師の机に番号を譲る)。講師が新しいテンプレのそのコマにいない机の手入力は、テンプレが使う最後の机より下の空き机へ移し(無ければテンプレが使わない机・講師なし・手置きの講師は一緒に移る)、確認の画面の詳細に名前つきで出す。空いた机が無く別の講師の机に入るときも「空いた机が無いので机 N(講師 X の机)に入ります」と必ず出す。保留の机・反映日より前・休日・丸ごと振替の日・新しいテンプレの並びのコマは従来どおり動かさない。回帰テスト(INV-02 マトリクス 20 行・INV-01 マトリクス 2 行・restoreTemplateDeskOrder の単体・配線)。確認リスト tf-2(templateDeskOrderRestore.ts restoreTemplateDeskOrderWithMoves・ScheduleBoardScreen.tsx restoreTemplateDeskOrderForDiff / computeTemplateDiffApplyForBoard・templateDiffApply.ts teacher-left-moved / teacher-left-no-desk)

## v1.5.715 (2026-11-10)

- fix(test): tools/inv-audit.test.mjs が node_modules/.cache の存在を前提にしていて、CI(新しい node_modules)で ENOENT になり v1.5.714 のマージ以降 CI が赤だったのを直す(無ければ空として数える・tools/inv-audit.test.mjs)
- fix: 先の反映日(例: 来年2月)のテンプレが保存済みの教室で、それより前の反映日でテンプレを保存すると、並べ替えた週の手入力の生徒が講師の机から離れて講師のいない机へ移ったり 2 行(緑)になったりした不具合を修正(緑が丘の報告・INV-02)。並べ替えた週をテンプレの並びへ戻す基準を保存前の行(未来の版)だけで作っていたため、その日に効いていない版と比べて講師の机が「動いた」扱いになり残りの机が押し出されていた。基準は保存前の履歴から盤面の日程表と同じ権威関数 buildCombinedRegularLessonsFromHistory で合成し、日付ごとにその日に効いていた版の行だけで作る(講師だけの行は開始日を見ずに置かれるので、絞らないと別の版の講師が混ざる)。兄弟監査で、丸ごと振替の時限の追従(planSlotChangeTransferFollow)も振替元の日に効いていた版と比べるよう直した(未来の版と比べると本当の時限の入れ替わりを見落とす)。回帰テスト(INV-02 マトリクスの並べ替え行・INV-06 の時限の追従・配線)を追加。確認リスト tf-1(ScheduleBoardScreen.tsx resolveTemplateDiffPreviousRows / buildTemplateDiffAnchorCellsByDate・templateTransferFollow.ts)

## v1.5.714 (2026-11-09)

- feat: 保証台帳(INV-12・INV-06・INV-08・INV-14・INV-01 の二重表示・INV-13 の番人)と休日の授業の違反を教室データから洗い出す読み取り専用ツール tools/inv-audit.mjs(アプリの権威関数を束ねて使う・生徒は ID だけ)。毎朝の健診に組み込んだ。
- feat: 生徒ごとの経緯ツール tools/student-timeline.mjs(読み取り専用・GET と :runQuery だけ)。室長の曖昧な連絡に 1 週間以上遡って答えるため、生徒授業台帳の変化日・操作ログ・操作痕跡・変化日とその前日の版の差(その生徒の机だけ)を時刻順に 1 本へ並べる。名前は既定で ID に置き換え、版の無い日・取れなかった元は黙らずに 1 行出す。手順は docs/runbooks/student-inquiry.md。
- feat: 自動処理(盤面を開いたときと基本データ変更時の再反映・起動時の自己修復・QR 提出の反映)が盤面を変えたとき、変わった机の要約を操作痕跡に残す(机が変わったときだけ・同じ要約はまとめる・1 回の保存あたり 50 件まで)。「勝手に変わった」の理由を後から追えるようにするため。盤面・保存・在庫は不変。 触れる INV: INV-02・INV-03

## v1.5.713 (2026-11-08)

- fix: テンプレ差分反映のフラグを OFF に戻しても保留(緑の 2 行)のある教室は第 2 版の経路を使い続け、保留の机と下段の講習の在庫を守る(仕様 N-1・全教室展開週の戻し準備)。保留 0 件の教室だけが旧方式へ戻る。確認リストの項目なし(開発用教室はフラグ ON で確かめられない)。 触れる INV: INV-06・INV-02・INV-13(不変を確かめる)
- test: 全教室展開した 4 機能のフラグを OFF に戻しても、ON の間に書かれたデータ(出自の印・非公開の講習・講師専用の講習・保護者QRの写しトークン)が消えず ON に戻せば元どおり動くことを回帰防止テストで固定(戻し準備)。
- feat: 機能フラグを 1 本ずつ全教室から戻すスクリプト tools/feature-flag-rollback.mjs(scope・保護者QRのサーバー側・進行中テーマ台帳・CHANGELOG を一度に書き換える・テストつき)と手順書 docs/runbooks/feature-flag-rollback.md(全教室展開週の戻し準備)。戻しは src/utils/featureRollout.ts の FEATURE_ROLLBACKS に記録し、昇格を固定するテストは記録を見る(resolveExpectedFeatureScope・記録の無い scope 変更は今までどおり落ちる)。(講習の公開の事前確認は v1.5.712 の「未設定＝非公開」に合わせて `schedulePublished !== true` を数える)
- feat: 2 時点の教室データと保存記録から異変(同じコマに同じ生徒 2 か所・保留と組と出自の印の件数・名簿と講師の減少・振替の急減・保存失敗・利用者報告)を日本語で列挙する読み取り専用ツール tools/board-health-check.mjs(生徒は ID だけ・既知の 2 か所は除外・テストつき)。全教室展開週の毎朝の健診に使う。
- docs: 毎朝の健診の手順書 docs/runbooks/morning-health-check.md(読み取り専用・11/9〜11/15 の全教室展開週・7:40 JST のスケジュール実行が従う)と既知の 2 か所の除外リスト tools/board-health-known-issues.json(緑が丘の生徒 s072・11/18・11/25・5 限)。monitoring.md に §8 として案内。11/8 に本番 2 校で予行済み(日曜のペアは所見なし・平日のペアで机の変更が数百件なので目安を 2000 件に)。

## v1.5.712 (2026-11-08)

- fix: **作成済みの特別講習をすべて非公開に**(オーナー指示 2026-11-08「本番教室のすでに作成済みの特別講習をすべて非公開にして」)。本番 2 校の講習 10 件(冬期講習を含む)は「保護者への公開」の項目 `schedulePublished` が未設定で、v1.5.711 までは未設定＝公開扱いだった。本番データへは書かず、判定を「`true` のときだけ公開・未設定は非公開」へ改めた(`isSpecialSessionSchedulePublished`・保護者QR `readLectureSessions`(functions の写しも)・提出用QRの `isSubmissionSchedulePublished`・提出 API の GET `schedulePublished === true`)。講師専用の講習は従来どおり提出用QRでは公開、フラグ OFF の教室の提出用QRも従来どおり公開。発行済みの提出用QRの文書は、その講習の期間を日程表で開く／最新表示のときに非公開へ書き直される。確認リスト pr-2 の文言を直し pr-4 を追加(版は v1.5.711 据え置き)。仕様 spec-special-session-submission §B-2・spec-parent-portal・使い方の説明 6-8(質問への自動回答の写し userManual.ts も)を更新。触れる INV: なし(仕様変更・INV-07/INV-08 の守りは不変)。
- docs: regression-reviewer の指摘で、確認リスト pr-4 に「冬期講習の期間ごとに生徒日程表で最新表示→提出用QRに講習コマが出ない」を入れた(発行済みの提出用QR文書は日程表で開いたときに書き直されるため)。古いコメント(未設定=公開)も直した。


## v1.5.711 (2026-11-08)

- feat: **開発・テスト教室だけで動いていた 4 機能を全教室へ昇格**(オーナー指示 2026-11-08「確認リストがすべてOKとなったので、開発ダッシュボードに今残っている開発・テスト教室だけで動いている機能の 4 件を全教室展開して」・11/8 の送信で se-9・se-10・mg-2 も OK)。`src/utils/featureRollout.ts` の `parentPortalQr`(保護者向けQR・休みの連絡)・`lectureSchedulePublishToggle`(講習の「保護者への公開」)・`teacherOnlySpecialSession`(講師専用の特別講習)・`templateDiffApply`(テンプレ保存の差分反映＝第 2 版の出自の印・2 行・講師の休み・丸ごと振替の付け替え)を `all-classrooms` へ。保護者QRはサーバー `functions/src/parentPortal.ts` に基本スコープ `PARENT_PORTAL_BASE_SCOPE = 'all-classrooms'` を新設して同じ push で昇格(会社キー・教室 ID が空なら OFF の fail-closed・`featureRollout.test.ts` が字面で突合・**Cloud Functions のデプロイが要る**。Hosting が先に出た数分間は本番教室の保護者ページが 403)。既存の講習は公開扱いのまま・**昇格後に新しく作る講習は非公開で始まる**(室長へ案内)。昇格前の必須だった Q33-1(旧版タブのすき間)は版が揃うまでの一時的なものとして反映後のハードリロードで潰し、N-1(フラグを戻したときの保留の保護)は「回帰で戻さない」で封じる(会社既定で OFF にするときだけ先に実装・spec-invariants INV-06)。進行中テーマ台帳から 4 行を消し(`template-conflict-v2` は Claude の片づけ(旧仕様の畳み込み・机の対応付けの一本化)へ・`parent-portal-rate-limit` は文言更新)、確認リスト第128版(v1.5.711・OK 済み 3 件を外し、本番の教室で見るだけの pr-1〜pr-3・テスト教室に出す項目は無し)、仕様書(spec-parent-portal §0/§H・spec-special-session-submission §B-2/§B-3・spec-template-conflict-v2・spec-template-behavior §第 2 段・spec-invariants INV-02/06/13)・使い方の説明(user-manual 2-5 保護者向け QR／3-6 手で置いた授業とテンプレートがぶつかったとき／4-3 講師の休み／6-8 講習の公開／6-9 講師専用・sync-shared)・メモリ 3 件を更新。 触れる INV: INV-02・INV-06・INV-13(フラグの範囲だけ・規則は不変)。本番でも第 2 版の規則が動き始めるので INV-01・INV-03・INV-12 は不変を確かめる INV。
- docs: regression-reviewer(2026-11-08)の指摘を同じ push で反映。使い方の説明 2-5(「教室確認済」は四択を選んだ時点・講習の連絡は 3 択・ラベルは「振無休」・来月以降まで続く公開中の講習は終了月まで・退塾日から QR 停止)と 3-6(止めるのは同じ生徒の記録だけ・同じ日の中で動かしたテンプレの授業はテンプレの位置へ戻る)を仕様に揃えた。`docs/runbooks/rollback.md` A-1 に「v1.5.711 より前へ戻すと templateDiffApply が OFF に戻る→保留を解消するまでテンプレ保存をしない」の注意(N-1)。`PARENT_PORTAL_BASE_SCOPE` の型を 2 値('staging-environment' | 'all-classrooms')に絞り、featureRollout.test.ts の「先行中フラグ 0 本」の固定を「全教室でないフラグは台帳の featureKeys に載っている」の形へ。確認リスト pr-1〜pr-3 の操作の最後に「開発用教室に戻って結果を付ける」を足した(版は v1.5.711 のまま)。
- chore: 昇格前の本番データの事前実測(読み取り専用・2026-11-08・日大前校／緑が丘校): 保留 `templatePendingDesks` 0／0・出自の印は未付与 0／0・推定で手入力になる生徒 245／123(うち以前の形の丸ごと振替の振替先 76／59)・以前の形(組なし)の丸ごと振替 3 組 6 日(11/23→11/30・1/1→1/29・1/2→1/30・同じ曜日)で両校とも組 `WHOLE_DAY_PAIR__` は 0。両校とも凍結日＝テンプレ反映日 2027-02-01 なので、今の再マージ・今のテンプレの保存し直しは差分 0・保留 0。反映日を 1/31 以前にした保存だけが 11/9〜1/31 に効き、そのとき同じ日の中で手で動かしたテンプレの授業(161／70)はテンプレの位置へ戻り(仕様 §1-1 #2)、盤面で科目だけ変えた授業(印なし)はテンプレの科目に戻る。以前の形の 6 日ではテンプレの生徒を置かず抑止キーを積む(差分反映 手順 0)ので振替は青字の 1 行で残る。室長への案内文(LINE)に「同じ日の中で動かした授業は保存で戻る」を入れた。

## v1.5.710 (2026-11-08)

- fix: 丸ごと振替の付け替え(機能フラグ templateDiffApply の教室だけ)で、移した先 D' の別の時限へ動かした授業の、元の日 D の「休)」の行き先が D の時限のままだった(生徒日程表の振替欄で「休み」にしたときだけ生徒の居ない時限が出ていた・保護者 QR は読まないので影響なし・v1.5.709 の regression-reviewer 指摘 中-1)。オーナー決定 2026-11-08「動かした先の時限を指すように」: `buildWholeDayPairTargetRecordLookup` が D' で実際に居る時限(席を記録より優先・D の時限を優先・それでも複数なら小さい時限＝決定的)を返し、D の「休)」(手入力由来も D のテンプレの席から毎回作り直す派生記録)の行き先に使う。同じ時限の別の机なら今までどおり。本番の教室(フラグ OFF・組なし)は不変。仕様 spec-template-conflict-v2 §3。残課題 it.todo: D' の休日設定・別の日へ動かして戻す往復。 触れる INV: INV-06・INV-03。
- docs: 確認リスト se-10 の確認 3 行目を「別の時限へ動かすと、元の日の「休)」の行き先は動かした先の時限」に(版は v1.5.708 据え置き)。

## v1.5.709 (2026-11-08)

- fix: 丸ごと振替の付け替え(機能フラグ templateDiffApply の教室だけ)で、移した先 D' の中でテンプレ由来の授業を別の机へ動かすと(動かしただけでも・そのあと休みにしても)元の日 D の席が空になっていた(手入力由来は「休)」が残る・v1.5.708 の regression-reviewer 指摘の残課題)。オーナー決定 2026-11-08「元の日に揃える」: D' に居る・記録になっているその生徒自身の D の授業(権威関数 `isWholeDayPairSourceOwnEntry`)を `buildWholeDayPairTargetRecordLookup` が数え、D に「休)→D'」を残す(振替元は D)。削除・格納は今どおり D に出さない。本番の教室(フラグ OFF・組なし)は不変。仕様 spec-template-conflict-v2 §3。regression-reviewer の残課題は it.todo(オーナー確認待ち): 別の時限へ動かしたとき D の「休)」の行き先が D の時限のまま(生徒日程表・保護者 QR の振替先表示に効く・修正前から同じ形)・D' から別の日へ動かして戻す往復・D' の休日設定。 触れる INV: INV-06・INV-03。
- docs: 確認リスト第127版(版は v1.5.708 据え置き): se-10(移した先で別の机へ動かしてから休み・テスト教室にも出す)。se-7 のメモ「未消化振替は 12/23(元の日)の振替」はオーナー確認「元の日の表示でよい」で今のまま(仕様 §3 に記録)。

## v1.5.708 (2026-11-08)

- fix: 丸ごと振替の付け替え(機能フラグ templateDiffApply の教室だけ)で、移した先 D' に展開したテンプレ由来の授業を「休み」(振無休・出席も)にすると、元の日 D のその席だけ空になっていた(ほかの生徒は「休)→D'」が出る・テスト教室 2026-11-08 確認リスト se-7 のメモ「元の日(12/23)の 5限・机 13 からは消えていた」・報告時点データで真因特定)。D' の休みは D の日付の抑止キーを積む(展開し直さないため)が、D の「休)」記録の材料からもその生徒を外していたのが真因。D' に印 wholeDayPairSourceDate=D の記録(status≠moved・同じ生徒・保留の下段も)がある生徒は D に「休)→D'」を残す(`buildWholeDayPairTargetRecordLookup`・`WholeDayPairSourceInfo.isSuppressed`・再マージ/テンプレ保存/丸ごと振替の確定の 3 経路で同じ判定)。削除・格納・動かした生徒は今どおり D に出さない(§4-1-2「消したまま」)。v1.5.707 で直した手入力由来(wholeDayPairMovedFrom)と答えを揃えた(出自で処理が割れていた)。D を休日設定していても同じ。本番の教室(フラグ OFF・組なし)は不変。残課題は it.todo(regression-reviewer 指摘・オーナー判断待ち): D' の中で別の机へ動かしてから休みにするとテンプレ由来は D が空のまま(手入力由来は「休)」)・保留の下段だけの記録・D' の休日設定の通しの検査。仕様 spec-template-conflict-v2 §3「一部が来られない」・§4-1-2。テスト wholeDayTransferPair.test.ts(646 行の「D は空(従来どおり)」の 1 点を仕様決定で置き換え＋休み/振無休/出席/休日設定/解除/削除対照)・inv06-whole-day-transfer マトリクス拡張(修正前に 5 件落ちる)。 触れる INV: INV-06・INV-03。
- docs: **確認リスト第126版(v1.5.708)**。テスト教室 11/8 の送信(受付 20261108-061901253〜20261108-075950295)で OK の tp-72・tp-75・tp-59・tp-70・v2-3・v2-6・se-1〜se-8 を外し、上の修正の確認 se-9(テスト教室にも出す)を足した。残るは mg-2。「準備する」付きの項目が 0 件になったので、パネルの準備のテストは vi.mock のテスト用項目で続ける(準備の処理 checklistPrep.ts は無改変)。se-7 のメモ「未消化振替に『12/23 の振替』として格納される」は、付け替えの授業の振替元が D(12/23)であることの表示(コマ表の「振)12/23」・本番の丸ごと振替と同じ会計)なので変えていない(オーナー判断待ち・報告に記載)。

## v1.5.707 (2026-11-07)

- fix: 丸ごと振替の付け替え(機能フラグ templateDiffApply の教室だけ)で、元の日から移したその生徒自身の授業を移した先で休み・振無休・出席にすると、元の日の記録まで「休み」になり、11/7 より前に科目を変えた授業では未消化振替が 2 件(休み)・1 件(振無休・出席・休み解除)になっていた。移した印が休みや移動で落ちても、授業 ID が元の日のテンプレの授業のままなら「その生徒自身の授業」とみなす(`isWholeDayPairSourceOwnEntry`・§9-21 の根拠から外す)。同じ判定を削除・格納にも通し、休み→解除や移した先の中で動かした後に消しても戻さない。 触れる INV: INV-06・INV-03。
- fix: 丸ごと振替の付け替えの移した先で日付メニューの「生徒を空にする」を使うと、再マージでもテンプレ保存でも元の日のテンプレの生徒が戻っていた(抑止キーを移した先の日付だけで積んでいた)。元の日の日付で積み、戻さない(オーナー選択「戻さない」と同じ扱い・会計はふだんの日の「生徒を空にする」と同じ)。元の日を空にすると移した先の付け替えの授業が会計なしで消えていた兄弟も直した。ハンドラ本体を純関数 `computeClearStudentsOnDate` へ切り出した(挙動不変)。本番の教室(フラグ OFF)は今と同じ。 触れる INV: INV-03・INV-12・INV-06。
- docs: 確認リストに se-7・se-8(丸ごと振替の移した先で休みにする・生徒を空にする・テスト教室にも出す)。

## v1.5.706 (2026-11-07)

- fix: 11/7 より前に「編集」で科目だけ変えたテンプレの授業(テンプレの科目の振替の抑止が無い既存データ)を、編集し直さずに削除・格納・休み・全コマ削除してから、またはそのまま・振無休・出席・別の日へ移動のまま休日設定すると、テンプレの元の科目の未消化振替が 1 件増えていた。外す操作と休日設定の側でも同じ抑止を立てる(権威関数 `resolveTemplateSubjectMakeupOrigin`・`ensureTemplateSubjectMakeupSuppression`・既にあれば重ねない・休日設定は `collectHolidayTemplateSubjectSuppressions`)。削除と格納の会計はハンドラから純関数 `computeDeletedLessonMakeupSuppressions`・`computeStoredLessonMakeupLedgers` へ切り出した(挙動不変・配線テストは切り出しに合わせて移した)。修正前に 19 件落ちる。 触れる INV: INV-06。
- fix: 丸ごと振替の付け替え(機能フラグ templateDiffApply の教室だけ)で、移した先の日から科目を変えたテンプレの授業を同じ週の別の日へ動かすと、テンプレ保存のときだけ元の日のテンプレの生徒が移した先に出ていた(保存と再マージで答えが割れる)。付け替えの日の暗黙の抑止キーに授業 ID のテンプレの科目のキーも足す(`collectMovedTemplateSubjectOccurrenceKeys`・付け替えでない日には当てない)。移した先の日でその生徒自身の元の日の授業を削除・格納したら、テンプレを保存しても戻さない(オーナー選択「戻さない」・解除しても元の日に戻らない・`resolveWholeDayPairMovedOwnLessonKeys`)。付け替えを作っただけで元の日が休みになり未消化振替が +1 になっていた穴(§9-21 の根拠に作成で移した手入力を数えていた)も直した(`stripWholeDayPairOwnEntries`・既存マトリクスの期待 +1 → 0 は在庫中立のバグ修正による変化)。修正前に 10 件落ちる。 触れる INV: INV-03・INV-06。
- docs: 確認リストに se-4〜se-6(丸ごと振替の付け替えで科目を変えた授業を消す・動かす・付け替えを作る・テスト教室にも出す)。

## v1.5.705 (2026-11-07)

- fix: **「編集」で科目だけ変えたテンプレの授業を削除・格納・休み・別の日や別の机へ移動しても、機能フラグ templateDiffApply が ON の教室(開発用・テスト教室)でもテンプレの元の科目の授業が戻らないよう揃えた**(オーナー指示 2026-11-07「本番の教室での、削除したあと戻らなくなる方に揃えて」・仕様 spec-template-conflict-v2 §4-1-2)。権威関数 `resolveSuppressedRegularLessonOccurrenceKeys` が ON でもテンプレの科目のキーを返す(丸ごと振替の付け替えで展開した授業は 1 本のまま)。兄弟監査で、科目を変えてから別の日へ動かした振替が ON のテンプレ保存でだけ「根拠を失った振替」として消され元の日に元の科目が戻っていた(保存と再マージで答えが割れる)のも直した(`collectOrphanedMakeups`・`collectOrphanedMakeupSuppressionKeys` が授業 ID のテンプレの科目でも根拠を引く・`resolveMovedTemplateLessonSubjectFromId`)。旧テスト「フラグ ON は不変」2 件はこの決定による変化として置き換えた。 触れる INV: INV-12・INV-03。
- fix: 科目だけ変えたテンプレの授業の日を休日設定すると、未消化振替が変えた後の科目とテンプレの元の科目の 2 件になっていた(盤面からの返却と、テンプレからの自動発生が重なる)。オーナー確定の会計「その時コマ表に入っていた科目で数える」どおり 1 件に。通常→通常の科目編集にもテンプレの科目の振替の抑止を 1 件入れ、テンプレの科目へ戻したら外す(`applyStudentEdit`)。休日解除で 0 件に戻る。既に科目を変えた授業は次に編集するまで直らない。 触れる INV: INV-06。
- fix: 保留(緑)の「下段(手入力)を採用する」の重複検査を授業 ID ではなく戻した席で除外する(`planTemplatePendingAdoptExisting` が戻した席を返す)。同じ授業 ID の同じ生徒が別の机や同じ机の上段に居れば止める。 触れる INV: INV-12。
- docs: 確認リストに se-1〜se-3(科目だけ変えた授業の削除・別の日へ移動・休日設定・テスト教室にも出す)。回帰防止テスト inv12・inv06-holiday-record-retention マトリクス(修正前に 25 件落ちる)。残課題は it.todo: 修正前に科目を変えた授業を編集し直さずに削除してから休日設定すると、テンプレの科目が +1 になる。

## v1.5.704 (2026-11-07)

- fix: **テンプレの授業を「編集」で科目だけ変えてから、同じコマの別の机へ移動・別の日へ移動・単発削除・休み・格納すると、再マージで元の机にテンプレの生徒(元の科目)が戻り、同じコマに 2 か所になっていた**(機能フラグ templateDiffApply が OFF の教室=本番の教室。緑が丘の生徒 s072 が 11/11・11/18・11/25・12/02 の 5限で 2 か所・確認リスト mg-1 要改善「なぜ 2 人いるかを調べて」の調査で特定)。抑止キーを編集後の科目だけで積み、テンプレ側は元の科目で照合していたのが真因。権威関数 `resolveSuppressedRegularLessonOccurrenceKeys` を新設し、授業 ID の科目(テンプレの科目)と今の科目が違う通常授業はテンプレの科目のキーも積む・外す(移動/入れ替え・休み・単発削除/格納・振無休/出席・記録の解除・休日解除・丸ごと振替・振替への編集)。フラグ ON の教室は 1 本のまま。あわせて移動の重複検査を授業 ID ではなく席で除外し、同じ ID の生徒が 2 人居るコマで片方を空き机へ動かす操作も止める。既に 2 か所になっている緑が丘の 11/18・11/25 は自動では直らない(室長と確認して余分な方を消す・確認リスト mg-2)。下段(保留)から上段へ戻す移動の重複検査も同じ型(授業 ID で除外)だったので揃えた。機能フラグを本番の教室へ広げたときに、OFF の間に 2 本のキーを持った授業が ON のテンプレ保存で消えないよう、同じ日の移動の写しを外すときも両方の科目のキーを外す(`resolveTemplateLessonSubjectVariants`)。回帰防止テスト `inv12-placement-uniqueness.matrix.test.ts`(修正前に挙動の検査で 11 件落ちる)。残課題は it.todo: 科目を編集してから休日設定すると未消化振替が今の科目とテンプレの科目の 2 件になる(差分の前からの穴・inv06-holiday-record-retention)、保留の片づけの重複検査が授業 ID で除外したまま。(ScheduleBoardScreen.tsx・templateDiffApply.ts・checklistPrepSequence.ts・types.ts) 触れる INV: INV-12・INV-02・INV-06。
- docs: 確認リスト第122版(v1.5.697 据え置き)。11/7 の送信で OK の ap-3・c-8・ap-4・tp-66・tp-71・tp-69・mn-1・v2-5・sd-1・sd-2・pl-1 を外した(準備の処理は残す)。ta-1 要改善「保存し直したら重複判定して緑に」は懸案(ほかの所だけ直した保存でも全週の机が緑に戻り毎回採用し直し)と妥協案を示し、オーナー選択「今のまま」・生徒の席も今のまま → 仕様 spec-template-conflict-v2 §4-1 に記録して ta-1 を外した。mg-1 を mg-2 に置き換えた。

## v1.5.703 (2026-11-07)

- style: 確認リストの項目の「後片づけ」を、準備の行(「準備する」の右)から確認の最後(確認の一覧のすぐ後ろ)へ移した(オーナー指示 2026-11-07「後片づけは確認の最後に持ってきて」)。結果文もそのすぐ下に出す。処理・同時に 1 つだけの制御・パネル上の「後片づけ」は変えていない。ap-3・c-8 の文を合わせた(版は v1.5.697 据え置き)。オーナー指示でレビュー段は省略。

## v1.5.702 (2026-11-07)

- feat: 確認リストの「準備する」の結果の文を短くし、いつ・どの机・誰を項目の文に入れた(オーナー指示 2026-11-07「など細かい事象説明は不要。今のシンプルにした文に、いつの誰を追記して。わかりにくいので。」)。成功したときは「準備しました（2/2(火) 2限）。」＋「「保存」を押してから、次の操作を行ってください。戻すときは「後片づけ」。」の 2 行だけにし、何を置いたか・テンプレへ登録した席・「詳細:」と確認画面の詳細の文は出さない(`buildChecklistPrepDoneMessage`。テンプレ保存の後は「「元に戻す」は使えません」を同じ行に・旧 UNDO_NOTE をまとめた)。止まった・失敗したときの文(何が起きたか・ここまでに行ったこと)と後片づけの文は今のまま。準備の結果に facts(slot=日付と時限・deskA=机・X=手で置いた講師・Y=テンプレの講師・A=確認用の生徒・trial=体験 など)を足してコマ表 → App → パネルへ運び、tp-59・tp-69・tp-70・mn-1・tp-66・tp-71・tp-72・tp-75・v2-3・v2-6 の操作・確認の文の `{{prep:キー}}` をその項目の最後の準備結果で置き換える(押す前は「講師 X」「生徒 A」などの既定の言葉・下書きと送信本文には載せない・`resolveChecklistPrepFactTokens`)。確認用の生徒の名前はテンプレへの登録の後で足す(`completeChecklistPrepFacts`)。文中の「やること」は「操作」に。確かめる中身は変えていない。確認リスト ap-4(版は v1.5.697 据え置き)。仕様 `spec-developer-report.md` §E-2・§E-2-4-4。テスト: verificationChecklist(既定の言葉で 40 字・生の {{prep: が残らない・全キーに既定)・パネルの置き換え・各準備の facts が項目の文のキーを埋める(checklistPrep・第 3 段・第 4 段)。

## v1.5.701 (2026-11-07)

- style: 確認リストの項目を「操作 → 確認」の 2 段にした(オーナー指示 2026-11-07「確認リストがわかりずらいので、準備する→操作 にこだわらず、操作の手順の一つとして、正しい手順で準備するを交えて。なので項目は 操作 → 確認 だけ」)。準備の欄(`prep`)を無くし、準備は操作の 1 番目の手順に入れた。見出しは「操作」「確認」(旧「準備」「操作」「結果」)。「準備する」「後片づけ」と準備の結果文はその手順の行に出す(`findVerificationChecklistPrepStepIndex`)。確かめる中身は変えていないので確認リストの版は v1.5.697 のまま(下書きを消さない)。確認リスト c-8。仕様 `spec-developer-report.md` §E-2。

## v1.5.700 (2026-11-07)

- fix: 講師の居ない行の机の埋め草「講師未割当」を手置きの講師として扱わない(オーナー指示 2026-11-07「残り 2 件も直して」)。生徒を全員動かして空いた机で手置きに固定され(v1.5.349 のガード)、テンプレ保存の詳細に「講師 講師未割当: 同じコマの机 n に手で置いた同じ講師が先にある…」が出続けていた。判定は `utils/deskTeacherLabel.ts` の `hasRealDeskTeacher`・`isPinnedPlaceholderTeacherDesk` に一本化し、出自の印・第 2 版の講師の一意・講師 D&D の文・丸ごと振替の講師数・講師の休み/削除ボタン・講習の講師の自動割当(埋め草だけの机を空き机とみなす)・保存前レポートに通した。既に保存された授業の無い机の固定は再マージで外れる(日大前 15 机・緑が丘 0)。テスト `deskTeacherPlaceholder.test.ts`・INV-02/INV-06 マトリクス。あわせて「講師未割当」をどの画面・メッセージ・日程表にも出さない(オーナー指示 2026-11-07「講師未割り当てはもう表示しなくてよい」・表示だけ・`formatDeskTeacherLabel`・テスト `deskTeacherPlaceholderDisplay.test.ts`)。講師欄が空欄でも生徒・記録・メモのある机は席ごと入れ替えで動かせる(何も無い空欄の机は掴めない・`teacherDragSource.ts`)。講師 D&D の跡の空欄の机に残った生徒が、基本データの担当講師の講師日程表にも出ていた(変更前から・INV-01)のを直した。講習の講師の自動割当で新しく埋まるコマは本番 2 校とも 0。確認リスト pl-1。 触れる INV: INV-02・INV-01。

- fix: テンプレ保存の「詳細」で、緑の下の行からテンプレの席へ上げた生徒に「手入力の同じ生徒が先にあるため置きません」の行も重ねて出ていた(件数「別の机に居るため上段に置かなかった生徒」にも数えていた)。上げた席の分は「上げて 1 行」の 1 行だけにする。盤面・予定数は変えない(オーナー指示 2026-11-07「残り 2 件も直して」・確認リスト v2-3 の目安も更新)。 触れる INV: INV-12・INV-06。

- docs: 確認リスト mg-1(緑が丘の生徒 s072 が 11/18・11/25 の 5限で同じコマの 2 つの机に入っていないか見る・INV-12 の疑い・オーナー指示「あとで確認するので確認リストに追加して」・開発用教室だけ・見るだけ)。CLAUDE.md の教室一覧で薬円台を削除済みに(オーナー 2026-11-07)。

## v1.5.699 (2026-11-07)

- docs: 確認リストの文面を「準備 → 操作 → 結果」の短い言い切りに書き直した(オーナー指示 2026-11-07「確認リストの文章が多すぎる。詳細や結果は文章にする必要はない。盤面でどうなっていればよいかを簡潔に」)。見出しを「準備」「操作」「結果」にし、「オーナーの決定」の説明を消した(オーナー選択)。結果は最大 3 行・各行は「」の外で 40 字まで、「準備する」付きの項目の準備は一文に揃えた(テストで固定)。確かめる中身は変えていないので確認リストの版は v1.5.697 のまま(下書きを消さない)。見本画像はオーナー選択「まず文章だけ」で付けない。仕様 `spec-developer-report.md` §E-2。

## v1.5.698 (2026-11-07)

- fix: 同じ日に同じ科目の授業が 2 コマある生徒を両方「休み」(保護者連絡の休みを含む)にしても未消化振替が 1 しか増えなかった(オーナー指示 2026-11-07「すぐ直して」)。休み・休み解除・格納・盤面の × 削除で、振替元を「日付＋時限」で積む／外す／抑制するように揃えた(`resolveLessonMakeupOriginSlotNumber`・旧データは従来どおり数える)。本番 2 校(日大前・緑が丘)の最新バックアップで該当 0 件(薬円台は読めず未計測)。× 削除の抑制は、その日に時限なしの旧データがあれば従来どおり時限なしで当てる(`resolveDeletedLessonSuppressionOrigin`・旧データの振替が × で未消化に戻る誤増をレビューで防いだ)。既知の限界(旧データと新しい休みが同じ日に並ぶと 1 件・テンプレの時限を変えた後の休日化で 2 件)はコードのコメントに記録。テスト `inv06-makeup-absence-stock.matrix.test.ts`。確認リスト sd-1。 触れる INV: INV-06・INV-11。
- fix: 同じ日に同じ科目を 2 コマ持つ生徒で、後ろの時限を選んで移動・入れ替え(メニュー・長押し D&D・日程表 D&D)すると前の時限の授業が動いていた(同)。テンプレの授業の id は時限を含まず 2 コマで重なるため、移動元を選んだ席で決める(`findStudentMoveSource`・id の形は変えない・盤面の選択枠も選んだ授業だけ)。本番 2 校で該当 0 件。テスト `sameIdLessonMove.test.ts`・INV-02 マトリクス。確認リスト sd-2。 触れる INV: INV-02・INV-11。

## v1.5.697 (2026-11-07)

- feat: 確認リストの「準備する」第 4 段(オーナー回答 2026-11-07「残りの項目にも生徒や講師の配置の前提条件が必要な場合、準備するをつけて」)。tp-71・tp-72・tp-75・v2-3・v2-6 に付けた(v2-5 は配置が要らないので付けない)。確認用の生徒に限り、準備で休み・在庫からの振替の配置・同じ日の移動を室長の操作と同じ処理で行う(`checklistPrepSequence.ts`)。確かめたい操作(丸ごと振替・何も変えないテンプレ保存)は手で行う。後片づけは確認用の生徒の授業・出欠記録・未消化の分も消す(ほかの生徒は触らない)。休みの印と在庫からの振替配置の本体を純関数 `computeStudentAbsentMark`・`computeMakeupStockPlacement` へ切り出した(挙動不変・テスト `boardAbsentAndStockPlacement.test.ts`)。テスト `checklistPrepStage4.test.ts`。確認リスト第117版(v1.5.697)。 触れる INV: INV-02・INV-03・INV-06・INV-08・INV-12。

- fix: テンプレ保存の「詳細」の「テンプレのこの机は講師だけなので、手で置いた生徒は席に残ります」に、席に残る生徒の名前を出す(2026-11-07 オーナー指示・確認リスト tp-70)。名前が無いときは従来の文。
- docs: 採用した手置き講師を休みにした机は次の反映でテンプレの講師が戻る、をオーナー確認(2026-11-07「OK」)として spec-template-conflict-v2 §4-1 に記録。

## v1.5.696 (2026-11-07)

- fix: 講師欄の緑 2 行で「下段(手入力)の講師を採用する」を選んだ机が、次のテンプレ保存(別の時限だけ変えた保存・確認リストの準備を含む)でテンプレの講師へ戻り、手置き講師が下段へ戻されていた(11/7 開発用教室の操作痕跡で発見)。採用時に取り下げたテンプレ講師と採用した講師を机に記録し(`DeskCell.templateTeacherDeclined`・使い切り・今の講師が採用した本人のときだけ効く)、差分反映(`applyRulesToDesk`)と再マージ(`placeManagedTeacherOnlyDesk`)の両方で同じ `isTemplateTeacherDeclinedAtDesk` で判定する。講師の照合は休みと共通の `isSameTeacherRecord`。回帰防止テスト `inv02-manual-teacher-pending.matrix.test.ts`(講師だけの机・空き机のあるコマ・講師の手替え・入れ替え・休み・丸ごと振替)。仕様 spec-template-conflict-v2 §4-1。確認リスト ta-1。 触れる INV: INV-02・INV-03。
- feat: 確認リストの「準備する」第 3 段(オーナー指示 2026-11-07「他のテンプレにも準備するを適用して」)。tp-59・tp-69・tp-70 に新しい置き方(テンプレの空き机へ講師も登録し、準備の印 `checklistPrepTeacherId` を付ける・手で置く生徒は体験)、mn-1・tp-66 は tp-64 の置き方を使い回す。後片づけは印の講師だけをテンプレから外す。テスト `checklistPrepStage3.test.ts`(実際のテンプレ保存まで通して項目の目安の形を固定)。 触れる INV: INV-02・INV-06・INV-08・INV-12。
- fix: 確認リスト ap-3 要改善「後片付けのボタンが出てこない」→ 「後片づけ」を各項目の「準備する」の右にも出す(上の 1 つは残す)。
- docs: 確認リスト第116版(v1.5.696)。OK の ap-2・tp-64・wc-1・wc-2 を外し、ap-3・tp-59・tp-69・tp-70・mn-1・tp-66 を書き換え、ta-1 を足した。仕様 spec-developer-report §E-2-4-3・計画 docs/plan-2026-11-07-checklist-auto-prep-stage3.md。

## v1.5.695 (2026-11-06)

- docs: 退塾の確認文と使い方の「未消化へは戻りません」を「消したコマの分は未消化へ戻りません」に書き分け(取消で戻る残数と矛盾しないように・退塾取消のレビュー Minor-1)。確認リスト wc-1・wc-2 の版の記載を実際に入る v1.5.695 へ。
- feat: **退塾取消**(オーナー確定 2026-11-05・本番教室で室長が誤って生徒を退塾にした件)。「退塾生徒」一覧の各行に「退塾取消」(全教室・フラグなし・出す条件 `canCancelStudentWithdrawal`＝削除済みでなく行ロック中で、退塾日を外せば在籍になる生徒＝高3卒業済みは除く)。確定 `applyStudentWithdrawCancel` は退塾日を未入力 `''` に戻し、卒業の自動入力の印と記録を外すだけ(盤面・在庫台帳は触らない＝通常授業は再マージで、未消化は一覧の絞り込みが外れて戻る・INV-06)。今後の退塾は、退塾スイープ(`computeStudentWithdrawSweep`)が消した席・出欠記録(保留の下段を含む)を `removedLessons` で返し、盤面→App(`onStudentWithdrawSweepApplied`・開いている教室のときだけ＝INV-08)が名簿行 `withdrawSweepRemovedLessons` へ追記、取消の確認画面に「戻らない授業」として出す(`buildStudentWithdrawCancelConfirmation`・退塾ボタンは `[]` で記録開始)。退塾の確認文を「元に戻せません」→「「退塾取消」で在籍に戻せますが、今日以降に手で置いたコマと記録は消えて戻りません」へ。退塾・退塾取消を操作痕跡に記録。spec-basic-data §B・§H、user-manual(AI 回答の写し functions/src/generated/userManual.ts も再生成＝main マージで Functions デプロイが走る)、確認リスト wc-1・wc-2(開発用教室だけ・版は v1.5.694 据え置き)。テスト `withdrawCancel.test.ts`・`studentWithdrawCancel.test.ts`・sweep テスト拡張。 2026-11-06 オーナー指示「退塾生徒の取り消し機能は先に全教室展開して」で、ブランチ claude/keen-goldberg-jkbg80 を main へ合わせて全教室へ出す(機能フラグなし・確認リスト wc-1・wc-2 は開発用教室だけ・main との衝突 4 ファイルは両側を残して解決)。 触れる INV: INV-02・INV-03・INV-06・INV-08。オーナー確定 2026-11-06: 退塾日より後に取り消したときは、退塾していた間の過去の日の通常授業も再マージで戻る(出欠は空のまま・室長が付け直す)。

## v1.5.694 (2026-11-06)

- feat: **確認リストの「準備する」第 2 段(tp-64・開発用/テスト教室だけ)**: 準備が確認用の生徒(「確認用 生徒A」…を名簿へ足して使い回す)のテンプレ登録と保存(差分反映・確認画面と保存前 PDF なし・詳細は結果の文へ)まで進み、「後片づけ」ボタンで確認用の体験・メモ・準備の講師・テンプレの確認用の生徒の登録だけを消せる(確認リスト ap-3)。INV-02(消すのは確認用と準備の印のものだけ・室長が替えた講師は消さない)・INV-06(ほかの生徒の未消化は不変)・INV-08(教室切替で取りやめ)・INV-12(同じコマに同じ生徒を 2 か所置かない)。`ensureChecklistPrepStudents`・`assignChecklistPrepTemplateStudents`・`cleanupChecklistPrepBoard`・`removeChecklistPrepTemplateStudents`(checklistPrepTemplate.test.ts ほか)。確認リストを v1.5.694 へ。 触れる INV はほかに INV-01(出欠記録のある机の講師は後片づけで外さない)・INV-10(後片づけの反映開始日は今日と保存済みの反映開始日の遅い方)・INV-13(保留の下の行の講師へ準備の印が移る)。

## v1.5.693 (2026-11-06)

- fix: **講師のぶつかりの机で、講師欄の下の行(手置き講師)が次の机の下に隠れていた**(確認リスト tp-64 要改善 受付 20261105-234609713-fbc2862e「講師欄が緑の 2 行(上＝テンプレの講師・下＝手置き講師)になっていない」・テスト教室 tp-59/tp-64/tp-66「手置き講師が抹消される」も同じ原因)。INV-13。保存データには下の行の講師が入っていた(報告時点の教室データで確認)。原因は講師名の枠 `.sa-teacher-name` の `height:100%`(CSS と `fitTeacherTextForBoard` の直書き)で、生徒の 2 行で伸びた行いっぱいに上段の枠が広がり、下の行が td の下へ押し出されて次の机の講師欄に塗りつぶされていた(Chromium で再現・実測)。講師のぶつかりの講師欄(`.sa-teacher.sa-pending`)は上詰め・上段と下段の名前は 38px 固定、文字合わせは高さを直書きせず前の直書きも外す、上段・下段の文字サイズは小さい方に揃える(生徒の上段・下段と同じ規則)。盤面 PDF は strip で sa-pending と下段が外れて従来の講師欄に戻る。テスト `templatePendingBoard.wiring.test.ts`「講師のぶつかりの講師欄は上段＝テンプレの講師・下段＝手置き講師の 2 行で見える」(6 件)。
- fix: **保留(緑 2 行)の机で、押した行だけをハイライト**(INV-13: PDF・印刷に枠を出さない。同じ受付「上の行クリック時は誰もハイライトされず、下の行クリック時は両方ハイライトされてしまっています。クリックしている行だけハイライトして」・v1.5.689 は 11/5 のフリーメモを「上下の両方」と読み違えていた)。上段の生徒メニュー・上段の空席・「保留を片づける」＝上段だけ、下段(帯を含む)＝下段だけ、講師欄の下の行＝講師欄の下の行だけ。どの行かは純関数 `resolveOpenedPendingRowHighlight`(新規 `templatePendingRowHighlight.ts`)、保留メニューの state に押した行 `pressed` を持つ。テスト `templatePendingRowHighlight.test.ts`(7 件)と `templatePendingBoard.wiring.test.ts` の上段だけ・下段だけ・講師の下段だけ・PDF で外れる。
- style: **確認リストの「準備する」ボタンを準備の文の左(行の先頭)へ**(確認リスト ap-1 のメモ 受付 20261105-234703564-69ea3707「準備ボタンは項目の左側に」)。JSX の順だけ入れ替え(data-testid・文言・動きは不変)。テスト `VerificationChecklistPanel.prep.test.ts`「ボタンは準備の行の左」。
- docs: **確認リスト第113版(版 v1.5.693)**: v1.5.692 の送信(受付 20261105-234131521〜20261105-234703564)で OK の v2-1(並び替え・案 A)・ap-1(「準備する」)を外し、ap-2(ボタンの位置)を足し、tp-66 を【オーナー確認】から見え方の確認へ、mn-1 を「押した行だけハイライト」へ書き換え。v2-1 の準備の処理は `checklistPrep.ts` に残す(autoPrep の項目 ⊆ `CHECKLIST_PREP_ITEM_IDS` へテストを緩めた)。ap-1 のメモ「やることも手順ごとに自動化して」は使い勝手に影響するのでオーナー判断待ち(台帳 `checklist-auto-prep`・計画書 §0-4・spec-developer-report §E-2-4)。

## v1.5.692 (2026-11-06)

- feat: **確認リストの「準備する」ボタン(自動準備・案 C 第 1 段)**(フリーメモ 受付 20261105-190026128・20261105-190336460「開発用画面のデータを確認リストの手順で勝手に書き換えて、開発者は結果だけを見てチェックするだけにしたい」「対象は開発用教室とテスト教室」→ 2026-11-06 オーナー選択 **案 C**・計画 `docs/plan-2026-11-06-checklist-auto-prep.md`・仕様 `docs/spec-developer-report.md` §E-2-4)。INV-02・INV-06・INV-08(教室の切り替えで取りやめ・request に教室 ID)。`autoPrep` の項目(第 1 段は v2-1・tp-64)に「準備する」ボタンを出し、押すと App の一過性リクエスト `checklistPrepRequest`(Issue #46 同型・`requestId` で 1 回だけ処理・処理後に消費・10 秒の保険タイマー・教室の切り替えと教室データの差し替えで取りやめ・コマ表以外の画面からはコマ表へ移ってから)をコマ表へ渡す。コマ表は純関数 `resolveChecklistPrepStep`(`checklistPrep.ts`: 検証用教室でなければ断る・テンプレ編集中は断る・反映開始日より後で今日以降の最初の営業日から、休校日・保留の机・出欠記録のある席を避けて置き場を決める・2 回目は別の席)→ `applyChecklistPrepOps`(体験 `lessonType: 'trial'`＋`manualAdded`・メモ・`setManualTeacherAssignment` の手置き講師だけ＝在庫を動かさない)→ `commitWeeks` を 1 回通す(出自の印・Undo・保存ボタンは今どおり・**保存は自動でしない**)。結果の文は「11/12(水) 5限 机 3 の生徒 2 に体験 ○○ を置きました」の形で、残る手作業(tp-64 の (2) はテンプレでその机の生徒 2 に登録)と「保存を押してから」を添える。本番 3 校にはパネルも処理も出ない(`isActingDevelopmentClassroom` の二重ガード)。`setManualTeacherAssignment` は `deskTeacherAssignment.ts` へ切り出し(挙動不変)。確認リストに ap-1(「準備する」そのものの確認・両教室)を先頭に足し、v2-1・tp-64 の準備の文を「『準備する』を押す」に。テスト: `checklistPrep.test.ts`・`checklistPrepRequest.wiring.test.ts`・`VerificationChecklistPanel.prep.test.ts`・`VerificationChecklistPanel.wiring.test.ts`(App の配線と CRLF 維持)・`verificationChecklist.test.ts`(autoPrep の項目 = `CHECKLIST_PREP_ITEM_IDS`)。regression-reviewer の監査(本番保護・一過性リクエスト・切り出しは問題なし)の要修正 2 件を同じ push で修正: v2-1 の準備は手置き講師を空き机(講師も授業も無い机)に置く(テンプレの机の講師を替えると §2-3 で講師欄が 2 行になり v2-1 の目安と食い違う)・体験は同じ空き机に 2 人(並び替えで「2 人の机」として上へ詰まる)、v2-1/tp-64 の文言を準備の中身に合わせ tp-64 は (1)(2) 両方の席の登録を必須に。要確認: 机が足りず置けなかった操作があれば失敗で返し commitWeeks を呼ばない／request に教室 ID を持たせ盤面の effect は教室が違う・読み込み前なら待つ／講師メニューの `teacherAssignmentSource` の式を `resolveManualTeacherAssignmentSource` に一本化／体験の学年は在籍中の生徒から。(`App.tsx`(CRLF 維持)・`ScheduleBoardScreen.tsx`・`VerificationChecklistPanel.tsx`・`App.css`・`verificationChecklist.ts`・`deskTeacherAssignment.ts`・台帳 `checklist-auto-prep` を開発用教室で先行中へ)
- feat: **コマ表の並び替えはテンプレ由来の机も動かし、テンプレ保存の直前にテンプレの並びへ戻す**(確認リスト v2-1 要改善「コマ表での並び替えはテンプレの並びを破棄して並び替えてほしい。その週だけでよい」→ 2026-11-06 オーナー選択 **案 A**・第 2 版 決定記録 22・§2-1・§10 1-6)。INV-01・INV-02・INV-03・INV-10。`handleBoardSort` が固定するのは保留(2 行)の机だけ(上に詰めて／同席番とも・v1.5.689 の 1-6 の固定 `collectTemplateOriginDeskIds` は廃止)。読み込み直しでは並び替えた形が残る。`runTemplateDiffApplyV2` は差分反映の直前に、**保存前のテンプレ**(`previousRegularLessons`)の机を基準に、テンプレ由来の机を授業 ID(無ければ同じ生徒・同じ講師・削除記録の講師・休みの講師)で元の机番号へ戻し、手入力だけの机(メモ・記録だけの机も)は新しいテンプレが使わない番号の一番若いものへ寄せる(無ければ今の番号に残り §2-1 で 2 行)。保留の机は位置・ID・中身とも動かさず、並び替えていないコマは参照ごと不変、丸ごと振替の日と反映日より前は戻さない(`templateDeskOrderRestore.ts` `restoreTemplateDeskOrder`／`restoreTemplateDeskOrderForDiff`)。再マージの講師の規則(§2-3・§9-15 `applyTemplateOriginRulesToManagedCell`)は「自分の机の手置き講師」「別の机」を机番号でなく授業 ID の対応(授業の無いテンプレ机は同じ講師の非 manual の机・無ければ机番号 `resolveBoardDeskIndexForManagedDesk`)で引き、並び替えた週を 2 回再マージしても講師が消えず 2 机に出ない。テスト: `templateDeskOrderRestore.test.ts`(10 件)・`templateDiffApply.test.ts`「§9-22 案 A」(a)〜(e)(修正なしで 4 件落ちる)・`inv01-teacher-attribution.matrix.test.ts` 並び替えた週の再マージ 8 行(フラグ ON の 4 行が修正なしで落ちる)・`inv02-manual-edit-persistence.matrix.test.ts` 並び替え→テンプレを変えずに保存・`placementOrigin.test.ts` 配線。regression-reviewer の監査(マージ可・重大/要修正なし): 並び替えた週では「足場講師の机を手置き講師と手入力の生徒に置き換えた机」が手入力だけの机として空いた番号へ寄る(並び替えていない週と形が違う)ことを §9-22 に注記、対応付けが 3 か所(mergeManagedWeek・resolveBoardDeskIndexForManagedDesk・resolveAnchorCandidates)に分かれた点は中期の一本化課題として台帳に残す。(`ScheduleBoardScreen.tsx`・`templateConflictRules.ts`・`placementOrigin.ts`)
- docs: **確認リスト第112版(v1.5.692)**。v2-1 を案 A の確認(並び替えは全部動かし読み込み直しでも残る・テンプレを変えずに保存するとテンプレの机は元の番号に戻り手で置いた 2 人は同じ机のまま・緑 2 行も講師の入れ替わりも無い)に書き換えて版を上げた。進行中テーマ台帳の `board-sort-template-desks` は決着で消し、`template-conflict-v2` に経緯を記録。仕様 `docs/spec-template-conflict-v2.md` §9-5 は §9-22 で置き換え。

## v1.5.691 (2026-11-05)

- fix: **講師欄の緑は講師がぶつかる机だけ**(確認リスト tp-64 要改善・受付 20261105-185258693「相変わらず講師が1行で緑表示。講師がバッティングしていなければ講師のセルは緑表示しなくていい」)。`BoardGrid.tsx` は机に席の保留(2 行)があるだけで講師欄も緑(`sa-pending`)にしていたので、下段に手置きの講師がある(`pendingEntry.lower.teacher`・第 2 版 §2-3/§5)ときだけ緑にした(席番号・各席の緑と、保留の机で講師メニューを開かない挙動は不変)。旧 Q41-13 の「ずらして置いた講師」の緑(`sa-teacher-shifted`・v1.5.631)は描画・CSS・PDF の除去行ごと廃止(データの印 `templateTeacherShift` の後始末は `templateDiffApply.ts` のまま)。INV-13(PDF では緑と下段を外す)は不変。仕様 `docs/spec-template-conflict-v2.md` §5 に注記。テスト `templatePendingBoard.wiring.test.ts`(席だけの保留では講師欄に緑が付かない・講師の保留では緑＋下段・ずらし印は緑にしない。修正なしで 4 件落ちることを確認)。(`BoardGrid.tsx`・`App.css`・`utils/pdf.ts`・`utils/deskTeacherLabel.ts`)
- docs: **コマ表の並び替えでテンプレ由来の机も動かす件はオーナー判断待ち**(確認リスト v2-1 要改善・受付 20261105-185541846「コマ表での並び替えはテンプレの並びを破棄して並び替えてほしい。その週だけでよい」)。固定(v1.5.689 段 1 の 1-6)を外す実装を作って regression-reviewer に監査させたところ、並び替えで手入力だけの机がテンプレの机番号に入り、テンプレを変えずに保存しても緑 2 行ができて手入力の講師が入れ替わる(第 2 版 §2-1 の机番号の突き合わせが前提・INV-01/INV-02)ことを再現で確認 → 実装は取り下げ、コードは今のまま。進め方 3 案(A: 並び替えは全部動かしテンプレ保存の直前に戻す＝推奨／B: 授業 ID で突き合わせる／C: 今のまま)を仕様 `docs/spec-template-conflict-v2.md` §9-22・台帳 `board-sort-template-desks`・確認リスト v2-1 のメモ欄で問う。
- docs: **確認リスト第111版(v1.5.691)**。11/5 深夜の送信(受付 20261105-185258693〜20261105-190236797・版 v1.5.689)に対応。OK の v2-2(講師の休み)・v2-4(丸ごと振替の付け替え)を外し、要改善の tp-64(講師欄の緑は講師のぶつかりだけ)を書き換え、v2-1 は青字の確認だけ残して並び替えの進め方(案 A/B/C)を問う形にして版を上げた。フリーメモ 2 件(受付 20261105-190026128・20261105-190336460「確認リストの準備をアプリが勝手に書き換えて、開発者は結果を見るだけにしたい。対象は開発用教室とテスト教室」)はオーナー判断待ち: 進行中テーマ台帳に `checklist-auto-prep`(懸案 3 点と妥協案 A/B/C・推奨は C＝項目ごとの「準備する」ボタンを 2〜3 項目で試す)を足し、対応済みの受付には入れていない。台帳 `template-conflict-v2` の次の一手も更新。監査の要確認-3: 席だけの保留の机では講師欄が緑でなくなるので、押せない印(カーソル)だけ別クラス `sa-teacher-locked` で残した。memory `komahyou-template-decisions-2026-11-05`。(`verificationChecklist.ts`・`developmentStatusLedger.ts`)

## v1.5.689 (2026-11-05)

- fix: **第 2 版 段 4 の最終確認(INV-06)**: 丸ごと振替の組のキー `wholeDayPairKeys` を、生徒日程表の「未定」判定(`App.tsx` の `buildPopupOutstandingMakeupOrigins`)と監査用の生徒授業台帳(`studentLessonLedger.ts`)・調査レポート(`vanishedMakeupReport.ts`)の在庫計算にも渡した(渡し忘れると D' が休日のとき盤面と台帳で +1 ずれる)。回帰テスト `studentLessonLedger.test.ts`「組のキーがあれば休日の D' 自身のテンプレを未消化に数えない」(修正なしで落ちることを確認)。
- fix: **段 4 付け替えの再監査(4d548b7)**。INV-06・INV-02。重大-A: §9-21 の「D' に置かない」を §2-2・§2-4 本体と同じ根拠(`collectTemplateBlockersInCell`＋`resolveTemplateStudentBlock`・付け替えの授業とその記録は根拠から外す `stripWholeDayPairOwnEntries`・`buildWholeDayPairTargetBlockResolver`)で決め、D' の手入力の S を休み・振無休・出席にしても D の S の 1 回分が消えない。要修正-1・-2: 解除で D へ戻すのは移したときの位置(時限・机・席)・中身(メモの本文・講師の名前と ID)のままのものだけ(D' で動かした・並べ替えた・書き換えた・替えたものは D' に残す)、動かすと体験・増コマ・講習でも印を外す、講師は移す前の講師欄で戻す。要修正-3: 解除の確認文を §9-20 に合わせ、確認リストに v2-6(§9-20・§9-21)を足した(版据え置き)。要確認-2: 付け替えの印の無い振替から導く暗黙のキーは D' の展開にも効かせる。要確認-3: `collectWholeDayPairTargetDates` は組のキーからも読む(在庫の計算に `wholeDayPairKeys` を渡す)。要確認-1・-4 と解除を止める 2 経路にテストを足した。
- fix: **段 4「丸ごと振替の付け替え」の INV 監査(HEAD d0f8283)の要修正と §9-20・§9-21**。INV-02・INV-03・INV-05・INV-06・INV-12。重大-1: 休日解除は組の D・D' の日付に抑止キーを積まない(`resolveHolidayReleaseSuppressedOccurrences` へ切り出し)、D の日付の削除記録は展開の前ではなく D' の applied だけに当てる(raw には残す＝再マージと差分反映が同じ答え)。重大-2: 休日の自動発生(`computeAutomaticShortageOrigins`)は組の D' の日付を数えない(盤面の印 `collectWholeDayPairTargetDates` から読む)＝D' を休日設定しても +1 だけ。要修正-A: 出欠記録の書き出しに `wholeDayPairSourceDate` を載せ、出席・振無休にした付け替えの授業も D の月で数える(画面版・埋め込み版とも `resolveWholeDayPairCountDateKey` の規則)。要修正-B: 付け替えの授業の削除記録は D の日付で作る(解除後に D' 自身のテンプレを消さない)。要確認-3: 組の日の盤面に残る組の無い形のテンプレの通常授業は再マージで外して収束させる。要確認-5: 「丸ごと振替を解除」はフラグに関わらず組の日に出す(`canReleaseWholeDayTransferPair`)。要確認-6: 講師メニューの保存と保留の「下段(手入力)の講師を採用する」も呼び名の対応表で休みを解除する。§9-20: 作成で D から移した手入力(印 `wholeDayPairMovedFrom`・メモ/講師は机の印)は解除で D の元の席へ戻す。§9-21: D' に同じ生徒の手入力があり付け替えに置かなかった D の生徒は表示専用の「休)」ではなく休み(在庫 +1・振替先なし・`settleWholeDayPairBlockedRecords`)。要確認-2 は今の挙動(盤面に無い週はテンプレで補い組を見ない)を functions のパリティテストで固定。軽微 2 件(出自判定・振替元ラベルの作り方の一本化)。
- feat: **テンプレ反映の作り直し 段 4「丸ごと振替の付け替え」(第 2 版 `docs/spec-template-conflict-v2.md` §3・§1-1 #17・決定記録 2・3・12・機能フラグ templateDiffApply の教室だけ・本番 3 校の丸ごと振替は不変)**。INV-06・INV-02・INV-03・INV-05・INV-12・INV-13。丸ごと振替は同じ曜日の日だけ(別の曜日は理由を出して止める)。正本は「移動元 D → 移動先 D'」の組 1 本で、`suppressedRegularLessonOccurrences` に `WHOLE_DAY_PAIR__<D>__<D'>__0` として相乗り(保存・weekly-parts・Undo・同期・ダーティ署名の配線が既に全部通っている・テンプレ保存も休日設定もこのキーを消さない)。再マージと差分反映が共通で通る管理セルの準備(`buildAppliedManagedPostFreezeCells` → `applyWholeDayTransferPairsToManagedWeek`)で、D' には D の曜日のテンプレ(D を開けた形で作る＝休日設定しても追従)を同じ時限・同じ机番号へ「振)」・出自テンプレ(`wholeDayPairSourceDate`・青字にしない)で展開し、D' 自身のテンプレは展開しない(消去・在庫に入れない)。D は空にして D のテンプレの席へ表示専用の「休)」(`moved`＋`wholeDayPairDerived`・決定的な ID)を毎回作り直す。作成は D の手入力を D' の同じ席へ手入力のまま移し(D' の同じ席に手入力があれば止める)、組を足して D・D' のセルだけ差分反映＋再マージを当てる(D' の手入力と重なる席は 2 行)。日付メニューに「丸ごと振替を解除」(D' に出欠記録があれば止める・D' の手入力は残す)。在庫中立(台帳・希望回数を触らない)、D' で休みにすると +1、予定数・実績は移動元 D の月で数える(生徒日程表の画面版と別タブの埋め込み版)。付け替えの授業を動かす・消す・記録にすると元の席に削除記録を積み印を外す。会計の監査は D' 自身のテンプレを期待に数えない。Q40-1(休日の振替の追従)は今どおり、付け替えの授業は孤児の判定に入れない。以前の形の丸ごと振替(Q40-2・Q40-9 の追従を含む)は段 5 まで今のまま読める。保護者 QR は盤面の写しを読むだけなので `parentSchedule.ts` は変えていない(本体と Functions 複製の一致もテスト)。確認リスト第109版に v2-4。(`wholeDayTransferPair.ts`・`ScheduleBoardScreen.tsx`・`placementOrigin.ts`・`types.ts`・`templateTransferFollow.ts`・`templateLessonAccountingOracle.ts`・`utils/scheduleViewData.ts`・`utils/scheduleHtml.ts`・テスト `wholeDayTransferPair.test.ts`・`wholeDayTransferPair.fixture.ts`・`inv06-whole-day-transfer`・`inv02-manual-edit-persistence`・`inv06-template-save-sequences`・`inv12`・`inv13` のマトリクス・`scheduleHtml.test.ts`)
- feat: **講師の休み §9-19(オーナー決定 2026-11-05)**: 休みの机に休んだ講師本人を手で置き直したら休みを自動で解除する(講師メニューの「保存」・講師の D&D／入れ替え。別の講師なら記録は残す・再マージ／差分反映の自動配置では解除しない)。INV-02。(`teacherRest.ts` `releaseTeacherRestIfSameTeacherPlaced`・`ScheduleBoardScreen.tsx` `setManualTeacherAssignment`／`computeTeacherMove`・テスト `teacherRest.test.ts`・`teacherRest.wiring.test.ts`・`inv02-manual-teacher-pending`)
- feat: **テンプレ反映の作り直し 段 3「講師の休み」(第 2 版 `docs/spec-template-conflict-v2.md` §2-4・§5・決定記録 4・7・8・機能フラグ templateDiffApply の教室だけ・本番 3 校は不変)**。INV-01・INV-02・INV-03。講師欄のメニューに「休み」(1 コマ＝1 机ずつ・同じボタンで「休みを解除する」・一括ボタンは無し・操作ログに残さない)。休みの机は講師を空にして休みにした講師を `DeskCell.teacherRest` に残し、コマ表の画面だけグレーの「休 講師名」(`sa-teacher-rest`・PDF のクローンからは外す)。講師日程表・PDF・保護者 QR は講師なしの机として出る。生徒は残す。**休みが勝つ**: 差分反映(`runTemplateDiffApplyV2`)と再マージ(`overlayPreparedManagedCells`)が同じ述語 `buildTemplateTeacherRestPredicate`(日付×時限×講師・呼び名の対応表)を段 2 の差し込み口へ渡し、休みの講師はそのコマのどの机にも置かない(`applyTemplateOriginRulesToManagedCell` が休みだけのコマで早く返していた所も直した)。休みの机に手で置いた講師は手入力(青字)で 1 行、記録は残る。休みの机を空き机として潰さない(講師だけの机の詰め直し・講習の講師自動割当・再マージの置き先は最後の候補・間引きで週を残す)。QR の講師を休みにすると講習 ID を残し、起動時の自己修復が置き直さない。削除記録とは別の記録。確認リスト第109版に v2-2 を足した。(`teacherRest.ts`・`types.ts`・`templateConflictRules.ts`・`ScheduleBoardScreen.tsx`・`BoardGrid.tsx`・`boardWeekTrim.ts`・`App.css`・`utils/pdf.ts`・テスト `teacherRest.test.ts`・`teacherRest.wiring.test.ts`・`inv01`・`inv02-manual-teacher-pending`・`inv06-template-save-sequences` のマトリクス)
- fix: **段 3「講師の休み」× §9-15 の統合(INV-03・INV-01)**。手置き講師 X がテンプレの別の机にも居る判定(isManualTeacherAlsoInTemplateElsewhere)で、そのコマで休みの X はテンプレに「居ない」と数える(差分反映・再マージの両方)。休みで置かれない X を理由に机の別の講師 W を押さえていた。確認リスト段 1・段 2 追補の項目は段 3 の v2-2 と重なるため v2-3 へ付け替え。
- feat: **テンプレ反映の作り直し 段 1・段 2(第 2 版 `docs/spec-template-conflict-v2.md`・機能フラグ templateDiffApply の教室だけ・本番 3 校は不変)**。INV-01・INV-02・INV-03・INV-05・INV-06・INV-12・INV-13(§8 の読み替えを台帳に注記)。**段 1 出自の印**: 生徒に `origin`(テンプレ／手入力)を足し、読み手は `placementOrigin.ts` の `resolveStudentOrigin`／`resolveDeskTeacherOrigin` だけを通す(印が無ければ §7 の推定。読み込みとコマ表の確定で 1 回だけ付ける・別日への移動と科目／授業時間の手直しは手入力・記録を付けて外しても戻る)。盤面で手入力の生徒名・講師名・メモを青字(`sa-manual-origin`・PDF では外す)、コマ表の並び替えはテンプレ由来の机を動かさない。**段 2 反映の規則**: `templateConflictRules.ts` の `computeTemplateDiffApply` を規則表どおりに作り直した(休み→生徒の一意＝手入力が勝つ→講師の一意＝手置き・QR の講師が勝つ→席＝同じ席なら 2 行)。毎回全コマを当て直し(旧「変えたコマだけ」は廃止・ボタンの文言からも外した)、中身の比較・写しの反復・自動採用・押し出し・QR 講師を寄せて外す処理は入口から外し、抑止キーは新しく積まない。再マージ(読み込み・名簿の変更・退塾掃除・保存直後)もフラグ ON の教室だけ同じ規則(`applyTemplateOriginRulesToManagedCell`)を盤面＋保留の下段から当てて不動点を保つ。§2-2 で置かなかったテンプレの授業の予定数は保存で −1 を積まず、盤面の状態から導く(`collectManualFirstBlockedLessons`・回数表は盤面ベース・保存則の監査もこれで説明。室長が「下段(手入力)を採用」で取り下げた分は今までどおり単発削除と同じ −1 で、遮断には数えない)。テンプレ由来の授業を同じ日の中で動かしてもフラグ ON の教室は移動の抑止キーを積まず、再マージが写しの元の時限にテンプレを置き直さない(`collectSameDayMoveSourcesByDate`)。テンプレ反映で外すキーは写しの元の時限の分だけ(同じ日の別の時限の単発削除の記録は外さない)。regression-reviewer の監査とオーナー決定 §9-14〜17 への追補: 同じ日の中で動かした授業を休み・振無休・出席・単発削除にしても元の時限にテンプレの授業が戻らない(元の時限の権威関数 `resolveSameDayMoveSourceSlot` を 1 つにし、写しの記録も拾う・削除は元の時限に記録を積む)／読み込みで印 template が付いた授業を「編集」で振替・増コマにしても消えない(区分の変更も手入力・既存の手入力の印を印 template より優先)／OFF の教室の「編集」は印を付けない／元の時限が読めない旧い写しは捨てない／下の行だけの手入力の生徒はテンプレの席へ上げる(§9-14・`promoteLowerOnlyManualStudents`)／手置き講師がテンプレの別の机にも居る机は手置き講師のまま(§9-15・`isManualTeacherAlsoInTemplateElsewhere`)／保存則の監査に説明の重複(excess)と記録による遮断を足した。確認リストに v2-2。QR の講師が保留の下段に移っても起動時の自己修復が置き直さない。丸ごと振替の追従(Q40)は段 4 まで今のまま。確認リスト第109版に v2-1 を足し tp-59・tp-75・tp-71 を書き換え。(`placementOrigin.ts`・`templateConflictRules.ts`・`templateDiffApply.ts`・`ScheduleBoardScreen.tsx`・`BoardGrid.tsx`・`types.ts`・`App.css`・`utils/pdf.ts`・テスト `placementOrigin.test.ts`・`templateConflictRules.test.ts`・`templateDiffApply.test.ts`「第 2 版の規則表」・各 `*.matrix.test.ts`)
- docs: **確認リスト第109版(v1.5.689)**。11/4 夜〜11/5 の送信(受付 20261104-225226706〜20261105-052350338)に対応。OK の pc-1・tp-65・tp-67・jd-1(メモ「出席記録も手入力扱いで緑・上が空けば自動採用」は今の動きと同じ)・jd-2・tp-57・tp-58 を外し、要改善は 2026-11-05 のオーナー決定(壁打ち 4 問・`docs/spec-template-behavior.md` 決定記録 63〜)で tp-71・tp-72(同日移動の写しはテンプレ通りに戻す)・tp-70(講師だけのテンプレ机では生徒を席に残す)・tp-73(手動追加の振替も押し出す)・tp-59(別の机に同じ講師→講師の保留)・tp-75(確認の文)を書き換え、tp-69 に講師の採用の確認を足した。フリーメモ「メニューが分かりづらい」(20261105-052334430)で mn-1 を足し、残す項目のボタン名も「上段(テンプレ)／下段(手入力)」に揃えた。フリーメモ「テンプレ保存で自動並び替えが悪さ」(20261105-051121999)はチャットで回答(保存は並び替えない。並び替えボタンと講師だけの机の詰め直しだけ。ずれた日付と時限が分かれば調べる)→ 対応済みの受付へ。進行中テーマ台帳 template-diff-apply と memory `komahyou-template-decisions-2026-11-05` も更新。(`src/utils/verificationChecklist.ts`・`developmentStatusLedger.ts`)
- fix: **保留(緑)の机のメニューの文言とハイライト**(フリーメモ 20261105-052334430-d93d690d・確認リスト mn-1)。生徒側 4 択を「上段(テンプレ)を採用する／下段(手入力)を採用する／下段(手入力)を移動する／下段(手入力)を削除する」の順に、講師の 2 択を「上段(テンプレ)の講師を採用する／下段(手入力)の講師を採用する」に。メニューを開いている席の上段(`sa-pending-upper-selected`)と下段(`sa-pending-lower-selected`)に青い枠を付け、印刷と盤面 PDF(`stripTemplatePendingLowerForPdf`)では外す。確認の文と結果メッセージも同じ言い方に揃えた。(`ScheduleBoardScreen.tsx`・`BoardGrid.tsx`・`App.css`・`utils/pdf.ts`・テスト `templatePendingBoard.wiring.test.ts`・`uiWording.ownerReview.test.ts`)
- fix: **同じコマのテンプレ重複(決定記録 57)の保留で「下段(手入力)を採用する」の確認の文が、押していない席の上段の生徒名を出していた**(確認リスト tp-75 要改善「メッセージが生徒1の方を表示していて揃っていない」)。由来 same-slot-template-duplicate のときは `removeTemplateDuplicatesElsewhereInCell` と同じ判定で「机 n のテンプレの通常授業の ○○ を外します（予定数は 1 減ります）」と出す純関数 `buildTemplatePendingDuplicateAdoptConfirm` に。動作は元から正しく、文だけの修正。(テスト `templatePendingResolution.test.ts` 2 件)
## v1.5.688 (2026-11-05)

- docs: **作業の進め方を Superpowers プラグインへ切り替え**(オーナー確定 2026-11-05)。ぶつかる 11 点の決定表を CLAUDE.md「Superpowers との使い分け」に追加(main 自動マージ継続・全変更テスト先行・実装は subagent-driven＋レビューは regression-reviewer 1 人・設計は docs/spec-*.md・計画は docs/plan-*.md・worktree 無し・軽い作業はスキル免除)。**staging での実機確認を必須から外し**、画面確認は本番反映後の確認リストに一本化(safe-release・release-checklist・PR テンプレ・dev-fix)。regression-reviewer に仕様適合・品質の観点、regression-guard に systematic-debugging との分担と INV 4 点を追記。memory `komahyou-superpowers-adoption`。アプリのコード・動作は変更なし。
- chore: Claude Code のプラグイン設定を repo に追加。`.claude/settings.json` の `env` で security-guidance の毎ターン差分レビュー(最上位モデル)を止め(`ENABLE_STOP_REVIEW=0`)、commit 時のレビューを Sonnet 最新(別名 `sonnet`・モデルID固定なし)にしてトークン消費を抑える。Playwright MCP の作業フォルダ `.playwright-mcp/` を `.gitignore` に追加(誤コミット防止)。アプリのコード・動作は変更なし。

## v1.5.687 (2026-11-04)

- fix: **開発者画面からのログアウトで、最後に開いていた教室の保存を出さないようにした**。開発者画面へ戻った時点で保存は済んでいるのに、ログアウトでもう一度その教室(本番教室のこともある)の保存を出し、サインアウトと競合して断られ、別アカウントでログインし直した画面に「日大前の保存に失敗」と誤って出ていた(サーバーの入口で断られており書き込みは起きていない・`saveFailureAlerts` にも日大前の失敗記録なし)。判定は教室を開くときと同じ `shouldSyncCurrentClassroomBeforeOpen`。開発者画面以外からのログアウト・室長のログアウトは従来どおり保存する。`src/App.tsx` の `logout`。オーナー指示で回帰防止テストと確認リスト項目は付けない。

## v1.5.686 (2026-11-03)

- feat: **保護者用QRの印刷を A4 の中の名刺サイズ(91×55mm・点線で切り取る)にした**(確認リストのフリーメモ 20261103-152520476-06446053)。右に QR、左に生徒日程表で保存したロゴ・連絡先(「校舎名・TEL等」欄)・「〇〇 さん」・発行日(印刷した日)・注意書き(案内文と注意文)。ロゴと連絡先は生徒日程表と同じ localStorage の鍵を読むだけ(`readParentPortalCardBranding`・ロゴが無ければ会社の既定ロゴ・連絡先が空なら教室名)。画像でない src はロゴに使わない。`buildParentPortalQrPrintHtml`(`src/components/basic-data/parentPortalQr.ts`)・`BasicDataScreen.tsx`。仕様 `docs/spec-parent-portal.md` §K-6。テスト 6 件(鍵の形が生徒日程表と揃っていることも固定)。保護者QRは開発用/テスト教室＋staging だけの機能のまま。
- docs: 確認リスト第108版(版 v1.5.672 据え置き)。OK の pq-1・to-1・to-2 を外し、pc-1(名刺サイズの印刷)を足した。フリーメモ 20261103-152644666-20ccdda0(保護者QRで自動出席できるか)はチャットで回答し、対応済みの受付に足した(コードの変更なし)。

## v1.5.685 (2026-11-03)

- feat: 特別講習に「講師専用」を追加(確認リストのフリーメモ 20261103-105053536-c0f31680・オーナー確定 2026-11-03「生徒側から全部隠す」・機能フラグ `teacherOnlySpecialSession`＝開発用/テスト教室＋staging)。作成欄のチェックで `SpecialSessionRow.teacherOnly: true` を付け(作成時だけ・あとから付け外し不可・期間の重なりは今どおり禁止)、生徒日程表と印刷用生徒日程表(`toStudentFacingScheduleParams`)・生徒の提出用QRの発行(`ensureScheduleSubmissionTokens`・`ensureSubmissionTokens`)・盤面で生徒を講習として足す選択肢・未消化講習(`buildLectureStockEntries`)・保護者QR(`parentSchedule.ts` `readLectureSessions`＋functions の写し)・Excel 取り込みから外す。講師日程表・講師の提出用QRは従来どおり。一覧に「講師専用」の札、保護者への公開トグルは出さない。判定は `isTeacherOnlySpecialSession` / `selectStudentFacingSpecialSessions` に一本化し、隠す処理はデータで決まる(フラグに依らない)。仕様 `docs/spec-special-session-submission.md` §B-3・`docs/spec-parent-portal.md` §0-8 の 8。テスト `teacherOnlySpecialSession.test.ts`(19 件・修正なしで 10 件落ちる)。確認リスト to-1・to-2(版は v1.5.672 据え置き)・台帳の行を development-only へ。
- fix: 講師専用の regression-reviewer 指摘を修正(INV-04)。M-1: 表示範囲が講師専用と生徒向けの両方に掛かると生徒向け講習の生徒QRが発行されなかった → 日程表と同じ選び方の `resolveSubmissionTokenTargetSessions`(生徒=講師専用を除いて選ぶ・講師=全件から選ぶ)で両方を処理。M-2: 講師専用を作ると講師QRの提出後が「準備中」のまま戻せなかった → 講師専用は作成時に非公開を付けず、提出用QRでは常に公開扱い(`resolveSubmissionSchedulePublished`)。L-1: Excel は講習 ID で講師専用の印を照合。L-2: 保護者QRは講師専用を捨てずに非公開として残す(src と functions の写し)。L-3: 生徒日程表からの不可コマ/希望数の保存は講師専用なら何もしない。回帰テスト 9 件(修正なしで全部落ちる)。

## v1.5.684 (2026-11-03)

- fix: 確認リスト第107版(11/3 深夜の送信 受付 20261103-143905581〜20261103-144805226 への対応・版 v1.5.672 据え置き)。OK の qs-2・lp-6・jd-3・jd-4 を外し、tp-74 はオーナー指示「そもそも休みの日には置けないようにしてブロックして。この確認は不要」で外した(休日のコマへ生徒を置く操作は v1.5.653 の `closedDayPlacementGuard` で既に止めている・hd-1 は 10/30 OK。休日解除の席戻しのコードは過去データ用に残す)。lp-6 のメモで、講習の休み連絡の「休み」の説明から「(手動で置いた講習も戻る)」を消した(`PARENT_LECTURE_ABSENCE_CHOICES`・動きは不変)。フリーメモ 20261103-142142896-15b7a2a8 で、保護者QRの黄色い枠の注意書きを日程の一覧の下へ移し、2 行目を「アプリからの欠席連絡は、授業の前日まで可能です。」に(締切の判定は不変)、どのスマホでも 1 文 1 行の 3 行になるよう文字の大きさを一番長い行から決める(`resolveParentPortalNotesFontSizeCss`・上限 15px・nowrap・行頭の「・」は外した)。確認項目 pq-1(開発用教室だけ)。講師専用の特別講習(フリーメモ 20261103-105053536)は別ブランチで対応済みのため触れていない。仕様 `docs/spec-parent-portal.md` §0-6。

## v1.5.683 (2026-11-03)

- docs: 特別講習「講師専用」(オーナー決定 2026-11-03「生徒側から全部隠す」)を別セッションで進めるための引き継ぎ書 `docs/plan-2026-11-03-teacher-only-special-session-handoff.md` を新設。進行中テーマ台帳に行 `teacher-only-special-session`(未着手・Claude)を足し、memory にも記録。

## v1.5.682 (2026-11-03)

- fix: **iOS Safari で、登録解除したあと提出用QRを開き直しても「すでに提出済み」のままになる**(確認リスト qs-2 要改善・受付 20261103-134506858「Android は未送信に戻る」)。提出用QRの API(`lectureSubmissionApi`)は Cache-Control を付けておらず、ページの読み込み fetch もキャッシュ指定なしだった(保護者QRの `parentPortalApi`/`ParentPortalPage` はどちらも no-store で非対称)。関数の全応答に `Cache-Control: no-store`、ページの GET に `cache: 'no-store'`、bfcache から出てきた(`pageshow` persisted)ときは読み込み直す。テスト: `submissionFreshLoad.wiring.test.ts`・`functions/src/lectureSubmissionApi.cache.test.ts`(修正なしで 3 件落ちることを確認)。Functions のデプロイが要る(functions/** の変更で自動)。
- fix: **保護者からの講習コマの休み連絡で、「休み」の説明が「手動で追加した講習は戻らない」と動きと食い違っていた**(確認リスト lp-4 メモ「手動で置いたものでも未消化に積んで」)。盤面の「休み」は手動で置いた講習も未消化講習へ戻す(`shouldReturnLectureStockOnAbsence`・spec-makeup-stock §B-3・2026-07-31 オーナー確定)ので、説明を「休みにして未消化講習へ戻す(手動で置いた講習も戻る)」へ直した(`PARENT_LECTURE_ABSENCE_CHOICES`)。動きは変えていない。テスト: parentPortalLecture。
- docs: 確認リストを更新(版 v1.5.672 据え置き)。OK の qs-3・qr-1・lp-5・sc-5・fm-1・d-8・dv-1・qs-4・tb-2・lp-3・lp-4 を外し、qs-2 を iPhone の手順へ書き換え(`reworkedAt`)、lp-6(講習の休みの説明と手で置いた講習の戻り)を足した。フリーメモ「講師専用の特別講習」(20261103-105053536)はオーナーが検討中(2026-11-03「まだ対応しなくていい」)なので対応済みに入れず残す。

## v1.5.681 (2026-11-03)

- fix: **確認リストで、要改善を受けて書き換えた項目の下書き(要改善・メモ・画像・送った記録)を消す**(オーナー指示 2026-11-03「qs-2 は対応したなら要改善の状態は外して、テキスト欄に前回のメモは残さなくていい。上にある前回なにを送信したかの文章は残しても良い」)。項目に `reworkedAt`(書き換えた時刻)を持たせ、それより前に送った下書きをパネルを開いたときに消して保存し直す(`clearReworkedVerificationChecklistEntries`)。書き換え後に送り直したもの・未送信の下書きは触らない。各教室の送信済みの結果(項目の上の欄)はサーバーの記録なので残る。qs-2・lp-3 に付けた。テスト: verificationChecklist(消す条件・送り直し後は消えない・正本の reworkedAt・パネルの配線)。

## v1.5.680 (2026-11-03)

- fix(INV-07): **確認リスト qs-2(要改善)「登録解除で割り振った講習が残る／QR は内容を残して未提出に」**。(1) 日程表からの一過性リクエスト(登録解除 unassign・コマ組み move)を App で 1 枠の state から**順番待ちの列**へ(`enqueueStudentScheduleRequest` / `consumeStudentScheduleRequestQueue`)。開発用教室の実データで、特別講習データ画面のまま登録解除 → 日程表でコマ移動の順に届き、後の move が unassign を上書きして 10/23 の講習コマが残ったのを確認(週の部品 v862→v876 の間に登録解除の除去が無い)。盤面は先頭だけを見て requestId 一致で消費(Issue #46 の規律は不変)。(2) 生徒の登録解除は提出用QRの文書を空にせず、日程表の今の内容(✕・希望科目数・授業時間・集団・オプション)を残して pending に戻す(`buildSubmissionResetPatch(keepContents)`・部分更新のまま・黄色と配布情報は書かない)。講師の登録解除は従来どおり空へ戻す。
- fix: **講習期間を切り替えて「最新表示」した提出用QRが前の期間の講習を開く**(フリーメモ 20261103-104831918)。日程表の埋め込み `mergeCachedQrSvg` が QR 画像を人の id だけで使い回していた → id と提出用トークンが一致するときだけ使い回す(`scheduleQrCache.test.ts` で埋め込み関数を実行して固定)。
- fix: **提出用QRの提出で、開いたままの生徒日程表がすぐ提出済みになる**(qs-1 メモ)。(1) 盤面の再マウントで日程表タブのハンドルを null から始めていたため、開いている日程表を 800ms の監視が「閉じた」と判定して共有ハンドルまで消していた → `resolveOpenSchedulePopupWindow` で引き継ぐ。(2) 購読で新しい提出を反映したら開いている生徒・講師の日程表を force 同期(`shouldSyncSchedulePopupsForSubmissions`・`submissionScheduleSyncTick`)。
- feat: 「質問・要望」の撮るボタンを「画面を撮る」1 つに統合(タブを選べるブラウザではタブ選択画面・使えなければ今の画面・sc-4 メモ)。確認リストの各項目にも「画面を撮る」(フリーメモ 20261103-110100847)。ボタンがコマ表のタブそのものにあるときは自分のタブも候補に入れる(`buildTabCaptureOptions(…, { includeSelf })`)。
- feat: 確認リストに**送ったフリーメモの履歴**(Claude が対応するまで残る・`selectPendingChecklistOtherNotes`・対応済みの受付は `VERIFICATION_CHECKLIST_PROCESSED_REPORT_IDS` に Claude が足す・フリーメモ 20261103-105533448)。
- feat: 開発ダッシュボードで **Issue の無いカードを「消す」**(この端末だけ・題名か要約が変わったらまた出る・「消したカードを戻す」・d-7 メモ)。ダッシュボードの配線ガードは localStorage をこの 1 つの鍵だけ許すよう狭めた(Firestore・callable・GitHub への書き込み禁止は不変)。
- fix: **開発用教室から開発者画面へ戻るときの保存失敗を出さない・知らせない**(フリーメモ 20261103-103958640・`shouldSilenceSaveFailureOnDeveloperReturn`)。ダイアログ・控え(未送信の保存)・版数衝突の停止を出さない。本番教室から戻るとき・室長のログアウトは従来どおり。
- feat: 特別講習一覧を**講習期間の新しい順に固定**(更新日時順で公開切り替えのたびに跳んでいた・`sortSpecialSessionsForList`・フリーメモ 20261103-105458807)。列名「日程」→「保護者への公開」(lp-1 メモ)。
- fix(INV-03/INV-08): 兄弟監査で講師の自動配置/解除(`teacherAutoAssignRequest`)も同じ 1 枠の上書きの形だったので同じ列にした。regression-reviewer 指摘への対応: 先頭の登録解除の講習・生徒が教室データを読み終えても見つからないときは理由を出して消費する(`resolveUnassignRequestMissingAction`・列を止めない)、列は教室を開く・ワークスペースを読み込む・ログアウトの 3 経路で捨てる(前の教室の依頼を次の教室で実行しない)。仕様 `docs/spec-special-session-submission.md` §E-2・§E-2b を改定。
- feat: **講師の登録解除も提出用QRに日程表の✕を残して未提出へ戻す**(オーナー確定 2026-11-03「講師も同じにする」)。
- feat: **コマ表のタブを閉じる・再読み込みすると、開いた生徒日程表・講師日程表のタブも閉じる**(フリーメモ 20261103-104733454・オーナー確定「再読み込みでも閉じる」・`closeOpenSchedulePopupWindows` を pagehide で呼ぶ。質問・要望／確認リストの別タブは従来どおり watchDetachedWindow が閉じる)。
- docs: lp-3(要改善「先の講習の月まで保護者QRで見える」)はオーナー判断「今の仕様のまま」(前からある講習は公開中扱い・見せたくなければ室長が非公開にする)→ 確認手順を「冬期講習・冬期講習2 を非公開にしてから」に書き換え(外した lp-2 への参照も消した)。
- docs: 確認リストを更新(版 v1.5.672 据え置き)。OK の qs-1・lp-1・lp-2・vc-1・d-6・d-7・sc-4・bk-1 を外し、qs-2 を書き換え、qs-3・qr-1・lp-5・sc-5・fm-1・d-8・dv-1・qs-4・tb-2 を足した。フリーメモ「講師専用の特別講習」(20261103-105053536)はオーナー確定「生徒側から全部隠す」で次の版で作る(対応済みに入れず確認リストに残す)。


## v1.5.679 (2026-11-03)

- docs: 開発ダッシュボードの台帳(developmentStatusLedger)を更新。「Issue を閉じるための鍵を登録する」はオーナーが登録・Deploy Cloud Functions で反映済み(ログに Appended ISSUE_CLOSE_TOKEN・closeGitHubIssue 更新)→ 行を消した。自動バックアップの取り残しを読み取り専用で実測(main: 時点フォルダ 113・要約の無いフォルダ 0)→ Claude のやることから「自動で消す設定にするかオーナーが決める」へ書き換え (src/utils/developmentStatusLedger.ts)

## v1.5.678 (2026-11-03)

- fix: **室長の「登録」「登録解除」も提出用QRの文書を部分更新で書くようにした**(オーナー指示 2026-11-03「2箇所も今直して」・INV-07)。`markLectureSubmissionDocAsSubmitted` は読んだ文書を `setDoc({ ...data })` で丸ごと書き戻していたため、読み(未提出)→書きの間に保護者が提出すると、その不可コマ・希望科目数を読んだ時点の空の内容で消していた。status・提出日時・渡された集団参加/オプションだけの差分 `buildSubmissionLockPatch` を `updateDoc` で書く。`resetLectureSubmissionDoc` も提出内容を空へ戻す項目と status だけの差分 `buildSubmissionResetPatch` を `updateDoc` で書く(配布情報・黄色コマは書かない＝残る・2026-07-18 確定仕様のまま)。別教室ガード(`isForeignClassroomSubmissionDoc`)は従来どおり。テスト: lectureSubmission(部分更新・提出内容を含めない・別教室ガード) / lectureSubmissionWrites.wiring(5 関数とも setDoc と ...data を使わない)。確認リスト qs-2。

## v1.5.677 (2026-11-03)

- fix: **提出用QRの後追い反映を部分更新にし、別教室の文書へ書かないようにした**(オーナー指示 2026-11-03「講習期間ではなく誰も提出用QRを使っていない今のうちに修正して」・INV-07 / INV-08)。`updateSubmissionOccupiedSlots` は読んだ文書を `setDoc({ ...data })` で丸ごと書き戻していたため、読み→書きの間に保護者がスマホから提出すると提出済みを未提出へ巻き戻せた。配布情報だけの差分 `buildSubmissionDistributionPatch` を `updateDoc` で書くように変え、提出内容(status・不可コマ・希望科目数・集団参加・オプション・提出日時)は書かない。操作中の教室 ID を受けて別教室の文書には書かない(`isForeignClassroomSubmissionDoc`)。同じ形の兄弟 `updateSubmissionReopenedSlots`・`updateSubmissionGroupClassEligibility` も同じく部分更新＋別教室ガードにした。App.tsx の 3 か所の呼び出しは `actingClassroomId` を渡す。テスト: lectureSubmission(部分更新・提出内容を含めない・別教室ガード) / lectureSubmissionWrites.wiring。確認リスト qs-1。

## v1.5.676 (2026-11-03)

- feat: 受付 20261103-093117499-4152798b(確認リスト v1.5.672)への対応。(1) **開発ダッシュボードから利用者報告の Issue を外した**(「質問への回答」・確認リストと同じ報告が 2 か所に並んでいた・要改善 d-5)。(2) **「#N を閉じる」で GitHub の Issue をその場で閉じる**(オーナー選択)。新しい callable `closeGitHubIssue`(開発者だけ・このリポジトリの Issue だけ・PR は断る・Firestore には書かない)と、トークンを runtime env へ入れる `deploy-functions.yml` の手順(secret `ISSUE_CLOSE_TOKEN`・オーナーが登録するまで「未設定」と出る)。(3) **「質問・要望」に「タブを選んで撮る」**(ブラウザのタブ選択画面で生徒日程表などを選んで 1 枚撮る・オーナー選択)。(4) **バックアップ画面の「初期設定フロー」を非表示**(使っていない・机数は管理データで編集できる)。確認リストは ai-1(OK)・d-5 を外し d-6・d-7・sc-4・bk-1 を足した(版は v1.5.672 据え置き=項目ごとの送信済み表示を版で絞って読むため)。台帳に「Issue を閉じるための鍵を登録する」(オーナー)。テスト: developerDashboardActions/DeveloperDashboardScreen(render・wiring)/githubIssueClose/screenCapture/DeveloperReportModal/developerReport/verificationChecklist (src/utils/developerDashboardActions.ts・src/components/developer-admin/DeveloperDashboardScreen.tsx・functions/src/githubIssueClose.ts・functions/src/index.ts・src/integrations/firebase/githubIssueCloseStore.ts・src/components/developer-report/screenCapture.ts・DeveloperReportModal.tsx・src/App.tsx・src/components/backup-restore/BackupRestoreScreen.tsx・.github/workflows/deploy-functions.yml)

## v1.5.675 (2026-11-03)

- feat: **講習の日程公開トグル**(オーナー確定 2026-11-03「室長のコマ組みが完了するまで保護者に講習の日程を見せたくない」・機能フラグ `lectureSchedulePublishToggle`＝開発用/テスト教室＋staging・保護者QRと同じ範囲)。特別講習データの各講習に「日程: 非公開／公開中」を出し、新しく作る講習は非公開で始める(前からある講習は未設定＝公開)。非公開の間は提出用QR(生徒・講師)に講習コマを書かず(`buildSubmissionOccupiedSlotMaps`・公開時は切り出し前と同じ結果)、提出後の画面は組まれたコマを出さず「講習の日程は準備中です」を出す(`resolveSubmittedViewOccupiedSlots`・提出 API が `schedulePublished` を返す＝Functions のデプロイあり)。保護者QRは公開した講習の期間の日だけ講習コマを出し(`kind: 'lecture'`・講習の出欠は `isLecture`)、講習コマも休み連絡でき(室長の選択肢は 休み/振無休/何もしない)、公開中の講習の終了月まで「次の月」で進める(`resolveParentPublishedLectureEndDateKey`)。振替元の補完が同じ限・科目の講習の行を拾わないガード付き。仕様 `docs/spec-special-session-submission.md` §B-2・`docs/spec-parent-portal.md` §0-8。確認リスト lp-1〜lp-4・進行中テーマ台帳に 1 行。テスト: schedulePublish / submissionOccupiedSlots / submissionScheduleVisibility / parentPortalLecture / parentSchedule(日程公開) / parentPortal(functions)。
- fix: 日程公開の regression-reviewer 指摘への対応(同じ版)。M1: Excel 取り込みで新しく増えた講習もフラグ ON なら非公開で始める。M2: トグルを切り替えた講習の提出用QRを、日程表の表示期間に関係なくすぐ書き直す(`selectSchedulePublishChangedSessionIds`)。M3: 保護者の休み連絡は連絡の種別で席を分ける(講習の連絡は講習の席だけ・それ以外は講習以外だけ。保存後の処理済み判定も同じ・`isParentAbsenceLessonTypeTargeted`・INV-06 の取り違え防止)。L1: 保護者QRはコマ自身の講習(`specialSessionId`)が非公開なら出さない。L2: 「false のときだけ非公開」の 3 か所の判定と、保護者QRとフラグ範囲が同じことをテストで固定。L3: 講習の「休み」の説明に「手動で追加した講習は戻らない」を足した。
- test: 保護者の休み連絡の対象(`parentAbsenceTarget`)に講習を含める仕様変更に合わせ、「講習は対象にしない」テストを「体験は対象にしない／講習は対象にする」へ書き換え(オーナー確定 2026-11-03)。保護者QRの用意データの講習は `schedulePublished: false` にして従来のテストを守る。

## v1.5.674 (2026-11-03)

- feat: **確認リストの送信を項目ごとにし、開発用教室とテスト教室のどちらで確認済みかを項目ごとに出す**(オーナー指示 2026-11-03「双方が重複チェックしないようにどちらの教室がチェック済みかわかるようにして。それに伴い送信をまとめてではなく一件ごとに」)。各項目に「この項目を送信」(1 項目 = 1 通・必ず 1 通・送った画像は下書きから外す・送った後に変えたら「変更を送信」)、フリーメモは単独送信、まとめ送り「保存して送信」は廃止。両教室の送信済み結果は新しい読み取り専用 callable `listVerificationChecklistResults`(呼び出し元が検証用教室の利用者のときだけ・同じ会社の検証用教室から届いた今の版の本文・教室・受付時刻だけ返す)で読み、項目の上に教室別の最新結果を出す(別の教室は青枠)。**回帰防止**: 読み取り側(verificationChecklistResults.ts と tools の .mjs)が同じ版の 1 通ものを再送とみなし最新 1 通だけ残していたため、項目ごとに送ると前の項目の結果が消えた → 1 通ものは受付ごとに別扱い(項目 id の後勝ちは維持)。確認リストに vc-1 を追加(版 v1.5.672 据え置き)。(VerificationChecklistPanel.tsx・verificationChecklist.ts・verificationChecklistResults.ts・tools/verification-checklist-report.lib.mjs・functions/src/verificationChecklistStatus.ts・functions/src/index.ts・adminFunctions.ts・App.tsx・App.css・docs/spec-developer-report.md)

## v1.5.673 (2026-11-03)

- feat: 講習履歴(生徒日程表の「講習履歴」ボタン)を**全教室へ昇格**(オーナー指示 2026-11-03「全教室に出して」・確認 h-1〜h-10 OK)。フラグ `lessonHistory` を development-only → all-classrooms。functions 側 getStudentLessonHistory は読み取り専用でフラグ判定を持たず非対称なし。台帳 developmentStatusLedger の該当行を削除。回帰テスト: 全5教室で有効(戻さない)・他の development-only 機能で名前判定/会社の壁テストを維持 (src/utils/featureRollout.ts・featureRollout.test.ts・developmentStatusLedger.ts)

## v1.5.672 (2026-11-02)

- fix: **保留の片づけ「手入力データを採用」で通常授業を外したときの予定数を単発削除と揃える**(オーナー決定 2026-11-02「2つとも予定数を 1 減らして単発削除と揃えて」・決定記録 62)。(1) 休日解除の押し出しで戻した通常授業を取り下げたとき、(2) A-10 で別の机のテンプレの通常授業を外したときの 2 形とも希望回数 −1(v1.5.671 までは −1 せず、回数表で通常授業が 1 回足りないように見えた)。「同じ日に生きている」判定は通常授業だけを数える(戻した振替・講習は通常授業の代わりにしない・外すと 3 件落ちることを確認)。在庫は不変。確認リスト tp-74/tp-75 の目安と「オーナーの決定」を更新し版を v1.5.672 へ。(ScheduleBoardScreen.tsx・templateDiffApply.ts `resolveAdoptExistingCountAdjustments`・inv06-holiday-record-retention / inv06-lecture-stock-reconciliation / inv12-placement-uniqueness マトリクス・docs/spec-invariants.md・INV-06 / INV-12)
## v1.5.671 (2026-11-02)

- fix: 未消化振替の消化の突き合わせを 3 段階(全件の完全一致 → 移送で置かれた振替のフォールバック → 通常のフォールバック)にして並び順に依らなくし、移送で置かれた振替でも休日の不足分・時間割の衝突分(時限は今のテンプレ行)へは同じ日でフォールバックする受け皿を残す(同じ日の中で時限を動かしてから別日へ移した授業を休日設定すると +1 に見える誤増を防ぐ)。テストのオラクル `templateLessonAccounting` も在庫と同じ消化規則を共有。H-1 続きのマトリクスは本物の単発削除の会計を渡して監査の除外を解消。時限変更の追従の旧形と押し出さない相手の純関数テストを追加。(regression-reviewer 第 2 回監査 P-3/P-4/P-6・決定記録 58・INV-06・makeupStock.ts・templateLessonAccounting.ts・makeupStock.test.ts・templateTransferFollow.test.ts・inv06-template-transfer-follow.matrix.test.ts)
- fix: 決定記録 57(A-10)の片づけ「手入力データを採用」が別の机のテンプレの通常授業を外すのは、由来が「同じコマにテンプレの授業」の保留で、テンプレ管理の机の手入力の印が無い通常授業が下段と同じ生徒・同じ科目のときだけに限定(別の日から動かした授業・写し・手動追加・別の科目・他の由来は従来どおり止める・regression-reviewer 第 2 回監査 P-2)。予備経路(下段が満席なら旧 Q21-11)と講習の残数(下段へ移しても不変・テンプレ授業を採用で未消化講習へ)をテストで固定。inv12 の L-7 兄弟 2 の並び全体と kept の assert を元の強さへ。(ScheduleBoardScreen.tsx・inv12-placement-uniqueness.matrix.test.ts・inv06-lecture-stock-reconciliation.matrix.test.ts・INV-12 / INV-06)
- test: 休日解除の押し出し(決定記録 59)の兄弟被覆 (f-11)〜(f-14): もう一方の席に生徒が居る形＋再マージ 2 回の不動点、記録の席が印なしで旧形へ戻る形、両形の片づけの会計(手入力データを採用は −1 なし／旧形のテンプレ授業を採用は −1 も返却もなし・手入力データを採用は単発削除と同じ −1)。実装の変更なし。(inv06-holiday-record-retention.matrix.test.ts・INV-06)
- docs: 同日移動の写しを「テンプレ授業を採用」で捨てた後はテンプレの位置へ自動では戻さない(今の動きのまま)をオーナー決定 2026-11-02「戻さない案でよい」として確定(決定記録 61・Q36)。コードの変更なし。
- feat: **テンプレ保存で、同じコマの別の机に手入力の授業(振替・講習など)がある生徒も、テンプレ机には上段にテンプレどおり置き、手入力の授業はその机の同じ席の下段(保留・緑・上段は空白)へ移す**(オーナー決定 2026-11-01「A-10 を緑化。机 3 を下段表示・机 7 はテンプレなので上段・机 3 が空きでも一行目を空白にして 2 段」・決定記録 57・旧 Q21-11「置かずに抑止キー」の置き換え)。由来「同じコマにテンプレの授業」(`same-slot-template-duplicate`)。「手入力データを採用」はテンプレ机の生徒を外して旧どおりの抑止キーだけ積む(希望回数は −1 しない＝旧 Q21-11 と同じ会計・要オーナー確認)。Q28 はテンプレ机に同じ生徒が生きている間は自動で上げない。下段に置く席が無いときだけ旧規則。確認リスト tp-75。(templateDiffApply.ts・ScheduleBoardScreen.tsx・templatePendingDesks.ts・templatePendingList.ts・inv12-placement-uniqueness.matrix.test.ts・INV-12 / INV-13 / INV-06)
- fix: **未消化振替の残数計算で、移送で置かれた振替が時限の食い違う同じ日の origin を消化しないようにする**(オーナー決定 2026-11-01「4. 見直しする」・決定記録 58・INV-06)。丸ごと振替・別日移動・テンプレ追従で置かれ、振替元に「休)／移)」の記録がある振替は、完全一致 → 時限なし origin → それ以外は消化しない(旧データ・時限不明の振替は従来どおり同日フォールバック。★ガード 2 つは不変)。押し出しの保留で片方だけ「手入力データを採用」したとき残数が +1 にならなかった既知の限界 L-6 を解消。⚠️ 全教室の在庫計算に効く(移送の振替が他時限の欠席 origin を食っていた教室では残数が +1 に変わって見える＝正しい値)。**本番の事前実測(2026-11-02・読み取り専用・オーナー許可)**: 日大前(生徒×科目 175 キー・残数合計 433)・緑が丘(20 キー・合計 27)とも旧規則と新規則で残数の差 0 件。薬円台は教室データの文書が無く対象外。(src/components/schedule-board/makeupStock.ts・makeupStock.test.ts・inv06-template-transfer-follow.matrix.test.ts・docs/spec-invariants.md INV-06)
- feat: **テンプレで時限を変えたときの振替の追従(Q40-9)でも、新しい時限が満席なら Q40-2 と同じ押し出し**(オーナー決定 2026-11-01「2. 広げる」・決定記録 59・Q42 表 #4)。席に居た手入力の生徒を下段(保留)に残し、追従の振替を上段へ(由来「時限変更の追従（手入力を下段へ）」・origin `slot-follow-displaced`)。「手入力データを採用」で振替は未消化振替へ戻る(振替元の日・新しい時限の印つき origin・その時限の「休)」も消す)。両席ともテンプレの通常生徒／既に保留の机だけ従来の下段(理由文で区別)。確認リスト tp-73。(templateTransferFollow.ts・templatePendingDesks.ts・templatePendingList.ts・ScheduleBoardScreen.tsx・inv06 matrix・INV-02 / INV-06 / INV-12)
- feat: **休日解除で戻す席に手入力の生徒(振替・講習・手動追加)が居るときも「上段＝テンプレ／下段＝手入力」にする**(オーナー決定 2026-11-01「2. 広げる」・決定記録 59・Q42 表 #3)。戻す通常授業を席へ置き、席に居た生徒を同じ机・同じ席の下の行(保留・緑・新 origin `holiday-release-displaced`)へ残す。押し出しの判定は Q40-2 と同じ `planFullDeskDisplacement`。席の生徒がテンプレの通常生徒／机が既に保留のときだけ従来の形(理由文で区別・旧データは変換しない)。片づけの「手入力データを採用」は戻した通常授業を取り下げて抑止し、希望回数 −1 は積まない(旧形の会計の鏡写し・要オーナー確認)。確認文・結果文・保留一覧の見出しを追加。確認リスト tp-74。(ScheduleBoardScreen.tsx・templatePendingDesks.ts・templatePendingList.ts・boardResultMessages.ts・inv06-holiday-record-retention.matrix.test.ts・INV-02 / INV-06)
- feat: **確認リストに「オーナーの決定」の行とフリーメモ欄・判断項目 jd-1〜jd-4**(オーナー指示 2026-11-01「私が行った新たな判断があるものは、確認リストの説明に新たに定義したことを記載しテスト担当者が分かるように」「フリーメモ欄を確認リストに追加」「A-17・B-3・B-4・B-5 は確認リストに判断項目として入れて再度見てもらう。具体例をいれて」)。項目に任意の `ownerDecision` を足し、11/1 のオーナー決定で挙動が変わった tp-67〜tp-72 に「オーナーが 11/1 に決めたこと: …」を別色で出す。末尾の「その他の気づき」をフリーメモとして先頭へ移した(送信本文・読み取りツールの「その他」は従来どおり)。自動処理一覧でテスト担当が「？？？」とした A-17(退避した出席記録の自動戻し)・B-3(QR 講師の重なりを開き直しで 1 人に)・B-4(削除記録の机に別の講師が入るとき印を付けるか)・B-5(起動時の QR 講師の置き直しに印と通知を付けるか)を、具体例つきの判断項目 jd-1〜jd-4 にした(OK＝今のまま／要改善＝変えたい)。確認リストの版を v1.5.671 へ。(src/utils/verificationChecklist.ts・src/components/developer-report/VerificationChecklistPanel.tsx・src/App.css)
## v1.5.670 (2026-11-01)

- fix: 押し出し(Q40-2 の満席・上段＝テンプレの振替)の保留で「手入力データを採用」したとき、振替元の「休)」記録は振替元の時限で照合して取り下げた 1 件分だけ消す(同じ生徒×科目が同じ日に 2 時限ある連続授業で、取り下げていない時限の記録まで消えていた・regression-reviewer 2026-11-01)。台帳の印つき origin がもう片方の振替に同日フォールバックで消化され残数が +1 にならない形は既知の限界 L-6 として INV-06 に記録(消化規則は★ガードのため不変・it.todo・オーナー判断待ち)。マトリクスに旧形の通し行・講習／体験／増コマの押し出し相手・採用後の再保存の不動点を追加。(templateTransferFollow.ts・inv06-template-transfer-follow.matrix.test.ts・docs/spec-invariants.md INV-06)
- fix: 講師ごと保留(A-6/A-7)の regression-reviewer 指摘に対応(2026-11-01)。旧版(v1.5.633〜669)がずらして置いた講師の机が残るコマは 1 回の保存で「元の机が講師ごと保留・ずらし先は空」の最終形になり 2 回目で形が変わらない(INV-03)。別の机の保留の下段に居る同じ講師も「既に居る」に数えて上段に置かない(INV-01)。「手で置いた講師を替える」系の理由の行を、実際に出る 2 形(テンプレ机に講師なし×同じ講師が別の机／下段の講師が手置きでない)に合う文へ。確認リスト tp-70 に旧データの確認を 1 行追加。(templateDiffApply.ts・inv02-manual-teacher-pending.matrix.test.ts)
- feat: **同日移動の写し(日の中で手で動かした通常授業)をテンプレ保存で消さず、手入力データとして残す**(オーナー決定 2026-11-01 A-12・決定記録 53・Q36 改定)。新テンプレが同じ日の別のコマにも置く(superseded)／テンプレに無い(stale)写しは席を緑＋帯「※n限にも」「※テンプレに無し」＋注意文で知らせ(StudentEntry の任意の印 `templateCopyNotice`・保存時に付け外し・描画時に裏取り)、席がぶつかる(collided)写しは下段(保留)に残す。抑止キーも外さない。2026-10-03 の「外してテンプレの位置に合わせる」を覆した(勝手に消す方が被害が大きい・テスト担当とオーナーの判断)。確認の画面に写しごとの理由の行。PDF には出さない(INV-13)。inv12/inv02 マトリクスの Q36 行は台帳改定(spec-invariants INV-12 の 2026-11-01 段)に伴い書き換え。確認リスト tp-71/tp-72。未決(オーナー確認推奨): collided の写しを「テンプレ授業を採用」で捨てた後はテンプレの位置へ戻らない(元コマの抑止キーが残る)。(templateDiffApply.ts・ScheduleBoardScreen.tsx・sameDayMoveCopyNotice.ts・BoardGrid.tsx・utils/pdf.ts・types.ts・App.css・各テスト)
- feat: **手置き講師とテンプレの別の講師の衝突を、手で置いた生徒の有無・テンプレ机が講師だけかを問わず緑 2 段(講師ごと保留)にする**(オーナー決定 2026-11-01 項目 2「緑 2 段へ広げる」・決定記録 52・自動処理一覧 A-6/A-7・テスト教室 tp-57/59/64 の指摘)。旧 A-6 の黙った置き換え(「手で置いた生徒が居ないため…替わります」)と旧 Q41-13 のずらし(`planManualTeacherDeskShifts`・v1.5.633〜)を廃止し、テンプレ講師が同じコマの別の机に既に居る形だけ INV-01 のため置かない扱いを残す。保留中の再保存は 3 分岐(同じ講師→解消／講師なし→手置き講師を机へ／別の講師→保留維持)。理由の行を形ごとに分ける。過去にずらした講師の緑の縦線は表示だけ残す。本番 3 校はフラグ OFF で影響なし。確認リスト tp-60(OK・廃止)を外し tp-69/tp-70 を足し、tp-57/tp-59 の文を更新。(src/components/schedule-board/templateDiffApply.ts・inv02-manual-teacher-pending.matrix.test.ts・inv02-manual-edit-persistence.matrix.test.ts・docs/spec-invariants.md INV-02)
- fix: **テンプレ保存の Q40-2 で振替先が満席のとき、振替を下段へ置かず「上段＝テンプレの振替／下段＝席に居た手入力の生徒」にする**(オーナー決定 2026-11-01 項目 1・決定記録 51・テスト教室 6/29 4限 席14「手置きが下・テンプレが上に見える」と tp-58 要改善の正体)。緑 2 行の「上がテンプレ・下が手入力」の関係を保つ(新 origin `transfer-follow-displaced`)。押し出さない相手は同じ組の振替と出欠記録のある席。保留の「手入力データを採用」で上段の振替は未消化振替へ戻る(印つき origin・元の日の「休)」記録も消す・希望回数は動かさない・INV-06)。Q40-1 で上段が空いた保留は保存で 1 行へ。両席ともテンプレの通常生徒／既に保留の机だけ従来の形(理由文で区別)。確認リスト tp-49(OK)を外し tp-68 を足し、tp-58 の理由行の文言を更新。(src/components/schedule-board/{templateTransferFollow,templateDiffApply,templatePendingDesks,templatePendingList}.ts・ScheduleBoardScreen.tsx・inv06-template-transfer-follow.matrix.test.ts ほか)
- fix: **テンプレ保存のあとは盤面の「元に戻す／やり直し」の履歴を空にする**(オーナー指示 2026-11-01 項目 5「テンプレ保存後の元に戻すの巻き戻し範囲を調べる」)。調べた結果: テンプレ保存(差分反映・旧方式とも)は盤面の履歴に自分の項目を積まないため、保存後の「元に戻す」は**保存の 1 つ前の手操作の項目**に当たり、テンプレ保存の結果とその手操作がまとめて巻き戻っていた(テスト教室 2026-10-31 の操作痕跡: 18:55 に手で置いた講習と 18:56 のテンプレ保存で足した生徒が、翌 02:32 の「元に戻す」1 回で一度に消えた)。テンプレ保存はテンプレ定義も変えるので盤面だけ戻すと再マージで食い違うため、保存後は履歴を空にし(ボタンは無効になる)、戻したいときはテンプレを直して保存し直す。配線テスト templateSaveHistoryReset.wiring.test.ts で固定。確認リスト tp-67。(INV-03: 1 回の「元に戻す」が 1 操作だけを戻す・regression-reviewer 2026-11-01 の分類)(src/components/schedule-board/ScheduleBoardScreen.tsx)

## v1.5.669 (2026-10-30)

- feat: **質問への AI 即時回答を全教室へ展開**(オーナー指示 2026-10-30「AI回答機能を全教室に展開して」)。開発用・テスト教室で先行(v1.5.524〜・確認リスト qa-ai-1〜7 OK・モデル Haiku 確定)していたものを、画面のフラグ `questionAiAnswer` とサーバーの基本スコープ `QUESTION_AI_ANSWER_BASE_SCOPE`(新設)を**同じ push で** `all-classrooms` にした(片側だけだと「その場で回答と出るのに AI を呼ばない」非対称になる。両側の値はパリティテストで突合)。サーバー判定は会社や教室 ID が空なら OFF(fail-closed)・会社既定 `companyFeatureDefaults` で会社ごとに止められるのは従来どおり。spec §G-1・§G-7 を改定し、使い方の説明 §10(AI の回答の根拠)に「使い方の質問はその場で自動の回答が出る」を足して `sync-shared`。進行中テーマ台帳の `question-ai-answer` 行は消した。確認リストに ai-1(開発用教室だけ・版は v1.5.667 据え置き)。⚠️ `functions/**` を変えたので main マージで「Deploy Cloud Functions」が自動で走る(緑を確認。Hosting だけ先に出ると数分間は本番教室で注意文だけ変わり「自動回答を作れませんでした」になる)。(src/utils/featureRollout.ts・functions/src/questionAiAnswer.ts・docs/spec-developer-report.md・docs/user-manual.md・src/utils/{developmentStatusLedger,verificationChecklist}.ts・各テスト)

## v1.5.668 (2026-10-30)

- feat: **開発ダッシュボードを作り直し(シンプル・わかりやすい文・確認リストと重複させない)**(オーナー指示 2026-10-30「開発ダッシュボードが使いづらい。まずシンプルにして。確認リストと重複しており、終わったものも残っている。機能の実装がまだのものや、開発・テスト教室だけしか実施していない機能、やるべきこと(確認リスト以外で)などをわかり易い文章で表示して。デザインもわかりやすいように変えて」)。既定面を「いまの状況」にし、上に 3 つの数字のタイル、下に **やること(オーナー／Claude に分ける)・開発・テスト教室だけで動いている機能・まだ作っていないもの** の 3 欄のカード。カードは「何のことか・今の状態・次に誰が何をするか」だけで、経緯は「くわしく」で開く。カードごとの「Claude に頼む」で指示入りの Claude Code が開く(2026-09-28 の 1 行 1 件の表・複数選択・指示の編集欄はやめた。指示は Claude Code の入力欄で書き足せる)。**確認リストの結果(要改善・未確認)は一切出さない**(集計も読まない)。一覧面「報告と Issue の一覧」からも確認リスト欄と台帳欄を外し、報告(教室別)・GitHub Issue・機能の公開範囲の 3 欄に。台帳の行が指す Issue がすべて閉じていれば「済み(台帳から消す)」として Claude のやることへ出す(終わったものの取り残し検知)。**進行中テーマ台帳を全面的に書き直し**: 済んだ行(即時対応の基盤＝マージ済み・確認 OK、#76 修正済み、#69/#70 回答済み、#75 は差分反映の行へ統合)を消し、Issue を閉じるだけの片付けは 1 行(#62〜66・#69・#70・#76)に。全行を平易な文にし、新しい項目 `who`(オーナー／Claude)と `notes`(経緯)を追加。題名・要約・次の一手の長さと社内記号(確認リストの id・§・Q 番号・版・INV)を入れないことをテストで固定。確認リストに d-5(開発用教室だけ・版は v1.5.667 据え置き)。(src/components/developer-admin/{DeveloperDashboardScreen,DeveloperDashboardDetail}.tsx・src/utils/{developerDashboardActions,developmentStatusLedger}.ts・src/App.css・src/utils/verificationChecklist.ts・docs/spec-developer-report.md §E-3・CLAUDE.md)

## v1.5.667 (2026-10-30)

- docs: 確認リストから OK 済みの ed-1・ed-2・hd-1 を外す(オーナー報告 2026-10-30「OK としている」)。OK 済みを外したので確認リストの版を v1.5.667 へ上げた。残りはテスト教室の結果待ちのテンプレ関係(tp-49・tp-51・tp-57〜tp-60・tp-64・tp-65)だけ。(src/utils/verificationChecklist.ts)

## v1.5.666 (2026-10-30)

- docs: 確認リストから OK 済みの ab-1〜ab-4(自動バックアップの教室別化・受付 20261030-001600993-0c0555f5 と ab-4 のオーナー報告)を外す(オーナー指示 2026-10-30「確認リストをアップデートしておいて」)。残りは ed-1・ed-2・hd-1 とテンプレ関係。台帳 auto-backup-per-classroom は「オーナー判断待ち」(取り残し掃除の空実行解除は secret・段階 3 は実測)へ。(src/utils/verificationChecklist.ts・developmentStatusLedger.ts)

## v1.5.665 (2026-10-30)

- fix: 教室画面の「バックアップを読み込む」で読み込めなかったとき(開いている教室のデータが入っていない・形式が違う)に、上部の小さな文だけでなく**理由とファイル名の確認ダイアログ**を出し、操作の記録(利用者報告に同梱)にも「読み込む/読み込んだ/読み込めず」を残すようにした(確認リスト ab-4 要改善「読み込むのあと見た目変わらず反応がありません」・受付 20261030-001600993-0c0555f5)。Drive の教室ごとのファイルを別の教室で読んだときの止まり方(INV-08)は変えない。ab-4 の手順を「末尾が _v8OZ7zH8vONNHjjYVcR1.json.gz のファイル」「読み込めなければ出た文を「その他」欄に」へ書き換え。sc-2 は同じ受付の丸ごと振替(11/5→11/7・39 名)の記録を読み、机 17 台が切れずに並び残りが「他43件」であることを確認して外した。(src/App.tsx・src/utils/verificationChecklist.ts・src/integrations/firebase/serverAutoBackupRestore.wiring.test.ts)

## v1.5.664 (2026-10-30)

- docs: 自動バックアップの教室別形式への切り替え(v1.5.663)後の確認結果。手動実行(JST 8:30)と自動の初回(JST 9:00)を読み取りで確認: 4 教室の .json.gz＋index.json・要約 layout=per-classroom-v1・classroomCount=4・missing 空・Drive synced・失敗通知なし・旧形式の 03-00 も残存。復元前の控え(JST 8:24・ab-1)も教室別で 4 教室＋index、他教室の保存は上書きされていない。オーナー確認(受付 20261029-232853166-07156d5a)で OK の rp-4 を確認リストから外す(ab-1〜ab-3 は旧形式の時点での OK だったので教室別の時点でもう一度・sc-2 は丸ごと振替の記録が見当たらず残す)。台帳・memory を更新。(src/utils/verificationChecklist.ts・developmentStatusLedger.ts・.claude/memory)

## v1.5.663 (2026-10-30)

- feat: **自動バックアップを本番 main で教室別形式に切り替え**(オーナー選択 2026-10-30「A: Claude がコードで切り替え(staging 省略)」・「開発用教室だけで試せないか／オーナー作業を減らしたい」への回答: 書く形式は会社単位なので教室だけの切り替えはできない代わりに、切り替えを GitHub secret でなくコードの既定値にしてオーナー作業をゼロにした)。`functions/src/workspaceBackupLayoutConfig.ts` に `WORKSPACE_AUTO_BACKUP_DEFAULT_LAYOUT = 'per-classroom-v1'`(env `WORKSPACE_AUTO_BACKUP_LAYOUT` は上書き用・未設定/空=コードの既定・知らない値もコードの既定＋警告)。切り替え前に読み取りで会社 main の教室 ID 4 件が安全な文字種であることを照合。次の 15 分ごとの回(静音帯明け JST 9:00)から教室ごとの `.json.gz`＋`index.json` で書く。戻すときは定数を legacy に戻して main へ。確認リスト ab-1/ab-2 を教室別形式の時点向けに書き換え、ab-3(Feature B)・ab-4(Drive の教室ごとの .json.gz を読み込む)を追加(版は据え置き)。spec §10-7・runbook rollback B-6・functions/.env.example・台帳 auto-backup-per-classroom・memory を更新。INV-08 / INV-14。(functions/src/workspaceBackupLayoutConfig.ts・src/utils/verificationChecklist.ts・developmentStatusLedger.ts・docs/)

## v1.5.662 (2026-10-29)

- fix: 上の regression-reviewer(2026-10-29・高 0・中 3・低 12)の指摘を同じ版で反映。中-1 手動実行(triggerWorkspaceServerAutoBackup)は会社ごとの try/catch で失敗が応答に乗らなくなっていたので、`failures` が 1 件でもあれば従来どおり internal を投げて画面に出す(AC-B20)。中-2 同じ時点キーに旧形式の 1 本と教室別形式のフォルダが混ざると(切り替えの前後に同じ 15 分枠で手動実行・設定を戻した)旧形式の 1 本が永久に残るので、間引きは要約の layout に関係なく旧形式の 1 本(storagePath と既定パス)と時点フォルダの両方を消し、旧形式の要約にも `layout: 'legacy'`・`classroomCount` を明示する。中-3 Drive の掃除(教室別形式では 1 日 1 回に約 55 回×教室数が溜まる)の DELETE を同時 10 件に抑える。低-1 教室 ID の文字種違反は会社全体の時点を止めずにその教室だけ「組み立てられない」扱いで除く(控えは投げて復元を止める=BK-7)。低-2 Drive の 1 日 1 回の判定を時点キー(T03-00)で行い起動の遅れに耐える。低-3 教室単位の取得で目次の sha256 と照合する。低-4 監視メール auto-backup-failed の本文から saveAttempts 等の教室の保存のパスを外し、要約と関数ログ [AutoBackup] を案内する。低-5 室長の画面にも出る not-found に Storage のパスを出さない。低-6 旧形式の全体 JSON を `as` でなく `satisfies` で照合し、項目と順番のゴールデンテストを追加。低-7 教室選択モーダルの合成で復元元に室長が無ければ(教室別の教室ファイル=users が空)今の室長を残す。低-9 prepare のクライアント timeout を 330 秒に。低-11 台帳 INV-08 の担保テストを列挙。低-12 purpose の既定(restore)と prepare の知らない形式をテストで固定。T-2 `downloadFirebaseServerAutoBackupJson` を callable 差し替えで直接動かすユニット(serverAutoBackupDownload.test.ts)。低-8 旧形式のパスと時点フォルダの階層のパリティ。AC-B7 の assert を要約の項目の許可リストに強化。(functions/src/index.ts・workspaceBackupWriter.ts・workspaceBackupLayoutConfig.ts・workspaceBackupSchedule.ts・saveFailureAlert.ts・src/utils/workspaceBackupLayout.ts・src/integrations/firebase/adminFunctions.ts・src/App.tsx・docs/spec-save-restore.md §10・docs/spec-invariants.md)
- feat: **15 分毎の自動バックアップの教室別化 — 段階 0〜2 のコード**(オーナー確定 2026-10-28 Q1〜Q9 推奨案・仕様正本 docs/spec-save-restore.md **§10 新設**・計画 docs/plan-2026-10-28-per-classroom-auto-backup-handoff.md)。全教室を 1 本の非圧縮 JSON(main 4 教室で 31.7MB)にまとめる形式では、教室が増えると復元の callable(512MiB)が 1 本を丸ごと読む側から先に壊れる(日大前校サイズで 1 社 8〜10 教室)ため、教室ごとに 1 本の gzip＋時点の目次(index.json)で書けるようにした。(段階 0) 共有純関数 `src/utils/workspaceBackupLayout.ts`(sync-shared で functions へ複製・パリティ): パスの組み立て(教室 ID・時点キー・会社キーは `^[A-Za-z0-9_-]+$` だけ・パスの組み立て前に検査=AC-B5)、教室ファイル=「1 教室だけ入った WorkspaceSnapshot」＋照合用 `backupFile`(会社・時点・教室 ID の 3 点照合=INV-08)、目次(教室の項目＋file/bytes/sha256・`missingClassrooms[{id,reason}]`)、要約の layout 判定(無い=旧形式・知らない=進まない)、全体の組み立て直し(旧形式の JSON と stableStringify で一致=AC-B1・目次にある教室が 1 つでも無ければ作らない=INV-14・目次に無い教室は混ぜない)、取り残しの判定。旧形式の全体 JSON の形もこの 1 か所に。(段階 1・読む側) `downloadClassroomFromServerAutoBackup`(室長の自教室復元・Feature B)は文字種検査を会員の確認より前に通し、要約の layout で読み分けて教室別形式では**その教室のファイルだけ**を読んで 3 点照合(ほかの教室のファイルは開かない)。`downloadServerAutoBackup`(旧形式の全体)は教室別形式の時点では failed-precondition「画面を再読み込み」(空や一部を返さない=AC-B11)・`purpose: 'local-sync'` で復元前の控えを書かない(Q8)。新 callable `prepareServerAutoBackupRestore`(開発者・控えを書いて目次を返す)。復元前の控え `writeWorkspaceIncidentBackup` は**常に**教室別フォルダ `{reason}-{時刻}/`(全教室ぶん・組み立て失敗は投げる=M-1 維持)。間引きは教室別なら時点フォルダを丸ごと → 要約の順。クライアントは `adminFunctions.ts` の `downloadFirebaseServerAutoBackupJson(summary, { purpose })` 1 本で読み分け(教室別=目次 → 教室ごとに既存 callable → 共有純関数で組み立て)、App.tsx の開発者の全体復元(restore)とローカル同期(local-sync)がこれを使う。教室選択モーダル・室長の確認モーダル・JSON 読込・`tools/snapshot-diff.mjs` は変えない(教室ファイルを変更なしで読めることをテストで固定)。(段階 2・書く側) `functions/src/workspaceBackupWriter.ts` の I/O 注入ループ: 教室ごとに「組み立て → JSON → SHA-256 → gzip → Storage → Drive」を順番に(1 教室ぶんのメモリ)、組み立てられない教室はファイルを書かず `assembly-failed`、書き込みは 1 回やり直して `write-failed`、目次は全教室の後、要約(一覧に出る印・`layout`・`classroomCount`・教室名は載せない)は目次の後。`runWorkspaceServerAutoBackup` は**会社ごとに try/catch**(1 社の失敗をほかの社へ広げない・失敗は関数ログ＋新しい監視メール `auto-backup-failed`〔件名【バックアップ失敗】・会社ごと 1 時間 1 通〕＋手動実行の応答 `failures`)。書く形式は runtime env **`WORKSPACE_AUTO_BACKUP_LAYOUT`**(legacy|per-classroom-v1・**既定 legacy=本番はまだ旧形式のまま**)＋`WORKSPACE_AUTO_BACKUP_LAYOUT_OVERRIDES`(会社ごと)・知らない値は旧形式＋警告・戻せる。Drive は教室ごとの `.json.gz`＋目次の `.json.gz`(appProperties に classroomId・layout)・一覧と掃除は JST 3:00 の回だけ(`isGoogleDriveDailyPruneRunAt`)。取り残し(要約の無い時点フォルダ・1 日以上)の掃除 `pruneOrphanedWorkspaceBackupFolders` を `cleanupOldSaveAttempts` に独立予算 30 秒で同乗(**既定は空実行** `WORKSPACE_BACKUP_ORPHAN_PRUNE_DRY_RUN` 未設定=1)。関数の設定(生成 540 秒/2GiB・callable 512MiB)は据え置き。テスト: 共有 40 件・ループ 10 件・設定 4 件・Drive 1 日 1 回・予算の合計・監視メール・配線(functions `workspaceBackup.wiring.test.ts`・クライアント `serverAutoBackupRestore.wiring.test.ts`)・INV-14 マトリクス「行: 自動バックアップ」を旧形式/教室別形式の 2 行へ(台帳 spec-invariants の INV-14 担保欄を追従・保証文は不変)・snapshot-diff の教室ファイル fixture。文書: spec §8-1 #7/#8/#10・§8-1a・§8-2 容量・§9-2 K-8・§9-6・spec-index、runbook rollback C(古い「毎時/日次・hourly/」を是正)＋B-6(切り替え後は v1.5.662 より前へ戻さない)・company-onboarding 手順 4・monitoring、functions/.env.example、確認リスト ab-1/ab-2(開発用教室・版は据え置き)、台帳 auto-backup-per-classroom(段階 0〜2 実装済み・次は ab-1/ab-2 → staging で切り替え → 本番 → 段階 3)・backup-per-workspace(try/catch は解消・分割実行は条件つきで保留)、memory。反映は Hosting と Functions が同時でよい(クライアントは要約に layout が付くまで旧経路)。INV-08 / INV-14。(src/utils/workspaceBackupLayout.ts・functions/src/{workspaceBackupWriter,workspaceBackupLayoutConfig,index,workspaceBackupSchedule,retentionCleanup,saveFailureAlert}.ts・functions/scripts/sync-shared.mjs・src/integrations/firebase/adminFunctions.ts・src/App.tsx・docs/spec-save-restore.md・docs/spec-invariants.md・docs/runbooks/)

## v1.5.661 (2026-10-29)

- feat: **コマ表の「質問・要望」を別タブで開く**(オーナー指示 2026-10-29「AI 回答を見ながら画面操作する可能性があるので」・オーナー選択「押したら別タブ」「最初から全教室」)。押すと名前付きの空タブ(題名「質問・要望（教室名）」)を開き、同じモーダルの中身を createPortal でそのタブへ描く(確認リストの別タブと同じ方式・`detachedWindow.ts` に共通化)。入力・送信・履歴は元のタブが持つので、送る教室データは送った時点の盤面(未保存込み)・「画面を撮る」は盤面を写す・基本データ等へ画面を移っても別タブは消えない(全画面を `renderScreen` 経由にし、確認リストの直後の同じ位置に置く)。もう一度押すとタブを増やさずそのタブへ移る。閉じる/× で閉じ、元のタブの再読み込みで別タブも閉じ、**教室切替・ログアウトで閉じる(書きかけを切り替え先へ持ち越さない・INV-08)**。送信中に閉じたら結果は出さない(openId)。ポップアップを止められたときだけ従来の盤面モーダル＋「別のタブで開けなかった」一言。日程表タブの「質問・要望」は従来どおり。開閉は `useDeveloperReportWindow.ts` に切り出し jsdom で固定(壊すと落ちることを 4 通り確認)。確認リスト rp-4(開発用教室・版は据え置き)。regression-reviewer の指摘(止めるものなし)のうち次を同じ版で反映: 教室・ユーザーを切り替えた直後の描画からもう前の回を描かない(閉じる effect を待たない・L-1)、もう一度押したときは同じ名前の window.open でタブを前に出す(focus() だけでは前に出ないブラウザ向け・L-3)、送信の組み立てで例外が出ても「送信中」で固まらない(L-5)、spec に開発者の「ログアウト」(開発者画面へ戻るだけ)では閉じないことを明記(L-2)、使い方の説明 docs/user-manual.md §10 に別タブを追記して sync-shared(AI 回答の根拠・L-4。functions/src/generated/userManual.ts が変わるので main マージで Deploy Cloud Functions が発火する)。(src/components/developer-report/{detachedWindow,developerReportWindow,useDeveloperReportWindow}.ts・DeveloperReportModal.tsx・verificationChecklistWindow.ts・src/App.tsx・src/App.css・src/utils/developerReport.ts・docs/spec-developer-report.md §B・docs/user-manual.md・functions/src/generated/userManual.ts)

## v1.5.660 (2026-10-28)

- docs: 自動バックアップの教室別化の論点 Q1〜Q9 を**すべて推奨案でオーナー確定**(2026-10-28「全部推奨案で確定して台帳に書いて」): 全体 1 本は残さない・Storage も gzip・日次も教室別・Drive は教室ごと(25 教室超で保持を再判断)・復元画面は変えない・間引きは時点単位・Issue #77 の分割実行は後回し・控えは教室別で残しローカル同期では書かない・期限は 2 社目受け入れ前に段階 2 まで。計画書 §4 を確定表に、台帳 auto-backup-per-classroom の次の一手を「§10 を書いて段階 0 から」に更新。(docs/plan-2026-10-28-per-classroom-auto-backup-handoff.md・src/utils/developmentStatusLedger.ts・.claude/memory)

## v1.5.659 (2026-10-28)

- docs: **15 分毎の自動バックアップの教室別化の着手計画書** docs/plan-2026-10-28-per-classroom-auto-backup-handoff.md を新設(オーナー指示 2026-10-28「自動バックアップの教室別化はすぐに次セッションで着手できるようにして」・spec-curator)。本番の実測(main は 4 教室・1 本 31.7MB・gzip 3.0MB・15min に 170 本 5.38GB・生成 1 教室 1.5〜2 秒)、最初に詰まるのは生成(540 秒/2GiB)でなく復元用 callable(512MiB)が 1 本を丸ごと読む側(日大前校サイズで 1 社 8〜10 教室から室長の自教室復元が壊れる見込み)、現状の仕組みの事実(生成・保持・Drive・incident・復元の入口 4 系統・1 本の形に依存する箇所の grep)、設計案 A〜D(推奨 A=教室ごと 1 本 gzip＋時点ごとの index・要約に教室一覧は載せない=INV-08・目次は最後に公開=INV-14)、変えないもの BK-1〜BK-9、論点 Q1〜Q9(推奨つき・オーナー確定待ち)、段階 0〜3、AC-B1〜B21、教室数 4/5/10/20/30 の試算、確認リスト案 ab-1〜ab-4、確定後に spec §10 へ書く骨子。台帳に auto-backup-per-classroom(未着手・計画あり)を追加し、backup-per-workspace(Issue #77)は教室別化に吸収して保留へ。(docs/・src/utils/developmentStatusLedger.ts・.claude/memory)

## v1.5.658 (2026-10-28)

- docs: 週単位の分割保存の進行中テーマを「段階 B まで全教室に展開済み・段階 C/D は保留」に書き換え(オーナー確定 2026-10-28「その方針で台帳を書き換えて」)。段階 C(端末も変わった部品だけ送る差分送信)は速さだけの改善で正しさ・容量・教室数に関係しないため、室長から保存の遅さや回線の弱い場所での失敗の不満が出たら着手。段階 D(過去週のアーカイブ・第 2 段)は来年の講習期に保存時間・起動時間を実測してから判断。spec §9-7-1 の段階表・引き継ぎ・memory も同じ方針に。(src/utils/developmentStatusLedger.ts・docs/spec-save-restore.md・docs/plan-2026-10-27-weekly-split-snapshot-handoff.md)

## v1.5.657 (2026-10-28)

- docs: 全教室展開(v1.5.656)後の日大前校の確認結果(オーナー依頼「日大前が保存したら確認して」)。2026-10-28 05:02 UTC(14:02 JST)の保存で分割形式へ移行(版 11790・48 部品 49 書き込みを 1 トランザクション・読み戻し検証 1.1 秒・最大文書 core 73KB＝使用率 7.0%、移行前 95.0%)。以後 07:53 UTC までの 23 回の保存もすべて verified で変わった部品だけ(1〜10 件)。旧形式の書き込み 0・失敗通知 0・容量注意 0。15 分毎バックアップ(31.7MB)は日大前校を含み missingClassroomIds 無し。直前ロールバックは組み立てた教室データ全体(998KB・K-7)、版履歴は展開後 24 本。緑が丘校・テスト教室は展開後まだ保存なし。台帳・memory を更新。

## v1.5.656 (2026-10-28)

- feat: **週単位の分割保存を全教室へ展開**(オーナー指示 2026-10-28「staging は確認しなくていいので、問題なければ本番環境へ全教室展開して」。spec §9-15 Q4 の staging・日大前校だけの段は省略)。サーバー述語の基本スコープ `WEEKLY_SPLIT_SNAPSHOT_BASE_SCOPE` とクライアントの `featureRolloutRegistry.weeklySplitSnapshotStorage` を `all-classrooms` へ(教室指定は空のまま・会社既定 'off' で新しく移る教室を止められる・既に分割形式の教室は一方通行)。各教室は**次の保存**で分割形式へ移る(全部品を書く・約 50 文書・1 トランザクション)。展開前の本番: 日大前校 95.0%(直近の保存は v1.5.654 の画面)・緑が丘校 75.5%(直近は前夜の v1.5.649 の画面=開いたままなら次の保存は CLIENT_TOO_OLD で再読み込み案内)・テスト教室 98.8%。開発用教室の確認リストでは検証できない(本番教室の切り替え)ため項目は足さず、最初の保存後に saveAttempts・15 分毎バックアップ・掃除ログで Claude が確認する。台帳・spec §9-7-1/§9-15/§9-17・runbook rollback・引き継ぎ・memory を更新。(functions/src/snapshotStorageFormat.ts・src/utils/featureRollout.ts・developmentStatusLedger.ts)

## v1.5.655 (2026-10-28)

- docs: 分割保存 段階 B(v1.5.654)の本番反映後の確認結果を反映。開発用教室は 03:26 UTC の保存で分割形式へ移行(版 822・48 部品 49 書き込み・最大文書 60KB＝使用率 5.8%・移行前 93%)、続く保存は変わった部品だけ(版 823 は board＋週 1・版 824 は core だけ・再利用 46〜47)、QR 提出は版 823 のまま core 部品(core~-~v823~q…)を書いた(K-9)。関数ログにエラー無し・組み立て失敗の通知無し。確認リスト sp-2 / sp-3 はオーナー OK(受付 20261028-032942134-2f5ab955)で外した(第86版・版は据え置き)。台帳 classroom-snapshot-capacity の次の一手を staging(本番サイズ)→ 日大前校 へ更新。(src/utils/verificationChecklist.ts・developmentStatusLedger.ts・.claude/memory)

## v1.5.654 (2026-10-28)

- fix: 上の regression-reviewer(2026-10-28・高 0・中 2・低 7)の指摘を同日修正。中-1 部品文書 ID の書き手を saveId の SHA-256 先頭 12 文字(保存)／`q`＋36 進ミリ秒 8 文字＋乱数 3 文字(QR)にして一意に(saveId は時刻始まりで先頭 12 文字が同じ時間帯で一致し、同じ秒の QR 2 件も同じ ID になって「部品は不変」が崩れていた)・QR の部品は create。中-2 読み戻しの直前に QR マージが割り込んだとき(saveId 据え置き・compositeHash だけ変わる)は core 以外の書いた部品が参照されていれば成功と扱い、目次の巻き戻しは saveId と compositeHash が一致するときだけ(純関数 shouldRollbackManifestAfterReadbackFailure・巻き戻すと確定済みの保存と QR の反映を両方消していた)。低-1 STALE・空データを saveAttempts に終端 status(stale / empty-management-data)で記録(started のまま残さない)。低-2 QR 枝の解凍失敗を decode-failed で通知。低-5 SHA-256 の実装を 1 つに・CLIENT_TOO_OLD の版を定数から。低-7 掃除の印付けにも時間予算。掃除の参照集合 resolveReferencedSnapshotPartDocIds と select 項目を純関数＋テストに(項目漏れで全教室スキップにならないことを固定)。spec §9-17 に追記。(functions/src/snapshotPartsWriter.ts・index.ts・snapshotPartsWriter.test.ts・src/utils/inv14-snapshot-all-or-nothing.matrix.test.ts・docs/spec-save-restore.md)
- feat: **週単位の分割保存 段階 B(サーバーが分割して書く版・まずは開発用教室＋staging)**(docs/spec-save-restore.md §9・§9-17 実装メモ・引き継ぎ docs/plan-2026-10-27-weekly-split-snapshot-handoff.md §0-2・INV-14)。段階 A(v1.5.651)の確認リスト sp-1 はオーナー確認 OK(2026-10-28)。(1) フラグ `weeklySplitSnapshotStorage` のサーバー述語(functions/src/snapshotStorageFormat.ts・基本スコープ staging-environment＝登録済みの検証用教室＋staging／教室指定 WEEKLY_SPLIT_SNAPSHOT_CLASSROOM_ALLOWLIST〔今は空〕／会社既定)で書く形式を決める。分割形式の教室はフラグ OFF でも旧形式へ戻さない(一方通行)。古い画面(v1.5.651 より前・版なし)からの分割形式の保存は `CLIENT_TOO_OLD` で拒否(メール client-too-old)。(2) 保存(saveClassroomSnapshotAsParts): 教室データ全体を受け、共有純関数で core/board/週に分けて SHA-256・gzip level 9 → **1 トランザクション**(目次を読む → 目次の saveId が同じ再送は何も書かない → 版数照合 → 目次の managementCount で空データ拒否 → 同じハッシュの部品は再利用・変わった部品だけ新 ID で書く → 上限 400 件・8MiB・1 文書 1MiB を超えたら分けずに拒否 → 目次 set)→ 読み戻し検証(目次の saveId/version/全体ハッシュ＋書いた部品すべて)→ 失敗なら**目次を直前の内容へ戻す**(目次の saveId がこの saveId のときだけ)→ verified → 操作ログ・台帳・痕跡 → 容量通知(85% の capacity-warning は書いた最大文書・50% の split-capacity-notice は第 2 段の合図・1 日 1 通)。saveAttempts に storageFormat / hashScheme / compositeHash / sendMode / 件数とサイズ(§9-10)。旧形式の教室の最初の保存で全部品を書いて移行(直前ロールバックに移行前の全体が残る)。(3) QR 提出のマージは分割形式なら core 部品だけ照合→差し替え(版数・savedAt・saveId 据え置き＝K-9・core が欠ける/合わなければマージせず通知)。(4) 旧版の部品の掃除 pruneSnapshotParts を cleanupOldSaveAttempts に同乗(独立予算 60 秒・印から 3 日・削除直前に目次を読み直す・SNAPSHOT_PART_GC_DRY_RUN=1 で空実行・旧形式の文書の教室は参照なし扱い)。(5) 段階 A の暫定ガード(parts-format-write-unsupported・QR 取り込み拒否)を撤去。(6) クライアント: 開発者の読み込みで組み立てられない教室だけ一覧から外して案内(regression-reviewer M-2・loadFailedClassrooms)。室長は従来どおり読み込み全体を失敗。(7) 判定は純関数 functions/src/snapshotPartsWriter.ts(19 件)・snapshotStorageFormat.test.ts(10 件)、INV-14 マトリクスに書き手の行 6 件、台帳 INV-14 の担保状況・runbooks/rollback.md A/B の下限(v1.5.651 より前へ戻さない)・spec §8-1 #17。確認リスト sp-2(保存・再読み込み)・sp-3(QR 提出)(第85版・版は据え置き)。反映順は Functions → Hosting(ルール無変更)。INV-14 / INV-02 / INV-03 / INV-07 / INV-08。(functions/src/snapshotStorageFormat.ts・snapshotPartsWriter.ts・index.ts・saveFailureAlert.ts・retentionCleanup.ts、src/utils/featureRollout.ts・developmentStatusLedger.ts・verificationChecklist.ts・inv14-snapshot-all-or-nothing.matrix.test.ts、src/integrations/firebase/workspaceStore.ts・snapshotPartsClientRead.ts、src/types/appState.ts、src/App.tsx)

## v1.5.653 (2026-10-27)

- test: regression-reviewer(2026-10-27)の指摘に対応。講師だけの保留も Q31 で休日設定・生徒を空にする・丸ごと振替を止める現行仕様をテストで固定(中-2)。Q40-2/tp-51・休日解除がメモの席に置く件は仕様決定待ちとして it.todo を追加(中-1)。CHANGELOG の確認リスト ID 取り違え(tp-66 → hd-1)を修正(低-1)。
- feat/fix: 講師ごと保留(Q41・緑)の机で、講師と生徒を別々に採用できるようにした(オーナー確定 2026-10-27「そもそも講師と生徒部分はリンクさせないでそれぞれ採用できないか」→ 選択肢から「講師も別に選ぶ」)。生徒の席の 4 択(テンプレ授業を採用/手入力データを採用/削除/移動)は講師に触れず、緑の下の行の講師名を押して「テンプレの講師を採用/手入力の講師を採用」を選ぶ(選ぶまでは講師だけの緑で残り、保留一覧にも「講師 ○○」で出る。Q41-7 の自動合流も講師は戻さない)。手入力の講師が同じコマの別の机に居るときは確認の前に理由を出して止める。確認リスト tp-64 のメモ「2行目の生徒Aを採用しても一行目が消えない」の真因＝「手入力データを採用」が手置き講師を一緒に戻そうとして講師の重複検査で止まり、確認の後に何もしていなかった(11/2 5限 6机目・手置き講師が新テンプレで同じコマの机 4 にも入っていた)。純関数 `computePendingTeacherChoice`・`withTemplatePendingTeacherChoice`・`isTemplatePendingTeacherOnly`。INV-02/INV-13 の改定(2026-10-27 オーナー承認)を台帳と spec-template-behavior Q26-11・Q41-5/-6/-7/-9 に反映。INV-02 / INV-13 / INV-01。(src/components/schedule-board/templatePendingResolution.ts・templateDiffApply.ts・templatePendingList.ts・ScheduleBoardScreen.tsx・BoardGrid.tsx・inv02-manual-teacher-pending.matrix.test.ts・docs/spec-invariants.md・docs/spec-template-behavior.md)
- fix: 丸ごと振替した日のテンプレで同じコマ内の科目だけを変えると、移した先の日のその生徒が消えた(新しい科目の振替が別の講師の机へ入り、元の日の「休)」も付かなかった)のを修正(確認リスト tp-51 要改善・受付 20261027-144006023-5e34fa4b)。Q40-2 が新しい科目の置き場と「休)」の付け先をテンプレの机番号で探していたが、丸ごと振替の対応は盤面の机番号で決まり、手置き講師・Q41-13 のずらし・D&D・講師机の置き直しでずれる。古い科目が居た机・席(`collectReplacedTransferSeats`)を先に使う。あわせて、Q40-1 が振替を消しても振替元の日の生徒×科目の抑止キーが残り、科目を往復・外した生徒を戻す保存で授業が置かれず未消化にもならず消えていたのを修正(`collectOrphanedMakeupSuppressionKeys`)。残課題: 生徒を足すだけの保存(tp-48 の形)は、盤面の机がずれていると今もテンプレの机番号の机へ入る(仕様判断待ち)。修正前に壊れたデータは自動では直らない。INV-02 / INV-06 / INV-12。(src/components/schedule-board/templateTransferFollow.ts・ScheduleBoardScreen.tsx・inv06-template-transfer-follow.matrix.test.ts・inv06-template-save-sequences.matrix.test.ts・docs/spec-template-behavior.md §H Q40)
- fix: 丸ごと振替で、移した先の日の席に入れていたメモも消さず、空き席 → 同じコマの別の机 → 同じ番号の机の下の行(保留・緑)に残すようにした(オーナー指示 確認リスト tp-62 メモ「メモも消えないようにして」・受付 20261027-144006023-5e34fa4b)。振替先の机を `disposeDayDeskEntries({ clearMemoSlots: true })` に通していたのが原因。授業が先に空き席を取り、メモは残った席へ。空席判定にメモも含め、移ってきたメモの席に体験やメモを重ねない。下段は既存の保留(Q24 の `lower.memoSlots`)と同じ扱い。確認画面「残す: n件(メモ:○○…)」・上の帯「振替先のメモ n件を残す」・保留一覧に「メモ:○○」。在庫は動かない。確認リスト tp-65。INV-02 / INV-13 / INV-06。(src/components/schedule-board/wholeDayTransferDisplaced.ts・templatePendingDesks.ts・templatePendingList.ts・boardResultMessages.ts・ScheduleBoardScreen.tsx・inv13-whole-day-transfer-displaced.matrix.test.ts)
- fix: 休日(休日設定・定休日)のコマへ、生徒の移動(メニュー・長押しD&D)・入れ替え・未消化振替/講習の配置で生徒を置けてしまい、再マージで黙って消えていた(移動元に「移)」だけ・講習は台帳 −1 だけが残る)のを入口で止めた(「休日のコマには生徒を置けません。」・休日から営業日へ出すだけの移動は可・オーナー指示 確認リスト tp-63 メモ・受付 20261027-144006023-5e34fa4b)。判定は `closedDayPlacementGuard.ts` に一元化。講師・日程表別タブ・自動割振・空欄メニューは既に止めていた(変更なし)。確認リスト hd-1。INV-02 / INV-06。(src/components/schedule-board/closedDayPlacementGuard.ts・ScheduleBoardScreen.tsx・inv02-manual-edit-persistence.matrix.test.ts・docs/spec-invariants.md)
- fix: 操作痕跡の盤面差分の要約で、机 1 台が長い操作(丸ごと振替など)が 2000 字で机の途中から「…」で切れていたのを、文字数の予算(`OPERATION_TRACE_DIFF_CHAR_BUDGET`＝上限 −200)に収まる机だけを並べ、残りを「他N件」に回すようにした(確認リスト sc-2 を Claude が記録で確認したところ、10/28→10/29 の丸ごと振替が 16 台目の途中で切れていた・受付 20261027-144006023-5e34fa4b)。(src/utils/operationTrace.ts)

## v1.5.652 (2026-10-27)

- fix: テンプレの通常授業を「編集」で振替にしたコマを削除・格納・休み・別の週へ移動すると、読み込み直しで元の通常授業が盤面に戻って二重になっていた(修正前からの穴・v1.5.650 の調査で判明・本番の実害 0 件を日大前/緑が丘の盤面と 9 月以降の操作ログで確認)。編集で振替にした時点で元の授業の抑止キーを積む(純関数 `applyStudentEdit`・同日移動で積み済みなら積まない)。科目も変えたときは未消化を「その時コマ表に入っていた科目」で数える(オーナー確定)ため、元の科目の振替もその日・その時限で抑止する(休日設定で 1 コマが 2 件にならない)。増コマへ変えたときも同じく積む(通常 → 増コマの直接編集も同じ穴だった)。元の科目・日付・時限と自分で積んだ分を控え `editedFromRegular` に残し、動かさず元の場所のまま「→ 通常」へ編集し直したときだけ自分で積んだ分を外す(振替 ⇄ 増コマや別の日へ動かした後では外さない・元の科目の振替の抑止は科目も戻したときだけ外す)。テンプレ差分反映の Q36 が写しを外すとき、編集で積んだ抑止キーは巻き込まない(`collectEditedFromRegularOccurrenceKeys`)。regression-reviewer の指摘 3 件(中-1〜中-3)と、科目を変えたまま通常へ戻すと生徒が消える誤減をあわせて修正。既存データは書き換えない・テンプレの時限/曜日を変えた保存での挙動は通常授業と同じで対象外(オーナー確定)。INV-02 マトリクス 14 行・INV-06 マトリクス 1 行(mutation で落ちることを確認)。確認リスト ed-2。INV-02・INV-06。(src/components/schedule-board/ScheduleBoardScreen.tsx・types.ts・inv02-manual-edit-persistence.matrix.test.ts・inv06-makeup-absence-stock.matrix.test.ts・docs/spec-invariants.md・docs/spec-makeup-stock.md §3)

## v1.5.651 (2026-10-27)

- feat: **週単位の分割保存 段階 0・A(両形式を読める版・まだ書く形式は旧形式のまま)**(docs/spec-save-restore.md §9・引き継ぎ docs/plan-2026-10-27-weekly-split-snapshot-handoff.md・INV-14)。(1) 共有純関数 `src/utils/classroomSnapshotParts.ts`(分割 core/board/週/ui・組み立て・週キー〔最小 dateKey・重複は ~2〕・部品/全体ハッシュの入力・目次の検査・読み手の共通手順〔欠けたら目次を 1 回読み直し、それでも欠ければ例外〕・送る部品/掃除の判定)を sync-shared で functions へ複製(パリティテスト・ブラウザ/Node の SHA-256 一致・分割→組み立ての同一性 AC-1〜3 を 46 週の合成データでも固定)。(2) サーバー: 唯一の読み手 `readClassroomSnapshotPayload`(旧形式は従来どおり・目次は snapshotParts を getAll で組み立て)で旧 `readStoredSnapshotPayload` の 9 箇所(空データ上書き拒否・読み戻し・直前ロールバック・版履歴・バックアップ・在籍数台帳・QR マージ・保護者ページ 2)を置き換え。組み立てられない教室は**空にせず例外**(INV-14): 自動バックアップはその教室を除いて `missingClassroomIds` に残し、復元前の安全スナップショットは失敗、直前ロールバック/版履歴は書かずに通知、在籍数台帳は記録しない。版履歴は分割形式でも組み立てた教室データ全体を単一文書で書く(K-7)。通知の種類 `snapshot-assembly-failed`。段階 A の暫定ガード: 分割形式の教室への保存(`parts-format-write-unsupported`)と QR 取り込みは断る(段階 B で書き手に置き換える)。(3) クライアント: `readFirebaseSnapshotPayload` の先頭で目次を判定し、DecompressionStream＋crypto.subtle で照合して組み立てる(`snapshotPartsClientRead.ts`)。欠ければ教室名つきの「読み込めませんでした…」で読み込み全体を失敗にし、盤面を出さない(＝保存も止まる)。(4) ルール `snapshotParts`(教室メンバー read・write は全面禁止)＋ルールテスト 7 件(要 `npm run test:rules`)。(5) INV-14 マトリクス `inv14-snapshot-all-or-nothing.matrix.test.ts`(列 5 × 読み手アダプタ 2 ＋ 行 8 の配線)新設・台帳の担保状況を ○ に。確認リスト sp-1。反映順は Functions → ルール → Hosting(safe-release)。(functions/src/index.ts・snapshotPartsReader.ts・saveFailureAlert.ts・generated/classroomSnapshotParts.ts、src/integrations/firebase/workspaceStore.ts・snapshotPartsClientRead.ts、firebase/firestore.rules)
- fix: 上の regression-reviewer(2026-10-27・高 0・中 4・低 9)の指摘を同日修正。M-1 復元前の安全スナップショットの組み立て失敗を握らず、復元用ダウンロード(downloadServerAutoBackup)を failed-precondition で止める(欠けた一式を「安全な控え」にしない)。M-3 自動バックアップ JSON に除いた教室 `missingClassroomIds` を載せ、教室画面の JSON 読込は純関数 `resolveWorkspaceBackupImportTarget` で「開いている教室が JSON に無ければ先頭の別教室へ落とさず止める」(INV-08・src/utils/workspaceBackupImport.ts・App.tsx)。L-1 目次の ui を JSON 往復で正規化(NaN→null・旧形式と同じ)。L-2 段階 A ガードの拒否を saveAttempts(write-failed / cloud-function-rejected)とメールに残す(K-5)。L-3 目次の文書 ID を文字種で検査(`/` 入りは invalid-manifest)。L-4 読み直した目次が同じ(compositeHash 同一)なら部品を取り直さず元の例外。L-6 バックアップの組み立てを教室ごとに逐次(メモリ)。L-7 組み立て失敗を callable 境界で原因文つきの HttpsError に包む(INTERNAL にしない)。L-8/L-9 仕様書の「未実装」表記とテスト名。M-2(開発者は 1 教室の失敗で全教室が開けない→教室単位の loadFailed)・L-5(トリガの二重組み立て)は段階 B の前提として引き継ぎ計画へ。

## v1.5.650 (2026-10-27)

- fix: 生徒メニュー「編集」で授業区分を振替へ変えたコマは未消化振替を消化しないようにした(オーナー確定 2026-10-27・案1)。編集は振替元を付けないため「振替元の無い振替＝未消化を 1 コマ使った」と数えられ、後の休みで未消化へ入った 1 件を黙って相殺していた(日大前校 室長報告「休みにしても未消化に入らない」・6/8・6/10 に科目を入れ替えるため編集で振替にした 2 件が真因。日大前はこの 2 件だけ・緑が丘 0 件)。振替以外 → 振替 のときだけ専用の印 `editedToMakeup` を付け、振替元が無いあいだは消化に数えない(`isStockNeutralEditedMakeup`)。全コマ削除系では返さない(回数 −1＝元の通常授業と同じ)・休日設定では返す(時限なし)・単発削除と全コマ削除は通常授業と同じく振替の抑止を積む(後の休日設定で湧かない＝Issue #58 と同型)。手打ちの印 `manualAdded` は流用しない(regression-reviewer の指摘: 警告・格納不可・時限つき返却の誤増まで持ち込むため)。画面の見え方は変わらない。既存データは書き換えない(今後の編集だけ)。編集の確定を純関数 `applyStudentEditDraft` に切り出し、INV-06 マトリクス 11 行で固定(判定を外す mutation で落ちることを確認)。確認リスト ed-1。INV-06。(src/components/schedule-board/ScheduleBoardScreen.tsx・makeupStock.ts・types.ts・inv06-makeup-absence-stock.matrix.test.ts・docs/spec-makeup-stock.md §3・docs/spec-invariants.md INV-06)

## v1.5.649 (2026-10-27)

- docs: 週単位の分割保存の次セッション向け引き継ぎ `docs/plan-2026-10-27-weekly-split-snapshot-handoff.md`(読む順・確定した設計の要点と根拠・段階 0〜D の作業分解・巻き戻し禁止の注意・数値メモ・関連する未完了)。開発ダッシュボードの台帳 classroom-snapshot-capacity と spec-index・memory も同じ所在へ更新。

## v1.5.648 (2026-10-27)

- feat: **保存できなかった内容の控えと「開発者へ送る」**(オーナー決定 2026-10-27・案 A)。クラウドへの保存が失敗したら(自動保存の失敗も)、その時点の教室データと前回保存以降の操作痕跡を上書きされない控えとして端末(IndexedDB `komahyou-unsent-cloud-saves`・教室ごとに 1 件)に残す。失敗したその場(この画面・この教室で初回だけ)は従来の案内に「開発者へ送りますか？」を添えて聞き、控えが残ったまま次に教室を開いたときも聞く(キャンセルで次回また・14 日で終わり)。送信は「質問・要望」と同じ経路(submitDeveloperReport・開発者へメール・一言の先頭 `[保存できなかった内容]`・保護者QRトークンは外す)。同じ画面で次の保存が成功したら控えを消し、送れたら消す。★控えは盤面へ書き戻さない(v1.5.405 の撤去を守る・テストで固定)。日大前校 10/26 は失敗時のバックアップ JSON が室長の PC に残っておらず、原因と保存漏れの確認ができなかったため。確認リスト sc-3。INV-02(書き戻し禁止を維持)・INV-08(送り先は控えの教室)。(src/utils/unsentCloudSave.ts・src/App.tsx)
- fix: 上の regression-reviewer(2026-10-27)の指摘を同日修正。高: 確認リスト sc-3 の文言の内輪語(盤面)で既存テストが赤 → 「コマ表」へ。中: ダイアログの出し分けを純関数 `resolveSaveFailureDialog` に切り出し、容量超過の自動保存の失敗でも「閉じず、再読み込みもしない」を残す(「ダウンロード済み」だけ外す)・一時的な失敗(回線切れ)は同じ教室で 3 回続いたときだけ聞く・隠れたタブでは聞かない(戻るまで自動保存を止めない)。版数衝突は控えない(JSON 書き出しと再読み込みの案内が別にある)。低: 確認文に教室名・送信は保存の通信が終わってから・本文は純関数 `buildUnsentCloudSaveReportBody`(try の中)・読んだ控えの形を検査・読んで消すは 1 トランザクション・送信失敗の文言を事実どおりに。

## v1.5.647 (2026-10-27)

- fix: 操作痕跡の要約の上限を 400 → 2000 字、盤面差分で並べる机の上限を 6 → 20 台に広げた(オーナー判断 2026-10-27・案 B)。日大前校の保存失敗(10/26)で消えた作業を保存に相乗りした痕跡から読み戻したとき、机を何台も動かした操作が 400 字で切れて一部が読めなかったため。サーバー側 DEVELOPER_REPORT_TRACE_SUMMARY_LIMIT も同じ値へ(突合テストあり)。文書 1 件の合計予算(20 万字)は据え置き。端末の localStorage には合計文字数の予算(80 万字)を設け、超えたら古い方から書かない。確認リスト sc-2。(src/utils/operationTrace.ts・functions/src/developerReport.ts)
- docs: 週単位の分割保存(教室データ 1MiB 上限の恒久対策)の仕様 docs/spec-save-restore.md §9 を起こした(保存形式・差分保存・1 トランザクションの版数照合・組み立て関数・移行段階 A〜D・ルール・掃除・受け入れ条件 AC-1〜28)。未決 Q1〜Q6 はオーナー回答で確定(2026-10-27・全て推奨案: 3 部品に分ける/古い画面の保存は断る/旧版は 3 日/日大前校を先に/INV-14 を追加/2 回に分けて出す)。保証台帳に INV-14「教室データの全か無か」(準観察)を追加。

## v1.5.646 (2026-10-27)

- fix: **日大前校の保存が通らない障害のつなぎ**。教室データ(8.3MB)を gzip+base64 で 1 文書に入れていて、Firestore の 1 文書上限(1,048,576 バイト)の 27 バイト手前まで来ていた。10/26 17:58〜21:15 と 10/27 14:46〜 の保存は全部 Firestore に拒否されていた(保存記録は started のまま・画面は「接続を確認して」・開発者へのメール無し)。(1) 教室スナップショットの圧縮を level 9 に(実データで 1,048,236 → 992,112 文字・余裕約 56KB・読む側は無変更)。(2) 本体の書き込みを try で包み、容量超過は saveAttempts に status=too-large・利用者へは resource-exhausted＋マーカー `SNAPSHOT_TOO_LARGE`(通信失敗の自動再試行に乗せない)・それ以外の書き込み失敗は status=write-failed で元の例外を投げ直す。どちらも開発者へメール(種類 snapshot-too-large / write-failed)。(3) 保存記録に文書サイズの見積もり documentByteLength と使用率 capacityRatio を残し、85% 以上で容量注意メール(capacity-warning・失敗の通知と別の間引きで 1 日 1 通)。(4) 画面は容量超過のとき「上限に達したため保存できませんでした。開発者へ自動で連絡済み。閉じず、再読み込みもしない」の専用の案内。見積もりだけで書き込みを止めることはしない(Firestore の拒否を正とする)。恒久対策は週単位の分割保存(開発ダッシュボード classroom-snapshot-capacity)。確認リスト sc-1。(functions/src/snapshotCapacity.ts・saveFailureAlert.ts・index.ts、src/utils/saveProgressMessages.ts、src/App.tsx)
- fix: 上の regression-reviewer(2026-10-27)の指摘を同日修正。M-1/M-2 書き込み拒否の分類を純関数 `classifySnapshotWriteFailure` に切り出し、英文の文言が変わっても「引数エラー＋見積もりが上限超え」なら容量超過として扱う(拒否の後にだけ使う)。L-1 自動再試行の判定 `isTransientFirebaseSyncError` を App.tsx から utils へ移し、容量超過のマーカーを含む文は再試行しないことをテストで固定。L-2 失敗の記録の書き込みが落ちても利用者へ返すエラーを差し替えない。L-3 容量注意メールは操作ログ・台帳・痕跡の後へ。L-5 QR 提出のスナップショット取り込みの失敗を黙って捨てずログに残す。INV 該当なし(保存基盤の容量障害・INV-02 の前提に近い)。

## v1.5.645 (2026-10-26)

- docs: Claude のメモリ(69 ファイル)をユーザーフォルダからリポジトリの `.claude/memory/` へ移設し、CLAUDE.md から索引を読み込むようにした(どの端末・クラウドのセッションでも同じ記憶を使えるように)。公開リポジトリのため生徒・講師の実名とオーナーのメールアドレス・UID は生徒ID/「生徒A」「講師A」「オーナー」へ伏せ字化。新しい記憶もこちらへ書く規則を CLAUDE.md に明記。アプリ本体は無変更。

## v1.5.644 (2026-10-26)

- feat(INV-13): **保留(2 行・緑)の机の週をまたいだ一覧(決定記録 48 §3・§H Q42-6・templateDiffApply の教室だけ)**。盤面上部の「保留 n」バッジを押せるボタンにし、押すと保留の机の一覧(日付(曜)・時限・n机目・由来〔テンプレ保存／丸ごと振替／振替先が満席／休日解除／時限変更の追従〕・下の行と上の行の生徒・理由文・「このコマへ」)を開く。保存後に誰がどこの保留に残ったかを週を送らずに追えるように(棚卸しの共通の弱点への手当て)。行はバッジの件数と同じ規則(孤児キー・机の無いキー・反映日より前は出さない)で日付 → 時限 → 机の順。「このコマへ」はその週へ移って机を選びスクロールするだけで、週データ・保留マップは書かない(読むだけ・片づけは既存の保留の机メニュー)。フラグ OFF の教室は従来どおり押せない表示。新規 `templatePendingList.ts`(権威関数 buildTemplatePendingList)＋`templatePendingList.test.ts`・`templatePendingBoard.wiring.test.ts` に describe「保留の机の週をまたいだ一覧」4 行。確認リスト第78版 v1.5.644(tp-64・テスト教室にも出す)。計画 docs/plan-2026-10-25-conflict-placement.md は完了。(BoardToolbar.tsx・ScheduleBoardScreen.tsx・App.css)

## v1.5.643 (2026-10-26)

- feat(INV-02/INV-06/INV-12): **時限変更の追従(決定記録 46・§H Q40-9・templateDiffApply の教室だけ)**。テンプレで時限を変えたら、丸ごと振替で移送済みの振替(振替先)と元の日の「休)」(移動元記録)も新しい時限へ動かす。対象は同じ授業(生徒×科目×振替元の日付×時限が一致・丸ごと振替の 1 対 1 が残っている)だけで、時限の増減が 1 対 1 のとき。置き先は新しい時限のテンプレの机 → 別の机(講師あり→なし) → 満席なら同じ机番号の下段(保留・緑・決定記録 48)。もとの表示の時限も新しい時限に。振替先が反映日より前・出欠記録あり・室長が手で動かした後・保留の机・新しい時限に同じ生徒・時限の増減が曖昧、は動かさない。在庫中立(台帳・希望回数・抑止キーは触らない)。確認の画面に件数と名前つきの理由。入口に保存前のテンプレの行(`previousRegularLessons`)を渡し、盤面の保存が必ず渡すことを配線テストで固定。マトリクス `inv06-template-transfer-follow` describe「Q40-9」4 行・`inv06-template-save-sequences` の tp-51 の 1 手目を改定(全順序ペアに保存前のテンプレを渡す)・新規 `templateSlotChangeFollow.wiring.test.ts`。確認リスト第77版 v1.5.643(tp-51 書き換え)。進行中テーマ台帳: 残りは保留の帯の週をまたいだ一覧だけ。(templateTransferFollow.ts planSlotChangeTransferFollow・ScheduleBoardScreen.tsx・templateDiffApply.ts)
- fix(INV-02/INV-12/INV-03/INV-13): regression-reviewer(2026-10-26)の指摘を同日修正。**M-1** 振替を元の日へ戻して別の日の同じ時限へ 1 コマ D&D した振替を、丸ごと振替と取り違えて動かしていた → 振替元・振替先がどちらも丸ごと振替の日のときだけ動かす。**L-1** 新しい時限の保留の下段に同じ生徒が居ても上段へ置いていた → 下段も見る共通の判定に(Q40-2 の duplicate も同じに)。**L-2** 動かした生徒を「置かず振替を優先」にも数えていた。**L-3** 時限の入れ替わりの判定を年度で絞る。**L-4** 移動元記録の移し先が無いとき消えていた → 別の机も探し、無ければ旧時限に残す。マトリクスに describe「Q40-9 × 監査の兄弟」12 行(修正なしで 3 行が落ちることを確認)。往復(5限 → 3限 → 5限)で戻らない形(M-2)はオーナー決定「往復でも戻す」(2026-10-26・決定記録 50)で修正: きっかけを Q40-3 の精算済みから「丸ごと振替した日ごとの時限の 1 対 1 の入れ替わり」に変え、新しい時限の机はテンプレの管理セル→振替の今の机番号の順で決める。マトリクス describe「Q40-9 往復」2 行・全順序ペアに操作「A を 3限 → 5限 へ戻す」を追加(100 通り)。
- fix(INV-02/INV-12): 時限変更の追従の再監査(2026-10-26・2 回目)の指摘を修正。**M-A** 別の丸ごと振替の日へ 1 コマ D&D した振替を動かしていた → 丸ごと振替が作る移動元記録に印(`StudentStatusEntry.wholeDayTransfer`・任意項目)を付け、印か(旧データは)振替の授業 ID `daymove_<振替元の日>_` で丸ごと振替の組を確かめる。**L-B** その日のテンプレが新しい時限にその生徒を持たないときは動かさない。**L-C** 休日の振替元の往復でテンプレの机番号を抑止前の開けた形から引く(`closedTransferSourceRawDesks`)。**L-D** 移動元記録を旧時限に残すときも行き先の時限を直す(往復で戻る)。**L-A** 往復の 2 回目で「置かず振替を優先」が負にならない。**L-E** 記録の生徒は盤面の `buildStudentEntryFromStatus` で作る。マトリクス describe「Q40-9 再監査の兄弟」10 行(修正なしで 5 行が落ちる)・配線テストに渡し忘れの字面検査。

## v1.5.642 (2026-10-25)

- docs: 休日解除で下段(保留)へ戻した通常授業は手入力の印つきなので、上段に戻ったあと削除しても希望回数 −1 を積まない(席へ直接戻った場合は −1)、という会計の差をオーナーが「このまま受け入れる」と了承(2026-10-25)。仕様 §H Q42-3 の「オーナー確認事項」を了承済みに書き換え、決定記録 49 を追加。コードはコメントのみ(挙動は v1.5.641 と同じ)。(docs/spec-template-behavior.md・ScheduleBoardScreen.tsx)

## v1.5.641 (2026-10-25)

- feat(INV-02/INV-06/INV-13): **(b)-2 休日解除で戻す席に別の生徒が居るときは、その机の下段(保留・緑)へ戻す**(決定記録 48・templateDiffApply の教室だけ)。従来は戻さず記録が席の生徒の下に隠れていた。在庫の巻き戻し・別日のコマの削除は席へ戻したときと同じ。下段へ戻した通常授業の抑止キーは外さない(外すと再マージがテンプレの授業を別の机へ置き 2 か所になる＝INV-12)。同じ机の下段が 2 席とも埋まっていれば従来どおり戻さない(別の机へ勝手に逃がさない)。確認「席に別の生徒が居るため保留(下段)に戻す n人」・帯「保留(下段)に n件」。マトリクス `inv06-holiday-record-retention` (f-2)〜(f-4)。(ScheduleBoardScreen.tsx computeHolidayReleaseRestoration・boardResultMessages.ts)
- fix(INV-12/INV-02/INV-06): regression-reviewer(2026-10-25 夜)の指摘を同日修正。**H-1** 休日解除で下段へ戻した通常授業が次のテンプレ保存で黙って消えていた → 下段へ戻す授業に手入力の印(manualAdded)を付ける(抑止キーを残して手で足し直した通常授業と同じ形。削除時の −1 は手動追加と同じく積まない＝オーナー確認事項)。**H-2** 丸ごと振替で移送と同じ生徒の増コマ・手動追加が上段に 2 件になっていた → 同じ生徒が上段に居れば残さず・ずらさず下段へ(Q40-2 の duplicate の兄弟)。**M-2** 満席で下段へ置いた振替が足す→外すで孤児として残っていた → Q40-1 の走査に下段を含め、下段が空になれば保留ごと消す。**M-1** 講師の居ない机に残す授業は確認文に「(講師なし)」。**M-3** 下段へ置く手順を `placeIntoPendingLower`(templatePendingDesks.ts)の 1 か所に統一。テスト: `inv06-template-transfer-follow` describe「Q42 × テンプレ再保存」3 行・`inv13-whole-day-transfer-displaced` INV-12 の行＋講師なしの開示・弱い assert の実質化。
- docs: 仕様 `docs/spec-template-behavior.md` §H **Q42「押し出された授業は保留(下段・緑)で残す」**を正本化(Q40-2 の満席・L-5 を閉じた注記・決定記録 48 の実装状況)、`docs/spec-invariants.md` INV-02/INV-13 に注記、INV-06 は「唯一の例外」の範囲を満席抜きに改定(決定記録 48 がオーナー決定・マトリクスの追加と L-5 許容の撤回)。確認リスト第76版 v1.5.641(tp-49 を「満席なら下段へ」に書き換え・tp-62 丸ごと振替の押し出し・tp-63 休日解除の席ふさがり・テスト教室にも出す)。進行中テーマ台帳: **(b)-3 時限変更の追従(決定記録 46)と保留の帯の週をまたいだ一覧は未着手**。(verificationChecklist.ts・developmentStatusLedger.ts・plan-2026-10-25-conflict-placement.md)
- feat(INV-02/INV-06/INV-13): **押し出された授業を保留(下段・緑)で残す (a)**(決定記録 48・引き継ぎ正本 docs/plan-2026-10-25-conflict-placement.md・templateDiffApply の教室だけ)。丸ごと振替の振替先に室長が置いていた体験・増コマ・手動追加の通常は消さず、元の机の空き席に残す → 同じコマの別の机の空き席へずらす(講師あり→なし・机番号順) → 無ければ同じ机番号の机の下段へ(2 席埋まれば次の机)。テンプレ由来の通常は従来どおり消して −1、振替・講習は従来どおり未消化へ。保留に `origin`(種別＋理由文)を足し、ツールチップ・確認ダイアログ(「残す: n件(名前・別の机へ・保留に)」)・結果の帯に出す(色は既存の保留と同じ緑)。上段の席が空けば Q28 で自動で 1 行に戻る(決定 A)。フラグ OFF(本番 3 教室)は従来どおり。新規 `wholeDayTransferDisplaced.ts`・マトリクス `inv13-whole-day-transfer-displaced.matrix.test.ts`(種別・置き先 3 通り・在庫中立・再マージの不動点・Q28・PDF 除外・文言)。(ScheduleBoardScreen.tsx computeWholeDayTransfer・templatePendingDesks.ts・BoardGrid.tsx・boardResultMessages.ts)
- feat(INV-06): **(b)-1 Q40-2 の満席は未消化へ逃がさず、振替先の同じ机番号の机の下段(保留)へ振替として置く**(決定記録 48)。旧「満席なら台帳に origin 1 件＝INV-06 の唯一の例外」は 'duplicate' / 'no-target-cell' だけに縮み、既知の限界 L-5(台帳に積んでも残数が増えない消失)は閉じた。下段の振替は在庫の消化に数えるので在庫中立。確認の画面に「満席の n 名は同じ机の保留〔下段〕へ」と名前つきの理由 'transfer-pending'、保留 n机にも数える。再保存で保留の `origin` を落とさない修正。`templateTransferFollow.ts` に共通手順 `placeIntoPendingLower`。マトリクス `inv06-template-transfer-follow`(満席 2 行を下段の期待に改定・M-2/M-A は duplicate の形で台帳を作る)・`inv06-template-save-sequences`(L-5 の許容を違反 0 に戻す)・`templateTransferFollow.test.ts`。(templateDiffApply.ts・ScheduleBoardScreen.tsx computeTemplateDiffApplyForBoard)

## v1.5.640 (2026-10-25)

- docs: **押し出された授業を保留(下段・緑)で残す**方針の引き継ぎ文書 `docs/plan-2026-10-25-conflict-placement.md`(オーナー決定 2026-10-25・実装は次セッション)。当初の「矛盾配置＝机を増やして黄色」は「優先順位は 2 行表示 > 矛盾配置」の指摘で取り下げ、既存の保留に相乗りする形で確定(決定記録 46 改定・47 注記・48 追加)。対象は (a) 丸ごと振替の振替先に室長が置いていた体験・増コマ・手動追加 → (b) Q40-2 の満席・休日解除の席ふさがり・時限変更の追従の満席。上段が空いたら Q28 で自動で 1 行に戻す。進行中テーマ台帳を更新。(docs/spec-template-behavior.md・developmentStatusLedger.ts)

## v1.5.639 (2026-10-25)

- fix(INV-02/INV-06): **丸ごと振替した元の日を休日設定すると、テンプレで足した生徒が振替先へ置かれず未消化へ逃げる／科目を変えると生徒が移した先から消える**(テスト教室の要改善 tp-48・tp-49・tp-51・受付 20261022-094354322-14472254 / 20261023-142500887-cb435534・報告時点の教室データで真因を特定・オーナー承認 2026-10-25)。休日のコマはテンプレ机を空とみなす(Q21-6)ため Q40-2 が起動していなかった。`buildTemplateDiffTemplateCells` が日単位抑止のある休日だけ forceOpenDates で開けた形のテンプレ机(`closedTransferSourceDesks`)を添え、差分反映が手順 0 と同じく「置かなかった生徒」に拾う(休日のコマ自体には置かない・抑止キーを積む)。精算済み判定はその日の「テンプレ行×休日」の自動発生 origin をテンプレの授業数ぶん説明から引く(埋めるべき不足そのもの)。休日の日の −1 は積まない。旧「振替元が休日なら未消化」は撤回(spec Q40-2・決定記録 45・INV-02/INV-06 注記)。マトリクス `inv06-template-transfer-follow` に空席・満席・科目変更(tp-51 の形)・普通の休日の回帰防止の 4 行。確認リスト第75版 v1.5.639(tp-48/49/51 を書き換え)。決定記録 46(時限変更の追従・B 案)・47(矛盾配置)はオーナー決定の記録のみ(未実装・別テーマ)。(templateDiffApply.ts・ScheduleBoardScreen.tsx・verificationChecklist.ts・developmentStatusLedger.ts)

## v1.5.638 (2026-10-25)

- style: 画面全体の 3 行以上の長文を 1〜2 行に(オーナー指示「ほかにも三行以上の長文になるところを確認して」→ 提案どおり)。上の帯: 自動割振・休日/休校の解除・丸ごと振替の結果を件数だけの 1 行(boardResultMessages.ts)、保留の採用/削除の結果・保留で止めた理由・下段の移動・テンプレ重複・退塾の片づけ・別の端末で更新・バックアップ読み込みも短く。確認ダイアログ: 全コマ削除・丸ごと振替(消える件数と講師の人数は残す・INV-06 の期待文字列のみ差し替え/薄化なし)・休日設定/解除・授業削除・下段削除・出席不可コマへの配置・バックアップ復元・初期取り込み・保存失敗/別の端末で更新(手順の箇条書き → 2 行)を 1〜2 行に。モーダル: 並べ替え・PDF出力・講師の入れ替え・保護者連絡・自動割振ルールの説明を 1 行、退塾(summary)・自教室復元(keyWarning)は 1 行＋「詳細」。安全の警告(元に戻せません・消えます)と取り違え防止の規模の行は畳まずに残す。計算・保存の挙動は変えない(文言のみ)。確認リスト第74版 tx-1(開発用教室だけ・版 v1.5.635 据え置き)。

## v1.5.637 (2026-10-24)

- style: テンプレの流れの文章を 1 行に(オーナー指示「モーダルやナビバーの文章が長すぎる。ユーザーはほとんど見ない。1 行くらいに大事なことだけ」)。保存の確認の画面は「M/D 以降に反映します(置き換え n机・保留 n机)。」＋過去の週の警告だけにし、範囲・内訳・生徒ごとの理由・テンプレの変更点は畳んだ「詳細」へ(中身は従来と同じ)。保存後の上の帯も 1 行(内訳の文は操作の記録へ)、編集開始・保留の席の案内・採用の確認・旧方式の上書き確認も 1 行に。計算・保存の挙動は変えない(文言のみ)。確認リスト第73版 tp-61 を足し、結果待ち tp-48〜tp-60 の「確認の画面に…」を「詳細に…」へ言い換え(版 v1.5.635 据え置き)。(templateDiffApply.ts の buildTemplateDiffConfirmHeadline / buildTemplateDiffConfirmDetail / buildTemplateDiffSavedHeadline・ScheduleBoardScreen.tsx・verificationChecklist.ts)

## v1.5.636 (2026-10-24)

- style: 保護者ページ(/p/)で今月を見ているとき、押せない「次の月」ボタンを灰色で残さず出さないように(見出しの位置は見えない枠で保つ・先月を見ているときは今月へ戻るために出す)。確認リスト v1.5.635 の q-1 のメモ(受付 20261024-062027562-37618588)。確認リストには載せない(オーナー指示)。(ParentPortalPage.tsx・parentPortal.wiring.test.ts・spec-parent-portal.md §0-5)
- chore: 確認リスト第72版。同じ受付で OK の qa-ai-5〜qa-ai-7・tb-1・q-1〜q-7・tp-15 を外し、その他欄「質問への AI 自動回答(20 問)は確認リストからの確認は不要」で qa-q01〜qa-q23 も外した(23 問は questionAiEvalCases.ts が正本・評価ワークフローだけで見る。確認リストとの文面一致テストを、評価の 23 問の形の検査と「確認リストに載せない」検査に置き換え)。残りはテスト教室の結果待ち tp-48〜tp-60 の 7 件。版は v1.5.635 据え置き(外しただけ・上げるとテスト教室の書きかけの下書きが消える)。進行中テーマ台帳の保護者QR・AI 即時回答をオーナー判断待ちへ。(verificationChecklist.ts・developmentStatusLedger.ts)

## v1.5.635 (2026-10-23)

- feat: 保護者用QRの当日の行は押せるままにし、押すと「当日の欠席連絡は教室にお電話いただきますようお願いします。」だけを大きな文字で出す案内モーダルに変更（オーナー指示 2026-10-23「タップできなくなるのではなくて、モーダルで案内をシンプルに大きく出す」）。送信用の確認モーダルは開かず、サーバー判定(当日 409)は据え置き。仕様 §0-7 更新・確認リスト第71版 q-7 書き換え（`parentPortalPageModel.ts`・`ParentPortalPage.tsx`）

## v1.5.634 (2026-10-23)

- feat: 保護者用QRの休み連絡に締切を導入（オーナー指示 2026-10-23「前日の夜0時00分までしかできないようにして」）。共有判定 `isParentLessonAbsenceReportable` を `dateKey > today`（JST・明日以降だけ）に改定し、当日の行は押せない。ページ上部の注記に「お休みのご連絡は、授業の前日の夜0時00分まで受け付けます。」「当日の欠席連絡は教室にお電話いただきますようお願いします。」を追加。サーバーは `dateKey ≤ today` の POST を日程計算せず 409（締切超過＋電話案内の文言 `PARENT_ABSENCE_ERROR_DEADLINE_PASSED`）。旧「当日のご連絡です…」のモーダル注意は廃止。仕様 `docs/spec-parent-portal.md` §0-7、確認リスト第70版 q-7（`parentSchedule.ts`・`functions/src/parentPortal.ts`・`parentPortalPageModel.ts`・各テスト）

## v1.5.633 (2026-10-23)

- docs: 確認リスト第69版（オーナー指示「マージしてテスト教室の確認リストを最新にして」）。テスト教室の結果（受付 20261022-094354322-14472254）で OK の tp-50・tp-56 を外し、テスト担当の形（手置き講師＋未消化講習の机にテンプレが講師だけを置く → 手置き講師が残り、テンプレの講師は空き机へずらして緑・保留ではない・空き机が無いとき）を tp-60 として足した。tp-57(3)・tp-59(4) の文を Q41-13 に合わせた。要改善の tp-48・tp-49・tp-51 は調査待ちで残し、進行中テーマ台帳に記載（`verificationChecklist.ts`・`developmentStatusLedger.ts`）。

## v1.5.632 (2026-10-23)

- docs: v1.5.631 の push が CI の INV改定ガード（matrix テスト変更には `docs/spec-invariants.md` の同時更新が必須）で赤になったため、INV-02 に注記（表示用の印 `templateTeacherShift`・保証文の改定なし・行の追加のみ）を足した。lint / unit / build とデプロイは v1.5.631 で緑。

## v1.5.631 (2026-10-23)

- feat: **ずらして置いたテンプレの講師を緑で見分ける（オーナー指示 2026-10-22「詰めた講師は緑色で分かるように。保留ではない」）**。Q41-13 で同じコマの空き机へずらして置いた講師の机に印 `templateTeacherShift`（講師名＋元の机番号・`types.ts`）を付け、盤面の講師欄を保留と同じ緑＋左の緑線にし、ツールチップに「テンプレでは机 n の講師ですが…ずらして置きました（保留ではありません）」を出す（`BoardGrid.tsx`・`App.css`・`isShiftedTemplateTeacherDesk`＝`utils/deskTeacherLabel.ts`）。保留ではないので操作の制限は無い。印はその机の講師と一致し非 manual のときだけ有効で、講師が替わると差分反映が外す。盤面 PDF は `stripTemplatePendingLowerForPdf` が緑を外す。確認リスト第68版（tp-59・v1.5.631）。テスト: マトリクスに印の付与・再保存での消去・再マージの不動点、描画と PDF 除外の配線。

## v1.5.630 (2026-10-23)

- feat(INV-02/INV-01): **手入力講師の机はテンプレで上書きしない（オーナー指示 2026-10-22「手入力講師がいる場合、テンプレで上書きされずに、手入力されたそのコマの空き講師枠に詰めてずらす」・試行）**。テンプレ保存の差分反映で、テンプレの講師だけ（生徒なし）の机と同じ番号に手置き講師（保留中は下段の手置き講師）が居て別の講師なら、手置き講師と手で置いた生徒（振替・講習など）を 1 行のまま残し、テンプレの講師を同じコマの先頭の空き机へずらす（前回ずらした先を優先・同じ講師が既に居れば置かない・空き机が無ければそのコマに置かない）。確認の画面に件数「ずらす机: n机」と講師名・置き先つきの理由を出す。Q41-12 (1) の暫定（テンプレの講師に替える）を置き換え。テンプレが別の講師＋生徒を置く形は従来どおり（§H Q41-13・権威関数 `planManualTeacherDeskShifts`・`templateDiffApply.ts`）。マトリクス `inv02-manual-teacher-pending.matrix.test.ts` の講師だけのテンプレ机の行の期待を改定し（台帳 INV-02 に同日記載）、置き先 3 通り・再保存の不変・再マージ 2 回の不動点を固定。確認リスト第67版（tp-59 を書き換え・v1.5.630）。開発用教室・テスト教室のみ（フラグ `templateDiffApply`）。

## v1.5.629 (2026-10-22)

- fix: **質問への AI 自動回答をシンプルに**(確認リスト v1.5.625 の結果・受付 20261022-154814822-97abc250 qa-ai-1 / qa-ai-4 メモ「回答できているときは開発者から別途回答すると答えさせないで」「『開発者にも届いています』が 2 回繰り返されている」)。画面側の添え書きを「（この回答は開発者にも届いています）」の 1 回だけにし(旧「…訂正や補足があるときは、開発者より別途回答いたします。」を外す)、AI の指示に「答えられたときは回答だけで完結させ、聞かれていない点に別途回答と書き足さない(決まり 12)」「『開発者にも届いています』の添え書きを書かない(決まり 13)」を足し、書いてしまった分は `stripQuestionAiRedundantNotes` が文単位で落とす(テスト 2 件・spec §G-7) (functions/src/questionAiAnswer.ts / src/utils/developerReport.ts)
- feat: **AI の自動回答を「これまでの質問と回答」に残す**(同 qa-ai-1 メモ「AI 回答を開発者回答が来なくても見返したい」)。AI の結果が出た直後に室長側の `reportAnswers/{reportId}` へ `aiAnswer` / `aiAnsweredAt` を部分更新(`buildReportAnswerAiUpdate`・回答待ちの文書を作った報告だけ・回答/既読/未読バッジには触らない)。履歴は状態「自動回答あり」で黄色の枠に回答を出し、「開発者より別途回答いたします。」は出さない。開発者が回答すると下に「開発者からの回答（訂正・補足）」が並ぶ(`planReportAnswerWrite` は AI 回答を据え置く)。テスト: サーバー 2 件・クライアント 1 件(状態・読み取り・配線)・spec §G-5 (functions/src/reportAnswers.ts / functions/src/index.ts / src/utils/reportAnswers.ts / src/components/developer-report/DeveloperReportModal.tsx / src/App.css)
- fix: **開発者への通知メールを「見るべきものだけ」に**(同 qa-ai-3 メモ「多くのことが書かれすぎていてわかりにくい」)。本文を 教室／種類・報告元／時刻・版・報告者 の 3 行 → 内容 → 添付 → (質問)AI の自動回答 → 「■ 次にすること」1 行 → 受付番号＋Firestore パス 1 行 に整理。操作痕跡は**不具合の報告だけ**(60 件 → 20 件)、Firestore コンソール URL・gsutil コマンド・「■ 進め方」の長文・保存状態の行(不具合以外)を外した。純関数 `buildDeveloperReportMailNextStepLines` を追加・メールのテストを新しい形へ書き換え・spec §E (functions/src/developerReport.ts)
- fix: **コマ表の講師欄に「講師未割当」の文字を出さない**(同 その他欄「以前消すようにしたはず。確認して」)。テンプレで講師を決めていない行の机はデータ上「講師未割当」を持つ(再マージが机を確保するための埋め草・initial backup 以来・inv12 マトリクスの期待値)。データは変えず**表示だけ**空白に: 共有画面(BoardShareScreen)が以前から持っていた 2 語(講師未割当・講師未設定)の判定を純関数 `formatDeskTeacherLabel`(src/utils/deskTeacherLabel.ts)へ一本化し、コマ表の講師欄(BoardGrid)・右の詳細(DetailPanel)・日程表タブの机一覧(scheduleHtml)にも当てた。講師が居る机かの判定(ドラッグ可否)・机の同一性の照合は元の文字のまま。テスト 3 件(値・配線) (src/utils/deskTeacherLabel.ts / BoardGrid.tsx / DetailPanel.tsx / BoardShareScreen.tsx / scheduleHtml.ts)
- chore: 確認リストを第66版 `v1.5.629` へ(第65版 v1.5.627 は別セッションの tp-59 文言修正・v1.5.628 は INV-02 の台帳注記のみ)。第64版の結果(受付 20261022-125601189-6663f16f / 20261022-154814822-97abc250)で OK の c-7・rp-1〜rp-3・sv-1(開発者側の Storage `classroom-save-history` 2 本・Firestore `operationTraces` 2 本・2 本目の entries に 1 回目の保存成功と 2 回目の操作、を読み取りで確認済み)・sv-2・bs-1・sr-1〜sr-3・qa-ai-1〜qa-ai-4 を外し、上の 4 件の確認 qa-ai-5〜qa-ai-7・tb-1 を足した (src/utils/verificationChecklist.ts)

## v1.5.628 (2026-10-22)

- docs: v1.5.627 の push が CI の INV改定ガード（matrix テスト変更には `docs/spec-invariants.md` の同時更新が必須）で赤になったため、INV-02 に監査注記（保証文の改定なし・行の追加のみ・v1.5.627 の理由の文言）を足した。lint / unit / build とデプロイは v1.5.627 で緑。

## v1.5.627 (2026-10-22)

- fix: テンプレ保存の確認の画面で、講師だけのテンプレ机（Q41-12 (1)）に手置き講師＋手で置いた振替・講習がある机の理由が「手で置いた生徒が居ないため」と出ていた誤表示を、仕様 Q41-11 の文「テンプレのこの机が講師だけ（生徒なし）のため…に替わります。手で置いた ○○ は△△の担当で机に残ります」に分けた（テスト教室のテスト担当の指摘 2026-10-22・講習の手置きが認識されていないように読めた。挙動は 10-21 のオーナー確定どおり据え置き。`templateDiffApply.ts` の `TemplateDiffTeacherNote.keptStudentNames`・`ScheduleBoardScreen.tsx` の理由の変換。回帰テスト `inv02-manual-teacher-pending.matrix.test.ts`・`templateDiffApply.test.ts`）。確認リスト第65版（tp-59 の確認を書き換え・v1.5.627）。進行中テーマ台帳と §H Q41-12 に、テスト担当の異議（講師だけでも緑の 2 段に）とテンプレの机番号が盤面で詰まる性質をオーナー判断待ちとして記載。

## v1.5.626 (2026-10-22)

- feat: **即時対応の基盤(別会社 10 教室の追加に備える・オーナー採用 2026-10-22「即時対応のための案(優先順)に従いすべて採用」)**。
  案 1 **保存ごとの教室版履歴**: `classroomSnapshots` の書き込みトリガ(`mirrorLatestClassroomRollback`)で新しい版を Storage `classroom-save-history/{ws}/{教室}/v{版数 8 桁}-{保存時刻}.json.gz` へ gzip で追記(保持 90 日・`pruneClassroomSaveHistory` が独立予算 60 秒で間引き)。直前ロールバック(1 世代上書き)は先に書き、据え置き。
  案 2 **操作痕跡の保存同梱**: 保存リクエストに前回保存以降の痕跡(新しい方から 300 件)を `operationTrace` として相乗りさせ、サーバーが `classroomSnapshots/{id}/operationTraces/{saveId}` へ残す(保持 90 日・書けなくても保存は成功)。印は保存成功時だけ進める(`collectOperationTraceSinceLastSave` / `markOperationTraceSaved`)。端末内の保持を 300 → 1000 件。
  案 3 **画面エラーの自動捕捉**: `window.onerror` / `unhandledrejection` / React `AppErrorBoundary`(main.tsx)を `clientErrorCapture.ts` で捕まえ、痕跡(kind `error`・両側の種別一覧に追加)＋「質問・要望」と同じ経路で自動報告(先頭行 `[自動エラー報告]`・サーバーは `isAutoErrorReport` でメールのみ・Issue なし・回答待ち文書も作らない)。同じエラー 1 回・1 タブ 3 通まで。描画例外は室長向けの案内＋再読み込み。
  案 5 **差分ツール** `tools/snapshot-diff.mjs`: ワークスペースバックアップ／直前ロールバック／版履歴／利用者報告の gz を 2 本渡すと、名簿・講師・通常授業・講習・盤面(机単位)の差を日本語で列挙(読み取り専用・ネットワーク不使用)。
  案 6 **保存失敗の監視メール**: `saveClassroomSnapshot` の版数衝突・読み戻し失敗・破壊防止ガードで、利用者報告と同じ SMTP 設定の開発者メールを即時送信(教室ごと 1 時間 1 通・`workspaces/{ws}/saveFailureAlerts/{教室}`・失敗は保存の応答に影響させない・`functions/src/saveFailureAlert.ts`)。
  案 4 **Firestore PITR** は手順を runbook に追加し、同日オーナーが有効化(台帳の行は消した)。確認リスト第64版 rp-1〜rp-3・sv-1・sv-2(項目の版は v1.5.626・リストの版は v1.5.622 据え置き)。台帳 `rapid-response-foundation` / `backup-per-workspace`(恒久対策は Issue #77)。
  regression-reviewer(同日)の指摘を反映: M-1 保存失敗メールは 5 秒で打ち切り SMTP にも上限(保存の失敗応答を変えない)・M-2 自動報告の歯止めを sessionStorage に残す(再読み込みを跨ぐ)＋同じエラーの痕跡は 5 件まで・M-3 起票スクリプトも自動エラー報告を Issue にしない(デプロイの時間差対策)・M-4 添付はマジックバイトを検査しメールの添付名は保存名から作る・M-5 直前ロールバックを先に書き after 文書をそのまま包む・L-1 文字つきの貼り付けは文字として入れる・L-4 版履歴の名前は版数先頭・L-6 案内文の断定を避け英語の例外文を出さない・L-7 破壊防止ガードのメールは failed-precondition のときだけ
  (functions/src/index.ts / workspaceBackupSchedule.ts / retentionCleanup.ts / operationTraces.ts / saveFailureAlert.ts / developerReport.ts / reportAnswers.ts / src/utils/operationTrace.ts / clientErrorCapture.ts / src/components/common/AppErrorBoundary.tsx / src/main.tsx / src/App.tsx / adminFunctions.ts / tools/snapshot-diff.mjs / docs)
- feat: **「質問・要望」モーダルに画像を付けられる(オーナー決定 2026-10-22: 盤面＝「画面を撮る」＋「画像を選ぶ」＋貼り付け(Ctrl+V)、日程表タブ＝「画像を選ぶ」だけ、3 枚まで、メールに 1 枚目を 1MB まで添付)**。
  「画面を撮る」は html2canvas でいま見えている範囲だけを撮り(モーダルと確認リストは写さない・`screenCapture.ts`)、長辺 1600px の JPEG に縮める。日程表タブは埋め込み JS で縮小して postMessage で本体へ渡し、本体 `parseScheduleDeveloperReportMessage` が同じ規則で再検証。
  サーバーは全教室から添付を受け付け、枚数だけ教室で分ける(開発用教室の確認リスト 8 枚・それ以外 3 枚・`resolveDeveloperReportAttachmentLimit`)。`notifyDeveloperReportByMail` が 1 枚目(≤1MB)を Storage から読んで添付し、本文に「添付画像: n 枚」と置き場所を書く。spec §C 改定・説明書 §10 (DeveloperReportModal.tsx / scheduleHtml.ts / developerReport.ts 両側 / index.ts / App.css)
- chore: **15 分毎バックアップ関数を 300 秒/1GiB → 540 秒/2GiB へ増強**(別会社 10 教室の追加で合計 15 教室前後・spec-multi-tenant §7-16 の枠切れ見込みに備える)。定期掃除関数も 540 秒へ(3 つの Storage/Firestore 予算 90+60+180 秒を収める) (functions/src/index.ts / retentionCleanup.ts)
- docs: spec-developer-report §A/§C/§D-2/§D-3/§E、spec-save-restore §8-1 #14〜#16、runbooks/monitoring §3/§5〜§7(保存失敗メール・自動エラー報告・版履歴と差分ツール・PITR 有効化手順)、user-manual §10(画像の付け方・エラー時の案内)

## v1.5.625 (2026-10-22)

- fix(INV-02): **「上に詰めて並べ替え」「同席番で並べ替え」で、生徒2のセルにしか生徒がおらず生徒1が空いている机は生徒2から生徒1へ寄せ、その結果がリロード・再マージで戻らないようにした**(オーナー指示 2026-10-22・全教室・フラグなし・軽微のため staging 省略で即時マージ)。
  並べ替え自体は以前から机の中で生徒2→生徒1へ寄せていたが、テンプレの机(生徒1=A・生徒2=B)で A を盤面で削除した後は、テンプレ再マージ(`mergeManagedDeskLesson`)が「通常生徒はテンプレが配置を決める」としてテンプレ(抑止後)の席＝生徒2へ B を戻していた(寄せたのに開き直すと生徒2に戻る)。
  修正後は、テンプレの生徒1が空・テンプレの生徒2が盤面の生徒1と同じ本人・盤面の生徒2にその本人が居ない(＝寄せた後)ときだけ盤面の席を保つ。テンプレが生徒1に別の生徒を置いたら従来どおりテンプレが正、並べ替えていない盤面・テンプレ側で寄せた後の追従・削除記録・同一性の補完(6793374)は不変。
  回帰テスト: INV-02 マトリクスに 7 件(pack / seat × 再マージ 2 回の不動点・振替は残る・守り 4 件、修正前は 3 件落ちる)。確認リスト bs-1(第64版 v1.5.625) (ScheduleBoardScreen.tsx / inv02-manual-edit-persistence.matrix.test.ts / docs/spec-invariants.md / verificationChecklist.ts)

## v1.5.624 (2026-10-21)

- feat(INV-06): **丸ごと振替した日に足した生徒は、振替先の同じコマに空席があれば講師の居ない机にも置き、未消化にするのはコマが満席のときだけ**(オーナー指示 2026-10-21「講師のいない席でも割り振り、満席のみ未消化へ(理由は満席による)」・§H Q40-2 改定・旧 M-4 を撤回)。
  優先順は 同じ机番号 → 講師の居る別の机 → 講師の居ない机。講師の居ない机に置いた授業は室長が手で置いた授業と同じ扱い(講師が付くまで講師日程表に出ない)で、確認の画面の理由に「講師のいない机なので講師を付けてください」。
  既知の限界 L-5 はコマが満席のときだけに縮小(Q40-8)。確認リスト tp-49 を更新 (templateTransferFollow.ts / ScheduleBoardScreen.tsx / templateDiffApply.ts / テスト 4 本)

## v1.5.623 (2026-10-21)

- feat(INV-02/INV-13/INV-01/INV-03): **手で置いた講師の机に手で置いた生徒(振替・講習・手動追加)が居るとき、テンプレが別の講師＋生徒を同じ机に置くと、講師も緑の下の行に残す(講師の重複として表す)**
  (オーナー決定 B 2026-10-21・テスト教室 tp-56 case3/tp-57(3)・§H Q41＝Q21-9 例外 3・決定記録 #44・開発用教室のみ＝フラグ `templateDiffApply`)。手で置いた生徒は席の空きに関係なく全員下段へ(黙って別の講師の担当にしない)。
  権威関数 `resolveManualTeacherOverlap`(手置き講師＝削除記録→QR の順に除いた manual/manual-replaced/manualTeacher・テンプレに別の講師と生徒・手で置いた生徒 1 人以上)。保留の下段に `teacher`(保存前の講師フィールドの写し・
  正規化と複製と席の分割で持ち回る)。表示: 講師欄の下に緑の行(PDF はクローンから `.sa-pending-lower` を外すので出ない＝INV-13・講師日程表にも出ない)。「手入力データを採用」で机の講師を手置き講師に戻す(席ごとでも机の講師は 1 人＝暫定)・
  同じコマの別の机にその講師が居れば止める(講師の一意性)。「テンプレ授業を採用」で下段ごと消える。上段が空いて下段が机へ戻るときも手置き講師に戻る。両方の行に生徒が居る間は自動で合流しない。
  保留中の再保存は 4 分岐(同じ講師→テンプレの講師・講師なし→手置き講師・講師だけ→テンプレの講師〔暫定〕・別の講師＋生徒→維持)。講習の講師自動割当は下段の講師を「そのコマに居る」と数える。
  確認文・保存後に「重ねて保留(緑)にする机: n机」「テンプレの講師に替える机: n机」と講師の名前つきの理由(見出しを「テンプレの生徒・講師の扱いの理由」に)。
  regression-reviewer(同日)の指摘を反映: H-1 再保存で Q34-4 が効いて講師が消える(再保存も作成時と同じ権威関数・残した席の生徒も下段へ)、H-2 上段が空いて 1 行に戻るときの講師の一意性(`isTeacherElsewhereInCell`・理由 teacher-duplicate・再保存の講師なし分岐も)、
  M-1 全員採用なら置き換え側、M-2 講師を戻したかは合流結果から、M-3 Q41 の机の残した席の生徒を Q21-11 の生きている生徒に数えない、M-4 席ごとの採用で残る席の保留は講師を持たない、下段に生徒が居なければ講師も外れる。
  Q41-12 の 5 点はオーナー確認で暫定のとおり確定(2026-10-21)。**INV-02(手置き講師は置き換わらず下段に残る)・INV-13(下段の講師は盤面専用)の改定をオーナー承認で台帳本文へ反映**(docs/spec-invariants.md)。テスト: 新規 `inv02-manual-teacher-pending.matrix.test.ts`(振替／講習／手動追加 × ぶつかる／空席・既存を採用・席ごと・一意性・テンプレを採用・上段が空く・再保存 4 分岐・兄弟 5 形・往復の正規化・不動点)、
  `templateDiffApply.test.ts` 条件 5 の期待を Q41 へ。確認リスト tp-59 追加・tp-57(3) を更新 (templatePendingDesks.ts / templatePendingResolution.ts / templateDiffApply.ts / ScheduleBoardScreen.tsx / BoardGrid.tsx / verificationChecklist.ts / developmentStatusLedger.ts / docs/spec-template-behavior.md / docs/spec-invariants.md / docs/spec-developer-report.md)

- feat(INV-06/INV-05): **丸ごと振替した日に足した生徒を、振替先の同じ机に置けないときは同じコマの別の机(講師が居て保留でなく空席)へ置く**(オーナー確定 2026-10-21・既知の限界 L-5 の (a)・§H Q40-2 改定)。
  未消化に回すと、振替元の日に移送済みの振替がある生徒では未消化 origin が同じ日付へのフォールバック消化で食われて残数が増えなかった。確認の画面の理由に「同じ机が使えないので別の机」。
  残るのは「そのコマに置ける机が 1 つも無い」形だけ(Q40-8 L-5 を更新・オーナー判断待ち)。確認リスト tp-49 を書き直し (templateTransferFollow.ts / ScheduleBoardScreen.tsx / templateDiffApply.ts / テスト 3 本)
- docs(INV-02): 保証台帳の INV-02 の例外文を「振替元の日×時限が変えたコマの範囲内」→「振替元の曜日に変えたコマがある」へ改定(オーナー承認 2026-10-21・v1.5.622 のコードと一致)。注記を本文へ畳んだ (docs/spec-invariants.md)

## v1.5.622 (2026-10-21)

- fix(INV-05/INV-06/INV-12/INV-03/INV-02): **テスト教室の確認リスト v1.5.604(受付 20261020-092527755-56bbf675)の要改善 2 件を修正**(spec-template-behavior §H 決定記録 40〜43)。
  (1) tp-48: 同じ科目を同じ曜日の別の時限にも持つ生徒を、丸ごと振替した日のコマにテンプレで足すと、Q40-3 の精算済み判定(M-1「別の時限に抑止キーがあれば精算済み」)が 3限のキーで 4限の分を精算済みと誤認し、
  置かず・未消化にせず・−1 もせずに授業が消えていた(操作痕跡 2026-10-17 07:53 とスナップショットで確認)。regression-reviewer の再検査(H-A)でキー単位の判定はキー 1 本が何件分にも効く(時限変更の後に同じ科目を
  別の時限に足す等で再発)と分かったので、精算済みを**件数方式**の権威関数 `resolveWholeDayTransferSettlement`(同じ時限のキー／その日の授業を説明できる件数〔生きている通常授業・出欠/移動元の記録・
  記録と対にならない振替・在庫の origin・−1 の純減〕の余り)にし、配置計画 `planWholeDayTransferPlacements`(新パラメータ `settled`＝同じ集合・省略不可)と Q35-8 の −1 の両方が同じ集合を使う。
  数え方は監査と共通の `templateLessonAccounting.ts`。入口 `computeTemplateDiffApplyForBoard` は `scheduleCountAdjustments`(読むだけ)を必須で受け、在庫の正本を保存前の盤面・台帳で 1 回引いて渡す。
  INV-02 の例外文(範囲の粒度)は改定案として spec-invariants に注記(オーナー承認待ち)。監査で新たに見えた既知の限界 L-5(振替元の日に移送済みの振替がある生徒を置けない形で足すと、
  未消化の origin が同じ日付へのフォールバック消化で食われる)は §H Q40-8 に記し、オーナー判断(別の机へ置く／−1／在庫側の変更)待ち。
  (2) tp-51: 「時限を変える → 科目を変える」の順に保存すると、旧時限を振替元に持つ旧科目の振替が Q40-1 の範囲(曜日×時限)の外になり根拠が無いのに消えず、10/20 の無関係な保存で初めて消えていた。範囲を根拠と同じ日単位(曜日)に揃えた(`isSourceInScope`)。
  テスト: `templateTransferFollow.test.ts`(精算済み判定 4 形・置く形・日単位の範囲)・新規 `inv06-template-save-sequences.matrix.test.ts`(下記) (templateDiffApply.ts / templateTransferFollow.ts / ScheduleBoardScreen.tsx)
- feat: **テンプレ保存の確認の画面に「テンプレの生徒を置かない／動かす理由」を生徒の名前つきで出す**(同受付 tp-48「これ以外は機能していない」・tp-56 case1「通常授業はどこに消えたのか」)。Q21-11(同じコマに同じ生徒)・Q40-2(振替先へ置く／未消化と理由)・
  Q40-3(精算済み)・Q35-8(置かず −1)・Q40-1(振替を消す)の 5 系統を、保存本体と同じ試し実行の結果(`studentNotes`)から最大 12 行＋「ほか n 件」で出す。件数の行はそのまま。確認リスト tp-58 (templateDiffApply.ts `TemplateDiffStudentNote` / `buildTemplateDiffStudentNoteLines` / ScheduleBoardScreen.tsx / templatePendingDesks.wiring.test.ts)
- test: **再発防止を人手の確認リストでなく自動監査に**(オーナー指示 2026-10-21「不具合がでない、もしくは事前にテストし発見する方法を」)。①仕様の形に依らない保存則の純関数 `auditTemplateLessonAccounting`
  (`templateLessonAccountingOracle.ts`: 新テンプレの各 生徒×科目×日付 の授業が 置いた通常授業／その日を振替元とする振替／在庫の origin／−1／同じコマの別種の授業／出欠記録 のどれでも説明できなければ「無言の消失」、振替元に根拠の無い振替は「根拠の無い振替」)。
  ②シーケンス監査 `inv06-template-save-sequences.matrix.test.ts`: tp-48・tp-51 の実例(改定前の形は監査が検出することも固定)と、テンプレ操作 7 種(外す・同じ科目を別の時限にも持つ生徒を足す・時限変更・科目変更・講師変更・別の生徒を足す・何も変えない)の
  **全順序ペア 49 通り**を 1 手ずつ保存し、毎手 監査ゼロ違反・台帳へ積むのは置けなかった分だけ(INV-06)・同じコマに同じ生徒 1 か所(INV-12)・再マージの不動点(INV-03)・**同じテンプレの再保存が何も変えない**(冪等)を検査。盤面の作り方は共有フィクスチャ `templateTransferFollow.fixture.ts`。
  これらは `npm run test:unit` ＝ CI の毎 push で走る。置かない判定を足すときは監査が通る形で足す(通らなければ授業を消している)。spec-invariants INV-05/INV-06 に監査を明記
- docs: **確認リスト第63版(v1.5.622)**: テスト教室の結果で OK の tp-55 を外す。tp-48(足す生徒は同じ曜日の別の時限に同じ科目を持つ生徒で・名前つきの行)・tp-49(「振替元が休日」の手順を「休日設定で元の日を休みにしてから」に・休日のときの見え方)・
  tp-51(時限変更の後に続けて科目変更でも同じ)を書き直し、**tp-57(3) の「手で置いた講師は消えない」は仕様 Q21-9(机の講師はテンプレに揃える)と矛盾していたので仕様に合わせた**(テスト教室 tp-56 case3 の要改善は仕様どおりの挙動。臨時出勤の手置き講師を例外にするかはオーナー判断待ち・Q21-9 注記)。
  tp-58(生徒ごとの理由)を追加。テスト教室に出すのは tp-48〜51・tp-56〜58。進行中テーマ台帳(template-diff-apply / user-request-issue-75)・spec-developer-report E-2 を追随 (verificationChecklist.ts・test / developmentStatusLedger.ts / docs/spec-template-behavior.md / docs/spec-invariants.md / docs/spec-developer-report.md)

## v1.5.621 (2026-10-17)

- docs: 確認リストの文面を全項目わかりやすく言い換え(オーナー指示「確認リストの日本語が難しい」)。盤面→コマ表・四択→4つのボタン・モーダル→画面・確認文→確認の画面の文・振替元/振替先→元の日/移した先の日・上段/下段→上の行/下の行、長い1文を短く分け、外した tp-37・tp-53 への参照を削除。パネルの見出しを 前提/操作/見るところ → 準備/やること/OKの目安 に。確認項目 c-7 を追加(id・版 v1.5.604 は据え置き=下書き・結果はそのまま)。qa-q の見るところは AI 評価の 23 問と同じ文面に揃えて言い換え。内輪の言葉と消えた項目への参照を戻さないテストを追加 (src/utils/verificationChecklist.ts / VerificationChecklistPanel.tsx / functions/src/questionAiEvalCases.ts)

## v1.5.620 (2026-10-16)

- docs: 質問 AI 回答の評価 6 回目(run 38920242034・Haiku だけ・23 問)の結果を引き継ぎ資料に記録(23/23 表示・止めた 0・約 5.4 円・平均 1.9 秒。決まり文句「開発者より別途回答いたします」が出ること、Q20 の「申し訳ありませんが」が止まらず表示されることを確認。Q10 で肯定の答えに謝罪の前置きが付いた点を次回の観察点に) (docs/handoff-question-ai-answer.md)

## v1.5.619 (2026-10-16)

- feat: 質問への AI 即時回答をオーナー確定(2026-10-16 深夜)の形へ。①モデルを **Haiku**(`claude-haiku-5-5`)に確定し、開発中の二重回答(主 Sonnet・影 Haiku)を終了(評価 4・5 回目で Haiku が Sonnet とほぼ同等・費用約 1/20。`buildQuestionAiShadowFields` 削除・ダッシュボードの「比較用」表示は古い記録のため残す) ②「申し訳ありませんが」程度の謝罪は止めない(決まり 1 を「謝罪を主旨にしない」に緩め、機械検査から謝罪語を外した) ③オーナー承認なしで室長にすぐ表示(回答末尾を「この内容は開発者にも届いています。訂正や補足があるときは、開発者より別途回答いたします。」へ) ④**開発者への通知メールを AI の結果が書かれてから送り、回答文を本文に載せる**(`notifyDeveloperReportByMail` を `onDocumentWritten` に・純関数 `shouldSendDeveloperReportMailOnWrite`・`aiAnswerPending` を作成時に立て成功/失敗/例外の全経路で下ろす・件名【質問/AI回答済】・失敗時は理由と止めた元の文)。訂正回答は既存の開発者画面「質問への回答」から ⑤開発者の回答が必要なときの決まり文句を「**開発者より別途回答いたします**」に統一(`QUESTION_AI_DEVELOPER_REPLY`・クライアントの失敗時の一文・履歴の回答待ちの一文・評価の期待・確認リスト・GitHub Issue 本文) ⑥評価ワークフローは既定 1 モデル(Haiku・約 6 円)・入力 `compare` で Sonnet も流す ⑦QA の輪からオーナー承認の段を外した(runbook・ツールの指示文・§G-6)。確認リストに qa-ai-3(書き換え: すぐ表示＋メールに回答文)・qa-ai-4(訂正回答の経路)。テスト: 謝罪語を止めない／メールを送る条件／メール本文の AI の節／配線(1 回だけ呼ぶ・`aiAnswerPending` 3 経路)／評価の既定と比較 (functions/src/questionAiAnswer.ts・developerReport.ts・index.ts・questionAiEval.ts・各 test, functions/tools/question-ai-eval.mjs, .github/workflows/question-ai-eval.yml, src/utils/developerReport.ts・reportAnswers.ts・verificationChecklist.ts・developmentStatusLedger.ts, tools/developer-report-notify.mjs・question-qa-digest.mjs, docs/spec-developer-report.md §G-6/§G-7, docs/runbooks/question-qa-loop.md, docs/handoff-question-ai-answer.md §9)

## v1.5.618 (2026-10-16)

- docs: 質問 AI 回答の評価 5 回目(run 38914946917・週の印つき・2 モデル × 23 問)の結果を引き継ぎ資料に記録(Q22 は両モデルとも正解・Haiku は Q20 で謝罪語を書き機械検査で 1 件止まった・Sonnet 約 112 円／Haiku 約 5.4 円)。評価用の台帳の数字の矛盾(置き済みの振替の元コマが未消化にも残っていた)を直した(コード変更なし・テストのみ) (docs/handoff-question-ai-answer.md, functions/src/questionAiEvalCases.ts, functions/src/questionAiStudentDigest.test.ts)

## v1.5.617 (2026-10-16)

- chore(changelog): **版の表記を直した** — 下の「週の印」の変更を v1.5.617、そのテスト修正を v1.5.618、評価 5 回目の記録を v1.5.619 と記していたが、「週の印」の push は CI(テスト赤)でデプロイされず、実際の配信版は 1 つ若い(週の印＋テスト修正＝1.5.617・評価 5 回目の記録＝1.5.618)。version.json と見比べるときはこの節の版を正とする
- fix: v1.5.617 の週の印のテストで、同じ週の過ぎた日(月曜)を〔過去〕と期待していた誤りを直した(実装は〔今週〕が正しい。v1.5.617 の CI が赤になったため) (functions/src/questionAiStudentDigest.test.ts)
- fix: 質問 AI 回答の「質問に名前が出た生徒の数字」に、今日以降の予定ごとに〔今日〕〔今週〕〔来週〕〔再来週〕〔それ以降〕の印(月曜始まり)を付け、「印はそのまま使い自分で数え直さない」と添えた。評価 4 回目(run 38913782608・2 モデル × 23 問・Sonnet 約 113 円／Haiku 約 5.5 円・両方 23/23 表示)で Sonnet が Q22「来週の授業」の週を数え違えたため(Haiku は正しかった)。4 回目の結果と Sonnet/Haiku の比較を引き継ぎ資料に記録 (functions/src/questionAiStudentDigest.ts・test, docs/handoff-question-ai-answer.md)

## v1.5.616 (2026-10-16)

- feat: **質問・要望の蓄積 → フィードバック → QA の充実の輪**(オーナー指示 2026-10-16 夜)。読み取り専用ツール `tools/question-qa-digest.mjs` が、まだ整理していない質問・要望(テスト・確認リスト・整理済みを除く)を 1 本の「QA 候補パック」(整理の指示文つき・AI が答えられなかった質問を最優先・AI と開発者の回答の食い違いに印)にして `local/qa-digests/` へ出す(Git 管理外・Firestore へは書かない)。整理 → オーナー承認 → 説明書 `docs/user-manual.md` 11 章へ QA を足す(＝AI 即時回答の根拠が増える)→ 記録 `docs/qa-curation-log.md`(次回のパックから外す)→ 評価で確認、の手順を `docs/runbooks/question-qa-loop.md` に定めた。spec §G-6 の QA 公開の場を説明書 11 章と明記。室長側の「役に立った／立たなかった」は未実装でオーナー判断待ち(runbook §5 に妥協案 A〜C)。`.gitignore` に `local/` (tools/question-qa-digest.mjs・test, docs/qa-curation-log.md, docs/runbooks/question-qa-loop.md, docs/spec-developer-report.md §G-6, docs/handoff-question-ai-answer.md §8, .gitignore)

## v1.5.615 (2026-10-16)

- feat: 質問への AI 即時回答(開発用教室のみ・§G-7)に**妥協案 B「質問に名前が出た生徒の数字と日付だけを渡す」**(オーナー採用 2026-10-16 夜)。クライアントは質問のときだけ保存時と同じ権威関数 `buildStudentLessonLedger` で生徒×科目の台帳を計算して報告に同梱し(文書には保存しない)、サーバーは質問文に名前が出た生徒(最大 3 人・姓だけは 1 人のときだけ)の行を「未消化振替の残数と元コマ・今日以降の予定・休み・直近 30 日の出席・未消化講習」の数行にして AI へ渡す(`functions/src/questionAiStudentDigest.ts`)。AI は渡された数字をそのまま使い数えない。質問に出ていない生徒の名前が回答に出たら機械検査「他の生徒」で止める。決まり 5 と spec §G-4 1 を改定。教室データそのものは引き続き渡さない
- feat: **開発中は主 Sonnet と影 Haiku の両方で回答**(オーナー指示 2026-10-16 夜「回答精度と金額の評価をして」)。室長には Sonnet の回答だけ出し、Haiku の回答・失敗理由・止めた回答・トークン・費用の目安を `aiAnswerShadow*` に記録。開発ダッシュボードの質問の詳細に「主モデル(約 ○ 円)」「数字を渡した生徒」「比較用 Haiku の回答(室長には未表示)」を追加。評価ワークフロー「Question AI eval」を 2 モデル × 23 問(生徒の数字の 3 問 qa-q21〜23 を追加・架空の台帳)にし、モデルごとの表(表示／止めた／失敗／トークン／費用／1 問あたり／平均秒)と 1 問ごとの回答を並べる。単価の正本 `QUESTION_AI_MODEL_PRICES`。確認リストに qa-ai-3・qa-q21〜23 を追加(版 v1.5.604 据え置き)。進行中テーマ台帳・引き継ぎ資料 §7 を更新。本番教室の挙動は不変 (functions/src/questionAiStudentDigest.ts・test, questionAiAnswer.ts・test, questionAiEval.ts・test, questionAiEvalCases.ts, developerReport.ts・test, index.ts, functions/tools/question-ai-eval.mjs, src/App.tsx, src/utils/developerReport.ts・test, developerDashboard.ts・test, DeveloperDashboardDetail.tsx, verificationChecklist.ts・test, developmentStatusLedger.ts, docs/spec-developer-report.md §G-4/§G-7, docs/handoff-question-ai-answer.md)

## v1.5.614 (2026-10-16)

- docs: 質問 AI 回答の評価 3 回目(run 38855436254・v1.5.613・Sonnet)の結果を引き継ぎ資料に記録。表示 20 / 止めた 0 / 失敗 0・約 97 円。差し替えた Q16 は決まり文句で答え、Q20 は同情の前置き無しで通った(コード変更なし) (docs/handoff-question-ai-answer.md)

## v1.5.613 (2026-10-16)

- fix: 質問 AI 回答の評価 2 回目(Sonnet・説明書拡充後・run 38855010263: 表示 19 / 止めた 1 / 失敗 0・入力 284,370 トークン・約 97 円)の結果を反映。①Q20 が「ご不便な状況とのことですが」で機械検査(謝罪)に止まった → システム指示 1 を「『ご不便』『ご迷惑』『ご面倒』はどんな形でも書かない・同情の前置きも付けない」に強めた。②Q16「名簿を Excel に書き出せますか」は説明書 9-3 に答えがあり正しく案内された(無い機能の試験にならない)→ 質問を「生徒のテストの点数や成績を記録する機能はありますか？」へ差し替え(評価の正本・確認リスト qa-q16・qa-ai-2)。引き継ぎ資料に 2 回目の結果を記録 (functions/src/questionAiAnswer.ts・test・questionAiEvalCases.ts, src/utils/verificationChecklist.ts, docs/handoff-question-ai-answer.md)

## v1.5.612 (2026-10-16)

- feat: 質問への AI 即時回答(開発用教室のみ・§G-7)を**オーナー指示 2026-10-16 夜の 3 点**で改定。①回答は「AI 自身が利用者にとっての説明書」という立場で書き、「マニュアルでは〜」「マニュアルに記載が無い」のような他責の言い回しを禁止(システム指示に明記・決まり文句を「この点は開発者が確認してから回答します。」へ・機械検査 `findQuestionAiAnswerViolation` に種類「他責の言い回し」を追加)。評価 1 回目の反省も反映(「ご不便」「ご迷惑」は形によらず止める／無いボタン名を「」で作らない／推測の手順＋「確認します」を書かない／決まり文句を「」で囲まない／答えがあるときは言い切る)。②モデルを Haiku 最新から **Sonnet 最新 `claude-sonnet-5-5`** へ戻す(max_tokens 8000・試算 1 問約 5 円・評価ワークフローの単価も Sonnet へ)。③使い方の説明 `docs/user-manual.md` を骨子(約 3,400 字・〔未執筆〕4 か所)から**本文(全 12 章・約 1.3 万字)へ拡充**(各 spec から起こし、画面の言葉だけで書き、内部名・文書名・試験中の機能は載せない。`functions/src/generated/userManual.ts` を再生成)。確認リストに qa-ai-2 を追加・qa-q16 の期待文言を更新(版 v1.5.604 据え置き)。進行中テーマ台帳・引き継ぎ資料を更新。本番教室の挙動は不変 (functions/src/questionAiAnswer.ts・test・questionAiEval.ts・test・questionAiEvalCases.ts, docs/user-manual.md, docs/spec-developer-report.md §G-7, docs/handoff-question-ai-answer.md, src/utils/verificationChecklist.ts・developmentStatusLedger.ts)

## v1.5.611 (2026-10-16)

- docs: 質問への AI 即時回答の引き継ぎ資料 `docs/handoff-question-ai-answer.md` を追加。v1.5.607〜610 の到達点、オーナーが決めたこと、評価 1 回目の結果、次にやることをまとめた(別セッションへ引き継ぐため・コード変更なし)

## v1.5.610 (2026-10-16)

- feat: 質問 AI 回答の**評価ワークフロー**を追加(オーナー指示 2026-10-16「テスト質問とテスト回答はあなたの方で行って結果を見せて」)。Actions「Question AI eval」(手動実行)が確認用の 20 問を本番と同じ `generateQuestionAiAnswer`(同じ指示文・Haiku・機械検査)へ 1 問ずつ流し、回答・止めた回答・トークン・費用の目安を Job summary と成果物に出す。Firestore・教室データには触れない(AI を呼ぶだけ・secret `ANTHROPIC_API_KEY` を共用)。20 問の正本を `functions/src/questionAiEvalCases.ts` に置き、確認リスト qa-q01〜q20 と文面が一致することをテストで固定 (functions/src/questionAiEval.ts・questionAiEvalCases.ts・test, functions/tools/question-ai-eval.mjs, .github/workflows/question-ai-eval.yml)

## v1.5.609 (2026-10-16)

- feat: 質問への AI 即時回答(開発用教室のみ)に**回答の決まり**を追加(オーナー指定 2026-10-16)。①謝らない ②不具合・バグを認めない/推測しない(「動作については開発者が確認してから回答します。」)③金額・料金・契約は数字を含め答えない ④他の教室・校舎の情報を一切出さない。システム指示に「必ず守ること」として書き、旧文面「不具合の可能性があればその旨を添える」(②と矛盾)を削除。指示だけに頼らず回答文を機械検査(`findQuestionAiAnswerViolation`: 謝罪語・不具合を認める言い回し・金額/無料/有料/月額・同じ運営会社の他教室名)し、反したら室長には見せず「自動回答を作れませんでした」(＝開発者が回答)に倒して元の文を `aiAnswerBlocked` に残す。開発ダッシュボードで質問を開くと AI の回答・失敗理由・止めた回答を全文で読めるように。質問文の「#テスト」は AI に渡さない。確認リストに新規利用者向けの質問 20 問 qa-q01〜qa-q20 を追加(章を一巡＋マニュアルに無い機能・料金・他校舎・バグの指摘・強い口調で決まりを試す・版 v1.5.604 据え置き)。本番教室の挙動は不変 (functions/src/questionAiAnswer.ts・test・index.ts, src/utils/developerDashboard.ts・DeveloperDashboardDetail.tsx・App.css, src/utils/verificationChecklist.ts・test, developmentStatusLedger.ts, docs/spec-developer-report.md §G-7)

## v1.5.608 (2026-10-16)

- refactor: 質問への AI 即時回答のモデルを Sonnet 最新から **Haiku 最新 `claude-haiku-5-5`** へ(オーナー確定 2026-10-16)。全教室展開(15 教室見込み・気軽な質問も来る想定)で月 3,000 円以下に収めるため。試算は 1 問 ≒ 入力 6 千トークン(マニュアル骨子 約 3,400 字＋指示＋操作履歴)で Sonnet 5.5 約 4 円 → Haiku 5.5 約 0.2 円(月 500 問で約 100 円)。思考込みの出力上限 max_tokens を 8000 → 4000 に。アプリ側の回数上限は設けない(オーナー判断・歯止めは Anthropic コンソールの月の上限額)。全教室への展開は開発用教室で qa-ai-1 を確認してから(進行中テーマ台帳に記載)。本番教室の挙動はまだ不変 (functions/src/questionAiAnswer.ts・test, docs/spec-developer-report.md §G-7, src/utils/developmentStatusLedger.ts)

## v1.5.607 (2026-10-16)

- refactor: 質問への AI 即時回答(開発用教室のみ・spec-developer-report §G-7)の呼び出し先を **Vertex AI から Claude API 直(API キー)へ戻した**(オーナー指示 2026-10-16「支払い窓口が増えてもよいので確実に動く案に」)。Vertex 経由は新規プロジェクトの Claude 割り当てが 0 のままで、開発用教室の質問 2 件(2026-09-14・09-28)とも 429「Vertex AI の割り当て上限」で一度も回答できていなかった。キーは functions runtime env `ANTHROPIC_API_KEY`。CI はリポジトリ secret **`ANTHROPIC_API_KEY`**(`PROD_FUNCTIONS_ENV` とは別・貼り直し不要)を `.env.komahyouapp-prod` へ 1 行追記してデプロイする。キー未設定なら AI を呼ばず理由を記録するだけ(報告本体は成功・室長の画面は「自動回答を作れませんでした」のまま)。モデルは Sonnet 最新 `claude-sonnet-5-5` へ。失敗理由の文面を Claude API 向け(API キー・クレジット残高)に。`@anthropic-ai/vertex-sdk` を削除。本番教室の挙動は不変(AI は呼ばない)。確認リスト qa-ai-1 を追加(版 v1.5.604 据え置き)・進行中テーマ台帳を更新 (functions/src/questionAiAnswer.ts・index.ts・package.json・.github/workflows/deploy-functions.yml・src/utils/featureRollout.ts・developmentStatusLedger.ts・verificationChecklist.ts・docs/spec-developer-report.md §G-7)

## v1.5.606 (2026-10-16)

- fix: **`*.test.tsx` が CI で一度も走っていなかったのを直した**。`vitest.config.ts` の `test.include` に `src/**/*.test.tsx` を足し、PDF 出力の処理中オーバーレイの回帰防止 `BusyOverlay.test.tsx`(2026-09-12 追加)を `npm run test:unit`／CI で実行するようにした。走らせたところ、テンプレ保存前レポートの配線テストが 1 件落ちた。1c975ad で文言が `resolveTemplateOverwriteReportLabels(...).busyMessage` へ移ったのに追随していなかったためで、挙動の回帰ではない(finally で消す配線は健在)。現行の配線に合わせ、上書き/差分反映の両方の文言を固定した。古い前提を書いたコメント 2 か所も直した (vitest.config.ts / src/components/common/BusyOverlay.test.tsx / SearchableSelect.test.ts / parentPortalPageModel.ts)

## v1.5.605 (2026-10-16)

- feat: **生徒・講師を選ぶプルダウンに虫眼鏡(🔍)の名前絞り込み**(オーナー指示「手動での講師追加・生徒追加のメニューに検索虫眼鏡ボタン。複数生徒から選ぶ画面はすべて検索つきに」)。共通部品 `SearchableSelect`(ネイティブ select はそのまま・🔍 を押したときだけ検索欄)と純粋関数 `resolveSearchableSelectView`(全角半角・ひらがなカタカナ・空白を同一視／選択中が隠れたら先頭の一致を選び直す＝見えない人を確定しない／一致 0 件は選択中を残す／「生徒なし」等は常に残す)を追加。対象: 盤面の講師設定・生徒追加・テンプレの生徒追加/編集・集団授業の担当講師/中3追加(この 2 つは選んだ瞬間に反映するので自動選択しない)・初期設定の未消化振替/講習の生徒・自動割振ルールのペア制約(保存済み行は自動選択しない)と「個人」の生徒一覧(絞り込み＋選択中 N 名)。未消化講習/振替の生徒一覧は既に検索つきなので対象外。確認リスト sr-1〜sr-3 を追加(版は v1.5.604 据え置き) (src/components/common/SearchableSelect.tsx / src/utils/searchableSelect.ts / ScheduleBoardScreen.tsx / GroupAttendanceModal.tsx / BackupRestoreScreen.tsx / AutoAssignRuleScreen.tsx / App.css / verificationChecklist.ts)

## v1.5.604 (2026-10-15)

- docs: **確認リスト第55版(v1.5.604)**: 受付 20261015-151056959-a8890098 で OK の c-5・tp-47・tp-53・tp-54 を外した(tp-47・tp-53 はテスト教室の表示からも消える)。q-1〜q-6・tp-15・tp-48〜51・tp-55〜57 は結果待ちのまま。進行中テーマ台帳(template-diff-apply / user-request-issue-75)と spec-developer-report E-2 を追随 (verificationChecklist.ts / verificationChecklist.test.ts / developmentStatusLedger.ts / docs/spec-developer-report.md)

## v1.5.603 (2026-10-15)

- docs: **QR 重複解消(再マージ側・全教室)をオーナー確定として記録**(2026-10-15「QR 重複解消を全教室に効かせたままでよい」)。決定記録 40・INV-01 台帳・進行中テーマ台帳の「主セッション判断(異議があれば戻す)」をオーナー確定に改めた。コードの変更なし (docs/spec-template-behavior.md / docs/spec-invariants.md / developmentStatusLedger.ts)

## v1.5.602 (2026-10-15)

- fix(INV-01/INV-02/INV-03): **QR 自動割振り(日程表登録)の講師と同じ講師をテンプレが同じコマの別の机に置くと、同じ講師が 1 コマに 2 人出ていた**(受付 20261015-133308495-046ae8de その他欄「日程表より登録された講師が、テンプレで組まれている同じ講師がいても組まれてしまい、一コマに同じ講師が 2 人いる場合がある。日程表からの講師追加はテンプレが入っていたら消えて良い」・報告の盤面で 7 コマ)。spec-template-behavior Q21-9 例外 1(QR 講師は置き換えない)を絞り、テンプレが同じコマの別の机に同じ講師を**生徒つき**で置き、保存結果のその机に非 manual の同じ講師が居るなら QR の机の講師を外す(テンプレのその机の講師か講師なし。生徒・記録は不変。保存後のメッセージ「テンプレの同じ講師が同じコマに居るため日程表登録の講師を外した机: ○机」)。テンプレ側が足場(講師だけ)で QR 机に生徒が居る形は従来どおり QR を残す(INV-02 L-7 兄弟 2)・手置きの同じ講師は対象外。権威関数 `findQrTeacherDesksSupersededByTemplate` を差分反映(机の組み立ての後)と**再マージ `mergeManagedWeek`(配置ループの前後・全教室・読み込み時にも効く＝既存の二重は開き直しで 1 人になる)**の両方で使う。外した机には `scheduleRegistrationSupersededByTemplate`(講習 ID＋講師 ID・`types.ts`)を残し、起動時の自己修復 `reconcileSubmittedTeacherPlacements` はこれを「配置済み」と数える(無いと、その講習の QR 机が全部テンプレに寄せられた講師を未配置と誤判定し、手で講師を替えたコマへ置き直す＝INV-02 の 2026-08-02 と同型)。自己修復は講師が既に居るコマに置き直さないので寄せたコマは戻らない。regression-reviewer の監査(同日)を取り込み: **M-1** 外した後に置く講師も権威関数 `resolveSupersededQrDeskTeacherFields`(同じ机番号のテンプレの講師・無ければ講師なし)1 か所にし、差分反映と読み込み時の再マージで結果を揃える(再マージだけ講師なしになる形を解消)、**M-2** 記録を「配置済み」と数えるのはそのコマに同じ講師がまだ居る間だけ(後でテンプレから講師が消えたら従来どおり自己修復が QR を置き直す)、**L-1** 再マージの 2 回目の判定で机が空いたら足場講師の置き直しを同じ再マージの中で回す(1 回で不動点)、**L-2** 週の間引き(`weekHasManualBoardData`)は記録のある週を残す。残る兄弟(台帳): 手置きの同じ講師、上段が空いた保留の QR 机(L-3)、机番号のずれ(L-4)、同じ講師かの判定が表示名一致の箇所(L-5)、読み込み時に外した分が操作ログに残らない(L-6)。テスト: `templateDiffApply.test.ts`(判定 4 件・差分反映 2 件・再マージ 3 件)、`boardWeekTrim.test.ts`、INV-01 マトリクス (d-2)、INV-02 マトリクス(生徒つき→外れて不動点／手置きは外さない)、`templatePendingPeripherals.test.ts`(保留の QR 机が寄せられても自己修復が置き直さない・記録を消すと置き直される＝回帰の確認。従来の「テンプレに居ない講師の QR は残る」行は別テンプレで維持)。台帳 INV-01・INV-12 に記録。確認リスト tp-54 (templateDiffApply.ts / ScheduleBoardScreen.tsx / docs/spec-template-behavior.md / docs/spec-invariants.md)
- fix: **テンプレ保存の確認モーダルから「変えたコマだけ反映／すべてのコマを突き合わせる」のラジオを外した**(同受付の tp-44/tp-46 メモ「選択肢は入らず、自動的に変更のあったコマだけ反映して」「選択肢は不要で、何も変更なかったときだけ自動で全コマ突き合わせにして」)。範囲は従来の既定(変えたコマがあればそのコマだけ・0 なら全コマ)のまま自動。変更点一覧は残す。`handleTemplateSaveScopeChange` を削除(Q39-3 改定・配線テストを追随)。確認リスト tp-53 (ScheduleBoardScreen.tsx / templatePendingDesks.wiring.test.ts)
- fix: **テンプレの反映開始日は今日より前を選べないようにした**(同受付の tp-47 要改善「来週月曜は OK／そもそも今日より前の日を選択できないようにして」・差分反映の教室だけ)。date 入力に `min`=今日を付け、キー入力・Excel 取り込みの過去日も今日へ丸める(純関数 `clampTemplateEffectiveStartDateToToday`)。確認文の過去日の警告は最後の保険として残す(Q39-5 追記)。テスト: `templateDefinitionDiff.test.ts`・`templatePendingBoard.wiring.test.ts`。確認リスト tp-47 差し替え (BoardToolbar.tsx / ScheduleBoardScreen.tsx / templateDefinitionDiff.ts)
- fix: **別タブの確認リストを「－」で縮めてもパネルがタブいっぱいのまま(中身だけ小さくなる)ようにした**(同受付の c-5 要改善「小さくなるが、表示できる縦幅も小さくなってしまい意味がない。内容だけ小さくなるように」)。CSS zoom はパネルの中の vh も縮めるため `height: 100vh` だと 50% でタブの半分しか使わず、125% で下(保存して送信)がはみ出て押せなかった。html → body → 土台 → パネルを `height: 100%` で繋ぐ(親に対する % は zoom の影響を受けない)。source-scan テスト追加。確認リスト c-5 差し替え (App.css / verificationChecklistWindow.test.ts)
- docs: **確認リスト第54版(v1.5.602)**: 受付 20261015-133308495-046ae8de で OK の tp-39・tp-41・tp-40・c-6・tp-42・tp-43・tp-44・tp-45・tp-46・tp-52 を外し、上の 4 件の確認 c-5・tp-47・tp-53・tp-54 と、オーナー指示「テンプレ作成の確認リストに、未消化数が変化しないこと、日程表とコマ表に差異がないこと、コマ表から意図してない変更が発生してないことを確認するようなアプリの基本仕様のデバッグも含めて(テスト教室でテスト担当者がテンプレ機能追加によるバグが出ていないか確認する目的)」の tp-55(未消化振替・未消化講習の残数が変わらない)・tp-56(盤面と生徒/講師日程表が一致)・tp-57(変えていないコマ・反映日より前・手入力に意図しない変更が無い)を追加。テスト教室に出す項目は tp-47・tp-53・tp-48〜51・tp-55〜57(tp-54 は QR 提出が要るので開発用教室だけ)。q-1〜q-6・tp-15・tp-48〜51 は結果待ちのまま。進行中テーマ台帳(template-diff-apply / user-request-issue-75 / user-report-issue-76)と spec-developer-report E-2 を更新 (verificationChecklist.ts / verificationChecklist.test.ts / developmentStatusLedger.ts / docs/spec-developer-report.md)

## v1.5.601 (2026-10-15)

- feat: **テスト教室の確認リストはテンプレ関係(tp-44〜51)だけ・開発用教室は全項目**(オーナー指示 2026-10-15)。App が検証用教室の種別(開発用=development・テスト=sandbox)を台帳から決めてパネルへ渡し(`resolveVerificationChecklistAudience`)、パネルは `selectVerificationChecklistItems` で絞る(進捗・送信本文・Markdown も絞った項目で)。テスト教室に出す項目は生徒名プレースホルダや開発用教室の盤面を前提にしないものだけ(テストで固定)。見出しを「開発用教室(全項目)」「テスト教室(テンプレ関係のみ)」に (verificationChecklist.ts / developmentClassroom.ts / VerificationChecklistPanel.tsx / App.tsx / docs/spec-developer-report.md)

## v1.5.600 (2026-10-15)

- fix(INV-02/INV-01): **生徒を削除して並べ替えると講師の名前が消える不具合を修正**(緑が丘校 #76・オーナー承認 2026-10-15「修正に進めて、すぐに全校展開して」・全教室・フラグなし)。テンプレ再マージ(`mergeManagedWeek`)が授業なし・非 manual の講師だけの机(テンプレ由来の足場講師)を無条件に消してから「テンプレの講師だけの机は同じ机番号の盤面の机に授業があれば消費済み」と判定して戻していたため、並べ替え(上に詰めて／同席番)で足場講師の机が下へ動き、元の机番号に生徒のいる机が来ると講師がどの机にも戻らなかった(削除は必要条件でなく、テンプレに元々ある講師だけの机が埋まった机より上にあるコマの並べ替えでも同じ)。修正後はテンプレ(抑止後)のそのコマに同じ講師の講師だけの机があり、他の机(授業あり・手置き・出欠記録あり)に同じ講師が居らず、削除記録でもなければ机番号に関係なく今の机に残す(同じ講師は 1 机まで。テンプレ追従・削除記録・丸ごと振替の日の strip は不変)。兄弟の「再マージで講師が前の空き机へずれる」(INV-02 L-7 ②)も同じ修正で止まる(INV-12 マトリクスの L-7 兄弟 2 の並びの期待を改定・台帳に記録)。回帰テスト: INV-02 マトリクスに 9 件(並べ替え 3 種 × 削除した机／テンプレの講師だけの机、守り 3 件)。確認リスト tp-52 (ScheduleBoardScreen.tsx / inv02-manual-edit-persistence.matrix.test.ts / inv12-placement-uniqueness.matrix.test.ts / docs/spec-invariants.md / verificationChecklist.ts / developmentStatusLedger.ts)
- docs: **緑が丘校の利用者報告 #76(生徒を削除して並べ替えると講師の名前が消える)を triage**(2026-10-15・修正は未着手＝オーナー許可待ち)。想定外と判定: 並べ替えで下へ動いたテンプレ由来の講師だけの机を、次のテンプレ再マージ(`mergeManagedWeek`)が「同じ机番号の盤面の机に授業があれば消費済み」とみなして戻さず講師を消す(`consumedManagedTeacherIndexes`・pack / seat とも・削除は必要条件でない・全教室)。再現テストは Issue のコメントに掲載(未コミット)。進行中テーマ台帳に `user-report-issue-76`(オーナー判断待ち)を追加 (developmentStatusLedger.ts)

## v1.5.599 (2026-10-14)

- docs: **テスト教室(テスト担当)でも #75 の確認項目 tp-44〜51 を確認する**(オーナー指示 2026-10-15)。確認リストは登録台帳の検証用教室(開発用教室・テスト教室)に同じ一覧が出て、下書き・送信結果は教室ごとに分かれる(既存の仕組み)。tp-48 の前提を「開発用教室で」から「この教室で」へ、パネルの見出しを「検証用教室のみ」へ。台帳 user-request-issue-75 と仕様 E-2 にテスト教室の読み方(`--classroom test_classroom_20260507_dai`)を記載 (verificationChecklist.ts / VerificationChecklistPanel.tsx / developmentStatusLedger.ts / docs/spec-developer-report.md)
- feat(INV-06/INV-02/INV-12/INV-05/INV-03/INV-10): **テンプレの生徒の増減を丸ごと振替・休日の振替に追従させる**(緑が丘校 #75 段 2・spec-template-behavior §H Q40・オーナー確定 2026-10-14 B/C/H〜K・開発用教室のみ＝フラグ `templateDiffApply`・対象は Q39 の範囲)。(1) テンプレから外した生徒の**根拠を失った振替**(振替元の日〔日単位〕に新テンプレがその生徒×科目を持たず、在庫の正本 `collectMakeupOriginDatesByKey`〔台帳の origin・振替を休んだ記録・休日の自動発生・保留の下段〕もその日の origin を持たない、管理生徒 ID を持つ振替＝時限だけ変えたテンプレでは消えない)を保存で机から外し、振替元の移動元記録(moved)も消す。在庫台帳は触らない(発生も消化も消える)。手動追加・出欠記録付き・保留の下段は消さない。(2) 丸ごと振替した日(振替元)に足した生徒は、振替先(移動元記録の日付・時限)の同じ机番号の空いた席へ振替として置き(丸ごと振替と同じ形・在庫中立)、振替元に「休)→ 先」を残す。置けないとき(両席が埋まる・机に講師がいない・保留の机・同じ生徒が居る・振替先が無い)は未消化振替にし、振替元が休日でなければ台帳に理由ラベル付きの origin を 1 件積む(**INV-06 の唯一の例外**。その生徒を次の保存で外したら同じ保存が取り下げる＝日付×時限×理由ラベルまで同じ 1 件だけ `removeTemplateTransferMakeupOrigin`)。移動元記録の無い日・振替先が反映日より前(後ろ向きの丸ごと振替)は従来どおり Q35-8(置かず −1)。振替元の日では Q35-8 の希望回数 −1 は置き換え(置く／未消化)。追従で触ったセルにも保存直後の再マージの重ね合わせを当てる(不動点)。確認文・保存後メッセージに件数。純関数 `templateTransferFollow.ts`(collectOrphanedMakeups / removeOrphanedMakeups / planWholeDayTransferPlacements)。regression-reviewer の監査(同日)を取り込み: **H-1〜H-3** 根拠は日単位・生徒×科目で台帳の origin も数える(時限変更で振替が消えて在庫が狂う／台帳由来の振替を消すと origin が再浮上して +1／科目変更が見えない、を防ぐ)、**H-4** 後ろ向きの丸ごと振替は反映日より前のセルに触れない(INV-10)、**M-1** 追従で触ったセルは再マージの重ね合わせにだけ足す(Q36 の反復で範囲を広げない)、**M-2** 取り下げ、**M-4** 講師のいない机に置かない、**L-1** 確認文の引き算は件数。再検査(2026-10-15): **H-A** 根拠 (b) を在庫の正本に一本化(振替を休んだ記録から振替元の日に立つ在庫・保留の下段も根拠。判定を在庫と分けない＝6793374 型の食い違いを作らない)、**M-A** 取り下げ後の台帳で根拠を引く(保存が冪等)、**M-B** 名前だけの振替は触らない、**L-A** 変化の無い週は配列ごと同じ参照、**L-C** 入口の台帳は省略不可、**L-D/L-E** 不動点と実際に起きる形の行、**M-C** 正本へ渡す鍵解決は盤面と同じ対応表(登録名＋表示名・`buildManagedStudentByAnyNameMap`)、**L-1〜L-3** 保留の下段が残る形・記録の席・抑止した origin の行。テスト: `templateTransferFollow.test.ts`(17 件)、`inv06-template-transfer-follow.matrix.test.ts`(丸ごと振替の実データ形で保存前後の残数一致・例外の +1・INV-12・不動点・H-1〜H-4・M-2)、配線テスト(保存が台帳へ書くのは manualMakeupOriginAdditions の追加と manualMakeupOriginRemovals の取り下げだけ・計画関数は台帳を読むだけ)。確認リスト tp-48〜tp-51 (templateTransferFollow.ts / templateDiffApply.ts / ScheduleBoardScreen.tsx / makeupStock.ts / docs/spec-template-behavior.md / docs/spec-invariants.md)
- docs: #75 計画の段 2（根拠を失った振替の削除・丸ごと振替した日に足した生徒の振替先への配置）を Q40 の下書きとして精密化(根拠の定義・消さないもの・振替先は移動元記録から・INV-06 の例外は「休日でない振替元で空きが無いときの未消化 origin 1 件」だけ)し、§7-3 の H〜K をオーナー確認中。段 1-0 の配信(v1.5.598)を状態に反映。台帳 user-request-issue-75 を更新 (docs/ / developmentStatusLedger.ts)

## v1.5.598 (2026-10-14)

- feat: **テンプレ保存は「テンプレで変えたコマ（曜日×時限）だけ」を突き合わせる**(緑が丘校 #75 のオーナー案 2026-10-14「変化のあったコマだけ差分反映することで保留数を極力減らせるのではないか」・spec-template-behavior §H Q39・開発用教室のみ＝フラグ `templateDiffApply`)。前回保存したテンプレ(編集を開いたときに読み込んだもの)と中身が違うコマだけを机ごとに突き合わせ、違わないコマは反映日以降でも一切触らない(置き換え・講師の揃え・保留・保存直後の再マージの重ね合わせのどれも当てず参照ごと不変＝保存しなかったのと同じ)。変えたコマが 0(何も変えずに保存)・比べる前回が無い・机の数が違うときは従来どおり全コマ。確認モーダルに範囲の 1 行(「テンプレで変えたコマ(月 5限・水 5限)だけを突き合わせます。変えていないコマは変わりません。」など)と**テンプレの変更点一覧**(「月 5限 机 3: 生徒1 ○○(数)→ なし」)、「変えたコマだけ反映」⇄「すべてのコマを突き合わせる」のラジオ(切り替えると同じ関数の試し実行で件数を出し直す)。保存後のメッセージ・操作痕跡にも範囲を出す。反映開始日の既定を**来週の月曜**に(保存済みテンプレの反映日が先ならその日・差分反映の教室だけ)、今日より前なら確認文に警告(保存は止めない)。保存ボタンの文言は差分反映の教室だけ「反映開始日以降にこのテンプレを反映(変えたコマだけ)」。反映日を前回より前にしたときは前回の反映日より前の期間だけ全コマ(`fullBeforeDate`)。純関数 `diffTemplateDefinitions` / `isCellInTemplateDiffScope` / `resolveTemplateDiffSlotFilter` / `resolveDefaultTemplateEffectiveStartDate`(`templateDefinitionDiff.ts`)。regression-reviewer の監査(同日)を取り込み: **H-1** 変えた机に関わる生徒の同日移動の写しが範囲の外の時限に居る日はその日を全コマにする(Q36 は日単位の規則・`expandTemplateDiffSlotFilterForSameDayMoves`・INV-12)、**H-2a** 年度が違えば全コマ(school-year)、**H-2b** 盤面の通常授業の行(保存済みテンプレから作った `regularLessons`)と新しい行の差も範囲に足す(`diffRegularLessonRowsBySlot`・退塾した講師が保存済みテンプレに残るコマなどを保存直後の再マージに任せない＝INV-03。確認文に「加えて…も突き合わせます」)。範囲の権威は計画関数 `buildTemplateDiffSavePlan` 1 か所(基準は保存時点の保存済みテンプレ)。再検査(M-1/L)で、その日を全コマにした日を確認文に「同じ日の中で手で動かした授業がある日(10/7)は、その日の全コマを突き合わせます」と出し(`scopedFullDates`)、範囲の中のコマに居る写し(どの生徒でも)がある日も全コマに、ラジオの件数に盤面の行との差を含め、INV-12 マトリクスに Q36 の兄弟行(Q39-9)を追加。テスト: `templateDefinitionDiff.test.ts`(差の判定・並び・上限・絞り込み・既定日)、`templateDiffApply.test.ts` Q39(絞り込みの外は参照ごと不変で件数 0・中は絞り込み無しと同じ・印のある机も外なら保留にならない・fullBeforeDate・確認文と警告)。確認リスト tp-44〜tp-47・進行中テーマ台帳 (templateDefinitionDiff.ts / templateDiffApply.ts / ScheduleBoardScreen.tsx / BoardToolbar.tsx / docs/spec-template-behavior.md / docs/spec-board-regular-placement.md)
- docs: **緑が丘校の質問 #75(実質は要望: テンプレをコマ単位で直したい・祝日/丸ごと振替の日にも追従してほしい)の改修計画** `docs/plan-2026-10-14-template-slot-change-and-transfer-follow.md`。「1 コマ用テンプレ」は作らず、差分反映(§H・Issue #72)の全教室昇格(段 1)＋変更点一覧などの見え方(段 1b)＋根拠を失った振替の処理と丸ごと振替先への配置(段 2・新規仕様)の 3 段で答える案。判断点 A〜E をオーナーへ提示(壁打ち中・コードは未着手)。進行中テーマ台帳に行を追加 (docs/ / developmentStatusLedger.ts)

## v1.5.597 (2026-10-14)

- feat: **講師の削除記録が塞ぐのは「削除した講師」だけにした**(オーナー指示 2026-10-14「削除した講師以外も塞いでいるなら塞がないようにして。別講師はそこに割り振ることがある」・spec-template-behavior Q21-9 例外 2 の改定・INV-02 台帳に記録)。盤面で講師を削除した記録(teacher='' ∧ source='deleted')は、これまで机単位で**どの講師も**塞いでいた(報告の盤面では 103 机・うち 94 机は削除した講師と今のテンプレの講師が別人)。改定後は削除した講師(表示名または講師 ID)と同じ講師だけを塞ぎ、テンプレ机の講師が別人ならその講師をその机に置く(削除記録は上書き・非 manual のテンプレ足場扱い。保存後のメッセージに「講師を削除した机に別の講師をテンプレから置いた机: ○机」)。差分反映(`resolveTemplateDeskTeacher`)と再マージ(`mergeManagedWeek`・読み込み時にも効く)の両方を権威関数 `doesDeletedTeacherTombstoneBlock`(塞ぐか)＋`canClearDeletedTeacherTombstone`(記録を外してよいか)で判定し、表示名↔講師 ID の対応は `buildTeacherAliasResolver`(teachers)で吸収。regression-reviewer H-1 の指摘で、削除した講師がそのコマのテンプレの**別の机に居る間は削除記録を残す**(記録は再付与を止める唯一の記憶。上書きすると次の再マージで戻る＝2026-07-10 の本番不具合の再発)。その場合も別人の講師は再マージが空き机へ置くので、削除記録の机は塞がない。報告の盤面では 92 机が対象(うち 32 机は記録が外れてその机に、60 机は記録を残して空き机に講師が入る)。INV-01(講師帰属)・INV-02 のマトリクスの既存行は入力を同じ講師の形に差し替え、別の講師の期待は新しい行で反転(台帳に明記)。安全側で従来どおり誰でも塞ぐ: テンプレ机に講師なし／誰を消したか分からない旧データ(ID なし)／**講習 ID つきの削除記録(QR 登録机の削除)**＝上書きすると起動時の自己修復が消した QR 講師を別の空き机へ置き直す(2026-09-14 の再発)ため。テスト: `templateDiffApply.test.ts`(判定 3 件・条件 6(e') 2 件・不動点)、`inv01-teacher-attribution.matrix.test.ts`((e)(e')(f) 同じ講師は戻らない／別の講師は同じ机に置かれ生徒はその講師のページ)、`inv02-manual-edit-persistence.matrix.test.ts`(保存→再マージ・overlay の別講師・講習 ID つきは塞ぐ)。確認リスト tp-42 (templateDiffApply.ts / ScheduleBoardScreen.tsx / docs/spec-template-behavior.md / docs/spec-invariants.md)
- fix(INV-12): **テンプレで同じ生徒を同じコマに置けないようにする検査を全経路・全教室に**(オーナー指示 2026-10-14「今後のテンプレ操作時に、そもそも同じ生徒を同じコマに配置できないようにして」)。保存前の全コマ検査を開発用教室限定から全教室へ(本番の日大前校は金 3限の重複を片方外すまで保存が止まる＝文言でコマと生徒を示す・案内は進行中テーマ台帳)。Excel 取り込みにも同じ検査(重複があれば「Excel を取り込めません。…」で取り込まない)。追加・変更・移動の検査は v1.5.596 のまま。テスト: `templatePendingDesks.wiring.test.ts`(ゲート無し・取り込みの配線)。確認リスト tp-43 (ScheduleBoardScreen.tsx / developmentStatusLedger.ts)
- docs: 確認リスト第50版(tp-42・tp-43 を追加。版は v1.5.596 据え置き) (verificationChecklist.ts / verificationChecklist.test.ts)

## v1.5.596 (2026-10-14)

- fix: **保留(緑)の机の D&D で、掴んでいる方の席だけ白抜きにした**(受付 20261014-062117803-c223100f の tp-38 メモ「保留生徒の D&D 中、両者が白抜きになりどちらを D&D しているかわかりにくい」)。上段を掴んだときの青地・白文字(`.sa-student-picked`)の文字ルールを上段 `.sa-student-inner` の中だけに限定(下段 `.sa-pending-lower` は上段と同じ文字クラスを使うため td 全体のルールだと下段も白くなっていた)。下段を掴んだときは `BoardGrid` の新 prop `highlightedPendingLower`(画面側の `templatePendingLowerMove` をそのまま渡す)でその下段だけ `.sa-pending-lower-picked`。テスト: `templatePendingBoard.wiring.test.ts`(下段だけ picked・上段 picked で下段に付かない・CSS の限定を source-scan)。確認リスト tp-39 (BoardGrid.tsx / ScheduleBoardScreen.tsx / App.css)
- feat: **確認リストの項目にスクリーンショットを貼って報告と一緒に送れるようにした**(同受付の c-4 メモ「確認リストにスクショで画像毎保存できるようにしたい」)。メモ欄に Ctrl+V で貼る／「画像を追加(スクショ)」で選ぶ → 長辺 1600px の JPEG に縮め(`checklistImage.ts`・canvas)、下書き(localStorage)に残し(項目 3 枚・1 枚 1.2MB・合計 3.5MB まで。未確認のまま貼ると要改善に)、送信本文に `[画像n枚]` の印、送信の 1 通目に添付(`attachments`・label=項目 id)。`submitDeveloperReport`(Cloud Function)が検証(1 通 8 枚・1 枚 1.5MB・合計 6MB・JPEG/PNG/WebP の data URL だけ)して Storage の `developer-reports/{ws}/{教室}/{受付}-img{n}.{jpg|png|webp}` へ保存し、文書 `attachments[]` に保存先を残す(画像本体は Firestore に入れない・1 枚の失敗で報告を落とさない)。開発ダッシュボードの報告詳細に「画像 n」と保存先、`tools/verification-checklist-report` の Markdown に「添付画像」節。一般の質問・要望モーダルには付けない。spec §C に追記。テスト: `developerReport.test.ts`(client/server・正規化と上限・パス・index.ts の配線)・`verificationChecklist.test.ts`(追加/外す/往復/本文と添付)・`checklistImage.test.ts`・`verificationChecklistWindow.test.ts`(貼り付け→送信の通し)・`developerDashboard.test.ts`・`verification-checklist-report.test.mjs`。確認リスト c-6(★Cloud Functions のデプロイ後に確認) (developerReport.ts / verificationChecklist.ts / VerificationChecklistPanel.tsx / checklistImage.ts / App.tsx / functions/src/developerReport.ts / functions/src/index.ts / developerDashboard.ts / DeveloperDashboardDetail.tsx / verification-checklist-report.lib.mjs / App.css / docs/spec-developer-report.md)
- feat: **別タブの確認リストに「－／＋」の拡大率を付けた**(同受付の c-4 メモ「確認リストの別タブ時の拡大縮小は独立でできるようにして」)。ブラウザの拡大(Ctrl+ホイール)は同じサイトのタブ全部に効くため、別タブのパネルにだけ CSS `zoom` を当てる自前の拡大率(50〜200%・11 段・既定 100%・値の表示を押すと 100% に戻る)を持ち、別タブ専用キー `verification-checklist:window-zoom` に保存。右下の浮き窓には当てない。純関数 `parse/step/…VerificationChecklistWindowZoom` とパネルのテストを追加。確認リスト c-5 (verificationChecklistWindow.ts / VerificationChecklistPanel.tsx / App.css / verificationChecklistWindow.test.ts)
- fix: **テンプレの「反映開始日以降をこのテンプレで上書き保存」を押してから確認モーダルが出るまでスピナーを出す**(同受付のその他欄「ボタンを押してつぎのモーダルが出るまで操作できないのにローディングスピンがでない」)。確認文の件数の試し実行(Q32-1・数秒の同期計算)の前に BusyOverlay「テンプレの差分を確認しています…」を描き、`waitForNextPaint`(raf → setTimeout 0)で 1 フレーム待ってから計算する(同じハンドラ内で続けて計算すると描画されず固まって見えていた)。差分反映 OFF の教室は従来どおり即モーダル。テスト: `waitForNextPaint.test.ts`・`templatePendingDesks.wiring.test.ts`(順序の source-scan)。確認リスト tp-40 (ScheduleBoardScreen.tsx / templateDiffApply.ts / utils/waitForNextPaint.ts)
- fix: **テンプレ編集の「生徒追加」「生徒変更」で同じコマに同じ生徒を 2 か所に置けていた穴を塞ぎ、重複のあるテンプレは保存で止める**(INV-12。同受付の質問「テンプレの講師が追従していない日があるが、手入力で移動した講師を優先して残したから？」の実データ調査で発見)。開発用教室のテンプレで金 3限の机 4 と机 7 に同じ生徒が入り、盤面生成(`buildManagedRegularLessonsRange`)が重複行を講師ごと飛ばすため机 7 の講師が消え、次の行(机 8 の講師だけ)が先頭の空き机に置かれて 11/6 以降の金 3限で講師がテンプレと食い違っていた(10/31 までは QR 自動割振りが同じ講師を置いていて見えなかった)。移動(`handleTemplateMoveStudent`・Issue #56)と同じ検査を追加・変更に配線し、保存前に全コマを検査して「同じコマに同じ生徒が 2 か所に入っているため保存できません(金曜 3限: ○○)」で止める(過去に作られた重複の救済)。純関数 `templateEditorGuards.ts`(`findTemplateSeatDuplicate` / `findTemplateDuplicateStudents` / 文言)。質問への回答: 手入力・ドラッグで置いた講師が残るのは**テンプレのその机に講師がいないときだけ**(Q21-9)。追従していない机の内訳(スナップショット・10/13 以降): 盤面で講師を削除した記録 103 机(例外 2・うち 10/29〜31 が 79・消した講師と今のテンプレ講師が別人 94)／QR 自動割振りの講師 24 机(例外 1・講習期間 10/1〜31)／テンプレ机に講師なしで手置きを残す 8 机／上記バグ 42 机(金 3限 机 7・8 × 11/6〜3/26)。テスト: `inv12-placement-uniqueness.matrix.test.ts` に 5 件・配線の source-scan。台帳 INV-12 に記録。★本番の日大前校のテンプレにも同じ重複(金 3限・机 4 と机 7)があるのを読み取りで確認(開発用教室は日大前のデータの写し)。保存前の全コマ検査で止めるのは差分反映の教室(開発用教室)だけにし、本番教室の保存は予告なく止めない(全教室展開と日大前校への案内はオーナー判断＝進行中テーマ台帳に追加。緑が丘校は重複なし・薬円台校は教室データ未作成)。追加・変更の検査は全教室で有効。確認リスト tp-41 (ScheduleBoardScreen.tsx / templateEditorGuards.ts / docs/spec-invariants.md)
- fix: **regression-reviewer の指摘を反映**(同日): (1) 添付画像は下書きの時点で全体 8 枚(= 1 通の上限)で止め、送信時に黙って切られないように。(2) 同じ教室の別の版の下書き(画像つきで数 MB)はパネルを開いたときに消す(`collectStaleVerificationChecklistDraftKeys`・localStorage が溢れて盤面と日程表タブの排他など同じ origin の保存が黙って効かなくなるのを防ぐ)。下書きに残せなかったときは理由を出す。(3) サーバーは添付を開発用教室からだけ受け付ける(本番教室の報告の attachments は捨てる)。(4) テンプレ編集の追加・変更の 1 席ぶんの検査は移動と同じ権威関数 `findDuplicateStudentInCellByKey` を使う(写し `findTemplateSeatDuplicate` を削除)。変更の検査は undo を積む前に。(5) テンプレ保存の確認の非同期待ちは、待っている間にテンプレ画面を離れた／連打されたら結果を捨てる(`templateSavePreviewSeqRef` / `isTemplateModeRef`)。(6) 白抜きの CSS は `:where(.sa-student-inner)` で詳細度を従来のままにし、体験の赤い印・外部講師の紫★の勝ち負けを変えない。テストを追随 (verificationChecklist.ts / VerificationChecklistPanel.tsx / functions/src/index.ts / ScheduleBoardScreen.tsx / templateEditorGuards.ts / App.css / docs/spec-invariants.md)
- docs: **確認リスト第49版**(受付 20261014-062117803-c223100f で tp-32・tp-33・tp-36・tp-37・tp-38・pm-1・c-4 が OK → 外す)。上の 5 件の確認項目 tp-39・tp-41・tp-40・c-5・c-6 を追加(tp-41 は tp-40 より先に行う＝重複が残ると保存が止まる)。q-1〜q-6・tp-15 は結果待ちのまま残す。版は v1.5.596 へ(OK 済みを外したので上げる) (verificationChecklist.ts / verificationChecklist.test.ts)

## v1.5.595 (2026-10-14)

- feat: **確認リストを別タブで開けるようにした**(オーナー指示「確認リストを別タブでひらけるようにして」)。見出し右の「別タブで開く」で空のタブを開き、アプリのスタイルを写して同じパネルを `createPortal` で描く。下書き・送信・生徒名の解決は元のタブのパネルが持ったまま(新しい保存先・送信経路・教室データの再読み込みを作らない)。元のタブの右下は「確認リスト 別タブで表示中」になり、別タブの「元の画面に戻す」かタブを閉じると右下へ戻る。元のタブを閉じる/再読み込み/教室を切り替えると別タブも閉じる。ポップアップを止められたら右下のまま理由を出す。確認項目 c-4 を追加(版は v1.5.587 据え置き)。jsdom の 2 つ目の文書で別タブを再現するテストを追加 (VerificationChecklistPanel.tsx / verificationChecklistWindow.ts / verificationChecklistWindow.test.ts / App.css / verificationChecklist.ts)

## v1.5.594 (2026-10-14)

- docs: **確認リストの文面を今の開発用教室の盤面に合わせて直した**(オーナー指示「確認リストの生徒名などの表示内容が古いので、今の盤面に合うようになおして」)。10/13 23:27 のテンプレ保存(tp-36 の保存)で盤面が組み替わり、tp-32・tp-33・tp-36・tp-37 が指す机・生徒が合わなくなっていた。2026-10-13 23:40 保存の盤面(読み取り専用)で指し直し、テンプレ保存を伴う tp-32(10/16(金) 4限 机 8 の机替えの写し)・tp-33(10/22(木) 5限 机 10 の休み＋振替)は保存本体と同じ `computeTemplateDiffApplyForBoard` を当てて結果を確かめた。tp-36 は保存済みなので見るだけに、tp-37 は今も緑の机へ、tp-15 は今の緑の机(10/16(金) 5限 机 2)を名指しにして下段→上段の順へ(上段を先に休みにすると机が 1 行に戻って下段でなくなるため)、tp-38 は離す先を名指しに。版は v1.5.587 据え置き(結果はまだ無い)。テストを追随 (verificationChecklist.ts / verificationChecklist.test.ts)

## v1.5.593 (2026-10-13)

- feat: **保留(緑)の机の下段(既存・手入力データ)の生徒を長押し D&D で動かせるように**(オーナー指示 2026-10-13「保留の生徒〔テンプレも既存もどちらも〕の移動を D&D でできるようにして」。上段〔テンプレ側〕は従来の生徒 D&D で動く・§H Q26-8 追記)。約 250ms の長押しで掴む → 追従ラベル「◯◯ / 保留の下段（手入力データ） の移動先を選択中」→ 空いている席へドロップ。実移動はメニューの「手入力データを移動」と同じ `computePendingLowerStudentMove`(開校コマの保留でない机の空席か同じ机の上段の空席だけ・入れ替え不可・同コマ重複は止める)。着地できない席に離すと理由を出して選択を解除、盤面外・Esc で取りやめ(D&D は確定 or キャンセル)。長押し判定・ドロップ先の解決を純粋な DOM セッション `longPressDrag.ts`(`startLongPressDragSession`)に切り出し(既存の生徒・講師 D&D は従来実装のまま＝回帰なし)。下段の mousedown は上段(td)へ伝播させず(上段を掴まない)、ドロップ直後の click で保留メニューが開かないよう抑止。フラグ `studentDragAndDropMove`(全教室)と `templateDiffApply`(開発用教室)の両方 ON のときだけ。テスト: `longPressDrag.test.ts`(長押し成立／成立前の移動＝クリック／ドロップ先の解決／盤面外／Esc／canArm／右ボタン)・`templatePendingBoard.wiring.test.ts`(下段の mousedown が専用ハンドラへ届き上段へ伝播しない・画面側の配線)。確認リスト tp-38 (BoardGrid.tsx / ScheduleBoardScreen.tsx / longPressDrag.ts)

## v1.5.592 (2026-10-13)

- fix: **テンプレ差分反映(開発用教室)で、手動追加の通常授業がテンプレと同じ内容(同じ生徒×科目)なのに別の机だと緑(保留)＋別の机の上段の 2 か所に出る**不具合を修正(オーナー報告 2026-10-13「大事なのはそのコマ(曜日・時限)に生徒が配置されていること。それをクリアしていれば緑にしたくない」・壁打ちの回答「手動追加の中身がテンプレと同じ場合はテンプレを自動採用。中身が違う場合は重複表示のまま」「通常授業だけ」「科目違いは緑のまま」・§H Q38)。実例＝10/15(木) 4限 机 3 の下段(手動追加・国)と机 13 の上段(テンプレ・同じ生徒・国)。原因は Q21-11 が 1 行の机しか見ないため、席がぶつかって下段に入った手動追加の生徒と同じ生徒をテンプレが別の机に置けたこと。対処: 同じコマの別の机にテンプレ(抑止後)が同じ生徒×科目の通常授業を置くなら手動追加の分を外してテンプレを自動採用(`isManualRegularAdoptedByTemplateInCell`。1 行の机・保留になる机・保留中の再保存の下段の 3 か所＋Q21-11 の相手から外す・抑止キーは積まない・席がぶつからない形も同じ)。科目が違う同じ生徒・振替・講習・テンプレに無い手動追加・既に抑止キーのある生徒は従来どおり。今ある緑は同じテンプレの再保存で片づく(開発用教室の実データで読み取り専用の事前実測: 11 件中 4 件が消え、科目違い 2・振替/講習 4・記録だけ 1 は残る＝意図どおり)。確認文・保存後メッセージに「手動追加の通常授業 n名はテンプレと同じ内容なのでテンプレの机に合わせます」。希望回数・在庫は不変。INV-12 / INV-02 / INV-03。テスト: `templateDiffApply.test.ts` Q38 10 件・`inv12-placement-uniqueness.matrix.test.ts` +1・`inv02-manual-edit-persistence.matrix.test.ts` の行「手動追加は写しでない」を Q38 の期待へ(台帳 INV-02 / INV-12 に追記)・Q36 テストの手動追加の後半も追随。確認リスト tp-36・tp-37(確認中の版 v1.5.587 に足すだけなので版は据え置き)・進行中テーマ台帳を更新 (templateDiffApply.ts / docs/spec-template-behavior.md Q38・決定記録 33 / docs/spec-invariants.md / verificationChecklist.ts / developmentStatusLedger.ts)

## v1.5.591 (2026-10-13)

- fix: コマ表の PDF 印刷でメモ(手入力)の文字が極端に小さくなる不具合を修正。游ゴシック・メイリオ等では最終行の字形の下端が scrollHeight に載り、収まっていても「はみ出し」と判定されて約 10px 以下まで縮んでいた → 縦は 3 行目ができた(約 1em 増えた)ときだけはみ出しとし、同じ文字数・改行の生徒セルと同じ大きさで出す(`src/utils/pdf.ts` pdfMemoTextOverflows・回帰テスト `pdfBoardPrint.test.ts`・確認リスト pm-1・PDF は体裁のみで INV 対象外)

## v1.5.590 (2026-10-13)

- feat: 開発用教室で先行していた 3 機能を**全教室へ昇格**(オーナー指示 2026-10-13「開発用教室にしか表示されていないこの3つの機能を、全教室に展開して」)。フラグ `transferSourceRestDisplay`(振替元「休)」表示・丸ごと振替/休日設定の記録保持・INV-06/INV-05)・`studentWithdrawAutoSweep`(退塾の自動掃除・高3卒業の退塾日自動入力)・`boardBasedPlannedCount`(生徒日程表の予定数を盤面ベースで数える・INV-05 Step 3)を development-only → all-classrooms。functions / Firestore ルールは無変更(3 フラグともクライアントだけの判定)。**本番への影響(読み取り専用の事前実測・2026-10-13 21:30 の 15 分バックアップに純関数を当てた)**: 退塾の自動掃除は日大前校の 2 名(いずれも退塾日 10/13)が初回の対象で、今日以降の通常授業 2 コマ(従来から剥がす対象)に加えて手置きの振替 1 コマ(11/5)が新たに消える(緑が丘校 0 名)。高3卒業の退塾日自動入力は対象 0 名(次の発火は 2027-04-01)。盤面ベース予定数は INV-05 の段取りどおり、既存の通常側の表示調整を読み捨てるため**過去月の予定数が一度だけ動く**(読み捨てで消さない＝戻せば旧値が復元される)。固定テストを昇格後の期待へ更新(本番 3 教室で ON・`featureRollout.test.ts` / `transferSourceRestDisplay.test.ts` / `scheduleHtml.test.ts` の OFF 前提 3 件を本番教室 ON の期待へ置換)。進行中テーマ台帳から 3 行を削除。確認リストは本番教室の昇格を開発用教室のパネルでは確かめられないため項目を足さない(v1.5.556 の昇格と同じ扱い) (featureRollout.ts / developmentStatusLedger.ts / docs/spec-makeup-stock.md / spec-basic-data.md / spec-invariants.md INV-05)

## v1.5.589 (2026-10-10)

- style: 画面文言の見直しを反映(オーナーがレビューした文言一覧 `ui-text-review-2026-09-19.xlsx`・修正 154 行＋削除 15 行)。方針は ①短く ②平易に ③室長・保護者の画面に Firebase / Cloud Functions / Firestore / IndexedDB / ワークスペース / .env などの開発用語を出さない(保存まわりは「クラウドに保存」「この端末に保存」)。**保護者ポータル**(開発用教室のみ): 見出し「◯◯ さん 授業予定」・保存時刻の行と注記 2・3 行目を削除して注記 1 行・振無休の「振替なし」補足を削除・「教室お休み」・QR の紙から URL を削除・サーバーの 403/409/400/405/500 文言を平易に(画面の写しと一致)。**QR 提出ページ**: 無効リンク・凡例・案内を短く、`#/submit-debug` の表示調整パネルを削除(通常の補正値は不変)。**配布ページ**: 「配布用盤面」→「コマ表」。**保存・起動・ログイン**: 進捗ラベル・結果文言を `src/utils/saveProgressMessages.ts` へ集約(段階と % は不変・表示は「(N%)」)、Firebase 系のエラーを「サーバーに接続できません」等へ(開発者向けの詳細は console.error / HttpsError の details / logger に残す・#523 のガード条件は不変)。**盤面**: 同コマ重複の「…不可です。」→「…できません。」(中央表示の判定も追随)・確認文「よろしいですか？」・自動割振の内訳「不利」→「優先度低め」・「デバッグコピー」→「この画面の内容をコピー」。**質問・要望**: 種類の表示を「要望」「不具合」に(保存値 bug/request は不変)・例文「例: 体験生徒を追加する方法は？」・自動回答の失敗理由(Vertex AI 等)を室長に出さない(報告記録の aiAnswerError・開発ダッシュボードには残す)。スキップ: #305(対象文は 2026-09-20 に別文言へ改定済み)。INV-06 / INV-12 のマトリクスは期待文字列の差し替えのみ(薄化なし・台帳の備考に追記)。functions を含むので main マージで Deploy Cloud Functions が発火する。文言のみで重大な不具合につながらないため staging 確認・確認リストへの追加は省略(オーナー指示 2026-10-10)。テスト新規 7 ファイル・既存追随 (ParentPortalPage / parentPortalPageModel / parentPortalQr / SubmissionPage / BoardShareScreen / boardShare / scheduleHtml / App / BoardToolbar / BackupRestoreScreen / appSnapshotRepository / integrations/firebase/* / ScheduleBoardScreen / DetailPanel / IssuesPanel / GroupAttendanceModal / SpecialSessionScreen / AutoAssignRule* / parentMessages / developerReport / functions index・parentPortal・questionAiAnswer / docs spec-* / user-manual)

## v1.5.588 (2026-10-10)

- feat: 確認リストに生徒名を表示(オーナー指示 2026-10-10「開発用教室は名前を見ていいので、確認リストに生徒名を表示して」)。文面には `{{student:<生徒ID>}}` を書き、確認リストパネルが開いている教室(開発用教室)の生徒データから名前を差し込む(`resolveVerificationChecklistText`・App が `resolveStudentName` を渡す)。ソースに実名は置かない。tp-32・tp-33 の対象生徒 8 人分に適用。確認リストの版は v1.5.587 据え置き(確認中の版の文面修正)

## v1.5.587 (2026-10-10)

- docs: 確認リストを第42版(v1.5.587)へ。第41版の結果(受付 20261010-144912762-45a17afb)で OK の tp-31/tp-34/tp-35/tp-30/mc-1/bl-1〜bl-4 を外し、要改善の tp-32・tp-33(「操作が複雑でわかりにくい。開発用教室の実データでどのコマの誰をどこへ移してどんなテンプレにすればいいか明示して」)を、報告に添付された開発用教室の盤面から選んだ 10/16(金) 4限 机 9 の机替え写し／10/15(木) 3限 机 2 の休み＋振替／緑の机 10/13(火) 5限 机 8 を日付・時限・机・席・学年・科目で指す手順に書き換え(生徒名は書かない)。期待結果は同じデータに保存本体と同じ関数を当てて確認(`src/utils/verificationChecklist.ts`・テスト追随)

## v1.5.586 (2026-10-10)

- style: **請求画面上部のレイアウトを整理**(オーナー要望 2026-10-10「揃えて見やすく・横をもっと使って」)。原因は共通スタイル `.basic-data-inline-field span` のラベル幅 42px 固定で、長いラベルが縦に潰れていた。上部を専用レイアウトに組み直し: 上段=対象月(左)と集計日・恒久記録ボタン(右)、説明文は横幅いっぱい、下段=「教室ごとの請求」と「会社宛合算」の 2 ブロック(横並び・1100px 以下で縦積み)。会社宛合算の 3 入力(会社名・合算請求先名・合算請求先メール)はラベル上・横 3 列(760px 以下で 1 列)、ボタンは各ブロック右下。OAuth の補足文は説明文のツールチップへ移動。挙動は不変。配線テスト +1(請求画面上部で .basic-data-inline-field に戻さない)・確認リスト bl-4。請求画面だけの変更なので staging は省略 (BillingAutomationScreen.tsx, App.css)

## v1.5.585 (2026-10-10)

- feat: **請求画面で会社名を編集できるように**(オーナー要望 2026-10-10「この会社(main) の main も編集できるように」)。「会社名」欄(blur/Enter)→ 棟の文書の最上位 `companyName` へ保存。タブ「この会社(…)」と、合算請求先名が空のときの宛名に使う(保存後に読み直して宛名の既定を確定)。rules: `companyName` の変更も請求許可者だけ(`workspaceBillingUnchanged()` に追加・rules テスト +1)。配線テスト +1・確認リスト bl-3(第41版・版据え置き)。請求画面だけの変更なので staging は省略 (BillingAutomationScreen.tsx, billingStore.ts, firebase/firestore.rules, docs/spec-multi-tenant.md §13-2b)

## v1.5.584 (2026-10-10)

- feat: **請求画面に合算請求先メールの入力と「会社宛合算メール作成」ボタン**(オーナー要望 2026-10-10)。メールは blur/Enter で棟の文書 `billing.recipientEmail` へ保存(1 件・形式検査・小文字化・不正なら保存しない `normalizeRecipientEmail`)。ボタンは教室ごとの「メール作成」と同じハイブリッド(OAuth 設定済みなら合算請求書PDF添付の Gmail 下書き・未設定なら PDF ダウンロード＋作成画面・CC は運営控え)で、宛先未設定・合算 0 教室では押せない。準備記録を `billingMonths/{月}.companyInvoice` に残し「準備済 日時 → 宛先」を表示。「会社宛合算請求書PDF」はダウンロードだけに変更(メールは新ボタンへ)。請求画面だけの変更なので staging は省略(オーナー指示)。テスト: normalizeRecipientEmail 2・配線 3。確認リスト bl-2 を第41版に追加(版据え置き) (src/utils/companyBilling.ts, BillingAutomationScreen.tsx, billingStore.ts, docs/spec-multi-tenant.md §13-2b)

- docs: CLAUDE.md の標準フローに「請求画面(/billing・開発者専用)だけの変更は staging 実機確認を省いて本番へ直接出してよい」を追記(オーナー指示 2026-10-10・自動テストと rules テストは省かない)

## v1.5.583 (2026-10-10)

- feat: **請求画面に教室ごとの「合算」チェックと合算請求先名の編集**(オーナー要望 2026-10-10「テスト教室 140 人・開発用教室 144 人(0 円)は合算に表示したくない」)。表の「合算」列で外した教室は会社宛合算請求書・サマリーの「会社宛合算（税込）」・「全社」タブの合算から外れる(教室宛の請求書・保存・教室ごとの金額は不変)。保存先は棟の文書 `billing.excludedClassroomIds`(未保存の会社は登録済みの検証用教室=開発用教室・テスト教室を既定で除外し、チェックを触ると配列で保存)。合算請求先名は入力欄(blur/Enter で `billing.recipientName` へ保存・宛名は「<請求先名> 御中」・空なら会社名)。rules: 棟の文書の `billing` を変えられるのは請求許可者だけ(`workspaceBillingUnchanged()`・教室追加時の merge は従来どおり)。`listBillingWorkspaces` も除外一覧を返す(functions)。テスト: companyBilling +4・画面 +3・パリティ +2 行・rules +3(計 45 緑)。確認リスト bl-1 を第41版(v1.5.582 据え置き)に追加 (src/utils/companyBilling.ts, BillingAutomationScreen.tsx, billingStore.ts, functions/src/billingWorkspaces.ts, firebase/firestore.rules, docs/spec-multi-tenant.md §13-2b, docs/firebase-backend.md)

## v1.5.582 (2026-10-10)

- fix: **請求許可フラグの自己付与を rules で禁止**(regression-reviewer 所見 2026-10-10・P-11 ④)。members は developer なら書けるため、許可外の developer が自分の会員文書に `billingAllowed: true` を書くと請求データを読めるようになる穴があった。`members/{uid}` の create/update に「`billingAllowed` を変える書き込みは請求許可者(isBillingDeveloper)だけ」(`billingAllowedUnchanged()`)を追加(他の会員文書の書き込みは従来どおり・rules テスト 3 件追加・計 42 緑)。併せて「全社」タブの生徒数を恒久記録があれば記録値にし(`buildCompanyInvoiceFromRecords` に ledgerEntry・テスト 1 件)、`provision-workspace.mjs` の `--developer-uid` を英数字と `_ -` に限定、`toWorkspaceUser` が `billingAllowed` の undefined キーを作らないことを source-scan で固定 (firebase/firestore.rules, firestore.rules.test.ts, BillingAutomationScreen.tsx, tools/provision-workspace.mjs, workspaceStore.billingAllowed.test.ts, docs/spec-multi-tenant.md §13-4)

- docs: **2 社目受け入れ準備 P-6/P-7/P-8** runbook `docs/runbooks/company-onboarding.md`(決めること・前提チェック・staging 予行・本番の workspace 新設・リポジトリ登録・サイトと secret・配信・教室作成・開発用教室の台帳登録(P-6)・初期データの取込と個人情報の受け渡し(P-7)・仕上げ・ロールバック・請求許可者の第 2 段)。初期データの Excel 雛形 `docs/runbooks/company-onboarding-template.xlsx`(生成 `tools/build-company-onboarding-template.mjs`・列名は基本データ取込と同一でテストが同期を検査)。進行中テーマ台帳の 2 行を更新(残り = P-9 予行演習・P-0・④ 第 2 段)。計画 §8 に実装済みを記録

- feat: **2 社目受け入れ準備 P-5/P-12(workspace 新設ツール)** `tools/provision-workspace.mjs`: `--project`・`--workspace` 必須、命名規則(英小文字と数字・3〜16 文字)、`main` と既存キーは拒否(create-only 前提つき PATCH)、本番は `--confirm <会社キー>`、書き込み先は棟の文書と オーナーの developer 会員の 2 文書だけ(http ガード・spec §6-2)。会社名・ブランド名・請求先・標準単価を棟の文書へ(P-11 ①の形)、会員に `billingAllowed: true`(P-11 ④)。`--dry-run` で文書を表示。テスト 9 件
- feat: **2 社目受け入れ準備 P-11(会社宛の請求・spec-multi-tenant §13)**。①棟の文書 `workspaces/{key}` の `companyName`/`brandName`/`billing.{recipientName,recipientEmail,standardUnitPrice}` を読み、単価を **保存済み行 > 教室 studentUnitPrice > 会社標準単価 > 300 円** で決める(`resolveBillingUnitPrice`。main は標準単価が無く出力不変)。②請求画面「この会社」タブに**会社宛合算請求書PDF**(表示中の全教室を 1 通・宛名は請求先 御中・番号 `INV-YYYYMM-<会社>-ALL`・税は合算に 1 回・請求先メールがあれば Gmail 作成画面)。教室宛の請求書・保存は無改変。③**「全社」タブ**＝新設 callable `listBillingWorkspaces`(自分が developer の workspace だけ・読み取りのみ)で列挙し、各社の保存済み請求行と恒久記録の有無を読んで会社宛合算を一覧(他社の名簿は読まない)。④請求の許可者を **developer かつ(会員文書の `billingAllowed` または 従来のメール固定)** の 2 経路に(rules `isBillingDeveloper` と `isBillingAllowedUser` を同時に変更・メール固定は第 2 段で撤去)。`WorkspaceUser.billingAllowed` を members から読む。テスト: companyBilling 11・companyInvoiceHtml 3・billingWorkspaces 4＋パリティ 6・画面 7・rules 3 (src/utils/companyBilling.ts, companyInvoiceHtml.ts, invoicePdf.ts, src/integrations/firebase/billingStore.ts, studentCountLedger.ts, workspaceStore.ts, src/components/billing/BillingAutomationScreen.tsx, functions/src/billingWorkspaces.ts, functions/src/index.ts, firebase/firestore.rules, docs/firebase-backend.md)

- feat: **2 社目受け入れ準備 P-3(Hosting multi-site)**。会社ごとの Hosting サイト一覧 `tools/company-sites.json` を正本に、`.firebaserc` の hosting target 名を会社キー(`main`)に、`firebase.json` の hosting を会社ごとの配列にした(整合は `company-sites.test.mjs` で検査)。**配列化により `--only hosting` だけだと全会社のサイトへ同じ dist が出る**ため、既存の自動デプロイ・staging・`tools/deploy-firebase.mjs` は `hosting:main` を明示(計画の「既存ワークフロー無改変」はこの 1 語だけ例外)。`verify-firebase-hosting.mjs` は `--company` で一覧から URL を引き(`resolveSiteUrl`・未登録は例外)、`uptime-check.mjs` は `monitor: true` の会社の本番サイトを全部監視する(`buildTargets`)。既存サイトの URL・配信内容は不変 (tools/company-sites.json, company-sites.mjs, verify-firebase-hosting.mjs, uptime-check.mjs, .firebaserc, firebase.json, deploy-firebase-hosting.yml, deploy-staging.yml, docs/spec-multi-tenant.md §12-1, docs/runbooks/monitoring.md)
- feat: **2 社目受け入れ準備 P-4(会社ごとの配信 CI)** `.github/workflows/deploy-company-hosting.yml`(手動・入力 = 会社キーと配信先・secret `FIREBASE_WEB_ENV_<会社キー>` / `STAGING_FIREBASE_WEB_ENV_<会社キー>`・`--only hosting:<会社キー>`・bump なし・functions/rules なし)。前提検査 `tools/company-deploy-guard.mjs` が命名規則・main の拒否・プロファイル登録(P-1)・サイト一覧/.firebaserc/firebase.json(P-3)・secret の env の一致(workspace/会社キー/projectId・local でない)を fail-closed で検査する(テスト 6 件) (docs/spec-multi-tenant.md §12-2)

- feat: **2 社目受け入れ準備 P-1(プロファイルの会社別選択)**(計画 docs/plan-2026-09-18-second-company-onboarding.md §3・オーナー指示 2026-10-10「計画通り着手」)。会社ごとの値を `src/company/profiles/<会社キー>.ts` に置き(登録簿 `profiles/index.ts`・型と既定値は `profileTypes.ts`)、`src/company/profile.ts` は env `VITE_COMPANY_KEY`(無ければ `VITE_FIREBASE_WORKSPACE_KEY`・どちらも無ければ main)で 1 社を選ぶ。**未登録のキーは例外(fail-closed)**・両 env の食い違いも例外(会社 B のプロファイルで会社 A に接続する混線の防止)。同じ規則を `vite.config.ts` の `resolveCompanyKeyForBuild` がビルド開始時に検査し `profiles/<キー>.ts` が無ければビルド失敗。D-6: `displayName` を会社名「株式会社アーチ」にし `brandName`「スクールIE」を新設(どちらも画面に出ない)。**main を選ぶと現行の出力と完全に同一**(profile.test.ts で固定・テスト 11 件＋ profileBuildGuard.test.ts 4 件) (src/company/profile.ts, profileTypes.ts, profiles/main.ts, profiles/index.ts, vite.config.ts, docs/spec-multi-tenant.md §11-1)
- feat: **2 社目受け入れ準備 P-2(タブ名を「コマ表アプリ_教室名」に)**(オーナー確定 2026-09-18 D-7・§2-A 影響 1 承認済み)。`document.title` を `<アプリ名>_<場面>` の形に統一(`appDocumentTitle`): 教室「コマ表アプリ_緑が丘校」・開発者画面「コマ表アプリ_開発者画面」・ログイン前「コマ表アプリ」。旧形「<教室名> | コマ表アプリ」の字面へ戻さないことを wiring テストで固定。日程表タブは対象外。確認リスト mc-1 を追加し第41版 v1.5.582 へ (src/App.tsx, src/company/profile.ts, roleLabels.wiring.test.ts, verificationChecklist.ts)

## v1.5.581 (2026-10-07)

- docs: 進行中テーマ台帳から `holiday-return-manual-added` を削除（完了: v1.5.579 で全教室へ反映・確認 hm-1〜hm-4 OK・室長への回答は開発者画面で解決済み〔`resolvedAt` 2026-10-07 11:44Z〕・Issue #73 をオーナー指示でクローズ）。既知の限界 3 件は Issue #74 で継続 (developmentStatusLedger.ts / docs/plan-2026-10-07-holiday-return-manual-added.md)

## v1.5.580 (2026-10-07)

- docs: 確認リスト第 40 版（v1.5.580）: 第 39 版の結果（受付 20261007-114407125-114ac7b6）で hm-1〜hm-4（休日設定×手動追加・Issue #73）がすべて OK → 外す。進行中テーマ台帳の `holiday-return-manual-added` を「オーナー判断待ち（室長への回答・#73 クローズ）」へ。計画書 §7 に確認結果を追記 (verificationChecklist.ts / developmentStatusLedger.ts / docs/plan-2026-10-07-holiday-return-manual-added.md)

## v1.5.579 (2026-10-07)

- feat: **休日設定で手動追加の通常・増コマ・振替も未消化振替へ、手動追加の講習も未消化講習へ返す**（日大前校の質問 Issue #73「10/12 を休日設定にしたが、未消化振替に入っている生徒と入っていない生徒がいる」→ 入っていない生徒は曜日変更を「旧曜日の通常授業を削除＋新曜日に手動追加」で運用しており、手動追加は在庫を経由していないので返さない仕様だった。オーナー確定 2026-10-07: A 全教室展開（フラグ無し）／B 手動追加の講習も返す／C 仕様反映可・INV-06・計画書 `docs/plan-2026-10-07-holiday-return-manual-added.md`）。§B-3「休み」と同根拠（日程表の実績カウントは `manualAdded` を除外しないので、休日で消えた分を返さないと 1 コマ消える）で休日設定を「休み」に揃える。`reconcileHolidayDeskStockReturns` に `includeManualAddedLessons`（既定 false）を足し、**休日設定の呼び出しだけ** true（手動追加の通常・増コマ・`makeupSourceDate` の無い振替＝当日 origin・控え `kind:'makeup'`／手動追加の講習＝未消化講習 +1・控え `kind:'lecture'`。講習期間の無い旧データと体験は返さない）。全コマ削除・丸ごと振替の振替先処分・テンプレ保留の採用は既定のまま返さず希望回数 −1 も不変。解除は既存の `makeup`/`lecture` 経路で対称に巻き戻る（解除側の会計は不変。旧記録＝控え `none`＋手動追加は据え置き・過去の休日に遡及しない）。**兄弟監査**: 解除で席へ戻す手動追加の通常授業は再マージ抑止のキーを返さない（手動追加はテンプレの出現ではない。返すと同じ席のテンプレ授業の「削除」の抑止が外れて二重に出る・INV-12/INV-03）。確認リスト第 39 版 hm-1〜hm-4（版は v1.5.578 据え置き）・進行中テーマ台帳・spec-makeup-stock §B-2-2b 表の分割/§B-2-2c/§B-3/§3・spec-lecture-stock §4-2/§4-3（欠席・欠席解除の manual 列が §B-4 と食い違っていたのも是正）・spec-invariants INV-06 を更新。**regression-reviewer 監査を反映**: M-1 手動追加の origin は時限つき（時限なしは同じ日のテンプレ自動 origin・同じ日の 2 件と畳まれ残 1 になり #73 が再発。実際の残数で固定 T-4b）／M-2 出席・振無休にした「別日へ動かした手動追加の振替」も振替元日＋時限で返す／L-1 講習判定を `shouldReturnLectureStockOnAbsence` に統一／L-3 解除の別日探索は手動追加を候補にしない／L-4 フラグ `transferSourceRestDisplay` OFF の本番 3 教室では解除で巻き戻らず返した分が未消化に残る（テンプレ授業と同じ従来の挙動）を仕様に注記。既知の限界 M-3（名簿外の手動追加のキー不一致）・兄弟 M-4（休み解除の抑止キー）・§B-3 の休みも時限なし、は Issue で追う (ScheduleBoardScreen.tsx `reconcileHolidayDeskStockReturns` `handleToggleHolidayDate` `computeHolidayReleaseRestoration` `findHolidayReleaseMakeupConsumption` / inv06-holiday-stock-reconciliation.matrix.test.ts T-1〜T-6c・T-4b / inv06-holiday-record-retention.matrix.test.ts (n)〜(u) / holidayReleaseRestoration.wiring.test.ts / verificationChecklist.ts / developmentStatusLedger.ts)
- docs: 休日設定で手動追加のコマも未消化振替へ返す仕様変更の計画書を追加（#73 日大前校の質問の調査結果・現行仕様の非対称(§B-3 休みは返す／休日設定は返さない)・変更案・判断3点・実装/テスト手順・実行記録。`docs/plan-2026-10-07-holiday-return-manual-added.md`・計画ブランチ `claude/bold-meitner-fyukbc` から取り込み）

## v1.5.578 (2026-10-03)

- fix: **テンプレで生徒を別の時限へ移すと移動元・移動先の両方に出る**（オーナー報告 2026-10-03・重大バグ・**開発用教室のみ**＝フラグ `templateDiffApply`・INV-12 / INV-02・spec-template-behavior §H Q36）。原因: 盤面で同じ日の中で手で動かした通常授業の写し（`moved_…` 授業＝`sameDayMoveSourceDate` がその日。同一コマ内の机替えにも付く）が Q22 の「手入力の印」として残り、新テンプレが同じ生徒×科目を別の時限に置いても外れなかった（旧方式〔上書き〕では反映日以降が全消去されるので写しは残らなかった＝本番 3 教室では起きない。本番 3 教室の実データも読み取りで照合し、この形の二重配置は無し）。修正: 写し（手動追加でない regular で同日移動／元の日付へ戻したもの）は、新テンプレが同じ日の別のコマに置く（superseded）／テンプレがその日にその生徒×科目を持たない（stale）／写しの席を新テンプレの別の生徒が埋める（collided＝その他欄「まだ通常同士なのに保留扱い」）のどれかなら**テンプレに合わせて外し、写しを作った移動の抑止キーも外して**テンプレの授業を元の位置へ戻す（`computeTemplateDiffApplyForBoard` が管理セルを作り直して反復・`stripSameDayMoveCopies` / `resolveSameDayMoveCopyKeysToRemove`）。テンプレがその日に持つが抑止で置かれておらず席もぶつからない写しは従来どおり残す（手で動かした先が勝つ）。確認文・保存後に「同じ日の中で手で動かしていた通常授業 n名はテンプレの位置に合わせます」。保存は `removedSuppressedRegularLessonOccurrences` を抑止から取り除く。旧版（〜v1.5.577）が作った保留の下段の写しも同じテンプレの再保存で片づく (templateDiffApply.ts / ScheduleBoardScreen.tsx `computeTemplateDiffApplyForBoard` `handleSaveRegularLessonTemplateByDiff` / templateDiffApply.test.ts / inv02・inv12 マトリクス)
- fix: 上の Q36 に regression-reviewer の INV 監査（INV-02 / INV-06 / INV-12 / INV-13）を取り込み。**H-1** その日に会計を持つ記録（休み・振無休・出席）が残る生徒の授業は写しと見ない（在庫から振替を元の日付に置いた形〔regular＋`makeupSourceDate`＝その日〕と区別できず、外すと振替が消え・休みのキーが外れて休んだコマに通常授業が湧き・在庫が狂っていた）。**H-2** 写しを外すときはその日のその生徒×科目の抑止キーをすべて外し（移動元ラベルから 1 本だけでは往復・多段の移動で別の時限のキーが残り、通常授業がどこにも無くなった）、外した写しの通常授業が最終結果で生きていなければその写しは外さずに計算し直す事後条件を追加（移動先に同じ生徒の振替が居て Q21-11 が置かない形で黙って消えていた）。**M-1** 抑止から取り除くキーは実際に外した写しの分だけ。**M-2** 席ごとの「手入力データを採用」で押した席が戻れないとき、もう一方の席に下段が残るなら机ごとの形へフォールバックしない（隣の席の下段まで戻していた）。**L-1** 記録を席へ入れる順を出席 → 休み・振無休 → 表示専用に（休みの記録が先に空き席を取ると出席が下段へ追い出され、保留中は日程表・給与から消えた）。**M-3** 旧形式（〜v1.5.577）が下段に入れた欠席記録の保留をマトリクスに旧形式の行として残す。INV-05（希望回数）は不変 (templateDiffApply.ts `isRevertibleCopy` `sortStatusItemsForSeating` / ScheduleBoardScreen.tsx `runTemplateDiffApplyWithCopyReverts` `hasLiveRegularOnDate` `planTemplatePendingAdoptExisting` / templateDiffApply.test.ts / templatePendingResolution.test.ts / inv06・inv13 マトリクス)
- feat: **休み・振無休の記録は席の空白と同じ扱い（実績は保持）**（オーナー指示 2026-10-03「生徒 1 欄は生徒Aを休み→そこに生徒Bの振替を入力していた形跡なので、休みデータは保持したまま手入力データを自動採用したい」・**開発用教室のみ**・INV-06・§H Q37）。差分反映の席計画（`reservedSeats`）で席を確保するのは出席の記録だけにし、休みの記録の席に置いた振替などは 1 行で残す（記録は同じ席番号に残り、日程表の「休」・在庫は不変＝盤面の通常操作「休みにした席へ振替を置く」と同じ形）。1 行への合流（Q28）でも、上段の生徒を休み・振無休にした席は空席と同じ＝下段の生徒がその席へ戻る（旧 Q34-9「休み・振無休は記録が席に残るので戻らない」を改定）。席不足で下段へ退避する会計記録（Q21-10）は出席だけになった (templateDiffApply.ts `isAbsenceRecordStatus` `isSeatReservingStatus` `occupancyForStudents` / inv06・inv13 マトリクス)
- fix: **保留メニューの「テンプレ授業を採用」「手入力データを採用」を押した席だけに**（確認リスト v1.5.577 その他欄「生徒 1 の手入力データ削除を操作しているのに生徒 2 の生徒名が説明欄に出る」「生徒 1 の手入力データを採用したのに生徒 2 の既存データが生徒 2 のテンプレを上書きしている」「完全に独立させて」・**開発用教室のみ**・INV-13 / INV-12・§H Q26-10）。`computePendingDeskResolution` の adopt-template / adopt-existing に `lowerIndex` を渡し、その席の下段だけを捨てる／机へ戻す。もう一方の席の下段は保留のまま（確認文に出す名前もその席の分だけ）。`lowerIndex` 無しは机ごと（旧来・一括操作の予備） (templatePendingResolution.ts `splitTemplatePendingLowerSeat` `clearTemplatePendingLowerSeatForAdopt` / ScheduleBoardScreen.tsx `planTemplatePendingAdoptExisting` / templatePendingResolution.test.ts / templatePendingBoard.wiring.test.ts)
- fix: 生徒日程表の「休」のコマに振替先の日付を出さない（オーナー指示 2026-10-03「下の振替欄に日付データは入っているので」・振替欄が元コマ起点の行を持つフラグ `transferSourceRestDisplay` ON の教室＝開発用教室だけ。OFF の本番 3 教室は従来どおり） (scheduleHtml.ts `renderStudentCellCard` / scheduleHtml.test.ts)
- docs: 確認リスト第 38 版（v1.5.578）: OK 済みの tp-26〜tp-29 を外し、tp-31（時限を移した生徒が移動先だけに出る）・tp-32（机替えした通常授業は保留にならずテンプレの机へ）・tp-33（休みの席の振替を自動採用・記録は残る）・tp-34（日程表の「休」に日付なし）・tp-35（採用は押した席だけ）を追加。進行中テーマ台帳・spec-template-behavior（Q36・Q37・Q26-10・Q22/Q28/Q34 の改定・決定記録 2026-10-03）・spec-invariants（INV-02 の印の例外・INV-06/INV-12/INV-13 の注記）を更新 (verificationChecklist.ts / developmentStatusLedger.ts / docs)

## v1.5.577 (2026-10-02)

- feat: テンプレ差分反映の保留(2 行・緑)の**操作制限を席単位に**(オーナー回答 2026-10-02「席単位にする」・確認リスト v1.5.576 tp-19 メモ「ぶつかっていない生徒の実績をいれて再度クリックすると、重複生徒のメニューがでてしまう」・Issue #72・**開発用教室のみ**＝フラグ `templateDiffApply`・INV-12 / INV-13・spec-template-behavior §H Q34-12)。純関数 `isTemplatePendingSeatLinked`(下段のある席、または上段の生徒が下段の生徒と同じ生徒の席＝「手入力データを採用」で取り下げられる席)が真の席だけ、出席不可(Q27)・上段メニューの制限(Q26-2)・空席クリック→保留メニュー(Q26-9)・移動/D&D/日程表 D&D/在庫からの配置の着地不可(Q26-5・`resolveTemplatePendingLandingBlock` に seatIndex)を当てる。関わらない席は 1 行の席と同じ。講師欄のロックは机単位のまま。関わらない席に置いた生徒が下段と同じ生徒なら、その後の「手入力データを採用」は合流規則(同じ机なら `both-rows-live`・別の机なら Q26-4)で止まる(INV-12 は不変)。**regression-reviewer H-1(INV-02 / INV-06 / INV-13)**: 席単位化で下段の無い席への「手入力データを移動」が通るようになったが、旧経路(下段を一時的に机の中身にして computeStudentMove → 元の机で上書き)では同じ机へ移した生徒が盤面から消えて振替の残数が増えていた → 同じ机は上段のその席へ戻して合流規則で 1 行へ(別日移動の通常授業はテンプレ授業の机に同居できないので止める)。狭い画面の帯「保留 n」は下段のある席ごとに出す(2 つ目の席にも届く)。上段メニューの「保留を片づける」は押した席に下段があればその席を対象にする(M-2) (templatePendingResolution.ts / ScheduleBoardScreen.tsx `resolveTemplatePendingSeatAt` / templatePendingResolution.test.ts / templatePendingBoard.wiring.test.ts)
- fix: 丸ごと振替した日に置かなかった生徒(Q35)の**希望回数を −1**(オーナー回答 2026-10-02「希望回数も補正して(盤面の回数と同じ思想)」・INV-05・§H Q35-8)。差分反映が「既存を採用」と同じ判定(`resolveAdoptExistingCountAdjustments`＝保存後の同じ日の実配置に同じ生徒×科目が残らなければ)で対象を `wholeDayTransferCountAdjustments` に返し、保存(`handleSaveRegularLessonTemplateByDiff`)が単発削除と同じ `resolveDeletedStudentCountAccounting` で積んで publish にも載せる。確認文・保存後メッセージに「（希望回数 −1: n名）」。同じテンプレの再保存では増えない。同じ生徒×科目×日付の抑止キーが別の時限に保存前からある生徒(丸ごと振替の処分で −1 済み・時限だけ変えたテンプレ)は −1 しない(二重計上の防止・regression-reviewer M-1)。振替元の日にも置かない判断はオーナー追認(§H Q35-5) (templateDiffApply.ts / ScheduleBoardScreen.tsx / templateDiffApply.test.ts)
- style: 保留の席のメニューを **4 択だけ**に(確認リスト v1.5.576 その他欄「このメニューがわかりにくい。まず選択肢として テンプレ授業を採用／手入力データを採用／手入力データを削除／手入力データを移動 だけを表示して」)。上段・下段の一覧と説明文を消し、押した席の下段(`lowerIndex`・帯や下段のクリックから渡す。上段メニューの「保留を片づける」からは下段のある最初の席)を対象にする。確認ダイアログの文言も「テンプレ授業／手入力データ」に合わせた (ScheduleBoardScreen.tsx / App.css / templatePendingBoard.wiring.test.ts)
- style: テンプレ編集画面の見出し行(題名・反映開始日・机数)を廃止し、反映開始日の日付入力(カレンダー付き)をツールバーのボタン行の「エクセル取込」の右に置いた(オーナー指示 2026-10-02「列のデータと下のボタン類を 1 行表示して。反映開始日をエクセル取込ボタンの右側に。机数は入れなくていい」)。データ・保存経路は不変(`template-effective-start-date` の testid はそのまま) (BoardToolbar.tsx `templateEffectiveStartDate` / ScheduleBoardScreen.tsx / App.css)
- chore: 確認リストを第 37 版 v1.5.577 へ。第 36 版の結果(受付 20261002-045333221-35108a3e)で OK の tp-19/tp-22/tp-24/tp-25 を外し、tp-26(席単位の操作)・tp-27(希望回数)・tp-28(4 択メニュー)・tp-29(テンプレ編集の 1 行化)・tp-30(講習の重複は緑になる＝質問への回答)を追加。進行中テーマ台帳・spec-template-behavior(Q26-2/Q26-9 注記・Q30・Q34-12・Q35-8・決定記録 26〜28)・spec-invariants(INV-02/INV-12 担保状況)を更新 (verificationChecklist.ts / verificationChecklist.test.ts / developmentStatusLedger.ts / docs)

## v1.5.576 (2026-10-02)

- fix: テンプレ差分反映の保留(2 行・緑)の見せ方を**席ごと**に(確認リスト v1.5.573 tp-19 要改善「生徒 1 のほうも 2 行の保留表示になっている…生徒 1 と生徒 2 の保留状態がリンクしてしまっている」・その他欄「通常同士なのに 2 行で保留となっているのがまだある」・Issue #72・**開発用教室のみ**＝フラグ `templateDiffApply`・INV-13 / INV-03・spec-template-behavior §H Q34-11)。下段に中身(生きている生徒・出欠記録・メモ)の無い席は下段を描かず緑にもしない(テンプレがそのまま入った 1 行の席)。帯「保留 n」は下段のある最初の席へ。保留の机の席には上詰めの印 `sa-pending-desk` を付けて 1 行の席と 2 行の席で上段の高さを揃える(PDF の複製からは下段・緑と一緒に外す)。机の番号・講師欄の緑と上段の生徒メニューの制限(Q26-2/Q27)・講師ロック・空席クリック(Q26-9)・着地不可(Q26-5)は机単位のまま(保留マップのキーは机 ID。席単位にするかはオーナー判断待ち・wiring テストの it.todo)。文字サイズ合わせの effect の依存に保留マップを足した(下段の削除で保留マップだけ変わるとき上段のサイズを合わせ直す・regression-reviewer 低-4) (BoardGrid.tsx / templatePendingResolution.ts `hasTemplatePendingLowerSeatContent` `resolveTemplatePendingBandSeat` / pdf.ts / App.css / templatePendingBoard.wiring.test.ts / templatePendingResolution.test.ts)
- style: 保留の下段を上段と同じ文字スタイル・サイズで描く(その他欄「保留の 2 行目も文字サイズや表示方法はテンプレと同じテキストスタイル、サイズにして。醜い」)。下段を上段と同じ構造(名前行＋学年科目行・振)等の種別記号・学年・科目・振替元の日付・講師の★)と同じクラスで描き、盤面の文字サイズ合わせ(`fitStudentNameAndDetailTextForBoard`)が同じ席の上段と下段を別々に合わせて小さい方へ揃える(1 席分の合わせを `fitStudentInnerText` へ切り出し)。旧 10px の 1 行ラベル(`.sa-pending-lower-detail`)は廃止。INV-13(下段は盤面専用・PDF の複製からは外す)は不変。振る舞いテスト(jsdom で幅を文字サイズ依存にして、保留でない席は従来どおり・保留の席は上段と下段が小さい方に揃う) (BoardGrid.tsx / App.css / templatePendingBoard.wiring.test.ts)
- fix: 保留の机のメニューと講師メニューが画面下で見切れて下のボタンを押せなかった(その他欄「クリックメニューの下の方が画面から見切れてクリックできない」)。固定の推定高さ(420px / 260px)でなく ResizeObserver の実測サイズで画面内にクランプする(`usePopoverMeasuredSize` ＋ 純関数 `resolveMeasuredPopoverPosition`・生徒メニューと同じ流儀。画面より背が高いときは上端に寄せ、ポップアップ自身の max-height/overflow でスクロール)。INV 該当なし(レイアウトのみ)。**講師メニューの位置は全教室に効く**(クリック位置からの余白が 10→8px・上端の最小が 24→8px の数 px の違いだけ) (ScheduleBoardScreen.tsx / ScheduleBoardScreen.test.ts)
- fix: 丸ごと振替した日(日単位抑止 `TEMPLATE_TEACHER__DAY__` のある日＝振替元・振替先)は、テンプレ差分反映で**テンプレの生徒を置かず振替を優先**する(確認リスト v1.5.573 tp-22 要改善「生徒を変えたときも丸ごと振替した日は重複とせず、振替を優先として。テンプレの生徒を変えなかったときとテンプレの生徒を変えたときが丸ごと振替先では同じ扱いがいい」・Issue #72・**開発用教室のみ**＝フラグ `templateDiffApply`・INV-01 / INV-02 / INV-03 / INV-12〔INV-05 / INV-06 はオーナー判断待ち・Q35-5 / Q35-8〕・spec-template-behavior §H Q35)。テンプレの生徒を変えなかったときは row-scan の抑止で元から居ないので、変えたとき(新しい生徒には抑止キーが無い)も同じく置かない(`computeTemplateDiffApply` の手順 0)。置かなかった生徒には Q21-11 と同じ抑止キーを積んで再マージの不動点を保ち、机の形も Q21-11 と同じ(抑止 → 足場講師 strip)。件数は重複と分けて `wholeDayTransferSkippedStudents` に数え、確認文「丸ごと振替した日はテンプレの生徒を置かず振替を優先 n名」・保存後メッセージに出す。再マージ(フラグ OFF＝本番教室)の出力は変えない。生きている生徒が残る机の講師は既存のまま(v1.5.573〜575 がテンプレの講師に置き換えた manual でない講師も外さない。Q21-9 をそのまま当てると再保存で振替の机が講師なしになる・regression-reviewer 中-1・Q35-7)。INV-12 マトリクスに「A → D に変えても D は 0 か所・振替は 1 行・保存 → 再マージでセル丸ごと不変」1 行(修正前は落ちる)、L-7 兄弟 1 の 2 行は B が Q35 で外れる形へ assert を改定(不動点の assert は不変)。純関数テスト 8 件(変えたとき／変えなかったときと同じ形／講師だけ替えた tp-22 の操作／丸ごと振替でない日は従来どおり保留／振替元の空の机にも置かない／manual でない講師も残る／v1.5.575 までの保留の机の再保存で 1 行に戻り講師が残る〔INV-12 マトリクスにも 1 行〕／同じテンプレで 2 回保存しても不変＝INV-03)。INV-05(置かなかった生徒の希望回数)・INV-06(振替元を後で休日にしたときの自動 origin)は it.todo でオーナー判断待ち (templateDiffApply.ts / templateDiffApply.test.ts / inv12-placement-uniqueness.matrix.test.ts / docs/spec-template-behavior.md / docs/spec-invariants.md)
- chore: 確認リストを第 36 版 v1.5.576 へ。第 35 版の結果(受付 20261002-031208925-c9dbe6ee)で OK の tp-17/tp-18/tp-20/tp-21/tp-23 を外し、要改善の tp-19(席ごとの表示)・tp-22(丸ごと振替した日の Q35)を同じ id で書き換え、その他欄の確認 tp-24(下段の文字スタイル)・tp-25(メニューの位置)を追加。q-1〜q-6・tp-15 は結果待ちのまま。進行中テーマ台帳のテンプレ差分反映の行を更新(残る判断=上段メニューの制限を席単位にするか) (verificationChecklist.ts / verificationChecklist.test.ts / developmentStatusLedger.ts)

## v1.5.575 (2026-10-01)

- fix: v1.5.574 の INV 監査で残した L-7 の兄弟 3 件を実テストにして対処(Issue #72・**開発用教室のみ**＝フラグ `templateDiffApply`・INV-02 / INV-03 / INV-12)。①丸ごと振替の日(足場講師を置かない日)は、再マージが「抑止 → 足場講師 strip」の順で当てるのに、Q21-11 は strip 後のテンプレから生徒を外すため、空けた机に講師名が残り保存直後の再マージで消えていた → Q21-11 で全員外した机にも同じ順で strip を当てる(机 1 つ分の形を共通関数 `stripTemplateScaffoldTeacherDesk` へ一本化し、再マージの `stripTemplateScaffoldTeachers` と共有。strip を当てた日かは共通の準備 `applyManagedCellSuppressions` が返す・再マージの出力は不変＝本番教室の挙動は変わらない)。②再マージは講師だけの管理机を「同じコマに同じ講師名が居れば足さない → 先頭の空き机へ置き直す」ので、講師名が重なる講師だけの机(講師のいない行＝「講師未割当」が 2 本・同じ講師が 2 机)が空くと保存直後に講師の机がずれていた(Q21-11 でも保存前からの抑止でも起きる・regression-reviewer の反例) → 机をまたぐ計算なので差分反映に写さず、差分反映の入口 `computeTemplateDiffApplyForBoard` が保存結果の反映日以降へ再マージの重ね合わせ(`overlayPreparedManagedCells`)そのものを保存と同じ抑止で 1 回当てる(`settleTemplateDiffWeekWithRemerge`・反映日より前は参照ごと不変＝INV-10・既存の差分反映テストの結果は不変)。③保留中の再保存で下段が 1 行に戻る経路は修正前から不動点だったのでロックとして固定。INV-12 マトリクスの todo 3 件を実テスト 7 行へ(①2 行・②3 行・③1 行・既存の形 1 行。①②は修正前に 4 件落ちる)・配線/形のテスト・純関数だけで①が再マージと同じ形になるテスト(二重の守り)。入口の当てで INV-02 マトリクスの既知の穴(QR/手置き/削除記録の講師と同名の足場講師が別の机に来ると保存直後に外れる・2026-09-29 R-3 の todo)も解消したので実テストへ置き換え・spec-invariants の INV-02/INV-12 担保状況・確認リスト tp-22/tp-23。最終レビュー(ランダム盤面 8000 通りで保存結果＝再マージ結果を確認)で見つかった settle 以前からの既知の穴 2 件(上段が空のまま残った保留の机の講師が同名講師で外れる＝INV-13／明示の抑止キーを持たない振替が保留の下段へ移ると振替元の通常授業が湧く＝INV-06)を各マトリクスの it.todo と担保状況に記録 (inv13-template-pending-scope.matrix.test.ts / inv06-makeup-absence-stock.matrix.test.ts / templateDiffApply.ts / ScheduleBoardScreen.tsx / templateDiffApply.test.ts / inv12-placement-uniqueness.matrix.test.ts / inv02-manual-edit-persistence.matrix.test.ts / docs/spec-invariants.md / verificationChecklist.ts)

## v1.5.574 (2026-09-30)

- fix: テンプレ差分反映の Q21-11(同じコマの別の 1 行の机に生きている生徒を上段に置かない)で生徒を全員外した机が講師だけの机になると、保存直後の再マージで `teacherAssignmentTeacherId` が外れ、保存結果が再マージの不動点になっていなかった(講師名は同じ・置き換え/残すの両経路・v1.5.573 の席ごとの突き合わせで起きやすくなった。regression-reviewer L-7・Issue #72・**開発用教室のみ**＝フラグ `templateDiffApply`・INV-02 / INV-03 / INV-12)。全員抑止の机の形(講師名は残し、授業と講師の割り当て情報を外す)を共通関数 `buildFullySuppressedManagedDesk` へ一本化し、再マージの `suppressManagedStudentsInCell` と Q21-11 の `filterTemplateDeskStudents` の両方から呼ぶ(手写しの二重管理をやめる・再マージの出力は同じ形のまま＝本番教室の挙動は変わらない)。INV-12 マトリクスに「保存 → 再マージ 1 回でセル丸ごと不変」3 行(修正前は 2 件落ちる)＋残る兄弟 3 件の todo・配線/形のテスト 2 件・spec-invariants の INV-12 担保状況に追記・確認リスト tp-21 (templateDiffApply.ts / ScheduleBoardScreen.tsx / templateDiffApply.test.ts / inv12-placement-uniqueness.matrix.test.ts / docs/spec-invariants.md / verificationChecklist.ts)

## v1.5.573 (2026-09-30)

- feat: テンプレ差分反映の突き合わせを机単位から**席単位(生徒 1・生徒 2 を別々)**へ変更(確認リスト v1.5.572 その他欄のオーナー指示「生徒 1 と生徒 2 の重複は別々で処理して。そうすればテンプレ空白なら既存があれば自動で 1 行になるはず。また片方が通常同士なのに 2 行になることもない」・Issue #72・**開発用教室のみ**＝フラグ `templateDiffApply`・INV-02 / INV-12 / INV-06・spec-template-behavior §H Q34)。印のある机で中身が違うとき、テンプレのその席が空いている既存の生徒(印あり)は 1 行のまま残し、テンプレと同じ生徒×科目×種別は採用、同じ席がテンプレで埋まっている生徒だけ下段(緑)へ入れる。印のない旧テンプレの通常生徒は下段に入れず置き換える。もう一方の空いた席へはずらさない・机に残す会計記録の席を先に確保する(記録を上段の生徒の下に隠さない＝INV-06)・同じ生徒は同じ机に 2 人置かない(INV-12)・再マージで落ちる別日移動の通常授業は下段、は主セッション判断。保留中の再保存(Q29)も同じ規則で突き合わせ直し、上段に残した既存の生徒を落とさない。「既存を採用」は下段の生徒の元の席のテンプレ生徒と同じ生徒のテンプレ生徒だけ取り下げ(旧形式の保留は従来どおり全部)、上段の休み・移動・削除で下段の生徒の元の席が空けば両方の行に生徒がいても自動で 1 行へ戻す。確認文・保存後メッセージに「テンプレの空いた席に既存の生徒を残して 1 行にする n机」。回帰防止テスト(経路 14・INV-02 マトリクス「席ごと」21 行・INV-12 1 行。旧実装で 33 件落ちる)、講習の INV-06 マトリクスは席でぶつかる形へフィクスチャを直した(assert は同じ強さ) (templateDiffApply.ts `planTemplateDeskSeats` / `resolveAdoptExistingWithdrawSeats` / `computePendingDeskCollapse` / templatePendingResolution.ts / ScheduleBoardScreen.tsx / templateDiffApply.test.ts / templatePendingResolution.test.ts / inv02・inv06-lecture・inv12 の matrix.test.ts / docs/spec-template-behavior.md / docs/spec-invariants.md)
- fix: 席ごとの突き合わせの regression-reviewer 指摘に対応(Issue #72・開発用教室のみ・INV-02 / INV-06 / INV-12 / INV-13)。H-1: メモ・会計記録のある机で「既存を採用」が止まっていた(席ごとに戻すと枠があふれる)→ 同じ生徒の二重生存以外の失敗では上段のテンプレ生徒を全部取り下げてやり直す(v1.5.572 と同じ結果)。M-1/L-3: 取り下げた後の上段にテンプレ生徒が残らなければ管理授業を机固有の授業へ付け替えてから下段を戻す(別日移動の通常授業も戻せる・同じ行 id の管理授業が戻っても上書きで落ちない)。M-2: 確認文の「取り下げる生徒」を本体と同じ関数 `planTemplatePendingAdoptExisting` で決める(残した既存の生徒を出さない)・上段の見出しを「実配置」に。M-3: 上段の休み・振無休・別日移動は記録が席に残るので下段は戻らない、と仕様・コメントを実挙動へ合わせた(戻らないときの文言も「元の席が空いていない」に)。L-1: 全員採用の 1 行化でも会計記録が席に入らなければ 1 行にせず記録を下段へ(上段の生徒の下に隠さない)。L-2: `shouldSeatSurviveRemerge` の日付なし分岐を保守的(落ちる側)に直し、再マージの保持条件との parity テストを追加。L-4: Q21-11 の反復上限をテンプレの生徒数＋1 に。テスト追加(既存を採用のメモ/記録/残した生徒だけの上段/全部取り下げのやり直し・確認文・休みで戻らない・記録を隠さない・parity・INV-12 の 1 行・INV-06 講習の 1 席テンプレの 1 行) (templateDiffApply.ts / templatePendingResolution.ts / ScheduleBoardScreen.tsx / 各 test / docs/spec-template-behavior.md Q34-8〜10 / docs/spec-invariants.md)
- chore: 確認リストを第 35 版 v1.5.573 へ。第 34 版の結果(受付 20260930-024853040-0e2c42f6)で OK の a-4・tp-1〜tp-14・tp-16 を外し、要改善の tp-15「確認リストの保護者連絡の欄に入れて」は欄を保護者QR(休み連絡)へ移して q-6 の後に置いた。席ごとの突き合わせの確認 tp-17〜tp-20 を追加。進行中テーマ台帳のテンプレ差分反映の行を更新し、a-4 OK の「質問への回答」行を消した (verificationChecklist.ts / developmentStatusLedger.ts)

## v1.5.572 (2026-09-29)

- feat: テンプレ保存の差分反映＋保留(2 行表示)の第 1 段 (A)(Issue #72・**開発用教室のみ**＝機能フラグ `templateDiffApply` development-only・INV-02 / INV-06 / INV-13 / INV-10〔反映日より前は参照ごと不変〕/ INV-12〔同じコマの別の 1 行の机に生きる生徒は上段に置かない〕/ INV-01〔講師をテンプレに揃えても生徒は実際の机の講師 1 名にだけ出る〕)。フラグ ON の教室だけテンプレ保存が反映日以降を全消去せず、机ごとに突き合わせる(印の無い机だけ置き換え・印あり＋テンプレ生徒なしは残す・中身が同じは採用して印を外す・違えば上段テンプレ/下段既存の保留。講師はテンプレに揃え、QR 自動割振り講師と盤面で削除した講師は例外。同じコマの別の 1 行の机に生きる生徒は上段に置かない)。反映日以降の休日・抑止・希望回数補正・手動振替調整を消さず、在庫台帳も触らない(保存で在庫が動かない)。確認文と保存後メッセージは件数入り(試し実行と保存本体は同じ関数)。保留マップ `templatePendingDesks` を PersistedBoardState・分割読込・App のダーティ署名・publish 全経路・undo/redo 履歴・初期スナップショット・週トリム(保留のある週は破棄しない)へ配線し、在庫の消化・欠席由来の走査に下段を 3 本目として含めた(`resolveMakeupScanWeeks`)。フラグ OFF の教室は旧方式(上書き)のまま(旧方式の保存は反映日以降の保留だけを消す＝保留の無い教室では無変化)。2 行表示・採用ボタン・解決メニュー・バッジは第 1 段 (B) (templateDiffApply.ts / templatePendingDesks.ts / ScheduleBoardScreen.tsx / makeupStock.ts / boardWeekTrim.ts / App.tsx / appState.ts / workspaceStore.ts / studentLessonLedger.ts / featureRollout.ts / developmentStatusLedger.ts)
- feat: テンプレ差分反映の保留(2 行)の盤面表示と解決操作の第 1 段 (B)(Issue #72・**開発用教室のみ**＝フラグ `templateDiffApply` ON の教室だけ・INV-03 / INV-12 / INV-13 / INV-06 / INV-02)。保留の机を緑にして各席の下に下段(既存)を描き(狭い画面は帯「保留 n」)、ツールバーに保留件数のバッジ。下段・帯を押すと保留の机のメニュー(下段の削除・移動、「テンプレを採用」「既存を採用」)。在庫は全コマ削除と同じ `reconcileHolidayDeskStockReturns`(在庫由来の振替・講習だけ未消化へ戻す・手動追加は戻さない・通常授業の希望回数は動かさない)、既存を採用は取り下げた生徒に抑止キー・時限つき振替抑制を積み、同じ日に同じ生徒×科目が残らなければ単発削除と同じ希望回数 −1。合流は `computePendingDeskCollapse` だけ(Issue #57 の台帳確定は使わない)。既存を採用・下段の移動は同じコマの二重生存を止める(INV-12)。2 行の机は上段が休み・振無休・移動・削除だけ(出席不可)、講師メニュー・講師 D&D・他の机からの着地・在庫からの配置を止め、上段が空いたら `commitWeeks` の中で 1 行へ戻す(同じ 1 操作＝戻す 1 回)。保留のある日の休日設定・生徒を空にする・丸ごと振替は止める。盤面 PDF は複製から下段と緑を外す。解決操作は純関数の結果を commitWeeks へ 1 回だけ渡す(Undo 1 段・版数 bump・userInitiated)。フラグ OFF の教室は描画・メニュー・ハンドラとも従来どおり。確認リスト tp-1〜tp-6 (templatePendingResolution.ts / ScheduleBoardScreen.tsx / BoardGrid.tsx / BoardToolbar.tsx / pdf.ts / App.css / verificationChecklist.ts / developmentStatusLedger.ts)
- feat: テンプレ差分反映の保留(2 行)と周辺処理の第 1 段 (C)(Issue #72・**開発用教室のみ**＝フラグ `templateDiffApply` ON の教室だけ・INV-02 / INV-06 / INV-12 / INV-13)。保留の机は講師だけの机の詰め直し・講習の講師自動割当・QR 提出講師の起動時自己修復で「埋まっている」とみなし講師を抜かない/置かない(保留マップのキーは机 ID)。ユーザーの詰め替え・同席番並べ替えは保留の机の位置・机 ID・中身を固定して他の机だけ並べる。退塾スイープは下段の生徒・記録も消す(未消化へ戻さず抑止を積む・下段が空いた机は同じ確定で 1 行へ)。保護者の休み連絡は本人が下段にしか居なければ自動処理せず一覧に残す。下段の生徒の移動にも通常の移動と同じ出席不可コマの確認ダイアログ。保存前レポートの見出しを「テンプレ保存前の盤面」に(フラグ OFF は従来の文言)。フラグ OFF の教室は保留マップを渡さないので従来どおり。INV-13 マトリクス `inv13-template-pending-scope.matrix.test.ts` を新設(消費者 7〔生徒/講師日程表・盤面 PDF・保護者向け表示と functions 複製の parity・盤面共有・回数表・給与/交通費〕× 下段の中身 7〔通常・振替・講習・表示専用の記録・メモ・席不足で下段へ入った欠席/出席〕で保留中は出ない・解決後は出る、机に残した欠席は保存前後で同じ＝92 件)、講習マトリクスに下段の 2 行(保存前後で不変・テンプレを採用で在庫由来だけ戻る)。spec-invariants の INV-13 担保状況を ○(マトリクス 92 件)・INV-06 担保状況に追記。確認リストを第 34 版 v1.5.572 へ(tp-7〜tp-15 を追加・tp-4 に出席不可確認)、進行中テーマ台帳を更新 (ScheduleBoardScreen.tsx / deskSort.ts / studentWithdrawSweep.ts / parentAbsenceTarget.ts / templatePendingDesks.ts / pdf.ts / templatePendingPeripherals.test.ts / inv13-template-pending-scope.matrix.test.ts / inv06-lecture-stock-reconciliation.matrix.test.ts / docs/spec-invariants.md / verificationChecklist.ts / developmentStatusLedger.ts)
- refactor: 再マージとテンプレ差分反映の突き合わせ相手が同じ管理セル準備(新テンプレから管理セル作成 → 固定日で分離 → 通常授業の抑止〔盤面の振替コマ由来を含む〕→ 丸ごと振替の日の足場講師 strip)を通るよう共通関数 `buildAppliedManagedPostFreezeCells` / `applyManagedCellSuppressions` へ一本化(regression-reviewer R-5・Issue #72・INV-02/INV-03。差分反映側が手で写していたため、片方だけ当て方が変わると保存結果が再マージの不動点でなくなる)。挙動不変(空の盤面の再マージ結果と applied の一致・共通関数の出力一致・手写し禁止の配線テストを追加) (ScheduleBoardScreen.tsx / templateDiffApply.test.ts)
- fix: テンプレ差分反映の保留で、下段の「同じ日に移した通常授業」(`lessonType='regular'`＋`sameDayMoveSourceDate`)を「テンプレを採用」または下段の削除で捨てたとき、「既存を採用」(Q26-1)と同じ判定で希望回数を補正する(同じ日の実配置に同じ生徒×科目が残らなければ単発削除と同じ −1・残っていれば補正なし・手動追加は対象外)。予定＝実績を保つため(regression-reviewer N-2・主セッション決定・Issue #72・開発用教室のみ・INV-05/INV-06)。確認リスト tp-16 (templateDiffApply.ts `resolveDiscardedLowerSameDayMoveCountAdjustments` / ScheduleBoardScreen.tsx / templatePendingResolution.test.ts / verificationChecklist.ts)
- fix: 盤面の確定ごとの保留の 1 行戻し(`settleTemplatePendingDesksAfterCommit`)を、その確定で触られたコマ(机の中身か保留の中身が変わったコマ)だけに限定。確定の外で上段が空いた別の机の 1 行戻しが無関係な操作の Undo 1 段に同乗しないように(regression-reviewer N-9(b)・Issue #72・INV-03) (templatePendingResolution.ts)
- fix: 保護者の休み連絡の自動処理 effect の deps に保留マップ(`activeTemplatePendingDesks`)を入れた(値の deps 漏れ。処理済み requestId のガードで再実行しても二重処理しない)。disable はクロージャのためだけに残す(regression-reviewer N-9(a)・Issue #72) (ScheduleBoardScreen.tsx / parentAbsenceRequest.wiring.test.ts)
- chore: 未消化振替の消滅レポート(`buildVanishedMakeupReport` と `tools/vanishedMakeupReportEntry.ts`)に保留マップを渡し、盤面と同じく下段を走査に含める(開発用教室で盤面とレポートの残数が食い違わないように・regression-reviewer N-5・INV-06) (vanishedMakeupReport.ts / vanishedMakeupReport.test.ts / tools/vanishedMakeupReportEntry.ts)
- docs: 講師の削除記録の 2 判定(`isDeletedTeacherTombstone`＝空き机としての tombstone／`isTemplateDiffTeacherTombstone`＝講師欄の削除記録)の意味の違いをコメントで明示し、正規形で一致・生徒の居る机でだけ分かれることをテストで固定(統一すると非正規形の机で挙動が変わるため統一しない・regression-reviewer N-4) (ScheduleBoardScreen.tsx / templateDiffApply.ts / templateDiffApply.test.ts)
- test: regression-reviewer の監査指摘 R-1〜R-4 を INV マトリクスへ(Issue #72・INV-06 / INV-12 / INV-02 / INV-01)。INV-06 に解決操作の在庫の動き 12 行(下段の削除は在庫由来 +1 ちょうど〔自動休校日・手動・振替コマの欠席から算出する origin〕・手動追加 ±0／テンプレを採用は在庫由来だけ +1／既存を採用は在庫 ±0 で希望回数 −1 と据え置き／上段の休みは 1 行の机と同じ／同日移動の下段を捨てたときの希望回数)、INV-12 に保存時の二段構え 2 行(保存 → 再マージ 1 回で同じコマの生存数 1)、INV-02 に列「テンプレ差分反映」34 行(印を 1 種類ずつ・講師系は削除記録だけ・削除記録の机・休日のコマ・QR 講師。各行で保存 → 再マージ 2 回の不動点)と列「保留中の自動処理」6 行(詰め直し・講習の講師自動割当・QR 自己修復・詰め替え・同席番並べ替え・週トリム)、INV-01 に Q21-9 の講師の揃え 7 行(条件 6(a)〜(f)・日程表の serialize 往復で帰属一意)。INV-02 に既知の穴(残した QR/手置き/削除記録の講師と同名のテンプレ足場講師が別の机にあると不動点にならない)を todo で可視化。spec-invariants の担保状況行を実態へ更新(保証文は不変) (inv01/inv02/inv06-makeup-absence-stock/inv12 の matrix.test.ts / docs/spec-invariants.md)

## v1.5.571 (2026-09-29)

- docs: テンプレ保存を「反映日以降の上書き」から「差分反映＋保留（2 行表示）」へ変える仕様を**確定**(Issue #72・緑が丘校「講師交代のたびに先行生成済みの未来週を毎週手で直している」。オーナー回答 2026-09-29＝同じコマ内の机番号どうしで**生徒側だけ**を突き合わせ、印の無い机だけ置き換え・印あり＋中身違いは上段テンプレ/下段既存の 2 行で保留・**机の講師はテンプレに揃える〔QR 自動割振り講師は残す・盤面で削除した講師は復活させない〕**・会計を持つ出欠記録は机に残す・「既存を採用」で同日に授業が残らなければ削除と同じく希望回数 −1・休日は消さない・保存で在庫は動かない・**実装は開発用教室のみ〔機能フラグ development-only〕で全教室展開は試用後にオーナー判断**)。Q2・Q6〜Q10・Q19 改定、§H Q21〜Q33・受け入れ条件つき実装タスク・決定記録(2026-09-29)を確定、懸案 1〜3 は合意済みで畳み、下書きで残した 3 点〔2 行の机の QR 講師は講師欄 QR のまま・席不足はあふれた出欠記録だけ下段へ・テンプレ生徒が別の 1 行の机に生きていれば上段に置かず別の机の下段にだけ生きていれば上段に置いて既存を採用を止める〕も確定し未決なし。上位正本 §7-3/7-6 と spec-makeup-stock §B-2-3(差分反映では丸ごと振替の日単位抑止を解除しない)を追随。INV は **INV-02 の例外文言改定・INV-06 拡張・INV-13 新設(保留中の下段は盤面専用・解決後は実配置として反映)をオーナー確定**。コード変更なし・現状実装は上書きのまま (docs/spec-template-behavior.md / docs/spec-board-regular-placement.md / docs/spec-invariants.md / docs/spec-makeup-stock.md)

## v1.5.570 (2026-09-28)

- feat: 開発者画面「質問への回答」に「解決済みにする／未解決に戻す」ボタンと「解決済み」タブを追加(確認リスト v1.5.564 その他欄・受付 20260928-103642968-d4c32a94「今日までの質問はすべて LINE で対応済みなので、解決済みボタンで対応完了がわかるように。解決済みは室長側には非表示でOK」)。回答とは独立した印で、新 callable `resolveDeveloperReport`(開発者のみ)が developerReports の resolvedAt/resolvedBy だけを書く。室長側の reportAnswers には写さない(室長の画面・未読バッジは変わらない)。解決済みは未回答/回答済みの一覧から外れる。**Cloud Functions のデプロイが必要**(functions/** の変更で main マージ時に自動発火) (functions/src/reportAnswers.ts / functions/src/index.ts / src/utils/developerReportAnswers.ts / src/utils/developerDashboard.ts / src/integrations/firebase/reportAnswersStore.ts / DeveloperReportAnswerScreen.tsx / docs/spec-developer-report.md §G-3)
- chore: 確認リストを第32版(v1.5.570)へ。第31版の結果で OK の t-2/t-3/d-1〜d-4/a-1〜a-3 を外し、解決済みの確認 a-4 を追加(q-1〜q-6 は結果待ちのまま)。進行中テーマ台帳から開発ダッシュボードの行を消し、回答フロー・Issue #69/#70 の行を更新 (src/utils/verificationChecklist.ts / src/utils/developmentStatusLedger.ts)

## v1.5.569 (2026-09-28)

- chore(ci): 古いリモートブランチを GitHub 上で一括削除する手動ワークフロー「Delete stale branches」を追加。対象は inventory §3 の 48 本に固定。既定は dry_run で、何も消さずに一覧だけ出す。マージ済み扱いの 45 本は、消す直前に `git cherry` で main に無いコミットが無いかを確かめ、あれば消さずに飛ばす。破棄する 3 本は先頭 SHA をログに残してから消す(クラウド環境からは削除 push が 403 のため)(.github/workflows/delete-stale-branches.yml / developmentStatusLedger.ts)
- chore: 進行中テーマ台帳の「6 月の未マージブランチ 3 本」を更新。オーナー判断(2026-09-28)で 3 本とも取り込まずに捨てると決めた。3 本とも main で別に対応済みか、役目を終えている(`git cherry` で確認)。PR #31 はクローズした。リモートからの削除はクラウド環境から push できないため、オーナー操作として残す(`developmentStatusLedger.ts`)

## v1.5.566 (2026-09-28)

- chore(ci): Firestore ルールを GitHub Actions から反映する手動ワークフロー「Deploy Firestore rules」を追加(オーナー指示 2026-09-28「firebase deploy --only firestore:rules はどこで実行する?」→ PC 不要に)。main への push で `firebase/firestore.rules` が変わったときも自動反映。既存 secret `RE_FIREBASE_SERVICE_ACCOUNT` を使う(サービスアカウントに Firebase Rules 権限が無ければ 403 で赤になるので GCP で付与して再実行) (.github/workflows/deploy-firestore-rules.yml / CLAUDE.md / docs/spec-developer-report.md)

## v1.5.565 (2026-09-28)

- feat: **「質問・要望」への回答を画面で返す**(オーナー指示 2026-09-28「LINE で個別に回答を作っているのを、各室長の画面に出す・ボタンに未読件数・過去の質問と回答も見直せるように」。事前確認で「開発者画面に回答ページ」「バッジだけ・自動では開かない」「全教室で即時」を確定・spec-developer-report §G-3/§G-5)。
  - 開発者: 開発者画面(教室運営管理)右上の「**質問への回答**」サブページで、届いた報告(テスト送信・確認リストは除く)を教室・未回答/回答済みで絞って選び、回答を書いて送る。送る前に §G-4 の基準(7 項目)のチェックが必須。再送は改訂(版 +1)で既読を未読に戻さない。callable `answerDeveloperReport`(開発者のみ)が `developerReports/{id}` に `answerFinal / answeredAt / answeredBy / answerRevision` を merge し、室長側の軽量文書へ写す (DeveloperReportAnswerScreen.tsx / developerReportAnswers.ts / reportAnswersStore.ts)
  - 室長: 盤面ツールバー「質問・要望」に**未読の回答件数バッジ**。同じモーダルに「**これまでの質問と回答**」タブ(未読があるときだけ開いた直後にこのタブ)。質問文・回答・回答日時を新しい順に表示し、回答前の質問は「回答待ち」。「確認しました」で既読(サーバー記録 callable `markReportAnswersRead`・端末をまたいで同じ)。**自動で開くモーダルは作らない**。開発者が本番教室を開いたときは「確認しました」を出さない(室長のバッジを消さない・shouldRecordSubmissionNotified と同じ判断) (DeveloperReportModal.tsx / BoardToolbar.tsx / App.tsx / reportAnswers.ts)
  - データ: 室長の端末が読む文書は `classroomSnapshots/{classroomId}/reportAnswers/{reportId}`(教室ごとのパス・parentMessages と同じ作法・INV-08)。送信時(`submitDeveloperReport`)に「回答待ち」の文書を作り、教室データ・操作痕跡・送信者は載せない。Firestore ルール: 自教室メンバーのみ read・write は不可(**ルールは main マージでは反映されない → `firebase deploy --only firestore:rules` が必要**)。日程表タブ側のモーダルは従来どおり送るだけ (functions/src/reportAnswers.ts / index.ts / firebase/firestore.rules)
  - テスト: 純関数 13＋9＋7 件・描画 7 件・配線 source-scan 9 件・ルール 1 件(エミュレータで 36 件通過)。開発ダッシュボードの報告レコードに回答フィールドを追加 (developerDashboard.ts)
  - regression-reviewer 所見(マージ可・重大なし)の反映: 回答 callable を読み取り→書き込み 1 トランザクションに(競合で改訂が既読を未読へ戻さない)、callable 2 本の想定外例外を原因文つき HttpsError に、開発者が本番教室から送った報告は室長の履歴に載せない、unreadAnswer は常に readAt から導く (functions/src/index.ts / reportAnswers.ts)
- chore(checklist): 確認リストを第31版へ。上の回答フローの確認 a-1〜a-3 を追加。**版は v1.5.564 据え置き**(項目を足しただけ)。進行中テーマ台帳 `question-answer-flow` を「確認リスト結果待ち」へ (verificationChecklist.ts / developmentStatusLedger.ts)
- docs: spec-developer-report §G-3/§G-5 をオーナー確定(2026-09-28)の内容で改定(回答案段は省略・自動モーダル無し・教室ごとのパス)。利用者マニュアル §9 に回答の読み方を追記 (docs/spec-developer-report.md / docs/user-manual.md)

## v1.5.564 (2026-09-28)

- feat: **開発ダッシュボードを確認リスト d-4 の要改善に沿って修正**(オーナー 2026-09-28「内容をクリックすると詳細を表示・Claude に投げる文章はもっとシンプルに・投げる文章を事前にダッシュボードで打てるように・ダッシュボードと確認リストの役割が重複しないように」)。(1) 未対応一覧の行の内容を押すと、その件の詳細(`facts`: メモ全文・現状・次の一手・根拠など)を行の下に開く(画面専用・指示には載せない)。(2) Claude への指示を短く: 冒頭 1 行＋各件の見出しと 1〜3 行だけにし、着手前確認・完了条件などの定型文は CLAUDE.md に任せて削除。(3) 指示欄を常に表示・編集可にし、書き足した文をそのまま URL／コピーに使う(行を選ばず直接書いても投げられる・書き換え後に選択を変えたら「選択から作り直す」)。「指示を見る」ボタンは廃止。(4) 役割分担: 確認リスト=実機で確かめて結果を送る場所、ダッシュボード=要改善を Claude へ投げる場所。未対応一覧から「確認リストの未確認」行を外し、詳細面 5 も項目表を要改善だけに絞った。個人情報の扱い(報告の一言・利用者報告の題名は指示に載せない)は据え置き。回帰テスト: 純関数(未確認を出さない・facts・短い本文)・描画(編集できる textarea・展開ボタン・詳細面は要改善だけ)・配線(送る本文は編集後の promptText) (developerDashboardActions.ts / DeveloperDashboardScreen.tsx / DeveloperDashboardDetail.tsx / App.css / docs/spec-developer-report.md §E-3)
- chore(checklist): 確認リストを第30版(v1.5.564)へ。v1.5.556 の結果(受付 5e95f35b)で OK の b-2/b-3/c-2/t-1/s-4 を外し、要改善の d-4 を上の修正の確認手順へ差し替え(版を上げた=d-4 の前回の印を残さない)。台帳: 振替元「休)」表示(t-1 OK)と退塾の自動掃除(b-2/b-3 OK)を「オーナー判断待ち(昇格)」へ、開発ダッシュボードの行を更新 (verificationChecklist.ts / developmentStatusLedger.ts)
- chore(tools): `verification-checklist-report.mjs` が他の tools と同じく環境変数 `FIRESTORE_ACCESS_TOKEN`(読み取り専用トークン)を受け付けるようにした(gcloud の無いクラウド環境から結果を読むため)

## v1.5.563 (2026-09-28)

- feat: **開発ダッシュボードの既定画面を「未対応」一覧に変更**(オーナー指示 2026-09-28「情報量が多い。重要なのは何が未対応か。一画面に収め、その画面から Claude Code の新セッションに投げかけられるように」)。報告／GitHub Issue／確認リストの結果／進行中テーマ台帳を「未対応の 1 件」に正規化して 1 行 1 件で出し(済んだものは出さない)、各行に誰の番か(Claude／オーナー／待ち)を付け、待ちは畳む。台帳が参照する Issue は台帳の行に畳んで二重表示を防ぎ、参照 Issue が全部クローズ済みの行は「台帳を消す」として Claude の番に上げる。行を選んで「Claude Code で開く」(公式の入力済み URL `claude.ai/code?prompt=…&repositories=…`)か 1 行ごとの「→Claude」で、着手前確認・各件の根拠・完了条件を含む指示入りの新セッションが開く(長いときはクリップボード経由)。従来の 5 欄は「詳細を見る」へ移動(欄の内容は据え置き・`DeveloperDashboardDetail.tsx`。旧画面上部の要約タイル 5 つは未対応一覧の件数札に置き換え)。Claude への指示には報告の一言・利用者報告 Issue 題名の一言部分・エラー文中のメールアドレスを載せない(生徒名の混入防止)。「全選択」は Claude の番だけ(利用者報告の着手許可は 1 件ずつ明示的に選ぶ)。書き込みは一切なし。純関数・描画・配線の回帰テスト付き (developerDashboardActions.ts / DeveloperDashboardScreen.tsx / App.css / docs/spec-developer-report.md §E-3)
- docs: 確認リスト第29版 = d-4(未対応一覧から Claude Code へ投げる)を追加し d-1 を「詳細を見る」経由に修正(版は v1.5.556 据え置き)。台帳 developer-dashboard 行を更新 (verificationChecklist.ts / developmentStatusLedger.ts)

## v1.5.562 (2026-09-28)

- fix: **講師日程共有(配布用盤面)で、別の生徒の休み記録が残る席に置いた生徒が「休み」表示になる**不具合を修正(緑が丘 室長報告 2026-09-28: 9/28(月) 4限 体)小5算 の体験生が休み表示。実データ=同じ席の statusSlots[0] に別生徒(中2 数)の absent 記録が残ったまま studentSlots[0] に体験生を追加)。真因=配布用盤面は名前だけ `student ?? status` で生徒を優先し、「(休」ラベル・振替先日付・灰色スタイルは**記録があれば無条件**に付けていた(配置と記録は別の生徒でも同じ index に同居しうる)。盤面(BoardGrid renderStudentCell)は生徒がいる席では記録を表示に使わないので、配布用盤面だけ休み扱いに見えた(INV-04 準拠・共有ビューの内容乖離 3 件目)。席 1 つ分の規則を純関数 `resolveBoardShareSeatView`(生徒がいれば記録を使わない／いなければ記録を出す)に切り出し、ラベル・日付・スタイルの 3 か所すべてがそれを通る形にした。記録・在庫会計は無変更(表示のみ)。回帰テスト 7 件(修正なしで 4 件落ちることを確認・生徒がいない席の「(休」＋振替先日付は従来どおり) (BoardShareScreen.tsx / boardShareSeatView.test.ts)
- docs: INV-04 の違反履歴へ上の件(共有ビューの内容乖離 3 件目)を転記 (docs/spec-invariants.md)
- chore(checklist): 確認リストを第28版へ。上の修正の確認 t-3(休み記録が残る席に体験生を追加し、配布用盤面で「(休」が付かない)を追加。**版は v1.5.556 据え置き**(項目を足しただけ) (verificationChecklist.ts / verificationChecklist.test.ts)

## v1.5.561 (2026-09-26)

- chore(tools): 本番を**読むだけ**のアクセストークンを作る `tools/prod-readonly-token.mjs` を追加(オーナー指示 2026-09-26「実際のデータを読む環境に」)。クラウド環境の環境変数 `KOMAHYOU_READONLY_SA_JSON_B64`(読み取り専用サービスアカウント claude-readonly の JSON 鍵を base64 にした 1 行)から JWT を署名して 1 時間有効のトークンを得る。要求スコープは datastore と devstorage.read_only だけ(書き込みはアカウントのロールで不可)。貼り間違い(全角括弧・空・JSON でない)は理由つきで止める。既存の `lesson-history-diagnose.mjs` などの `FIRESTORE_ACCESS_TOKEN` にそのまま渡せる。アプリの動作変更なし。テスト 4 件 (tools/prod-readonly-token.mjs / .test.mjs / CLAUDE.md)

## v1.5.560 (2026-09-26)

- fix: **開発者が本番教室を開いて QR 提出通知を見ると、その教室の室長 PC で次回起動の通知が出なくなる**塞ぎ残し(v1.5.559 の regression-reviewer 指摘 B-1)を、オーナー決定(2026-09-26)「開発者は表示だけで通知済みを記録しない」で修正。純関数 `shouldRecordSubmissionNotified(role, isDevelopmentClassroom)`(室長=常に記録／開発者×開発用教室=記録／開発者×本番教室=記録しない)で `markLectureSubmissionsNotified` を囲む。開発者側は本番教室を開き直すたびに同じ通知が出るが、室長の通知を守る方を優先(仕様)。回帰テスト: 純関数 3 件＋配線ガード 1 件。確認リスト d-3 追加(版は v1.5.556 据え置き) (App.tsx / App.test.ts / submissionNotification.wiring.test.ts / verificationChecklist.ts)
- feat: **通知済み(notifiedAt)を外して室長 PC で再通知させる手動ツール**を追加(講師Aの提出が開発者画面で「通知済み」になった件の復旧用)。`tools/lecture-submission-notified-reset.mjs`(一覧 → `--token --apply` で 1 件だけ notifiedAt を削除。教室不一致・notifiedAt 無しは中止・提出内容は触らない=INV-07/INV-08)と GitHub Actions「Reset QR submission notified flag」(オーナーが実行。Claude は本番書き込みをしない)。一覧に「外せば再通知されるか」(提出が教室の前回保存より後か=App の起動時判定と同じ)を出す。純関数テスト 13 件 (tools/lecture-submission-notified-reset.mjs / .test.mjs / .github/workflows/reset-submission-notified.yml)

## v1.5.559 (2026-09-26)

- fix: **開発者画面(教室運営管理)に講師の QR 提出通知モーダルが出る**不具合を修正(オーナー報告 2026-09-26)。開発者は教室を開いていなくても actingClassroomId(最後に開いた教室)を持つため、`subscribeLectureSubmissions` の購読 effect が画面を見ずに走り、(1) 室長向けの通知が開発者画面に出る、(2) 表示した提出を `markLectureSubmissionsNotified` が notifiedAt でサーバーへ先取り記録し、**本来の教室の PC が閉じていた提出は次回起動の通知(`selectStartupSubmissionsToNotify`)から外れて室長に届かなくなる**、の 2 つが起きていた(室長の PC が開いていればリアルタイム経路で先に出るので影響なし。提出データ自体は Cloud Functions が反映済みで集計は消えない)。開発者が開発者画面にいる間は購読しない `shouldSubscribeClassroomNotifications(screen, role)` を足し、QR 提出通知と保護者からの休み連絡(兄弟・同じ overlay 構造)の両 effect をこれで止める。教室を開いた時点で購読が始まり、初回スナップショットの起動時経路から改めて通知する。既存 INV に該当なし(開発者画面の表示範囲・台帳追加の要否はオーナー判断)。回帰テスト: 純関数 3 件＋配線ガード 5 件(修正なしで落ちることを確認)。確認リスト d-2 追加(版は v1.5.556 据え置き) (App.tsx / App.test.ts / submissionNotification.wiring.test.ts / parentPortal.wiring.test.ts / verificationChecklist.ts)

## v1.5.558 (2026-09-26)

- fix: **講師日程共有(配布用盤面)で振替先日付が盤面に追従しない**不具合を修正(緑が丘 室長指摘 2026-09-26・Issue #70 のやり取り)。通常授業 A を B へ振替し、その振替コマを**今週より前の週**の C へ動かし直すと、盤面の A は C を出すのに配布用盤面は B のままだった。真因=共有するセルは今週以降だけ(`selectBoardShareCells`)なのに、共有画面は**共有セルの中だけ**でリンク(授業の今の置き場所)を解決していたため C を見失い、移動元記録の古い移動先 B にフォールバックしていた(v1.5.556 の A→B→C 修正は盤面と共有画面の解決順を揃えたが、共有画面に渡る範囲の差が残っていた)。公開時に**盤面の全週**でリンクを解決し、記録に `linkedDestinationDateKey` として載せ、共有画面はそれを優先する(旧ドキュメントは従来どおり共有セルから解決・解決用セルは公開ドキュメントに載せない・共有範囲は今週以降のまま)。兄弟: 欠席(休)の振替先が前の週にある場合も同じ経路で直る。記録・在庫会計は無変更(表示のみ)。INV-04(盤面／配布用盤面の内容一致)。全週セルの組み立ては `selectBoardShareLinkResolutionCells` に一元化し、App の公開 2 経路＋署名用 compact の 3 か所すべてが渡すことを配線テストで固定(署名用が共有セルだけだと前の週の振替を動かしても公開がスキップされる)。回帰テスト 10 件(修正なしで落ちることを確認・古い moved 記録は空のままも固定) (boardShare.ts / BoardShareScreen.tsx / App.tsx / boardShareLinkedDestination.test.ts)
- docs: INV-04 の違反履歴へ v1.5.556 / v1.5.558(共有ビューの内容乖離 2 件)を転記。「実バグが出た時点で強制へ昇格」の条件に当たるため、昇格の要否はオーナー判断待ちと明記 (docs/spec-invariants.md)
- chore(ledger): 進行中テーマ台帳に Issue #70(回答承認待ち・確認 t-2 結果待ち)を追加 (developmentStatusLedger.ts)
- chore(checklist): 確認リストを第25版へ。上の修正の確認 t-2(振替を先週へ動かし直し、配布用盤面の「休」の日付が盤面と同じ)を追加。**版は v1.5.556 据え置き**(項目を足しただけ) (verificationChecklist.ts / verificationChecklist.test.ts)

## v1.5.557 (2026-09-25)

- feat: 開発者画面に**開発ダッシュボード**(右上ボタン・読み取り専用)を追加(オーナー指示 2026-09-25「各会社や教室の報告要望状況・開発状況・確認未確認事項の一覧」)。(1) 質問・要望の状況を教室別に集計(質問／要望／不具合の件数・Issue 起票待ち・Issue 対応中・確認リスト／テスト送信の件数・最終報告・直近 40 件の一覧)、(2) 機能フラグの段階(全教室に出ていないものを先に)、(3) 進行中テーマ台帳(開発用教室で先行中／確認リスト結果待ち／オーナー判断待ち／作業中(未マージ)／未着手／保留)、(4) GitHub Issue(公開 API を認証なしで GET・利用者報告と開発側の課題に分ける)、(5) 確認リスト(現行版)の確認済み／未確認と「その他の気づき」。取得は Firestore `developerReports` の getDocs(recordedAt の範囲＋件数で絞る・既定 90 日)と GitHub の GET だけで、**書き込み経路は作らない**(source-scan テストで固定)。確認リストの読み取り規則は tools の .mjs を TS へ移植し、両実装の一致をパリティテストで固定 (DeveloperDashboardScreen.tsx / DeveloperAdminScreen.tsx / developerDashboard.ts / developmentStatusLedger.ts / verificationChecklistResults.ts / developerReportsStore.ts / github/issues.ts / App.css / docs/spec-developer-report.md §E-3)
- docs: 途中作業の洗い出し `docs/review-2026-09-25-work-in-progress-inventory.md` を追加(開発用教室限定で止まっている機能フラグ 6 件・確認リスト結果待ち 11 項目・未マージブランチ 5 本＋マージ済み 45 本・計画の未着手／保留・open Issue 13 件・同期状態)。進行中テーマ台帳の初期値はこの洗い出しから起こした
- chore(checklist): 確認リストを第24版へ。開発ダッシュボードの確認 d-1 を追加(結果待ちの b-2/b-3/c-2/t-1/s-4/q-1〜q-6 はそのまま)。**版は v1.5.556 据え置き**(項目を足しただけ。上げると結果待ち項目の下書きと送信済みの結果が消える・regression-reviewer 指摘) (verificationChecklist.ts / verificationChecklist.test.ts)
- docs(CLAUDE.md): 必須手順に「進行中テーマ台帳 `developmentStatusLedger.ts` の更新」を追加(フラグ昇格・マージ・保留解除・新しい先行機能のたびに行を書き換える。scope と段階のズレはテストが検出)

## v1.5.556 (2026-09-22)

確認リスト v1.5.555 の結果(受付 e541141c・2026-09-22)を反映。

- fix: 盤面で通常授業 A を別日 B へ振替し、その振替コマをさらに C へ動かしたとき、A に残る「休)」の日付が B のまま C に追いつかない不具合を修正(確認リスト v1.5.555 その他欄「元の授業の振替先日が追いついていません。日程表は問題ない」)。真因= A の移動元記録(moved)が持つ移動先日付は移動時に 1 度だけ作られ B→C の再移動で書き換わらないのに、盤面は**その記録の日付だけ**を出していた(生徒日程表はリンク解決=今その授業が置かれているコマを先に見るので正しかった)。盤面と配布用盤面を生徒日程表と同じ順「リンク先 → 自分の移動先」に揃えた(`resolveMovedSourceDestinationLabel` を唯一の規則として共有)。**移動先日付を持たない古い moved 記録はリンク先があっても空のまま**(2026-09-16 の回帰防止を維持・機能フラグ OFF の教室で表示を変えない)。記録・在庫会計は無変更(INV-06 不触・表示のみ)。INV-04 準拠(盤面／配布用盤面／日程表の内容一致)。回帰テスト 9 件(修正なしで 4 件落ちることを確認) (lessonLinks.ts / lessonLinks.test.ts / BoardShareScreen.tsx / boardShareVisibleDateLabel.test.ts)
- feat: 室長の「サーバーバックアップから復元(直近3日)」を**全教室へ昇格**(フラグ `managerSelfRestore` development-only → all-classrooms・確認リスト s-1〜s-3 OK・オーナー指示 2026-09-22「機能問題ないので本番へ展開して」)。functions / Firestore ルールは無変更(元から担当教室のみ許可・3 者一致ガードはそのまま) (featureRollout.ts / featureRollout.test.ts / docs/spec-save-restore.md §4-1)
- style: 開発用教室の確認リストパネルの文字を**全部 2 倍**(15〜18px → 24〜36px)・幅 560 → 1120px・折りたたみボタン 32 → 64px(確認リスト c-2 要改善「すべての文字サイズが今の倍になるように」) (App.css)
- chore(checklist): 確認リストを第23版(v1.5.556)へ。OK 済みの r-2/r-5/v-1/r-8/c-3/m-1〜m-3/s-1〜s-3 を外し、予行 y-2〜y-4 はオーナー判断で中止(「本番教室では以降の丸ごと振替だけ今の仕様なら問題ないので、この予行は不要」)につき外した。c-2 を 2 倍の確認へ差し替え、その他欄の修正確認 t-1(A→B→C の振替・盤面／配布用盤面／日程表)と s-4(本番教室にも復元パネルが出る・見るだけ)を追加。b-2/b-3・q-1〜q-6 は結果待ちのまま (verificationChecklist.ts / verificationChecklist.test.ts)

## v1.5.555 (2026-09-22)

- chore: 確認リスト(開発用教室の Web パネル)を最新化。版を v1.5.540 → v1.5.555 へ上げ(据え置きのままだと前回の OK/要改善 の印が残り、差し替えた b-2/r-2/r-5 が確認済みに見えていた)、OK 済みの y-1 を外し、前回その他欄の「最新データ表示なのに未保存」修正(v1.5.553)の確認 v-1 を追加。アプリの動作変更なし (verificationChecklist.ts / verificationChecklist.test.ts)

## v1.5.554 (2026-09-21)

- fix(test): 退塾スイープの配線テストが CI(LF チェックアウト)でだけ落ちるのを修正。複数行マーカーに CRLF を直書きしていた(Windows の作業ツリーでは通る)。読み込んだソースを LF に正規化して照合する。アプリの動作変更なし (studentWithdrawSweep.test.ts)

## v1.5.553 (2026-09-21)

- feat: 退塾生徒の行でも生年月日だけは修正できる(案2・オーナー確定 2026-09-21)。生年月日の誤入力で卒業扱い=編集不可になった生徒を「削除して作り直す」以外で救う。直して卒業扱いでなくなったら、卒業で自動入力された退塾日(印つき)だけ印ごと外す。手入力の退塾日は外さない (withdrawGuard.ts applyLockedStudentBirthDateCorrection / BasicDataScreen.tsx)
- feat: 退塾の扱いを新仕様へ(オーナー確定 2026-09-20 夜・確認リスト b-2/b-3・INV-06/INV-03/INV-02/INV-08)。①**退塾日を日付入力で直接入れた場合も、退塾ボタンと同じ「今日以降の盤面の痕跡消し」が確認ダイアログなしで走る**。「退塾ボタンが一過性コマンド(キュー)を出す」方式を撤去し、**盤面が『退塾日を過ぎているのに消去開始日(= max(退塾日, 今日[JST]))以降に痕跡が残る生徒』を検出して掃除する**方式へ一般化した(検出は純関数 collectStudentWithdrawSweepTargets。掃除は従来の computeStudentWithdrawSweep を対象者ぶんまとめて適用し commitWeeks は 1 回＝Undo も 1 回。対象 0 なら何もしない=開いただけで未保存にしない)。未来の退塾日はその日を過ぎてから最初に盤面を開いた時点で走り、過去に退塾済みの生徒に残っていた今日以降の痕跡も同じ仕組みで消える。発火点は盤面のマウント時と students 変更時。安全条件はテンプレ編集中は走らせない/教室切替直後の窓では走らせない(isEditingStateLoadedForActingClassroom = App の loadedEditingClassroomIdRef === actingClassroomId。加えて applyClassroomPayloadToState が名簿・盤面・boardMountKey を同じ更新バッチで差し替える不変条件を wiring テストで固定・INV-08)/生徒の特定は managedStudentId 優先で名簿に一意な名前のみ/冪等(掃除後は対象 0)。在庫は従来どおり未消化へ戻さず、消したことで湧く分だけ抑止へ積む(台帳・希望数・QR 提出は不変)。②**高3の卒業も退塾扱いにした(案A)**: 4/1 になったら卒業年度を過ぎた高3の withdrawDate へ 3/31 を**実データとして自動入力**する(1 人につき 1 回だけ＝印 graduationWithdrawAutoFilledAt・既存の退塾日は上書きしない・高3以外と生年月日なしは対象外)。★判定関数(isActiveOnDate / resolveManagedStudentRosterStatus / hasGraduatedHighSchool)は無改変で、**データを入れることで**請求の在籍数・盤面・日程表・退塾スイープに乗せる(共有判定のロックテストは維持)。③基本データ画面: 「非在籍生徒表示」→**「退塾生徒」**に改名(testid は不変)。**在籍中(退塾日が未来)は退塾予定日を自由に編集でき、退塾後(非在籍)の行は氏名・退塾日ふくめ一切編集できない(「編集」ボタンも出さない)＝残る操作は「削除」だけ**(退塾は今日以降の痕跡を消し切る＝元に戻せないため、戻せる見た目を作らない)。Excel 差分取り込みなど別経路でも退塾済みの行は変更しない(preserveWithdrawnStudentRowsOnImport。取り込み結果に無い退塾済みの行は落とさず残す)。退塾の確認モーダルに「退塾にすると元に戻せません」を追加し、削除の確認モーダルを「この生徒をデータ上から削除します。元に戻せません」へ改定(未消化残数の警告は維持)。 (studentWithdrawSweep.ts / graduationWithdraw.ts(新規) / withdrawGuard.ts / deleteGuard.ts / basicDataModel.ts StudentRow.graduationWithdrawAutoFilledAt / parentAbsenceTarget.ts resolveBoardStudentOwnerId / ScheduleBoardScreen.tsx / App.tsx / BasicDataScreen.tsx / docs/spec-basic-data.md §B・§H / docs/spec-invariants.md INV-02・INV-06・INV-10 / studentWithdrawSweep.test.ts 刷新 / graduationWithdraw.test.ts(新規 10 件) / withdrawGuard.test.ts +4 / deleteGuard.test.ts / inv02 マトリクス +2 / 確認リスト b-2 更新・b-3 追加(版 v1.5.540 据え置き))
  - chore(段階導入・レビュー指摘): **自動消去(盤面の退塾スイープ)と高3卒業の退塾日 自動入力は、開発用教室限定の機能フラグ `studentWithdrawAutoSweep` で先行**させる(昇格＝staging→本番はオーナー確認後)。どちらも室長の確認なしに実データ・盤面を書き換えて自動保存へ載る操作のため。フラグ OFF の教室(本番3教室)は従来どおり通常授業の剥がしだけ／表示上だけの 3/31 補完のまま。「退塾生徒」への改名・退塾後の行ロック・削除の確認文言・Excel 差分取り込みの退塾済み行ガードは**フラグに依らず全教室で有効**で、退塾確認モーダルの本文だけフラグで出し分ける(OFF で「消えます」と書かない)。**本番実データの事前実測(2026-09-21・バックアップ JSON に純関数を当てた読み取り専用)**: 本番3教室の初回の消去対象は 0 名・0 件、卒業自動入力の対象も 0 名で、最初の発火は 2027-04-01 (featureRollout.ts / App.tsx / BasicDataScreen.tsx withdrawGuard.ts buildStudentWithdrawConfirmation.autoSweepEnabled / featureRollout.test.ts / ScheduleBoardScreen.featureFlags.wiring.test.ts / docs/spec-basic-data.md §B)
  - fix(レビュー指摘・中): **掃除の入力を「再マージ適用後の最新 weeks」にした**(INV-02)。再マージ effect(deps に students・`setWeeks` の関数形で最新に適用)と掃除(`commitWeeks` へ明示値)は基本データから戻った同じ flush で走るため、掃除がその render の古い weeks から作った配列を commit すると、同じ flush の再マージ結果(例: 別の生徒の改名反映・通常授業の追加)が落ちた盤面がそのまま自動保存されていた。週ごとの再マージを合成関数 `remergeBoardWeeksWithManagedData` へ寄せ(読込・名簿変更 effect・掃除の 3 経路が同じ結果を使う)、掃除は純関数 `applyStudentWithdrawSweepToBoard` の中で先に再マージを通してから検出・掃除する(再マージは冪等なので掃除だけのときに余計な差分は出ない。何も消さなければ盤面を差し替えない)。820365d で消えたマウント時の実行順の注意書きも新実装に即して復活 (ScheduleBoardScreen.tsx / studentWithdrawSweep.test.ts +2)
  - fix(レビュー指摘・低): Excel 差分取り込みで一致行を置き換えるとき `graduationWithdrawAutoFilledAt` を引き継ぐ(保護者トークンの写しと同じ扱い。消えると「1 人 1 回だけ」のブレーキが外れる)。`resolveStudentWithdrawSweepFromDateKey` に「厳格書式以外は今日へ落とす・別用途で使わない」注記。テスト追加: 卒業の学年境界(現役高3・早生まれ高3・高2は入れない／卒業済みは 3/31・4月1日生まれは既存挙動を既知として固定)、退塾日の書式揺れ(未定/空/2026-13-40 は誤検出しない・スラッシュ書式は対象)、休日解除の兄弟行(m) 振無休×在庫由来の別日組み直し、`removeMakeupOrigin` の同日 時限つき/時限なし併存 (BasicDataScreen.tsx / graduationWithdraw.test.ts / studentWithdrawSweep.test.ts / inv06-holiday-record-retention.matrix.test.ts / inv06-makeup-absence-stock.matrix.test.ts)
- feat: 休日設定を解除したら、休み扱い(「休)」= holiday 記録)になっていた生徒を**全員元の席へ戻す**ようにした(休日設定の逆操作・確認リスト r-5 要改善・オーナー確定 2026-09-20・INV-06/INV-03/INV-12)。元の机・席・科目・講師で配置として戻し、休日設定で増えた未消化(振替 origin / 講習 +1)を巻き戻す。巻き戻しの根拠は休日設定時に記録へ焼き込んだ控え holidayStockReturn **だけ**にして、設定→解除の往復で台帳が完全一致するようにした(配置由来と出欠記録由来で設定時の会計が違い、記録から再導出すると誤増/誤減になる)。その未消化を既に別日へ組んでいた場合はその振替/講習コマを盤面から消し、件数を確認ダイアログと完了メッセージで知らせる(振替=コマ削除の消化 −1 と origin 除去で ±0／講習=設定の +1 と別日配置の −1 が打ち消し合うので台帳は触らない)。戻さないのは「控えの無い旧データ」「席が別の生徒で埋まっている」「別日のコマに出欠記録がある(実施済みは消さない)」の3つで、記録も台帳も触らず件数だけ知らせる。戻した通常授業は抑止(suppressedRegularLessonOccurrences)を積まない・既にあれば外す(積むと再マージで戻した席が落ちて消える)。absent/moved の記録と個別ボタン「休日記録の表示解除」の仕様は不変。フラグ OFF の教室・holiday 記録が無い日は従来どおり (ScheduleBoardScreen.tsx computeHolidayReleaseRestoration / reconcileHolidayDeskStockReturns stockReturnStamps / types.ts HolidayStockReturnStamp / docs/spec-makeup-stock.md §B-2-2b・§B-2-2c / docs/spec-invariants.md INV-06 / inv06-holiday-record-retention.matrix.test.ts +13 / holidayReleaseRestoration.wiring.test.ts)
  - fix(レビュー指摘・中): 控えが `kind:'none'` のときも「その未消化を別日に組んだコマ」を検査するようにした(INV-06)。`none` には**在庫由来の振替**(休日設定では台帳を積まず、配置が消えると台帳 origin が自動で再浮上するもの)が含まれ、再浮上した分を別日へ組み直してから解除すると**別日のコマが残ったまま元の席も復活して 1 origin に 2 コマ**になっていた。控えに origin が無いので記録自身の makeupSourceDate/makeupSourceLabel を origin として同じ検査にかけ、配置なら消して復元・出欠記録つきなら復元を見送る(在庫は中立=別日を消して再浮上・席を戻して再消化)。手動追加(manualAdded)と手動追加の講習は在庫を消化しておらず再浮上もしないので対象外。併せて台帳から origin を外すとき**積んだときと同じ形**(控えの時限 → 時限なし → 同日の先頭)を外すようにした(同じ日に時限つき/時限なしの origin が併存すると、先頭固定では件数は合うのに照合先が入れ替わり残数が狂う) (ScheduleBoardScreen.tsx computeHolidayReleaseRestoration / removeMakeupOrigin / docs/spec-makeup-stock.md §B-2-2c / inv06-holiday-record-retention.matrix.test.ts +4 行(i)〜(l))
- fix: 基本データの「退塾」ボタンで、その生徒の**今日以降**の盤面の痕跡(手で置いた講習・振替・増コマ・体験・手動追加・移動の席と出欠記録)も消し切るようにした(確認リスト b-2 要改善・オーナー確定 2026-09-20・INV-06/INV-03/INV-02/INV-01)。未消化振替・未消化講習へは戻さず(台帳へ +1 しない・「破棄前に確定」もしない)、消したことで在庫が湧く分だけ抑止(suppressedMakeupOrigins)へ積む(振替=振替元日／通常=元の通常授業日。absent/moved/holiday の記録には積まない=誤減防止)。希望数と QR 提出は不変。昨日以前・他の生徒・講師・メモは不変。基本データ→盤面は一過性コマンドのキューで渡し、盤面がマウントされた時点で 1 件だけ処理して commitWeeks を 1 回通す(再マージ/読込の経路には混ぜない・教室切替/復元/ログアウトでキューを捨てる=INV-08)。確認モーダルの案内と確認リスト b-2 も新仕様へ (studentWithdrawSweep.ts / ScheduleBoardScreen.tsx computeStudentWithdrawSweep / App.tsx / BasicDataScreen.tsx / withdrawGuard.ts / docs/spec-basic-data.md §B・§H / docs/spec-invariants.md / inv02・inv06 マトリクス +5)
- fix: 休日設定の直後に保存ボタンが「最新データ」になるのに保存されておらず、リロードで休日設定が消えることがある不具合を修正(確認リスト その他 2026-09-20・INV-02)。真因=ユーザー編集の直後に再マージ effect が出す 2 回目の受動 publish が未保存の編集を clean 化し、自動保存タイマーも破棄していた(U-0 と同じ機序・v1.5.437 でも再現する潜在不具合)。受動 publish は「直前に未保存のユーザー編集が無いときだけ」clean 化する。ロード/教室切替直後は従来どおり(U-0c 維持)。ローカル実機で 休日設定→「保存」のまま→自動保存後に「最新データ」→リロードで残る を確認 (App.tsx hasUnsavedUserEditBeforeBoardPublish / resolveBoardStateChangeCleanMarking / inv02 マトリクス +3)
- fix: 「保護者連絡」の履歴は、室長がモーダルの四択のいずれかを選んだ時点で「確認済」にする(オーナー指示 2026-09-20)。「確認済(保存待ち)」の区別を廃止。表示だけの変更で、処理済み(notifiedAt)にするのは従来どおり盤面の保存成功時=保存せず閉じた連絡は次回モーダルに再表示され履歴も未確認へ戻る(未確認の集合はモーダルの一覧と同じ述語のまま) (parentMessages.ts buildParentContactHistory / ParentContactHistoryModal.tsx / spec-parent-portal §0-5)
- fix: 丸ごと振替ができない理由(出欠記録あり・同日・休日・コマ構成不一致 など)を、上部の状態欄に加えて画面中央のダイアログでも表示(確認リスト r-2 要改善 2026-09-20)。判定ロジックは無変更 (ScheduleBoardScreen.tsx notifyWholeDayTransferBlocked / wholeDayTransferBlockedNotice.wiring.test.ts)

## v1.5.552 (2026-09-19)

- feat: 盤面ツールバー「通常授業テンプレ作成」の右に「保護者連絡」ボタンを追加(オーナー指示 2026-09-19)。保護者QRからの休み連絡の履歴を受信日時の新しい順に一覧し、モーダルで処理したものに「確認済」(保存前は「確認済(保存待ち)」)を表示。確認済は直近 10 件まで(古いものは見た目上だけ消す)。未確認の行を押すと既存の休み連絡モーダル(四択)が開く=処理経路は増やさない(INV-06)。履歴は別購読(createdAt 降順・limit 50・複合インデックス不要)で読み、未処理の権威は従来の購読のまま。教室の絞り込み・cleanup は既存と同じ(INV-08)。フラグ parentPortalQr(開発用教室＋staging)限定。functions/ルール変更なし。確認リスト q-6 (parentMessages.ts buildParentContactHistory / parentPortal.ts subscribeParentMessageHistory / ParentContactHistoryModal.tsx / BoardToolbar.tsx / App.tsx)

<!-- ここに編集内容を1行ずつ追記する -->

## v1.5.551 (2026-09-19)
- docs: 保証台帳 `docs/spec-invariants.md` へ追記(オーナー承認 2026-09-19・保証文の改定なし＝準拠経路と注記の追加のみ)。INV-06 に「出欠を自動で付ける経路は既存メニューの本体へ委譲する(保護者の休み連絡 `parentAbsenceRequest`)」、INV-03 に一過性コマンドが 3 種になったことと「週ジャンプ待ちの 2 段階」の形、INV-02 に「保存前の反映を外部状態が跨ぐ」型の注記(保存した盤面で裏を取るので undo を個別に追わない)。

## v1.5.550 (2026-09-19)
- feat: 保護者QRを**「休み連絡」専用**へ作り替え(オーナー指示 2026-09-18・開発用教室＋staging 限定のまま・docs/spec-parent-portal.md §0-5・**INV-06 / INV-08 / INV-03 / INV-11**)。着手前に懸案 4 点をオーナーと確定: ①来月は出さない(先月・今月だけ。月またぎは電話) ②当日も受け付け、室長が四択を押したら保護者ページに「教室確認済」を出す ③「振替先を今決める」= 休みにして未消化振替へ戻してから振替配置モードへ(途中でやめても休みは残る) ④処理済みにするのは**盤面を保存できた時点**(「何もしない」だけ即時。保存前に閉じたら次回もう一度通知)。
  - 盤面側: 文面モーダルを四択モーダル(休み／振無休／振替先を今決める／何もしない)へ置換。盤面を変える 3 種は App→盤面の一過性コマンド `parentAbsenceRequest`(INV-03・Issue #46 同型: 結果を必ず返し App が消費)になり、盤面は対象日の週へ移動 → 純関数 `resolveParentAbsenceTarget` で本人の席を特定 → **メニューの「休み」「振無休」と同じ 1 本の処理**(`markStudentAbsentAt` / `markStudentAbsentNoMakeupAt` へ切り出し・INV-06 の会計経路を増やさない)を呼ぶ。席が無い・テンプレ編集中は盤面を変えず理由を表示。「振替先を今決める」は続けて既存の `handleSelectMakeupStockEntry`(振替元日付つき)へ入る。
  - 保存非対称の防止(QR提出反映と同型の穴を作らない): 四択で反映した連絡は「保存待ち」に積み、保存の成功点(`saveClassroomSnapshotViaFunction` 直後)で**保存した教室・その保存のスナップショット作成時刻以前の分だけ** `stage:'notified'` を送る(50 件分割・失敗分は戻す)。教室切替/ログアウト/フラグ OFF と、教室データの丸ごと差し替え(`boardMountKey`=開き直し・復元・直前に戻す)で保存待ちを捨て、連絡を一覧へ戻す(INV-08)。購読は毎回「未処理の全件」を受け取る形へ変更。
  - (src/utils/parentMessages.ts・src/components/schedule-board/parentAbsenceTarget.ts(新規)・ScheduleBoardScreen.tsx・src/components/parent-portal/ParentMessagesModal.tsx・src/integrations/firebase/parentPortal.ts・src/App.tsx・src/App.css・テスト parentMessages.test.ts / parentAbsenceTarget.test.ts / parentAbsenceRequest.wiring.test.ts / parentPortal.wiring.test.ts / integrations parentPortal.test.ts・parentMakeupPlacement.test.ts・確認リスト q-1〜q-5 追加(版 v1.5.540 据え置き))
  - サーバー＋保護者ページ: 表示は先月・今月だけ(`PARENT_SCHEDULE_MONTHS_AFTER = 0`)。「教室へ連絡」の自由記述欄とお名前欄を廃止し、今日以降の通常・振替・増コマの行(「予定」印を含む)をタップ → 確認モーダル(当日は電話の案内を追加)→ 送信。連絡済みの行は「休み連絡済」→ 室長が四択を押すと「教室確認済」。POST は `{dateKey, slotNumber}` だけで、科目・種別はサーバーが日程計算から引く(共有純関数 `isParentLessonAbsenceReportable` をサーバー検証とページの両方で使う)。検証順 400 → 409(対象コマ)→ 409(既に連絡あり)→ 429 → `create()`。文書 ID は決定的 `abs-{トークン指紋}-{日付}-{限}`(二重連絡を原子的に弾く。生徒 ID `sNNN` は欠番再利用のため鍵にしない)。GET は `absenceKey` の単一フィールド範囲条件だけで状態を引く(複合インデックス不要)。回数制限はトークン 1 日 5 → 10 件。`markParentMessagesNotified` に `stage`(`acknowledged` / `notified`・省略は旧互換の notified)と `resolution` を追加(新しい関数は作らない)。(functions/src/parentPortal.ts・functions/src/index.ts・src/utils/parentSchedule.ts ＋ generated・ParentPortalPage.tsx・parentPortalPageModel.ts)
  - regression-reviewer の監査(ブロッカーなし・「休み/振無休」の切り出しは機械照合で挙動同一)を受けて同じ push で修正: (a) **処理済みにするのは、保存した盤面に休みの記録(休み/振無休)が実在する連絡だけ**(`hasParentAbsenceRecord`)。四択のあと盤面の「元に戻す」や休み解除で消してから保存した連絡は一覧へ戻る(保存待ちだけが残って処理済みになる穴を封鎖)。(b) 一覧を**開いている教室の連絡だけ**に絞る(`selectParentMessagesForClassroom`。教室切替直後の 1 レンダーに、前の教室の生徒 ID で新しい教室の別人を休みにしうる・INV-08)。(c) 畳んだときの入口を右下 → **左下**へ(右下は開発用教室の確認リスト z-index:2000 と重なり押せなくなる)。(d) 「振替先を今決める」の振替元を**時限まで**見る(同日同科目 2 コマで別コマを指さない・INV-06/INV-11)。選択トークンは在庫行自身の値で作る `resolveRemainingOriginToken`(台帳へ日付だけで積まれた通常授業の休みに `日付#限` を渡すと一致せず**最古の振替元へフォールバック**するため。回帰テストで固定)。(e) 配置モードへ入るかは**その科目の在庫行**の残数で判定(`resolveParentMakeupPlacement`。生徒単位の合計で見ると、先取り済みの科目で在庫の裏付けが無い振替が置かれる)。(f) 同じコマに本人の席が複数あり科目で決められないときは推測しない。(g) 週へ移れなかったときは即座に失敗を返す(`jumpToWeekByDate` が真偽を返す)。(h) 再通知の注意文を「保存されなかった」の断定から「保存された盤面で確認が取れなかった」へ。
  - test: サーバーが書く連絡 doc と盤面側の読み取りを実物どうしで噛み合わせる契約テスト(src/utils/parentMessages.contract.test.ts)。片側だけ形を変えると「保護者は送れたのに室長のモーダルに出ない」になるのを CI で検出する。基本データの QR の紙の案内文を「授業予定の確認とお休みの連絡」へ。

## v1.5.549 (2026-09-18)
- feat: 室長の自教室復元(フラグ `managerSelfRestore`・開発用教室限定)をオーナー指示で変更。(1) **パスワード要求をやめ、画面中央の大きな確認モーダル**(alertdialog・幅760px・文字17px〜)を必ず挟む。(2) そのモーダルに**「復元しても戻らないもの」**を表示し、内部用語をアプリ上の呼び名へ置換(授業台帳→生徒日程表の「通常授業履歴」に出る記録／操作ログ→操作の記録。内部語の混入はテストで禁止)。(3) 対象を**直近7日→3日**へ短縮。(4) 開発者の入口が開発者画面と二重になる点はオーナー了承。実装は「取得(準備)」と「読込(確定操作)」を別ハンドラに分け、準備段では画面のデータを書き換えず、確定時に取得した教室IDでもう一度3者一致を照合、教室を開き直したら確認待ちデータも破棄(INV-08)。(src/components/backup-restore/managerSelfRestore.ts `buildManagerSelfRestoreConfirmation`・BackupRestoreScreen.tsx・App.tsx `prepareOwnClassroomRestore`/`confirmOwnClassroomRestore`・App.css・docs/spec-save-restore.md §4-1・確認リスト s-1/s-2 差し替え)

## v1.5.548 (2026-09-18)
- feat: 室長が自教室だけをサーバーバックアップ(15分毎・直近7日)から復元できる入口をバックアップ/復元画面に追加(オーナー要望 2026-09-18・フラグ `managerSelfRestore`=開発用教室限定で先行)。ログインパスワードの再認証 → 自教室の時点データを取得 → 規模を見せて最終確認 → **画面へ読込のみ**で、確定は室長の「保存」(サーバーへ直接書く復元関数は作らない・保存前は Undo 可)。教室取り違え防止(2026-06-06 事故)として、ハンドラは教室IDを引数に取らず、室長は「担当=開いている=復元対象」の3者一致・応答の教室ID照合・取得中の教室切替検知を通す。Cloud Functions/ルールの変更なし(`downloadClassroomFromServerAutoBackup` は元から担当教室のみ許可)。(src/components/backup-restore/managerSelfRestore.ts・BackupRestoreScreen.tsx・App.tsx `restoreOwnClassroomFromServerBackup`・adminFunctions.ts `listRecentFirebaseServerAutoBackupSummaries`・テスト managerSelfRestore.test.ts / managerSelfRestore.wiring.test.ts / featureRollout.test.ts)
- fix: 【INV-08 教室分離】「直前の状態に戻す」(Undo)が教室を開き直しても残り、別教室の盤面で押すと前の教室のデータが入る穴を塞いだ(8316830 / v1.5.300 は applyWorkspaceSnapshot と logout でしか破棄しておらず `openClassroom` が漏れていた・2026-06-13 再発と同型。室長復元が Undo を安全弁にするためレビューで発見)。Undo に取得元の教室IDを持たせて戻す前に照合(権威=`src/utils/classroomScopedUndo.ts` `canApplyUndoSnapshotToClassroom`)＋`openClassroom` でも破棄。兄弟監査: 同じ callable を使う「他教室バックアップ読込(Feature B)」にも応答の教室ID照合と取得中の教室切替検知を追加(INV-08)。QR 提出は復元で不変(INV-07・読込後の盤面再マウントで自己修復が走る)。(src/App.tsx・テスト classroomScopedUndo.test.ts / managerSelfRestore.wiring.test.ts)
- docs: `docs/spec-save-restore.md` §4-1 を新設(2026-06-10 の「室長への開放は見送り」を、自教室・直近7日・パスワード再認証・読込→保存確定の条件で改定)。確認リストに s-1〜s-3 を追加(版は v1.5.540 据え置き)。

## v1.5.547 (2026-09-18)
- docs: 2 社目受け入れ計画を第 3 版へ(§2-A 確認 1〜3 のオーナー回答=タブ名は「コマ表アプリ_教室名」・薬円台削除と請求許可者切替は了承・会社登録は専用コマンド。実装は次セッションから、§8 に着手順) (docs/plan-2026-09-18-second-company-onboarding.md)

## v1.5.546 (2026-09-18)
- docs: 2 社目の受け入れ計画を第 2 版へ(D-1〜D-8 のオーナー回答を反映。既存利用者(緑が丘・日大前)への影響を §2-A に集約し、影響あり 3 件=タブ名を教室名のみ・薬円台校の削除・請求許可者の member 化 を確認欄に。請求 P-11・登録時のキー入力 P-12・薬円台削除後の記述整理 P-0 を追加) (docs/plan-2026-09-18-second-company-onboarding.md)

## v1.5.545 (2026-09-18)
- docs: 2 社目の受け入れ計画を起案(既存運営会社=株式会社アーチ(緑が丘・日大前)・フォークを切らず会社別プロファイル＋会社別ビルドで受け入れる方針・事前準備 P-1〜P-10・当日手順・要望対応手順・フォーク切替基準・判断点 D-1〜D-8)。上位計画 §7 Phase 1 から参照 (docs/plan-2026-09-18-second-company-onboarding.md, docs/plan-2026-09-15-multi-company-architecture.md)

## v1.5.544 (2026-09-18)
- feat: 複数会社展開 Phase 1 T1-1・会社レイヤの入口 `src/company/profile.ts` を新設(CompanyProfile: 会社キー=main・アプリ名・既定ロゴ・役割名辞書・機能の会社既定(派生値)・会社版番号・帳票フック・画面フック。既定値=スクールIEの現行値で全項目が出力不変)。コア本体は alias `@company/profile`(vite/vitest/tsconfig で同一定義)で読む。フォークが触ってよいのは src/company/ だけ (src/company/profile.ts・test, vite.config.ts, vitest.config.ts, tsconfig.app.json, docs/spec-multi-tenant.md §11)
- feat: Phase 1 T1-2・機能フラグを「基本スコープ → 会社既定」の 2 段解決へ(オーナー確定 2026-09-16・教室別上書きは 3 段目として予約のみ)。会社既定はコア台帳 `src/utils/companyFeatureDefaults.ts`(自己完結・sync-shared で functions へ複製)に置き、`isFeatureEnabledForClassroom` とサーバー述語(保護者ポータル `isParentPortalEnabledForClassroom`・質問 AI `isQuestionAiAnswerEnabledForClassroom` 新設)が同じ関数 `resolveFeatureEnabledByLayers`・同じキーで解決(片側だけ会社既定を見る非対称を構造で防ぐ)。台帳は空=既存運営会社は従来どおり。パリティ/配線テスト追加 (src/utils/featureRollout.ts・companyLayer.test, functions/src/parentPortal.ts・questionAiAnswer.ts・index.ts・generated/companyFeatureDefaults.ts・companyFeatureDefaults.parity.test・featureCompanyLayer.test, functions/scripts/sync-shared.mjs)
- refactor: Phase 1 T1-3・役割名(室長・教室管理者・開発者)とアプリ名を辞書経由に(役割名だけ・全域置換はしない・オーナー確定 2026-09-16)。対象=App.tsx のタブ名/ログイン題名/アカウント一覧の役割表示、日程表の「室長登録」と本体タブ未検出の警告文。埋め込み JS へは引用符・改行をエスケープして差し込む。既定辞書で出力不変(テストで固定・対象一覧は spec-multi-tenant §11-3) (src/App.tsx, src/utils/scheduleHtml.ts, src/company/roleLabels.wiring.test.ts)
- feat: Phase 1 T1-4・生徒/講師日程表・空フォーマットに会社レイヤの差し込み口(ヘッダ差替 `{{period}}{{nameLabel}}{{name}}{{page}}{{qr}}`・追加注記・既定ロゴ)を埋め込み JS に追加。payload とは別に `COMPANY_REPORT_HOOKS` を 1 回だけ埋め込む(別タブ同期で消えない)。ロゴ欄の中身は `renderLogoBoxInner` 1 か所に集約し、空フォーマットのロゴ置換を placeholder 一致から logo-box 全体の置換へ(既定ロゴがあっても利用者ロゴが優先)。既定は全項目空=従来の出力と同一 (src/utils/scheduleHtml.ts, src/company/reportHooks.wiring.test.ts)
- feat: Phase 1 T1-5・盤面ツールバー(質問・要望の右)とメニュー(既存 5 項目の下・ログアウトの上)に会社プロファイルの追加ボタン/項目の登録口。押したときに渡すのは { classroomName, weekStartDate } だけ(コア内部 state は渡さない)。既定は空=DOM 不変(jsdom テストで固定) (src/components/schedule-board/BoardToolbar.tsx, src/components/navigation/AppMenu.tsx, src/components/schedule-board/ScheduleBoardScreen.tsx, src/company/screenExtensions.wiring.test.ts)
- test: `isDevelopmentClassroomIdentity` 呼び出し数の字面テストを、質問 AI の判定が questionAiAnswer.ts へ移った配置に追随(index 5→4・questionAiAnswer 1) (functions/src/developmentClassroomIdentity.test.ts)
- docs: spec-multi-tenant に §11 Phase 1 追補(プロファイル・2 段解決とコア台帳の理由・役割名の対象一覧・帳票フック 6 項目・画面フック・完了時の判断)。計画 §7 Phase 1 に状況を追記、spec-index を更新 (docs/spec-multi-tenant.md, docs/plan-2026-09-15-multi-company-architecture.md, docs/spec-index.md)
- chore: 確認リストに Phase 1 の「見た目が変わっていないこと」を確かめる m-1〜m-3 を追加(版 v1.5.540 は据え置き) (src/utils/verificationChecklist.ts・test)
- test/docs: regression-reviewer 監査の反映。空フォーマットのロゴ置換の挙動(利用者ロゴ > 会社既定ロゴ > ロゴ欄・校舎名/題名の差し込みと併存)を埋め込み JS の実体で固定(旧 placeholder アンカー方式へ戻すと落ちる)、会社既定 'on' を段階公開機能(parentPortalQr)に書かない歯止めテスト、companyKey と env workspaceKey の一致テスト、featureRollout.ts の questionAiAnswer コメント追随、spec-multi-tenant §11 の注記(index.html の宿題・'on' の制約・辞書の対象外・ヘッダ差替の副作用)と §9 件数訂正 (src/company/reportHooks.wiring.test.ts・profile.test.ts, src/utils/companyFeatureDefaults.test.ts・featureRollout.ts, docs/spec-multi-tenant.md)

## v1.5.543 (2026-09-17)
- feat: 確認リストの項目を「前提(任意1行)／操作(1〜2個)／見るところ(最大4)」の3段に分け、全15項目を短く書き直した(オーナー指摘「手順が多すぎて大変」。ナビゲート機能ではなく書き方を軽くする案を選択)。準備 y-1 を先頭に移し、以降は読み込んだ日大前データの上で行う前提にして項目ごとの準備を削減。上限はテストで固定。id・版(v1.5.540)は据え置きで下書きは生きる。確認項目 c-3 追加 (src/utils/verificationChecklist.ts・test, VerificationChecklistPanel.tsx, App.css)

## v1.5.542 (2026-09-17)
- style: 開発用教室の確認リストパネルの文字を 11〜12px → 15〜18px に拡大し、幅 360px → 560px・高さ上限 70vh → 85vh に広げた(オーナー指摘「文字が小さすぎて読めない」)。確認項目 c-2 を第15版として追加(版 v1.5.540 は据え置き) (src/App.css, src/utils/verificationChecklist.ts・test)

## v1.5.541 (2026-09-17)
- chore: 確認リスト第14版に、日大前・緑が丘の本番(旧版で 1/1→1/29・1/2→1/30 を丸ごと振替→休日設定済み)へ後から「休)」を付ける手順の予行 y-1〜y-4 を追加。オーナー判断で薬円台校は検証用教室に登録せず、開発用教室へ日大前のバックアップを読み込んでオーナーが操作する。書きかけの下書きを消さないよう版(v1.5.540)は据え置き (src/utils/verificationChecklist.ts・test, CLAUDE.md)

## v1.5.540 (2026-09-17)
- chore: 開発用教室の確認リストを第13版(v1.5.540)に。結果待ちの b-2 を残し、v1.5.538/539 の「休)」表示・丸ごと振替/休日設定の記録保持・休日解除後の席操作・生徒日程表の振替欄(元起点・未定)を確かめる r-1〜r-8 を追加 (src/utils/verificationChecklist.ts・test)
- docs: CLAUDE.md に「新機能追加・修正のたびに確認リストを必ず更新」(オーナー指示 2026-09-17)を追記

## v1.5.539 (2026-09-16)
- fix(INV-06/INV-02): 休日セルに残した出欠記録(v1.5.538 の休日記録・丸ごと振替の移動元記録、および休み等)が、盤面の再マージ(読込時・名簿/テンプレ/設定変更時)で消えていたのを是正。休日分岐(8559c28「休日に盤面の授業を持ち込まない」)はテンプレ側セルを土台に保ったまま、机ごとの出欠記録を引き継ぐ(`carryBoardStatusRecordsOntoClosedDayCell`)。記録のある机に限り講師ブロックも引き継ぎ、休日解除後に講師が空のまま戻らない(記録の講師名と机の講師がずれ講師日程表・給与から落ちる INV-01)状態を防ぐ(regression-reviewer 監査)。本番3教室の保存データで対象セルは0件(読み取り実測)。フラグ OFF でも「定休日の曜日を後から追加」「臨時営業日を定休日に戻す」で記録が消え、振替コマの休みが未消化から無言で減っていた経路も同時に塞がる (src/components/schedule-board/ScheduleBoardScreen.tsx)
- feat(INV-06): 休日解除後、休日記録の席は移動元記録の席と同じメニュー(生徒追加/体験/メモ/表示解除)。休日中のセルの休日記録・移動元記録は解除ボタンだけ(移動元記録は従来クリックで弾かれ解除できなかった)。移動/入替で着地した席の休日記録は移動元記録と同じく消える(休み/振無休の保持=Issue #57 は不変) (`isStaleSeatMarkerStatus`・`resolveEmptySeatMenuVariant`・`resolveDisplayRecordClearButton`)
- test(INV-06): 上記の回帰固定 +16 件(inv06-holiday-record-retention.matrix)。docs: spec-makeup-stock §B-2-2c/§3-1・spec-invariants INV-06 補記のガード一覧

## v1.5.538 (2026-09-16)
- feat(INV-06/INV-05): 振替元「休)」表示・振替欄の元起点統一・丸ごと振替/休日設定の記録保持(スクールIE要望・オーナー確定 2026-09-16・機能フラグ `transferSourceRestDisplay`=**development-only**)。①別日移動の移動元マーカー(moved)を「休)→先」表示(内部は moved のまま・在庫会計不変) ②丸ごと振替が振替元の通常授業の生徒ごとに moved 記録を残す(`computeWholeDayTransfer.leaveSourceRestMarkers`・台帳不触・記録が残る日は再実行ブロック) ③休日設定が記録を消さず、在庫へ返した配置/出席/振無休を新種別 `holiday`(表示専用・会計は moved と同じ無視)へ変換(`convertHolidayDeskEntriesToRecords`) ④生徒日程表の振替欄を元コマ起点「科目 元 → 先/未定」に統一(先起点の行と重複排除・「未定」の根拠は未消化一覧の正本 `rawMakeupStockEntries` から payload `outstandingMakeupOrigins`) ⑤moved/holiday を日程表 payload に載せるのは初めてなので講師日程表・回数表・給与/交通費・別タブD&D・保護者ページから除外するガードを追加。OFF の教室は既存テスト 1963 件を無改変で緑=挙動不変 (src/utils/featureRollout.ts, src/components/schedule-board/types.ts・ScheduleBoardScreen.tsx・makeupStock.ts・lessonLinks.ts・BoardGrid.tsx, src/components/board-share/BoardShareScreen.tsx, src/utils/scheduleHtml.ts・scheduleViewData.ts・parentSchedule.ts(+functions/src/generated)・studentLessonLedger.ts・pdf.ts, src/components/schedule-view/scheduleViewMove.ts)
- test(INV-06): 上記の回帰固定 +71 件(inv06-whole-day-transfer.matrix 拡張・inv06-holiday-record-retention.matrix 新設・transferSourceRestDisplay.test 新設・lessonLinks/makeupStock/scheduleHtml/scheduleViewData/parentSchedule/studentLessonLedger)。mutation 16 件で「修正なしで落ちる」を確認
- fix(INV-05/INV-06): 全コマ削除(丸ごと振替 Phase A と共通の `disposeDayDeskEntries`)が表示専用の出欠記録(`holiday`・`moved`)を「削除された授業」として予定数/希望数 −1・抑止キー・件数に数えていたのを処分対象外に是正(regression-reviewer 監査 H1。moved 分は OFF 経路の既存バグで、別日移動元の日を全コマ削除すると移動先に置いた授業と二重処分になっていた)。回帰テスト +対照 (src/components/schedule-board/ScheduleBoardScreen.tsx・inv06-whole-day-transfer.matrix.test.ts)
- test: 新設した scheduleHtml の payload テスト(ON=開発用教室)が `.env.local` の `VITE_FIREBASE_WORKSPACE_KEY` に依存し CI(env なし)で赤になっていたのを `vi.stubEnv` で固定(同ファイル既存テストと同じ作法) (src/utils/scheduleHtml.test.ts)
- refactor: 「未定」判定に使う未消化 origin の射影 `toOutstandingMakeupOriginEntries` と盤面の在庫キー解決 `createBoardStudentStockIdResolver` を makeupStock.ts に一本化し、盤面と App.tsx の別タブ同期(盤面 unmount 中の唯一の同期経路)の両方から同じ権威で `outstandingMakeupOrigins` を渡す(監査 M4) (src/components/schedule-board/makeupStock.ts・src/App.tsx)
- docs: 仕様正本を先行改定(spec-makeup-stock §1-B/§B-2-2b/§B-2-2c/§B-2-3/§3-1・spec-lecture-stock §4-2①②・spec-schedule-pdf §E-1(「開発用教室のみ」は誤りで all-classrooms 昇格済み(2026-06-27)に訂正)/§E-1-1・spec-invariants INV-06 補記・spec-parent-portal §D-3/§K-3・spec-student-schedule-dnd §C-1/§E)

## v1.5.537 (2026-09-16)
- docs(INV-08): オーナー確定「テスト教室(担当の先生)は開発用教室と同じ扱い」を仕様本文へ(kind=development/sandbox で機能解放も混入防止ガードも分けない・kind を見てよいのは会社ごとの開発用教室を 1 件決める resolveDevelopmentClassroomId だけ)。挙動の変更なし(v1.5.534 時点の実装がそのまま正となる) (docs/spec-multi-tenant.md §4-2-11・§10-7 を解決済みへ, src/utils/developmentClassroomRegistry.ts, functions/src/generated/developmentClassroomRegistry.ts, src/utils/featureRollout.test.ts)

## v1.5.536 (2026-09-16)
- test: `tools/invoked-directly.test.mjs` のバックスラッシュ相対パス検証を Windows 限定に(Linux の CI Tests で落ちていた・v1.5.535 のデプロイ自体は成功) (tools/invoked-directly.test.mjs)

## v1.5.535 (2026-09-16)
- refactor(INV-08): 検証用教室の識別子型 `DevelopmentClassroomIdentity` から `name` を削除し、`{ id }` だけにした。教室名だけを渡す旧形(`{ name: classroomName }`)が**コンパイルエラー**になり、development-only 機能が開発用教室で静かに無効化される回帰を型で止める (src/utils/developmentClassroom.ts・src/components/schedule-board/ScheduleBoardScreen.tsx・src/utils/scheduleHtml.ts)
- refactor(INV-08): サーバー側 `isDevelopmentClassroomIdentity` を同型 string 2 引数から名前付き引数 `{ workspaceKey, classroomId }` に変更(順序を取り違えても型が通り静かに false になるのを防ぐ)。呼び出し 6 か所を追随 (functions/src/developmentClassroomIdentity.ts・functions/src/index.ts・functions/src/parentPortal.ts)
- test(INV-08): `isDevelopmentClassroom` / `isFeatureEnabledForClassroom` の呼び出しを **src 全体走査**で固定する兄弟テストを追加(2 ファイル限定だった字面テストが新規ファイルの呼び出しを見逃す穴を塞ぐ・App.tsx の CRLF も正規化して走査) (src/utils/developmentClassroom.callSites.test.ts)
- test(INV-08): `requireClassroomAccessMember` の配線(developer のときだけ教室 doc を読み、その結果を `resolveClassroomAccessDecision` に渡す)と、`saveDevelopmentClassroomSnapshot` の developmentOnly 分岐(未登録の会社は failed-precondition)を字面スキャンで固定 (functions/src/classroomAccess.test.ts・functions/src/developmentClassroomIdentity.test.ts)
- refactor: CLI ツールの「直接実行されたときだけ動かす」判定が 3 方式に分かれていたのを共通ヘルパ 1 方式へ統一(`node:fs.realpathSync` で実体比較。ジャンクション/シンボリックリンク越しや相対パス起動で無言 exit 0 しない) (tools/invoked-directly.mjs 新設・tools/*.mjs 7 本・functions/scripts/sync-shared.mjs)

## v1.5.534 (2026-09-16)
- docs: マルチテナント(会社=workspace)の境界仕様を新設(会社の壁/開発用教室レジストリ/越境ガード/ツールの棟指定必須・Phase 0 T0-1) (docs/spec-multi-tenant.md, docs/spec-index.md)
- chore: 複数会社展開 Phase 0 T0-4・運用ツール(tools/*.mjs)の workspace 既定値 'main' を廃止し `--workspace` を必須化(6-1/6-12 の是正)。`copy-prod-classroom-to-staging.mjs` は既定教室(日大前)も廃止し `--classroom` 必須に。vitest の import で main() が走らないよう shebang を除去し invokedDirectly ガードを追加、呼び出し側(functions-logs.yml・docs)も追随 (tools/copy-prod-classroom-to-staging.mjs, tools/lesson-history-diagnose.mjs, tools/lesson-ledger-report.mjs, tools/verification-checklist-report.mjs, tools/firebase-first-classroom-helper.mjs, .github/workflows/functions-logs.yml, docs/handoff-popup-sync-and-dnd.md, docs/spec-save-restore.md)
- fix(INV-08): テナント(会社=workspace)越境ガードを追加 — 開発者会員の callable は教室 doc の実在を確認してから通す(別会社/存在しない教室 ID の素通りを封鎖・functions/src/classroomAccess.ts・functions/src/index.ts requireClassroomAccessMember)。配布用盤面の共有ドキュメントに workspaceKey を書き足し(読みは無改変・src/integrations/firebase/boardShare.ts)、Firestore ルールに会社越境の遮断テストを追加(firebase/rules/firestore.rules.test.ts)
- fix(INV-08): 検証用(開発用・テスト)教室の判定を「教室名/曖昧ID」から**会社(workspaceKey)ごとの教室ID登録台帳**へ是正(計画 §6-2)。他社が「開発用教室」という名前の教室を作っても検証用特権(Feature B・先行機能・保護者QR・AI即答)が付かない (src/utils/developmentClassroomRegistry.ts 新設・src/utils/developmentClassroom.ts・src/utils/featureRollout.ts)
- refactor: クライアント/サーバーの二重実装(手書きコピー)を解消し、functions は sync-shared の生成物を読む薄いラッパへ。ズレはパリティテストが検出(計画 §6-3) (functions/scripts/sync-shared.mjs・functions/src/generated/developmentClassroomRegistry.ts・functions/src/developmentClassroomIdentity.ts・functions/src/developmentClassroomRegistry.parity.test.ts)
- fix(INV-05/INV-08): 機能フラグの教室判定に教室ID を渡すよう配線を修正(教室名だけ渡す旧形が残ると開発用教室で development-only 機能が無効化される)。副作用として**テスト教室(test_classroom_20260507_dai)でも盤面側の development-only 機能(盤面ベース予定数・講習履歴・AI即答表示)が有効化**される(旧配線は教室名だけで判定していたため偶然 OFF だった。CLAUDE.md「テスト教室は開発用に準じて扱う」とサーバー側の既存判定に揃える。戻す場合は台帳の kind で絞る) (src/components/schedule-board/ScheduleBoardScreen.tsx・src/utils/scheduleHtml.ts・ScheduleBoardScreen.featureFlags.wiring.test.ts)
- fix: 開発用教室限定の保存実験(saveDevelopmentClassroomSnapshot)の教室ID直書き定数を廃し、会社ごとに台帳から解決(未登録の会社は failed-precondition) (functions/src/index.ts)

## v1.5.533 (2026-09-16)
- docs: 複数会社展開計画の残判断点を確定(方式B 上流フォーク・複製は2社目の要望を見てから／Phase 0→1 を今から着手) (docs/plan-2026-09-15-multi-company-architecture.md §9)

## v1.5.532 (2026-09-16)
- docs: 複数会社展開計画を第2版へ(§6 問題点15件のオーナー質疑結果を §10 に記録・機能スイッチは当面2段/開発用教室は会社ごとにID固定/請求は会社宛合算+教室宛/会社リポは私有/版はコア版+会社識別子/想定10〜30教室) (docs/plan-2026-09-15-multi-company-architecture.md)

## v1.5.531 (2026-09-16)
- fix: UTC の日付(toISOString().slice(0,10))のせいで JST 0:00〜8:59 に前日になっていた残り3か所を getJstTodayDateKey へ寄せた(請求書PDFの発行日 / 初期在庫登録の生徒選択肢の在籍判定 / 開発者管理画面の教室在籍数と教室追加の契約開始日初期値)。バックアップの日付キーはサーバー側で既に JST で、この3か所とは無関係と確認 (invoicePdf.ts, BackupRestoreScreen.tsx, DeveloperAdminScreen.tsx, jstDateRemainingSites.test.ts)

## v1.5.530 (2026-09-15)
- docs: 複数会社展開に向けた構成見直しの計画を起案(会社=workspace で DB は1つのまま・フロントは上流フォーク方式・共通/会社固有の判定基準・現行の問題点15件・Phase 0〜4・オーナー回答欄) (docs/plan-2026-09-15-multi-company-architecture.md)

## v1.5.529 (2026-09-15)
- chore: v1.5.528 退塾改定のレビュー残課題3件を解消(INV-02/INV-10・オーナー承認済み)。(1) 台帳 INV-10 節に「テンプレ固定日前の週も生徒の退塾では max(退塾日, 今日[JST]) 以降のテンプレ由来通常授業だけ剥がれる」例外を追記し詳細は INV-02 節へ参照(保証文は不変)。(2) JST の「今日」を返す TS 関数の重複(billing.ts `getJstTodayDateKey`＝盤面/請求・scheduleViewData.ts `getScheduleTodayJstKey`＝日程表)を新設 `src/utils/jstDate.ts` の `getJstTodayDateKey` 1 つに統合(挙動不変・UTC 15:00 境界)。埋め込み JS 写しとの一致を境界7時点で突き合わせる jstDate.test.ts を追加。(3) INV-02 マトリクスに「別の日から移動してきた生徒(makeup 扱い)は退塾日以降でも剥がさない」行を追加(剥がし判定が makeup も対象にすると落ちることを確認)。(jstDate.ts, billing.ts, scheduleViewData.ts, ScheduleBoardScreen.tsx, BillingAutomationScreen.tsx, scheduleHtml.ts コメント, inv02-manual-edit-persistence.matrix.test.ts, docs/spec-invariants.md INV-02/INV-10)

## v1.5.528 (2026-09-15)
- fix: **生徒の退塾日を「その日から非在籍」に改定**(INV-01/02/04/05/06/09/10・確認リスト v1.5.527 b-2 要改善・受付 20260915-131600682-f14273d0「今日の盤面からも消してほしい・退塾日当日はもう退塾」「非在籍生徒表示で削除ボタンが出ない」・オーナー決定 2026-09-15)。在籍は退塾日の前日まで。判定を `isStudentWithdrawnOnDate` に一元化し、`isActiveOnDate`／`resolveScheduledStatus`／新設 `resolveManagedStudentRosterStatus`(生徒の名簿表示・学年列・退塾/削除ボタン)と写し(functions `isStudentActiveOnDate`=毎月15日の在籍数記録、`parentSchedule.isParentStudentActiveOnDate`→functions 生成物を再同期=保護者QR、日程表の生徒用 `isStudentVisibleInRange`=scheduleViewData.ts と埋め込みJS、講習QRトークン発行対象 App.tsx)を同じ境界に揃え、4 か所+権威の一致表テストで固定。**盤面(INV-01/02/10)**: 既に盤面にある週は Issue #28 の保持分岐やテンプレ固定日前の凍結で退塾生徒の通常授業が残るため、読込と名簿/テンプレ/設定変更の再マージ(2 か所に複製されていた処理を `remergeBoardWeekWithManagedData` に集約)の先頭で、**テンプレ由来の通常授業だけを max(退塾日, 今日[JST]) 以降で外す** `stripWithdrawnStudentsFromBoardWeek` を追加(テンプレ固定日の前後を問わない・固定日前の週は剥がしのみでテンプレ再マージしない・**昨日以前の盤面には触れない**)。退塾ボタンでも編集の日付入力でもその場で反映。手置きの講習・振替・手動追加・移動(同日移動/席入替を含む)・出欠記録は消さず、manualTeacher や出欠記録のある机は講師を残す。非 manual 講師の机は空になる(テンプレ足場の追従・今日以降のみ許容・講師日程表と一致を固定)。**在庫(INV-05/06)**: 振替の元の自動算出(`computeAutomaticShortageOrigins`／`computeScheduleConflictOrigins`)は退塾日当日の休日・コマ重なりから元を作らなくなり、旧定義より 1 件減る(新しい定義として受け入れ)。回数表の予定数も退塾日当日を数えない。**警告・割振対象(INV-09)**: 盤面の生徒追加候補・自動割振の対象からも退塾日当日から外れる。**日程表(INV-04)**: 生徒一覧は退塾日当日から出さない。日程表の「今日」を UTC から JST に修正(生徒・講師とも・JST 0:00〜8:59 に前日扱いだった)。v1.5.527 の一覧だけの特別扱いは生徒判定と同一に整理(押した直後に非在籍一覧へ移る回帰テストは維持)。削除ボタンは退塾日当日から出る。退塾確認文を新定義に更新。**高3卒業**は自動補完の退塾日を表示 3/31 のまま、3/31 まで在籍・4/1 から非在籍(自動補完日だけは「その日まで在籍」・手入力の退塾日は当日から非在籍)。**講師の退職日は変更なし(当日在籍)**。過去の退塾生徒も在籍の最終日が1日早まる(オーナー承知)。回帰テスト: 前日/当日/翌日を isActiveOnDate・名簿・削除/退塾ボタン・請求・functions 記録・保護者QR(ハンドラも生成物で)・日程表(TS/埋め込みJS・JST)・予定数・盤面の生成と剥がし(単独/同コマ他生徒/昨日以前は残る/固定日前の週/講師日程表一致/配線)・卒業 3/31/4/1、INV-02 マトリクス 5 行・INV-06 マトリクス 3 行(basicDataModel.ts, withdrawGuard.ts, ScheduleBoardScreen.tsx, scheduleViewData.ts, scheduleHtml.ts, parentSchedule.ts, functions/src/monthlyStudentCount.ts, App.tsx, lectureStock.ts・docs/spec-basic-data.md §B/§C/§H, docs/spec-parent-portal.md P-6, docs/spec-invariants.md INV-02/06)
- chore: 確認リストを第12版 v1.5.528 に差し替え(b-2 を新定義の確認手順に)(verificationChecklist.ts)

## v1.5.527 (2026-09-15)
- fix: 基本データの「退塾」ボタンを押しても生徒が翌日まで在籍一覧に残っていた(確認リスト その他 2026-09-14「押した瞬間に非表示に」)。生徒一覧の振り分けだけ、退塾日が今日の生徒も「非在籍生徒表示」側へ移す(isStudentInWithdrawnRosterList)。退塾日は今日のまま記録し、盤面・請求・保護者QRの在籍判定(当日は在籍)は変えない(前日付けにする案は今日の授業・請求まで外れるためオーナーが不採用)。回帰テスト: 押した直後に非在籍一覧/退塾日は今日のまま・共有判定は当日在籍/未定・将来・過去・卒業の振り分け/画面がこの判定を使う source-scan(withdrawGuard.ts, BasicDataScreen.tsx・docs/spec-basic-data.md §H)
- chore: 確認リストを第11版 v1.5.527 に差し替え(b-2 のみ・第10版 k-11/k-12/h-10 は OK)(verificationChecklist.ts)

## v1.5.526 (2026-09-14)
- fix: 保護者QRページで**振替に回した日(振替元)に何も出なかった**(確認リスト第9版 k-11「休みとなった日が行表示されない」)。真因は、日付メニューの丸ごと振替は振替元の机を空にするだけ、生徒のドラッグ移動は振替元に「移動」記録(保護者ページでは非表示)を残すだけで、どちらも振替元に「休」が無かったこと(開発用教室 生徒A 9/23→9/30 で実データ確認)。振替先の振替コマ(makeupSourceDate＋元コマの限)から逆に引き、振替元の日に「お休み＋振替先」を補う。同じ限・科目の行が既にあれば足さない(休みで振替先が引けていなければ埋める)／振替コマ自体を休みにした分(在庫へ戻った)からは補わない／臨時・祝日休みから振替に回した分は「教室休み」の行に振替先を添える。開発用教室の全生徒×6か月で新旧を比較し重複・他生徒混入なしを確認。回帰テスト: 丸ごと振替/ドラッグ移動/範囲外の振替先/既存の休みと重ねない/教室休み/本人以外の振替を付けない(修正を外すと6件落ちる)。regression-reviewer 指摘を同一 push で反映: 同じ限に別の日から来た出席済み振替があっても休みを隠さない(A-2)／丸ごと振替・移動の振替先を休みにしても振替元の行を残す(A-3)／同じ科目・限の別生徒の振替を付けない回帰テスト(A-1)／講習コマから補わない回帰テスト／パリティ比較の除外を「振替先つきの休み」に限定(B-3)。※保護者ページは保証台帳 INV-04(日程表の経路一致)の対象外のため INV-ID なし(対象へ含めるかはオーナー判断待ち)(src/utils/parentSchedule.ts・functions 生成物を再同期・docs/spec-parent-portal.md §D-3/§D-5)
- style: 保護者QRページの振替の補足を**1行に収まる短い表記**に(k-11「振替日付も含めて1行表示」・教室休みの行だけは振替先が多いと折り返す A-4): 「9/30 5限に振替」「9/23 5限の振替」「出席（9/23 5限の振替）」「9/19 2限分 振替なし」「振替日は調整中」。列幅・余白を詰め、教室休みの行は時限欄まで本文を広げた。実ブラウザで幅390pxは全行1行・360pxは「今日」印の行だけ折り返しうることを計測(parentPortalPageModel.ts, ParentPortalPage.tsx)
- fix: 基本データで追加直後の生徒の QR ボタン(保存待ち)のスピナーが見えなかった(k-12)。App.css 後方の共通 `.button-spinner` が白い線で、白いボタンの上では見えなかったのが原因。保存待ちのボタンだけ青い線で描き、文言を「QR準備中」に(parentPortalQr.ts, BasicDataScreen.tsx, App.css・source-scan テスト)
- feat: 生徒日程表の「通常授業履歴」で**振替元列を廃止し、状態欄に振替元・振替先・未消化をまとめて表示**(確認リスト その他 2026-09-14)。例「休み（振替先 9/30 5限）」「出席（振替元 9/23 5限）」「休み（未消化）」「未消化（手動調整）」。サーバーが台帳 1 行(生徒×科目)の中で期間フィルタ前に突き合わせる(振替を休んだら次の振替先へ連鎖・同じ日の2コマは限で振り分け・`linkLessonHistoryMakeups`・表示文字列 statusText)。そのため生徒授業台帳のトークンを 4 状態とも `日付#限|種別|振替元日|振替元限` にそろえた(旧は出席・振無休に振替元日なし、どれも限なし。末尾追加なので旧トークンも読める＝この版で保存した後の台帳から限が出る)。回帰テスト: 突き合わせ8件(修正を外すと落ちる・休みの記録が無い振替元からの連鎖 A-3 と講習/通常を混ぜない A-6 はレビュー指摘で追加)/台帳トークン/応答の正規化で新項目を落とさない/表の列(src/utils/lessonHistory.ts と functions/src/lessonLedgerHistory.ts の複製・パリティ緑, studentLessonLedger.ts, lessonHistoryMessage.ts, scheduleHtml.ts・docs/spec-save-restore.md §8-1c, plan-2026-09-11 §6)
- chore: 確認リストを第10版 v1.5.526 に差し替え(k-11/k-12/h-10)(verificationChecklist.ts)

## v1.5.525 (2026-09-14)
- fix: 講師を削除して別画面へ行き盤面に戻る(またはリロード)と、削除した講師が同コマの別の机に再出する不具合を修正(INV-02)。真因は盤面マウント時の自己修復 reconcileSubmittedTeacherPlacements が削除tombstoneを数えず、QR提出済み講師の「その講習での最後の登録机」を消すと未配置と誤判定して空き机へ置き直していたこと(バックアップ書き出しは無関係・画面切替で盤面が再マウントされるのが引き金)。講師メニューで講習登録の机を削除したときだけ tombstone に講習IDを残し(applyUserDeletedTeacherTombstone)、その講習IDの tombstone がある講師は置き直さない。講習IDの無い tombstone(通常授業机の削除・丸ごと振替・旧データ)は数えず揮発した提出配置の自己修復は従来どおり(名前/期間一致だと自己修復まで止まる経路があるため講習IDに限定・regression-reviewer 指摘)。旧データの tombstone しか残っていない講師は次の再マウントで1回だけ置き直され、それを削除すれば以後出ない。実例: 開発用教室 9/22 1・2限の講師A(ScheduleBoardScreen.tsx・inv02 マトリクスに回帰6件・spec-invariants INV-02 違反履歴)
- style: 右上の保存ボタンを状態で色分け。保存・保存中… = 赤／最新データ = 緑(オーナー指示 2026-09-14・旧「青固定」2026-08-29 を改定。saveButtonState.ts / BoardToolbar.tsx / App.css・spec-save-restore §1)

## v1.5.524 (2026-09-14)
- refactor: 質問への AI 即時回答(開発用教室のみ)の呼び出し先を Claude API 直(API キー)から **Claude on Google Cloud(Vertex AI)** へ変更。請求先を GCP にまとめるため(オーナー指示 2026-09-14)。API キーは不要になり、Cloud Functions の実行サービスアカウントで認証・リージョン既定 global。権限不足/モデル未有効化は結果画面に短い理由で出す(functions/src/questionAiAnswer.ts・@anthropic-ai/vertex-sdk・spec-developer-report §G-7)

## v1.5.523 (2026-09-14)
- feat: 「要望・報告」ボタンを「質問・要望」へ改名し、種類の並びを 質問 → 要望 → 不具合（開いたときの既定は質問）に変更。「#テスト と書いてください」の案内文を削除（テスト判定自体は残す）。盤面・日程表タブで同一（オーナー指示 2026-09-14・developerReport.ts / DeveloperReportModal.tsx / BoardToolbar.tsx / scheduleHtml.ts・spec-developer-report §B）
- feat: 質問への AI 即時回答を**開発用教室だけ**試験実装。質問を送ると記録・通知は従来どおり行ったうえで、利用者マニュアル＋質問文＋直近操作を Claude Sonnet 最新へ渡し、結果画面に「AI の自動回答（試験中）」を表示。API キー（functions env `ANTHROPIC_API_KEY`）未設定なら AI を呼ばず理由だけ出す。featureRollout `questionAiAnswer`＝development-only（functions/src/questionAiAnswer.ts・sync-shared でマニュアルを同梱・spec-developer-report §G-7）

## v1.5.522 (2026-09-14)
- feat: 未消化のまま退塾した生徒が「未消化講習／未消化振替」の一覧に残り続けていたので、**退塾済み(退塾日の翌日以降・高3卒業後)の生徒を一覧とツールバーのバッジ数から外した**(オーナー指示)。表示だけの絞り込みで在庫・台帳・保存データは変えない(退塾日を消せば再表示)。入塾前の生徒・名簿に居ない生徒は従来どおり表示。削除確認の残数警告と自動割振は絞り込み前の一覧のまま。回帰テスト: 退塾/当日/卒業/入塾前/ID無しの判定と配線(schedule-board/lectureStock.ts `excludeWithdrawnStudentStockEntries`, ScheduleBoardScreen.tsx, lectureStockWithdrawnVisibility.test.ts)

## v1.5.521 (2026-09-14)
- fix: 確認リストの読み取りツールが、アプリの送る「- その他: …」行を読めず**その他欄の要望を黙って落としていた**(v1.5.512/v1.5.518 のその他要望が未対応のまま残った真因)。1 行形式も拾うようにし、アプリの送信本文をそのまま読む回帰テストを追加(修正を外すと2件落ちる)(tools/verification-checklist-report.lib.mjs)
- feat: 保護者QRページの日程を**1コマ1行**の一覧にしてスクロール量を減らした(日付は同じ日の先頭行だけ・時限と開始時刻・テンプレ由来は「予定」印)。純関数 `buildParentScheduleRows` に切り出してテスト(確認リスト その他 2026-09-14・第9版 k-10)(parent-portal/parentPortalPageModel.ts・ParentPortalPage.tsx)
- feat: 保護者QRページで**振替の行に振替元**(「振替（振替元: 9月15日 4限）」)、休みの行に振替先(表記を「振替先:」に)を月日コマで出す。日程計算の権威 parentSchedule.ts が振替コマに `makeupOrigin` を付ける(配置の振替と、振替を出席/振無休にしたもの)。functions 生成物を再同期(パリティ緑)。回帰テスト: 付く/付かない/元コマ不明/同じ日(第9版 k-11)(src/utils/parentSchedule.ts, docs/spec-parent-portal.md §D-5)
- fix: 生徒日程表の「通常授業履歴」で、期間を変えても前の結果(既定の1年分)が残り範囲設定が効かないように見えた。既定を**今月の1日〜末日**にし、日付を変えたら「表示」を押さなくても読み直す(「表示」ボタンにもスタイルが当たっていなかった)。あわせて**記録開始より前の月を指定すると0件**になっていた(「to 以前で最新」の台帳文書が無い)ので、直後の台帳から期間で絞るフォールバックを追加(読み取りのみ・dateKey 単一フィールド索引)。回帰テスト: 既定期間の算出(月末・閏年)/変更で読み直す配線/フォールバックの呼び分けとクエリ形/index.ts の配線(第9版 h-9)(src/utils/scheduleHtml.ts, functions/src/lessonLedgerHistory.ts, functions/src/index.ts)
- fix: 基本データで生徒を追加してすぐ「QR」を押すと、サーバーの名簿(保存済みデータ)にまだ居ないため発行に失敗した。保存済みデータに居ない生徒の QR ボタンは**保存が終わるまでスピナーで押せない**ようにした(`resolveParentPortalQrRowState` の `pending-save`・保存済み id は `resolveSavedStudentIds` がデータ署名=保存済み署名のときだけ更新)。発行済み・既存生徒は影響なし(第9版 k-12)(basic-data/parentPortalQr.ts, BasicDataScreen.tsx, App.tsx)
- style: 盤面の「通常授業テンプレ作成」ボタンを「未消化講習」の左へ移動(オーナー指示・第9版 b-1)(BoardToolbar.tsx)
- chore: 確認リストを第9版 v1.5.521 に差し替え(k-10/k-11/k-12/h-9/b-1)(verificationChecklist.ts)

## v1.5.520 (2026-09-14)
- feat: 自動割当ルール画面から「登校日集約/分散」を非表示にした(分かりづらいとの意見・オーナー指示)。見えない設定が効き続けないよう、自動割振/警告でも対象設定の有無にかかわらず適用しない(`isAutoAssignRuleApplicable` で除外=「対象ルールなし」と同じスコア)。Excel出力からも外す(取込時は未記載ルール=現設定維持なので消えない)。保存データの行・対象設定は削除しないので非表示リストから外せば復帰。回帰テスト: 非表示判定・全員対象でも不適用(他ルールは適用)・Excel出力除外(src/components/auto-assign-rules/autoAssignRuleModel.ts・AutoAssignRuleScreen.tsx・hiddenAutoAssignRules.test.ts, ScheduleBoardScreen.tsx, docs/spec-auto-assign-rules.md §C)

## v1.5.519 (2026-09-14)
- fix: 保護者QRのページ(開発用教室限定)で、講習だけだった月(夏期講習中に入塾した生徒の8月など)が「教室休み」しか出ず出席データが消えたように見えた(確認リスト第7版 k-4 要改善)。実データ(開発用教室を読み取りのみ)で原因を確認: 講習コマは仕様どおり出さないため。オーナー回答で講習コマは出さず、日程計算が真偽値 `hasLectureLessons`(範囲内の開講日に講習コマ=配置 or 出欠記録(moved除く)があったか・件数日付は出さない)を返し、通常授業の日が0日でこの印が真の月だけ「この月は通常授業がありません（講習の日程はこのページには表示されません）。」を出す。講習も無い月は従来どおり。旧functions応答(印なし)は偽扱い。functions 生成物を再同期。回帰テスト: 印の真偽(範囲/他生徒/statusSlots/moved除外)・応答キー・注記の出し分け。確認リスト第8版 v1.5.519(k-4 のみ)(src/utils/parentSchedule.ts, functions/src/parentPortal.ts, parent-portal/parentPortalPageModel.ts・ParentPortalPage.tsx, verificationChecklist.ts, docs/spec-parent-portal.md §0-4-5)

## v1.5.518 (2026-09-14)
- fix: 保護者向け固定QRのページ(開発用教室限定)を確認リスト第6版の要改善 k-4/k-5 に合わせて改定。表示と移動を**暦の1か月単位**(「前の月／次の月」・先月〜来月だけ・見出し「2026年9月」)にし、**授業(通常・振替・お休み等)がある日だけ**行を出す。教室休みは**臨時・祝日休み(holidayDates)だけ**「教室休み」の1行(毎週の定休曜日は出さない)。講習期間の「別途ご案内」行を廃止し、講習期間中も**通常授業だけ**を出す(講習は講習提出QRで案内・オーナー回答 2026-09-14)。応答の kind から lecture-period/none と lectureLabel を削除。日程の権威 parentSchedule.ts を直し functions の生成物を再同期(パリティテスト緑)。回帰テスト: 月丸め(年またぎ・閏年・範囲外寄せ)/月移動の端/空行を出さない/定休曜日は行なし・臨時休みは行あり/講習期間でも通常授業。確認リストは第7版 v1.5.518(k-4/k-5 の再確認のみ)(src/utils/parentSchedule.ts, parent-portal/ParentPortalPage.tsx・parentPortalPageModel.ts, verificationChecklist.ts, docs/spec-parent-portal.md §0-4)

## v1.5.517 (2026-09-13)
- fix: 開発用教室の確認リストで**メモ欄を全項目に常に出す**(オーナー指摘「テキストが入力できない」: 以前は要改善を選ぶまで入力欄が無かった)。未確認のままメモを書くと要改善に切り替え、送信本文から黙って落ちないようにした(`setVerificationChecklistMemo`)。あわせて確認リストの送信は**メール通知も Issue 起票もしない**(オーナー指示・開発者がツールで読んで必ず修正するため)。サーバーが開発用教室かつ先頭行 `[確認リスト vX.Y.Z]` のとき `isVerificationChecklist` で記録し `notifiedAt` 即時・メールトリガーは送信前に打ち切る。本番教室は対象外。回帰テスト(純関数3件・サーバー判定3件・配線 source-scan 2件)を追加し、メール打ち切りを外すと落ちることを確認(VerificationChecklistPanel.tsx, verificationChecklist.ts, functions/src/developerReport.ts, functions/src/index.ts, docs/spec-developer-report.md §E-2)

## v1.5.516 (2026-09-13)
- feat: 講師日程表の給与計算欄で**小計を直接入力できる**ようにした(オーナー指示 2026-09-13・特別な事情の調整用)。入力した小計を正として合計に反映し、空欄なら単価×コマ数(交通費は日数・事務給は単価)を小計欄に表示、空にすると自動計算へ戻る。手入力の小計は画面だけ薄い黄色(印刷は色なし)、端末には記憶しない(`data-salary-key` を付けない＝単価の記憶キー5件は不変)。判定は純関数 `resolveSalaryRowSubtotal` に切り出し、`recalcSalary` は全小計の合計に変更。回帰テスト2件(純関数/jsdom の実DOMで 単価入力→自動表示・手入力優先・単価変更で上書きしない・空で自動復帰・記憶しない)を追加し、修正を外すと2件落ちることを確認。あわせて交通費日数の数え方(出席記録のある日＋集団実施日)を仕様書に明記(緑が丘 生徒A=9日/生徒B=17日の問い合わせは本番実データで調査しバグではないと確認・定義は変更しない)(src/utils/scheduleHtml.ts・docs/spec-schedule-pdf.md §E-2)

## v1.5.515 (2026-09-13)
- feat: 非在籍生徒一覧にだけ「削除」ボタンを残す。押すとアプリ上（基本データの両一覧・Excel 出力・取込一致）から消えるが、行は物理削除せず削除日時 `deletedAt` を記録してデータに残す（オーナー指示）。取込で削除済みを復活させず、同名・同IDは新しいIDで別生徒として追加 (basicDataModel.isStudentDeletedFromApp, withdrawGuard.ts, BasicDataScreen.tsx, deleteGuard.ts, spec-basic-data §H)

## v1.5.514 (2026-09-13)
- feat: 基本データの生徒「削除」ボタンを「退塾」ボタンに置き換え。押した日を退塾日として記録し、名簿データは残して後から非在籍一覧で追えるようにした（オーナー指示・日付入力での退塾も従来どおり・講師の削除は変更なし）(basic-data/withdrawGuard.ts, BasicDataScreen.tsx, spec-basic-data §H)

## v1.5.513 (2026-09-13)
- docs: 保護者向け固定QRの仕様に §0-3「デプロイ順の注意」を追記。新しい Hosting rewrite が指す関数がまだ無いと
  Hosting デプロイが 400(`Cloud Run service "parentportalapi" does not exist`)で落ちる(v1.5.512 で実際に発生。main マージは
  Hosting と Functions を並行に起こすため順序保証が無い)。対処は「Functions が緑になってから Hosting を再実行」＋
  `/api/parent/x` の live GET で実反映を確認、ルールは `firebase deploy --only firestore:rules` を別途実行(`docs/spec-parent-portal.md`)

## v1.5.512 (2026-09-13)
- feat: **保護者向け固定QR(第1段・開発用教室限定)** を実装(オーナー指示 2026-09-13「保護者からのQR読み込みによる室長連絡機能を開発用教室のみで実装して」。仕様 `docs/spec-parent-portal.md`・計画 §7 K-2〜K-6・INV-08/INV-07)。生徒ごとの固定QR(`/p/{トークン}`)から保護者が **通常＋振替の日程を閲覧**し、**室長へ一方向でテキスト連絡**できる。内訳: ①日程計算の権威純関数 `src/utils/parentSchedule.ts`(自己完結・盤面優先→無い日だけテンプレ補完・講習期間は一律非表示・休み→振替先は出席済みでもリンクを切らない(P-10)・講師名/机/他生徒/在庫は一切返さない)を新設し、`functions/scripts/sync-shared.mjs`(prebuild)で `functions/src/generated/parentSchedule.ts` へ複製＋パリティテストでドリフト検出 ②サーバー `parentPortalApi`(GET/POST・検証順=書式→失効→フラグ→在籍で、落ちたら教室データを読まない・回数制限はトークン1日5件/教室1時間60件・応答は no-store・ログはトークン先頭6文字だけ)と callable `issueStudentPortalToken`/`revokeStudentPortalToken`/`markParentMessagesNotified` ③トークンの権威 `studentPortalTokens`＋有効1本の索引 `studentPortalTokenOwners`(どちらもクライアント read/write 不可)・写しは `StudentRow.parentPortalToken`＋発行元教室タグ ④保護者連絡 `parentMessages`(教室メンバー read・write は CF のみ・保持365日)と室長への通知モーダル(「送信者は本人確認をしていません」注記・「確認」で既読をサーバー記録) ⑤基本データ画面の「QR」ボタン(表示・印刷1生徒1枚・再発行)。他教室コピーでは写しトークンを `stripParentPortalTokensFromStudents` で剥がす(単一権威・2026-07-09 の提出トークン混入事故と同型の穴を作らない)。テスト約250件追加。**⚠️ Firestore ルールは main マージでは反映されない → `firebase deploy --only firestore:rules` を別途実行**。functions は Actions「Deploy Cloud Functions」(main マージで自動発火・409 誤成功に注意し `/api/parent/x` の GET で実反映を確認)
- fix: 上の第1段に対するレビュー(INV 監査／セキュリティ／日程計算の突き合わせ／統合・運用の4視点)の指摘を反映。**(a)** 生徒削除時の失効を写しトークンの有無に依存させない(写しが無くてもサーバーには有効トークンが残るうえ、生徒ID `sNNN` は欠番を再利用するため、失効漏れの古いQRが後から入った別の生徒に一致して**その子の日程が旧家庭に見える**恐れがあった・INV-08) **(b)** 連絡の回数制限を「読む→判定→許可のときだけ加算」に変更(拒否でも加算していたため、1 本の漏洩QRからの連打で教室×時カウンタが上限を越え**同じ教室の他の保護者が 1 時間送れなくなる**＋書き込み課金が止まらなかった) **(c)** GET にトークンごとのスロットル(10 分 60 回・Firestore へは書かない)を追加(1 GET でスナップショット読み取り＋解凍が走るため無制限は増幅経路) **(d)** 連絡購読に `onSnapshot` のエラーコールバックを追加(ルール未反映の permission-denied が「連絡 0 件」と区別できず無音だった) **(e)** 既読化を 50 件ずつ分割(未読 51 件で「すべて確認」が丸ごと失敗し全画面モーダルが毎起動で残った) **(f)** 回数制限カウンタの文書 ID をトークン全文からハッシュへ＋ログのトークン伏せ(文書パスが例外メッセージ経由でログに出る) **(g)** 「要望・報告」の同梱スナップショットから写しトークンを除去(生きたベアラートークンを持ち出し経路に載せない) **(h)** QR モーダルを開くたびに権威トークンを取り直す(写しが失効済みを指すと死んだQRを印刷して配ってしまう) **(i)** クライアントのフラグ scope を `staging-environment` にしてサーバーの判定と同一化(staging で「ページは開けるのに QR が出ない」非対称を解消・片側昇格を字面テストで検知) **(j)** CORS を本番/staging/localhost に限定、発行時に名簿の生徒実在を確認、ゼロ幅文字を除去、`GOOGLE_CLOUD_PROJECT` へのフォールバック、机数の既定を 14(欠落時に 2 行目以降のテンプレ授業が静かに消えていた)、空 id の status で振替先を引かない **(k)** 写した定数(コマ時間・科目一覧・テンプレ曜日/時限・抑止鍵の形)を権威と突き合わせるパリティテストと、振替先が表示範囲外/休講日の盤面配置/statusSlots の体験・講習除外の欠落テストを追加。テスト +約40 件(いずれも修正なしで落ちることを確認)
- chore: CI(`ci-tests.yml`)に functions の型チェックを追加(従来 `npm run build` は functions を見ず、コンパイルエラーが「Deploy Cloud Functions が赤」になるまで分からなかった。ホスティングだけ先に緑でデプロイされ `/api/parent/**` の rewrite が 404 を指す穴)。`eslint.config.js` の無視対象に `functions/lib`(ローカルビルド出力)を追加
- chore: 確認リストを第6版 `v1.5.512` へ。第5版(p-3/p-12)は Issue #66 で OK だったので載せず、保護者QRの確認 9 件(k-1〜k-9・本番教室で入口が出ないこと k-8 と、他教室コピー直後に本番生徒のQRが出ないこと k-9 を含む)にした(`src/utils/verificationChecklist.ts`)
- docs: `docs/spec-parent-portal.md` の §0 を「採用した既定値と実装差分」へ改訂(P-1〜P-12 は推奨案のまま採用。連絡の保存先を `classroomSnapshots/{id}/parentMessages` に、POST を `/api/parent/{token}` に、発行を QR ボタン初回押下時の getOrIssue に、フラグを development-only のクライアント＋サーバー同時判定に確定。全体1分30件の制限と連絡履歴一覧は第1段では未実装)＋`docs/spec-index.md`

## v1.5.511 (2026-09-13)
- feat: 「要望・報告」に種類「使い方の質問」(category = question)を追加(計画 docs/plan-2026-09-11-five-requests.md §3 Q-2・仕様 docs/spec-developer-report.md §G・オーナー指示 2026-09-13)。不具合/要望と同じ流れ(送信→developerReports にストック→メール通知→後で開発者が対応)で、利用者への自動回答はしない。盤面 React モーダルと日程表タブの埋め込みモーダルは同じ選択肢定数から描くので両方に 3 択が出て、質問を選んだときだけ「回答は開発者が確認してからお返しします(すぐには返りません)」の注意文が出る。メール件名は【質問】付き、GitHub Issue はラベル `type:question`(リポジトリに作成済み)・タイトル `[利用者質問]`(`src/utils/developerReport.ts` / `DeveloperReportModal.tsx` / `scheduleHtml.ts` / `functions/src/developerReport.ts` / `tools/developer-report-notify.mjs`・テストに question ケースと client↔server 種別一致テストを追加)。**functions の反映は Actions「Deploy Cloud Functions」(main マージで自動発火)**
- docs: 仕様 §G 質問／§H 蓄積とまとめ読み／§I 受け入れ条件と `docs/user-manual.md` 骨子(2026-09-12 spec-curator 起草・feat/report-question)を main に取り込み。§G-3〜§G-6(承認画面・返答通知・QA 公開)と §H(ダイジェスト)は未実装(計画 Q-3〜Q-6)

## v1.5.510 (2026-09-13)
- feat: 盤面PDF「コマ選択」(`boardPrintSelection`)を開発用教室限定から全教室へ昇格(オーナー指示 2026-09-13「指定コマPDFは完了したので全教室展開して」。確認リスト第1〜5版 v1.5.500〜509 で行高さ/文字はみ出し/講師名見切れ/集団行ガイドを是正済み)。本番教室でも「PDF出力」で曜日×時限の選択モーダルが開く(初期状態は全選択＝従来と同一出力)。回帰で development-only へ戻さない(`src/utils/featureRollout.ts` / `featureRollout.test.ts` / `docs/spec-schedule-pdf.md`)

## v1.5.509 (2026-09-13)
- fix: 盤面PDFコマ選択で講師名が見切れる(2 文字は両端が欠け・3 文字は縮んでも左が欠ける)不具合を修正(確認リスト第4版 p-3・v1.5.508 の結果)。真因は講師名のはみ出し判定が td(padding 込み 56px)の幅と scrollWidth を比べていたこと。講師名ボックス自身は 50px で、しかも中央寄せ flex では左側にはみ出た分が scrollWidth に載らないため、文字幅 65px でも「収まった」扱いになっていた(実ブラウザで再現・修正後は 2 文字 25px/3 文字 17px に収束し html2canvas 描画でも欠けない)。Range の矩形で文字幅を測りボックス自身の幅と比べる `singleLineTextOverflows` に変更(`src/utils/pdf.ts`・回帰テスト3件)
- fix: 盤面PDFで集団行の未設定科目セルに画面用の操作ガイド「＋ 科目を選択」(CSS ::before)が印字されていたのを空白にする(第4版 p-3 メモ「講師未割り当ては空白でよい」)。PDF クローンから目印クラス `sa-group-subject-empty` を外す `clearGroupSubjectPlaceholdersForPdf`(全選択・部分選択とも・盤面 DOM は不変・テスト2件・`docs/spec-schedule-pdf.md`)
- chore: 確認リストを第5版 `v1.5.509` へ(p-3 の再確認と、集団行ガイドが空白になっていることの確認 p-12 のみ)(`src/utils/verificationChecklist.ts`)

## v1.5.508 (2026-09-13)
- fix: 盤面PDFコマ選択で「文字が大きすぎてセルからはみ出ている」(生徒名と学年科目が重なって見切れる)不具合を修正(確認リスト第3版 p-2/p-3・v1.5.506 の結果)。真因は v1.5.506 で生徒欄の内側(`.sa-student-inner`)を固定高さにした際、flex(column) の子が flex-shrink で押し潰されて `scrollHeight` が伸びず、はみ出し判定が一度も真にならなかったこと(緩めた上限 72px のまま描画)。子の `flex-shrink` を 0 にし、固定した内側(目印 `data-pdf-locked-height`)は子の高さの合計と固定高さを直接比べて判定する(`studentInnerContentOverflows`)。全選択(従来出力)は固定しないので不変(`src/utils/pdf.ts` / `docs/spec-schedule-pdf.md`・回帰テスト3件、修正なしで落ちることを確認)
- chore: 確認リストを第4版 `v1.5.508` へ。前回 OK の項目(c-1/p-11/h-2/h-8)は載せず、再確認 p-2/p-3 だけにした(`src/utils/verificationChecklist.ts`)

## v1.5.507 (2026-09-12)
- docs: CLAUDE.md にサービスアカウントへの `roles/logging.viewer` 付与(未実施・関数ログ読み取りワークフロー用)と、関数が「INTERNAL」しか返さないときの調べ方(REST runQuery で再現・文書ID降順は複合インデックス必須)を追記(コード変更なし)

## v1.5.506 (2026-09-12)
- fix(functions): 通常授業履歴が「取得できませんでした: INTERNAL」になる不具合を修正(確認リスト v1.5.504 h-2・Issue #63)。真因は callable `getStudentLessonHistory` の台帳クエリが文書 ID(`__name__`)の**降順**で並べていたこと。文書 ID の降順は Firestore の自動インデックスに無く、複合インデックス未作成のため FAILED_PRECONDITION「The query requires an index」で拒否され、firebase-functions が非 HttpsError を汎用「INTERNAL」に潰していた(`tools/lesson-history-diagnose.mjs` で再現・修正後は開発用教室の台帳 219 行/117 名で例外なしを確認)。並べ替えを台帳文書が必ず持つフィールド `dateKey`(単一フィールド索引は昇順・降順とも自動)に変更(`buildLatestLedgerQuery`・索引の追加デプロイ不要)。あわせて想定外の例外は原因文つきの `HttpsError('internal')` に包み、画面に理由が出るようにした(`toLessonHistoryHttpsError`・`functions/src/lessonLedgerHistory.ts` / `functions/src/index.ts`・回帰テスト追加)
- fix: 盤面PDFコマ選択で「生徒のいる行だけ高く・空席の行は低い」と行高さが揃わない不具合を修正(確認リスト第2版 p-2/p-3・Issue #63)。緩めた文字上限(最大 72px)まで大きくなった生徒名 2 行が行を押し広げていたため、部分選択では生徒欄の内側(`.sa-student-inner`)を「机行の高さ − 上下 padding」に固定し(`lockStudentInnerHeightForPdf`)、生徒文字はその高さに収まるまで縮める。全選択(従来出力)は固定しない(`src/utils/pdf.ts` / `docs/spec-schedule-pdf.md`・回帰テスト追加)
- feat: 操作を受け付けない処理中に画面全体へスピナーを出す `BusyOverlay` を追加(確認リスト v1.5.504 その他)。盤面 PDF 出力(全選択・コマ選択)とテンプレ上書き保存のレポート PDF に適用し、日程表タブの通常授業履歴の読み込み中にもスピナーを表示(`src/components/common/BusyOverlay.tsx` / `ScheduleBoardScreen.tsx` / `src/utils/scheduleHtml.ts` / `App.css`・テスト追加)
- chore: 確認リストを第3版 `v1.5.506` へ。前回 OK だった項目は載せず(オーナー指摘「以前確認し終わったものが残っている」)、再確認 3 件(p-2/p-3/h-2)と新規 3 件(c-1 リスト整理・p-11 PDF 出力中スピナー・h-8 履歴読み込み中スピナー)だけにした(`src/utils/verificationChecklist.ts`)
- chore: ログ読み取りワークフロー `functions-logs.yml` に通常授業履歴の経路診断ジョブ(`tools/lesson-history-diagnose.mjs`・Firestore 読み取りのみ)を追加。**「read-logs」ジョブはサービスアカウントに `roles/logging.viewer` が無く PERMISSION_DENIED になる(オーナーが GCP IAM で付与するまで赤)**

## v1.5.505 (2026-09-12)
- chore: Cloud Functions の実行ログを読む手動ワークフロー `.github/workflows/functions-logs.yml` を追加(読み取り専用・gcloud ログイン無しで関数の例外を確認できる。確認リスト v1.5.504 h-2「通常授業履歴を取得できませんでした: INTERNAL」の原因調査用。アプリのコード変更なし)

## v1.5.504 (2026-09-12)
- fix: 開発用教室の確認リスト(v1.5.502・受付 2026-09-11)の要改善 6 件を修正。**盤面PDFコマ選択** (p-1) 定休日(日曜)も選択候補に含める(`buildBoardPrintGrid` の isOpenDay フィルタ撤廃・モーダルは薄く表示)／出力した選択を曜日×時限のパターンとして教室ごとに `localStorage`(`board-print-selection:<教室>`)へ記憶し次回の初期状態にする(`serializeBoardPrintPattern` / `applyBoardPrintPattern`・記憶なし/壊れは全選択)。(p-2/p-3) 間引き後の表を A3 縦いっぱいに使う倍率を `resolveBoardPrintLayoutRelief` に一元化: 曜日を絞ると列が伸び(従来)、**時限を絞ると行が縦に伸びる**(従来は下半分が白紙)。文字上限は生徒 34px→最大 72px・講師名 24px→relief 倍・席番号 22px→列が伸びるときだけ relief 倍で揃えて拡大し、**講師名は列幅に収まるまで縮める**(`fitSingleLineTextForPdf`・従来は 24px 固定で 3 文字が見切れた)。PDF タイトル(=ファイル名)を選択に応じて `予定表9月14日(月)-9月16日(水) 1限-3限` の形で組む(`buildBoardPrintTitle`・全選択は従来の週タイトル)。(p-6) 集団行の時限ラベル「集団」を横書きに(縦回転 36px は 40px 行で見切れていた)。**通常授業履歴(旧・講習履歴)** (h-1) ボタン名・見出し・印刷タイトル・エラー文を「通常授業履歴」へ改名(id・メッセージ種別は不変)。(h-2) 「表示」で期間を正規化した結果を入力欄へ書き戻していたため「開始日が終了日に書き換わる」と見えていた不具合を修正: 開始日 > 終了日 は入れ替えずに理由を表示して送らず、入力欄は一切書き換えない。実際の表示期間(366日超の丸め後)は注記「表示期間」に出す(`src/utils/boardPrintSelection.ts` / `src/utils/pdf.ts` / `BoardPrintSelectionModal.tsx` / `ScheduleBoardScreen.tsx` / `src/utils/scheduleHtml.ts` / `lessonHistoryMessage.ts` / `docs/spec-schedule-pdf.md`・回帰テスト追加)
- chore: 確認リストを第2版 `v1.5.504` へ(p-8 定休日選択・p-9 選択の記憶・p-10 ファイル名を追加、p-1/p-2/p-3/p-6/h-1/h-2/h-3 の手順を修正確認用に差し替え。下書きは版別なので旧版の下書きは引き継がない)

## v1.5.503 (2026-09-12)
- feat: 開発用教室だけに確認事項チェックリストのパネルを追加(操作しながら OK/要改善+メモを記録し、下書きは教室別・版別に localStorage 保持。「保存して送信」は既存の「要望・報告」経路 submitDeveloperReport へ 2000 字ごとに分割送信。本番教室には一切出さない・src/utils/verificationChecklist.ts / src/components/developer-report/VerificationChecklistPanel.tsx)
- chore: 開発用教室から送られた「確認リスト」結果(要望・報告経路の note 先頭行マーカー `[確認リスト vX.Y.Z]`)を読み取り専用で集計する `tools/verification-checklist-report.mjs`(純関数は `tools/verification-checklist-report.lib.mjs`)を追加。Firestore への書き込みは行わない

## v1.5.502 (2026-09-12)
- fix: 「戻す」「やり直し」と一段スナップショット復元の直後に盤面が「保存済み」扱いになり保存できず、リロードで戻す前の状態へ巻き戻る不具合を修正(undo/redo を純関数 applyHistoryEntry 経由で版数 bump ＋ userInitiated:true publish／restoreUndoSnapshot は clean 化しない・INV-02)
- fix: 上記の追随(U-0c・INV-02/INV-03)。②一段スナップショット復元は盤面以外の画面からも起動でき、盤面未マウントだと未保存フラグが残留して**次に開いた教室が未保存扱いになり自動保存が走る**ため、明示 clean 化経路(読込/教室切替/ユーザー切替)で必ず落とすよう純関数 `resolveRestoreFlagLifecycle` に一元化(`src/App.tsx`)。あわせて undo/redo でも `commitWeeks` と同様に丸ごと振替の選択モード(`wholeDayTransferSourceDate`)と講師メニューを解除し、選択中の undo による古い振替元での誤実行を防止(INV-03 兄弟)
- feat: 盤面PDF出力に「コマ選択」を追加(曜日×時限のチェック表で選んだコマだけを A3 縦に最大化・初期状態は全選択＝従来と同一出力・定休日は選択不可・空選択は出力不可)。純関数 `src/utils/boardPrintSelection.ts` と DOM 間引き `pruneBoardTableForSelection`(`src/utils/pdf.ts`)を新設し、既存 `exportBoardPdf` は無改変の入口として残して全選択時はそこへ委譲する。機能フラグ `boardPrintSelection`(開発用教室のみ)・仕様は `docs/spec-schedule-pdf.md` §I-0(レビュー追修正: html2canvas の解像度 scale は選択コマ数ではなく間引き後に残る矩形サイズ(曜日数×時限数)基準に修正・空選択は無改変出力への委譲をやめ no-op に修正・生徒文字上限の定数二重定義を解消し `pdf.ts` は `boardPrintSelection.ts` の `BOARD_PRINT_STUDENT_BASE_MAX_FONT_SIZE` を正本として import・回帰防止テスト追加)
- chore: 盤面PDFの DOM 間引き(`pruneBoardTableForSelection`)を合成テーブルで検証するため devDependency に `jsdom` を追加(対象テストのみ `// @vitest-environment jsdom`。既存のユニットは従来どおり node 環境)
- feat: 講習履歴(テーマ5)の土台。台帳トークンを日付順イベントへ展開する純関数 `src/utils/lessonHistory.ts` と、教室メンバー権限で `lessonLedgerDays` を読む callable `getStudentLessonHistory`(`functions/src/lessonLedgerHistory.ts`・期間は最大366日・読み取り専用)を追加(H-1/H-2)。
- feat: 講習履歴を画面から使えるようにした(H-3/H-4)。生徒日程表タブ(別タブ)の「講習集計結果」の左に「講習履歴」ボタンを追加し、`schedule-lesson-history-request` → 本体が callable `getStudentLessonHistory` を中継 → `schedule-lesson-history-result` でタブ内オーバーレイに表示(期間指定・既定は終了日から1年・366日超は丸め、全授業種別のフィルタ、状態別集計、印刷)。台帳 `lessonLedgerDays` はクライアントから直接読めないため本体中継が唯一の経路(読み取りのみ)。表示は保存済みの記録のみである旨と保存時刻を画面に明記。機能フラグ `lessonHistory` は開発用教室のみ先行(`src/utils/lessonHistoryMessage.ts` / `src/utils/scheduleHtml.ts` / `ScheduleBoardScreen.tsx` / `adminFunctions.ts`)
- fix: 講習履歴のレビュー追修正(INV-08: 教室分離は callable 側のメンバー判定＋教室ID突き合わせの二段構え)。要求メッセージに要求元タブの教室(`DATA.classroomStorageKey`)を載せ、本体側で現在開いている教室と不一致なら callable を呼ばず「教室が切り替わっています」で弾く(`isLessonHistoryClassroomMismatch`)。応答受信側(別タブ)でも `history.classroomId` を突き合わせて不一致なら破棄。加えて (a) 授業種別ラベルの正本 `scheduleLessonTypeLabels` を functions 側複製・埋め込みJSの種別フィルタとパリティテストで一致保証し、フィルタは未知種別を無言で消さず常に表示、(b) 期間の逆転入力は「入れ替え」に統一(サーバー/埋め込みJS/純関数の3者で規則を揃える)、(c) 台帳日付キーのサーバークエリに `isLessonHistoryDateKey` の妥当性チェックを追加、(d) `lessonHistoryEnabled` フラグ OFF では中継 useEffect 自体を早期リターン、(e) 印刷タブは `document.close()` 後に `focus()/print()` を呼ぶ(`src/utils/lessonHistoryMessage.ts` / `functions/src/lessonLedgerHistory.ts` / `functions/src/index.ts` / `ScheduleBoardScreen.tsx` / `src/utils/scheduleHtml.ts`)

## v1.5.501 (2026-09-12)

- docs: 計画書 `docs/plan-2026-09-11-five-requests.md` を第4版へ改訂(コード変更なし)。オーナー指示(2026-09-12): 要望・報告・質問は**同じ扱いで「ストック → メール通知 → 後で開発者が対応」**、**AI には全データを渡してよい設計なので伏字化・除外をやめる**(操作痕跡・教室データ・送信者情報も含めてダイジェストに出す)、**実行頻度は決めない**。ダイジェストを Git 管理外(`local/`)に置く措置は AI 制限ではなく公開リポジトリへの流出防止として維持

## v1.5.500 (2026-09-12)

- docs: 計画書 `docs/plan-2026-09-11-five-requests.md` を第3版へ改訂(コード変更なし)。オーナー指示(2026-09-12)で**要望・報告・質問のすべてを当面は API を使わず「蓄積 → 後から AI でまとめて読む」方針**に変更(§3)。読み取り専用の書き出しツール `tools/developer-report-digest.mjs`(予定)で AI に渡してよい項目だけのダイジェストを作り(操作痕跡・教室データ・メール・UID は除外、本文中の生徒名は伏字)、Claude Code スキルまたは任意の AI で仕分け・重複の束ね・既知 Issue 照合・優先度案・質問の回答案を作る。ダイジェストは公開リポジトリにコミットしない(`local/`)。API 自動処理は将来オプションとして設計と費用試算だけ残す

## v1.5.499 (2026-09-11)

- docs: 計画書 `docs/plan-2026-09-11-five-requests.md` を第2版へ改訂(コード変更なし)。オーナー回答を反映: 戻るボタンの再定義は**保留**し現行バグ疑い U-0 のみ修正／盤面PDFは **A3 縦固定のまま**コマ選択印刷／質問種別は **AI 提供者非依存**(プロンプト書き出し＝ルートB・Claude Code スキル＝ルートA・API 自動＝ルートC)で**利用者への即答なし**、Claude API の費用規模を試算(Opus 5 ≈¥21/件・Sonnet 5 ≈¥8/件・Batches で半額・固定費なし)。追加要望「**保護者向け固定QR**(生徒別トークン→通常＋振替の日程閲覧＋室長へテキスト連絡・壁打ち4点=通常＋振替/アプリ内通知のみ/一方向/基本データで個別表示・印刷)」を §7 に追加(既存の QR 講習提出=Cloud Function オンデマンド型を踏襲・配布用盤面型は生徒数×編集回数の書込と公開文書常駐のため不採用・`lectureSubmissionApi` に無い所有権検証と回数制限を関数側で新設)

## v1.5.498 (2026-09-11)

- docs: オーナー要望5件(戻るボタン統一/要望・報告に「質問」+AI回答案/教室別オプション化/盤面PDFのコマ選択印刷/講習履歴)の調査結果と実装計画を `docs/plan-2026-09-11-five-requests.md` に起案(次セッション着手用・コード変更なし・役割分担=計画審査 Fable 5.1/実装 Opus/単純作業 Sonnet)。調査で判明した**現行バグ疑い「保存後に 戻る/やり直し を押すと盤面が保存済み扱いになり保存できず、リロードで巻き戻る」**(`ScheduleBoardScreen.tsx` handleUndo/handleRedo が `committedBoardChangeVersionRef` を上げず publish effect が userInitiated:false で `markStateLoadedClean` する・undo 履歴は保存で消えない・INV-02 相当)は **U-0 として最優先で計画に登録(本版では未修正)**

## v1.5.497 (2026-09-07)

- feat: 生徒日程表の講習回数表の右括弧(希望数)を印刷にも載せる(Issue #61・緑が丘の要望: 講師が紙の実績だけを見て講習終了と誤読)。紙の見出しは「講習回数(予定)」、画面は「(希望数)」のまま。印字は提出由来の希望がある個別科目だけで、フォールバック行・集団(集理/集社)・通常回数の予定数・講師日程表は従来どおり画面のみ(`scheduleHtml.ts` toCountRows の printDesired / spec-schedule-pdf §E・INV-05 準観察)

<!-- ここに編集内容を1行ずつ追記する。例:
- fix: 〇〇の不具合を修正(src/...・関連コミット xxxxxxx)
-->

## v1.5.496 (2026-09-04)

- style: 盤面の要望・報告モーダルをブラウザの表示倍率に左右されない実寸表示にした。盤面はコマ表を1週間分見るため倍率を下げて使うことが多く、モーダルまで一緒に縮んで日程表タブ(別タブ・通常100%)より読みにくくなっていた。寸法・文字を `--developer-report-unit`(vw/vh 基準・1920x1080 100% で 1px 相当・上限1.6px)基準に書き換え、倍率を下げても画面上の実寸が保たれるようにした。100% 表示時の見た目は従来と同一。(オーナー指示 2026-09-04 / src/App.css, src/utils/developerReportModalStyle.test.ts)

## v1.5.495 (2026-09-04)

- feat: 要望・報告モーダルに入力のヒント(生徒名・日付・コマ・どの操作で何が起きたかを具体的に書くと確認精度が上がる)を追加し、例文も具体化(盤面・日程表とも同一文言)。(オーナー指示 2026-09-04 / src/utils/developerReport.ts, src/components/developer-report/DeveloperReportModal.tsx, src/utils/scheduleHtml.ts, src/App.css)

## v1.5.494 (2026-09-04)

- feat: 「開発者へ報告」ボタンを「要望・報告」に改名し、種類(不具合・おかしい／追加してほしい・要望)を選んで送れるようにした(盤面・日程表とも同一モーダル・既定は不具合)。Issue のラベルは種類で type:bug / type:feature。(src/utils/developerReport.ts, src/components/developer-report/DeveloperReportModal.tsx, src/utils/scheduleHtml.ts, src/components/schedule-board/BoardToolbar.tsx, tools/developer-report-notify.mjs)
- feat: 要望・報告をメールへ即時通知する Cloud Function notifyDeveloperReportByMail(developerReports 作成トリガ・SMTP/nodemailer・env REPORT_MAIL_SMTP_URL / REPORT_MAIL_TO)。LINE 通知は撤回(オーナー判断: Messaging API の取得条件が厳しくなったため)。設定手順は docs/runbooks/monitoring.md。(functions/src/index.ts, functions/src/developerReport.ts, functions/.env.example)
- feat: 内容に「#テスト」を含む要望・報告はテスト扱いにして GitHub Issue を自動起票しない(サーバーが notifiedAt を即時に埋める・メールは【テスト】付き・結果文でテスト受付を明示)。(functions/src/index.ts, tools/developer-report-notify.mjs)

## v1.5.493 (2026-09-04)

- chore: CHANGELOG の版ラベル修正のみ(変更なし: 直前の2コミットがCIで同時にデプロイされ v1.5.492 にまとまったため、別版として書いていた CRLF 復旧の記載を v1.5.492 へ統合)

## v1.5.492 (2026-09-04)

- chore: src/App.tsx の改行コードを CRLF に戻す(内容変更なし: 同版の編集で LF 化し全行差分になっていたため。git が -text 扱いの巨大ファイルなので自動正規化されない。書き換え後は CRLF に戻してからコミットする)

- feat: 「開発者へ報告」の一言を必須化(空欄では送れない・盤面/日程表とも)、日程表側も prompt をやめ盤面と同一表示・同一文言のモーダルに統一(文言正本 DEVELOPER_REPORT_UI_TEXT)、モーダルを大きく読みやすく(幅820px・本文17px・入力7行)。(オーナー指示 2026-09-04 / src/utils/developerReport.ts, src/components/developer-report/DeveloperReportModal.tsx, src/utils/scheduleHtml.ts, src/App.tsx, src/App.css)
- feat: 利用者報告の受け取り後は勝手に修正を始めない運用を明文化(Issue 本文・CLAUDE.md・仕様)。LINE Messaging API への push 通知を追加(secrets LINE_CHANNEL_ACCESS_TOKEN / LINE_NOTIFY_TO 設定時のみ・設定手順は docs/runbooks/monitoring.md)。(tools/developer-report-notify.mjs, .github/workflows/developer-reports.yml)

## v1.5.491 (2026-09-04)

- feat: 操作痕跡の盤面差分に生徒ID(#managedStudentId・無ければ盤面id)を生徒名に添える(オーナー指示 2026-09-04: 誰の何がバグかを取り違えずに追うため)。(src/utils/operationTrace.ts)

## v1.5.490 (2026-09-04)

- feat: 「開発者へ報告」ボタンを追加(オーナー指示 2026-09-04・仕様 docs/spec-developer-report.md)。盤面ツールバーの「講師日程共有」の右と、日程表(別タブ)の「登録された講習期間を表示する」の右に色違いで配置。任意の一言は空欄でも送れる。端末内の全操作リングバッファ(commitWeeks 差分・undo/redo・保存・操作ログの写し・別タブメッセージ、教室ごと最新300件を localStorage にも保持。サーバーへは送らない)と報告時点の教室データ(未保存込み)を Cloud Function `submitDeveloperReport` へ送り、Firestore `developerReports`＋Storage `developer-reports/` に保存(本番データには書かない)。(src/utils/operationTrace.ts, src/utils/developerReport.ts, src/components/developer-report/DeveloperReportModal.tsx, functions/src/developerReport.ts, functions/src/index.ts, src/utils/scheduleHtml.ts, firebase/firestore.rules)
- feat: 開発者が報告を受け取る仕組み: GitHub Actions `.github/workflows/developer-reports.yml`(15分ごと)が未通知の報告を Issue 起票(ラベル type:bug/status:triage/source:user-report)し notifiedAt を埋める。公開リポジトリのため Issue には生徒名を含む操作痕跡・教室データを載せず置き場所だけ示す。(tools/developer-report-notify.mjs)

## v1.5.489 (2026-09-04)

- fix: 日次の保持期間掃除 `cleanupOldSaveAttempts` が毎晩 `Transaction too big` で失敗し、saveAttempts の
  30日保持が事実上無効になっていたのを修正(本番 日大前校に 2026-05-30 分から 17,519 件が滞留・
  1件最大 1MiB の文書を 300 件まとめて WriteBatch 削除していたため Firestore の 10MiB 上限超過)。
  WriteBatch をやめ並列度つきの個別 delete へ移行し、1回の実行で予算(2万件/240秒)の範囲でページを繰り返す
  ようにした。最初の教室で例外死して operationEvents / lessonLedgerDays の掃除にも到達していなかった問題も
  併せて解消(教室・コレクション単位で失敗を握って続行)。回帰テスト
  `functions/src/retentionCleanup.test.ts`(バッチへの逆戻りを実装ファイル走査で検知)
- fix: サーバー自動バックアップ・復元前スナップショット・直前ロールバックの JSON を整形出力(2スペース字下げ)
  から最小化へ変更。1本 54.3MB → 24.1MB(2.26倍の無駄)。日次400日保持(2026-09-04 開始)と教室数増加で効く。
  読み出しは `JSON.parse` なので**既存の整形済みファイルもそのまま読める**(復元仕様は不変・
  ファイル形式を gzip へ変える話とは別物)。`serializeWorkspaceBackupJson` に一本化
- fix: 復元前の安全スナップショット(`workspace-incident-backups/`)に自動削除が無く、本番に 3,978 本＝46.8GB が
  残置されていたのを **90日保持**で間引くようにした(オーナー確定 2026-09-04・仕様書 §8-1 の10番と §8-1a を改定)。
  作成時刻は GCS の `timeCreated` を正とし、**読めないもの・未来日時は削除しない**。
  掃除は `cleanupOldSaveAttempts` の同じ巡回で実施
- fix: 上記の掃除経路をレビュー指摘で堅くした。(a) 削除クエリに `.select()` を付けて本文を読まない
  (200件 × 最大1MiB を読むと memory:512MiB の関数が OOM で落ち、エラー名が変わっただけの停滞になる)。
  (b) 復元前スナップショットの間引きを Firestore 巡回より**先**に、**独立した時間予算**(90秒)で走らせる
  (後ろかつ予算共有だと、Firestore が使い切った晩は1ページ見て打ち切り、翌晩も1ページ目に戻るため
  46.8GB が永久に減らない)。(c) 削除失敗を成功件数に数えない。(d) 予算上限で打ち切ったら `logger.error`
  で出す(3ヶ月気づかなかった再発を早く見つけるため)。(e) 教室ループの手前でも予算を見る
- refactor: ページ送り・予算判断・件数集計を `runBudgetedDeletionSweep`(I/O 注入式)へ集約し、
  今回壊れていたループ本体をユニットから直接動かせるようにした(純粋関数だけのテストでは
  ループが一行も実行されていなかったのが「テストで防げなかった」構造要因)。
  コレクションと時刻フィールドの対応表も `buildRetentionTargets` としてデータ化しテストで固定
  (取り違えると掃除が静かに0件になり、operationEvents=1年 / lessonLedgerDays=2年 では1年間発覚しない)
- chore: 復元前スナップショット間引きの空実行フラグ `INCIDENT_BACKUP_PRUNE_DRY_RUN=1` を追加
  (消さずに対象をログ出力する)。本番の削除対象は実測済み: **3,963本 46.31GB を削除・15本 0.45GB を保持**。
  バケットはソフト削除7日が有効なので、削除後7日間は復旧可能（その間は容量課金も残る）
- docs: 上記に伴い `docs/spec-save-restore.md` §8-1(表の10番)と §8-1a(新設)を更新

## v1.5.488 (2026-09-04)

- feat: **日次バックアップ(JST 3:00)の保持を 7日→400日へ延長・Google Drive ミラーを gzip 化**(オーナー確定 2026-09-04・★1)。緑が丘の調査で 8/29 以前の盤面が検証不能だった教訓。Storage/Firestore は非圧縮のまま(`WORKSPACE_BACKUP_DAILY_THINNED_RETENTION_DAYS=400`)、Drive は 15GB 上限のため `.json.gz`(`application/gzip`・multipart は Buffer 連結)で保存し、旧来の非圧縮 `.json` だけ 7 日で間引く(`shouldKeepGoogleDriveBackupByName`・移行期間の暫定)。**復元経路**: 「バックアップを読み込む」が gzip のマジックバイト判定でブラウザ内解凍(`src/utils/backupFileText.ts`・`DecompressionStream`)。往復テスト(圧縮→解凍で元 JSON と完全一致)・保持境界テスト・`.gz` 取り込みテストを追加し、保持期間スペックロックと `docs/spec-save-restore.md` §8(#7/#8・8-2)を同コミットで更新
- fix(INV監査反映 2026-09-04): ★1 の regression-reviewer 指摘を同 push で対応。①**開発者画面の「開発者バックアップを読み込む」も `.json.gz` を受け付ける**(`importWorkspaceBackup` が `file.text()` のままで Drive ミラーからの復旧本線が塞がっていた→`readBackupFileText` へ統一・accept 追加・ワークスペース全体の gz 往復テスト) ②**App 側の保持本数見積り(開発者画面の容量表示)が 7 日のまま取り残されていた**(7a9b1e2 型ドリフトの再発)→ `src/utils/backupRetentionEstimate.ts` へ切り出し 400 日(541本)に更新・スペックロックテストで固定 ③保持期間の画面文言・コメント・正本 §8-1b(自動処理は「配置」も記録する例外・record-displaced)/§8-1c/§8-2/§8-3/§8-4(Drive gzip の意図的な非対称を明記)を追従 ④gzip 本体破損・空ファイルの異常系テスト
- feat: **自動処理の記録**(★2)。人の操作でないため操作ログに載らなかった盤面の自動変更を記録: 起動時の自己修復 `auto-teacher-reconcile`(placedCount)・QR 提出/登録解除に伴う講師の自動登録/解除 `auto-teacher-assign`(メッセージ1件ずつ)・生徒の登録解除に伴う講習コマ除去 `auto-student-unassign`(source=schedule-request/submission-reset)。★操作ログの教室登録を `useLayoutEffect` に変更(盤面の起動時 effect より先に走らせないと最初の自動処理が教室未登録で捨てられる)
- feat: **保存ごとにアプリ版数と端末情報を記録**(★3)。保存リクエストに `client{appVersion,userAgent}` を添え、`saveAttempts`・`operationEvents` に保存(サーバー側で長さを切り詰め)。「古いキャッシュの版で操作していた」報告の切り分け用

## v1.5.487 (2026-09-04)

- feat: **生徒授業台帳(生徒×科目の授業実績と未消化・元コマ一覧つき)を日付ごとに記録**(オーナー指示 2026-09-04・「未消化数は重要」)。操作ログは「減った理由」しか残らず「ある時点で各生徒の授業数・未消化数がいくつだったか」は復元できない(残数は保存せず毎回計算・過去の盤面は7日分のバックアップのみ)ため、保存のたびに**盤面画面と同じ関数**(`buildMakeupStockEntries`/`buildLecturePendingItemsByEntryKey`・同じ生徒キー規則)で生徒×科目の台帳を計算し、**内容が変わったとき(または JST 日付が変わったとき)だけ**保存に相乗りさせる(新規 `src/utils/studentLessonLedger.ts`)。サーバーは `classroomSnapshots/{id}/lessonLedgerDays/{YYYY-MM-DD}` へ JST 日付ごとに1ドキュメント(同日は上書き＝その日の最終状態・本文 gzip+base64・合計値は平文)で残し、保持**2年**(`LESSON_LEDGER_RETENTION_DAYS`・`cleanupOldSaveAttempts` が同じ巡回で掃除)(新規 `functions/src/lessonLedger.ts`)。実績・配置のコマ一覧は直近400日分に絞る。失敗しても保存本体は成功のまま。閲覧は読み取り専用ツール `tools/lesson-ledger-report.mjs`(最新/指定日/生徒絞り込み/一覧)。ユニットテスト12件(計算6件・サーバー側6件)。正本 `docs/spec-save-restore.md` §8-1c・保持期間一覧 #13
- fix(INV監査反映 2026-09-04): 操作ログの regression-reviewer 指摘を同 push で対応。①**ログアウトで未送信バッファを破棄**(残すと保存失敗で戻された前ユーザーの操作が次のユーザーの保存に相乗りし実行者を誤記録) ②クライアントのバッファ上限をサーバーの1リクエスト上限と同じ **400** に(超過分が黙って切り捨てられ永久に失われる) ③種別 `record-displaced` を追加し、**生徒移動の「移)」マーカーが別生徒の出欠記録を上書きして消した**ケース(調査で実在した「席の再利用で休が消える」の移動版)も記録 ④種別一覧の二重管理ドリフト検知テスト・再送で重複しない経路テスト・上限一致テストを追加
- feat: **操作ログ(在庫が減る・記録が消える操作の監査記録)を追加**(オーナー指示 2026-09-04)。「未消化振替が減った/消えた」の問い合わせに対し、従来は15分毎の自動バックアップを前後比較して**推測**するしかなく「いつ誰が×で消したか」は残っていなかった(2026-09-04 の緑が丘校の調査でこの限界に当たった)。対象は**在庫が減る・記録が消える操作だけ**(未消化振替の×削除/未消化講習の×削除/コマ削除/格納/出欠付与/出欠解除/その日の生徒を全コマ削除/丸ごと振替/休日設定・解除)。★置き場所は**教室スナップショットの外**(`classroomSnapshots/{id}/operationEvents`)＝盤面データに混ぜると復元・ロールバックで「消した記録」ごと巻き戻り監査に使えなくなるため。★**実行者と受領時刻はサーバー(Cloud Function)が付ける**(クライアントの自己申告にしない)。クライアントは操作のたびにバッファへ積み次の保存へ相乗りさせ、失敗したら戻して再送(イベント id をドキュメント id にするので重複しない)。**保存が確定してから書き、ログの書き込みに失敗しても保存は成功のまま**にする。出欠付与では**上書きで消える出欠記録(displaced)も残す**(「休」の席に別生徒を入れて出席にすると前の生徒の「休」表示が消える件を後から追えるようにする)。保持は**1年**(`OPERATION_EVENT_RETENTION_DAYS`・既存の `cleanupOldSaveAttempts` が同じ巡回で掃除)。画面表示は無し(オーナー確定「まず記録だけ」)。ユニットテスト16件(クライアント側バッファ8件・サーバー側正規化8件)。新規 `src/utils/operationLog.ts` / `functions/src/operationEvents.ts`、`docs/spec-save-restore.md` §8-1b に正本を明記。⚠️**functions の反映は Hosting CI ではなく「Deploy Cloud Functions」ワークフロー**(`functions/**` の main マージで自動発火)

## v1.5.486 (2026-09-04)

- fix: **振替コマを「出席」にすると元コマの「休」に添えていた振替先日付が消える**のを修正(緑が丘 室長報告 2026-09-04・「休みの振替を他の日に入れて出席にしたら元のコマの振替日が消える」)。`buildLinkedLessonDestinationMap`(src/components/schedule-board/lessonLinks.ts)が振替先を配置(studentSlots)だけから集めており、出席/振無休で statusSlots へ移った振替コマを見ていなかった(cc5e5e8 導入時からの欠落)。在庫会計 `collectMakeupUsageByKey` は出席済み振替を消化として数えるので**残数は正しく表示だけ欠ける**非対称だった。本番実データ(緑が丘 9/3 時点・読み取り専用)で休み記録18件のうち出席済み振替13件が全件リンク無し、未出欠の配置5件はリンクあり。対処＝statusSlots の `attended`/`absent-no-makeup` も振替先として収集(★`absent`=在庫へ戻った振替・`moved`=移動元マーカーは対象外のまま)。盤面(BoardGrid)と生徒日程表の振替欄「→ 日付」(scheduleHtml/scheduleViewData)は同関数なので両方直る。回帰テスト4件を追加し、修正なしで2件落ち・修正ありで通ることを確認。※保証台帳の INV には該当なし(在庫会計不変・表示のみ)。仕様正本 `docs/spec-makeup-stock.md` §1-B に「出席にしても振替先表示は維持」を明記

## v1.5.485 (2026-08-29)

- docs: 第三者手動テスト(v1.5.455)への回答と再テスト版チェックリストを追加
  - docs/runbooks/コマ表アプリ動作チェックリスト(再テスト版・v1.5.484).xlsx を新規作成
    (前回結果/気づきを転記＋「開発からの回答」「再テスト」列＋色分け。◎必須21件/○推奨73件/―不要12件)
  - 正本チェックリストの期待値を v1.5.484 のオーナー確定に合わせて更新
    (No.21 1教室1タブの範囲/No.38・39・41 保存ボタン=青とラベル/No.75 黄色コマのツールチップ/
     No.143 手動追加講習の削除で希望数−1/No.148 講師登録解除の範囲/No.202 黄色コマの割振確認手順/
     No.234 学年の相互排他/No.247 校舎名・ロゴは要設定/No.259 理社は小学生限定)

## v1.5.484 (2026-08-29)

- docs: 手動テスト2026-08 由来の仕様確認8論点をオーナー確定に沿って正本へ反映(コード挙動の変更なし)
  - docs/spec-save-restore.md §1: 保存ボタンは「常に緑」を撤回し**青固定＋ラベルで状態表現**(保存/最新データ/保存中…)に改定。
    `.primary-button.is-clean` は死蔵と明記。BoardToolbar.tsx の旧仕様コメントも追従。
  - docs/spec-save-restore.md: **1教室1タブ制約は BroadcastChannel = 同一ブラウザ内のみ**を明文化(多端末の唯一の実効ガードは楽観ロック・UI警告は追加しない)
  - docs/spec-special-session-submission.md §C-1b: 黄色コマは**配置削除でも保持(一方通行)**・**黄色化後は赤字警告が出ないのが正**を確定
  - docs/spec-special-session-submission.md §E-2a(新設): 講師の登録解除は `schedule-registration` × 同セッション × 同講師の AND のみ外す(手動配置は不可侵・INV-02)
  - docs/spec-board-regular-placement.md: **5週目は特別扱いしない／授業回数＝週の数(月◯回の概念を持たない)・回数調整は室長の手動運用**を明文化
  - docs/spec-makeup-stock.md §B-2-2b(新設): 休日設定で在庫へ**戻る/戻らない**の確定一覧(status別・戻すと−1は排他)
  - docs/spec-auto-assign-rules.md: 黄色コマの自動割振は**通常の可能コマと同等・候補は講師の居る机のみ・本人在席セルはスキップ**を明文化
  - docs/runbooks/コマ表アプリ動作チェックリスト(全項目・網羅版).xlsx: No.74(赤文字条件)・No.207(黄色の一方通行)の期待値を上記確定に合わせて更新

## v1.5.483 (2026-08-29)

- fix: **日程表(講師日程表のセル・ツールチップ)も改名に追従するようにした**(手動テスト No.146 の残り・オーナー確定 2026-08-29)。v1.5.482 で盤面だけ ID 優先解決にしたため「盤面は新しい名前・講師に配る日程表は古い名前」という食い違いが残っていた。`serializeCells` で氏名を名簿の現在の表示名へ差し替える(`resolveSerializedEntryName`・`managedStudentId` で解決)。★**氏名だけが対象**で、**科目・授業種別・授業時間は配置時の値のまま**(その授業の記録なので名簿の希望科目に追従させない)。学年は生年月日から都度算出するため元から追従。名簿に無い名前(体験生・メモ)と ID を持たない旧データはそのまま。在庫キー・照合キーは従来どおり ID 優先で不変(v1.5.451 を巻き戻さない)。回帰テスト1件を追加し、名簿追従を外す mutation で2件落ちることを確認。既存テスト「表示名が古くても ID で紐付く」の**氏名の期待値のみ**新仕様へ更新(紐付け＝主眼の assert は維持)
- docs: 上記の線引き(氏名=名簿追従／科目・種別・授業時間=配置時のまま／学年=自動追従)を `docs/spec-basic-data.md` §B-1 に明文化。**保証台帳(INV)には載せない**とオーナーが判断(2026-08-29・実害が限定的でマトリクス維持コストに見合わないため。同種の再発時に昇格を検討)

## v1.5.482 (2026-08-29)

- fix(INV監査反映 2026-08-29): regression-reviewer の監査指摘(A)を同 push で修正。**No.131 の delta 記録が減算実体(current<=0 で no-op)と非対称で、提出データに当該科目が無い状態の削除→undo で希望数が 0→1 に誤増**し得た → 記録条件を `resolveDeleteSubjectDelta`(現在値>0 のときだけ)へ純関数化(回帰テスト3件)。あわせて監査指摘のテスト補強3点(講習選択のフォールバック分岐を実際に踏む fixture へ是正/opener 可視化の残り2経路〔黄色化・移動〕をスペックロック/INV-12 の配置系4経路を it.todo で可視化)と、台帳の件数更新(inv06-whole-day-transfer 39件)・INV-05 への希望数経路(undo/redo 差分適用)追記・spec-special-session-submission.md へ講習選択規則を明文化
- fix: **第三者手動テストの小粒バグ9件を一括修正**(2026-08-29・オーナー指示。各修正に回帰テスト計19件を同伴):
  - **No.22/243 日程表タブ名に教室名が出ない** … 2026-07-09 のオーナー指示のコード(`document.title = … classroomName …`)は存在したが呼び出し側が `classroomName` を渡しておらず常に空(配線漏れ)。open/sync/全員表示の5経路すべてに配線(src/components/schedule-board/ScheduleBoardScreen.tsx)
  - **No.250(INV-04) 日程表セルに講習の授業時間(60/45分)が出ない** … 描画側は対応済みだったがシリアライズが `noteSuffix` を落としていた(`SerializedStudentEntry` に項目が無い・出欠記録済みコマだけ出る非対称)。項目を追加(src/utils/scheduleHtml.ts)
  - **No.148 学年ソートが「中→小→高」** … 学年ラベルの文字コード比較(中U+4E2D<小U+5C0F<高U+9AD8)が原因。学齢順の数値キー(`resolveManagedStudentGradeSortValue`/`buildManagedStudentNameSortValue`・権威関数化)へ。表示名ソートの学年プレフィクスも同根で修正(src/components/basic-data/)
  - **No.119(INV-06) 「未消化講習」バッジが人数単位** … 行数(生徒×講習期間)を出しており「未消化振替」(コマ数合計)と単位が食い違っていた。`sumLectureStockRequestedCount` でコマ数合計へ統一(No.118「欠席にしても未消化講習に戻らない」誤認の主因)
  - **No.279 D&D 無効ドロップが無言** … 理由表示は盤面から ok:false が返るケースだけで、別タブ側で弾く不成立に else が無かった。コマのセル上の不可ドロップ(休校日/同一生徒のコマ/机情報なし)に理由オーバーレイを表示(セル外への誤ドロップは従来どおり無言キャンセル)
  - **No.131(INV-05) 講習削除の undo で希望数が戻らない** … 削除は在庫台帳(undo対象)と提出データ subjectSlots(undo対象外)の2本を動かすのに undo が片方しか戻さず、undo のたびに希望数が1ずつ欠損していた。提出データはQR提出の並行更新があるためスナップショット復元は INV-07 違反 → 操作の差分(`SpecialSessionSubjectDelta`)を履歴に記録し undo=逆適用/redo=順適用する差分方式(`applySubjectSlotsDeltaToSessions`・0クランプ・適用先消滅時は不変)
  - **No.201(INV-07) 講習期間が表示範囲に2つ重なると全員のQR/提出済みバッジが消える** … `findOverlappingSession` が「複数重複=undefined」で全消しし、トークン発行・提出状況の後追い反映(App.tsx)も止まっていた。`resolveDisplayedOverlappingSession`(表示開始日を含む講習を優先→無ければ最初に始まる講習)で1つを選ぶ方式へ(App.tsx も同規則)。**登録解除がどの講習の解除かを見ずにバッジを落とす**別バグも `qrSessionId` ガードで修正
  - **No.210(INV-07) 登録解除→再提出できない** … リセットのロジック自体は正しく、(1) opener(本体タブ)不在で postMessage が黙って捨てられ画面上は成功に見える (2) reset 失敗が `.catch(()=>{})` で握り潰される (3) QRページ `/s/**`・提出API `/api/submission/**` にキャッシュ禁止が無い、の複合。(1)明示操作(提出/解除/黄色化/移動)は反映されない旨をその場で通知(自動通知系は連発防止で対象外・スペックロック) (2)失敗を alert で可視化 (3)`no-store` を追加しヘッダ検証テストで固定(firebase.json・src/utils/hostingHeaders.test.ts)
  - **No.146 登録名の改名が盤面の既存配置に反映されない** … 表示解決が名前逆引きだけだった(在庫キーは v1.5.451 で ID 優先へ是正済み・表示だけ残存)。`resolveStudentEntryDisplayNameFromRoster`(managedStudentId 最優先→名前逆引き→そのまま)を新設し BoardGrid の表示を ID 優先へ。※日程表セルの表示名はこの版では据え置き(→ **次版で名簿追従へ揃えた**)。INV 化はオーナー判断で見送り(`docs/spec-basic-data.md` §B-1 に線引きを記録)
- docs(INV-12): **保証台帳に INV-12「配置の一意性」を新設**(オーナー承認 2026-08-29)。同一生徒を同一コマに二重配置しない保証(Issue #56 の違反履歴を transcribe)。強制層のためマトリクス `inv12-placement-uniqueness.matrix.test.ts` を新設し、`ScheduleBoardScreen.test.ts` から #56 の回帰テスト4件+テンプレ純関数化の todo を移設(テスト内容は不変・場所の昇格のみ)
- fix(Issue #59, INV-06): **丸ごと振替の振替先処分にも全コマ削除(Issue #58)と同じ振替抑制を積むようにした**(オーナー確定 2026-08-29)。振替先で処分(希望回数−1)した通常授業が、その日を後から休日設定すると自動計算(テンプレ根拠)で振替に積み直される非対称を対称化。`computeWholeDayTransfer` の Phase A が処分前に `collectClearedDayMakeupSuppressions` を通し、`nextSuppressedMakeupOrigins` を返して commitWeeks へ配線。★振替元には積まない(移送された振替コマの消化が自動 origin を打ち消して中立=#58 の moved スキップと同じ構図)。マトリクス3件を追加(inv06-whole-day-transfer 36→39件)し、収集をスキップする mutation で2件落ちることを確認(src/components/schedule-board/ScheduleBoardScreen.tsx・docs/spec-makeup-stock.md・docs/spec-invariants.md)

## v1.5.481 (2026-08-29)

- fix(INV監査反映・Issue #56/#57/#58): regression-reviewer の INV 監査(2026-08-29)で見つかった3点を同 push で修正。①**moved マーカーへの抑制で「移動先の振替を休み→移動元日を全コマ削除」の順に算出復元 origin が消える誤減**(#58 の初版実装の欠陥・端到端テストで実証)→ moved もスキップに変更 ②**同日移動した通常授業は抑制の時限が盤面時限になり自動 origin(テンプレ時限)に当たらず取りこぼす**→ `sameDayMoveSourceLabel` の元時限で積むよう修正 ③**テンプレモードの入れ替えにも #56 と同型の穴(入れ替え相手の着地先に重複検査なし)が残存**→ 同じ検査を配線(テンプレ移動の純関数化+テストはフォローアップ・it.todo で可視化)。あわせて `materializeDisplacedStatusEntryIntoLedgers` の直接テスト4件を追加し、`docs/spec-invariants.md`(INV-06 違反履歴2件+マトリクス56件)と `docs/spec-makeup-stock.md`(§2 削除・「空にする」の 2026-07-06 確定の改定・§B-2-1 破棄操作の列挙に生徒移動を追加)を改定
- fix(Issue #58, INV-06): **「その日の生徒を全コマ削除」した日を休日設定すると、処分済みの通常授業が振替に積み直される**のを修正(第三者手動テスト No.121・「5週目対応が難しい」の正体)。全コマ削除は通常授業を「返さず希望回数−1(もうやらない)」で処分する(v1.5.464 裁定)のに振替抑制(`suppressedMakeupOrigins`)を積まない非対称があり、休日振替の自動計算(`computeAutomaticShortageOrigins`)が**盤面ではなくテンプレを根拠に**発火するため、盤面を空にしても振替が積み直されて「希望−1」と「振替+1」が二重にかかっていた。対処=単発削除(`handleDeleteStudent`)と同様に抑制を積む(新設 `collectClearedDayMakeupSuppressions`・処分前に収集。※単発削除は時限なし=日付丸ごと、こちらは時限つき=粒度が異なる)。★**時限つき**で積む(時限なしの日付ワイルドカードだと、同じ生徒×科目の欠席済み origin=台帳確定済みの在庫まで巻き込んで消す)。★**absent の記録には積まない**(mark-absent が台帳へ確定済み=抑制すると立っている在庫が消える誤減。attended/振無休/moved は積む)。「全コマ削除→コマを足し直して休み」は順序方式(v1.5.459)の `clearMakeupOrigins` がそのまま効いて振替に入ることもテストで固定。回帰テスト3件(INV-06マトリクス・収集を無効化する mutation で2件落ちることを確認)(src/components/schedule-board/ScheduleBoardScreen.tsx・inv06-makeup-absence-stock.matrix.test.ts)
- fix(Issue #57, INV-06): **生徒移動が移動先スロットの欠席記録を破棄し「休」表示が消える・移動由来振替の在庫が無言消滅する**のを修正(第三者手動テスト No.113)。`computeStudentMove` が移動先(と入れ替え着地)の出欠記録を一律 null 化していた(ee5728c「移)日付の滞留を消す」が absent まで巻き込み)。移動由来振替の absent は台帳に origin が無く算出で復元される(v1.5.459)ため、記録が消えると未消化振替が1件消滅していた。対処=①消すのは **moved マーカーだけ**にし absent/振無休は保持(「休」表示と在庫算出の根拠が残る) ②上書きが避けられない箇所は台帳へ確定してから消す: moved マーカー書き込みは消える記録を `displacedStatusEntries` で返し呼び出し側(盤面移動/日程表D&D)が確定、出欠付与(休み/振無休/出席)ハンドラは上書き前に確定。確定処理は休日設定・全コマ削除と同じロジックを共通関数 `materializeDisplacedStatusEntryIntoLedgers` へ切り出して一本化(reconcileHolidayDeskStockReturns も同関数へ委譲・挙動不変はマトリクス101件で確認)。★moved マーカーの削除まで保持に変えると ee5728c(移動日付の引き継ぎ)が再発するので戻さないこと。回帰テスト5件(computeStudentMove 4件+INV-06マトリクス端到端1件)を追加し、一律 null 化へ戻す mutation で4件落ちることを確認(src/components/schedule-board/ScheduleBoardScreen.tsx・inv06-makeup-absence-stock.matrix.test.ts)
- fix(Issue #56): **入れ替え(日程表D&D/盤面)で同一生徒が同コマに二重配置される**のを修正(第三者手動テスト No.276・実例=生徒A/生徒Bのスワップで8/25に同一生徒×2)。`computeStudentMove` の入れ替え経路に2つの穴があった: ①**入れ替え相手の着地先(移動元コマ)に重複検査が皆無** ②移動先側の検査が「見つかった最初の1件が相手なら免除」のため、同コマに同一生徒が2エントリ(相手+別机)ある状態を素通り。対処=①相手の着地先にも同一生徒検査を追加してブロック ②相手を**検索から除外**する方式へ変更(免除をやめる・`findDuplicateStudentInCellByKey` を除外ID複数対応に拡張、単一 string の既存呼び出しは互換)。回帰テスト3件を同コミットで追加し、旧実装へ戻す mutation で2件落ちることを確認(src/components/schedule-board/ScheduleBoardScreen.tsx)。※「同一生徒の同コマ重複配置禁止」に該当する INV は台帳に無く、新 INV(配置の一意性)の追加はオーナー承認待ち(regression-reviewer 監査 2026-08-29 の指摘・完了報告で提案)

## v1.5.480 (2026-08-16)

- docs: データ保持期間(どのデータをどこまで遡れるか)をアプリ仕様として明文化(`docs/spec-save-restore.md` §8 を正本として新設・
  盤面の週/管理データ/QR提出/在籍数台帳/自動バックアップ(Storage・Google Drive)/ロールバック/saveAttempts を一覧化・
  `docs/spec-index.md` から参照)
- test: 保持期間のスペックロックを追加(24h/72h/7日・静音帯 JST3-9・日次アンカー3:00 を
  `functions/src/workspaceBackupSchedule.test.ts` に、過去6週/未来26週と「出欠を付けた週は無期限保持」を
  `src/components/schedule-board/boardWeekTrim.test.ts` に固定。数値だけが静かにドリフトするのを検知する)

## v1.5.479 (2026-08-16)

- feat: **並べ替えを2種類にした(「上に詰めて並べ替え」＋新「同席番で並べ替え」)**(オーナー要望 2026-08-16)。ツールバーの `詰めて並び替え` を `並べ替え` に変え、押すと種類を選ぶモーダル(`board-sort-menu-modal`)を出す。**同席番で並べ替え**は 1日(テンプレでは1曜日)の中で講師ができるだけ同じ席番の机に座り続けるよう並べ替える(コマ数の多い講師から順に、その講師が入っている全コマで空いている最小席番を確保。確保できない講師はそのコマの空き席へ＝部分最適)。適用範囲は従来どおり**テンプレ画面=テンプレ全体／盤面=表示中の週だけ**で、モーダルに明示した。机は中身(講師・生徒・出欠記録)ごと移動するため講師と実績の対応は崩れない(INV-01)。`packSortCellDesks` は挙動そのままに `src/components/schedule-board/deskSort.ts` へ移設し、新設 `seatSortCells` と正規化処理を共有(回帰テスト `deskSort.test.ts` 8件)

## v1.5.478 (2026-08-08)

- fix: **未来日を恒久記録できないようにした**(v1.5.477 の穴・同日発見)。台帳は write-once なので、請求画面の既定集計日「当月15日」が未来日である月の前半に手動記録ボタンを押すと、8/15 の記録が押した日の名簿で先に作られ、**15日 0:10 の定期実行が「既に記録あり」でスキップして本当の15日時点の在籍数が永久に残らなくなる**。サーバー(`triggerMonthlyStudentCountRecord`)で未来日を invalid-argument で拒否し、画面側もボタンを無効化して理由を表示(`isFutureSnapshotDate` / `isFutureBillingSnapshotDate`・両側同一規則・回帰テスト5件)。今日ちょうどの日付は従来どおり記録できる

## v1.5.477 (2026-08-08)

- feat: **毎月15日 0:00(JST)時点の在籍生徒数を Firebase に恒久記録し、請求画面がそれを読むようにした**(オーナー指示 2026-08-08)。従来は選択中の集計日で現在の名簿からライブ再計算していたため、生徒を名簿から消したり入塾日/退塾日を後から直すと「当時の人数」を再現できなかった(自動バックアップも保持は最長7日)。新設のスケジュール関数 `recordMonthlyStudentCounts`(`10 0 15 * *` / Asia/Tokyo)が `workspaces/{key}/studentCountLedger/{YYYY-MM-DD}` とその `classrooms/{classroomId}` に人数＋内訳(生徒ID)を書き込む(functions/src/index.ts)
- feat: 台帳は**書き込み一回きり(write-once)**。同じ集計日の記録があれば `batch.create` でコミットごと失敗させ、上書き・二重記録を防ぐ。Firestore ルールもクライアントからは `read` のみ・`write: false` に閉じた(firebase/firestore.rules `studentCountLedger`・回帰テスト3件を firebase/rules/firestore.rules.test.ts に追加)
- feat: 請求画面の生徒数を「恒久記録 > ライブ計算」の優先順で解決するようにした(`resolveBillingStudentCount`・src/utils/billing.ts)。記録がある日は `恒久記録` バッジ＋記録日時を表示し、現在の名簿と食い違う教室は「現在の名簿では N 人」を併記(請求額は記録値で計算)。記録が無い日は `暫定` バッジで参考値と明示(src/components/billing/BillingAutomationScreen.tsx)
- feat: 定期実行前の当月分や取り逃した日を埋めるため、集計日に記録が無いときだけ出る「この日の人数を恒久記録する」ボタンと callable `triggerMonthlyStudentCountRecord`(開発者のみ)を追加。write-once なので何度押しても既存記録は壊れない
- fix(回帰防止): 在籍判定をサーバーへ写すにあたり、クライアントの権威関数(`isActiveOnDate` / `hasGraduatedHighSchool`)と**必ず同じ答えを返す**パリティテストを追加した(functions/src/monthlyStudentCount.test.ts・13ケース)。Date の組み立て方まで写してあるのは実行環境の TZ 差で答えがズレないようにするため。片方だけ変えるとテストが落ちる
- fix(回帰防止): 「保存済み `billingMonths.studentCount` は表示に使わない」という既存ガード(古い可変値との食い違い防止)は**維持**した。台帳は別コレクションの write-once な記録で、あちらの復活ではない。ガードの維持をテストで固定(src/components/billing/BillingAutomationScreen.test.ts)

## v1.5.476 (2026-08-08)

- style: 講師共有画面フッターの「N限」を**日付のすぐ隣に寄せた**(オーナー指示 2026-08-08)。v1.5.475 では `justify-content: space-between` でボタン右端に飛ばしていたが、日付と離れて読みづらいため `flex-start` ＋ `gap: 6px` に変更。320/390/430px で最長ケース(`12/25(水) 5限`)が1行に収まることを再実測(src/App.css `.board-share-date-row`)

## v1.5.475 (2026-08-08)

- feat: **講師共有画面フッターの日付行の右に「何限か」を併記**(オーナー指示 2026-08-08)。v1.5.474 で下段を時間帯にしたことで日付行の右が余ったため、そこに `3限` を小さめ・淡色で右寄せした(時間帯だけだと何コマ目か分かりにくい)。`resolveBoardShareSlotLabel` が公開データの `slotLabel` を優先し、空/未設定なら `slotNumber` から組み立てるので**表示が空にならない**。320/390/430px で日付(最長 `12/25(水)`)＋`5限` が1行に収まることを実測(src/components/board-share/BoardShareScreen.tsx・src/App.css)
- test: 日付行のコマ番号表示(slotLabel 優先→slotNumber 補完)を固定するテストを追加

## v1.5.474 (2026-08-08)

- feat: **講師共有画面(配布用盤面)のフッターを時刻表示に変更**(オーナー指示 2026-08-08)。左下の表示を「3限」から**コマの時間帯「16:20-17:50」**に変えた(講師は何限かより何時からかを見るため)。あわせて**「今日」ボタンを廃止**し、前日/前コマ/後コマ/翌日の4つを右側いっぱいに詰め、左の日付/時間ボタンを 78px → 116px に広げた。★今日へ跳ぶ手段は**左の日付ボタン(=日付ピッカー)**が引き続き担う(消えていない)(src/components/board-share/BoardShareScreen.tsx・src/App.css)
- feat: 配布用盤面の共有データにコマの時間帯 `timeLabel` を載せるようにした(`compactBoardSharePayload`)。**公開済みの旧ドキュメントには無いので、`resolveBoardShareTimeLabel` が `slotNumber` から盤面と同じ定義で補完**する(＝共有URLを作り直さなくても時刻表示になる)。定義外のコマだけ従来の「N限」に倒す(src/integrations/firebase/boardShare.ts)
- refactor: コマ時間の定義(13:00-14:30〜19:40-21:10)を `src/components/schedule-board/slotTimes.ts` に一本化(盤面 `ScheduleBoardScreen` とモックデータで二重定義されていた)。共有画面もここを参照するため、時間帯を変えるときの直し漏れが起きない
- style: フッターのボタンを1行固定(`white-space: nowrap`)にし、幅の狭い端末(≤360px)用に文字サイズと日付ボタン幅を一段落とすメディアクエリを追加(320/390/430px で「16:20-17:50」と「前コマ/後コマ」が両方1行に収まることを実測)
- test: 時刻表示の解決規則(公開データ優先→slotNumber補完→N限フォールバック)と、共有ペイロードが `timeLabel` を落とさないことを固定するテストを追加(src/components/board-share/boardShareTimeLabel.test.ts)

## v1.5.473 (2026-08-07)

- feat(INV-01, INV-02): **生徒/講師日程表を「盤面そのまま」で描く方式を全教室へ昇格**(オーナー確定 2026-08-07。v1.5.472 で開発用教室に先行導入 → 同日確定)。これで**盤面と日程表がズレる余地が構造的に無くなる**(日程表は常に盤面の写し)。従来は日程表だけが通常授業テンプレを読み直して盤面を重ね直しており、そこが唯一のズレ発生源だった。★**保留だった「テンプレにだけ残る通常授業が日程表に湧く」件は「盤面が正」でオーナー裁定**(実測1件＝日大前 8/6 5限 講師A・生徒Aの英/通常。盤面では同日4限に講師Bの講習で出席済み)→ 本昇格で解消。★唯一の体感差＝基本データ(通常授業テンプレ)を直しても**盤面を開いて反映するまで日程表に出ない**。`boardOnly=false` の旧経路(`overlayBoardWeeksOnScheduleCells` / `mergeManagedWeek`)は**ロールバック用に残す**(挙動は INV-01 マトリクス操作7で固定)。フラグを development-only へ戻さないこと(戻すと「盤面にあるのに日程表に無い」が再発する)(src/utils/featureRollout.ts・docs/spec-invariants.md)
- test(INV-01): 昇格の前提「テンプレ再マージを外しても範囲内の日付が欠けない」を固定するテストを追加(盤面が前週しか持たない状態から `ensureWeeksCoverDateRange` が範囲の週をテンプレから生成し、`boardOnly` でもその週が日程表に載ることを確認)。段階導入スコープのテストは all-classrooms へ更新

## v1.5.472 (2026-08-07)

- feat(INV-01, INV-02): **生徒/講師日程表を「盤面そのまま」で描く方式を、開発用教室のみで有効化**(オーナー確定 2026-08-07・段階導入)。従来の日程表は `buildScheduleCellsForRange` で通常授業テンプレを読み直し、盤面を上から重ねて**作り直して**いた。盤面自身はこの作り直しをしないため、ここが**盤面と日程表がズレる唯一の発生源**で、v1.5.471 の「出欠記録のある机がテンプレ足場講師に奪われる」不具合もここで起きた。★**テンプレの二度読みである点が要点**: 日程表へ渡す盤面は呼び出し側の `ensureWeeksCoverDateRange` が未生成週をテンプレから生成済みなので、再マージを外しても未来週が空白にならない。★**有効時の唯一の体感差**＝基本データ(通常授業テンプレ)を直しても盤面を開いて反映するまで日程表に出なくなる(＝日程表は常に盤面の写し)。本番実データ実測(2026-08-07・読み取りのみ): 日程表に出る机 10,373件のうち「盤面にあるのに日程表に無い/違う」は修正後 **0件**、「盤面に無いのに日程表にだけ出る」が **1件**(日大前 8/6 5限 講師A・生徒Aの通常授業＝テンプレにだけ残る授業)残っており、本方式で解消する。段階導入フラグ `boardOnlyScheduleCells`(development-only)で切り替え、**本番3教室は従来方式のまま無影響**(src/utils/featureRollout.ts・src/components/schedule-board/ScheduleBoardScreen.tsx・src/App.tsx)
- test(INV-01): boardOnly の一致検証テスト5件を追加(従来方式では「テンプレにしか無い通常授業が日程表にだけ湧く」ことを記録し、boardOnly では日程表に出る机が盤面と完全一致すること・出欠記録の机の講師が置き換わらないこと・盤面を書き換えないことを固定)。段階導入スコープ(本番3教室は無効)も `featureRollout.test.ts` で固定

## v1.5.471 (2026-08-07)

- fix(INV-01): 講師日程表で「出欠を記録した机」のコマが空白になり、テンプレ足場講師のページに他人の生徒が出る不具合を修正(報告: 緑が丘校 8/6 4限 講師A)。`mergeManagedWeek` の再付与ループが `lesson` の無い机を一律「空き机」とみなし、`statusSlots` に実績が入った机の `teacher` をテンプレ講師で上書きしていた。`hasRecordedStatusSlots` を追加し、`consumedManagedTeacherIndexes` と `targetDesk` 選定の両方で除外(src/components/schedule-board/ScheduleBoardScreen.tsx)。本番実測: 日大前 12 件・緑が丘 3 件 → 修正後 0 件
- fix(INV-01, INV-02): 兄弟監査で見つかった盤面側の同型ルートも修正。`repackTeacherOnlyDesks` の詰め直しと講習の講師自動割当の空き机判定が、出欠記録のある机を「講師だけの机」として講師名を移動/上書きしていた(記録はその場に残り別講師の実績になる)。削除 tombstone と同じ扱いで据え置く
- test(INV-01, INV-02): 回帰防止テスト4件を追加(`inv01-teacher-attribution.matrix.test.ts` に「出欠記録のみの机」操作行3件、`inv02-manual-edit-persistence.matrix.test.ts` の出欠入力行に ×詰め直し(repack) 1件)。いずれも修正なしで落ち・修正ありで通ることをミューテーションで確認

## v1.5.470 (2026-08-05)

- feat(INV-05・Step2): **生徒日程表の通常回数の括弧内(予定数)を「盤面ベース」で出す方式を、開発用教室のみで有効化**(オーナー確定 2026-08-05・段階導入)。新方式＝**その期間の実績 ＋ その期間の未振替の休み**。テンプレ由来(`expectedRegularOccurrences`)と通常側の表示調整(`scheduleCountAdjustments`)は**読み捨てる**(消さない＝ロールバックで旧版の数字を復元できるようにするため)。これにより①**出欠記録が無ければ左と括弧が必ず一致し警告が出ない** ②休んで振替がまだならその分だけ括弧が多い ③**振替を表示期間外へ置くと元の期間の括弧からも減る**(7月に休み・8月に振替なら 7月 `3(3)`／8月 `5(5)`・現行はどちらの月にも警告が残っていた) ④削除は盤面から消えるので**分岐を書かなくても括弧が減る**。⚠️**仕様上の割り切り**(オーナー承認済み): 組み忘れ・組み過ぎ・二重取りは検出しない(二重取りは欠席解除時の確認モーダルで操作時点に防ぐ方針)／休日設定・未消化一覧の×・丸ごと振替の移送で消えたコマの合図は**未消化振替パネルに一本化**(日程表には出さない)。★**増コマの予定側 +1 を新方式では同時に止めた**(盤面から直接数えるため。止めないと1コマで括弧が2増える＝v1.5.468 の二重減算と同じ「新経路を足して旧経路を外し忘れる」型)。講習の希望数は**新旧どちらでも提出データが正本のまま**(不変)。段階導入フラグ `boardBasedPlannedCount`(development-only)で切り替え、**本番3教室は旧方式のまま無影響**。埋め込みHTML経路と別タブ経路(`scheduleViewData.ts`)の**両方**に同じ式を入れた(片方だけだと経路で表示が食い違う＝INV-04)。未振替の休みは**盤面全体**から算出する(表示期間で絞ると期間外へ置いた振替を消化できない)。回帰テスト7件を追加(src/utils/scheduleHtml.ts・src/utils/scheduleViewData.ts・src/utils/featureRollout.ts・docs/spec-invariants.md・docs/spec-schedule-pdf.md)
- docs(INV-05): 保証台帳の「呼称の正本」を**旧方式(テンプレ由来)と新方式(盤面ベース)の対比表＋移行段取り**へ改定し、`docs/spec-schedule-pdf.md` の「planned の唯一の根拠は expectedRegularOccurrences」を移行中の記述へ是正(定義は台帳に1回だけ書き、PDF仕様書からは逆参照＝重複ゼロ原則)。Step2 の最優先チェック(増コマ +1 の二重計上)と、移行時に過去月の数字が一度動く点も台帳に明記

- feat(INV-05, INV-06): **生徒日程表の通常回数の括弧内を「盤面ベース」へ変える改修の土台**として、盤面だけから「まだ振替コマが組まれていない休み」を算出する純関数 `computeOutstandingAbsenceOrigins` を追加(オーナー確定 2026-08-05)。**この時点では表示は一切変えない**(呼び出し元なし・Step2 で開発用教室のみ有効化)。新仕様＝「通常回数の括弧内＝その期間の実績＋その期間の未振替の休み」で、出欠記録が無ければ左と括弧が必ず一致し警告が出ない／休んで振替がまだならその分だけ括弧が多い／振替を表示期間外へ置いたら**元の期間の括弧からも減る**(7月に休み・8月に振替なら7月は 3(3))。★**未消化在庫の台帳・「今日」・学年度を一切使わない**のがこの関数の存在意義: 在庫は(a)休日設定/格納/削除など由来の違うものが同じ器に混ざり区別できない (b)`today = new Date()` と学年度に依存して増減する (c)テンプレを曜日展開しただけで盤面に一度も存在しないコマを含む——ため、括弧の根拠にすると「操作していないのに日付が変わるだけで過去月が動く」「出欠を1件も付けていない生徒に警告が出る」が起きる(設計検証で確認)。算出は多重集合の1対1消化で、既存の在庫算出と**同じ2段消化**を共有するため `consumeOriginDates` から `consumeMatchingOriginTokens` を切り出した(挙動不変・既存73件緑を確認)。義務＝`status='absent'` の記録(振無休は実績に数えるので義務にしない)、消化＝`makeupSourceDate` を持つコマで**未出欠と出欠済みの両方を走査**(★片走査だと出席を付けた瞬間に消化が消えて振替済みの休みが復活する＝INV-06 と同じ両走査規則)。講習・体験は対象外。**INV 監査の指摘2件を反映**: ①**休み(absent)の振替コマを「消化」に数えていたため、別日へ移動した授業を休むと義務が1件も立たず静かに消えていた**(移動元は moved で義務にならないため、同じ記録が義務と消化の両方へ積まれ相殺していた。INV-06 の v1.5.459「moved-makeup-absence-loss」と同型)。休みの振替は消化に数えないよう修正。②同じ元コマを指す休みを**トークン単位で畳む** `dedupeOwedOriginTokens` を追加(「休み→振替→その振替もまた休み」は1回分の未実施なので義務1件。畳まないと2件に誤増。★同じ日でも時限が違えば別物のまま=同日2コマ休みは2件)。回帰テスト17件(+todo1)を追加し、mutation 7種(片走査へ戻す/多重集合を潰す/振無休を義務に含める/休みの振替を消化に数える/畳み込みを外す 等)で落ちることを確認済み。今日の日付を2026→2030へ変えても結果が変わらないこと・引数に在庫台帳を足せない形であることもテストで固定(src/components/schedule-board/makeupStock.ts)

## v1.5.469 (2026-08-05)

- docs(INV-05): **two-strike 到達後も準観察のまま据え置くとオーナーが判断**(2026-08-05)したため台帳へ記録。あわせて運用ルール §2 の「two-strike で昇格」を**「昇格を検討する契機／実施可否はオーナー判断」**へ明確化した(マトリクス1ファイルは以後ずっと維持コストを負い、上限15〜20件の"横に増やさない"設計原則と競合するため)。見送り時は**判断・日付・代わりの担保**を該当 INV 節へ残す運用を明記。INV-05 の代替担保＝希望数の正本の排他／削除後の希望数の実数値固定／予定側 +1 の対称性の各経路テスト(いずれも mutation で落ちることを実測確認済み)。v1.5.468 の記述に残っていた旧関数名 `resolveDeletedStudentCountAdjustments` を実装どおり `resolveDeletedStudentCountAccounting` へ是正(docs/spec-invariants.md)

## v1.5.468 (2026-08-05)

- fix(INV-05): **在庫由来(session)の講習コマを単発削除すると、生徒日程表の講習「希望数」が 2 減っていた**のを修正(オーナー確定 2026-08-05)。希望数を減らす正本が2系統あり(提出データ `subjectSlots` と表示調整 `scheduleCountAdjustments`)、単発削除が**両方**に −1 を積んでいた。確認ダイアログは「希望数が1減ります」と言うのに 2 減るため、削除しただけで「希望数と一致していません！」が**逆向きに**出る(実績1減・希望2減)。`74c830d` で `decrementSpecialSessionSubjectCount`(subjectSlots −1)を足したとき、それ以前からあった表示調整 −1 を外し忘れたのが真因。**2つの帳簿の行き先を1つの戻り値で決める純関数 `resolveDeletedStudentCountAccounting`** に固定した(`{ nextAdjustments, decrementSubjectSlots }` を返し、呼び出し側は配るだけ。判定は `isSessionLectureDeletion`)。★片方を別経路で取り直せる形だと `74c830d` と同型の事故がそのまま再発するため、**戻り値を分解して片方だけ取り直さないこと**。★兄弟監査: 「その日の生徒を全コマ削除」「丸ごと振替」は在庫へ**返す**経路なので `decrementSpecialSessionSubjectCount` を呼ばず二重減算は起きない(INV-06 の「返す＝別日にやる／返さない＝もうやらない」を維持・古いコメントを実態へ是正)。回帰テスト4件＋別タブ経路で**希望数を実数値で固定**する1件(`scheduleViewData.test.ts`)。⚠️後者は **希望3→残2 の規模**で書くこと: 希望1→残0 だと `applyCountAdjustments` の0クランプで行ごと消え「希望＝実績」に化け、**二重減算が素通りする**(実測で確認)。いずれも mutation(排他を外す)で落ちることを確認済み(src/components/schedule-board/ScheduleBoardScreen.tsx・docs/spec-invariants.md INV-05)
- fix(INV-05): **増コマを足すと「予定数と一致していません！」が出っぱなしになる**のを修正(オーナー確定 2026-08-05)。予定/希望側 +1 を**講習だけ**が受けていたため、室長が意図的に足した増コマは実績だけ増えて永久に警告が残っていた(その科目がテンプレ予定に無い場合は「希望=実績」フォールバックで警告が出ない、という科目による挙動差もあった)。`buildSerializedScheduleCountAdjustments` の +1 を**増コマ(extra)にも**適用した。数える条件は実績側と厳密に対称: 体験(trial)は生徒日程表に載らないので対象外／**`studentSlots` と `statusSlots` の両方を走査**(出欠を付けるとコマは statusSlots へ**移る**ため、片方だけだと出席を付けた途端に +1 が消えて警告が出る。★INV-06 と同じ両走査規則)／欠席(absent)・移動済み(moved)は実績に数えないので +1 もしない(振無休 absent-no-makeup は数えるので +1 する)。⚠️**手動追加の通常(regular)・振替(makeup)は対象外のまま**とした: 当初オーナー承認は「増コマ・手動追加の通常/振替も揃える」だったが、**本番実データの事前実測(2026-08-05・読み取り専用)で二重計上が判明**したため範囲を絞った。手動追加の通常授業のうち基本データの同じ枠(生徒/科目/曜日/時限)と重なるものが 日大前 173/223 件・緑が丘 208/269 件あり、削除調整や抑止で相殺されていないものが **54 件 / 68 件**残存。これに +1 すると予定が二重に増え、**逆に新規の警告が出る**。増コマはテンプレに存在しないためこの重複が起きない。通常/振替まで広げるにはテンプレ予定との重複排除が要る(オーナー判断待ち)。★履歴(巻き戻し注意): この special 限定ガードは `7ac998d`(v1.5.50「keep regular desired counts contract-based」)が意図的に置いたものだが、同コミットの他の3点(削除調整 −1 を予定側に効かせない／予定側から regularCountAdjustments を外す／その回帰テスト)は **`cc5e5e8`(2026-05-29 の寄せ集めコミット)で無言のうちに巻き戻り、テストも消えている**(`2dce7b4` 型の事故がこの関数で既に1件起きていた)。今回の増コマ +1 はその残りをオーナー確定で意図的に上書きしたもので、「契約ベースだから」を根拠に戻さないこと。回帰テスト6件(src/utils/scheduleHtml.ts)
- style: **生徒日程表の回数表の括弧と警告文を、通常＝「予定数」・講習＝「希望数」で呼び分けた**(オーナー確定 2026-08-05)。両方「(希望数)」表記だったが出どころが違う(通常＝基本データ/テンプレ由来の**予定**、講習＝QR提出・室長登録の**希望**)ため、通常側が提出由来だと誤読された。警告文も「希望数と予定数が一致していません！」の混在表記をやめ、通常＝「予定数と一致していません！」／講習＝「希望数と一致していません！」に分けた。いずれも画面のみ(`print-only-hidden`)で**印刷面は不変**。`data-testid` は既存のまま(src/utils/scheduleHtml.ts)

## v1.5.467 (2026-08-03)

- feat(INV-02): **丸ごと振替した日にテンプレ足場講師が湧かないようにした**(オーナー指示 2026-08-03「振替先にテンプレ講師が湧くのを止める」)。丸ごと振替は「その日の姿ごと別日へ移す」操作なので、**講師の顔ぶれもユーザーの操作結果で固定**する。実測(v1.5.466)ではリロード(テンプレ再マージ)後に 振替元=空／振替先=移送講師＋**その日のテンプレ講師** となり表示が揃わなかった(机位置がずれると再付与ループが発火)。日単位の抑止キー `TEMPLATE_TEACHER__DAY__<日付>__0` を**既存の `suppressedRegularLessonOccurrences` に相乗り**させ、`overlayBoardWeeksOnScheduleCells` が該当日の管理セルから「生徒のいない机の講師」を落とす(`stripTemplateScaffoldTeachers`)。★相乗りの理由＝この配列は保存/復元・undo/redo・publish 3経路・App のダーティ署名・overlay 受け渡しが**既に全経路で通っている**(専用フィールドは約40箇所の配線が必要で1つ漏れると黙って消える)。キーは通常の抑止キーと同じ4分割で **parts[2] が日付**＝テンプレ上書きの日付フィルタがそのまま効き、反映日以降は抑止解除でテンプレ追従へ戻る。**抑止していない日の挙動は不変**(INV-02 のテンプレ追従は維持・ロックテストあり)。**講習自動割振/QR自動配置の経路は生きている**(tombstone ではないため空き机として使える)が、⚠️**満席判定は変わる**(足場講師が落ちてその日の空き机が増えるため、従来「空き机なし」でスキップしていたコマに提出済み講師が新規配置され得る＝多角レビューで実測再現し、docs/CHANGELOG の「影響しない」という言い切りを是正)。回帰テスト3件(本番形＝テンプレに授業がある日で抑止が効くケースを含む)＋mutation 2種(抑止無効化／strip と抑止の順序入替)で落ちることを確認。★strip は必ず `suppressManagedStudentsInCell` の**後**に当てる(順序が load-bearing。先に当てると lesson 付き管理机を素通しして再付与が復活する)(src/components/schedule-board/ScheduleBoardScreen.tsx・docs/spec-makeup-stock.md §B-2-3・docs/spec-invariants.md INV-02)
- refactor(INV-06): **「その日の既存コマを処分する」ループを共通関数 `disposeDayDeskEntries` へ一本化**(挙動不変)。丸ごと振替の Phase A と「その日の生徒を全コマ削除」がほぼ同型の二重実装になっており、片方だけ直すと v1.5.464 で確定した会計裁定がズレる温床だった。違いはオプション2つだけ(`clearMemoSlots`＝丸ごと振替のみ true／`suppressClearedRegularOccurrences`＝丸ごと振替のみ true)にし、在庫会計はさらに `reconcileHolidayDeskStockReturns`(`includeRegularLessons:false`)へ委譲。**`studentSlots` と `statusSlots` の両方を同じ規則で走査**する形に統一(片方だけ走査は INV-06 の再発温床)。「返す」と「希望回数−1」を同時にやらない規則(`returnedEntryIds`)も1か所に集約。共通関数の回帰テスト4件を追加(既存の全コマ削除7件・丸ごと振替29件は緑のまま)

## v1.5.466 (2026-08-02)

- fix(INV-02): **丸ごと振替で講習期間外へ移した QR 提出講師を、起動時の自己修復が期間内へ置き直さない**ようにした(オーナー指示 2026-08-02「講師移動をわかって振替しているので」・v1.5.465 の丸ごと振替に対する追随)。`reconcileSubmittedTeacherPlacements` の「配置済み」判定が**講習期間内のセルだけ**を走査していたため、期間外へ意図的に移した机を「未配置」と誤判定し、起動毎に期間内へ自動配置して**手動の移動が巻き戻っていた**(移送先にも残るため同じ講師が2か所に見える)。判定を**盤面全体**へ広げて修正(この自己修復が直したい不具合は「配置が揮発してどこにも居ない」ケースなので、盤面のどこかに居るなら触らないのが正しい。揮発ケースの復旧・部分配置の尊重・未提出のスキップは従来どおり)。★**期間内限定に戻すと再発**するガード。回帰テスト2件(INV-02マトリクス29件へ+1／自己修復の経路テスト+1)を追加し、mutation で両方落ちることを確認(src/components/schedule-board/ScheduleBoardScreen.tsx・docs/spec-makeup-stock.md §B-2-3・docs/spec-lecture-stock.md §4-2・docs/spec-invariants.md INV-02)

## v1.5.465 (2026-08-02)

- fix(INV-06): 丸ごと振替の INV 監査(regression-reviewer)反映。①**オーナー確定2件**=振替元の日は tombstone 化で以後講習自動割振・QR自動配置の対象外(仕様として正本明記)/QR提出講師(schedule-registration)の机を講習期間外へ移送すると次回起動の自己修復が期間内へ自動で置き直す(ブロックせず正本明記・INV-07隣接) ②確認ダイアログに**振替先で消える講師の実人数を開示**(講師カウントを机数→ユニーク実人数へ) ③空 lesson シェル非伝播/コマ構成(時限×机数)不一致・movedマーカー日のブロック/テンプレモード遷移で選択モード解除 ④権威関数の一本化=再マージ抑止 row-scan を `collectManagedOccurrenceSuppressionsForDate` へ(全コマ削除も同関数化・休日解除側は講師在籍フィルタが意図的な差のため据え置き)・講師削除 tombstone を `applyDeletedTeacherTombstone` へ(handleDeleteTeacher も同関数化) ⑤マトリクス22→**29件**(複数コマ×複数机の1対1マッピング/主用途連鎖=丸ごと振替→振替元休日設定の在庫中立(過去日=自動休校日origin発火構成)/移送側の2由来対称/増コマ・体験の移送実体+2人目スロット)・mutation 3件目(机index取り違え)で落ちることを確認(src/components/schedule-board/ScheduleBoardScreen.tsx・docs/spec-makeup-stock.md §B-2-3・docs/spec-invariants.md)
- feat(INV-06): **日付クリックメニューの先頭に「丸ごと振替」を追加**(Issue #40・オーナー確定 2026-08-02)。振替元日の全コマ(講師・メモ・生徒)を同じ講師・生徒のまま振替先日へ移す。メニュー押下で**振替先選択モード**(固定バナー・週切替可・Escape/キャンセル可)に入り、振替先ヘッダークリック→件数内訳つき確認ダイアログ→実行(1回の `commitWeeks`=undo 1回で全戻り)。**移送側は在庫台帳を一切触らない在庫中立**(通常→振替変換は消化+1と使用済みorigin+1の均衡・`prepareStudentForMove` 再利用・元日へ戻る振替は通常へ復帰・講習/増コマ/体験/既存振替は素通し)。**振替先の既存コマの処分は「全コマ削除」と同一裁定へ委譲**(`reconcileHolidayDeskStockReturns` `includeRegularLessons:false`・判定を分散させない): 在庫から出したコマ(振替・session講習)=未消化へ返却(§B-2-2の由来対称を継承)/通常・体験・**増コマ(オーナー指示で消去のみ)**・手動追加=返さず消去(通常のみ希望回数−1・`returnedEntryIds`で返却分の−1を飛ばす)。**出欠記録が両日のどちらかにあれば実行不可**(出欠記録を破棄する下流操作にしない)・振替先が非営業日/同日/範囲外もブロック・振替元は空の営業日のまま残す。講師ブロックは manual固定+ID補完で移送し、振替元/上書きされた振替先の講師机は削除tombstone(再マージ・講師日程反映での復活防止)。両日とも再マージ抑止(per-studentキー+row-scan)。マトリクス新設 `inv06-whole-day-transfer.matrix.test.ts`(22件: 処分×全種別/2由来対称/在庫中立deep-equal/講師帰属・再マージ耐性=INV-01・INV-02/ブロック系)、mutation 2件(通常も返す/移送側で台帳に積む)で落ちることを確認。正本 `spec-lecture-stock.md` §4-2(3択とも定義確定・②の v1.5.464 裁定も反映)・`spec-makeup-stock.md` §B-2-3 新設・`spec-invariants.md` INV-06/01/02 更新(src/components/schedule-board/ScheduleBoardScreen.tsx・src/App.css)

## v1.5.464 (2026-08-02)

- fix(INV-06): **振替コマの「由来」で結果が食い違う**非対称を解消(オーナー指摘 2026-08-02「在庫から出したコマと盤面で移動して在庫を経由しなかったもので異なる処理にならないか」)。在庫由来(台帳に origin あり)と移動由来(在庫を経由していない)を、盤面から外す全操作 × 出欠状態で総当たり実測したところ、**出席済み・振無休の振替コマで非対称が実在**した(休日設定すると 在庫由来=残2／移動由来=残1＝移動由来だけ1コマ消える)。真因は出欠記録を在庫へ返すとき**当日**を元コマとして積んでいたこと: 在庫由来は台帳 origin の再浮上と合わせて二重計上、移動由来は当日 origin が同じ日の別 origin に吸収されて消える。対処＝**振替コマの出欠記録は状態を問わず「振替元日」で会計**し台帳にあれば積まない(`resolveAbsentMakeupOriginToMaterialize` を出席・振無休へ拡張し `resolveMakeupStatusOriginToMaterialize` へ改名・判定を1本に集約。`moved` は会計を移動先が持つので対象外／手動追加は在庫未消費のため返さず `absent` だけ §B-3 の確定により例外)。8パターンすべてで由来による差が消えたことを実測で確認。**ルール化**: 内部の道筋(再浮上に任せる/台帳へ確定する)は違ってよいが**ユーザーから見た残数は必ず一致**させる(docs/spec-makeup-stock.md §B-2-2・docs/spec-invariants.md)
- feat(INV-06): **「その日の全コマの生徒を削除」で振替・講習を未消化ストックへ戻す**ようにした(オーナー確定 2026-08-02)。従来は「ストックへの移行は行いません」と明示しつつ**台帳に origin がある在庫由来だけが勝手に戻る**非対称だった。確定仕様＝**在庫から出したコマ(振替・ストック由来の講習)は返す／通常授業・体験・増コマ・手動追加コマは返さず日程表の希望回数を1減らす**。原則は「**教室都合で外す(休日設定・全コマ削除)＝返す／1コマずつ要らないと消す(削除・一覧の×)＝返さない**」。会計は休日設定と同じ権威関数 `reconcileHolidayDeskStockReturns` へ委譲し、違いは `includeRegularLessons:false` だけにした(判定を2か所へ分散させない)。⚠️**「返す」と「希望回数−1」を同時にやってはいけない**(返す=別日にやるので回数はそのまま)ため、返した記録を `returnedEntryIds` で呼び出し側へ伝えその分の−1を飛ばす。確認ダイアログと完了メッセージも実挙動に合わせて変更。マトリクスを49件へ拡張(由来の対称性3件＋全コマ削除7件)し、当日 origin へ戻す/通常授業も返す の2 mutation で計7件落ちることを確認(src/components/schedule-board/ScheduleBoardScreen.tsx・makeupStock.ts)

## v1.5.463 (2026-08-02)

- fix(INV-06): **休みにした振替コマが「その日を休日設定」「非営業日化」で在庫ごと消える**下流の穴を塞いだ(2026-08-01 下流監査・オーナー依頼のP0)。v1.5.459 の算出方式(台帳へ書き戻さず `absent` の出欠記録から振替元日を復元)は**出欠記録が盤面に残っている間だけ**成立する仮の姿なので、記録を破棄する操作が確定させないと消える。実測で2経路が消滅していた: ①休日設定(`handleToggleHolidayDate` が `desk.statusSlots = undefined` で破棄。`HOLIDAY_STOCK_RETURNABLE_STATUSES` が absent を外す前提「mark-absent が積み済み」は**在庫由来・通常・講習にしか当てはまらない**) ②非営業日化(`collectAbsentMakeupOrigins` が `isOpenDay=false` のセルを飛ばしていた)。対処＝①破棄する側で台帳へ確定(`resolveAbsentMakeupOriginToMaterialize`・台帳に同じ日付の origin があれば積まない/無ければ振替元日で積む・手動追加も対象=例外を作らない) ②非営業日セルも走査(在庫の**根拠**を集めるので、消化を数える他の収集関数とは判定が違う)。⚠️台帳判定は**算出由来を除いた版**(`collectMakeupOriginDatesByKey` の `includeAbsentMakeupOrigins: false`)を使う(含めると算出で復元した自分自身を「台帳にある」と誤読し、破棄と同時に消える)。⚠️同じ元コマを指す absent が複数あっても台帳へは1件だけ確定(算出側はトークン集合で畳むため)。**本番影響の事前実測(読み取り専用)**: 緑が丘校・日大前校とも非営業日セルに残る欠席記録は0件＝**在庫数は1件も増えない**(過去に休日化された分は痕跡ごと消えており復活しない)。現在リスクを抱えているのは各校1件(緑が丘 生徒A/英・日大前 生徒B/英)。マトリクスを39件へ拡張(下流列6件)し、確定の無効化/isOpenDayスキップ復活/台帳判定に算出由来を含める の3 mutation で計7件落ちることを確認(src/components/schedule-board/makeupStock.ts・ScheduleBoardScreen.tsx・docs/spec-makeup-stock.md §B-2-1・docs/spec-invariants.md)
- fix(INV-06): **格納(未消化振替へ戻す)が在庫由来の振替を二重に積む**誤増を修正。呼び出し側が渡す台帳は時限つきトークン(`YYYY-MM-DD#限`)なのに `resolveStoreMakeupOriginDate` が素の `includes` で**日付だけ**と比べており、「台帳に無い」と誤判定していた(時限単位化 `d02379c`/v1.5.459 の取りこぼし。ユニットの fixture がトークン化前の形のままだったため緑をすり抜けていた)。突き合わせを日付単位の権威関数 `ledgerOriginsIncludeDate` へ一本化(時限不明はワイルドカード＝過大計上しない側に倒す既存方針と同じ)。回帰テスト2件を追加し mutation で確認

## v1.5.462 (2026-08-01)

- fix: **生徒登録フォームの外部生チェックにラベルが出ず、用途不明の四角になっていた**のを修正(オーナー指摘 2026-08-01)。原因は `.basic-data-compact-form .basic-data-inline-field span { display: none }`: このフォームは他の欄がプレースホルダ(「生徒名」「入塾日を選択」)で内容を示すためラベル文言を全て隠す設計だが、**チェックボックスにはプレースホルダが無い**ので隠すと何も手掛かりが残らなかった。`.basic-data-inline-field-check` にラベル表示の上書きを追加(⚠️ この上書きを消すと再発する)。あわせて2点: (1) `.basic-data-compact-form-student` の `grid-template-columns` 末尾を `auto auto` にした(列を足さないと外部生チェックが追加ボタンの列を占め、**追加ボタンが次の行へ折り返す**)。 (2) 基底の `.basic-data-inline-field` は `min-width: 0`(伸縮する入力欄向け)だが、この欄は文字とチェックだけで伸縮の余地が無く、そのままだと横幅が詰まったときにグリッド列が 0px へ潰れてラベルが消えるため `min-width: max-content` を指定。1920px/1280px の両方でラベル(36px)＋チェック(16px)が表示され追加ボタンと同じ行に収まる(横あふれ 0)ことを実機で確認(src/App.css)

## v1.5.461 (2026-08-01)

- feat: **配布用盤面(共有URL)も外部生表記 外) に対応**(オーナー要望 2026-08-01・v1.5.460 で盤面のみ対応した続き)。共有ドキュメントに `externalStudentIds`(外部生の managedStudentId 一覧)を追加し、共有画面は `isExternalBoardShareStudent` で突き合わせて 通/振/講/増/体 を **外** に、下段チップを **外部生** に置き換える。⚠️ **名簿そのものは共有しない**(必要なのは ID の集合だけ)。未設定/型崩れの旧ドキュメントは空集合＝全員通常表示に倒す(`normalizeExternalStudentIds`・後方互換)。**公開署名(`lastPublishedBoardShareSignatureRef`)にも `externalStudentIds` を含める**: ここを外すと外部生チェックを付け外ししても署名が変わらず publish がスキップされ、配布用盤面だけ旧表記のまま取り残される。また外部生チェックは**盤面を編集しない**ため `handleBoardStateChange` 経由の公開が走らない。専用の追い公開 effect を追加したが、**★クロス教室汚染防止として「教室が切り替わった直後は公開しない」ガードを必ず残す**(切替中は actingClassroomId が先に新教室へ変わり boardState/名簿が旧教室のまま残る窓があり、そこで公開すると旧教室の盤面を新教室のトークンで配布する=2026-06-06 のクロス汚染と同じ形)。直前に公開した教室IDと外部生集合を ref で覚え、**同じ教室のまま集合が変わったときだけ**追い公開する。あわせて `isExternalStudentRow` の引数を `Pick<StudentRow,'isExternal'>` から `StudentRow` へ変更(弱い型になり isExternal 未設定の生徒を渡すと TS2559 で落ちるため)。回帰テスト7件を同コミットで追加(旧ドキュメント/重複・整列/compact 化での欠落/managedStudentId なしは対象外/全区分で 外/学年・科目・分数は維持)。外部生分岐と整列を外す mutation で3件落ちることを確認(src/integrations/firebase/boardShare.ts・src/components/board-share/BoardShareScreen.tsx・src/App.tsx)

## v1.5.460 (2026-08-01)

- feat: 生徒基本データに**外部生チェック**を追加(オーナー要望 2026-08-01)。チェックを付けた生徒はコマ表(盤面)の授業区分表記が、通)/振)/講)/増)/体) をまとめて **外)** になる。新規登録フォームと既存生徒の「編集」の両方から切り替えでき、盤面は名簿の変更を即座に反映する(保存不要の表示解決)。⚠️ **表示だけの置き換えで、`StudentEntry.lessonType` の実データは書き換えない**(オーナー判断 2026-08-01): 振替在庫・講習ストック・コマ数集計・自動割振はすべて従来どおり計上する。ここを「実データの授業区分を外部生用の値へ変える」実装にすると INV-06(在庫整合)まで巻き込むため、**その方向へ寄せてはいけない**。判定は権威関数 `isExternalStudentRow` に一本化し(`row.isExternal` を直読みしない)、盤面側は登録名・表示名のどちらでも引ける `managedStudentByAnyName` 経由の `isExternalStudentName` で解決する(名簿外の体験生・メモは常に通常表示)。`StudentRow.isExternal` は optional=未設定は通常生徒なので既存データの移行は不要。Excel の生徒シートにも「外部生」列を追加(出力は はい/空欄、取り込みは はい/○/1/true などを受ける `parseExternalStudentFlag`)。反映範囲は**盤面のみ**(生徒日程表・講師日程表・盤面共有画面は従来表記のまま=オーナー選択)。回帰テスト6件を同コミットで追加(src/components/basic-data/basicDataModel.ts・BasicDataScreen.tsx・src/components/schedule-board/BoardGrid.tsx・ScheduleBoardScreen.tsx・src/App.css)
- feat: **振替(makeup)にも授業時間(90/60/45分)を持たせた**(オーナー要望 2026-08-01)。従来は通常・増コマ・講習だけが授業時間を保持し、振替は追加時に選べず 90 分固定表示だった。生徒追加メニューに加えて**編集メニューからも変更できる**(追加でだけ選べて後から直せない非対称を作らないため・オーナー選択)。対象区分は `LESSON_TYPES_WITH_MINUTES` と権威関数 `resolveLessonMinutesNoteSuffix` へ集約し、追加/編集の2つの保存経路が同じ関数を通る(片方だけ広げると保存時に分数が落ちる)。体験(trial)は名簿外の一時登録なので従来どおり対象外。回帰テスト4件を同コミットで追加(src/components/schedule-board/mockData.ts・ScheduleBoardScreen.tsx)

## v1.5.459

- fix(INV-06): **手動追加した講習を「休み」にしても未消化講習に戻らず1コマ宙に浮く**問題を修正(オーナー確定 2026-07-31・例外を作らない)。旧挙動は「手動追加講習のため未消化講習には戻していません」で戻さなかったが、日程表では手動追加講習も**実績+1・希望数+1**(`buildSerializedScheduleCountAdjustments`)で釣り合っており、休みにすると実績だけ−1になって希望1・実績0の1コマが残る。判定を権威関数 `shouldReturnLectureStockOnAbsence` に一本化し、**休み側と休み解除側の両方が同じ関数を使う**(片方だけ広げると解除後に在庫が残って誤増する)。★判定に `specialStockSource`(session/manual)を**使わない**=使うと例外が復活する。対象外は講習期間(`specialSessionId`)を持たないコマだけで、**手動追加時も講習期間は必須入力**(「講習を追加するには特別講習を選択してください。」)なので通常は発生しない旧データ向けの保険(未消化講習は講習期間ごとに並ぶため戻し先の行が決まらない。本番2教室の手動追加講習51件はすべて講習期間あり=影響なしを実データで確認)。削除は従来どおり(ストック由来は希望数−1・手動追加は変更なし)。回帰テスト4件を同コミットで追加(ストック由来/手動追加/講習期間なし/通常・振替・増コマは対象外)(src/components/schedule-board/ScheduleBoardScreen.tsx・docs/spec-makeup-stock.md §B-4)
- fix(INV-06): **同じ日に同じ科目の授業が2コマある日、両方を「休み」にしても未消化振替が1コマ分しか立たない**誤減を修正(オーナー指摘 2026-07-31)。未消化 origin の同一性が**日付**単位だったため、8/5 の 数4限 と 数5限 を両方休みにしても残1にしかならず1コマ消えていた。**origin を「日付＋時限」トークン(`YYYY-MM-DD#限`)で識別**するようにした(`buildOriginToken`/`parseOriginToken`)。⚠️ **時限が分からない origin はワイルドカード**として同じ日付の時限つき origin と同一視する: これを別物として数えると「元の授業の休み」と「その振替コマの休み」＝**同じ1コマ**が2件になり誤増する(過大計上しない側に倒す)。抑制・解除・消化・一覧選択も同時に時限単位へ揃えた(片方だけだと穴が空く): 削除は `suppressedMakeupOrigins` に時限を持たせて積み同じ日の別コマを巻き込まない/**時限なしの抑制(旧データ)はその日付を丸ごと落とす後方互換を維持**/`clearMakeupOrigins` は「同じ日付 かつ(時限なし or 同じ時限)」だけ外す/`consumeOriginDates` は完全一致→同日フォールバックの順で突き合わせる(フォールバックが無いと振替元ラベルから時限が取れない旧データの配置で**消化済みが未消化として再出現**する)/未消化振替一覧は同じ日付が2行並びうるため選択キーをトークン化し `resolveSelectedMakeupOrigin` が選んだ時限を配置へ引き継ぐ(旧「日付だけ」の選択も受け付ける)。保存データの移行は不要(時限不明は不明のまま動く)。マトリクスを27件へ拡張(両方休みで残2/同じ1コマを指す origin は残1/時限不明の吸収/時限つき抑制は別コマを巻き込まない/時限なし抑制の後方互換/解除の時限指定/配置選択の引き継ぎ)し、日付単位へ戻す mutation で2件落ちることを確認(src/components/schedule-board/makeupStock.ts・ScheduleBoardScreen.tsx・docs/spec-makeup-stock.md・docs/spec-invariants.md)
- fix(INV-06): **一度「削除」した日を、後からコマを足し直して「休み」にしても未消化振替に入らない**不具合を修正(スクールIE緑が丘校 室長報告 2026-07-31・生徒A 8/5 5限ほか。上の moved-makeup とは**別原因**で、報告の実例はこちらだった)。`suppressedMakeupOrigins`(削除＝未消化振替一覧の×／盤面コマの削除で積まれる)は生徒×科目×**日付**の永続フィルタで解除UIが無い(Issue #39)ため、その日は恒久的にブロックされていた。過去に削除した日を持つ生徒だけ症状が出る＝「同じ休みでも生徒によって違う」の正体。**対処＝順序方式(後にやった操作が勝つ・オーナー確定 2026-07-31)**: 「休み」(`handleMarkStudentAbsent`)と「未消化振替へ戻す＝格納」(`handleStoreStudent`)は `clearMakeupOrigins` でその元コマ日の抑制を**解除**し、削除は従来どおり抑制を積む。これで「削除→足し直し→休み＝入る」「休み→×で消す＝消えたまま」の両方が操作の順番だけで説明できる。**休み解除では抑制を戻さない**(解除は台帳 origin を取り下げるだけ・二重の状態遷移を作らないための意図的な非対称)。⚠️ **算出で一律に無効化する方式(「休みの記録がある日は抑制を無視」)は採らない**: 本番実データで緑が丘13件・日大前4件が復活し、うち10件は元の予定コマが盤面に残ったまま行だけ×で消した＝**意図的な削除**だった(お盆8/11-15の一括削除125件も同種)。順序方式なら過去データは動かず、抑制されたまま残っている分は「休み解除→もう一度休み」で戻せる。**併せて手動追加コマの扱いを確定(§B-3・例外を作らない)**: 手動追加した通常・振替・増コマの休みも未消化振替へ戻す。日程表の実績カウント(`scheduleHtml.ts`)は `manualAdded` を除外せず実績+1するため、戻さないと1コマ消える(**手動追加した振替コマは台帳にも積まれず算出でも除外されて実際に消滅していた**)。`collectAbsentMakeupOrigins` の `manualAdded` 除外を撤廃。消化(配置)側が数えない非対称は据え置き＝在庫の純増はオーナー了承。マトリクスを20件へ拡張(削除→足し直し→休みで入る／`clearMakeupOrigins` 単体／手動追加振替の期待値を反転)し、両変更の mutation で3件落ちることを確認(src/components/schedule-board/ScheduleBoardScreen.tsx・makeupStock.ts・docs/spec-makeup-stock.md §2/§B-3・docs/spec-invariants.md)
- chore(INV-06): 上記修正で**未消化振替がどれだけ増えるか**を配信前に洗い出す読み取り専用レポートを追加(オーナー依頼 2026-07-31「緑が丘校と日大前校で増えるコマを全部出して」)。書き出し済みバックアップ JSON(AppSnapshot)を入力に、盤面画面と同じ計算(`buildMakeupStockEntries`)を**修正前/修正後の2通り**で回し、その差分を生徒・科目ごとの増分＋コマ単位の内訳(休みにした日・限/振替元日/増える・増えない理由)として出す。修正前の再現は「absent かつ makeup の statusSlot から `makeupSourceDate` を落とす」方式: `makeupStock.ts` で absent の statusSlots を読むのは `collectAbsentMakeupOrigins` だけで `countPlannedMakeupsByKey`/`collectMakeupUsageByKey` は absent を必ず除外するため、他の会計を一切動かさずに修正前の残数を再現できる(この前提が崩れる変更をしたらレポート側も見直す)。理由は4分類(今回の修正で戻る/在庫由来で従来から戻っていた/元コマ削除済みで復活しない/同じ元コマの振替が別に配置済みで残数に出ない)。Firestore へは読み書きせずローカルの JSON を読むだけ＝本番データ保護ルールに抵触しない。`node tools/vanished-makeup-report.mjs <JSON> [...] [--csv 出力先]`。回帰テスト5件を同コミットで追加(移動しただけ→増える/在庫由来→増えない/削除済み→増えない/同一元コマ2コマでも+1/振無休・出席・通常欠席は対象外)。`stripAbsentMakeupOrigins` を素通りさせる mutation で2件落ちることを確認(src/components/schedule-board/vanishedMakeupReport.ts・tools/vanished-makeup-report.mjs・tools/vanishedMakeupReportEntry.ts)
- chore: `makeupStock.ts` のコメントに混入していた別言語の文字を修正(和집合→和集合)。挙動に影響なし
- fix(INV-06): **生徒を「休み」にしても未消化振替に入らず1コマ消滅する**不具合を修正(スクールIE緑が丘校 室長報告 2026-07-31・生徒A 8/5 5限ほか)。原因は**通常授業を別日へ移動した振替コマ**が台帳(自動休校日/同時間帯重複/手動調整)に origin を登録しない設計にあった。この種の振替コマは「盤面に置かれていること」＋「消化(plannedMakeups)と使用済み origin の打ち消し合い」で残0を保つ均衡なので、休みにすると盤面から消え、absent は消化に数えない(正)のに戻すべき origin が台帳に無く、未消化振替へ1件も戻らなかった。在庫由来(台帳に origin あり)の振替コマは正しく戻るため、**同じ「休み」でも生徒によって結果が違う**という報告どおりの症状になっていた。修正は `makeupStock.ts` の `collectAbsentMakeupOrigins` で、absent の出欠記録が盤面にある限り**振替元日を origin として算出で復元**する(台帳へ書き戻さない)。**台帳へ materialize しない理由**: (1)在庫由来では二重計上になる (2)休み解除側の同条件ガードと非対称になる (3)**既に壊れて保存済みのデータが復旧しない**。算出方式なら休み解除で自動的に消え、**デプロイ後に教室を開き直すだけで過去分も自動復旧する**(データ修復操作・本番書き込み不要)。statusSlots を持つ週は trimBoardWeeksForMemory が必ず保持するため算出元は失われない。有効 origin の決定は新設の権威関数 `resolveEffectiveMakeupOriginDates`(4発生源の和集合−個別抑制)へ一本化。**兄弟監査で同根の穴をもう1つ是正**: 格納(未消化振替へ戻す・handleStoreStudent)も移動しただけの振替コマを origin なしで盤面から外していた(出欠記録すら残らず算出でも救えない)ため、`resolveStoreMakeupOriginDate`(台帳に origin あれば積まない=二重計上防止／無ければ振替元日で積む=消滅防止)を新設。削除は従来どおり suppressedMakeupOrigins へ退避=振替対象にしない(意図的な非対称)。**先日の v1.5.447/448(休み→休み解除の未消化数量)とは無関係**で、当該ガードは両コミットの前後で不変(講習在庫・休日化のみを触っていた)＝本件は少なくとも当リポジトリ履歴の全期間で潜在していた既存バグ。回帰マトリクス `inv06-makeup-absence-stock.matrix.test.ts` 18件を同コミットで追加(休み×通常/同日移動/在庫由来の振替/移動しただけの振替/手動追加・休み解除の往復・隣接出欠〔振無休/出席/移動〕の誤増なし・格納の origin 判定・個別抑制した元コマを復活させない)。修正を戻すと3件が落ちることを mutation で確認済み。ゴールデンスナップショット(makeupStockSnapshot)は不変(src/components/schedule-board/makeupStock.ts・ScheduleBoardScreen.tsx・docs/spec-invariants.md・docs/spec-makeup-stock.md)

## v1.5.458

- fix: 検証用(サンドボックス)教室の判定を**教室名ベースから教室IDベースへ**変更(オーナー指示 2026-07-28「名前判定じゃ不安」)。テスト教室は `test_classroom_20260507_dai`(管理者 (管理者のメールは伏せる)。workspaces/main/members を読み取り専用で照合)を許可リスト `SANDBOX_CLASSROOM_IDS` に固定し、名前「テスト教室」による判定は廃止。これで(1)教室名を変えても Feature B が効き続け、(2)**別教室を「テスト教室」に改名しても他教室データを読み込めない**(本番教室の改名で穴が空くのを塞ぐ)。ID は Firestore のドキュメントID なので正規化せず完全一致(前方一致・大小差では通さない)。開発用教室の既存判定(名前「開発用教室」/ id の development・dev_ パターン)は staging を含む他環境の検証教室が外れないよう据え置き。クライアント `src/utils/developmentClassroom.ts` とサーバー `functions/src/developmentClassroomIdentity.ts` の**2か所を同内容で更新**。回帰テストを17件へ拡張し、①許可リストを空にすると落ちる ②名前判定を戻すと「名前だけでは通さない」ロックが落ちる、の両方を mutation で確認

## v1.5.457

- feat: 「他教室のバックアップをこの教室に読み込む(Feature B)」を**テスト教室でも使える**ようにした(オーナー確定 2026-07-28・手動テスト手順書をテスト教室で他教室データを使って回すため)。判定は**教室名ベース**(オーナー選択): 「開発用教室」に加え「テスト教室」を含む名前を検証用(サンドボックス)教室とみなす。**クライアントとサーバーの2か所に同じ判定がある**ため両方を更新(`src/utils/developmentClassroom.ts` の `isDevelopmentClassroom` / functions 側は index.ts 内のローカル関数を `functions/src/developmentClassroomIdentity.ts` へ切り出して同規則へ)。**混入防止ガードとセットで有効化**している点が要: この判定は Feature B の解放だけでなく「自教室が発行していない提出トークンは日程表でQRを出さない・コピー時に剥がす・そのトークンへ書き込まない」(v1.5.415/416)にも使われ、片方だけ広げると 2026-07-09 のQR混入事故(開発用教室のテストが日大前校へ書込)が再発する。読み込み元候補はサンドボックス教室を除いた全教室=本番3教室(オーナー確定「全教室をコピー元にする」)。UI文言も「開発用教室へ読み込む」→「この教室へ読み込む」等へ教室中立化。回帰テスト13件を同コミットで追加(テスト教室=true・**本番3教室は必ず false**・「テスト」を含むだけの一般教室名は false・client/server 同規則。修正なしで落ちることを mutation で確認済み)。**functions のデプロイが必要**(main マージで Deploy Cloud Functions が自動発火)
- docs: 上記に伴いチェックリストへ Feature B の確認4項目を追加(読み込み元取得/本番教室の読み込み/読み込み後のQRが自教室発行になること/本番3教室にはパネルが出ないこと)。307→310項目

## v1.5.456

- docs: 人手による全操作テストのチェックリストを v1.5.455 時点へ全面刷新(オーナー依頼 2026-07-27・`docs/runbooks/コマ表アプリ動作チェックリスト（全項目・網羅版）.xlsx` を新規追加)。前回版(2026-06-30・v1.5.355・166項目)は未マージブランチ `claude/test-procedure-docs-tm1y8t` に残ったままで約100版ぶんの新機能・仕様変更が未反映だったため、main 上の正本として作り直した。**307項目/29分類**(新規116・更新21)。実施環境は staging 前提。シート構成=進め方(版合わせ/ハードリロード/本番データ保護/合否基準)・全項目チェック(No./分類/立場/やること/こうなればOK/重要度/前回比/結果〈○×未プルダウン〉/気づいたこと。見出し固定・オートフィルタ・横向き印刷)・分類一覧・確認情報。**旧版から期待結果を訂正した主な項目**: 自動割振の制約事項はハードフィルタ化により「必ず埋まる」→「守れなければ未消化に残す」(v1.5.395)、警告表示はセル黄色背景を廃止し生徒名の赤文字は出席不可コマ配置/講師未選択の机のみ(v1.5.361/362/446)、未保存離脱はブラウザ標準の離脱確認(spec-save-restore §1)、サーバーバックアップは15分毎の経過時間ベース間引き＋静音帯スキップ(v1.5.426/431)。**新規に確認項目化した機能**: 黄色コマ(後から出席可能・v1.5.449)/講師D&Dと席入替モーダル(v1.5.422/436/453/454)/表示週選択の自作カレンダー(v1.5.429)/日程表コマ組みD&Dと机選択モーダル(v1.5.417/419/431)/別タブ日程表の自動同期スピナー/QR提出の起動時モーダル通知(v1.5.452)/提出日時・提出方法・講師版講習集計(v1.5.425)/空フォーマットの単体入力(v1.5.440/441)/講師日程表の印刷密度・給与欄2列(v1.5.443/444)/生徒・講師の削除確認モーダル(v1.5.433)/管理データの在籍表示(v1.5.434)/理社(v1.5.413)/講師選択肢の同コマ重複除外・○×記号(v1.5.359/420)/教室分離・多端末競合・1教室1タブ・講師日程共有URL。INV台帳の保証(INV-01/02/06/07/08/09/11)は実機で確認できる形に落として各分類へ配置。コード変更なし(docs のみ)

## v1.5.455 (2026-07-23)

- fix: 外形監視(uptime-check)が一時的なネットワーク瞬断で誤って赤くなり incident 起票＋失敗メールが出ていた問題を修正。問題があれば最大3回まで再試行し、連続失敗のみ異常扱いにする(誤報抑制)。回帰テストを同コミットで追加(tools/uptime-check.mjs・tools/uptime-check.test.mjs・vitest.config.ts・Issue #50)

## v1.5.454 (2026-07-21)

- style(講師D&D): 席入替の選択モーダルのボタンを上下→左右並び・同色(primary)に変更(左=講師だけ入れ替え / 右=席を入れ替え)。オーナー要望のレイアウト。機能・スコープは不変(teacherDragAndDropMoveは2026-07-09に全教室昇格済み)(src/components/schedule-board/ScheduleBoardScreen.tsx)

## v1.5.453 (2026-07-21)

- feat(INV-01): 講師名D&Dで生徒が絡む机へドロップしたとき、「講師だけ入替 / 生徒ごと席入替」を選ぶモーダルを追加(オーナー要望=席番号と講師生徒のペアを任意に合わせたい)。`computeTeacherMove` に `swapMode`('teacher'=従来 / 'seat'=席まるごと)を追加し、seat は講師ブロック＋生徒コンテンツ(メモ/出欠/lesson)を席番号(desk.id)固定でペアごと交換。生徒がいなければ両者同結果なのでモーダルは出さず即入替。回帰テスト(computeTeacherMove seat 3件+teacherMoveInvolvesStudents+INV-01マトリクス seat swap 3件)を同コミットで追加。開発用教室のみ有効(teacherDragAndDropMove)は不変(src/components/schedule-board/ScheduleBoardScreen.tsx)

## v1.5.452 (2026-07-21)

- feat(QR提出通知/INV-07): PCを閉じている間に届いたQR提出も、次回コマ表を開いた最初にモーダル通知するようにした(オーナー要望)。以前は初回スナップショット(isInitial)では一切通知せず、閉じている間の提出は起動時にモーダルへ出なかった。localStorage は使わずサーバー側で既読管理する。提出ドキュメントに既読記録 `notifiedAt` を追加(表示した提出は `markLectureSubmissionsNotified` で `notifiedAt=submittedAt` を記録し再読込での再通知を防止)。通知対象の選び方を初回/実行中で分けた: (a)起動時は当該教室の submitted 全件から「前回保存 `lastSavedAt` 以降 かつ 未通知」を拾う `selectStartupSubmissionsToNotify`。これは Cloud Functions が QR提出時に classroomSnapshot へ `countSubmitted:true` を先行マージするため、反映差分 `newlyAppliedEntries` だけでは閉PC提出を取りこぼす(regression-reviewer 指摘)ことへの対処。ウォーターマークで過去分の氾濫を、notifiedAt で再通知を、それぞれ防ぐ。(b)実行中は従来どおり `newlyAppliedEntries`(室長の手動登録は楽観更新で除外)。**INV-07**: `notifiedAt` は提出内容(status/submittedAt/unavailableSlots/subjectSlots 等)に触れない既読メタのみ。`reopenedSlots:[]` リセット・recentlyReset ガード・reflectParentOwnedSubmissionFields は無改変。回帰テスト: `selectUnnotifiedSubmissions` 4件・`selectStartupSubmissionsToNotify`(閉PC検出/ウォーターマーク境界/既通知除外/不明時は非通知)・`markLectureSubmissionsNotified`(記録/冪等/他教室ガード)3件・subscribe の notifiedAt 伝搬。(src/App.tsx・src/integrations/firebase/lectureSubmission.ts)

## v1.5.451 (2026-07-19)

- style(QR提出): iOS でも出席不可コマの表を Android と同じく画面全幅にした(オーナー要望)。表(.sub-table-wrap)への逆ズーム(1/zoom)適用条件を isAndroid 限定から「zoom≠1(=iOS/Android 共通)」に一般化(iOS/Android は viewport 520+zoom0.7 が同一のため同じ全幅になる)。見出し/ボタン等の固定px要素は 0.7 のままでボタン類は両OS現状維持。(src/components/submission/SubmissionPage.tsx)
- style(QR提出): 提出後(閲覧専用)の希望コマ数「10コマ / 90分」のテキストを科目ラベルと同じ大きさに(オーナー要望)。コマ数(主)を科目と同一の 40px、分(従)を 30px に拡大(旧 15px/12px)。(sub-subject-readonly-value / sub-readonly-minutes)

## v1.5.450 (2026-07-19)

- fix(INV-07/INV-08): 開発用教室で「管理上は提出済み(countSubmitted=true)なのに提出トークンが pending のまま＝提出用QRを再読込すると再提出(上書き)できる」非対称を修正(恩珂 呼欄で発覚)。生徒/講師の登録=常にロック・登録解除=常にリセットを本番と同一挙動にした(App.tsx の isActingDevelopmentClassroom スキップを撤廃)。教室混入(他教室=本番 doc への誤書込)は markLectureSubmissionDocAsSubmitted / resetLectureSubmissionDoc 側の doc.classroomId ガード(isForeignClassroomSubmissionDoc・actingClassroomId を貫通)で担保=App層の入力タグより権威的な doc.classroomId で守る。本番教室は doc.classroomId が常に一致するため挙動不変。反映(doc→ローカル)は従来どおり reflectParentOwnedSubmissionFields の union のみで希望科目数/配置/出席不可は不変。(App.tsx/lectureSubmission.ts・回帰テスト7件 lectureSubmission.test.ts)
- feat: 提出用QRの割り振られたコマ表記を「種別+科目」にした(例: 講習の数学→講数・通常の英語→通英・振替の国語→振国)。提出後の再読込(閲覧専用)画面でも科目まで分かる。生徒の occupiedSlots のみ対象(講師は1コマに生徒2人で科目が一意でないため種別ラベル維持)。純関数 buildOccupiedSlotLabel に切り出し。出席不可コマ/黄色コマ(後から出席可能)/希望提出内容の提出後表示は v1.5.449 で実装済み。(App.tsx/occupiedSlotLabel.ts・テスト occupiedSlotLabel.test.ts 8件)

## v1.5.449 (2026-07-18)

- fix: 黄色コマが講師の登録解除で剥がれる回帰を修正(staging実機確認で発覚)。別タブ日程表のローカル明示再構築4関数(updateUnavailableSlotsLocally/updateStudentCountLocally/updateTeacherUnavailableSlotsLocally/updateTeacherCountLocally)が reopenedSlots を落としていた(v1.5.318型の保全漏れ)。4関数すべてで保全＋回帰テスト追加(scheduleHtml.ts/scheduleHtml.test.ts)
- feat: 不可コマの「後から出席可能に変更」(黄色コマ)を追加(講師K要望 2026-07-18・LINE 合意)。室長が不可コマへ生徒を配置/移動/入替/手動追加/日程表D&Dしたとき確認ダイアログ承認で黄色化(reopenedSlots・提出 unavailableSlots は不変=INV-07)、講師は講師日程表の不可セルクリック→確認で黄色化。黄色コマは完全に可能コマ扱い(赤警告消去・自動割振/自動配置の候補化・○×記号は○)。登録解除でも黄色は保持、QR新規再提出でリセット、戻す操作なし(ラチェット)。日程表(画面/印刷 #f9e79f)・保護者/講師QR画面(黄色+注記)に表示。既存の不可コマ上の配置は自動変換しない(新規操作のみ)。QRドキュメントは配布情報として保持し Functions GET/POST 対応(要 functions デプロイ)。(specialSessionModel/App/ScheduleBoardScreen/scheduleHtml/scheduleViewData/scheduleViewMove/lectureStock/lectureSubmission/SubmissionPage/SpecialSessionScreen/functions・回帰テスト20件)

## v1.5.448 (2026-07-18)

- fix(INV-06 #49): 「その日を休日に設定」で出欠済み(statusSlots)の講習・振替を出欠種別を見ず無条件に在庫へ+1し二重計上/誤返却していた不具合を修正。休日化の在庫戻しを status 認識にした(reconcileHolidayDeskStockReturns へ純関数化)：欠席(absent=mark時に既に戻し済み)・移動(moved=消化は移動先が保持)は触らず二重計上を防止、出席(attended)・振替なし欠席(absent-no-makeup=mark時に在庫未処理で消化-1のまま)は在庫へ戻して過少計上(孤児化)を防止。未出欠の配置(studentSlots)は従来どおり戻す。回帰マトリクス inv06-holiday-stock-reconciliation.matrix.test.ts(16件・全statusを両方向で固定＋振替origin/dateKey/併存/改名の端ケース)
- fix(INV-06): 講習の在庫キーを managedStudentId 最優先へ統一(resolveLectureStockStudentKey)。配置後に基本データで生徒を改名すると名前逆引きが外れ配置(-1)と戻し(+1)のキーがズレて残数が壊れる問題を解消(欠席/欠席解除/格納/削除/休日化/テンプレ上書きの講習キー6+1経路)。makeup側resolveBoardStudentStockIdは既にmanagedStudentId優先で無改変

## v1.5.447 (2026-07-17)

- fix(INV-06): 講習の欠席解除で消化記録が消え未消化講習が二重計上される不具合を修正(緑が丘 生徒A 夏期講習 数4回で実発生)。欠席解除(handleClearStudentStatus)の session講習相殺が負値デルタ台帳に removeLectureStockCount(0以下でキー削除)を誤用し、盤面配置済みでも未消化に再出現していた。生徒を盤面へ再配置し直す操作なので appendLectureStockCount(-1) で1回積み直す reconsumeSessionLectureStock を新設して解消(回帰マトリクス inv06-lecture-stock-reconciliation.matrix.test.ts 4件)。テンプレ上書き(handleSaveRegularLessonTemplate 分岐C)は均衡復元で意味が異なるため統一せず、誤統一防止のガードコメントを付与(freeze境界の過少/過剰は Issue #48 で別途分析)
- docs(INV-06): 保証台帳 docs/spec-invariants.md に本違反(lecture-stock-clear-status-wipe)を転記し、新設マトリクス inv06-lecture-stock-reconciliation.matrix.test.ts を台帳へ反映(担保状況に Issue #48 を追記)

## v1.5.446 (2026-07-17)

- style: 盤面の生徒名赤文字の条件に「講師未選択の机に配置」を追加(オーナー指示 2026-07-17・出席不可コマ配置は従来どおり・他警告は黄背景+ツールチップのまま。shouldHighlightStudentName に missingTeacherWarning を追加 / BoardGrid.tsx・回帰テスト更新。関連: 43d9e06 の2026-07-02限定)

## v1.5.445 (2026-07-14)

- refactor: 対話用日程表の React ビュー(ドック⇄ポップアウト)を撤去。既に別タブ(生成HTML)方式へ回帰済みで本番では `scheduleReactViewEnabled=false`・staging スコープにより無効だったため、将来再検討用に温存していた React 経路一式を削除した(オーナー指示・本番挙動は不変)。削除: `src/components/schedule-view/` の ScheduleView.tsx / ScheduleViewPanel.tsx / ScheduleSheet.tsx / PopoutWindow.tsx / scheduleViewPrint.ts(+test)/ scheduleView.css、および ScheduleBoardScreen.tsx 内の React 専用 state・payload useMemo(buildStudentPayload/buildTeacherPayload 経路)・range/note/印刷委譲ハンドラ・描画・`scheduleReactViewEnabled` 分岐、featureRollout の `scheduleInteractiveReactView` エントリ。**維持(別タブ経路と共有・本番稼働中)**: `scheduleViewData.ts`(生成HTMLの表示算出正本)、`scheduleViewMove.ts`(+test・buildDeskPickerDesks は生成HTMLが使用)、`executeScheduleViewMove` 一式(別タブコマ組み studentScheduleDndMove の D&D 移動で再利用・line 8322 の request 処理)。約3,200行削減。回帰ゲート: tsc -b / eslint(0 error)/ vitest 768件全通過 / vite build 成功。別タブの生徒・講師日程表(表示/コマ組みD&D/自動同期)は既存テスト(scheduleViewData/scheduleViewMove/ScheduleBoardScreen/INVマトリクス)で保護され不変。

## v1.5.444 (2026-07-14)

- style: 講師日程表のコマ(縦書きカード)を高密度化し A3 への飛び出しをさらに減らす(src/utils/scheduleHtml.ts・オーナー要望の続き)。4点: (1) 生徒1人(is-single)の名前/メタ文字サイズを2人(is-pair)と統一(画面・印刷の全密度段で is-single を is-pair 規則へ同居。1人だけ大きくして余白を取らない)。 (2) 名前まわりの上下余白と名前↔メタ(科目/種別/状態)の空きを詰める(teacher-lesson-person の gap/padding を 0、講師カードのコマ余白も 0)。 (3) メタは科目・種別(通/振/講)・状態(出/休/振無休)を空白なしで連結(例「数60通出」)。 (4) 出席の状態ラベルはセルでは1文字「出」に(tooltip の verbose は「出席」を維持)。加えて講師シート限定で日付/曜日ヘッダの上下余白を詰める([data-role="teacher-sheet"] 限定で生徒日程表へは波及なし)。すべて講師セル/講師シート限定で生徒日程表は無改変。回帰テスト2件追加(getCompactStatusLabel の '出'/メタ空白なし連結/is-single 同居/gap0)。ブラウザ実測: 8限×5日の重い講師で変更前 A4 縦オーバー130px→A3化だったのが、変更後オーバー0px→A4 に収まる(A3化せず)ことを確認。

## v1.5.443 (2026-07-14)

- style: 講師日程表を A4 横1枚に収めやすくレイアウト調整(src/utils/scheduleHtml.ts)。オーナー要望・印刷最適化。3点: (1) 休み生徒の席に別生徒が重なってコマ人数が通常の2席を超えたとき、溢れた休み生徒をセルから間引く新純関数 selectVisibleTeacherCellStatuses を追加(実配置生徒が居るコマのみ・出席実績は席占有としてカウント・溢れた分だけ非表示。単なる休み=実生徒1+休み1=2人は従来どおり表示。tooltip は全員保持)。 (2) 講師日程表の下段から振替授業欄を削除(週グリッド内の振替コマ自体は不変)。 (3) 空いた横幅を給与計算欄へ回し、レッスン行を常に左右2列(.salary-columns)へ振り分け+2列時は数値列/単価入力を細くしフォント1px詰めでラベル切れ防止。縦スクロール枠(salary-scroll)を廃止し縦伸びを解消(A3自動切替はシート本体はみ出しの安全網のみ残す)。合計計算は .salary-section 全体集計のまま不変。回帰テスト7ケース追加(scheduleHtml.test.ts・renderSalarySection を実体呼び出しして単一section内に全入力＋合計が収まることも実行時に固定)。ブラウザ実測で A4横に収まり(A3化せず縦はみ出し0)・ラベル無切れ・合計計算(A60小計＋事務給→合計)OKを確認。表示層のみの変更で講師帰属(INV-01)・回数表示(INV-05)・振替在庫(INV-06)の保証本体は不変(regression-reviewer 監査済・マージ可)。React版日程表経路(scheduleReactViewEnabled=false で棚上げ中)は未追従＝将来再有効化時の経路乖離に注意

## v1.5.442 (2026-07-12)

- refactor: 教室コピー時の「提出トークン消し」が2か所に別実装だったのを一本化(レビュー報告の指摘)。剥がすフィールド(submissionToken / submissionTokenClassroomId)の定義を developmentClassroom の唯一の権威関数 stripSubmissionToken / stripSubmissionTokensFromInputs に集約し、buildDevelopmentClassroomCopyPayload のインライン分割代入を廃してこれへ委譲。stripForeignSubmissionToken も同関数へ委譲(条件判定のみ担当)。挙動は不変(無条件で全トークンを剥がす)・書き込み経路や他教室には一切影響なし。回帰テスト追加(src/App.tsx・src/utils/developmentClassroom.ts)

## v1.5.441 (2026-07-12)

- fix: 空フォーマットの連絡事項/オプション欄をクリックしても入力モードに入れなかった不具合を修正(INV-04)。body.all-view .sheet の pointer-events:none(一覧は非操作)を空フォーマット欄が継承していたため。data-empty-format-field 欄だけ pointer-events:auto へ再有効化する上書きをポップアップに注入。実ブラウザで elementFromPoint がフィールドに当たること・クリックで focus/入力できることを確認。回帰テスト追加(v1.5.440 で入った同機能の欠落)(src/utils/scheduleHtml.ts)

## v1.5.440 (2026-07-11)

- feat: 講習集計結果(生徒版)に「オプション」列と「オプション有 N人」集計を追加(開発用教室=optionFieldEnabled 限定)。各生徒の学年別オプションのうちチェック済み項目のラベルを表示する。純関数 formatLectureOptionCell を追加し回帰テストで固定。非開発用教室では列・集計とも従来とバイト等価(src/utils/scheduleHtml.ts)
- style: 集団授業 出席者一覧の印刷HTMLを内容幅で左詰めに変更(table幅100%→auto・roster-col伸長廃止)。無駄に横長だったのを解消。最右に手書きチェック用の空「チェック欄」列を追加(空行colspan 3→4)(src/components/schedule-board/groupAttendanceHtml.ts)
- feat: 空フォーマット単体で共通連絡事項(学年別)・個別連絡事項・オプションを入力/保持できるように変更(オーナー確認済み・INV-04)。実データ(scheduleNotes)から切り離した空フォーマット専用ストレージ(sharedGlobalStoragePrefix + 'empty-format:')へ保存する data-empty-format-field 方式に切替。開いても自動印刷せず「編集してから印刷」(印刷ボタン+入力保持スクリプト buildEmptyFormatEditorScript を注入)。通常の生徒日程表の保存経路(data-note-key/memo-input)は不変。埋め込みスクリプトの構文妥当性は new Function パーステストで固定(src/utils/scheduleHtml.ts)
- chore: 空フォーマットのロゴ欄・校舎名/TELは従来どおり生徒日程表と共通の共有ストレージから流し込み(applyEmptyFormatBranding)を維持(既実装の確認)

## v1.5.439 (2026-07-11)

- fix: 講師の講習登録解除で提出が復活しうる回帰を修正(INV-07)。schedule-teacher-count-save の解除経路が recentlyReset ガードへ add せず bare reset していたため、解除直後の古い submitted 購読で countSubmitted と盤面自動配置が復活していた(生徒版 v1.5.392 の講師版・INV駆動レビュー2026-07-11で確認)。生徒/講師の解除を guardAndResetLectureSubmissionDoc へ集約し非対称を構造的に解消(src/integrations/firebase/lectureSubmission.ts・src/App.tsx)
- test: INV-07回帰防止テストを追加(登録解除は reset 前に必ずトークンをガードする。ガードを外すと落ちるmutation確認済み・src/integrations/firebase/recentlyResetGuard.test.ts)

## v1.5.438 (2026-07-11)

- docs: INV-02「非manual講師の既知乖離」を仕様確定で決着(コード無変更・INV-02)。実地調査でユーザーの講師配置は全経路manual扱い=自動処理で不可侵と判明し「手動配置が消える」は前提誤り。非manual=テンプレ足場講師のテンプレ追従を確定仕様として台帳へ記載、テスト2074に関する誤記(非manualクリアをロック中→実際はmanual生存方向のみ)も訂正(docs/spec-invariants.md)
- test: inv02マトリクスのit.todoを講師帰属境界の仕様ロック4件へ置換(テンプレ足場の追従クリア/再付与・manual配置不可侵・QR自動割当不可侵。24+todo1→28テスト・INV-02)
- chore: 残課題「出勤不可テンプレ講師の赤置き直し」をIssue #47として分離起票(実装前に懸案+妥協案の擦り合わせ要)

## v1.5.437 (2026-07-11)

- docs: 横断保証(INV)台帳を制度化(docs/spec-invariants.md 新設・11件=強制7+準観察4・オーナー承認済み文言/例外/違反履歴/担保状況。spec-index.md に独立セクション追記)
- feat: INV改定ガードをCIへ追加(.github/workflows/ci-tests.yml の inv-guard ジョブ。*.matrix.test.ts を触る差分は spec-invariants.md の改定を伴わないと落ちる=assert薄化防止)
- test: INV-01 講師帰属一意の操作マトリクステスト新設(inv01-teacher-attribution.matrix.test.ts・14件。配置/移動/講師swap/削除/生徒swap × 直後/再マージ/serialize往復。INV-01)
- test: INV-02 手動編集永続の操作マトリクステスト新設(inv02-manual-edit-persistence.matrix.test.ts・24件+todo1。6手動編集 × 再マージ/自動割当/詰め直し/リロード。非manual講師×再マージはオーナー裁定「テンプレ反映日適用時のみテンプレが正」と現実装が乖離のため it.todo で可視化・修正は別タスク。INV-02)
- chore: 保守体制へINV制度を組込(CLAUDE.md にINVアンカー節、dev-fix にUX系バグの完了定義4点、regression-reviewer をINV監査ゲートへ昇格、spec-curator を台帳管理者化)

## v1.5.436 (2026-07-11)

- fix: 講師のD&D入れ替え(swap)後に、講師日程表で同じ生徒が旧講師・新講師の両ページに二重表示される不具合を修正。テンプレ配置由来で teacherAssignmentTeacherId を持たない講師どうしを入れ替えると、着地した机が id を欠いたまま残り、書き出し(scheduleHtml serializeCells)が生徒の基本データ担当講師(=旧講師)の regularTeacherIds を採用して二重表示していた。swap では生徒が動かず v1.5.388 の同日移動ガードが発火しないための穴。computeTeacherMove が着地講師名から id を解決して teacherAssignmentTeacherId を補完(盤面の resolveTeacherIdForDesk と同じ照合規則)。既に id を持つ机は上書きせず、マスタ照合不可の旧表示名は補完しないため 5395a05 の regularTeacherIds フォールバックは不変。開発用教室のみ先行機能で未本番(src/components/schedule-board/ScheduleBoardScreen.tsx・回帰テスト2件追加=修正前に落ちる)

## v1.5.435 (2026-07-11)

- fix: 消した講師が更新後に赤く盤面へ戻る不具合を修正。講師削除の tombstone(source='deleted')を repackTeacherOnlyDesks が「講師名が空の机」として巻き込みクリアしていたため、テンプレ再マージで削除講師が復活していた。repack が tombstone を消さないようにし、手動編集(削除/手動配置)を再マージより優先して永続化(src/components/schedule-board/ScheduleBoardScreen.tsx・回帰テスト5件追加)
- fix: 上記の続き。講習の講師自動割当 autoAssignTeacherToSpecialSession も削除 tombstone(teacher='')を「空き机」とみなして上書きし(source='deleted'→'schedule-registration')削除記録を壊していた。この経路は起動毎に reconcileSubmittedTeacherPlacements から自動で走るため、repack だけ直しても更新で削除講師が復活していた。空き机カウント/配置先選択から tombstone を除外(mergeManagedWeek の !manualTeacher ガードと同様)。回帰テスト1件追加(修正前に落ちる。多エージェント検証で発覚)

## v1.5.434

- feat: 管理データ画面の在籍表示を入塾日不問へ変更(オーナー指示)。入塾日が未来でも在籍として名簿に出し、退塾日は当日在籍・翌日以降を非在籍に。高3卒業は卒業日(翌3/31)を退塾日として自動補完して非在籍表示。盤面/請求/日程表の共有判定(isActiveOnDate/resolveScheduledStatus)は従来どおり入塾日前・卒業で非在籍のまま(この画面限定)。新設 resolveManagedRosterStatus/resolveEffectiveManagedWithdrawDate/resolveManagedStudentGradeLabel/compareManagedStudentsByGradeThenName(src/components/basic-data/basicDataModel.ts・BasicDataScreen.tsx)＋回帰テスト7件(管理挙動・共有isActiveOnDateロック含む)・spec-basic-data.md 更新

## v1.5.433 (2026-07-10)

- feat: 基本データの生徒/講師削除に確認モーダルを追加(window.confirm 廃止)。不可逆である旨・データを残すなら退塾日で非表示にできる案内・未消化の講習/振替が残る生徒への警告・本番はログインアカウントのパスワード再認証を要求(src/components/basic-data/BasicDataScreen.tsx・deleteGuard.ts)。兄弟の生徒 2 名(講習提出済み)の誤削除で講習一覧に生ID表示された事象の再発防止。
- feat: 盤面(ScheduleBoardScreen)が未消化の講習/振替残数を生徒ID単位で親へ通知し、削除警告に利用(onDeletionStockSummaryChange・App.tsx)。
- test: 削除ガードの純ロジックに回帰テストを追加(deleteGuard.test.ts・講習のみ/両方/なし/講師除外/名前フォールバック)。

## v1.5.432 (2026-07-10)

- docs(保守体制にオーナー要望3点を明文化・オーナー指示 2026-07-10): ①**隔離開発環境(staging)と本番の版を常に一致** — どちらでも動作確認するため。常時CI自動追従はせず「staging で新機能の実装・検証を始める直前に最新 main を Deploy to Staging で反映し両 version.json を揃える」オンデマンド同期を採用(CLAUDE.md staging 項・staging-environment スキルに手順追加・safe-release 手順3/チェックリストに版一致項目追加)。②**モデルのコスト使い分けを再確認** — 複雑作業・構想・原因特定・仕様策定・レビュー=高コスト上位モデル/確立した単純作業=安い下位モデル。主セッションの Agent 起動・Workflow の agent() の model 選択にも適用する旨を「モデル割当方針」冒頭に大原則として明記。③**ユーザビリティ影響の機能要望は実装前に懸案+妥協案を提示して合意** — 標準フロー step2 と spec-curator エージェント(手順5・アウトプット形式)に妥協案ゲートを追加。合意前に dev-fix へ渡さない(CLAUDE.md・.claude/skills/{safe-release,staging-environment}・.claude/agents/spec-curator.md)

## v1.5.431 (2026-07-10)

- fix(サーバーバックアップの Google Drive 自動同期がCIデプロイで無効化される事故の恒久対策): `functions/.env`(Google Drive OAuth 一式)は .gitignore 済みで CI のチェックアウトに含まれないのに、本番 `deploy-functions.yml` には staging のような env 書き込みステップが無かったため、CI経由で functions をデプロイするたびに `GOOGLE_DRIVE_BACKUP_FOLDER_ID` 等が空になり `isGoogleDriveBackupConfigured()` が false となって Drive 同期が黙って停止していた(2026-07-10 のバックアップ再設計で初めてCI経由デプロイして顕在化)。deploy-functions.yml に「Write functions env for production」ステップを追加し、GitHub シークレット `PROD_FUNCTIONS_ENV`(ローカル functions/.env と同内容)を `functions/.env.komahyouapp-prod` へ書き出して runtime env に焼き込むようにした。**シークレット `PROD_FUNCTIONS_ENV` の登録が必要**(.github/workflows/deploy-functions.yml)
- feat(自動バックアップ: 早朝の静音時間帯をスキップして取得回数を抑制・オーナー確定 2026-07-10): 15分毎バックアップのうち JST 3:15〜8:45(ユーザーが操作しない早朝)は生成をスキップし、9:00 から通常の15分刻みへ復帰する。ただし 72時間〜7日帯の日次保持アンカーである **AM3:00 の1本だけは静音帯でも取得**する(取らないと3〜7日前の日次バックアップが存在しなくなるため)。純関数 `isWorkspaceAutoBackupSkippedAt` をスケジュール関数側で判定(手動「今すぐバックアップ」は対象外)。回帰テスト7件を同コミットで追加(functions/src/workspaceBackupSchedule.ts(+test)・functions/src/index.ts・src/components/developer-admin/DeveloperAdminScreen.tsx)
- fix(生徒日程表コマ組みの机選択モーダル: ブラウザ拡大時に画面からはみ出す): コマ組み(別タブD&D)で移動先を選ぶ「机選択モーダル」を、日程表をブラウザ拡大していても画面いっぱいに収まるよう修正。原因は2点 — (1) `.desk-picker-modal` の `transform-origin` が `center top` で、机数が多く縦長になると flex 中央寄せでボックス上端が画面外に出た状態から上基点で縮むため上端が切れていた → `center center` に変更し中央基点で確実に画面内へ収める。(2) 縮小率計算が高さのみで幅を見ておらず、ブラウザ拡大で viewport の CSS px が縮むと固定px寸法の盤面が横にもはみ出していた → `computeDeskPickerFitScale` を高さ・幅の両方で判定し厳しい方の縮小率を採用(埋め込みJSミラーも同式に更新)。回帰テスト5件を同コミットで追加(src/utils/scheduleHtml.ts(+test))

## v1.5.429 (2026-07-10)

- feat(表示週選択を自作カレンダーへ差し替え: 月送りでは週を変えず日付タップでのみ確定・オーナー確定 2026-07-10): 盤面ツールバー「表示週を選択」のネイティブ日付ピッカー(`<input type="date">`)を廃止し、アプリ自作のカレンダーポップオーバーに差し替え。ネイティブは「月送り」と「日選択」をどちらも同じ change で通知し端末によっては blur も来ないため、月を送っただけで表示週が変わる/選んでも変わらない、をコード側で確実に分離できなかった(v1.5.427/428 の試行錯誤)。自作カレンダーは **‹ › の月送りは表示月(state)だけを変え週は一切変えず、日付ボタンのタップで初めて `onJumpToDate` を呼んで確定** する挙動を全端末で決定的に再現。今日/選択中の週/前後月をハイライト、外側クリック・Escape・「閉じる」で週を変えずに閉じる、「今日」ボタンで今日の週へ。表示計算(月曜始まり6週×7日の行列生成・月送り・週内判定・今日)は純関数 `weekJumpCalendar.ts` に切り出し回帰テスト9件を同コミットで追加。旧 `weekJumpPicker.ts`(＋test)は役目を終えたため削除(src/components/schedule-board/weekJumpCalendar.ts(+test)・src/components/schedule-board/BoardToolbar.tsx・src/App.css)

## v1.5.428 (2026-07-10)

- fix(表示週選択カレンダー: 日付を選んで確定した時に確実に切り替える・v1.5.427の追随修正・オーナー報告 2026-07-10): v1.5.427 で「blur / Enter で確定」にした結果、デスクトップ等のカレンダーは**日付をクリックしてもフォーカスが外れず(=blur が来ず)、選んでも表示週が切り替わらない**回帰が出た。プラットフォーム差(タブレットのホイール/カレンダーは操作途中に change 連発、デスクトップのカレンダークリックは blur なし)を吸収するため、確定トリガーを「**最後の change から約320msの静止＝日付を選び終えた**」とみなす方式へ変更。blur / Enter が来れば即確定(待ち時間ゼロ)、Escape は取り消し、アンマウント時はタイマー解除。純関数 `createWeekJumpPicker`(stage/commit/reset)はそのまま流用し、確定タイミングのみ component 側(`weekJumpCommitTimerRef`)で制御(src/components/schedule-board/BoardToolbar.tsx)

## v1.5.427 (2026-07-10)

- fix(盤面の表示週選択カレンダー: 日付を確定するまで表示週を変えない・オーナー依頼 2026-07-10): 「表示週を選択」のネイティブ日付ピッカー(`<input type="date">`)は、タブレット等でホイール/カレンダー操作中に `change` を発火させるため、以前は確定前に表示週が勝手に切り替わっていた。`change` では週を変えず「保留(stage)」のみ行い、ピッカーを閉じて確定した時(blur / Enter)に最後の値へジャンプする方式へ変更(Escape はキャンセルで保留破棄)。確定制御を純関数 `createWeekJumpPicker`(stage/commit/reset)に切り出し、controlled(`value`)だと保留中に値が戻ってしまうため uncontrolled(`defaultValue`＋`key={weekStartDate}`)にして週変更時のみ再同期。回帰防止テスト: stage だけでは commit まで値を返さない/commit は最後の値を一度だけ返す(多重ジャンプ防止)/空値・reset は null、を新規追加(src/components/schedule-board/weekJumpPicker.ts(+test)・src/components/schedule-board/BoardToolbar.tsx)

## v1.5.426 (2026-07-10)

- refactor(ワークスペース自動バックアップの間引き方式へ再設計・オーナー確定 2026-07-10): 生成スケジュールを15分毎(`*/15 * * * *`)の1本に一本化し、毎時生成(`createWorkspaceServerHourlyBackups`)・日次生成(`createWorkspaceServerAutoBackups`)の**Cloud Functionsを本番から削除**。保持はプルーン時の経過時間ベースの間引きで実現(新関数 `shouldKeepWorkspaceAutoBackup`: age<24h=全保持/24-72h=JST分00のみ/72h-7日=JST時03分00のみ/7日以上=削除)。Google Driveミラーも「15分毎はスキップ」を撤回し毎回アップロード、プルーンも同じ間引きルールへ統一(`shouldKeepGoogleDriveBackupFile`)。フロントのストレージ使用量見積り(`src/App.tsx`)も新方式の概算本数(96+48+4=148本)に合わせて修正し、旧実装が保持短縮(14日→7日、72h→48h)の反映漏れで古い数値のまま放置されていたバグも併せて修正。回帰防止テスト: `shouldKeepWorkspaceAutoBackup` の境界値(24h/72h/7日ちょうど・JSTオフセット跨ぎ含む)を新規追加(functions/src/workspaceBackupSchedule.ts(+test)・functions/src/index.ts・src/App.tsx・src/components/developer-admin/DeveloperAdminScreen.tsx)

## v1.5.425 (2026-07-09)

- feat(講習集計結果に提出日時・提出方法を表示＋講師日程にも集計結果ボタン・オーナー依頼 2026-07-09): 生徒の「講習集計結果」に「提出日時」(QR提出/室長登録の日時・JST `M/D HH:MM`)と「提出方法」(`QR提出`/`室長登録`・不明は `—`)の2列を追加。方法は最後の操作で決まる(保護者/講師のQR提出=`qr`、室長が日程表の登録操作で確定=`manual`)。搬送は4経路を揃える: (1)QR提出のFunctions側スナップショット統合(`lectureSubmissionApi`)に `submittedAt`/`submissionMethod:'qr'` を追加、(2)購読反映(`subscribeLectureSubmissions`/`SubmissionChangeEntry` に `submittedAt` を追加し `App.tsx` の新規反映で `qr` を付与)、(3)室長の代行登録(`schedule-student-count-save`/`schedule-teacher-count-save` で `manual`＋操作時刻、登録解除でクリア)、(4)payload serialize(`SerializedStudent/TeacherSpecialSessionInput` へ追加=欠落すると popup で全て `—` に化ける v1.5.400 と同型の非対称を回避)。**講師日程にも「講習集計結果」ボタンを新設**(`buildTeacherLectureSummaryHtml`)。講師版は希望科目列を出さない(No./講師名/登録状況/提出日時/提出方法の5列)。既存データ(未搬送)は `—` 表示・遡及バックフィルなし(本番書き込みを伴うため)。回帰テスト: `formatSubmissionDateTime`(JST・日付境界・不正)/`resolveSubmissionMethodLabel`(qr/manual/未登録/不明)/payload serialize(生徒・講師)/講師ボタン・列構成 を同コミットで追加(src/utils/scheduleHtml.ts(+test)・functions/src/index.ts・src/App.tsx・src/integrations/firebase/lectureSubmission.ts・src/components/special-data/specialSessionModel.ts・src/App.test.ts)

## v1.5.423 (2026-07-09)

- feat(講師D&Dを全教室へ展開・オーナー確定 2026-07-09): 講師の同コマ内D&D移動/入れ替え(`teacherDragAndDropMove`)の scope を `development-only` から `all-classrooms` へ昇格。開発用教室での実機検証OK。テスト更新: 全教室で有効(src/utils/featureRollout.ts(+test))
- style(掴み中のカーソルを grabbing に): 長押しD&D中(生徒/講師とも)、盤面全体のマウスカーソルを「掴んでいる手(grabbing)」にして掴んでいる最中であることを明示する。従来は生徒セル(`.sa-student`)だけに付いており講師ドラッグ時は既定カーソルのままだった。`.slot-adjust-grid-dragging` 配下全体へ `cursor: grabbing` を適用(src/App.css)

## v1.5.422 (2026-07-09)

- feat(盤面で講師を生徒のようにD&Dで移動/入れ替え・同一コマ限定・開発用教室先行): 講師名を長押し(約250ms)して掴み、同じコマ内の別の机へドラッグ&ドロップで移動できる。移動先が空き講師なら単純移動、講師がいれば2机の講師だけを入れ替える(生徒=lesson は動かさない)。別コマの講師セルへ離しても無効(同一コマ限定)。実移動は純関数 `computeTeacherMove`(机の「講師ブロック」6フィールドだけを入れ替え・lesson の無い机に残った講師は managed 再マージで消えないよう manualTeacher=true に固定=v1.5.349 の emptiedSourceDesk ガードと同型)に集約。UIは生徒D&D(`studentDragAndDropMove`)と同じ操作感で、独立した `teacherDragMoveRef`/`draggingTeacherLabel`/`suppressNextTeacherClickRef` を使い生徒ドラッグ状態と干渉させない。新フラグ `teacherDragAndDropMove` は scope=`development-only`(本番3教室は無効のまま・検証後に昇格予定)。回帰テスト: `computeTeacherMove` 5件＋フラグの development-only 1件を同コミットで追加(src/utils/featureRollout.ts(+test)・src/components/schedule-board/ScheduleBoardScreen.tsx(+test)・src/components/schedule-board/BoardGrid.tsx)

## v1.5.421 (2026-07-09)

- fix: 講師が盤面から削除操作なしに勝手に消える不具合を修正(緑が丘 8/4 講習で講師A/講師B等)。原因は `teacherAutoAssignRequest`(講師の自動配置/登録解除の一過性コマンド)が App 永続 state に載ったまま消費されず、盤面 key 再マウントで重複ガード(processedRef)が消えるたびに古い unassign(登録解除)が再発火して講師を再削除していた。Issue #46(studentScheduleRequest)と同型で、同じ規律=処理後に App 側 state を消費(null)＋判定を純関数化(`shouldProcessTeacherAutoAssignRequest`/`consumeTeacherAutoAssignRequest`)で修正。再マウント再発火の回帰テスト8件追加(src/App.tsx・src/components/schedule-board/ScheduleBoardScreen.tsx)

## v1.5.420 (2026-07-09)

- feat(講師選択セレクターに講習の出席可否記号・オーナー要望 2026-07-09・全教室): 盤面の講師選択セレクター(`<select>`)で、そのコマの日が講習期間内かつ講師が出席不可コマを提出済み(`countSubmitted`)のとき、講師名の横に **○=出席可能 / ×=出席不可** を付ける。未提出(teacherInputs 無し/`countSubmitted=false`)や講習期間外は記号なし。純関数 `resolveTeacherLectureSlotMark`(specialSessions から日付でセッションを引き、`teacherInputs[id].unavailableSlots` の有無で判定)を新設しユニットテスト4件を同コミットで追加。`value` は従来どおり `teacher.name` のままで保存/確定ロジックは不変(src/components/schedule-board/ScheduleBoardScreen.tsx(+test))

## v1.5.419 (2026-07-09)

- feat(日程表コマ組みを全教室へ公開): 生徒日程表(別タブ)のコマ組みD&D(`studentScheduleDndMove`)と、その移動結果の即反映に必要な自動同期＋スピナー(`schedulePopupAutoSync`)の scope を `staging-environment` から `all-classrooms` へ昇格(オーナー確定 2026-07-09)。staging→本番の開発用教室で段階検証済み。2026-06-05 のポップアップ再生成メモリ障害はデバウンス+fingerprintスキップ+表示範囲限定で緩和済み。テスト更新: 両フラグが全教室で有効(src/utils/featureRollout.ts(+test))

- feat(自動バックアップ3階層化・オーナー確定 2026-07-09): ワークスペース自動バックアップを hourly(72h保持)+daily(14日保持) の2階層から、**15分毎(新規・保持24時間)+毎時(保持48時間に短縮)+日次(保持7日に短縮)** の3階層へ変更。純ロジック(日時キー生成・Storageパス・displayLabel・保持判定)を `functions/src/workspaceBackupSchedule.ts` へ抽出しユニットテスト化(`functions/src/workspaceBackupSchedule.test.ts`・13件)。15分tierはStorage+Firestore summaryのみでGoogle Driveミラーはスキップ(APIクォータ回避・保持定数は既存のDriveプルーンが自動追従)。ダウンロード解決経路(storagePath由来)は無変更。フロント型 `backupKind` を `'daily'|'hourly'|'quarterHourly'` へ拡張(src/integrations/firebase/adminFunctions.ts)。**次回プルーン実行時、既存の48時間超の毎時バックアップ・7日超の日次バックアップは仕様どおり削除される点に注意。**

## v1.5.417 (2026-07-09)

- feat(Phase C 本番展開ゲート): 日程表コマ組み(別タブD&D)を本番の**開発用教室のみ**へ展開(scope=staging-environment・本番3教室は無効)。加えて別タブ日程表の**自動同期(デバウンス)＋同期スピナー**も本番3教室では意図せず有効化されないよう新フラグ `schedulePopupAutoSync`(staging-environment)を追加してゲート。off の教室では自動同期effectを no-op にし従来どおり「最新表示ボタン/開いた時のみ更新」に保つ(2026-06-05 のポップアップ再生成メモリ障害と同種の負荷が本番大教室で未検証のため・オーナー確定 2026-07-09)。回帰テスト追加(src/utils/featureRollout.ts(+test) / src/components/schedule-board/ScheduleBoardScreen.tsx)
- fix(Phase C 出席済み席への配置ガード): 出席済みにした生徒は studentSlots から除去され statusSlots に退避される仕様上、`computeStudentMove` の出席ガードが `targetStudentBeforeMove &&` 条件で studentSlots 依存になっており出席席へ別生徒を配置・入れ替えできてしまう回帰を修正。statusSlots が `attended` なら studentSlots の有無に関わらずブロックするよう変更(欠席/振無休/移動済みは従来どおり配置可能な空席のまま)。机選択モーダル側(`buildDeskPickerDesks`)も出席席を `selectable:false` にし、埋め込みJS(`renderDeskPickerSeatCellHtml`)も非選択席を記録ラベル付きのブロック表示に変更。回帰テスト追加(src/components/schedule-board/ScheduleBoardScreen.tsx(+test)・src/components/schedule-view/scheduleViewMove.ts(+test)・src/utils/scheduleHtml.ts)
- fix(Phase C 日程表コマ組みの同期即時化・二重スピナー修正): 別タブでの生徒移動成立時、1.5秒の自動同期デバウンス任せだった別タブへの反映を短縮。当初は即時 `setScheduleSyncTrigger` を別途足したが、自動同期(デバウンス)effectと経路が二重化し「早期hide→再show」でスピナーが2回出る問題が判明。同期経路を自動同期effectに一本化し、移動時だけ次回1回のデバウンス遅延を0msにする方式(`scheduleSyncDelayRef`)に変更してスピナーを1回・最短に(src/components/schedule-board/ScheduleBoardScreen.tsx)

- fix(Phase C D&D対象拡大): 日程表コマ組み(別タブD&D)で増コマ(lessonType='extra')が掴めなかった問題を修正。prepareStudentForMove は regular/makeup 以外は単純な位置移動のみで既存の講習(special)と同じ経路のため副作用なし。buildLessonCardDragAttrs の対象種別に 'extra' を追加(spec-student-schedule-dnd.md も更新)。回帰テスト追加(src/utils/scheduleHtml.ts(+test))
- fix(Phase C 週自動拡張の上限): 日程表コマ組みD&Dで移動先が現在ロード済みの週から離れていると weeks state が無制限に肥大化し(cloneWeeks全週クローン+Undo履歴×最大10で増幅)後続操作が重くなる問題に対処。executeScheduleViewMove に上限8週間(56日)のガードを追加し、超える移動は ensureWeeksCoverDateRange を呼ばず不成立を返す(盤面自体の週送りには影響なし・スコープ限定)。純関数 checkScheduleViewMoveRangeWithinCap を export しユニットテスト化(src/components/schedule-board/ScheduleBoardScreen.tsx(+test))
- refactor(ensureWeeksCoverDateRange 性能): 週の自動拡張ループが毎回 `[newWeek, ...nextWeeks]` / `[...nextWeeks, newWeek]` で配列全体をコピーしO(n^2)になっていたのを、前方/後方それぞれ一時配列に貯めてから最後に一度だけ結合するO(n)に最適化。生成される週の内容・順序・weekIndexOffsetは完全に不変(リファクタ前実装との出力一致をスタッシュ比較で確認済み)。回帰テスト追加(src/components/schedule-board/ScheduleBoardScreen.tsx(+test))

- fix(Phase C 机選択モーダル 3): 机が多い/横向き画面で全机が縦スクロール必須になる問題を修正。`.desk-picker-modal` を `overflow:auto/max-height` から `overflow:visible`+`transform-origin:center top` に変更し、表示直後にモーダル実高さから `scale(k)`(k<=1)を算出して縮小適用し、全机を1画面に収める(横幅は `max-width:92vw` を維持)。純関数 `computeDeskPickerFitScale` を export しユニットテスト化(埋め込みJS側は同式のミラー)(src/utils/scheduleHtml.ts(+test))
- fix(Phase C 移動成立ハイライト): 移動成立時の黄色ハイライトが「同期中」スピナー表示中に始まり被って見えづらい問題を修正。成立通知は即ハイライトせず `pendingScheduleMoveHighlightKey` に保留し、`flushIncomingPayload` でスピナーを消した直後(250ms後)に開始する`promotePendingScheduleMoveHighlight`へ昇格。メッセージ到着順の保険として、既にスピナーが消えている場合は即昇格する(src/utils/scheduleHtml.ts)
- fix(Phase C 講習自動割振後の武装解除): 講習自動割振で割振りきれない残があると `selectedLectureStockKey` 等がセットされタップ配置モードに武装されてしまう挙動を廃止(オーナー確定 2026-07-09)。純関数 `resolvePostLectureAutoAssignView` を export し、割振り後は常に選択キーをクリアしたうえで、講習残があれば未消化講習一覧・講習ゼロで振替残があれば未消化振替一覧・両ゼロなら未消化講習一覧を開くだけにする。回帰テスト4件(src/components/schedule-board/ScheduleBoardScreen.tsx(+test))

- fix(Phase C 席の解決2): 「空き席なのに移動不可」の残存を根治。resolveScheduleViewTargetSeat の机特定を **deskId→机の在席者(deskOccupantEntryIds)→講師名→positional** に強化(日程表と盤面で机の並び/deskId が食い違っても、在席生徒で「その机」を一意特定)。空きも入れ替え対象も無いときは盤面の実際の席内容(席1=◯/席2=◯)を添えた診断メッセージを返す。回帰テスト: 在席者での机特定・診断(scheduleViewMove.ts(+test) / ScheduleBoardScreen.tsx)
- fix(Phase C×出席不可トグル): 掴めるカード(通/振/講)をタップすると出席不可トグルが効かない回帰を修正。D&Dの pointerdown が stopImmediatePropagation でトグルを潰していたため、長押し未満のタップ(pending→up)でカードでも `handleUnavailablePointerDown` を実行するようにした(カード全体が反応対象＝テキストの短い/余白の狭いコマでもトグル可)。staging のD&D有効時のみの回帰(本番は影響なし)。回帰テスト: タップ→トグルの配線(scheduleHtml.ts(+test))
- perf(Phase C×出席不可トグル): 出席不可コマの連続入力を妨げないよう、ポップアップ自身の操作(出席不可トグル)では「同期中」スピナーを抑制(この操作はローカル反映＋fingerprint スキップ済みでエコーに描画変化なし)。applyStudent/TeacherUnavailableSlots で suppress 窓(3秒)を張り、showScheduleSyncingOverlay で抑制。移動(反映待ち)は抑制を解除してスピナー表示。回帰テスト: 抑制の配線(scheduleHtml.ts(+test))

- fix(Phase C 席の解決): 別タブのコマ組みで「空き席なのに『すでに生徒がいます』で移動不可」を根治。日程表(overlay 済みセル)と盤面の生 weeks は机内の席(左右=studentSlots)の並びも食い違うことがあり、positional な studentIndex を鵜呑みにすると占有席を指していた。resolveScheduleViewTargetSeat で机は deskId→講師名、席は「入れ替え対象の在席生徒(occupantEntryId)/その机の実際の空き席」で解決してから配置するようにした(旧 resolveScheduleViewTargetDeskIndex を置換)。空きも入れ替え対象も無い場合は理由を出す。回帰テスト4件(scheduleViewMove.ts(+test) / ScheduleBoardScreen.tsx)
- feat(Phase C 入れ替え): 机選択モーダルで在席の生徒を選ぶと**盤面の入れ替えと同じ**挙動で交換できるようにした(オーナー要望)。在席セルをクリック可(橙ホバー・「入替」表示)にし、相手の entryId を送って computeStudentMove の入れ替え(相手を移動元へ振替で入れる)に乗せる。メモ席のみ選択不可。回帰テスト: 入れ替えの通し1件・席セルの入替属性(scheduleViewMove.ts(+test) / scheduleHtml.ts(+test))

- fix(Phase C 移動失敗の原因): 別タブのコマ組みで「本来移動できるはずが移動不可になる」ケースを修正。日程表(overlay 済みセル)と盤面の生 weeks は机の並び/本数が食い違うことがあり、モーダルの positional deskIndex が盤面の別の机(占有/存在せず)を指して弾かれていた。机選択モーダルに机同一性(deskId=盤面 desk.id・講師名)を持たせ、移動確定時に resolveScheduleViewTargetDeskIndex で deskId→講師名→positional の順に実机へ解決してから検証・移動する。回帰テスト3件(scheduleViewMove.ts(+test) / ScheduleBoardScreen.tsx)
- feat(Phase C 移動の結果表示): 盤面→別タブへ移動結果を ack 送信。成功=移動先コマを数秒(約4s)黄色ハイライト(自動同期の再描画をまたいで持続)。失敗=理由を最前面に大きく表示し「日程表に戻る」ボタンで閉じる(盤面は不変)。回帰テスト: 配線マーカー(scheduleHtml.ts(+test) / ScheduleBoardScreen.tsx)
- style(Phase C 机選択モーダル 2): 説明テキスト(タイトル/注記)を削除し、机列の左に時限列(rowspan)・一番上に日付行を追加して「盤面の一コマをそのまま切り取った」表にした(オーナー要望)。回帰テスト: 席セルの机同一性属性・日付/時限セルの配線(scheduleHtml.ts(+test))
- style(Phase C 机選択モーダル): 机一覧の形式を盤面と同じ「1コマを切り取った」表に変更(オーナー要望)。カード式(席を縦積み)をやめ、盤面の .slot-adjust-grid/sa-* に合わせた 1机=1行 [机番号][講師][席1][席2] のダーク罫線テーブルに。空席=クリック可td(青ホバー)・占有=非クリックtd(生徒名+科目)・メモ/休記録=淡色。回帰テスト: 席セルtd形式2件・盤面テーブルの配線マーカー(scheduleHtml.ts(+test))
- feat(Phase C 別タブD&D本体): 生徒日程表(別タブ・生成HTML)の授業カード長押しD&Dでコマ組み。通常/振替/講習カードを約250ms長押しで掴み→空きコマ(開校日・当該生徒が空き)へドラッグ(青枠ハイライト)→ドロップで机選択モーダル(移動先コマの全机=pickerDesks をコマ表と同配置で表示・空席のみ選択可・自動割振ルール/警告は無関係)→席確定で本体へ schedule-student-move-request 送信→盤面が executeScheduleViewMove で実移動→自動同期で別タブ更新。pointerdown は再描画に強い pagesElement 委譲で拾い、空きコマトグルより先に登録し掴めるカードのみ後続を止める。自動同期の再描画中はドラッグ/モーダルを破棄。scheduleDndEnabled(staging/開発用教室)時のみ有効。埋め込みJSのエスケープ罠に配慮(new Function 構文検証テストが番人)。回帰テスト: 掴めるカードのゲート/対象外種別/配線 3件(scheduleHtml.ts(+test))
- feat(Phase C 机レイアウト+ゲート): 日程表コマ組みの机選択モーダル用データとフィーチャーゲート。serializeCells に includeDeskPicker フラグを追加し、有効時は開校日コマに pickerDesks(空席の机も含む全机レイアウト=既存テスト済み buildDeskPickerDesks)を別途載せる(desks は空席の机を落とすので机選択に不足するため。印刷/講師/全員表示のペイロードは不変)。featureRollout に `studentScheduleDndMove`(staging-environment スコープ)を追加、盤面が生徒ペイロードに scheduleDndEnabled として渡す。回帰テスト: pickerDesks の載せ分け2件・featureRollout スコープ1件(scheduleHtml.ts(+test) / featureRollout.ts(+test) / ScheduleBoardScreen.tsx)
- feat(Phase C 土台): 日程表コマ組み(別タブD&D)の受け側配線。StudentScheduleRequest を discriminated union 化し `mode:'move'`(source/seat)を追加、App.tsx が別タブからの `schedule-student-move-request` を純関数 parseScheduleViewMoveMessage で厳密検証して一過性リクエスト化、盤面が executeScheduleViewMove で実移動する effect を追加(Issue #46 規律: 処理時に消費・weeks 未ロード時は待つ)。埋め込みJSのD&D UI・机選択モーダルは次コミット。回帰テスト: parseScheduleViewMoveMessage 6件(scheduleViewMove.ts(+test) / App.tsx / ScheduleBoardScreen.tsx)
- refactor: 対話用日程表の方針を「別タブ(生成HTML)に同期＋コマ組みを実装」へ回帰(オーナー確定 2026-07-08)。React ポップアウトは別ブラウザウィンドウへの portal で pointer 操作(D&D の drop)が確実に届かず・従来タブと操作感が変わるため棚上げ。scheduleReactViewEnabled を常時 false に(React ビュー・featureRollout は将来再検討用に温存)、日程表ボタンは従来の生成HTMLタブ(openStudentScheduleHtml/openTeacherScheduleHtml)を開く。(ScheduleBoardScreen.tsx)
- feat: 別タブ日程表への自動同期(デバウンス約1.5秒)。盤面編集を別タブへ自動反映する。編集ごとの即再生成は 2026-06-05 メモリ障害の温床のため、①デバウンスで連打を1回に集約 ②受信側(埋め込みJS)の buildPayloadFingerprint で等価ペイロードの再描画をスキップ ③表示範囲限定、の3点で防ぐ。ポップアップを開いている間だけ作動。「最新表示(期間・生徒適用)」ボタンは残す。staging で ?memlog=1 の heap 実測を行う。(ScheduleBoardScreen.tsx)
- feat: 別タブ日程表の「同期中」スピナー(オーナー指示 2026-07-08)。盤面編集→別タブ反映までの数秒、最前面に大きくスピナー＋「コマ表の最新を反映中…」を表示する。本体(盤面)が編集時に埋め込みJSの `__showScheduleSyncing()` を即時に呼び、同期ペイロード適用(flushIncomingPayload)で自動的に消える(等価ペイロードでも固着しないよう flush 末尾で必ず非表示＋8秒の保険タイマー)。ポップアップを開いた直後の初期表示ではスピナーを出さない。回帰テスト1件。(scheduleHtml.ts(+test) / ScheduleBoardScreen.tsx)

- feat: 対話用日程表のReact化 Phase 0+1(土台＋リアルタイム同期・staging先行)。盤面と同一Reactツリーの `ScheduleView`(ドック⇄ポップアウト切替・spec-schedule-interactive-view)を新設し、staging環境判定(`isStagingEnvironment`/`scheduleInteractiveReactView`・stagingと開発用教室のみ有効)で日程表ボタンの対話用途を差し替え。表示算出は生成HTMLと同じ `buildStudentPayload`/`buildTeacherPayload` を共有し、埋め込みJSの表示ロジックを `scheduleViewData.ts` へ純関数移植(等価性テスト同梱)。行は React.memo＋signature比較で変更行のみ再レンダー(メモリ規律・`bumpMemCounter('schedule-view-row-render')` 等で ?memlog=1 実測可)。絞り込みは即時適用(旧「最新表示」ボタン廃止・Reactビュー内のみ)。印刷/PDF(全員表示・空フォーマット)と旧同期機構(forceゲート/scheduleSyncTrigger)は無変更で温存。本番3教室は従来の生成HTMLタブのまま(オーナーチェック合格まで main へマージしない)。(src/utils/scheduleViewData.ts / src/components/schedule-view/* / featureRollout.ts / ScheduleBoardScreen.tsx / BoardToolbar.tsx)
- chore: ローカル検証用の launch 設定 `dev-local`(VITE_EXTERNAL_BACKEND_MODE=local・ポート5199)を追加。(.claude/launch.json)
- feat: 日程表コマ組み Phase 2(spec-student-schedule-dnd・staging先行)。生徒日程表(Reactビュー)の授業カード(通/振/講)を長押し(約250ms)D&D→空きコマへドロップ→机選択モーダル(コマ表と同じ机配置・物理的な空きのみ判定、自動割振ルール/警告は評価も表示もしない)→盤面の computeStudentMove を直接実行。通常授業は「移動先に振替manual追加＋移動元当該日の抑制」の両方(7/20事故の教訓)、講習は選択科目・授業時間維持(v1.5.364回帰なし)、週範囲は ensureWeeksCoverDateRange で自動拡張、source は entryId+生徒id+日付+時限で特定(取り違え防止)、Undoで1操作復元。未保存のローカル変更(手動保存で確定)。集団カード・出欠カードは掴めない。テスト8件同梱(scheduleViewMove.test.ts)。(schedule-view/scheduleViewMove.ts / ScheduleView.tsx / ScheduleSheet.tsx / ScheduleBoardScreen.tsx / scheduleViewData.ts)
- feat/fix: 対話用日程表のUX調整(オーナーstaging指摘・2026-07-08)。①対話は**別ウィンドウ(ポップアウト)既定**に変更しドック/トグルUIを撤去(ドックはポップアップブロック時のフォールバックのみ)。②ポップアウトの chrome バー(「生徒日程表」タイトル/ボタン)・D&Dヒントバーを撤去、ウィンドウは location/menubar/toolbar 無効のポップアップで開き document.title を空に(タブの about:blank/タイトルを抑制)。③日程表コマ組みの緑ハイライトを撤去し、盤面D&Dと同じ**画面周囲の青枠**＋ドロップ先コマの青枠ハイライト(直接DOM操作で行を再レンダーしない=メモリ規律)に変更。ドロップ判定を hover 追跡＋イベントの ownerDocument での elementFromPoint に堅牢化し**ポップアウトでも移動成立**。④ポップアウトは日程表シートが下まで収まるよう **zoom を自動調整**(fitToWindow)。⑤ポップアウトの **Ctrl+P は日程表だけを従来体裁で印刷**(子ウィンドウ専用の印刷CSSを注入・非対象パーツ非表示・A4横・fit zoom打ち消し)。印刷CSS回帰テスト＋行メモ化テスト更新。(schedule-view/ScheduleView.tsx / ScheduleSheet.tsx / ScheduleViewPanel.tsx / PopoutWindow.tsx / scheduleViewPrint.ts(+test) / scheduleView.css / ScheduleBoardScreen.tsx)
- fix: 対話用日程表のオーナー再指摘対応(2026-07-08)。①**ポップアウトでD&Dが効かない不具合を根治**: pointer 操作を document への addEventListener＋ownerDocument 依存から、カード要素の **React synthetic pointer events ＋ setPointerCapture** に変更し、hit-test は event.view.document(発生元ウィンドウ)で行う。dock/popout の両方で長押し→ドロップ→机選択→移動が成立(盤面側が誤って掴まれる副作用も解消)。②**別ウィンドウを最大化(画面いっぱい)で開く**(availWidth/Height で open＋moveTo/resizeTo)。③**印刷は A4横いっぱいの倍率**(余白3mm・シート291×204mm・aspect-ratio固定解除)。④**「印刷用全員表示」を直接呼び出しで動作**(postMessage 経由をやめ runOpenAllSchedule 直呼び)。⑤**空フォーマット印刷・講習集計結果ボタンを復活**(生成HTMLの生徒日程タブへ委譲・講習集計は講習期間が重なる時のみ表示)。⑥**生徒/講師セレクター右の「期間・◯反映」ボタンを復活**(旧「最新表示」相当のdraft＋apply。選択は反映を押すまで表示に効かない)。(schedule-view/ScheduleView.tsx / ScheduleSheet.tsx / PopoutWindow.tsx / scheduleViewPrint.ts(+test) / ScheduleBoardScreen.tsx)
## v1.5.416 (2026-07-09)

- fix: v1.5.415 のガードで開発用教室のQRが生徒/講師日程表に表示されなくなった回帰を修正。開発用教室の既発行トークンは全て「発行元教室タグ未設定」のためガードが一律に他教室由来とみなして除去していた。ensureScheduleSubmissionTokens で**開発用教室のみ**、自教室が発行したものでない(未タグ/他教室タグ)トークンを自教室タグ付きで**再発行**するようにした(applyIssuedSubmissionTokensToSessions に差し替え分岐・提出内容は保持)。再発行後は owned となりQRが復活し、かつ他教室トークンが残らないため混入も起きない。本番教室は素通し(既存・印刷配布済みトークンは不変)。
- feat: 日程表(別タブ)のタブ名に「開いている教室名」を表示、期間表示は廃止(取り違え防止・オーナー要望)。scheduleHtml に classroomName を渡し document.title を教室名ベースに変更(App.tsx / scheduleHtml.ts)。
- fix(混入監査): 開発用教室での登録/登録解除(markLectureSubmissionDocAsSubmitted / resetLectureSubmissionDoc)が、自教室発行でないトークンのドキュメント(=他教室=本番)へ書き込み得る残存経路にガードを追加(開発用のみ・所有トークンのみ書込)。他の書込経路(教室スナップショット保存=acting限定、occupiedSlots/集団同期=再発行後の所有トークンのみ)は問題なしを確認。
- test: 再発行差し替え・冪等性・タブ名・所有判定の回帰テストを追加(App.test.ts / scheduleHtml.test.ts / developmentClassroom.test.ts)。関連メモリ [[komahyou-dev-classroom-qr-token-contamination]]

## v1.5.415 (2026-07-09)

- fix: 開発用教室のQRテストが本番教室(日大前校)へ書き込まれる混入事故の恒久対策。開発用教室は他教室の生データをコピーしてテストするため、コピー元(本番)の提出トークンが残っていると日程表がそのQRを表示し、スキャンで本番へ誤書き込みする(2026-07-09 実発生・日大前校の複数生徒が誤登録)。対策: 提出トークンに発行元教室ID(`submissionTokenClassroomId`)を刻み(applyIssuedSubmissionTokensToSessions)、他教室→開発用コピー時に除去(buildDevelopmentClassroomCopyPayload)、**開発用教室でのみ**日程表へ渡す前に「自教室が発行したものでないトークン」を除去してQRを出せなくする(applyDevelopmentScheduleTokenGuard)。本番教室ではこのガードは一切走らず、既存・印刷配布済みトークンは不変。純関数化して回帰テスト追加(developmentClassroom.ts / App.tsx / specialSessionModel.ts)。関連メモリ [[komahyou-classroom-restore-cross-contamination]]

## v1.5.414 (2026-07-09)

- fix: 追加した科目「理社」がQR提出画面に出ない不具合を修正。availableSubjects はトークン発行時に提出ドキュメントへ凍結保存されるため、v1.5.413 以前に発行済みの生徒トークンには理社が伝播していなかった。既発行トークンの同期経路 `updateSubmissionOccupiedSlots` に availableSubjects の伝播を追加し、盤面更新のたびに最新の選択可能科目へ揃うようにした(提出済みドキュメントでも subjectSlots>0 の科目のみ表示するため害なし)。回帰テスト2件追加(lectureSubmission.ts・App.tsx)

## v1.5.413 (2026-07-09)

- feat: 小学生の科目に合体科目「理社」を追加(算国と同型・小学限定)。要望対応。1コマで理科+社会をまとめて扱う選択肢で、科目選択・体験授業・通常テンプレ・QR希望提出(getSelectableStudentSubjectsForGrade経由)・回数表(社の直後に表示)に反映。講師対応判定は理または社の担当で可。非小学に紛れた場合は理へ畳む。A4への影響: 回数表は理社の授業がある生徒のみ1行(理+社の2行を1行に統合する形で最悪行数は増えない・講習表はhideZeroZeroで0非表示)。回帰テスト追加(types.ts/studentGradeSubject.ts/scheduleHtml.ts/ScheduleBoardScreen.tsx/regularLessonTemplate.ts)

## v1.5.412 (2026-07-09)

- fix: `tools/copy-prod-classroom-to-staging.mjs` が無出力のまま止まって見える不具合を修正。`classroomSnapshots/{id}/saveAttempts`(保存の冪等性ログ・稼働中教室では数百〜数千件に達し得る)を削除・コピーの両方で丸ごとスキップするようにした(進捗ログも追加)。アプリ本体(デプロイ物)には影響しない開発ツールのみの変更(tools/copy-prod-classroom-to-staging.mjs)

## v1.5.411 (2026-07-08)

- fix: 生徒日程表の印刷で、講習回数の科目が多い生徒が A4横シート(height:190mm; overflow:hidden)の下端で見切れる不具合を修正。@media print 内で通常回数/講習回数表(.count-table)の行高を 22px→16px・縦paddingを詰めた(画面表示は22pxのまま)。回帰テスト同コミット追加(src/utils/scheduleHtml.ts・scheduleHtml.test.ts)

## v1.5.410 (2026-07-08)

- docs: 対話用日程表のReact化を土台に据える方針転換を確定(オーナー確定 2026-07-08。stagingでは生成HTMLタブを対話用途はReactビューに置換・印刷/PDFのHTML生成は残す)。同一Reactツリー化でリアルタイム同期は自動反映・日程表コマ組みはexecuteMoveStudent直呼びに単純化。ドック⇄ポップアウト(React portal→子ウィンドウ)トグルで両表示をstagingでユーザーが比較。新正本 docs/spec-schedule-interactive-view.md 追加、既存2仕様に§0(方式転換)追記、手順書をReact土台版(Phase0→1→2)に再構成、spec-index更新

## v1.5.409 (2026-07-08)

- docs: 機能2を「日程表コマ組み」と命名・自動割振ルール/警告をスコープ外に・両機能ともstaging先行オーナーチェック待ちへリリース方針変更(オーナー確定 2026-07-08。spec-student-schedule-dnd / spec-schedule-popup-realtime-sync / handoff-popup-sync-and-dnd / spec-index)
- chore: 本番教室→stagingのFirestoreコピースクリプトを追加(tools/copy-prod-classroom-to-staging.mjs。日大前の現状データをstagingテストデータ化するオーナー明示指示対応。本番=読み取りのみ/staging=書き込みのみのURLガード付き。実行はオーナーのターミナルから)

## v1.5.408 (2026-07-08)

- docs: 日程表同期+D&D仕様のギャップ精査追補(教室切替ガード・バージョンスキュー自己修復・机選択モーダルは物理空きのみ判定・週範囲拡張・操作ロック・Undo)と、手順書へテスト計画/デバッグ手順(?memlog計測手順)/本番エラーゼロチェックリストを追加(spec-*-realtime-sync / spec-student-schedule-dnd / handoff-popup-sync-and-dnd。コード変更なし)

## v1.5.407 (2026-07-08)

- docs: 日程表リアルタイム同期＋生徒日程表D&D移動の確定仕様と改修手順書を追加(オーナーQ&A 10問で要件確定。docs/spec-schedule-popup-realtime-sync.md / docs/spec-student-schedule-dnd.md / docs/handoff-popup-sync-and-dnd.md。spec-index の大方針6を正式上書き。コード変更なし)

## v1.5.406 (2026-07-07)

- fix: 登録解除→再登録→再割振後に画面遷移すると組み直した講習コマが消える回帰を修正(Issue #46)。一過性の unassign リクエスト(`studentScheduleRequest`)が処理後も App state に残り、盤面 `key={boardMountKey}` 再マウントで重複ガード(ローカル ref)が消えて再発火していた。処理後に App 側 state を消費済み(null)にする `consumeStudentScheduleRequest` を導入し、処理判定 `shouldProcessStudentScheduleRequest` を純関数化。セッション/生徒ロード後にのみ消費するよう処理順も整理(未ロード時の取りこぼしも解消)。再マウント再発火の回帰テスト同梱(src/App.tsx, src/components/schedule-board/ScheduleBoardScreen.tsx, ScheduleBoardScreen.test.ts)

## 1.5.405

- fix: 「保存し忘れ救済」(起動時の未保存ローカル書き戻し)を完全撤去(オーナー決定 2026-07-07)。起動時は常にサーバー最新を正とし、暗黙の書き戻し(7/6障害の主因・A3の残存リスク源)を経路ごと排除。閉じる前の未保存警告・タブ切替時の即時同期・ローカル控え保存は維持(src/App.tsx, src/data/appSnapshotRepository.ts, pendingSnapshotVersionGuard削除, 回帰テスト置換)

## 1.5.404

- docs: 7/6障害の最有力経路を初回評価誤除去→A3(stale書き戻し)へ訂正(被害生徒=提出済み本人とオーナー確認・リセット保存が提出到着1秒前の状態とほぼ同一サイズ・docs/analysis-qr-submitted-at-2026-07-06.md)

## 1.5.403

- docs: 7/6 講習巻き戻り障害の実データ解析結果を追加(docs/analysis-qr-submitted-at-2026-07-06.md・A4は当該障害の経路ではなく初回評価誤除去/A3が有力・handoffタスク1完了)

## 1.5.402

- docs: 引き継ぎ文書 docs/handoff-qr-submitted-at.md を追加。①本番 lectureSubmissions の submittedAt と問題報告時刻の突き合わせ解析(A4真因説の実データ裏付け・読み取り専用・アクセス制約と欠損注意つき) ②講習集計結果画面へのQR提出時刻表示(実装ポインタ・submittedAt を studentInputs へ搬送する3経路・着手前に spec-curator で確定すべき仕様点)を別セッションで進めるための背景・手順・制約をまとめた

## 1.5.401

- feat: 講習集計結果に「希望科目（授業時間）」列を追加。各生徒の希望各科目を授業時間付き数量で表示(例 `英×1 / 数60分×2`)。90分(既定)は分数なし、未登録・通常のみ・希望なしは `—`。授業時間は subjectDurations 由来(講習回数表と同ルール)。オーナー要望。src/utils/scheduleHtml.ts(formatDesiredSubjectsWithDuration 追加・buildLectureSummaryHtml に列追加)・docs/spec-schedule-pdf.md
- test: 講習集計結果の授業時間付き数量の回帰テストを追加。formatDesiredSubjectsWithDuration(60/45分併記・90分なし・SUBJECT_SORT_ORDER順・通常のみ/未登録/希望なしは `—`)を出荷後スクリプトの実体で固定。列ヘッダと関数の存在も確認。src/utils/scheduleHtml.test.ts

## 1.5.400

- fix: 講習回数表に希望登録の授業時間(60/45分)が表示されない不具合を修正。根本原因は payload シリアライズで studentInputs.subjectDurations が欠落していたこと(subjectSlots は載っていたため希望数だけ出て授業時間が消える非対称)。popup の DATA.specialSessions に届かず、未配置の希望科目で分数が一切出なかった。serialize に subjectDurations を追加し、配置済み(noteSuffix由来)・未配置(希望登録由来)の両方で分数が出るようにした。src/utils/scheduleHtml.ts(buildSerializedSchedulePayload・SerializedStudentSpecialSessionInput)・docs/spec-schedule-pdf.md §E
- test: payload に subjectDurations が載ることを固定する回帰テストを追加(未配置科目に分数が出ない根本原因の再発防止)。修正なしで落ち・ありで通ることを確認。src/utils/scheduleHtml.test.ts

## 1.5.399

- feat: 講習回数表の授業時間併記を、希望登録のみで盤面未配置の科目にも表示。実配置コマの noteSuffix を優先し、未配置科目は希望登録(QR提出の subjectDurations)の 60/45分でフォールバック。実配置と食い違う場合は実配置優先。オーナー要望。src/utils/scheduleHtml.ts(buildDesiredLectureMinutesMap・resolveLectureMinutesBySubject 追加)・docs/spec-schedule-pdf.md §E
- test: 未配置フォールバックの回帰テストを追加。resolveLectureMinutesBySubject(未配置は希望分数/実配置優先/実配置混在は希望へフォールバック/両方なしは併記せず)を出荷後スクリプトの実体で固定。src/utils/scheduleHtml.test.ts

## 1.5.398

- feat: 生徒日程表の講習回数表で、科目名の横に授業時間(60/45分)を併記(例 `英60分`)。90分(既定)は付けない(日程表セルと同ルール)。分数は実配置コマの noteSuffix 由来で、科目内で 60/45 が一意なときのみ併記(混在・不明・90分だけ・未配置は付けない)。オーナー要望。src/utils/scheduleHtml.ts(toCountRows に labelMinutesMap・pickLectureMinutesSuffix 追加、buildStudentSheetHtml で科目別に分数収集)・docs/spec-schedule-pdf.md §E
- test: 講習回数表の授業時間併記の回帰テストを追加。pickLectureMinutesSuffix(一意=併記/混在・空=なし/60+90=60)と toCountRows(labelMinutesMap ありで `英60分`・なしで素の科目名)を出荷後スクリプトの実体で固定。src/utils/scheduleHtml.test.ts

## 1.5.397

- docs: 登録解除の現状挙動をオーナー確定(2026-07-06)として正本に明文化。「講習だけ外し振替は残す(未消化へ戻さない)非対称は意図的」「希望数(subjectSlots)は in-app 保持・doc はクリアの二層」「ストック調整は台帳クリア方式が正・restoreSessionStock の +1 復元はデッド」「自動除去は提出済み→未提出の実遷移のみ発火」「セッション/生徒削除・期間変更では自動掃除しない」を追記。「空にする」での振替再出現(講習は台帳方式ゆえ再出現しない)の非対称を確定に格上げ。docs/spec-special-session-submission.md(E-2b 新設)・spec-lecture-stock.md(§5-1 新設)・spec-makeup-stock.md(§2)
- test: 確定仕様固定の回帰テストを追加。`removeStudentAssignmentsFromSpecialSession` を export(挙動変更なし)し、①special は外れ同一生徒の makeup は不変(最重要) ②specialSessionId 一致セッションのみ除去 ③セッション紐付き手動配置(specialStockSource='manual')も除去 ④台帳はその生徒×セッション分だけクリア(他生徒・他セッションのデルタは不変) ⑤デフォルト経路は +1 復元せず台帳クリアのみ(デッド分岐に依存しない)、を固定。src/components/schedule-board/ScheduleBoardScreen.tsx・ScheduleBoardScreen.test.ts

## 1.5.396

- test: A4 配線ガード(regression-reviewer 指摘)。トークン発行の state 反映を薄いラッパー `reflectIssuedSubmissionTokens` に切り出し、「関数型アップデータで setter 実行時点の最新 current へマージする」配線をテストで固定(stale スナップショット丸ごと置換へ戻すと落ちる)。あわせて症状連鎖の端到端テスト(トークン発行反映後も提出済み生徒が未提出除去の対象にならない=割振済み講習が戻らない)を追加。src/App.tsx・src/App.test.ts
- fix: 講習提出トークンの自動発行反映を「丸ごと置換」から「current(最新)へマージ」へ修正(A4)。生徒日程表popupを開く/最新表示すると ensureScheduleSubmissionTokens が走り、関数開始時点の session スナップショットから updatedSession を作って `await writeSubmissionDocs`(ネットワーク)後に `setSpecialSessions(current => current.map(s => s.id===updatedSession.id ? updatedSession : s))` で対象セッションを丸ごと置換していた。この await 中に別生徒のQR提出反映(subscribeLectureSubmissions → countSubmitted=true)が届くと、古いスナップショットが上書きしてその生徒を未提出へ巻き戻し、未提出配置除去 effect が盤面の割振済み講習を外し講習残数が満数へ戻る経路になり得た。純関数 `applyIssuedSubmissionTokensToSessions` を新設し、新規発行トークンの追加/後埋めだけを current へマージ・既存エントリの countSubmitted/subjectSlots 等は保持するよう変更(回帰テスト4件)。src/App.tsx・src/App.test.ts
- fix: 未提出配置の自動除去判定 `resolveNewlyUnsubmittedSessionStudents` の基準を「未提出集合」から「提出済み集合」へ厳密化。除去対象を「前回提出済みだった生徒が今回未提出になった=登録解除」だけに限定し、トークン自動発行(ensureSubmissionTokens が countSubmitted:false エントリをセッション途中に新規追加)で現れる『初めから未提出』の生徒を『新たに未提出』と誤判定して除去する経路を原理的に排除。null 番兵(初回/再マウントは基準取り込みのみ)と空ロード据え置きガードは維持。回帰テスト更新(『初めから未提出』は除去しない/登録解除は除去する・旧基準では落ちることを確認)。src/components/schedule-board/ScheduleBoardScreen.tsx・ScheduleBoardScreen.test.ts
- test: 多端末 stale 書き戻しガード(A3)に単一端末シーケンスの版数ゲートテストを追加。自分の保存でサーバー版数が進んだ(v11>マーカー基準v10)場合、残存した旧マーカーの書き戻しをブロックしリモート(=保存済み最新)を優先することを固定(単一PCでも成立)。src/App.test.ts
- test: 多端末 stale 書き戻し修正(A3)の regression-reviewer 指摘テスト補強3点。①部分マージ分岐(複数教室で stale=リモート維持/safe=ローカル書き戻し・pendingTargetClassroomIds が safe のみ・採用マッピング反転の変異で落ちることを確認済み) ②manager 専用パス(別ユーザーのマーカー→担当教室)の版数ゲート(stale=書き戻さない/一致=従来どおり) ③pending マーカー baseClassroomVersions の localStorage 往復(mark→read 欠落なし・不正値除去・旧マーカー後方互換)。src/App.test.ts・src/data/appSnapshotRepository.test.ts
- fix: 「講習を自動割振して数分後に未配置へ戻る／講習残数が増える」多端末 stale 書き戻し不具合を修正(単一端末では再現せず・中学生=大容量教室で顕著)。真因は保存の楽観ロック(教室単位 version・functions/optimisticVersion.ts)を、ログイン時の「前回終了時の未同期ローカル書き戻し」経路が素通りしていたこと。書き戻し直前の `loadFirebaseWorkspaceSnapshot` が版数レジストリをサーバー最新版数へ更新するため baseVersion が最新になり、サーバーは stale と気づけない。ゲートはワークスペース全体の savedAt(クライアント壁時計・端末間で数分ズレる)比較だけで教室単位版数を見ておらず、別端末が後から保存した最新教室データを古いローカルが savedAt 勝ちで黙って上書きしていた。盤面(weeks)だけ古い状態へ戻り提出(subjectSlots)は残るため講習残数が満数へ戻る(残数が増える)。対策: マーカーに教室単位の基準版数 `baseClassroomVersions` を記録し、書き戻し判定でサーバー現在版数と突き合わせて「別端末が後保存済み(remote版数>基準版数)」の教室はローカルで上書きせずリモートを優先する純関数ガード `isPendingClassroomWriteBackStale` を新設(`resolveRemoteWorkspaceSnapshot`/`resolvePendingLocalClassroomSnapshotForAuthenticatedUser` に版数ゲートを追加)。既存の savedAt ガード・A2 放置タブガード・A1 サーバー楽観ロックは巻き戻さず強化(二重防御)。回帰テスト追加(修正前=stale ローカルが savedAt 勝ちで上書きして落ち・修正後=リモート優先で通る/版数一致は従来どおり書き戻す/旧マーカーは後方互換)。src/data/pendingSnapshotVersionGuard.ts・src/App.tsx・src/data/appSnapshotRepository.ts・src/integrations/firebase/classroomSnapshotVersions.ts
- fix: 講習を自動割振したのに(教室を開き直すと)割り振った講習が未配置に戻る不具合を修正。未提出(countSubmitted=false)の生徒も fallback/manual ストック(lectureStock.ts の manualLectureStockCounts 正デルタ経路)から講習を自動割振できるが、「未提出になった生徒の講習配置を盤面から自動除去する」effect が基準集合 `prevUnsubmittedSessionStudentKeysRef` を空 Set で初期化していたため、教室ロード直後の初回評価で『以前から未提出だった生徒』まで「新たに未提出になった」と誤判定し、保存済みの割振済み講習を消していた。判定を純関数 `resolveNewlyUnsubmittedSessionStudents` へ切り出し、初回/再マウント(previousUnsubmittedKeys=null)は除去せず現在の未提出集合を基準として取り込むだけにし、提出→未提出へ実際に遷移した生徒だけを除去対象にした(コメント "Only clean up ... newly unsubmitted (not previously known)" の本来の意図に整合)。あわせて specialSessions 未ロード(空)の間は基準を進めず既存基準を据え置くガードを純関数へ一本化し、非同期ロードの「空→充填」遷移で既存未提出を全消しする再発も塞いだ(nextBasisKeys 番兵)。回帰テスト7件追加(修正前=初回/空充填で既存未提出を誤除去して落ち・修正後=通る)。src/components/schedule-board/ScheduleBoardScreen.tsx・ScheduleBoardScreen.test.ts

## 1.5.395

- feat: 自動割振の区分「制約事項」をソフト(強い減点+警告)からハードフィルタへ転換(Issue #44・B案・2026-07-04オーナー確定)。findBestAutoAssignCandidate のスコア構築前に純関数 shouldExcludeAutoAssignCandidateByConstraint で違反候補を continue 除外し、置ける候補が無ければ既存の「候補不足でストックに残す」経路で未消化在庫に残す。制約可リストから diversifySubjects(科目分散)を外し優先のみへ(旧データの constraint は resolveRuleCategory が優先へ丸め)。理由=違反状態で埋まるより未消化に残して気づけるほうがよいという運用哲学へ転換(2026-06-11「全ソフト維持」の意図的上書き・仕様書§Bに新旧併記)。制約対象なしは割振結果・スコア・走査順を完全不変に保つ(ゴールデン維持)。通常講師のみの判定元は配列+盤面の和集合を踏襲(v1.5.317)・『絶対事項合計』ソフト次元は存続(§H)。回帰テスト11件+モデル許可リスト縮小テスト更新(autoAssignRuleModel.ts/ScheduleBoardScreen.tsx/AutoAssignRuleScreen.tsx説明シート文言・正本 docs/spec-auto-assign-rules.md 反映)。staging実機検証で発見した画面冒頭説明文の旧ソフト挙動記述(「候補がないときだけ優先事項違反で割り振り」)もハード挙動(「守れない候補は未消化に残す」)へ更新し文言回帰テスト2件を追加

## 1.5.394

- fix: ペア制約の警告(制約=赤「組み合わせ不可」/優先=「組み合わせ回避」)を他ソフト制約(指定時限禁止・通常講師のみ・科目分散)と同一原則に統一し、通常授業(lessonType='regular')を警告対象外に(監査領域8 A3/C2オーナー確定・純関数 resolvePairConstraintWarningSeverity 新設・回帰テスト5件・自動割振スコア isPairConstraintBlocked は挙動不変)
- refactor: 日程表payloadの未使用 plannedCells 送出を全経路(scheduleHtml.ts型/serialize・App.tsx sync 2箇所・ScheduleBoardScreen all-view/useMemo/sync/open 7箇所)から撤去(監査領域9 A1/C1オーナー確定・plannedの唯一の根拠は expectedRegularOccurrences・b3279cc以降デッドと履歴で確認・buildManagedScheduleCellsForRange はテスト検証面として維持・回帰テスト追加)
- docs: 仕様監査領域8/9のオーナー確定を正本反映(spec-auto-assign-rules.md=全ソフト明記/キー名乖離/共有コア・振替同時割当/グループ二重管理/盤面∪配列判定/Excel列仕様/相互排他単位/スコア設計/4点セット等、spec-schedule-pdf.md=planned由来訂正/4.8px/二重同期H-1/印刷出し分け/派生印刷/unionガード/マルチタブ/提出済QR/盤面連動/埋め込みJS制約等)・台帳へ処置記録・Issue #42(App.tsx同期payload欠落)/#43(旧テスト教室2 QR残骸撤去)起票

## 1.5.393

- docs: 仕様監査の領域8(自動割振ルール・所見14件 A3/B9/C2)と領域9(日程表・PDF・所見16件 A2/B11/C3)を実施し監査台帳へ追記(docs/spec-audit-2026-07.md・spec-curator読み取り監査・正本/コードは未変更)。全9領域の監査が完了。C確定(領域8: 全ソフト明記/ペア制約の通常授業警告、領域9: plannedCellsデッドpayload/ポップアップ二重同期payload欠落/旧テスト教室2 QR残骸)はオーナー待ち

## 1.5.392

- fix: 講習提出の登録解除直後に、リセット前の古い購読スナップショットで登録(countSubmitted)が勝手に復活するレースを修正(監査領域7 B4)。無効だったガードを TTL 付き `createRecentlyResetGuard()` に切り出して実効化(src/integrations/firebase/lectureSubmission.ts・src/App.tsx・回帰テスト recentlyResetGuard.test.ts)

## 1.5.391

- docs+style: 仕様監査領域7(特別講習データ・提出ページ)のオーナー確定を反映。正本 `docs/spec-special-session-submission.md` を実装に合わせ更新(C2=提出は一段階モデル〈提出＝即ロック＝即countSubmitted・再提出可能化は室長の登録解除のみ〉に書換・二段階記述を撤回/C3=オプション欄optionChecksを開発用教室限定機能として正本化+学年解決の今日基準/講習開始日基準の非対称を注記・講習期間の重複禁止をA に明文化/B1集団参加の相互参照とunion反映ガード・B3永続化非対称と起動時reconcile・B5デッドdelete・B6トークン後追い反映・B7 Excel非対称・B8スマホ最適化/submit-debug・B9リセット粒度を明記)。あわせて C1: 講習編集パネルに残っていた廃止済みの死んだ案内文「…別タブで開きます。」を日程表/QR 案内へ統一(src/components/special-data/SpecialSessionScreen.tsx・回帰テスト2件追加・別タブ言及の復活を防止)。表示文言のみでロジック変更なし。監査台帳 docs/spec-audit-2026-07.md にオーナー確定を追記
- fix: staging(komahyouapp-staging)への functions デプロイが2回連続赤に。原因はソースから削除済みの孤児関数(downloadLatestClassroomRollback・gcloudで削除済み)と、Artifact Registry のクリーンアップポリシー未設定を non-interactive モードで確認できず abort していたため。`firebase deploy --only functions` に `--force` を追加し、staging限定でこれらの確認を自動承認するよう修正(.github/workflows/deploy-staging.yml)。あわせて .claude/launch.json に `dev-staging`(vite --mode staging・ポート5175)を追加し、ローカルから staging Firebase へ直接繋いで実機検証できるようにした(認証情報は .env.staging.local・gitignore済み・配信バンドルの公開設定値から生成)

## v1.5.389 (2026-07-04)

- feat: 自動割振ルールに「科目分散」(diversifySubjects)を新規追加。通常・講習を問わず同日の隣接コマ(±1時限)が同一科目になる候補を不利にし、違反は割振り対象(非通常)コマへ警告表示。区分は制約/優先の切替可(既定=優先事項)・優先順位グループとして上下入替可。旧教室データへは読込時にルール行を末尾補完(backfillMissingAutoAssignRules)。ルール未設定なら割振結果・警告とも不変(autoAssignRuleModel.ts / ScheduleBoardScreen.tsx / AutoAssignRuleScreen.tsx / App.tsx・ユニットテスト12件追加・仕様正本 docs/spec-auto-assign-rules.md 更新)

## v1.5.388 (2026-07-04)

- fix: 講師日程表で、同コマ内で別講師の机へ移動した生徒が旧講師のページにも二重表示される不具合を修正。moved_* レッスンはマージで机の講師IDが消えるため、基本データ行由来の regularTeacherIds(v1.5.247 導入の旧表示名救済)が旧講師を指し続けていた。盤面移動で配置された生徒(同日移動/元コマへ戻した振替)を regularTeacherIds の帰属から除外(src/utils/scheduleHtml.ts resolveRegularTeacherIds)。回帰テスト2件追加(ペイロード単体+移動操作→マージ→ペイロードの端到端・修正なしで落ちることを確認済み)

## v1.5.387 (2026-07-04)

- docs(changelog): 版ズレ修正(未リリース下に溜めたまま複数回デプロイした監査分を実デプロイ版 v1.5.379〜384 へ振り直し)。以後はマージごとに次版でラベル付けする(ラベル同乗ルール)

## v1.5.386 (2026-07-04)

- test: 講習ストックのゴールデン2件(lectureStockSnapshot/lecturePendingItems)が毎年4/1の年度替わりで自動的に落ちる問題を恒久対応。buildLectureStockEntries に省略可能な referenceDate を追加し(本番呼び出しは無引数のまま挙動不変)、テストは fixture 一元定義の固定基準日 2026-07-01 を渡す。referenceDate 尊重の回帰テスト追加(2028年基準で高2)。既存スナップショットは更新なしで通過=挙動不変を確認

## v1.5.385 (2026-07-04)

- chore(ci): GitHub Pages への副次デプロイを廃止(deploy-pages.yml 削除・オーナー確定 2026-07-04)。2026-03-17導入の前身デプロイで、Firebase Hosting CI 確立(6/25)以降は未参照の第二入口＋直近2日で約4割が GitHub 側エラーで赤だった。vite.config.ts の base を '/' 固定へ簡素化(6/25本番真っ白障害の発生条件そのものを消滅・経緯コメントは保持)、不活性化した FIREBASE_DEPLOY env を3ワークフローから除去、CI に dist/index.html のルート相対資産アサートを追加(regression-reviewer 検査済み・実ビルドで /KomahyouApp/ 参照0件を確認)

## v1.5.384 (2026-07-04)

- docs: 仕様監査 領域6のオーナー確定(C1: 並び替え/フィルタは生徒・講師タブに限ると補正・C2: managers完全撤去を Issue #41 に起票〈自然消滅方式の移行計画つき〉・C3: Excelシート整理の完了条件を確定)を正本 spec-basic-data.md へ反映。B2〜B6(学年ラベル定義・同一性照合ID→メール→表示名→名前は消してはならない設計・差分取込は削除しない・nextStudent*死蔵・note授業時間転用)を明文化(docs/spec-audit-2026-07.md に処置記録)

## v1.5.383 (2026-07-04)

- docs: 仕様監査 領域6(基本データ画面)を実施・所見11件(A1/B7/C3)を台帳 docs/spec-audit-2026-07.md へ追記(spec-curator・読み取り監査のみ)。UI削ぎ落とし方針(マネージャータブ/isHidden/availableSlots廃止等)はUI上実装済みで、差分はmanagers等のデータ配管残骸に集中。同一性照合ID→メール→表示名→名前は消してはならない設計と記録。C1〜C3はオーナー確定待ち

## v1.5.382 (2026-07-04)

- docs: 仕様監査 領域5のオーナー確定(C1: 日付メニュー3択に再定義〈空にする=単純クリア確定・振替える新設は Issue #40〉・C2: 残数のデルタ台帳方式を明文化＋reconcileしない・C3: 旧文書 lecture-edit-flow.md に注記)を正本 spec-lecture-stock.md へ反映。B1〜B7(データモデル・消化順・正負デルタ辞書・集計キー・specialStockSource対応表・欠席返却・overwrite返却/相殺)を「消してはならないガード」として明文化(docs/spec-audit-2026-07.md に処置記録)
- test+refactor: 講習残数計算 lecturePendingItemsByEntryKey を純関数 buildLecturePendingItemsByEntryKey として lectureStock.ts へ切り出し(ロジック不変・キー生成ヘルパ3種と LectureStockPendingItem 型も移設)、残数ゴールデン lecturePendingItems.test.ts を追加(仕様監査 領域5 C2・デルタ適用後の残数が初のユニット保護)

## v1.5.381 (2026-07-04)

- docs: 仕様監査 領域5(講習・講習ストック)を実施・所見13件(A3/B7/C3)を台帳 docs/spec-audit-2026-07.md へ追記(spec-curator・読み取り監査のみ)。振替=盤面走査/講習=デルタ台帳の構造非対称が所見の根。科目選択修正(v1.5.364)と自動割振共有コア(v1.5.331)の現存・回帰テスト保護を確認。C1〜C3はオーナー確定待ち

## v1.5.380 (2026-07-04)

- docs: 仕様監査 領域4のオーナー確定(C1: 凍結前・過去年度の休日振替は自動計上対象外＝手動追加で復帰・C2: §4撤去=balance減算撤去と確定しデータ辞書明記・C3: 削除済み未消化振替の復帰UIを Issue #39 に起票・C4: 同時間帯重複§1-D＋初期設定日フロア追加・C5: 分散正本4書と相互参照)を正本 spec-makeup-stock.md へ反映。B2データモデル/B4キー正規化/B5消化アルゴリズム/B7自動割振balance上限を「消してはならないガード」として明文化(docs/spec-audit-2026-07.md に処置記録)

## v1.5.379 (2026-07-04)

- docs: 仕様監査 領域4(振替ストック)を実施・所見15件(A2/B8/C5)を台帳 docs/spec-audit-2026-07.md へ追記(spec-curator・読み取り監査のみ)。既知事故(7/20振替消失: 凍結前origin未生成A1＋抑制suppressedMakeupOriginsの復帰UI欠如B1)と突き合わせ済み。C1〜C5はオーナー確定待ち

## v1.5.378 (2026-07-04)

- docs: 仕様監査 領域3のオーナー確定(C1: 授業時間はnote転用をデータ辞書明記・C2: 二層正本の相互参照＋B2〜B6要約取込・C3: 死蔵エディタ削除)を正本 spec-board-regular-placement.md(§6・§7新設)と spec-template-behavior.md へ反映(docs/spec-audit-2026-07.md に処置記録)
- chore: 死蔵コンポーネント RegularLessonTemplateEditor.tsx を削除(import 0件・仕様監査 領域3 C3・オーナー承認済み)。テンプレ編集はオンボード経路(ScheduleBoardScreen templateCells)のみ。copilot-instructions.md の参照も現行仕様(Q14)へ更新
- docs: CLAUDE.md の CIセットアップ記録に Cloud Scheduler 管理者ロール要件を追記(2026-07-04 functions デプロイでスケジュール関数の cloudscheduler.jobs.update 403 が初出。オーナー付与→再実行が必要)

## v1.5.377 (2026-07-04)

- chore: デッド関数 downloadLatestClassroomRollback(functions/src/index.ts)と、呼び出し0件のクライアント死蔵ラッパー downloadLatestFirebaseClassroomRollback＋型 ClassroomLatestRollback(src/integrations/firebase/adminFunctions.ts)を撤去(仕様監査 領域2 補足の掃除・オーナー承認済み 2026-07-04)。書き込み側 mirrorLatestClassroomRollback とヘルパーは手動復旧用に維持
- chore(ci): deploy-functions.yml に --force を追加(--non-interactive のみではソースから削除した関数を本番から消せずデプロイが失敗するため。関数削除はオーナー承認済みマージのみ main に入れる運用を注記)

## v1.5.376 (2026-07-04)

- docs: 仕様監査 領域3(コマ表の基本配置・テンプレ方式)を実施(docs/spec-audit-2026-07.md)。所見10件(A1/B6/C3)＋一致点12項目。上位正本と細部正本 spec-template-behavior.md の二層関係が未明記(B1)、テンプレ凍結(B2)・overwrite時ストック返却/相殺(B3)が上位正本未定義である点を特定。オーナー確認C1〜C3は確定待ち
- docs: 領域2補足の訂正(downloadLatestClassroomRollback は「src/ 参照0件」でなく死蔵ラッパーが存在。ブランチ chore/remove-dead-rollback-download で両方撤去・マージはオーナー承認待ち)

## v1.5.375 (2026-07-04)

- docs: 仕様監査 領域2のオーナー確定(C1: 離脱時は実装を正・C2: transient再試行を例外明文化・C3: 復元警告を実装)を正本 spec-save-restore.md へ反映。B1〜B6(楽観ロック・保存時3層防御・QR反映非対称・全教室書出・平文・Feature B)を明文化し「消してはならない破壊防止ガード」を明記(docs/spec-audit-2026-07.md に処置記録)
- fix: 開発者画面のサーバーバックアップ復元モーダルに不可逆警告「復元すると選択教室の現在データは上書きされ、元に戻せません」を追加(spec-save-restore §4 の警告必須要件・監査 領域2 A3。DeveloperAdminScreen.tsx＋回帰テスト DeveloperAdminScreen.test.ts)

## v1.5.374 (2026-07-04)

- docs: 仕様監査 領域2(保存・バックアップ・復元)を実施(docs/spec-audit-2026-07.md)。所見12件(A3/B6/C3)＋一致点14項目。楽観ロック・空データ上書き拒否・読み戻し検証など「意図的な破壊防止ガード」が正本未定義である点を特定(B1/B2)。オーナー確認事項C1〜C3は確定待ち(正本 spec-save-restore.md は未編集)

## v1.5.373

- docs: CHANGELOG の版ズレ修正(v1.5.371ラベル単独pushが変更なし版として挟まったため監査分をv1.5.372へ付け替え)。solo-git-workflow スキルに「版ラベルは内容と同じpushに含める」ルールを追記(再発防止)

## v1.5.372

- docs: 仕様監査（全9領域・オーナー指示2026-07-04）の台帳 docs/spec-audit-2026-07.md を新設し、領域1(教室権限・ログイン・開発者画面)を監査。所見12件(A3/B4/C5)。オーナー確定を正本 spec-classroom-auth.md へ反映(一時停止は全件一括のみ・localは開発専用・contractStatusデータ辞書)。教室追加のアプリ内完結化は Issue #38 起票

## v1.5.371

- (変更なし: CHANGELOG ラベル付けのみの再デプロイ)

## v1.5.370

- chore: 保守運営体制のブラッシュアップ。spec-curator エージェント新設(思いつき要望→要求仕様の補完・確定役)、モデル割当方針(単純作業=Sonnet最新/判断=Opus最新・モデルID固定禁止)と標準フロー(triage→spec-curator→dev-fix→regression-reviewer→safe-release)を CLAUDE.md に明文化。bug-triage スキルに仕様確定ステップを追記。古い引き継ぎ文書2件(docs/NEXT-SESSION-PROMPT.md, SESSION-HANDOFF.md)へ廃止ヘッダ追加(.claude/agents/spec-curator.md ほか)

## v1.5.369

- fix: 講習集計結果ページの最下部がWindowsタスクバーに隠れて見えない問題を修正。ポップアップ本文に padding-bottom:160px を追加し、最後の行までスクロールで確実に見えるようにした(印刷時は0に戻す)。回帰防止アサート追加(src/utils/scheduleHtml.ts・scheduleHtml.test.ts)

## v1.5.368

- feat: 生徒日程表の「印刷用全員表示」の左に「講習集計結果」ボタンを追加。表示期間に講習期間(specialSession)が重なるときだけ表示し、クリックで全生徒の講習登録状況(登録/未登録、登録でも通常のみは「登録（通常のみ）」の注記)を新タブに一覧表示する。判定は studentInputs の countSubmitted=登録・regularOnly=通常のみ。読み取り専用(DATA参照+新タブ生成のみ、Firestore書き込みなし)。埋め込みスクリプト系のため new Function 抽出で状態分類を、生成HTMLの配線有無を回帰テストで担保(src/utils/scheduleHtml.ts・scheduleHtml.test.ts)

## v1.5.367

- chore(一時機能撤去): 7/20休日振替の復帰ボタン(v1.5.366で追加)を撤去。対象4名(緑が丘 生徒A:数/生徒B:英、日大前 生徒C:数/生徒D:理)の復帰は室長が各教室でクリック→手動保存済みで本番反映を確認(manualMakeupAdjustmentsに7/20あり・suppressedMakeupOriginsから除去済み)。撤去は button/ハンドラ/import/restore720Holiday.ts/restore720Holiday.test.ts の削除のみでデータには非干渉のため7/20は在庫に残り続ける(src/components/schedule-board/ScheduleBoardScreen.tsx・restore720Holiday.ts削除・関連コミット 2edf396)

## v1.5.366

- docs: リリースチェックリストに「在庫数量(未消化振替/講習)の非退行チェック」§6を追加。ゴールデンスナップショット(makeupStockSnapshot/lectureStockSnapshot)を自動ガードとして明記し、意図的変更時のみ -u 更新+目視レビューするルール、在庫計算を触った版の本番スポットチェック手順、2026-07-03基準値(未消化振替294/未消化講習raw1436)を記録(docs/runbooks/release-checklist.md)
- feat(一時機能): 7/20(海の日)の休日振替を対象4名だけ未消化振替へ復帰する一時ボタンを未消化振替パネルに追加。テンプレ凍結で在庫計算(buildMakeupStockEntries)から漏れた7/20を、対象キー(緑が丘 生徒A:数/生徒B:英、日大前 生徒C:数/生徒D:理)に「手動追加(manualMakeupAdjustments) + 抑制解除(suppressedMakeupOrigins)」の両方を適用して復帰する(片方だけでは+0=両方必須)。対象教室(actingClassroomId)のときのみ表示・冪等。純粋ロジックは新規 restore720Holiday.ts に分離し回帰防止テスト付き(実データで各キー+1・他生徒不変を検証済み)。**室長が各教室で1クリック→手動保存した後、本ボタンは撤去する**(撤去後も保存済みデータに残り7/20は在庫に残り続ける)。buildMakeupStockEntries自体は不変=ゴールデン不変(src/components/schedule-board/restore720Holiday.ts・ScheduleBoardScreen.tsx)

## v1.5.364

- fix(未消化講習): モーダルで選んだ科目が無視され、常に先頭科目が配置される不具合を修正(例: 中3で数学を選ぶと英語が置かれる)。振替(makeup)側の rawKey に相当する選択科目の尊重が講習側に無かったのが原因(2026-03-20/06-15 由来の既存バグ・直近デプロイとは無関係)。選択科目(subject+sessionId)を記憶し配置対象を解決する純粋関数 `resolveSelectedLecturePlacementItem` を追加、未選択/不一致は先頭へ安全フォールバック。回帰防止テスト付き(src/components/schedule-board/lectureStockPlacement.ts・ScheduleBoardScreen.tsx)

## v1.5.363

- refactor: 振替在庫の「空きコマ不足」自動origin(`computeOccupiedSlotOrigins`)を経路ごと廃止(オーナー指示 2026-07-03)。テンプレ毎週強制適用が前提で開講日にコマが埋まっていても未消化を自動生成しない。過去にこの偽originが大量発生→一括削除される際、本物の休講日振替(例: スクールIE緑が丘 生徒A 数 7/20)まで巻き込まれ消える事故の再発防止。未消化源は「休講日(自動)/同時間帯重複/手動」のみに一本化。占有origin関連テストは新契約(在庫を生成しない)へ反転(src/components/schedule-board/makeupStock.ts・makeupStock.test.ts)

## v1.5.362

- style: 警告時のセル黄色背景(`.sa-warning`)を全条件で廃止。警告は名前の赤文字(出席不可コマ配置のみ)とツールチップで示す。背景を支えていた `.sa-warning .sa-student-detail` の文字色調整も併せて削除(見た目のみ・ロジック/クラス付与は不変・src/App.css)

## v1.5.361

- style: 生徒名の赤文字ハイライトを「出席不可コマに配置された生徒」のみに限定(制約違反/講師なし/手動追加等の他警告はセル背景=黄とツールチップのみで示し名前は赤くしない・講師名は従来から出席不可のみで変更なし・ツールチップは不変)。名前の赤文字判定を純関数 `shouldHighlightStudentName` に集約し回帰テスト追加(src/components/schedule-board/BoardGrid.tsx・ScheduleBoardScreen.tsx・types.ts)

## v1.5.360 (2026-06-30)

- feat: 生徒日程表の登録ダイアログと QR 提出画面の「集団授業(集団理科/集団社会)」の選択肢を、その講習の期間内に**少なくとも1回その集団科目がコマ表(盤面)に登録されているときだけ**表示するよう変更(オーナー要望 2026-06-30)。集団授業を設定しない講習では集団欄を一切出さない(中3でも)。盤面の集団科目を canonical 順で抽出する純関数 `resolveRegisteredGroupClassSubjects` を新設(src/components/schedule-board/groupClass.ts)。App.tsx は QR 提出ドキュメントの `availableGroupClassSubjects`(新規発行・既配布の後埋め)をこの結果に限定。生徒日程表は scheduleHtml 埋め込みJSに `getGroupClassSubjectsInRange` を追加し登録ダイアログの集団欄を出し分け。既提出データ・提出状況は不変。回帰防止テスト6件追加(groupClass.test.ts: 未登録=空/盤面登録科目のみ/canonical順/重複排除/期間外除外/境界日含む)。

## v1.5.359 (2026-06-30)

- feat: コマ表盤面・テンプレの講師名選択肢から、同じコマ(同セル)の他机に既に割り振られている講師を除外(オーナー要望 2026-06-30)。1人の講師が同コマで複数の机を担当することはできないため、選択肢に出さないことで二重配置を未然に防ぐ。編集中の机自身の講師(currentTeacher)は除外しない。`buildTeacherSelectionOptions` 内で同セルの他机の `teacherAssignmentTeacherId`/`teacher`(名)を集めて除外集合を作り、id 一致・表示名一致の双方で判定。盤面/テンプレ両モードの3呼び出し元すべてに共通適用(src/components/schedule-board/ScheduleBoardScreen.tsx)。回帰防止テスト: 他机講師の除外/現在机の講師は残す/id一致での除外/テンプレモードでの除外、の4件に更新・追加。

## v1.5.358 (2026-06-30)

- fix: 講師日程表で授業コマ(週グリッド)が縦に長く、画面/印刷で下部が見切れてスクロールしないと全体が見えない講師ページを A3 縦へ自動切替するよう修正。従来の A3 自動切替は給与計算スクロール枠(`.salary-scroll`)のはみ出しだけを検知しており、グリッド自体が長くてシート本体(`.sheet` は overflow:hidden + A4横アスペクト比固定)からはみ出すケースを拾えていなかった。`applySalaryOverflowPaging` でシート全体のはみ出し量 `sheet.scrollHeight - sheet.clientHeight` も計測し、判定を純関数 `shouldTeacherSheetUseA3(salaryHidden, sheetOverflow)` に切り出し(給与 >2px か シート >4px で A3)。A3縦は幅がA4横と同じ297mmなので週グリッドの横レイアウトは保ったまま縦に伸ばして全コマ+給与を1ページに収める。回帰防止テストとして出荷スクリプトから純関数を `new Function` 抽出し挙動を固定(src/utils/scheduleHtml.ts)。

## v1.5.357 (2026-06-30)

- fix: 講師がQRで提出した出席可否が「開いても反映されない/リロードしても戻らない/講師日程表から登録し直さないと出ない」不具合を修正(v1.5.356 の取りこぼし修正とは別の根本原因)。真因は保存タイミングの非対称: `countSubmitted`(提出反映フラグ=specialSessions)は手動保存なしでも workspace 自動同期で永続化される一方、盤面への講師配置(weeks)は手動保存のみ。よって手動保存前にリロードすると配置だけ揮発し、以後は取り込みの `countSubmitted` ガード(App.tsx onSubmitted 3742)でスキップされ二度と自動配置されずスタックしていた。対策として起動(マウント=教室ロード/リロード毎に boardMountKey で再マウント)時に「提出済みなのに盤面に居ない講師」を自己修復する純関数 `reconcileSubmittedTeacherPlacements` を追加(未配置の講師だけ冪等に配置・既に一部でも schedule-registration 配置済みの講師は触らず室長の手動調整/部分削除を尊重)。回帰防止テスト3件追加(未配置→配置/配置済みは不変/未提出は対象外)。あわせて自動配置はスロットごと独立で、満席の4限が空きの1限をスキップさせない挙動も確認済み。src/components/schedule-board/ScheduleBoardScreen.tsx。

## v1.5.356 (2026-06-30)

- fix: 講師がQRで出席不可コマを提出しても出席可能コマに名前が追加されない不具合を修正。原因は QR一括取り込み(`subscribeLectureSubmissions` onSubmitted)で講師ごとに `setTeacherAutoAssignRequest` をループ発行していたが、リクエストが単一 `useState` のため同一スナップショットで複数講師が届くと最後の1人ぶんしか盤面配置されなかった(室長が起動/リロードした初回スナップショットで複数講師の提出が一括到着する経路で再発しやすい)。`TeacherAutoAssignRequest` を `items[]` 化し全講師を1リクエストにまとめ、受け手 `ScheduleBoardScreen` の `applyTeacherAutoAssignRequest`(新規・純関数)で全件を weeks へ畳み込む。回帰防止テスト追加(`buildTeacherAutoAssignItems`=全講師ぶん生成 / `applyTeacherAutoAssignRequest`=2講師とも配置)。src/App.tsx・src/components/schedule-board/ScheduleBoardScreen.tsx。

- chore(test): Playwright E2E を廃止(全挙動をユニットへ移植完了)。`tests/`・playwright 各 config・`@playwright/test`・`test:e2e*` スクリプトを削除。`ci-tests.yml` は e2e ジョブ2つを削除し手動 `rules` ジョブを追加。CLAUDE.md/dev-fix/safe-release/release-checklist/.vscode を新方針へ更新。lint の未使用 import(rules テストの expect)も修正。自動テストは ユニット425件(毎push)＋ルール13件(手動)。方針は docs/test-strategy.md。
- refactor(test): E2E廃止の前提整備(層1残り)。盤面の警告評価を純粋関数へ挙動不変で抽出しユニット化(+15)。科目対応外(`canTeacherHandleStudentSubject` を export・35) / 一コマ空け等の授業パターン(`resolveLessonPatternWarnings`・36,37) / 講習絶対制約(`isLectureOutsideSessionPeriod`・55, `isStudentUnavailableAtSlot`・56)。これでE2Eが唯一カバーしていた警告表示もユニットで担保。全425テスト＋build 緑。

## v1.5.351 (2026-06-29)

- test(rules): E2E廃止の代替・層2。Firestore セキュリティルールの分離テストを追加(`firebase/rules/firestore.rules.test.ts`・13件・`npm run test:rules` でエミュレータ実行)。教室アクセス分離(担当外教室は読めない)/保存の裏口防止(マネージャーは classroomSnapshots 直書き不可=CF経由のみ)/members 権限保護/billing限定を検証。毎push の `test:unit` には含めず(エミュレータ不要のまま)。`@firebase/rules-unit-testing` 導入。

## v1.5.350 (2026-06-29)

- refactor(test): E2E廃止方針に伴い、生徒移動ロジックを純粋関数 `computeStudentMove` へ挙動不変で抽出(executeMoveStudent は委譲)。盤面移動のE2Eシナリオ(基本移動/講師保持/同日・別日移動/同コマ重複ブロック/同一位置/滞留ステータス除去/入れ替え)をユニット化(+7)。全410テスト＋build 緑。方針と移植マップは docs/test-strategy.md。

## v1.5.349 (2026-06-29)

- fix(コマ表): 生徒を移動して移動元の机が0人(レッスン無し)になっても講師名を保持するようにした。executeMoveStudent で空になった移動元机を manualTeacher 扱いに固定し、commit 後の managed 再マージ(mergeManagedWeek の自動割当講師クリア分岐, ScheduleBoardScreen.tsx 2467行付近)で講師名が消えないようにする。入れ替え(swap)は移動元に相手生徒が入り対象外。回帰防止テスト追加(ScheduleBoardScreen.test.ts)。staging(隔離開発環境テスト教室)で同日・別机/別日の移動を実機確認し、移動元の講師(講師A/講師B)が残ることを確認済み。

## v1.5.348 (2026-06-29)

- docs(運用): triage エージェント(.claude/agents/triage.md)に「着手前に必ず曖昧点・未言及の影響点を質問で返す」手順を追加。対象/再現条件/期待挙動の曖昧さに加え、他機能・他教室・保存/QR/自動割振への波及、過去修正の巻き戻し、データ影響、仕様の例外ケースを能動的に点検し、少しでも不明なら AskUserQuestion 等で確認してから起票/着手する。任せる旨の明言時は採用前提を Issue に明記。
## v1.5.347 (2026-06-29)

- docs(監視): docs/runbooks/monitoring.md に UptimeRobot による5分間隔の外部監視セットアップ手順(オーナー作業)を追記。GitHub Actions の15分外形監視と二段構えにする。
- docs(e2e): e2e #35 の調査結果を Issue に記録。失敗は emulator e2e は解消済みで local e2e のみ、根因は(1)削除済み機能(休み欄 v1.5.334)を検証する stale テスト群と(2)headless クリーン状態での前提崩れ。安易に緩めず現行仕様に合わせた更新が必要(別タスク)。
## v1.5.346 (2026-06-29) — lint 負債解消(挙動中立)

- chore(lint): lint エラー96→0(挙動中立)。eslint.config.js で react-refresh/only-export-components を warn 化(開発時専用・実行時影響なし)、no-unused-vars に `^_` 無視を追加(既存の意図的未使用規約を尊重)。地雷の scheduleHtml.ts は no-useless-escape をファイル単位 disable(埋め込みスクリプトのエスケープは意図的・memory 参照で変更厳禁)、gmail/drafts.ts の no-control-regex は意図的 disable。App.tsx/BasicDataScreen.tsx の react-hooks/refs は「最新値を ref に同期」する定番イディオムのため個別 disable。ScheduleBoardScreen.tsx の prefer-const×2、functions の未使用型4件(コンパイル出力不変)、テストの未使用識別子(`_`化)/any→unknown を整理。CI(ci-tests.yml)の lint をブロッキング化し再発防止。unit402/前後build/functions build 緑。
## v1.5.345 (2026-06-29) — Phase3/4: ロールバック手順＋外形監視(アプリ挙動の変更なし)

- docs(運用基盤/Phase3): ロールバック手順書 docs/runbooks/rollback.md(症状別 A=Hosting/B=Functions/C=データ復元・クロス汚染注意)を追加。リリースチェックリストを PR テンプレ(.github/PULL_REQUEST_TEMPLATE.md)に組み込み運用開始。safe-release スキル・CLAUDE.md から参照。
- chore(運用基盤/Phase4): 外形監視を追加。tools/uptime-check.mjs ＋ .github/workflows/uptime-check.yml(15分ごと＋手動)が本番の index/version.json/QR API を確認し、異常時は incident:uptime ラベルの Issue を自動起票(復旧で自動クローズ)＋ワークフロー赤で通知。手順 docs/runbooks/monitoring.md(GitHub スケジュールの限界と UptimeRobot/Cloud Monitoring 併用の推奨も記載)。

## v1.5.344 (2026-06-29) — 保守運営の体制づくり(アプリ挙動の変更なし・運用基盤のみ)

### Phase 1: 役割・課題管理・テストゲート
- chore(運用基盤): 役割エージェント3体(.claude/agents/ の triage / dev-fix / regression-reviewer)を追加。曖昧な報告の整理→修正→回帰検査を分担。
- chore(運用基盤): スキルを追加(regression-guard=回帰防止の実務版 / bug-triage=報告のIssue一本化 / staging-environment=検証環境の使い方)。CLAUDE.md に体制の節を追加。
- chore(運用基盤): GitHub Issue テンプレ(.github/ISSUE_TEMPLATE/ bug_report・feature_request・config)とラベル体系(type/severity/area/status 計15個)を整備。
- chore(CI): テストゲート .github/workflows/ci-tests.yml を追加。push/PR ごとに必須ゲートとして unit(vitest 402件)＋build を実行(約1分・決定的)。lint は既存負債96件のため continue-on-error の参考表示。Playwright e2e(local/Firebaseエミュレータ)は headless CI で18件不安定・18分かかるため workflow_dispatch の手動のみに分離(安定化は Issue #35)。emulator は firebase-tools 要件で Java21。

### Phase 2: 専用 staging 環境(komahyouapp-staging)
- chore(運用基盤): 本番(komahyouapp-prod)と分離した検証用 Firebase プロジェクト komahyouapp-staging を導入。書き込み自由な実機検証環境。.firebaserc に staging エイリアス、オーナー作業手順書 docs/runbooks/staging-setup.md。
- chore(staging): 手動デプロイ CI .github/workflows/deploy-staging.yml。hosting と functions を別ステップに分離(gen2 の 409 が hosting release を巻き込む「Site Not Found」回避)、hosting の「is the current active version」400 を本番同様 benign 成功扱い、functions に STORAGE_BUCKET 注入(本番バケットへのクロス汚染防止)、Java21、gen2 functions に allUsers→run.invoker 付与(本番同等の公開呼び出し=保存/QR の 403 解消・認証は関数内で検証)。
- chore(staging): 検証用の教室ブートストラップ/シード(講師40・生徒150・通常授業240)スクリプト+CI(.github/workflows/staging-bootstrap.yml・staging-seed.yml、functions/scripts/、projectId!=staging なら中断の本番保護)。
- chore(CI): deploy-functions.yml の paths に !functions/scripts/** を追加(staging 専用スクリプトで本番 functions が誤って再デプロイされないように)。
- docs(運用基盤): safe-release スキル(.claude/skills/safe-release)とリリース前チェックリスト(docs/runbooks/release-checklist.md)を追加。staging 実機検証→本番→ライブ検証→ロールバックの流れを制度化。CLAUDE.md から参照。

## v1.5.343 (2026-06-29)

- feat(生徒日程表): 講習の登録ダイアログでも、QRと同じように科目ごとの授業時間(90/60/45分)を選択できるようにした。各科目の希望数の隣に授業時間プルダウンを追加(90=既定、60/45のみ保持)。登録すると subjectDurations として保存され、回数表/講習ストックの授業時間表示(60/45サフィックス)に反映。登録済みは「2 (60分)」のように読み取り表示。通常のみONでプルダウンも無効化。既存のQR提出値は未送信時に保全(消さない)。回帰防止: schedule-student-count-save ハンドラが従来 subjectDurations をメッセージから反映せず既存保全のみだった点を修正し、配線文字列の存在テストを追加(src/utils/scheduleHtml.ts・src/App.tsx・scheduleHtml.test.ts)

## v1.5.342 (2026-06-28)

- fix(盤面): 自動割振ルール「指定時限禁止」の制約違反で、固定の通常授業まで生徒名が赤文字になっていた不具合を修正。「通常講師のみ」と同様、通常授業(lessonType==='regular')は割振り対象でないため違反扱いしない。判定を純粋関数 shouldWarnForbiddenPeriod に切り出し回帰防止テストを追加(src/components/schedule-board/ScheduleBoardScreen.tsx・ScheduleBoardScreen.test.ts)
- fix(生徒日程表): 講習自動割振の後、開いていた生徒日程表タブで「最新表示」を押しても割り振った講習が反映されない(タブを閉じて開き直すと反映される)不具合に対処。「最新表示」は popup→opener の postMessage 往復に依存して取りこぼし/競合が起きうるため、自動割振の確定後に board→popup 方向で日程表popupを1回だけ能動再同期するトリガを追加(往復に依存せず盤面内容と揃える。popup 未表示時は no-op / src/components/schedule-board/ScheduleBoardScreen.tsx)

## v1.5.341 (2026-06-28)

- feat(盤面): 長押しD&D移動中、盤面の端付近(上下左右)へポインタを寄せると盤面が自動スクロールするようにした(画面に表示されていない画面外のコマへも移動できる)。requestAnimationFrame で掴んでいる間だけ回し、端からの距離に応じて速度を可変(外側へ出るほど速い・上限あり)。state を毎フレーム更新せず scrollLeft/scrollTop を直接操作(再描画を増やさない / src/components/schedule-board/ScheduleBoardScreen.tsx)

## v1.5.340 (2026-06-28)

- fix(盤面): 長押しD&D移動中に他の生徒名の上を通ると文字選択(青いハイライト)になり見えづらかった不具合を修正。ドラッグ中の盤面に user-select:none を適用し、掴んだ瞬間に既存の選択を removeAllRanges でクリアするようにした(src/App.css・src/components/schedule-board/ScheduleBoardScreen.tsx)

## v1.5.339 (2026-06-28)

- fix(盤面): 長押しD&Dで生徒を離しても配置されず、再クリックが必要だった不具合を修正。原因はドロップ
  (mouseup)が mousedown 時点の古い executeMoveStudent クロージャ(selectedStudentId=null)を呼んでいたため。
  executeMoveStudent に掴んでいる生徒IDを明示で渡せるようにし、ドロップは安定ラッパ経由で最新クロージャを
  実行するよう変更。離した瞬間に配置が確定する。配置できないコマ(メモ/出席済み/重複等)へ離した場合は選択を
  解除してキャンセル扱いにする(再クリックで配置を残さない / src/components/schedule-board/ScheduleBoardScreen.tsx)

## v1.5.338 (2026-06-28)

- feat: 生徒名の長押しD&D移動を全教室へ展開(featureRollout の studentDragAndDropMove を development-only → all-classrooms。オーナー指示 2026-06-28・回帰テスト更新 / src/utils/featureRollout.ts)
- style: 長押しD&D移動中の画面周囲の青枠を点滅(パルス)させず、移動中ずっと一定で表示し続けるよう変更(src/App.css)

## v1.5.337 (2026-06-28)

- feat: ライブ盤面で生徒名を長押し(約250ms)してから別の机コマへドラッグ&ドロップで移動できる機能を追加(PC マウス専用・開発用教室限定で先行有効)。実移動は既存 executeMoveStudent を再利用し入れ替え/メモ/出席済み/重複/同位置などのブロックを踏襲。移動中は画面周囲に色枠を表示、移動先は純CSS :hover で強調(毎フレーム再描画を増やさない設計)。出席済み生徒はドラッグ不可、Esc/盤面外ドロップでキャンセル(src/components/schedule-board/BoardGrid.tsx, ScheduleBoardScreen.tsx, src/App.css, src/utils/featureRollout.ts)

## v1.5.336 (2026-06-27)

- fix(集団授業): 登録済み中3の集団参加(集団理科/集団社会)・オプションが、起動直後の購読反映で
  一括消失する回帰を恒久修正(本番データ消失。緑が丘5名・日大前2名が同一時刻に {} へ消失を確認)。
  原因は `reflectParentOwnedSubmissionFields`(src/utils/submissionReflection.ts)が空の提出ドキュメント
  ({}・v1.5.335 以前に室長登録した中3の doc は空のまま)で登録済みローカル値を上書き消失させていたため
  (購読 entry は常に `?? {}` で届くので `entry ?? existing` の保全が効かない)。反映を **union(追加のみ・
  削減しない)** に変更し、空 doc が既存を消さないようにした。この経路は countSubmitted=true(提出ロック済み)
  の生徒にだけ走るため保護者が QR で外すことはなく union で安全。これにより v1.5.335 以前の空 doc も
  再登録不要で自己修復する(次回読込で消えなくなる)。回帰防止テスト追加(submissionReflection.test.ts)。

## v1.5.335 (2026-06-27)

- fix(集団授業): 生徒日程表で室長が手動で集団参加をチェックして登録しても「最新表示」/再読込で
  集団参加が消える回帰を修正。原因は登録時に提出ドキュメント(lectureSubmissions)へ集団参加/オプションを
  書き戻しておらず、doc が空のまま購読の反映(doc→ローカル: reflectParentOwnedSubmissionFields)が
  室長の手動設定を空で上書きしていたため(登録解除→登録の経路では doc が空に戻るため特に再発)。
  `markLectureSubmissionDocAsSubmitted` に集団参加/オプションの書き戻しを追加し、生徒 count-save 経路で
  最新ローカル値を渡すよう変更。回帰防止テストを追加
  (src/integrations/firebase/lectureSubmission.ts・src/App.tsx・lectureSubmission.test.ts)。
  ※既に登録済みで集団参加が消えてしまった中3は、一度「登録解除」してから集団をチェックして再登録すると恒久反映される。

## v1.5.334 (2026-06-27)

- feat(生徒日程表): オプション欄機能(休み欄を削除し振替を左詰め＋2列5行のオプション欄/QR提出のチェック
  往復)を開発用教室限定から全教室へ公開。featureRollout の studentScheduleOptionField を
  development-only → all-classrooms に変更し、回帰防止テストを追加(オーナー指示 2026-06-27 /
  src/utils/featureRollout.ts)
  ※「未消化振替も同時に自動割り当て」は v1.5.331 で既に全教室公開済みのため追加変更なし。

## v1.5.333 (2026-06-27)

- style(QR提出ページ): Android の表示補正をオーナー指示で iOS と同じ 幅520+zoom0.7 に変更。ただし
  「出席不可コマの表は現状の全幅のまま」の要望に合わせ、Android のときだけ表(.sub-table-wrap)へ
  逆ズーム(1/zoom)を当てて全幅へ戻す(見出し/科目数/ボタン等の固定pxだけ 0.7 で縮む。iOS は従来どおり
  表も 0.7 のまま)。ネスト zoom+vw の挙動はブラウザ実測で全幅維持を確認
  (src/components/submission/iosViewport.ts・SubmissionPage.tsx)

## v1.5.332 (2026-06-27)

- style(生徒日程表): 振替欄が枠に収まらない問題に対応し、年と曜日を省いて月日+限だけに詰めて表示
  (compactMakeupSourceLabel/compactMakeupDateSlot 追加・講師日程表の振替欄も同様・埋め込みスクリプトの
  正規表現は二重エスケープ必須・回帰テスト追加 / src/utils/scheduleHtml.ts)
- style(QR提出ページ): オプション欄のチェック右の「なし/あり」テキストを削除(編集画面のみ。提出済み閲覧は
  状態表示として維持 / src/components/submission/SubmissionPage.tsx)
- fix(QR提出ページ): Android のボタン/文字が大きすぎる問題に対応。iOS と同じビューポート幅補正方式で
  Android も一様縮小(既定 ANDROID_VIEWPORT_WIDTH=480・vw化の撤回 c4563f6 を踏襲し固定px維持)。
  実機調整用に #/submit-debug をプラットフォーム判別対応にし Android 値も調整・表示
  (src/components/submission/iosViewport.ts・SubmissionPage.tsx・main.tsx)

## v1.5.331 (2026-06-27)

- feat: 未消化講習の自動割振モーダルに「未消化振替も同時に自動割り当てする」チェックボックス(既定OFF)を追加。ONにすると講習を全配置した後、同じ生徒の未消化振替を講習期間内の空きコマへ「振るい順(古い振替元から)」で同一規則で割り振る(src/components/schedule-board/ScheduleBoardScreen.tsx)。開発用教室で実機検証済み
- refactor: 講習・振替の自動割振候補探索を共有コア `findBestAutoAssignCandidate` に統一(規則ロジックの二重管理=ドリフトを防止)。講習側の出力スコアは従来と完全一致(回帰防止)
- test: `buildMakeupAutoAssignPendingItems`(振るい順展開・balance厳守)の単体テストを追加(src/components/schedule-board/ScheduleBoardScreen.test.ts)

## v1.5.330 (2026-06-27)

- docs: 更新リスト `CHANGELOG.md` を新規導入(編集ごとの記録ルールを明文化)
- docs: solo-git-workflow スキルに「編集前のデプロイ済み最新との同期確認」と「更新リスト記載義務」「コミット〜main マージの常時許可」を追記
- docs: CLAUDE.md に上記必須手順へのポインタを追加

---

> これ以前の履歴は git log の `chore(release): vX.Y.Z` コミットを参照
> (CHANGELOG 導入時点のデプロイ済み最新は v1.5.329)。
