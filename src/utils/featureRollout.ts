import type { DevelopmentClassroomIdentity } from './developmentClassroom'
import { isDevelopmentClassroom } from './developmentClassroom'
import { resolveCompanyFeatureDefault, resolveFeatureEnabledByLayers } from './companyFeatureDefaults'
import { getFirebaseBackendConfig } from '../integrations/firebase/config'

// staging 検証環境(komahyouapp-staging)の判定。staging 先行機能は教室IDではなく環境(プロジェクトID)で
// 有効化する(stagingテスト教室は開発用教室IDではないため)。2026-11-08 の全教室昇格(保護者QR・講習の日程公開・
// 講師専用講習・テンプレ差分反映)で development-only / staging-environment のフラグは一旦ゼロになったが、
// 次の先行機能のために判定基盤は残す(featureRollout.test.ts が「先行中のフラグは台帳に載せる」を固定)。
export const STAGING_PROJECT_ID = 'komahyouapp-staging'

export function isStagingEnvironment(projectId?: string): boolean {
  const resolvedProjectId = projectId ?? getFirebaseBackendConfig().projectId
  return resolvedProjectId === STAGING_PROJECT_ID
}

export type FeatureRolloutScope = 'development-only' | 'all-classrooms' | 'staging-environment'

type FeatureRolloutDefinition = {
  scope: FeatureRolloutScope
  description: string
}

export const featureRolloutRegistry = {
  // Validated in 開発用教室 and promoted to every classroom: all classrooms now share the
  // same save flow (retries, immediate progress bar, fallback backup on Firebase failures).
  manualFirebaseSaveStability: {
    scope: 'all-classrooms',
    description: 'Manual save retries and fallback backup download on Firebase failures.',
  },
  // Already promoted to all classrooms.
  scheduleQrPopupBehavior: {
    scope: 'all-classrooms',
    description: 'QR submission behavior in schedule popups (show submitted state and submitted QR).',
  },
  // 生徒日程表: 休み欄を削除し振替授業欄を左に詰め、空いたスペースにオプション欄(2列5行)を追加する。
  // 左列=学年共通のテキスト入力、右列=QR提出のチェック状態。開発用教室で検証後、全教室へ展開済み
  // (オーナー指示 2026-06-27)。
  studentScheduleOptionField: {
    scope: 'all-classrooms',
    description: 'Student schedule: remove absence box, shift makeup left, add 2-col x 5-row option field.',
  },
  // 生徒名を長押し(約250ms)してから掴み、別の机コマへドラッグ&ドロップで移動できる。ライブ盤面の
  // 机ベース生徒(通常/振替/講習)のみ。実移動は既存 executeMoveStudent を再利用(入れ替え/各種ブロック踏襲)。
  // 開発用教室で先行後、オーナー指示で全教室へ展開(2026-06-28)。回帰で development-only へ戻さない。
  studentDragAndDropMove: {
    scope: 'all-classrooms',
    description: 'Long-press drag-and-drop move of a student name between desks on the live board.',
  },
  // 講師を生徒と同様に長押しD&Dして、同一コマ内の別の机へ移動/入れ替えできる。生徒は動かさず机の
  // 「講師ブロック」だけを入れ替える(移動先が空きなら単純移動、講師がいれば入れ替え)。同一コマ限定
  // (別コマへのドロップは無効)。実移動は純関数 computeTeacherMove に集約。開発用教室で先行検証後、
  // オーナー確定(2026-07-09)で全教室へ昇格。回帰で development-only へ戻さない。
  teacherDragAndDropMove: {
    scope: 'all-classrooms',
    description: 'Long-press drag-and-drop move/swap of a teacher between desks within the same slot column.',
  },
  // 日程表コマ組み(spec-student-schedule-dnd): 生徒日程表(別タブ)の授業カードを長押しD&Dで空きコマへ移し、
  // 机選択モーダルで席を選んで盤面の executeScheduleViewMove を呼ぶ。自動割振ルール・警告は無関係(物理的な空きのみ)。
  // staging→本番の開発用教室と段階検証し、オーナー確定(2026-07-09)で全教室へ展開。回帰で staging-environment へ戻さない。
  studentScheduleDndMove: {
    scope: 'all-classrooms',
    description: 'Drag-and-drop lesson move on the generated-HTML student schedule tab (long-press card -> empty slot -> desk picker -> board move).',
  },
  // 別タブ日程表の自動同期(盤面編集をデバウンス約1.5秒で自動反映)＋同期スピナー。コマ組み(別タブD&D)の移動結果を
  // 別タブへ即反映するために必要。2026-06-05 のポップアップ再生成メモリ障害はデバウンス+fingerprintスキップ+表示範囲限定で
  // 緩和済み。staging→開発用教室で検証後、コマ組みと同時に全教室へ展開(オーナー確定 2026-07-09)。回帰で戻さない。
  schedulePopupAutoSync: {
    scope: 'all-classrooms',
    description: 'Auto-sync (debounced) the generated-HTML schedule popup on board edits, with a syncing spinner.',
  },
  // 生徒日程表の「通常回数(予定数)」の括弧内を、テンプレ由来(expectedRegularOccurrences ± 表示調整)から
  // **盤面ベース**(その期間の実績 ＋ その期間の未振替の休み)へ切り替える。オーナー確定 2026-08-05。
  // 定義・移行段取り・仕様上の割り切りの正本は docs/spec-invariants.md INV-05（ここへ複製しない）。
  // ★有効時は増コマの予定側 +1 も同時に止める（盤面から直接数えるため。止めないと1コマで予定が2増える）。
  // ★デプロイした瞬間に既存の通常側 scheduleCountAdjustments を読み捨てるため過去月の数字が動く。
  //   開発用教室で実機確認 → staging → 全教室、の順で昇格する（オーナー確定の段階導入）。
  // 開発用教室で先行(v1.5.471・2026-08-07) → オーナー指示(2026-10-13「全教室に展開して」)で全教室へ昇格。
  // 回帰で development-only へ戻さない(戻すと本番教室の予定数がテンプレ由来へ戻り、過去月の数字がもう一度動く)。
  boardBasedPlannedCount: {
    scope: 'all-classrooms',
    description: 'Student schedule: derive the regular planned count from the board (actual + outstanding absences) instead of template-derived occurrences.',
  },
  // 【INV-01/INV-02】生徒/講師日程表を「盤面そのまま」で描く。オーナー指示「必ず盤面と日程表が
  // そろうようにして」(2026-08-07)。従来の日程表は buildScheduleCellsForRange で通常授業テンプレを
  // 読み直し、盤面を上から重ねて作り直していた。盤面自身はこの作り直しをしないため、ここが
  // **盤面と日程表がズレる唯一の発生源**で、v1.5.471 の「出欠記録のある机がテンプレ足場講師に
  // 奪われる」不具合もここで起きた。
  // ★テンプレの二度読みである点が要点: 日程表へ渡す盤面は ensureWeeksCoverDateRange が
  //   未生成週をテンプレから生成済みなので、再マージを外しても未来週が空白になることはない。
  // ★唯一の体感差: 基本データ(通常授業テンプレ)を直しても、盤面を開いて反映するまで日程表に
  //   出なくなる(＝日程表は常に盤面の写しになる)。
  // ★「テンプレにだけ残る通常授業が日程表に湧く」件は**盤面が正**でオーナー裁定(2026-08-07)。
  // 開発用教室で先行(v1.5.472)→ オーナー確定で全教室へ昇格(2026-08-07)。回帰で development-only へ戻さない。
  boardOnlyScheduleCells: {
    scope: 'all-classrooms',
    description: 'Student/teacher schedule: render the board as-is instead of re-merging the regular-lesson template over it.',
  },
  // 盤面PDF出力の「コマ選択」(plan-2026-09-11-five-requests §5 / docs/spec-schedule-pdf.md §I)。
  // ON: 「PDF出力」でモーダルを開き、曜日×時限のチェック表で選んだコマだけを A3 縦に最大化して出す。
  // OFF: 従来どおりモーダルなしで表示週まるごと即出力する(入口の見え方も従来のまま)。
  // ★初期状態は全選択＝従来と同一出力なので、ON にしても手数が 1 つ増えるだけで結果は変わらない。
  // 用紙は A3 縦固定のまま(オーナー確定 2026-09-11)。開発用教室で先行検証(v1.5.500〜509・確認リスト第1〜5版で
  // 行高さ/文字はみ出し/講師名見切れ/集団行ガイドを是正)したうえで、オーナー指示(2026-09-13「指定コマPDFは完了した
  // ので全教室展開して」)で全教室へ昇格。回帰で development-only へ戻さない。
  boardPrintSelection: {
    scope: 'all-classrooms',
    description: 'Board PDF export: choose which day x slot cells to print (defaults to the whole week = current output).',
  },
  // 講習履歴(docs/plan-2026-09-11-five-requests.md §6 / H-1〜H-4): 生徒日程表タブに「講習履歴」ボタンを出し、
  // 生徒授業台帳(lessonLedgerDays)から出席/休み/振替/予定/未消化を期間指定(最大366日)で一覧する。
  // 台帳はクライアントから直接読めないため callable getStudentLessonHistory を本体が中継する(読み取りのみ)。
  // 新機能はフラグ付きで作る方針(§計画 フラグ表)に従い、まず開発用教室のみで先行検証する。
  // ★2026-11-03 オーナー指示「全教室に出して」で全教室へ昇格(確認 h-1〜h-10 OK)。development-only へ戻すのはオーナー指示があるときだけ。
  //   functions 側(getStudentLessonHistory)は教室メンバー権限の読み取り専用でフラグ判定を持たないので、片側だけ広がる非対称は無い。
  lessonHistory: {
    scope: 'all-classrooms',
    description: 'Student schedule tab: "講習履歴" button and overlay backed by the getStudentLessonHistory callable.',
  },
  // 保護者向け固定QR(docs/spec-parent-portal.md §H / docs/plan-2026-09-11-five-requests.md §7 K-2〜K-6)。
  // ON: 基本データ画面の在籍生徒に「QR」ボタン(表示・印刷・再発行)を出し、保護者からの連絡モーダルを購読する。
  // 教室別オプション基盤(O-1)は保留中のため、まず開発用教室のみで先行検証する(§H 公開順: 開発用→staging→本番1教室→全教室)。
  // ⚠️ サーバー側 functions/src/parentPortal.ts の isParentPortalEnabledForClassroom が**同一の述語**を持つ
  // (OFF の教室では parentPortalApi が 403)。昇格するときは**両側を同時に**変える(片方だけ広げると、QR は出るのに
  // ページが開けない/ページは開けるのに QR が出ない、の非対称になる)。昇格はオーナー確認後。
  // ★検証用教室の判定は登録台帳(workspaceKey + 教室ID)。2026-09-16 までの「教室名が開発用教室」は廃止。
  // ★先行中の scope は `staging-environment`(= staging プロジェクト全教室 ＋ どの環境でも開発用/テスト教室)だった。
  //   `development-only` だと staging の一般教室でボタンが出ず、サーバーだけ許可する非対称になって
  //   §H の「staging 実機で確認」が実行できない(レビュー指摘 2026-09-13)。
  // 開発用教室で先行(v1.5.512〜・確認リスト q-1〜q-7・pq-1・pc-1 OK) → オーナー指示(2026-11-08「開発・テスト教室だけで動いている
  // 機能の 4 件を全教室展開して」)で全教室へ昇格。サーバーの PARENT_PORTAL_BASE_SCOPE も同じ push で 'all-classrooms'
  // (featureRollout.test.ts が字面で突合)。回帰で staging-environment / development-only へ戻さない(戻すと配った QR が 403 になる)。
  parentPortalQr: {
    scope: 'all-classrooms',
    description: 'Basic-data screen: per-student parent portal QR (issue/show/print/reissue) and the parent message notification modal.',
  },
  // 質問への AI 即時回答(docs/spec-developer-report.md §G-7・オーナー指示 2026-09-14「開発用教室にだけ実装」)。
  // ON: 「質問・要望」モーダルで質問を選ぶと注意文が「その場で AI が回答」に変わり、送信後の結果に AI の回答を出す。
  // ★AI を呼ぶかどうかの権威はサーバー(functions/src/questionAiAnswer.ts isQuestionAiAnswerEnabledForClassroom =
  //   検証用教室判定 → 会社既定の 2 段解決。shouldAnswerQuestionWithAi はその結果と「質問 × 確認リスト外」の合成)。
  //   このフラグは表示(注意文・送信中文言・日程表タブの待ち時間)だけを切り替える。昇格するときは**両側を同時に**変える。
  // 開発用教室で先行(v1.5.524〜・2026-10-24 確認リスト qa-ai-5〜7 OK・モデル Haiku 確定) → オーナー指示(2026-10-30「AI回答機能を
  // 全教室に展開して」)で全教室へ昇格。サーバーの QUESTION_AI_ANSWER_BASE_SCOPE も同じ push で 'all-classrooms'(パリティテストが突合)。
  // 回帰で development-only へ戻さない。
  questionAiAnswer: {
    scope: 'all-classrooms',
    description: 'Question/request modal: instant AI answer to questions (Claude API with API key via submitDeveloperReport), all classrooms.',
  },
  // 振替元「休)」表示・振替欄の元起点統一・丸ごと振替/休日設定の記録保持(オーナー確定 2026-09-16)。
  // ON のとき:
  //   - 盤面/配布用盤面の移動元マーカー(moved)のラベルが「移」→「休」になる(記録の中身は moved のまま=INV-06)。
  //   - 別日 D&D に加えて**丸ごと振替**でも振替元の通常授業に移動元記録(moved)を残す。
  //   - **休日設定**が出欠記録を消さず、在庫へ返した配置/出席/振無休を新種別 'holiday'(表示専用)へ変換して残す。
  //   - 生徒日程表が moved/holiday を payload に載せ、振替欄を「元コマ起点」に統一して未配置は「未定」と出す。
  // ★このフラグは**表示と記録の保持**だけを切り替える。在庫会計(INV-06)は ON/OFF で同一(moved/holiday は
  //   どちらも会計対象外)。OFF では payload にも盤面にも新しい記録が生まれないため挙動は従来と完全一致する。
  // ★'holiday' 記録の**会計ガードと表示はフラグに依らず常に有効**(一度 ON で作った記録を OFF に戻しても
  //   正しく無視・表示される)。ここを「フラグ OFF なら holiday を absent と同じに扱う」へ変えてはいけない。
  // 開発用教室で先行(v1.5.539・確認リスト r-1〜r-8 / t-1 OK) → オーナー指示(2026-10-13「全教室に展開して」)で
  // 全教室へ昇格。回帰で development-only へ戻さない。
  transferSourceRestDisplay: {
    scope: 'all-classrooms',
    description: 'Show moved-source / holiday records as 休) with destination, source-origin makeup box with 未定, keep records on whole-day transfer and holiday setting.',
  },
  // 室長による自教室のサーバーバックアップ復元(オーナー確定 2026-09-18・docs/spec-save-restore.md §4-1)。
  // ON: バックアップ/復元画面に「サーバーバックアップから復元(直近3日)」パネルを出す。自教室の時点データを取得 →
  //     画面中央の大きな確認モーダル(復元しても戻らないものを明示) → 画面へ読込 → 室長が保存して確定
  //     (サーバーへ直接書く復元関数は作らない)。パスワード要求は v1.5.549 でやめた(オーナー指示 2026-09-18)。
  // ★教室取り違え防止(2026-06-06 事故)の権威は managerSelfRestore.ts の resolveManagerSelfRestoreGuard
  //   (担当 = 開いている = 復元対象 の 3 者一致)とサーバーの担当教室判定。フラグは入口の表示だけを切り替える。
  // 開発用教室で先行(v1.5.548〜) → 確認リスト s-1〜s-3 OK(2026-09-22・その他欄「機能問題ないので本番へ展開して」)で
  // 全教室へ昇格(v1.5.556)。functions / Firestore ルールは無変更(元から担当教室のみ許可)。回帰で development-only へ戻さない。
  managerSelfRestore: {
    scope: 'all-classrooms',
    description: 'Backup/restore screen: manager restores own classroom from a server auto-backup (last 3 days) behind a large confirmation modal; load to screen, commit by manual save.',
  },
  // 退塾の自動掃除(オーナー確定 2026-09-20 夜・docs/spec-basic-data.md §B・§H・レビュー指摘 2026-09-21)。
  // ON のとき**だけ**次の 2 つが走る:
  //   (a) 盤面の退塾掃除: 「退塾日を過ぎているのに消去開始日(= max(退塾日, 今日[JST]))以降に痕跡が残る生徒」を
  //       盤面が検出し、その痕跡(手で置いた講習・振替・増コマ・体験・手動追加・移動の席と出欠記録)を
  //       確認ダイアログなしで消して commitWeeks する(collectStudentWithdrawSweepTargets →
  //       computeStudentWithdrawSweep)。
  //   (b) 高3卒業の退塾日 自動入力: 4/1 を過ぎた高3の withdrawDate へ 3/31 を実データで入れる
  //       (applyGraduationWithdrawAutoFill)。
  // ★どちらも「室長の確認なしに実データを書き換え、自動保存へ載る」操作なので、まず開発用教室だけで
  //   先行検証する(段階導入・昇格はオーナー確認後)。OFF の教室(本番3教室)は従来どおり
  //   **退塾生徒の通常授業の剥がしだけ**(stripWithdrawnStudentsFromBoardWeek)で、盤面は自動で書き換わらない。
  // ★フラグに依らず**全教室で有効**なもの(ここへ足して広げない): 「退塾生徒」への改名・退塾後の行ロック
  //   (isStudentRowLockedByWithdrawal)・削除の確認文言・Excel 差分取り込みの退塾済み行ガード
  //   (preserveWithdrawnStudentRowsOnImport)・退塾確認モーダルそのもの。
  //   ただし退塾確認モーダルの**本文だけ**はフラグで出し分ける(OFF の教室で「今日以降のコマと記録も消えます」は
  //   事実と違うため。buildStudentWithdrawConfirmation の autoSweepEnabled)。
  // 開発用教室で先行(v1.5.553〜554・確認リスト b-2 / b-3 OK) → オーナー指示(2026-10-13「全教室に展開して」)で
  // 全教室へ昇格。回帰で development-only へ戻さない。
  studentWithdrawAutoSweep: {
    scope: 'all-classrooms',
    description: 'Withdraw auto-sweep: board removes a withdrawn student\'s traces from the sweep start date, and graduated high-school 3rd graders get 3/31 written into withdrawDate.',
  },
  // テンプレ保存の差分反映＋保留(2 行表示)(Issue #72・docs/spec-template-behavior.md §H Q21〜Q33・オーナー確定 2026-09-29
  // 「この機能実装は開発用教室だけで進めて。試用してみて展開するか決めます」)。
  // ON: テンプレ保存が反映日以降を全消去せず、机ごとに突き合わせる(印の無い机だけ置き換え・印のある机は残す／採用／保留)。
  //     机の講師はテンプレに揃える(QR 自動割振り講師・盤面で削除した講師は例外)。反映日以降の休日・抑止・希望回数補正・
  //     手動振替調整は消さず、在庫台帳も触らない(保存で在庫が動かない＝INV-06 拡張)。確認文は件数入り。
  // OFF: 旧方式(上書き＝handleSaveRegularLessonTemplate の既存経路)のまま。ただし保留のある教室は OFF でも第 2 版の経路
  //     (N-1・2026-11-08・resolveTemplateDiffApplyActive。保留が 0 件になった教室だけ旧方式へ戻る)。
  //     旧方式へ戻ると講師の休みと同じ日の移動の印は効かなくなる(休みの机にテンプレの講師が戻る・印は残る。
  //     同じ日に動かした授業は元の時限に重ねて置かれない。inv06-template-pending-rollback.matrix.test.ts C-a・C-b)。
  // ★既に存在する保留データ(templatePendingDesks)の保存・往復・在庫走査は**フラグに依らず常に有効**(Q33-3。
  //   フラグを戻した教室で黙って消さない。transferSourceRestDisplay と同じ流儀)。フラグが切り替えるのは
  //   「保存時に差分反映を使うか」と「保留の解決 UI(第 1 段 B)」だけ。
  // ★全教室への昇格条件(Q33-2)は「確認リスト全 OK／旧版タブが保留を落とすすき間(Q33-1)／regression-reviewer の INV 監査」だった。
  //   第 2 版(docs/spec-template-conflict-v2.md・出自の印と 4 本の規則・講師の休み・丸ごと振替の付け替え)を開発用/テスト教室で
  //   v1.5.689〜v1.5.710 まで試用し、確認リスト(tp-*・v2-*・se-*・mg-*)がすべて OK → オーナー指示(2026-11-08「開発・テスト教室だけで
  //   動いている機能の 4 件を全教室展開して」)で全教室へ昇格。Q33-1 は版が揃うまでの一時的なすき間なので、反映後の
  //   ハードリロード(室長への案内)で潰す。N-1(フラグを戻したときの保留の保護)は 2026-11-08 に塞いだ(保留のある教室は
  //   OFF でも第 2 版の経路＝データで決まる方式)。
  //   回帰で development-only へ戻さない(戻すと本番教室のテンプレ保存が上書き方式へ戻る。保留の残る教室は解消まで第 2 版のまま)。
  templateDiffApply: {
    scope: 'all-classrooms',
    description: 'Template save applies per-desk diffs (replace unmarked desks, keep/adopt/pend marked desks as 2-row pending) instead of overwriting everything on/after the effective date.',
  },
  // 週単位の分割保存(docs/spec-save-restore.md §9・段階 B 2026-10-28): サーバーが教室データを目次＋部品(core/board/週)に分けて書く。
  // ★権威は**サーバー**(functions/src/snapshotStorageFormat.ts isWeeklySplitSnapshotStorageEnabledForClassroom・書く形式の選択にだけ使う)。
  //   クライアントはこのフラグを見ない(読んだ文書が分割形式かどうかだけで振る舞う・§9-7-1)。ここに置くのは進行中テーマ台帳
  //   (developmentStatusLedger)の整合テストと「段階がどこか」を 1 か所で読めるようにするため。scope はサーバーの
  //   WEEKLY_SPLIT_SNAPSHOT_BASE_SCOPE と同じ値にする(functions/src/snapshotStorageFormat.test.ts が突合)。
  // ★一方通行: 分割形式になった教室はフラグ OFF でも旧形式へ戻らない。開発用教室で先行(v1.5.654・2026-10-28 に移行と QR 取り込みを確認)
  //   → オーナー指示(2026-10-28「staging は確認しなくていいので、問題なければ本番環境へ全教室展開して」)で全教室へ昇格(v1.5.656・
  //   staging と日大前校だけの段は省略)。回帰で development-only / staging-environment へ戻さない(戻すと新しく移る教室が止まる)。
  weeklySplitSnapshotStorage: {
    scope: 'all-classrooms',
    description: 'Server writes classroom snapshots as a manifest plus per-week parts (1MiB document limit fix); the server predicate is authoritative.',
  },
  // 週単位の分割保存 段階 C(docs/spec-save-restore.md §9-4・docs/plan-2026-12-04-weekly-split-delta-save.md・2026-12-04):
  // 端末が「変わった部品だけ」送る(partsSave)。ON の教室の保存は台帳と比べて違う部品だけ送り、食い違い・非対応のときは
  // 送り直す/従来の形(payload 全体)へ切り替える(src/integrations/firebase/snapshotPartsSaveRequest.ts)。
  // OFF: 従来の形のまま。★権威はクライアント(サーバーは v1.5.742 から全教室で partsSave を受けられる)。
  // 開発用教室・テスト教室で先行(v1.5.743・オーナー了承 2026-12-04「開発用教室から始める」) → 2026-12-23 に tools/save-attempts-report.mjs
  //   (開発用教室・2026-12-04 以降)が終了コード 0(対象の差分 19 件・最大 77KB・保存の通信の合計の中央値 1302ms・失敗 0)、
  //   オーナー指示(2026-12-23「仕組みの改善は全部やりたい」)で全教室へ昇格。旧形式・初回保存・非対応のときは従来の形へ自動で切り替わる。
  //   回帰で development-only へ戻さない(止めるときは tools/feature-flag-rollback.mjs・データはどちらの形で送っても同じ)。
  weeklySplitDeltaSave: {
    scope: 'all-classrooms',
    description: 'Client sends only changed snapshot parts (partsSave delta) with resend/fallback to the full legacy payload.',
  },
  // 講習の自動割振を「ほかの講習期間」へも広げる(docs/spec-auto-assign-rules.md「ほかの講習期間への割振」・
  // docs/plan-2026-12-04-lecture-cross-session-auto-assign.md・オーナー決定 2026-12-04)。
  // ON: 未消化講習のモーダルにチェック「ほかの講習期間にも割り振る（講習名…）」を出す(既定 OFF・開くたび OFF)。入れたときだけ、
  //   その生徒が出席不可日だけ(希望コマ 0)を提出したほかの講習の期間も候補にする(コマは元の講習の分のまま・在庫は触らない)。
  // OFF: チェックを出さない(自動割振は今と完全に同じ)。★盤面の警告「講習期間内割振」の緩和はフラグに関係なくデータで決まる
  //   (lectureCrossSessionAssign.ts の 1 本・INV-09)。オーナー決定 4「まず開発用教室・テスト教室で出し、確認リストが OK になってから全教室へ」→ 2026-12-04 lx-1 OK で全教室へ昇格。
  lectureCrossSessionAutoAssign: {
    scope: 'all-classrooms',
    description: 'Lecture auto-assign modal: optional checkbox to also place lecture stock into other sessions where the student submitted only unavailable slots.',
  },
  // 講習の日程公開トグル(docs/spec-special-session-submission.md §B-2 / docs/spec-parent-portal.md §0-8・オーナー確定 2026-11-03)。
  // ON: 特別講習データの各講習に「日程: 非公開／公開」トグルを出し、新しく作る講習は非公開で始める。
  //   非公開の間は提出用QRに講習コマを載せず(提出前・提出後とも)、提出後の画面では組まれたコマを隠す。
  //   保護者QRは公開中の講習の講習コマだけを出す(サーバーはスナップショットの schedulePublished を読む)。
  // OFF: トグルを出さず、すべての講習を公開として扱う(従来どおり)。
  // ★保護者QR(parentPortalQr)と同じ scope にそろえる(staging の一般教室でもトグルを押せないと、保護者QRの講習表示を確かめられない。
  //   schedulePublish.test.ts が突合)。開発用教室で先行(v1.5.681〜・確認リスト lp-1〜lp-6 OK) → オーナー指示(2026-11-08)で
  //   保護者QRと同じ push で全教室へ昇格。新しく作る講習は非公開で始まる。既存の講習(項目なし)も 2026-11-08 オーナー指示
  //   「本番教室のすでに作成済みの特別講習をすべて非公開にして」で非公開扱いへ改めた(isSpecialSessionSchedulePublished)。
  //   室長には「新しい講習は『保護者への公開』を押すまで提出用QR・保護者QRに日程が出ない」と案内する。
  //   回帰で staging-environment へ戻さない(戻すとトグルが消え、非公開のまま作った講習を公開に戻せなくなる)。
  lectureSchedulePublishToggle: {
    scope: 'all-classrooms',
    description: 'Special-session data: per-session schedule publish toggle (hide lecture lessons from submission QR / parent portal until published).',
  },
  // 講師専用の特別講習(docs/spec-special-session-submission.md §B-3・オーナー確定 2026-11-03「生徒側から全部隠す」)。
  // ON: 特別講習の作成欄に「講師専用」チェックを出す。チェックして作った講習は生徒日程表・生徒の提出用QR・保護者QR・講習回数に出さず、
  //   講師日程表と講師の提出用QRだけに出す。
  // OFF: チェックを出さない(項目も付けない)。★隠す処理はデータ(SpecialSessionRow.teacherOnly)だけで決まり、フラグに依らない
  //   (フラグを戻した教室でも、講師専用で作った講習が生徒側へ急に出てこないようにする)。
  // サーバー側(保護者QR)はスナップショットの teacherOnly を読むだけで、フラグの判定は持たない。
  // 開発用教室で先行(v1.5.685・確認リスト to-1/to-2 OK) → オーナー指示(2026-11-08)で全教室へ昇格。
  // 回帰で staging-environment へ戻さない(戻すと作成欄のチェックが消える。作成済みの講師専用講習はデータで隠れ続ける)。
  teacherOnlySpecialSession: {
    scope: 'all-classrooms',
    description: 'Special-session data: "teacher only" checkbox at creation (hide the session from student schedule, student QR, parent portal and lecture counts).',
  },
  // 学年ごとの講習期間(docs/spec-special-session-submission.md §A-2・docs/plan-2026-12-04-lecture-grade-periods.md・オーナー確定 2026-12-04)。
  // ON: 特別講習の作成・編集欄に折りたたみ「学年ごとに期間を変える」を出す(講師専用の講習には出さない)。
  // OFF: 欄を出さない。★読む側(一覧・Excel・未消化講習・警告・QR・日程表)はフラグを読まずデータ(studentBasePeriod / gradePeriods)で決まる
  //   (フラグ OFF の教室でも、項目のある講習を編集保存して項目を落とさない)。
  // 開発用教室・テスト教室で先行 → 確認リスト OK → 春期講習を作る前(目安 2 月中旬)に全教室。
  lectureGradePeriods: {
    scope: 'development-only',
    description: 'Special-session data: optional per-grade lecture periods in the create/edit form (readers follow the session data, not this flag).',
  },
  // 同席不可(生徒と講師の 1 対 1・docs/spec-template-conflict-v2.md §11・オーナー確定 2026-12-17)。
  // ON: テンプレ作成の空き席に「同席不可」を置くボタンと、盤面の閉じた席の「この日だけ同席可にする」ボタンを出す。
  // OFF: ボタンを出さない。★席を閉じる判定はデータ(生徒の項目 noCompanion)だけで決まりフラグを読まない
  //   (フラグ OFF の教室でも、印のあるデータの席は閉じたまま)。印を持つデータは開発用教室・テスト教室にしか生まれない。
  noCompanionSeat: {
    scope: 'development-only',
    description: 'Template editor "no companion" mark button and the board per-day release button. Seat blocking itself is data-driven.',
  },
} as const satisfies Record<string, FeatureRolloutDefinition>

export type FeatureRolloutKey = keyof typeof featureRolloutRegistry

/** 全教室から戻したときの記録 1 件(tools/feature-flag-rollback.mjs が書く・docs/runbooks/feature-flag-rollback.md)。 */
export type FeatureRollbackRecord = { from: 'all-classrooms'; to: FeatureRolloutScope; date: string; reason: string }

// ★戻しの記録(2026-11-08・全教室展開週の戻し準備)
//   意図した戻しだけがここに載る。昇格を固定するガードテストは scope を直接 'all-classrooms' と比べず、
//   resolveExpectedFeatureScope(key)(= 記録があればその戻し先・無ければ 'all-classrooms')と比べる。
//   うっかり scope を変えた事故は記録が無いのでガードテストが落ちる(事故検出の目的は保つ)。
//   ON へ戻すときは scope を all-classrooms に戻し、この記録を消す(保護者QRはサーバー側 PARENT_PORTAL_BASE_SCOPE も)。
//   書き換えは tools/feature-flag-rollback.mjs が行う(1 行 1 フラグ・この波括弧の中だけ)。
export const FEATURE_ROLLBACKS: Partial<Record<FeatureRolloutKey, FeatureRollbackRecord>> = {}

/** 範囲の広さの順(狭い → 広い)。development-only ⊂ staging-environment ⊂ all-classrooms(isFeatureScopeEnabled と同じ包含)。 */
export const FEATURE_ROLLOUT_SCOPE_ORDER: readonly FeatureRolloutScope[] = ['development-only', 'staging-environment', 'all-classrooms']

/** 範囲の広さを比べる。a が狭ければ負・同じなら 0・広ければ正(例: 保護者QRの範囲 ≦ 講習の公開の範囲 を確かめる)。 */
export function compareFeatureRolloutScope(a: FeatureRolloutScope, b: FeatureRolloutScope): number {
  return FEATURE_ROLLOUT_SCOPE_ORDER.indexOf(a) - FEATURE_ROLLOUT_SCOPE_ORDER.indexOf(b)
}

/** ガードテストが期待する scope の権威関数。戻しの記録があればその戻し先、無ければ全教室。 */
export function resolveExpectedFeatureScope(key: FeatureRolloutKey): FeatureRolloutScope {
  return FEATURE_ROLLBACKS[key]?.to ?? 'all-classrooms'
}

// 純粋なスコープ判定(テスト用に環境を引数で受ける)。staging-environment は staging プロジェクトで
// 全教室有効、それ以外の環境では開発用教室のみ(ローカル/開発用教室での動作検証を可能にするため。
// 本番3教室では無効のまま)。
export function isFeatureScopeEnabled(
  scope: FeatureRolloutScope,
  context: { isStaging: boolean; isDevelopmentClassroom: boolean },
): boolean {
  if (scope === 'all-classrooms') return true
  if (scope === 'staging-environment') return context.isStaging || context.isDevelopmentClassroom
  return context.isDevelopmentClassroom
}

// ⚠️ 2026-09-16 以降、検証用教室の判定は **教室ID**(会社=workspace ごとの登録台帳
// src/utils/developmentClassroomRegistry.ts)で行う。呼び出し側は必ず `id` を渡すこと
// (`{ name }` だけを渡すと development-only 機能が開発用教室でも無効になる)。
// workspaceKey は既定で現在の接続先。テストからは第3引数で明示する。
//
// ★2 段解決(2026-09-18・Phase 1 T1-2・docs/spec-multi-tenant.md §11): 基本スコープ → 会社既定。
//   会社既定はコア台帳 src/utils/companyFeatureDefaults.ts を (workspaceKey, featureKey) で引く(行が無ければ
//   基本スコープのとおり = 従来と同じ)。段の適用順は resolveFeatureEnabledByLayers 1 か所に集約し、
//   サーバー側述語(functions/src/parentPortal.ts・questionAiAnswer.ts)も同じ関数(sync-shared の複製)で解決する。
//   3 段目(教室別上書き O-1)は再開しない(FeatureLayerInput.classroomOverride は予約のみ)。
export function isFeatureEnabledForClassroom(
  featureKey: FeatureRolloutKey,
  classroom: DevelopmentClassroomIdentity | null | undefined,
  workspaceKey: string = getFirebaseBackendConfig().workspaceKey,
) {
  const feature = featureRolloutRegistry[featureKey]
  return resolveFeatureEnabledByLayers({
    scopeEnabled: isFeatureScopeEnabled(feature.scope, {
      isStaging: isStagingEnvironment(),
      isDevelopmentClassroom: isDevelopmentClassroom(classroom, workspaceKey),
    }),
    companyDefault: resolveCompanyFeatureDefault(workspaceKey, featureKey),
  })
}
