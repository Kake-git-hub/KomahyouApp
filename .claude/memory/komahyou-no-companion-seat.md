---
name: 同席不可(生徒と講師の 1 対 1・v1.5.764 で実装・開発用教室とテスト教室で先行)
description: テンプレで置く「同席不可」。印は席ではなく通常授業 1 件(StudentEntry.noCompanion)に付く・判定は noCompanion.ts 1 本・手入力は消さず警告・「この日だけ同席可」・フラグ noCompanionSeat はボタンだけ・確認リスト nc-1〜nc-5・仕様 spec-template-conflict-v2 §11
type: project
---

- **要望(オーナー 2026-12-17)**: 指定の生徒と講師の 1 対 1 を守る。テンプレの生徒セルで「生徒追加」とは別に「同席不可」を置き、その席は盤面で手動も自動割当も不可。印は「生徒に付けたいが科目で違う」→ テンプレの授業 1 件ごと。設計 D1〜D13 は同日承認(計画 `docs/plan-2026-12-17-no-companion-seat.md`・正本 `docs/spec-template-conflict-v2.md` §11)。
- **データの形**: 印は空席ではなく**隣に座っている生徒の授業**に持つ。テンプレ `RegularLessonTemplateStudent.noCompanion` → 行 `RegularLessonRow.noCompanion`(1 人の行だけ) → 盤面 `StudentEntry.noCompanion`。「この日だけ同席可」は `StudentEntry.noCompanionReleased`(手入力の記録)。出欠記録 `StudentStatusEntry` に両方を控える。**席に置く形・DeskLesson/DeskCell の項目にしない**(席の位置は盤面に残らない・「2 席とも空なら lesson を消す」処理で印が消えるため)。
- **判定は `src/components/schedule-board/noCompanion.ts` 1 本**(`isSeatClosedByNoCompanion`・`wouldPlacementBreakNoCompanion`・`findNoCompanionViolationSeats`・`applyTemplateNoCompanionMark`)。ほかの場所で `student.noCompanion` を判定に使わない(写すだけは可)。生徒を席へ置く経路を足したら必ずこれを通す(経路の一覧表は `noCompanionRoutes.test.ts`)。
- **決まり**: 手入力は反映・再マージで消さない・動かさない(同席が残ったら黄色の警告だけ)／休み・振無休・別日移動・休日の日は隣が開く／**出席の間は閉じたまま**／印は手で動かすと一緒に動き、ほかの生徒の居る机へは移せない／講師が替わっても残る／表示は盤面とテンプレ作成の画面(と日程表のコマ組みの机選び)だけ・配布用盤面や PDF や日程表や保護者 QR には出さない。
- **機能フラグ `noCompanionSeat`(development-only)はボタン 4 つだけ**を出し分ける。席を閉じる処理はデータで決まる。Excel の取り込みは生徒セルの `同席不可` をフラグに関係なく印として読む(その文字を書かない限り本番には生まれない)。
- **実装中に Claude が決めた点(§11-6・次の 5 点は 2026-12-17 にオーナーが「このままでよい」と確認)**: 出席でも隣を閉じる／テンプレ編集で生徒を替えたら印を外す／追従(丸ごと振替・時限変更)は印のある生徒を相方の居ない机へ先に置き、運んだ授業からは「この日だけ同席可」を外す／付け替えは閉じた席を見ず手入力を残す／保留の「手入力を採用」は今までどおり(確認文のうえでテンプレの同席不可の生徒を取り下げる)。
- **限界(§11-5-2)**: 未消化振替から置き直した授業には印を引き継がない(D7)／手で動かした写しの印はテンプレで外しても残る／出席の記録になった同席不可の生徒には警告が出ない／自動割当が出席の記録の席そのものへ置ける(前からの問題)。
- 全教室への昇格は確認リスト nc-2〜nc-4（nc-1・nc-5 は 12/23 に OK） の OK を見てオーナーが決める。台帳は `developmentStatusLedger.ts` の no-companion-seat 行。
