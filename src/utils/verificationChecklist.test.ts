// 開発用教室の確認リスト(2026-09-12)の回帰防止テスト。
// パネルは開発用教室でしか出ないが、書式・下書き・分割は純関数なのでここで固定する。

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import { CHECKLIST_PREP_ITEM_IDS } from '../components/schedule-board/checklistPrep'
import { DEVELOPER_REPORT_NOTE_LIMIT } from './developerReport'
import {
  VERIFICATION_CHECKLIST,
  VERIFICATION_CHECKLIST_COLLAPSED_STORAGE_KEY,
  buildVerificationChecklistMarkdown,
  buildVerificationChecklistMarker,
  buildVerificationChecklistReportNotes,
  countVerificationChecklistProgress,
  createEmptyVerificationChecklistDraft,
  getVerificationChecklistEntry,
  parseVerificationChecklistDraft,
  resolveVerificationChecklistText,
  resolveChecklistPrepFactTokens,
  listChecklistPrepFactTokenKeys,
  CHECKLIST_PREP_FACT_DEFAULTS,
  CHECKLIST_PREP_FACT_TOKEN,
  serializeVerificationChecklistDraft,
  setVerificationChecklistEntry,
  setVerificationChecklistMemo,
  setVerificationChecklistOtherNotes,
  verificationChecklistStorageKey,
  VERIFICATION_CHECKLIST_ATTACHMENT_MAX_BYTES,
  VERIFICATION_CHECKLIST_ATTACHMENT_MAX_PER_ITEM,
  VERIFICATION_CHECKLIST_ATTACHMENT_MAX_TOTAL,
  VERIFICATION_CHECKLIST_ATTACHMENT_TOTAL_MAX_BYTES,
  addVerificationChecklistAttachment,
  collectStaleVerificationChecklistDraftKeys,
  buildVerificationChecklistReportAttachments,
  getVerificationChecklistAttachments,
  removeVerificationChecklistAttachment,
  type VerificationChecklistItem,
  selectVerificationChecklistItems,
  VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS,
  findVerificationChecklistPrepStepIndex,
  VERIFICATION_CHECKLIST_PROCESSED_REPORT_IDS,
  VERIFICATION_CHECKLIST_STUDENT_PLACEHOLDER,
  buildVerificationChecklistItemReportNote,
  buildVerificationChecklistOtherNotesReportNote,
  buildVerificationChecklistItemReportAttachments,
  markVerificationChecklistItemSent,
  clearReworkedVerificationChecklistEntries,
  resolveVerificationChecklistItemSendState,
} from './verificationChecklist'
import { featureRolloutRegistry, resolveExpectedFeatureScope } from './featureRollout'

// 書式・進捗のテストは版ごとに変わる実項目に依存させない(第4版で項目が p-2/p-3 だけになり壊れたため固定の項目一覧を使う)。
const FIXTURE_ITEMS: VerificationChecklistItem[] = [
  { id: 'c-1', area: '確認リスト', title: 'あ', steps: ['あ'], introducedIn: 'v1.5.506' },
  { id: 'p-2', area: 'PDF', title: 'い', steps: ['い'], introducedIn: 'v1.5.502' },
  { id: 'p-3', area: 'PDF', title: 'う', steps: ['う'], introducedIn: 'v1.5.502' },
  { id: 'h-2', area: '日程表', title: 'え', steps: ['え'], introducedIn: 'v1.5.502' },
  { id: 'h-8', area: '日程表', title: 'お', steps: ['お'], introducedIn: 'v1.5.506' },
  { id: 'p-11', area: 'PDF', title: 'か', steps: ['か'], introducedIn: 'v1.5.506' },
]

function draftWith(entries: Array<[string, 'ok' | 'needs-fix', string?]>, otherNotes = '') {
  let draft = createEmptyVerificationChecklistDraft()
  for (const [id, status, memo] of entries) {
    draft = setVerificationChecklistEntry(draft, id, { status, memo: memo ?? '' })
  }
  return otherNotes ? setVerificationChecklistOtherNotes(draft, otherNotes) : draft
}

const byIdOf = <T extends { id: string }>(items: readonly T[]) => new Map(items.map((item) => [item.id, item]))

describe('確認リストの項目定義', () => {
  it('id が一意', () => {
    const ids = VERIFICATION_CHECKLIST.items.map((item) => item.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('全項目が版(introducedIn)と手順を持つ', () => {
    for (const item of VERIFICATION_CHECKLIST.items) {
      expect(item.introducedIn, item.id).toMatch(/^v\d+\.\d+\.\d+$/u)
      expect(item.steps.length, item.id).toBeGreaterThan(0)
      // 第16版(オーナー指示 2026-09-17「手順が多すぎて大変」): 操作は少なく・見るところは最大 4 つ。
      // 第120版(2026-11-07): 準備は操作の手順の 1 つにしたので、操作は 3 個まで。
      expect(item.steps.length, `${item.id} の操作が多すぎる`).toBeLessThanOrEqual(3)
      expect(item.check?.length ?? 0, `${item.id} の見るところが多すぎる`).toBeLessThanOrEqual(4)
      for (const line of item.steps) expect(line, item.id).not.toContain('\n')
      for (const line of [...item.steps, ...(item.check ?? [])]) expect(line.trim(), item.id).not.toBe('')
      expect(item.title.trim(), item.id).not.toBe('')
      expect(item.area.trim(), item.id).not.toBe('')
    }
  })

  // 第62版(2026-10-17・オーナー指示「確認リストの日本語が難しいのでもっとわかりやすくして」): 開発の内輪の言葉を文面へ戻さない。
  // 画面にある文字(ボタン名・メッセージ)は「」で引用してそのまま書いてよいので、「」の中は検査から外す。
  it('文面に内輪の言葉(盤面・四択・モーダル・確認文・実機・突き合わせ・上段/下段)を使わない(「」で引いた画面の文字は除く)', () => {
    const jargon = /盤面|四択|モーダル|確認文|実機|突き合わせ|上段|下段/u
    for (const item of VERIFICATION_CHECKLIST.items) {
      for (const line of [item.title, ...item.steps, ...(item.check ?? [])]) {
        const outsideQuotes = line.replace(/「[^「」]*(?:「[^「」]*」[^「」]*)*」/gu, '')
        expect(outsideQuotes, `${item.id}: ${line}`).not.toMatch(jargon)
      }
    }
  })

  it('文面が名指しする別の項目(q-3・tp-48 など)は、今のリストに実在する(外した項目を前提にしない)', () => {
    const ids = new Set(VERIFICATION_CHECKLIST.items.map((item) => item.id))
    for (const item of VERIFICATION_CHECKLIST.items) {
      for (const line of [item.title, ...item.steps, ...(item.check ?? [])]) {
        for (const match of line.matchAll(/\b(q|tp|sr|c)-(\d+)\b/gu)) expect(ids, `${item.id} が ${match[0]} を参照`).toContain(match[0])
      }
    }
  })

  it('第115版(2026-11-06)で足した退塾取消の確認 wc-1・wc-2 は、第116版(2026-11-07・受付 20261107-015755482〜)で OK として外した', () => {
    const byId = new Map(VERIFICATION_CHECKLIST.items.map((item) => [item.id, item]))
    for (const id of ['wc-1', 'wc-2']) {
      expect(byId.has(id), id).toBe(false)
      expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS, id).not.toContain(id)
    }
    // OK 済みを外して項目を書き換えたので、次にデプロイされる版へ上げた(第116版)。
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
  })

  it('第75版(2026-10-25・v1.5.639): 休日設定した振替元の追従(Q40-2・決定記録 45)で tp-49 の確認を書き換えた(tp-48 は第83版で OK 済みとして外した)', () => {
    const byId = new Map(VERIFICATION_CHECKLIST.items.map((item) => [item.id, item]))
    // 旧「休日なら未消化に 1 件だけ」はオーナー承認で撤回(休みにする前と同じ)。第76版(決定記録 48): 満席は未消化ではなく同じ机の下段(保留)へ。
    // 第97版(2026-11-01・決定記録 51): tp-49 はテスト教室 OK で外し、満席の形(上の行＝テンプレの振替／下の行＝手入力)の tp-68 に置き換えた。
    expect(byId.has('tp-49')).toBe(false)
    // 第110版(2026-11-05・第 2 版): 満席の押し出し(tp-68)と丸ごと振替の追従(tp-51)は形そのものが無くなった(付け替え方式 v2-4)ので外した。
    for (const id of ['tp-68', 'tp-51']) { expect(byId.has(id), id).toBe(false); expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS, id).not.toContain(id) }
  })

  it('第84版(2026-10-27・v1.5.653・受付 20261027-144006023-5e34fa4b): OK の 7 件を外し、tp-51・sc-2・tp-64 を書き換え、tp-65(テスト教室にも)・hd-1(開発用教室だけ)を足して版を上げる', () => {
    const ids = VERIFICATION_CHECKLIST.items.map((item) => item.id)
    for (const okId of ['sc-1', 'sc-3', 'tx-1', 'tp-61', 'tp-48', 'tp-62', 'tp-63']) expect(ids, okId).not.toContain(okId)
    for (const okId of ['sc-1', 'sc-3', 'tx-1', 'tp-61', 'tp-48', 'tp-62', 'tp-63']) expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS, okId).not.toContain(okId)
    const byId = new Map(VERIFICATION_CHECKLIST.items.map((item) => [item.id, item]))
    // tp-51 要改善(同じコマ内の科目変更で移した先の生徒が消える)→ 同じ机・同じ席で科目が入れ替わる確認へ → 第110版で外した(第 2 版 v2-4)。
    expect(byId.has('tp-51')).toBe(false)
    // sc-2: 机の途中で「…」切れ → 入りきらない机は「他N件」。
    // tp-65: 丸ごと振替で移した先の席のメモを残す(テスト教室にも出す)。
    // 第109版(2026-11-05): tp-65 は OK(受付 20261104-230323681-65226940)で外した。
    expect(byId.has('tp-65')).toBe(false)
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('tp-65')
    // hd-1(休日には生徒を置けない・開発用教室だけ)は 2026-10-30 にオーナー OK → 外した(第93版)。
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('hd-1')
  })


  // 第88〜89版の ab-1〜ab-4(自動バックアップの教室別化)・第82/83/84版の ed-1・ed-2・hd-1 は 2026-10-30 に OK → 外した(第92〜93版)。
  it('第86版(2026-10-28・v1.5.653 据え置き): 分割保存の確認 sp-1(段階 A)・sp-2 / sp-3(段階 B・受付 20261028-032942134-2f5ab955)は OK で外した', () => {
    const ids = VERIFICATION_CHECKLIST.items.map((item) => item.id)
    for (const okId of ['sp-1', 'sp-2', 'sp-3']) expect(ids, okId).not.toContain(okId)
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
  })

  // 第80版の sc-2(操作痕跡の上限)は 2026-10-30 に Claude が丸ごと振替の記録を読んで OK → 外した(第91版)。
  it('第78版(2026-10-26・v1.5.644)〜第114版で書き換えてきた tp-64(講師欄の緑・講師と生徒の別々の採用)は、第116版(2026-11-07)で OK として外した', () => {
    expect(VERIFICATION_CHECKLIST.items.find((entry) => entry.id === 'tp-64')).toBeUndefined()
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('tp-64')
    // 準備の処理(checklistPrep.ts の planTp64)は残し、同じ形を使う mn-1・tp-66 の「準備する」が使う(下の「準備する」の describe で固定)。
  })

  it('第77版(2026-10-26・v1.5.643・決定記録 46): 時限を変えたときの追従は OK 済み → 第110版で tp-51 ごと外した(第 2 版では付け替え v2-4)', () => {
    expect(VERIFICATION_CHECKLIST.items.find((entry) => entry.id === 'tp-51')).toBeUndefined()
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('tp-51')
  })

  it('第76版(2026-10-25・v1.5.641・決定記録 48): 押し出された授業を保留(下段・緑)で残す。tp-49 を「満席なら下段へ」に書き換えた(tp-62・tp-63 は第83版で OK 済みとして外した)', () => {
    const byId = new Map(VERIFICATION_CHECKLIST.items.map((item) => [item.id, item]))
    // 第97版(2026-11-01・決定記録 51): tp-49 はテスト教室 OK で外し、満席の形は tp-68(上の行＝テンプレの振替／下の行＝手入力)へ。
    expect(byId.has('tp-49')).toBe(false)
    // 第110版: tp-68 も外した(第 2 版では押し出しが無い)。
    expect(byId.has('tp-68')).toBe(false)
  })

  it('第73版(2026-10-24・v1.5.635 据え置き): 結果待ちの項目は理由を「詳細」で読む書き方(tp-61 は第83版で OK 済みとして外した)', () => {
    // 確認の画面の本文は 1 行になったので、結果待ちの項目が「確認の画面に「…」が出る」と案内していない(理由は「詳細」の中)。
    for (const entry of VERIFICATION_CHECKLIST.items) {
      for (const line of [...entry.steps, ...(entry.check ?? [])]) expect(line, entry.id).not.toContain('確認の画面に「')
    }
  })

  it('第72版(2026-10-24・v1.5.635 据え置き): 受付 20261024-062027562-37618588 で OK の 12 件と、確認不要とされた AI 回答の 23 問 qa-q01〜qa-q23 を外す', () => {
    const ids = VERIFICATION_CHECKLIST.items.map((item) => item.id)
    for (const okId of ['qa-ai-5', 'qa-ai-6', 'qa-ai-7', 'tb-1', 'q-1', 'q-2', 'q-3', 'q-4', 'q-5', 'q-6', 'tp-15', 'q-7']) expect(ids, okId).not.toContain(okId)
    // その他欄「質問への AI 自動回答(20 問)は確認リストからの確認は不要」: 23 問は評価ワークフロー(functions/src/questionAiEvalCases.ts)だけが持つ。
    expect(ids.filter((id) => id.startsWith('qa-'))).toEqual([])
    expect(VERIFICATION_CHECKLIST.items.filter((item) => item.area.startsWith('質問への AI 自動回答'))).toEqual([])
    // 残りはテスト教室の結果待ちだけ(開発用教室にも同じものが出る)。
    // 第88版(2026-10-29): ab-1/ab-2(自動バックアップの教室別化・開発用教室だけ)を足した。
    // 第93版(2026-10-30): 開発用教室だけの項目(ed-1・ed-2・hd-1)も OK → 残りはテスト教室にも出す項目だけ。
    // 第94版(2026-10-30): 開発ダッシュボードの確認 d-5 だけは開発用教室だけ。第95版(同日): AI 回答の全教室展開の確認 ai-1 も開発用教室だけ。
    // vc-1(2026-11-03・項目ごとの送信と両教室の送信済み表示)も開発用教室だけ。
    // 第98版(2026-11-03): 講習の日程公開の確認 lp-1〜lp-4 も開発用教室だけ(保護者QRは開発用教室と staging だけの機能)。
    // 第104版(2026-11-03): d-5・ai-1 を外し、開発用教室だけの d-6・d-7・sc-4・bk-1 を足した。
    // 第105版(2026-11-03): vc-1・d-6・d-7・sc-4・bk-1 は OK で外し、開発用教室だけの qr-1・sc-5・fm-1・d-8・dv-1 を足した。
    // 第106版(2026-11-03): qr-1・sc-5・fm-1・d-8・dv-1・tb-2 も OK で外した(残る開発用教室だけの項目は qs-2・lp-6)。
    // 第107版(2026-11-03): qs-2・lp-6 は OK で外した。保護者QRの黄色い枠の確認 pq-1 と講師専用の講習の確認 to-1・to-2 は開発用教室だけ。
    // 第108版(2026-11-03): pq-1・to-1・to-2 は OK で外した。保護者用QRの名刺サイズ印刷の確認 pc-1 は開発用教室だけ。
    // 第109版(2026-11-05): pc-1 は OK(受付 20261104-225226706-9e21e4df)で外した。残りはテンプレ関係だけ(テスト教室にも出す)。
    // 第111版(2026-11-05): 退塾取消の確認 wc-1・wc-2 は開発用教室だけ(テスト教室には出さない)。第116版(2026-11-07): wc-1・wc-2 は OK で外した。
    // 第118版(2026-11-07): 同じ日に同じ科目 2 コマの不具合の確認 sd-1・sd-2 は開発用教室だけ。
    // 第120版(2026-11-07): 確認リストの書き方(操作 → 確認)の確認 c-8 は開発用教室だけ。
    // 第128版(2026-11-08): 4 機能の全教室展開を本番の教室で見るだけの pr-1〜pr-3 は開発用教室だけ(本番の教室名が出るのでテスト教室には出さない)。
    // 第129版(2026-11-08): 作成済みの講習が非公開になったことを本番の教室で見る pr-4 も開発用教室だけ。
    // 第130版(2026-11-09): 自動処理を操作痕跡に残す確認 tr-1 も開発用教室だけ(記録は Claude がツールで読む)。
    // 第131版(2026-11-10): 先の反映日のテンプレがあっても手入力が講師の机から動かない確認 tf-1 も開発用教室だけ。
    // 第132版(2026-11-10): 手入力が講師について行く確認 tf-2 も開発用教室だけ。
    // 第133版(2026-11-10): 手で置いた講師とテンプレの同じ講師が 1 机にまとまる確認 tf-3 も開発用教室だけ。
    // 第134版(2026-11-11): 講師を替えた机の講師がテンプレにいれば生徒と一緒に残る確認 tf-4 も開発用教室だけ。
    // 第135版(2026-11-11・v1.5.723 で入る・版は v1.5.711 据え置き＝項目を足しただけ): 休みにした講師を同じコマの別の机に置くと休みが解除される確認 rs-1 も開発用教室だけ。
    // 第136版(2026-11-11・v1.5.728 で入る・版は v1.5.711 据え置き＝項目を足しただけ): 振替の生徒が居る日の休日 → 読み込み直し → 解除の確認 hd-1(Issue #86)も開発用教室だけ。
    // 第137版(2026-11-11・v1.5.729 で入る・版は v1.5.711 据え置き＝項目を足しただけ): テンプレ保存の確認画面の文が講師欄の講師と合っている確認 te-1 も開発用教室だけ。
    // 第138版(2026-11-12・v1.5.732 で入る・版は v1.5.711 据え置き＝項目を足しただけ): 丸ごと振替で同じ講師が 2 机にならない確認 wd-1(Issue #87)も開発用教室だけ。
    // 第140版(2026-11-14・v1.5.735 で入る・版は v1.5.711 据え置き＝項目を足しただけ): 保護者用QRの全員分印刷の確認 pc-2 も開発用教室だけ。
    // 第141版(2026-11-15・v1.5.736 で入る・版は v1.5.711 据え置き＝項目を足しただけ): 講師日程共有の 1 行 1 机の確認 bs-2 も開発用教室だけ。
    // 第144版(2026-11-30・v1.5.739): ホーム画面に追加の確認 ig-1〜ig-3 も開発用教室だけ(版は据え置き)。
    // 第145版(2026-12-01・v1.5.740 で入る): 全員分印刷のレイアウト選択の確認 pc-3 も開発用教室だけ(版は据え置き)。
    // 第146版(2026-12-03・v1.5.741 で入る): 未保存判定のデータ署名を要約にした確認 us-1 も開発用教室だけ(版は据え置き)。
    // 第147版(2026-12-04・v1.5.743 で入る): 分割保存の段階 C の確認 ds-1 も開発用教室だけ(版は据え置き)。
    // 第149版(2026-12-04・v1.5.745 で入る): ほかの講習期間への割振の昇格の確認 lx-3 も開発用教室だけ(版は据え置き。lx-1 は OK 済みで外した)。
    // 第150版(2026-12-04・v1.5.746 で入る): 学年ごとの講習期間の確認 gp-1〜gp-5 も開発用教室だけ(版は据え置き)。
    // 第151版(2026-12-07・v1.5.747 で入る): 空フォーマットの集団の行と塗りの確認 ef-1・ef-2 も開発用教室だけ(版は据え置き)。
    // 第153版(2026-12-11・v1.5.749 で入る): 生徒一覧のボタンの人数の確認 rc-1 も開発用教室だけ(版は据え置き)。
    // 第154版(2026-12-12・v1.5.750 で入る): 検証環境の新しい会社のサイトで教室を追加する確認 co-1 も開発用教室だけ(版は据え置き)。
    // 第155版(2026-12-14・v1.5.754 で入る): co-1 はオーナーが口頭で OK にしたので外し、c002 の開発用教室の確認 co-2 と
    //   開発者画面に Blaze 無料枠の目安が出ない確認 ad-1 を足した(どちらも開発用教室だけ・版は据え置き)。
    // 第156版(2026-12-17・v1.5.756 で入る): 提出用QRの「通常授業のみ」と希望コマ数の排他の確認 ro-1 も開発用教室だけ(版は据え置き)。
    // 第157版(2026-12-17・v1.5.757 で入る): 講師日程共有の「自分の予定」の確認 my-1 も開発用教室だけ(版は据え置き)。
    // 第158版(v1.5.761)の my-2・第159版(v1.5.762)の mk-1・第160版(v1.5.763)の mk-2・第161版(v1.5.764)の同席不可の確認 nc-1〜nc-5 も開発用教室だけ(版は据え置き)。
    // 第163版(2026-12-17・v1.5.768 で入る): 同じ日・同じ科目 2 コマの振替先を取り違えない確認 mk-3 も開発用教室だけ(版は据え置き)。
    const developmentOnly: string[] = ['pr-1', 'pr-2', 'pr-3', 'pr-4', 'tr-1', 'tf-1', 'tf-2', 'tf-3', 'tf-4', 'rs-1', 'hd-1', 'te-1', 'wd-1', 'ti-1', 'pc-2', 'bs-2', 'sq-1', 'bs-3', 'ig-1', 'ig-2', 'ig-3', 'pc-3', 'us-1', 'ds-1', 'lx-2', 'lx-3', 'gp-1', 'gp-2', 'gp-3', 'gp-4', 'gp-5', 'gp-6', 'ef-1', 'ef-2', 'rt-1', 'rc-1', 'co-2', 'ad-1', 'co-3', 'ro-1', 'my-1', 'my-2', 'mk-1', 'mk-2', 'mk-3', 'ur-1', 'ur-2', 'gd-1'] // 第162版(2026-12-17): nc-1〜nc-5 はテスト教室にも出す(オーナー指示)
    for (const id of ids.filter((id) => !developmentOnly.includes(id) && !id.startsWith('lp-') && !id.startsWith('qs-'))) expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS, id).toContain(id)
    // 外しただけなので版は据え置き(上げるとテスト教室の書きかけの下書きが消える・第14版の決まり)。
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
  })

  it('第55版(v1.5.604・2026-10-15): 受付 20261015-151056959-a8890098 で OK だった c-5・tp-47・tp-53・tp-54 を外し、結果待ちの q-1〜q-6・tp-15・tp-48〜51・tp-55〜57 を残す', () => {
    const ids = VERIFICATION_CHECKLIST.items.map((item) => item.id)
    // 第56版(2026-10-16): 虫眼鏡の絞り込み sr-1〜sr-3 を足した(版は据え置き)。第57版(同日): AI 自動回答の Claude API 切り替え qa-ai-1 を足した(版は据え置き)。第58版(同日): AI 回答の確認用の質問 20 問 qa-q01〜qa-q20 を足した(版は据え置き)。第59版(同日夜): Sonnet・他責の言い回し禁止・説明書拡充の確認 qa-ai-2 を足した(版は据え置き)。第60版(同日夜): 妥協案 B・二重回答の確認 qa-ai-3・qa-q21〜23 を足した(版は据え置き)。第61版(同日夜): Haiku 確定・すぐ表示＋メール・訂正回答の qa-ai-3(書き換え)・qa-ai-4 を足した(版は据え置き)。第61版(同日夜): Haiku 確定・すぐ表示＋メール・訂正回答の qa-ai-3(書き換え)・qa-ai-4 を足した(版は据え置き)。
    // 第63版(2026-10-21・v1.5.622): テスト教室の結果(受付 20261020-092527755-56bbf675)で OK の tp-55 を外し、生徒ごとの理由 tp-58 を足した。
    // 第66版(2026-10-22・v1.5.629): 第64版の結果(受付 20261022-125601189-6663f16f / 20261022-154814822-97abc250)で OK の 14 件を外し、
    // メモへの対応の確認 qa-ai-5〜qa-ai-7・tb-1 を先頭に足した。
    // 第72版(2026-10-24): OK の 12 件と AI 回答の 23 問を外し、テスト教室の結果待ちの 7 件だけが残る。
    // 第73版(2026-10-24): テンプレの文章を 1 行にした確認 tp-61 を先頭に足した(版は据え置き)。
    // 第74版(2026-10-25): 長文を 1〜2 行にした確認 tx-1 を先頭に足した(開発用教室だけ・版は据え置き)。
    // 第79版(2026-10-27): 保存の圧縮を変えた確認 sc-1 を先頭に足した(開発用教室だけ・版は据え置き)。
    // 第80版(2026-10-27): 操作痕跡の上限を広げた確認 sc-2 を sc-1 の後に足した(開発用教室だけ・版は据え置き)。
    // 第81版(2026-10-27): 保存できなかった内容を開発者へ送る確認 sc-3 を sc-2 の後に足した(開発用教室だけ・版は据え置き)。
    // 第82版(2026-10-27): 編集で振替にしたコマが未消化を減らさない確認 ed-1 を先頭に足した(開発用教室だけ・版は据え置き)。
    // 第83版(2026-10-27): 分割保存の段階 A(読める版)の確認 sp-1 を sc-3 の後に足した(開発用教室だけ・版は据え置き)。
    // 第83版(2026-10-27): 編集で振替にした通常授業を消しても戻らない確認 ed-2 を先頭に足した(開発用教室だけ・版は据え置き)。
    // 第84版(2026-10-27): 受付 20261027-144006023-5e34fa4b で OK の 7 件を外し、hd-1 を ed-1 の後・tp-65 を tp-64 の後に足した。
    // 第85版(2026-10-28): 分割保存の段階 A の sp-1 をオーナー確認 OK で外し、段階 B の sp-2・sp-3 を同じ場所に足した(版は据え置き)。
    // 第86版(2026-10-28): sp-2・sp-3 も OK(受付 20261028-032942134-2f5ab955)で外した(版は据え置き)。
    // 第87版(2026-10-29): 質問・要望を別タブで開く確認 rp-4 を先頭に足した(開発用教室だけ・版は据え置き)。
    // 第88版(2026-10-29・v1.5.653 据え置き): 自動バックアップの教室別化の確認 ab-1(開発者の全体復元)・ab-2(自教室復元)を足した(開発用教室だけ)。
    // 第89版(2026-10-30・v1.5.663): 切り替え後の確認 ab-3・ab-4 を足した。
    // 第90版(2026-10-30): rp-4 は OK(受付 20261029-232853166-07156d5a)で外した。
    // 第91版(2026-10-30): sc-2 は丸ごと振替の記録を Claude が読んで OK → 外した。第92版(同日): ab-1〜ab-4 も OK → 外した。
    // 第93版(2026-10-30): ed-1・ed-2・hd-1 も OK → 外した(版を v1.5.667 へ)。
    // 第94版(2026-10-30・v1.5.667 据え置き): 開発ダッシュボードの作り直しの確認 d-5 を先頭に足した(開発用教室だけ)。
    // 第95版(2026-10-30・v1.5.667 据え置き): 質問への AI 即時回答の全教室展開の確認 ai-1 を先頭に足した(開発用教室だけ)。
    // 第96版(2026-11-01・v1.5.670): テスト教室の tp-59/tp-64「手置き講師が抹消される」のオーナー確認 tp-66 と、テンプレ保存後の「元に戻す」の tp-67 を足した。
    // 第98版(2026-11-03・v1.5.672 据え置き): 講習の日程公開の確認 lp-1〜lp-4 を先頭に足した(開発用教室だけ)。
    // 第104版(2026-11-03・v1.5.672 据え置き): ai-1 は OK・d-5 は要改善への対応の d-6・d-7 へ差し替え、sc-4・bk-1 を足した。
    // 第101版(2026-11-03): 提出用QRの書き直しを部分更新にした確認 qs-1 を先頭に足した(開発用教室だけ)。
    // 第102版(2026-11-03): 室長の「登録」「登録解除」も部分更新にした確認 qs-2 を先頭に足した(開発用教室だけ)。
    // 第105版(2026-11-03): 11/3 午後の送信を受けて OK の 8 件を外し、qs-2 を書き換え、qs-3・qr-1・lp-5・sc-5・fm-1・d-8・dv-1 を足した(lp-3 はオーナー判断待ちで残す)。
    // 第106版(2026-11-03): 11/3 夜の送信で OK の 11 件を外し、qs-2 を書き換え(iOS Safari)、lp-6(講習の休みの説明)を足した。
    // 第107版(2026-11-03): qs-2・lp-6・jd-3・jd-4 は OK、tp-74 はオーナー指示(休日には置けないので確認不要)で外し、pq-1 を先頭に足した。
    // 同じ第107版で、講師専用の講習の確認 to-1・to-2 を pq-1 の後に足した(開発用教室だけ・v1.5.685)。
    // 第108版(2026-11-03): pq-1・to-1・to-2 は OK で外し、pc-1(保護者用QRの名刺サイズ印刷)を先頭に足した。
    // 第109版(2026-11-05・v1.5.689): OK の pc-1・tp-65・tp-67・jd-1・jd-2・tp-57・tp-58 を外し、tp-71/72/73/75/59/70 を 11/5 の決定で書き換え、mn-1 を足した。
    // 同じ第109版(2026-11-05 午後・第 2 版 spec-template-conflict-v2): tp-75・tp-59 を「手入力が勝つ」へ書き換え、出自の印（青字・並び替え）の v2-1 を足した。
    // 同じ第109版(2026-11-05 午後・第 2 版 段 3): 講師の休み(講師欄の「休み」・休みが勝つ)の v2-2 を足した(版は据え置き)。
    // 同じ第109版(2026-11-05 夜・第 2 版 監査の追補 §9-14・§9-15): 下の行だけの手入力を上げる・手置き講師がテンプレの別の机にも居る机の v2-3 を足した(版は据え置き)。
    // 同じ第109版(2026-11-05 夜・第 2 版 段 4): 丸ごと振替の付け替え(同じ曜日だけ・テンプレに追従・解除)の v2-4 を足した(版は据え置き・テスト教室にも出す)。
    // 同じ第110版(2026-11-05 夜・段 4 の監査後の決定 §9-20・§9-21): 解除で移した手入力が元の日へ戻る・振替先に同じ生徒の手入力なら振替元は休みの v2-6 を足した(版は据え置き)。
    // 第115版(2026-11-06・v1.5.694 据え置き): 退塾取消の確認 wc-1・wc-2 を ap-3 の後に足した(開発用教室だけ)。
    // 第116版(2026-11-07・v1.5.696): OK の ap-2・tp-64・wc-1・wc-2 を外した。
    // 第120版(2026-11-07・v1.5.697 据え置き): 確認リストの書き方の確認 c-8 を ap-3 の後に足した(開発用教室だけ)。第119版: ap-4 を c-8 の後に足した。
    // 第122版(2026-11-07・v1.5.697 据え置き): 11/7 の送信で OK の 11 件を外し、ta-1 はオーナー選択「今のまま」(確認の中身は満たしていた)で外した。
    // 同じ第122版: mg-1(見るだけ)は調査を終え、余分な 1 人を消して戻らないことを見る mg-2(開発用教室だけ)に置き換えた。
    // 第123版(2026-11-07・版据え置き): 科目だけ変えた授業の確認 se-1〜se-3 を mg-2 の前に足した(テスト教室にも出す)。
    // 第126版(2026-11-08・v1.5.708): OK の 14 件(tp-72・tp-75・tp-59・tp-70・v2-3・v2-6・se-1〜se-8)を外し、se-9 を mg-2 の前に足した。
    // 第128版(2026-11-08・v1.5.711): 11/8 の送信で se-9・se-10・mg-2 も OK → 外し、4 機能の全教室展開の確認 pr-1〜pr-3 を足した(開発用教室だけ)。
    // 第129版(2026-11-08・v1.5.711 据え置き): 作成済みの講習をすべて非公開にした確認 pr-4 を足した(開発用教室だけ)。
    // 第130版(2026-11-09・v1.5.714 で入る・版は v1.5.711 据え置き＝項目を足しただけ): 自動処理を操作痕跡に残す確認 tr-1 を足した(開発用教室だけ)。
    // 第131版(2026-11-10・v1.5.715 で入る・版は v1.5.711 据え置き＝項目を足しただけ): 先の反映日のテンプレがあっても手入力が講師の机から動かない確認 tf-1(開発用教室だけ)。
    // 第132版(2026-11-10・v1.5.716 で入る・版は v1.5.711 据え置き＝項目を足しただけ): 手入力が講師について行く確認 tf-2(開発用教室だけ)。
    // 第133版(2026-11-10・v1.5.717 で入る・版は v1.5.711 据え置き＝項目を足しただけ): 手で置いた講師とテンプレの同じ講師が 1 机にまとまる確認 tf-3(開発用教室だけ)。
    // 第134版(2026-11-11・v1.5.719 で入る・版は v1.5.711 据え置き＝項目を足しただけ): 講師を替えた机の講師がテンプレにいれば生徒と一緒に残る確認 tf-4(開発用教室だけ)。
    // 第135版(2026-11-11・v1.5.723 で入る・版は v1.5.711 据え置き＝項目を足しただけ): 休みにした講師を同じコマの別の机に置くと休みが解除される確認 rs-1(開発用教室だけ)。
    // 第136版(2026-11-11・v1.5.728 で入る・版は v1.5.711 据え置き＝項目を足しただけ): Issue #86 の確認 hd-1(開発用教室だけ)。
    // 第137版(2026-11-11・v1.5.729 で入る・版は v1.5.711 据え置き＝項目を足しただけ): テンプレ保存の確認画面の文が講師欄の講師と合っている確認 te-1(開発用教室だけ)。
    // 第138版(2026-11-12・v1.5.732 で入る・版は v1.5.711 据え置き): 丸ごと振替で同じ講師が 2 机にならない確認 wd-1(開発用教室だけ)。
    // 第140版(2026-11-14・v1.5.735 で入る・版は v1.5.711 据え置き): 保護者用QRの全員分印刷の確認 pc-2(開発用教室だけ)。
    // 第141版(2026-11-15・v1.5.736 で入る・版は v1.5.711 据え置き): 講師日程共有の 1 行 1 机の確認 bs-2(開発用教室だけ)。
    expect(ids).toEqual(['pr-1', 'pr-2', 'pr-3', 'pr-4', 'tr-1', 'tf-1', 'tf-2', 'tf-3', 'tf-4', 'rs-1', 'hd-1', 'te-1', 'wd-1', 'ti-1', 'pc-2', 'bs-2', 'sq-1', 'bs-3', 'ig-1', 'ig-2', 'ig-3', 'pc-3', 'us-1', 'ds-1', 'lx-2', 'lx-3', 'gp-1', 'gp-2', 'gp-3', 'gp-4', 'gp-5', 'gp-6', 'ef-1', 'ef-2', 'rt-1', 'rc-1', 'co-2', 'ad-1', 'co-3', 'ro-1', 'my-1', 'my-2', 'mk-1', 'mk-2', 'nc-1', 'nc-2', 'nc-3', 'nc-4', 'nc-5', 'mk-3', 'ur-1', 'ur-2', 'gd-1'])
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).toEqual(['nc-1', 'nc-2', 'nc-3', 'nc-4', 'nc-5']) // 第162版(2026-12-17): 同席不可の 5 項目だけをテスト教室に出す(それまでは空)
    expect(ids).not.toContain('mg-1')
    expect(ids).not.toContain('mg-2')
    for (const okId of ['ap-3', 'c-8', 'ap-4', 'ta-1', 'tp-66', 'tp-71', 'tp-69', 'mn-1', 'v2-5', 'sd-1', 'sd-2', 'pl-1']) {
      expect(ids, okId).not.toContain(okId)
      expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS, okId).not.toContain(okId)
    }
    // 第64版の結果(2026-10-22)で OK → 外す(sv-1 は開発者側の読み取り確認も合格)。
    for (const okId of ['c-7', 'rp-1', 'rp-2', 'rp-3', 'sv-1', 'sv-2', 'bs-1', 'sr-1', 'sr-2', 'sr-3', 'qa-ai-1', 'qa-ai-2', 'qa-ai-3', 'qa-ai-4']) expect(ids, okId).not.toContain(okId)
    for (const okId of ['tp-55']) expect(ids, okId).not.toContain(okId)
    // 第69版(2026-10-23): テスト教室の結果(受付 20261022-094354322-14472254)で OK の tp-50・tp-56 を外す(要改善の tp-48/49/51 は調査待ちで残す)。
    for (const okId of ['tp-50', 'tp-56']) expect(ids, okId).not.toContain(okId)
    // 第54版の結果(2026-10-15・受付 20261015-151056959-a8890098)で OK → 外す。
    for (const okId of ['c-5', 'tp-47', 'tp-53', 'tp-54']) expect(ids, okId).not.toContain(okId)
    // 第54版の結果(2026-10-15・受付 20261015-133308495-046ae8de)で OK → 外す。
    for (const okId of ['tp-39', 'tp-41', 'tp-40', 'c-6', 'tp-42', 'tp-43', 'tp-44', 'tp-45', 'tp-46', 'tp-52']) expect(ids, okId).not.toContain(okId)
    // 第49版の結果(2026-10-14・受付 20261014-062117803-c223100f)で OK → 外す。
    for (const okId of ['tp-32', 'tp-33', 'tp-36', 'tp-37', 'tp-38', 'pm-1', 'c-4']) expect(ids, okId).not.toContain(okId)
    // 第41版の結果(2026-10-10・受付 20261010-144912762-45a17afb)で OK → 外す(タブ名 mc-1・請求画面 bl-1〜bl-4・テンプレ保留 tp-31/tp-34/tp-35・講習の重複 tp-30)。
    for (const okId of ['tp-31', 'tp-34', 'tp-35', 'tp-30', 'mc-1', 'bl-1', 'bl-2', 'bl-3', 'bl-4']) expect(ids, okId).not.toContain(okId)
    // 第39版の結果(2026-10-07・受付 20261007-114407125-114ac7b6)で hm-1〜hm-4 がすべて OK。
    for (const okId of ['hm-1', 'hm-2', 'hm-3', 'hm-4']) expect(ids, okId).not.toContain(okId)
    // 第37版の結果(2026-10-03・受付 20261003-141217458-0166a9a2)で OK。
    for (const okId of ['tp-26', 'tp-27', 'tp-28', 'tp-29']) expect(ids, okId).not.toContain(okId)
    // 第36版の結果(2026-10-02・受付 20261002-045333221-35108a3e)で OK。
    for (const okId of ['tp-19', 'tp-22', 'tp-24', 'tp-25']) expect(ids, okId).not.toContain(okId)
    // 第35版の結果(2026-10-02・受付 20261002-031208925-c9dbe6ee)で OK。
    for (const okId of ['tp-17', 'tp-18', 'tp-20', 'tp-21', 'tp-23']) expect(ids, okId).not.toContain(okId)
    // 第34版の結果(2026-09-30・受付 20260930-024853040-0e2c42f6)で OK。
    for (const okId of ['a-4', 'tp-1', 'tp-2', 'tp-3', 'tp-4', 'tp-5', 'tp-6', 'tp-7', 'tp-8', 'tp-9', 'tp-10', 'tp-11', 'tp-12', 'tp-13', 'tp-14', 'tp-16']) expect(ids, okId).not.toContain(okId)
    // 第31版の結果(2026-09-28・受付 20260928-103642968-d4c32a94)で OK。
    for (const okId of ['t-2', 't-3', 'd-1', 'd-2', 'd-3', 'd-4', 'a-1', 'a-2', 'a-3']) expect(ids, okId).not.toContain(okId)
    for (const okId of ['b-2', 'b-3', 'c-2', 't-1', 's-4']) expect(ids, okId).not.toContain(okId)
    // 第49版(2026-10-14): OK 済み 7 件を外したので v1.5.596 へ。第50〜53版は項目を足しただけで据え置き。
    // 第54版(2026-10-15): OK 済み 10 件を外したので v1.5.602 へ。第55版(同日): OK 済み 4 件を外したので次にデプロイされる版 v1.5.604 へ上げる。
    // 第63版(2026-10-21): OK 済み tp-55 を外し tp-48/51/57 の文面を直したので次にデプロイされる版 v1.5.622 へ上げる(tp-48/tp-51 は再確認が要る)。
    // 第64版(2026-10-22): 並べ替えで生徒2→生徒1へ寄せた席が再マージで戻らない bs-1 を足し、次にデプロイされる版 v1.5.625 へ上げる。
    // 第65版(2026-10-22): 講師だけのテンプレ机の理由の文言(tp-59 の確認を書き換え)で、次にデプロイされる版 v1.5.627 へ上げる。
        // 第66版(2026-10-22): OK 済み 14 件を外し qa-ai-5〜7・tb-1 を足したので次にデプロイされる版 v1.5.629 へ上げる。
    // 第67版(2026-10-23): 講師だけのテンプレ机で手置き講師を残しテンプレの講師を空き机へずらす(Q41-13)で tp-59 を書き換え、v1.5.630 へ上げる。
    // 第68版(2026-10-23): ずらして置いた講師の講師欄を緑にする(保留ではない)を tp-59 に足し、v1.5.631 へ上げる。
    // 第70版(2026-10-23): 休み連絡の締切(前日の夜 0時00分・spec-parent-portal.md §0-7)の確認 q-7 を足したので v1.5.634 へ上げる。
    // 第71版(2026-10-23): 当日の行は押せるまま電話案内を大きく出す形に q-7 を書き換えたので v1.5.635 へ上げる。
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
    // 第69版(2026-10-23): テスト教室の結果で OK の tp-50・tp-56 を外し、テスト担当の形を tp-60 に分けたので v1.5.633 へ上げる。
    // 第98版(2026-11-01・決定記録 52): ずらし(tp-60)は廃止 → tp-70(講師ごと緑 2 段)へ。
    expect(byIdOf(VERIFICATION_CHECKLIST.items).has('tp-60')).toBe(false)
    // 第109版(2026-11-05): tp-70 は「生徒は席に残し講師だけ緑」(オーナー決定 2026-11-05)へ書き換え。ずらしは出ない(文面からも外した)。
    // 第119版(2026-11-07): 体験の名前は準備の結果から差し込む({{prep:trial}}・押す前は「体験」)。
    // 第126版(2026-11-08): tp-70 は OK で外した(準備の処理は PREP_RETAINED_AFTER_OK で残す)。
    expect(byIdOf(VERIFICATION_CHECKLIST.items).has('tp-70')).toBe(false)
    const byId = new Map(VERIFICATION_CHECKLIST.items.map((item) => [item.id, item]))
    // 第54版(2026-10-15): 基本仕様の確認 tp-55〜57 は v1.5.602 で追加 → 第109版(2026-11-05): tp-57 は OK(受付 20261105-050513537-81cacbd0)で外した。
    expect(byId.has('tp-57')).toBe(false)
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('tp-57')
    // 第98版(2026-11-01・決定記録 52): 手置き講師の衝突は常に緑 2 段(tp-59・tp-69・tp-70)。
    // 第109版(2026-11-05・オーナー決定): tp-70 は生徒を席に残して講師だけ緑、tp-59 は別の机に同じ講師が入る形(講師の保留)へ書き換え。
    // 第116版(2026-11-07): tp-59・tp-69・tp-70 は「準備する」を付けて文を書き換えたので introducedIn を v1.5.696 へ。
    // 第122版(2026-11-07): tp-69 は OK で外した。
    // 第126版(2026-11-08): tp-59・tp-70 も OK(テスト教室 11/8 の送信)で外した。
    for (const id of ['tp-59', 'tp-70']) {
      expect(byId.has(id), id).toBe(false)
      expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS, id).not.toContain(id)
    }
    // #75 の段 2(tp-48〜51): テスト教室で tp-48/tp-51 が要改善(2026-10-20)→ 修正して再確認。導入版は据え置き。
    // 第97版(2026-11-01): tp-49 は OK で外した(tp-68 へ)。第110版(第 2 版): tp-51・tp-68 も外した(付け替え v2-4)。
    expect(byId.has('tp-51')).toBe(false)
    // 第63版: 確認の画面の生徒ごとの理由(tp-58)→ 第109版(2026-11-05): OK(受付 20261105-052350338-ca5865e0)で外した。
    expect(byId.has('tp-58')).toBe(false)
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('tp-58')
    // 生徒名はソースに載せない(スナップショットの実名は「姓 + 全角スペース + 名」の形)。第43版(2026-10-10 オーナー指示「開発用教室は名前を見ていい」):
    // 代わりに {{student:<生徒ID>}} を書き、画面が開いている教室の生徒データから名前を差し込む。
    for (const item of VERIFICATION_CHECKLIST.items) {
      for (const line of [item.title, ...item.steps, ...(item.check ?? [])]) expect(line, item.id).not.toMatch(/[一-龠ぁ-んァ-ヶ]+\u3000[一-龠ぁ-んァ-ヶ]+/u)
    }
    // 第22版の結果(2026-09-22・受付 e541141c)で OK だった項目は載せない。
    for (const okId of ['r-2', 'r-5', 'v-1', 'r-8', 'c-3', 'm-1', 'm-2', 'm-3', 's-1', 's-2', 's-3']) expect(ids, okId).not.toContain(okId)
    // 予行 y-1〜y-4 はオーナー判断で中止(2026-09-22「本番教室では以降の丸ごと振替だけ今の仕様なら問題ないので、この予行は不要」)。
    for (const okId of ['y-1', 'y-2', 'y-3', 'y-4']) expect(ids, okId).not.toContain(okId)
    // 2026-09-20: r-1/r-3/r-4/r-6/r-7 は OK 済み。
    for (const okId of ['r-1', 'r-3', 'r-4', 'r-6', 'r-7']) expect(ids, okId).not.toContain(okId)
    // 第10版で k-11 / k-12 / h-10 は OK。
    for (const okId of ['k-11', 'k-12', 'h-10']) expect(ids, okId).not.toContain(okId)
    // 第9版で k-10 / h-9 / b-1 は OK。
    for (const okId of ['k-10', 'h-9', 'b-1']) expect(ids, okId).not.toContain(okId)
    // 第8版で k-4 は OK。
    expect(ids).not.toContain('k-4')
    // 第7版で k-5(月の移動)は OK。
    expect(ids).not.toContain('k-5')
    // v1.5.504〜v1.5.509 で OK だった項目(Issue #63〜#66)が残っていない。p-3 / p-12 は Issue #66 で OK。
    for (const okId of ['u0-1', 'u0-2', 'u0-3', 'u0-4', 'u0-5', 'p-1', 'p-2', 'p-3', 'p-4', 'p-5', 'p-6', 'p-7', 'p-8', 'p-9', 'p-10', 'p-11', 'p-12', 'h-1', 'h-2', 'h-3', 'h-4', 'h-5', 'h-6', 'h-7', 'h-8', 'c-1']) {
      expect(ids, okId).not.toContain(okId)
    }
    // 第6版で OK だった保護者QRの項目(k-8 本番で入口が出ない / k-9 他教室コピー直後 = INV-08 の実経路を含む)も載せない。
    for (const okId of ['k-1', 'k-2', 'k-3', 'k-6', 'k-7', 'k-8', 'k-9']) {
      expect(ids, okId).not.toContain(okId)
    }
  })
})

describe('生徒名の差し込み(resolveVerificationChecklistText・2026-10-10)', () => {
  const names: Record<string, string> = { s069: '山田太郎', s063: '鈴木花子' }
  const resolve = (id: string) => names[id] ?? null

  it('{{student:ID}} を開いている教室の生徒名に置き換える(複数・同じ ID の繰り返しも)', () => {
    expect(resolveVerificationChecklistText('机 9 の生徒 2({{student:s069}}・中2・社)と{{student:s063}}、再び{{student:s069}}', resolve))
      .toBe('机 9 の生徒 2(山田太郎・中2・社)と鈴木花子、再び山田太郎')
  })

  it('名前が引けない ID は「名前不明(ID)」にして学年・科目で探せる形を残す。空文字も不明扱い', () => {
    expect(resolveVerificationChecklistText('({{student:s999}}・小6・算)', resolve)).toBe('(名前不明(s999)・小6・算)')
    expect(resolveVerificationChecklistText('{{student:s001}}', () => '  ')).toBe('名前不明(s001)')
  })

  it('resolver が無ければ全部「名前不明(ID)」。プレースホルダの無い文面はそのまま', () => {
    expect(resolveVerificationChecklistText('{{student:s069}}')).toBe('名前不明(s069)')
    expect(resolveVerificationChecklistText('机 2 の生徒 1(小6・算)', resolve)).toBe('机 2 の生徒 1(小6・算)')
  })

  it('定義の全プレースホルダが生徒 ID の形(s + 数字)で、画面に残らない', () => {
    for (const item of VERIFICATION_CHECKLIST.items) {
      for (const line of [item.title, ...item.steps, ...(item.check ?? [])]) {
        for (const match of line.matchAll(/\{\{student:([^}]*)\}\}/gu)) expect(match[1], item.id).toMatch(/^s\d{3}$/u)
        expect(resolveVerificationChecklistText(line, () => '生徒名'), item.id).not.toContain('{{')
      }
    }
  })
})

describe('下書きの保存キーと往復', () => {
  it('教室別・版別のキーになる', () => {
    expect(verificationChecklistStorageKey('v8OZ7zH8vONNHjjYVcR1')).toBe('verification-checklist:v8OZ7zH8vONNHjjYVcR1:v1.5.711')
    expect(verificationChecklistStorageKey(null)).toBe('verification-checklist:unknown:v1.5.711')
    expect(VERIFICATION_CHECKLIST_COLLAPSED_STORAGE_KEY).toBe('verification-checklist:collapsed')
  })

  it('serialize → parse で内容が戻る', () => {
    const draft = draftWith([['c-1', 'ok'], ['p-2', 'needs-fix', '文字が細い']], 'ほかは問題なし')
    const restored = parseVerificationChecklistDraft(serializeVerificationChecklistDraft(draft))
    expect(restored).toEqual(draft)
  })

  it('壊れた JSON・別の型・別版は空の下書きとして扱う', () => {
    const empty = createEmptyVerificationChecklistDraft()
    expect(parseVerificationChecklistDraft('{壊れ')).toEqual(empty)
    expect(parseVerificationChecklistDraft('[1,2]')).toEqual(empty)
    expect(parseVerificationChecklistDraft('null')).toEqual(empty)
    expect(parseVerificationChecklistDraft(null)).toEqual(empty)
    expect(parseVerificationChecklistDraft('')).toEqual(empty)
    expect(parseVerificationChecklistDraft(JSON.stringify({ version: 'v0.0.1', entries: { 'c-1': { status: 'ok', memo: '' } } }))).toEqual(empty)
  })

  it('想定外の status は未確認へ丸める(メモがなければ捨てる)', () => {
    const restored = parseVerificationChecklistDraft(JSON.stringify({
      version: VERIFICATION_CHECKLIST.version,
      entries: { 'c-1': { status: 'bogus', memo: '' }, 'p-3': { status: 'bogus', memo: '気になる' }, 'h-2': 'x' },
      otherNotes: 5,
    }))
    expect(restored.entries['c-1']).toBeUndefined()
    expect(restored.entries['p-3']).toEqual({ status: 'unchecked', memo: '気になる' })
    expect(restored.entries['h-2']).toBeUndefined()
    expect(restored.otherNotes).toBe('')
  })

  it('setVerificationChecklistEntry は元の下書きを壊さない(純関数)', () => {
    const base = createEmptyVerificationChecklistDraft()
    const next = setVerificationChecklistEntry(base, 'c-1', { status: 'ok' })
    expect(base.entries['c-1']).toBeUndefined()
    expect(getVerificationChecklistEntry(next, 'c-1')).toEqual({ status: 'ok', memo: '' })
    // メモだけ足しても状態は保たれる。
    const withMemo = setVerificationChecklistEntry(next, 'c-1', { memo: 'いい感じ' })
    expect(getVerificationChecklistEntry(withMemo, 'c-1')).toEqual({ status: 'ok', memo: 'いい感じ' })
  })
})

describe('進捗カウント', () => {
  it('OK / 要改善 / 未確認を数える', () => {
    const draft = draftWith([['c-1', 'ok'], ['p-3', 'ok'], ['p-2', 'needs-fix', 'メモ']])
    const progress = countVerificationChecklistProgress(draft, FIXTURE_ITEMS)
    expect(progress.total).toBe(FIXTURE_ITEMS.length)
    expect(progress.ok).toBe(2)
    expect(progress.needsFix).toBe(1)
    expect(progress.checked).toBe(3)
    expect(progress.remaining).toBe(progress.total - 3)
  })

  it('定義に無い id は数えない', () => {
    const draft = setVerificationChecklistEntry(createEmptyVerificationChecklistDraft(), 'nope', { status: 'ok' })
    expect(countVerificationChecklistProgress(draft).checked).toBe(0)
  })
})

describe('送信本文の書式', () => {
  it('先頭行が固定マーカー・未確認は省略・要改善はメモ付き', () => {
    const draft = draftWith([['c-1', 'ok'], ['p-2', 'needs-fix', '文字が細い']], '全体的に良い')
    const notes = buildVerificationChecklistReportNotes(draft, { items: FIXTURE_ITEMS })
    expect(notes).toHaveLength(1)
    expect(notes[0].split('\n')).toEqual([
      buildVerificationChecklistMarker(),
      '- c-1 OK',
      '- p-2 要改善: 文字が細い',
      '- その他: 全体的に良い',
    ])
    expect(notes[0]).not.toContain('p-3')
    expect(buildVerificationChecklistMarker()).toBe('[確認リスト v1.5.711]')
  })

  it('OK にメモがあれば残す・改行メモは1行に畳む', () => {
    const draft = draftWith([['c-1', 'ok', '問題なし'], ['p-3', 'needs-fix', '1行目\n2行目']])
    const [note] = buildVerificationChecklistReportNotes(draft, { items: FIXTURE_ITEMS })
    expect(note).toContain('- c-1 OK: 問題なし')
    expect(note).toContain('- p-3 要改善: 1行目 / 2行目')
  })

  it('全部未確認なら空配列(= 送らない)', () => {
    expect(buildVerificationChecklistReportNotes(createEmptyVerificationChecklistDraft())).toEqual([])
    // メモだけ書いて状態が未確認のままの項目も送らない。
    const memoOnly = setVerificationChecklistEntry(createEmptyVerificationChecklistDraft(), 'c-1', { memo: 'あとで見る' })
    expect(buildVerificationChecklistReportNotes(memoOnly)).toEqual([])
  })

  it('その他の気づきだけでも送れる', () => {
    const draft = setVerificationChecklistOtherNotes(createEmptyVerificationChecklistDraft(), '印刷が重い')
    expect(buildVerificationChecklistReportNotes(draft)).toEqual([`${buildVerificationChecklistMarker()}\n- その他: 印刷が重い`])
  })

  it('2000字を超えると複数通に分かれ、各通の先頭に同じマーカーと (i/n) が付く', () => {
    const draft = draftWith(FIXTURE_ITEMS.map((item) => [item.id, 'needs-fix', 'あ'.repeat(600)] as [string, 'needs-fix', string]))
    const notes = buildVerificationChecklistReportNotes(draft, { items: FIXTURE_ITEMS })
    expect(notes.length).toBeGreaterThan(1)
    notes.forEach((note, index) => {
      expect(note.length).toBeLessThanOrEqual(DEVELOPER_REPORT_NOTE_LIMIT)
      expect(note.split('\n')[0]).toBe(`${buildVerificationChecklistMarker()} (${index + 1}/${notes.length})`)
    })
    // どの項目も必ずどこかの通に載る(落ちない)。
    const joined = notes.join('\n')
    for (const item of FIXTURE_ITEMS) expect(joined).toContain(`- ${item.id} 要改善`)
  })

  it('1行だけで上限を超える長文メモは切り詰めて必ず収める', () => {
    const draft = draftWith([['c-1', 'needs-fix', 'い'.repeat(5000)]])
    const notes = buildVerificationChecklistReportNotes(draft, { items: FIXTURE_ITEMS })
    for (const note of notes) expect(note.length).toBeLessThanOrEqual(DEVELOPER_REPORT_NOTE_LIMIT)
    expect(notes[0]).toContain('- c-1 要改善: ')
  })

  it('項目一覧と上限は差し替えられる(将来の版でも同じ書式)', () => {
    const items: VerificationChecklistItem[] = [
      { id: 'x-1', area: 'テスト', title: 'あ', steps: ['あ'], introducedIn: 'v9.9.9' },
      { id: 'x-2', area: 'テスト', title: 'い', steps: ['い'], introducedIn: 'v9.9.9' },
    ]
    const draft = draftWith([['x-1', 'ok'], ['x-2', 'needs-fix', 'なおして']])
    const notes = buildVerificationChecklistReportNotes(draft, { items, limit: 40 })
    expect(notes.length).toBeGreaterThan(1)
    for (const note of notes) expect(note.length).toBeLessThanOrEqual(40)
  })
})

describe('Markdown コピー', () => {
  it('未確認も含めた全項目と、その他の気づきが出る', () => {
    const draft = draftWith([['c-1', 'ok'], ['p-2', 'needs-fix', '文字が細い']], '印刷が重い')
    const markdown = buildVerificationChecklistMarkdown(draft, FIXTURE_ITEMS)
    expect(markdown).toContain(`# ${buildVerificationChecklistMarker()}`)
    expect(markdown).toContain('- [x] c-1')
    expect(markdown).toContain('- [ ] p-2')
    expect(markdown).toContain('  - メモ: 文字が細い')
    expect(markdown).toContain('## その他の気づき')
    expect(markdown).toContain('- 印刷が重い')
    // 全項目が載る(未確認も含む)。
    for (const item of FIXTURE_ITEMS) expect(markdown).toContain(item.id)
  })
})

describe('メモ欄の入力(常時表示・2026-09-13)', () => {
  // 項目は版ごとに差し替わるので、現行版の先頭項目で検証する(特定 id に依存させない)。
  const itemId = VERIFICATION_CHECKLIST.items[0].id

  it('未確認のままメモを書くと要改善に切り替わり、送信本文に載る(黙って捨てない)', () => {
    const draft = setVerificationChecklistMemo(createEmptyVerificationChecklistDraft(), itemId, '文言を直して')
    expect(draft.entries[itemId]).toEqual({ status: 'needs-fix', memo: '文言を直して' })
    expect(buildVerificationChecklistReportNotes(draft).join('\n')).toContain(`- ${itemId} 要改善: 文言を直して`)
  })

  it('OK のままメモを書いても OK のまま(OK: メモ で送る)', () => {
    const ok = setVerificationChecklistEntry(createEmptyVerificationChecklistDraft(), itemId, { status: 'ok' })
    const draft = setVerificationChecklistMemo(ok, itemId, '問題なし')
    expect(draft.entries[itemId]).toEqual({ status: 'ok', memo: '問題なし' })
  })

  it('空白だけのメモでは未確認のまま(入力途中で勝手に要改善にしない)', () => {
    const draft = setVerificationChecklistMemo(createEmptyVerificationChecklistDraft(), itemId, '  ')
    expect(draft.entries[itemId]?.status).toBe('unchecked')
  })
})

describe('添付画像(2026-10-14 オーナー要望「確認リストにスクショで画像毎保存できるようにしたい」)', () => {
  const dataUrlOfBytes = (bytes: number, mime = 'image/jpeg') => `data:${mime};base64,${Buffer.alloc(bytes, 1).toString('base64')}`

  it('項目に画像を足すと下書きに残り、未確認なら要改善に切り替わる。OK のままなら OK のまま', () => {
    const base = createEmptyVerificationChecklistDraft()
    const added = addVerificationChecklistAttachment(base, { itemId: 'p-2', name: 'shot.png', dataUrl: dataUrlOfBytes(30) }, 'att-1')
    expect(added.error).toBeNull()
    expect(base.attachments).toEqual([]) // 純関数
    expect(getVerificationChecklistAttachments(added.draft, 'p-2')).toEqual([{ id: 'att-1', itemId: 'p-2', name: 'shot.png', mimeType: 'image/jpeg', dataUrl: dataUrlOfBytes(30), byteLength: 30 }])
    expect(getVerificationChecklistEntry(added.draft, 'p-2').status).toBe('needs-fix')
    const okDraft = setVerificationChecklistEntry(base, 'c-1', { status: 'ok' })
    const okAdded = addVerificationChecklistAttachment(okDraft, { itemId: 'c-1', name: '', dataUrl: dataUrlOfBytes(3, 'image/png') }, 'att-2')
    expect(getVerificationChecklistEntry(okAdded.draft, 'c-1').status).toBe('ok')
    expect(getVerificationChecklistAttachments(okAdded.draft, 'c-1')[0].name).toBe('image')
  })

  it('断る理由: 画像でない・1 枚の上限・項目の枚数上限・合計上限・同じ id', () => {
    const base = createEmptyVerificationChecklistDraft()
    expect(addVerificationChecklistAttachment(base, { itemId: 'p-2', name: 'a', dataUrl: 'data:text/plain;base64,QUJD' }, 'a').error).toContain('画像')
    expect(addVerificationChecklistAttachment(base, { itemId: 'p-2', name: 'a', dataUrl: dataUrlOfBytes(VERIFICATION_CHECKLIST_ATTACHMENT_MAX_BYTES + 3) }, 'a').error).toContain('大きすぎます')
    let draft = base
    for (let index = 0; index < VERIFICATION_CHECKLIST_ATTACHMENT_MAX_PER_ITEM; index += 1) {
      const result = addVerificationChecklistAttachment(draft, { itemId: 'p-2', name: `${index}`, dataUrl: dataUrlOfBytes(3) }, `att-${index}`)
      expect(result.error).toBeNull()
      draft = result.draft
    }
    expect(addVerificationChecklistAttachment(draft, { itemId: 'p-2', name: 'x', dataUrl: dataUrlOfBytes(3) }, 'att-x').error).toContain(`${VERIFICATION_CHECKLIST_ATTACHMENT_MAX_PER_ITEM} 枚まで`)
    // 別の項目には足せる
    expect(addVerificationChecklistAttachment(draft, { itemId: 'p-3', name: 'x', dataUrl: dataUrlOfBytes(3) }, 'att-y').error).toBeNull()
    expect(addVerificationChecklistAttachment(draft, { itemId: 'p-3', name: 'x', dataUrl: dataUrlOfBytes(3) }, 'att-0').error).toContain('既に')
    // 合計上限: 1 枚ずつは上限内でも合計で止まる
    const big = VERIFICATION_CHECKLIST_ATTACHMENT_MAX_BYTES - 3
    let total = base
    let stopped: string | null = null
    for (let index = 0; index < 10 && !stopped; index += 1) {
      const result = addVerificationChecklistAttachment(total, { itemId: `h-${index}`, name: 'b', dataUrl: dataUrlOfBytes(big) }, `big-${index}`)
      stopped = result.error
      total = result.draft
    }
    expect(stopped).toContain('合計')
    expect(total.attachments.length).toBe(Math.floor(VERIFICATION_CHECKLIST_ATTACHMENT_TOTAL_MAX_BYTES / big))
  })

  it('下書き全体の枚数は 1 通に付けられる枚数(8)で止める＝送信時に黙って切られない(regression-reviewer 指摘)', () => {
    expect(VERIFICATION_CHECKLIST_ATTACHMENT_MAX_TOTAL).toBe(8)
    let draft = createEmptyVerificationChecklistDraft()
    for (let index = 0; index < VERIFICATION_CHECKLIST_ATTACHMENT_MAX_TOTAL; index += 1) {
      const result = addVerificationChecklistAttachment(draft, { itemId: `h-${index}`, name: 'a', dataUrl: dataUrlOfBytes(3) }, `n-${index}`)
      expect(result.error, `${index}`).toBeNull()
      draft = result.draft
    }
    const ninth = addVerificationChecklistAttachment(draft, { itemId: 'h-9', name: 'a', dataUrl: dataUrlOfBytes(3) }, 'n-9')
    expect(ninth.error).toContain('8 枚まで')
    expect(ninth.draft).toBe(draft)
    // 送信に同梱する枚数と下書きの枚数が一致する(未確認の項目は無い＝全部要改善に切り替わっている)。
    const items = Array.from({ length: VERIFICATION_CHECKLIST_ATTACHMENT_MAX_TOTAL }, (_, index) => ({ id: `h-${index}`, area: 'A', title: 't', steps: ['s'], introducedIn: 'v1.5.0' }))
    expect(buildVerificationChecklistReportAttachments(draft, items)).toHaveLength(VERIFICATION_CHECKLIST_ATTACHMENT_MAX_TOTAL)
  })

  it('同じ教室の別の版の下書きキーだけを列挙する(今の版・他の教室・折りたたみ・別タブの拡大率は触らない)', () => {
    const keys = [
      'verification-checklist:c1:v1.5.590',
      'verification-checklist:c1:v1.5.596',
      'verification-checklist:c1:v1.5.587',
      'verification-checklist:c2:v1.5.587',
      'verification-checklist:collapsed',
      'verification-checklist:window-zoom',
      'verification-checklist:c1:draft',
      'operation-trace:c1',
    ]
    expect(collectStaleVerificationChecklistDraftKeys(keys, 'c1', 'v1.5.596')).toEqual(['verification-checklist:c1:v1.5.590', 'verification-checklist:c1:v1.5.587'])
    expect(collectStaleVerificationChecklistDraftKeys(keys, 'c2', 'v1.5.596')).toEqual(['verification-checklist:c2:v1.5.587'])
    expect(collectStaleVerificationChecklistDraftKeys(keys, null, 'v1.5.596')).toEqual([])
  })

  it('外すと消える(無い id なら同じ内容)。serialize → parse で画像も戻り、壊れた画像だけ落ちる', () => {
    const added = addVerificationChecklistAttachment(createEmptyVerificationChecklistDraft(), { itemId: 'p-2', name: 'a', dataUrl: dataUrlOfBytes(6) }, 'att-1').draft
    expect(removeVerificationChecklistAttachment(added, 'nope')).toEqual(added)
    expect(removeVerificationChecklistAttachment(added, 'att-1').attachments).toEqual([])
    expect(parseVerificationChecklistDraft(serializeVerificationChecklistDraft(added))).toEqual(added)
    const restored = parseVerificationChecklistDraft(JSON.stringify({
      version: VERIFICATION_CHECKLIST.version,
      entries: {},
      otherNotes: '',
      attachments: [
        { id: 'ok', itemId: 'p-2', name: 'a', dataUrl: dataUrlOfBytes(6) },
        { id: 'ok', itemId: 'p-2', name: 'dup', dataUrl: dataUrlOfBytes(6) },
        { id: 'bad', itemId: 'p-2', name: 'a', dataUrl: 'data:text/plain;base64,QUJD' },
        { id: 'huge', itemId: 'p-2', name: 'a', dataUrl: dataUrlOfBytes(VERIFICATION_CHECKLIST_ATTACHMENT_MAX_BYTES + 3) },
        { id: '', itemId: 'p-2', dataUrl: dataUrlOfBytes(6) },
        'junk',
      ],
    }))
    expect(restored.attachments.map((attachment) => attachment.id)).toEqual(['ok'])
    expect(restored.attachments[0].byteLength).toBe(6)
    // 古い下書き(attachments 無し)も読める
    expect(parseVerificationChecklistDraft(JSON.stringify({ version: VERIFICATION_CHECKLIST.version, entries: {}, otherNotes: 'x' })).attachments).toEqual([])
  })

  it('送信本文には枚数の印 [画像n枚] が付き、添付は項目順・label=項目 id で組み立てる(未確認の項目は送らない)', () => {
    let draft = draftWith([['c-1', 'ok'], ['p-2', 'needs-fix', '白抜き']])
    draft = addVerificationChecklistAttachment(draft, { itemId: 'p-2', name: '2.png', dataUrl: dataUrlOfBytes(6) }, 'a').draft
    draft = addVerificationChecklistAttachment(draft, { itemId: 'c-1', name: '1.png', dataUrl: dataUrlOfBytes(3, 'image/png') }, 'b').draft
    draft = addVerificationChecklistAttachment(draft, { itemId: 'p-2', name: '3.png', dataUrl: dataUrlOfBytes(9) }, 'c').draft
    const notes = buildVerificationChecklistReportNotes(draft, { items: FIXTURE_ITEMS })
    expect(notes[0].split('\n')).toEqual([buildVerificationChecklistMarker(), '- c-1 OK: [画像1枚]', '- p-2 要改善: 白抜き [画像2枚]'])
    const attachments = buildVerificationChecklistReportAttachments(draft, FIXTURE_ITEMS)
    expect(attachments.map((attachment) => `${attachment.label}:${attachment.name}:${attachment.mimeType}`)).toEqual(['c-1:1.png:image/png', 'p-2:2.png:image/jpeg', 'p-2:3.png:image/jpeg'])
    // 未確認へ戻した項目の画像は送らない(本文にも載らない)
    const unchecked = setVerificationChecklistEntry(draft, 'c-1', { status: 'unchecked' })
    expect(buildVerificationChecklistReportAttachments(unchecked, FIXTURE_ITEMS).map((attachment) => attachment.label)).toEqual(['p-2', 'p-2'])
    expect(buildVerificationChecklistReportNotes(unchecked, { items: FIXTURE_ITEMS })[0]).not.toContain('c-1')
    // Markdown にも枚数と名前
    expect(buildVerificationChecklistMarkdown(draft, FIXTURE_ITEMS)).toContain('  - 画像: 2 枚(2.png, 3.png)')
  })
})

describe('テスト教室(sandbox)に出す項目(2026-10-15 オーナー指示「テスト教室にはテンプレ関係の確認リストだけ・開発用教室はすべて」)', () => {
  it('development は全項目・sandbox は VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS だけ(正本の順)', () => {
    expect(selectVerificationChecklistItems('development')).toBe(VERIFICATION_CHECKLIST.items)
    // 第128版(2026-11-08): テンプレ関係の項目は全部 OK で外したので、テスト教室に出す項目は無い。
    // 第162版(2026-12-17・オーナー指示「nc-1〜nc-5 はテスト教室にだして」): 同席不可の 5 項目をテスト教室にも出す。
    expect(selectVerificationChecklistItems('sandbox').map((item) => item.id)).toEqual(['nc-1', 'nc-2', 'nc-3', 'nc-4', 'nc-5'])
  })

  it('sandbox の項目は存在し、テンプレ作成の分類で、特定教室の生徒名プレースホルダを使わず、開発用教室だけの前提(tp-41)に依らない', () => {
    const byId = new Map(VERIFICATION_CHECKLIST.items.map((item) => [item.id, item]))
    for (const id of VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS) {
      const item = byId.get(id)
      expect(item, id).toBeDefined()
      // 第112版(2026-11-06): 「準備する」そのものの確認 ap-1(分類「確認リスト」)もテスト教室に出す(テンプレ関係の準備を自動で作る仕組みなので両教室で確かめる)。
      // 第113版: ap-1 は OK で外し、ボタンの位置の確認 ap-2 を同じ扱いで出す。第116版: ap-2 も OK で外した(残るのは後片づけの ap-3)。
      // 第119版(2026-11-07): 「準備する」の結果の文と項目の文の確認 ap-4 も同じ扱い。
      // 第122版(2026-11-07): 分類「確認リスト」の ap-3・ap-4 は OK で外した。残るテスト教室の項目はすべてテンプレ作成。
      // 第162版(2026-12-17): 同席不可 nc-1〜nc-5 はテンプレで置く印の確認で、盤面で確かめる項目(分類「コマ表」)も含む。
      expect(id.startsWith('nc-') ? ['テンプレ作成', 'コマ表'] : ['テンプレ作成'], id).toContain(item!.area)
      const text = [item!.title, ...item!.steps, ...(item!.check ?? [])].join('\n')
      expect(text, id).not.toMatch(VERIFICATION_CHECKLIST_STUDENT_PLACEHOLDER)
      expect(text, id).not.toContain('tp-41')
      expect(text, id).not.toContain('開発用教室で')
    }
  })
})

describe('第105版・第106版(2026-11-03・v1.5.672 据え置き): 11/3 午後・夜の送信を受けた項目', () => {
  const byId = new Map(VERIFICATION_CHECKLIST.items.map((item) => [item.id, item]))

  it('OK の項目を外した(残っていた qs-2・lp-6 も第107版で OK になり外した)', () => {
    const ids = VERIFICATION_CHECKLIST.items.map((item) => item.id)
    // 第105版で外した 8 件(＋それ以前の ai-1・d-5)と、第106版(受付 20261103-133733125〜20261103-141213137)で外した 11 件。
    for (const okId of ['qs-1', 'lp-1', 'lp-2', 'vc-1', 'd-6', 'd-7', 'sc-4', 'bk-1', 'ai-1', 'd-5']) expect(ids, okId).not.toContain(okId)
    for (const okId of ['qs-3', 'qr-1', 'lp-5', 'sc-5', 'fm-1', 'd-8', 'dv-1', 'qs-4', 'tb-2', 'lp-3', 'lp-4']) expect(ids, okId).not.toContain(okId)
    for (const okId of ['qs-2', 'lp-6']) expect(byId.has(okId), okId).toBe(false)
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
  })

  it('qs-2 の書き換えと lp-6 の説明は第107版の送信で OK になった(項目は外した)', () => {
    expect(byId.has('qs-2')).toBe(false)
    expect(byId.has('lp-6')).toBe(false)
  })
})

describe('第96版(2026-11-01・v1.5.670): テスト教室 受付 20261101-015631116-44e2c036 を受けた項目', () => {
  const byId = new Map(VERIFICATION_CHECKLIST.items.map((item) => [item.id, item]))

  it('tp-58: 満席で手で置いた生徒が居るときの理由行 → 第109版で OK として外し、第110版(第 2 版)で押し出しそのものが無くなった(tp-73 も外した)', () => {
    expect(byId.has('tp-58')).toBe(false)
    expect(byId.has('tp-73')).toBe(false)
  })

  it('tp-66: 講師つきの保留の見え方は第122版(2026-11-07)で OK として外した', () => {
    expect(byId.has('tp-66')).toBe(false)
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('tp-66')
  })

  // 第109版(2026-11-05・オーナー決定「同じ日の中で手で動かした通常授業は手入力データとして残さない」): 決定記録 53 を取り消し、
  // 写しはテンプレどおりの位置へ戻す(緑も「※」の帯も出ない)。例外は出席・休みの記録がある日と、戻せない写しだけ。
  it('tp-71 / tp-72: 同日移動の写しはテンプレどおりに戻る(2026-11-05・決定記録 53 の取り消し)', () => {
    // 第122版(2026-11-07): tp-71 は OK で外した。
    expect(byId.has('tp-71')).toBe(false)
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('tp-71')
    // 第126版(2026-11-08): tp-72 も OK(テスト教室 11/8 の送信)で外した。
    expect(byId.has('tp-72')).toBe(false)
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('tp-72')
  })

  it('tp-67: テンプレ保存のあとの「元に戻す」は第109版で OK(受付 20261104-230716260-18548acb)として外した', () => {
    expect(byId.has('tp-67')).toBe(false)
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('tp-67')
  })
})

describe('第100版(2026-11-01・v1.5.671): オーナーの決定の明記・判断項目 jd-1〜jd-4', () => {
  const byId = new Map(VERIFICATION_CHECKLIST.items.map((item) => [item.id, item]))

  // 第107版(2026-11-03): jd-3・jd-4 はオーナーが OK(今のまま)で外した。残る jd-1・jd-2 は結果待ち。
  // 第109版(2026-11-05): jd-1(メモ「出席記録も手入力扱いで緑・上が空けば自動採用」=今の動き)・jd-2 もオーナー OK で外した。
  it('判断項目 jd-1〜jd-4 は全部オーナーが判断して外した', () => {
    for (const okId of ['jd-1', 'jd-2', 'jd-3', 'jd-4']) {
      expect(byId.has(okId), okId).toBe(false)
      expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS, okId).not.toContain(okId)
    }
  })

  // 第107版(2026-11-03): tp-74(休日解除で手で置いた生徒を下の行へ)は、オーナー指示「そもそも休みの日には置けないようにして。この確認は不要」で外した
  // (休日のコマへ生徒を置く操作は v1.5.653 の closedDayPlacementGuard で止めている)。
  it('tp-73: 時限変更の追従の押し出し(決定記録 58)。tp-74 は外した', () => {
    // 第109版(2026-11-05・オーナー回答「通常とはテンプレ由来のもの」): 手動追加の振替も押し出す → 第110版(第 2 版)で押し出しそのものが無くなり tp-73 を外した。
    expect(byId.has('tp-73')).toBe(false)
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('tp-73')
    expect(byId.has('tp-74')).toBe(false)
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('tp-74')
  })

  // 第 2 版(2026-11-05 午後・spec-template-conflict-v2 §2-2): 決定記録 57(テンプレ机が上の行・手入力が下の行)は取り消し。手入力が勝つ＝テンプレのその生徒は置かない。
  it('tp-75: 同じコマの別の机に手で置いた生徒が居れば、テンプレの机には置かない(手入力が勝つ・第 2 版 §2-2)', () => {
    // 第126版(2026-11-08): tp-75 も OK(テスト教室 11/8 の送信)で外した。
    expect(byId.has('tp-75')).toBe(false)
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('tp-75')
  })

})

describe('第103版(2026-11-02・v1.5.672・決定記録 62): 「手入力データを採用」で通常授業を外したら単発削除と同じく予定数 −1', () => {
  const byId = new Map(VERIFICATION_CHECKLIST.items.map((item) => [item.id, item]))
  it('tp-75 の OK の目安に予定数 −1(§4-2 規則 1)と 2 回目の保存で減らないこと(INV-03)が書かれている(tp-74 は第107版で外した)', () => {
    // 第126版(2026-11-08): tp-75 は OK で外した。
    for (const id of ['tp-75']) expect(byId.has(id), id).toBe(false)
  })
})

// 2026-11-03 オーナー指示「送信をまとめてではなく一件ごとに」。
describe('項目ごとの送信', () => {
  const PNG = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString('base64')}`

  it('1 項目だけの本文(先頭マーカー＋結果行 1 行)。未確認・一覧に無い項目は null', () => {
    const draft = draftWith([['c-1', 'ok'], ['p-2', 'needs-fix', '行が高い\n文字も大きい']], 'その他メモ')
    const marker = buildVerificationChecklistMarker()
    expect(buildVerificationChecklistItemReportNote(draft, 'c-1', { items: FIXTURE_ITEMS })).toBe(`${marker}\n- c-1 OK`)
    // 他の項目・フリーメモは載せない。
    expect(buildVerificationChecklistItemReportNote(draft, 'p-2', { items: FIXTURE_ITEMS })).toBe(`${marker}\n- p-2 要改善: 行が高い / 文字も大きい`)
    expect(buildVerificationChecklistItemReportNote(draft, 'p-3', { items: FIXTURE_ITEMS })).toBeNull()
    expect(buildVerificationChecklistItemReportNote(draft, 'zz-9', { items: FIXTURE_ITEMS })).toBeNull()
  })

  it('長いメモでも必ず 1 通(分割しない・末尾を … で切る)', () => {
    const draft = draftWith([['c-1', 'needs-fix', 'あ'.repeat(5000)]])
    const note = buildVerificationChecklistItemReportNote(draft, 'c-1', { items: FIXTURE_ITEMS })!
    expect(note.length).toBeLessThanOrEqual(DEVELOPER_REPORT_NOTE_LIMIT)
    expect(note.startsWith(`${buildVerificationChecklistMarker()}\n- c-1 要改善: `)).toBe(true)
    expect(note.endsWith('…')).toBe(true)
    expect(note).not.toMatch(/\(\d+\/\d+\)/u)
  })

  it('フリーメモだけの本文。空なら null', () => {
    expect(buildVerificationChecklistOtherNotesReportNote(draftWith([['c-1', 'ok']], '印刷が重い'))).toBe(`${buildVerificationChecklistMarker()}\n- その他: 印刷が重い`)
    expect(buildVerificationChecklistOtherNotesReportNote(draftWith([['c-1', 'ok']], '  '))).toBeNull()
  })

  it('送信状態: 未確認→未送信→送信済み→(変えたら)変更あり。送ったらその項目の画像は下書きから外れる', () => {
    let draft = createEmptyVerificationChecklistDraft()
    expect(resolveVerificationChecklistItemSendState(draft, 'c-1')).toBe('unchecked')
    draft = setVerificationChecklistEntry(draft, 'c-1', { status: 'needs-fix', memo: '直して' })
    const added = addVerificationChecklistAttachment(draft, { itemId: 'c-1', name: 'a.png', dataUrl: PNG }, 'img-1')
    const other = addVerificationChecklistAttachment(added.draft, { itemId: 'p-2', name: 'b.png', dataUrl: PNG }, 'img-2')
    draft = other.draft
    expect(resolveVerificationChecklistItemSendState(draft, 'c-1')).toBe('unsent')
    expect(buildVerificationChecklistItemReportAttachments(draft, 'c-1').map((attachment) => attachment.label)).toEqual(['c-1'])

    draft = markVerificationChecklistItemSent(draft, 'c-1', { reportId: 'r-1', sentAt: '2026-11-03T00:00:00.000Z', attachmentCount: 1 })
    expect(resolveVerificationChecklistItemSendState(draft, 'c-1')).toBe('sent')
    expect(draft.sent['c-1']).toEqual({ status: 'needs-fix', memo: '直して', attachmentCount: 1, sentAt: '2026-11-03T00:00:00.000Z', reportId: 'r-1' })
    expect(draft.attachments.map((attachment) => attachment.itemId)).toEqual(['p-2'])
    expect(countVerificationChecklistProgress(draft, FIXTURE_ITEMS).unsent).toBe(1) // p-2 は画像で要改善になったまま未送信

    expect(resolveVerificationChecklistItemSendState(setVerificationChecklistMemo(draft, 'c-1', '直して(追記)'), 'c-1')).toBe('changed')
    expect(resolveVerificationChecklistItemSendState(setVerificationChecklistEntry(draft, 'c-1', { status: 'ok' }), 'c-1')).toBe('changed')
    const moreImage = addVerificationChecklistAttachment(draft, { itemId: 'c-1', name: 'c.png', dataUrl: PNG }, 'img-3').draft
    expect(resolveVerificationChecklistItemSendState(moreImage, 'c-1')).toBe('changed')
    // メモの改行や前後の空白だけの違いは変更扱いにしない(本文が同じになる)。
    expect(resolveVerificationChecklistItemSendState(setVerificationChecklistMemo(draft, 'c-1', ' 直して \n'), 'c-1')).toBe('sent')
  })

  it('送った記録は下書きの保存・読み戻しで残り、壊れた記録は捨てる', () => {
    const draft = markVerificationChecklistItemSent(draftWith([['c-1', 'ok']]), 'c-1', { reportId: 'r-1', sentAt: 'x', attachmentCount: 0 })
    expect(parseVerificationChecklistDraft(serializeVerificationChecklistDraft(draft)).sent).toEqual(draft.sent)
    const raw = JSON.stringify({ version: VERIFICATION_CHECKLIST.version, entries: {}, otherNotes: '', attachments: [], sent: { a: { status: 'unchecked' }, b: 'junk', c: { status: 'ok', memo: 1, attachmentCount: -3 } } })
    expect(parseVerificationChecklistDraft(raw).sent).toEqual({ c: { status: 'ok', memo: '', attachmentCount: 0, sentAt: '', reportId: '' } })
    // 送る前の旧形式(sent なし)の下書きも読める。
    expect(parseVerificationChecklistDraft(JSON.stringify({ version: VERIFICATION_CHECKLIST.version, entries: {} })).sent).toEqual({})
  })

  it('未確認の項目は送った記録を付けない', () => {
    const draft = createEmptyVerificationChecklistDraft()
    expect(markVerificationChecklistItemSent(draft, 'c-1', { reportId: 'r', sentAt: 'x', attachmentCount: 0 })).toBe(draft)
  })
})
// 2026-11-03 オーナー指示「(qs-2 を)対応したなら要改善の状態は外して、テキスト欄に前回のメモは残さなくていい。
// 上にある前回なにを送信したかの文章は残しても良い」。書き換えた項目(reworkedAt)の書き換え前の下書きを消す。
describe('書き換えた項目の下書きを消す(clearReworkedVerificationChecklistEntries)', () => {
  const item = (id: string, reworkedAt?: string) => ({ id, area: 'a', title: 't', steps: ['s'], introducedIn: 'v1.5.680', ...(reworkedAt ? { reworkedAt } : {}) })
  const sentDraft = (sentAt: string) => {
    let draft = setVerificationChecklistEntry(createEmptyVerificationChecklistDraft(), 'qs-2', { status: 'needs-fix', memo: '割当も解除して' })
    draft = markVerificationChecklistItemSent(draft, 'qs-2', { reportId: 'r1', sentAt, attachmentCount: 1 })
    return draft
  }

  it('書き換えより前に送った要改善とメモ・送った記録を消す(結果は未確認に戻る)', () => {
    const cleaned = clearReworkedVerificationChecklistEntries(sentDraft('2026-11-03T11:01:08.129Z'), [item('qs-2', '2026-11-03T11:40:00.000Z')])
    expect(getVerificationChecklistEntry(cleaned, 'qs-2')).toEqual({ status: 'unchecked', memo: '' })
    expect(cleaned.sent['qs-2']).toBeUndefined()
    expect(resolveVerificationChecklistItemSendState(cleaned, 'qs-2')).toBe('unchecked')
  })

  it('書き換え後に送り直した項目・書き換えていない項目は触らない(開き直しても消えない)', () => {
    const resent = sentDraft('2026-11-03T12:00:00.000Z')
    expect(clearReworkedVerificationChecklistEntries(resent, [item('qs-2', '2026-11-03T11:40:00.000Z')])).toBe(resent)
    const old = sentDraft('2026-11-03T11:01:08.129Z')
    expect(clearReworkedVerificationChecklistEntries(old, [item('qs-2')])).toBe(old)
  })

  it('まだ送っていない下書きは触らない', () => {
    const draft = setVerificationChecklistEntry(createEmptyVerificationChecklistDraft(), 'qs-2', { status: 'ok', memo: '' })
    expect(clearReworkedVerificationChecklistEntries(draft, [item('qs-2', '2026-11-03T11:40:00.000Z')])).toBe(draft)
  })

  it('正本で reworkedAt を付けた項目は、日時として読める(qs-2 は第107版で OK になり外した)', () => {
    for (const entry of VERIFICATION_CHECKLIST.items) {
      if (entry.reworkedAt) expect(Number.isNaN(Date.parse(entry.reworkedAt)), entry.id).toBe(false)
    }
    expect(VERIFICATION_CHECKLIST.items.some((entry) => entry.id === 'qs-2')).toBe(false)
  })

  it('パネルは開いたときに消してから出し、消したら保存し直す', () => {
    const panel = readFileSync(new URL('../components/developer-report/VerificationChecklistPanel.tsx', import.meta.url), 'utf8')
    expect(panel).toContain('const cleaned = clearReworkedVerificationChecklistEntries(loaded)')
    expect(panel).toContain('if (cleaned !== loaded) writeStorage(storageKey, serializeVerificationChecklistDraft(cleaned))')
  })
})

describe('第107版: 講師専用の特別講習(フリーメモ 20261103-105053536-c0f31680)', () => {
  it('講師専用のフリーメモは対応済み(to-1・to-2 は第108版で OK になり外した)', () => {
    expect(VERIFICATION_CHECKLIST_PROCESSED_REPORT_IDS).toContain('20261103-105053536-c0f31680')
    const ids = VERIFICATION_CHECKLIST.items.map((item) => item.id)
    expect(ids).not.toContain('to-1')
    expect(ids).not.toContain('to-2')
  })
})

describe('第107版(2026-11-03・v1.5.672 据え置き): 11/3 深夜の送信を受けた項目', () => {
  const byId = new Map(VERIFICATION_CHECKLIST.items.map((item) => [item.id, item]))

  it('OK の qs-2・lp-6・jd-3・jd-4 と、オーナーが不要とした tp-74 を外した', () => {
    for (const id of ['qs-2', 'lp-6', 'jd-3', 'jd-4', 'tp-74']) {
      expect(byId.has(id), id).toBe(false)
      expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS, id).not.toContain(id)
    }
  })

  it('保護者QRの黄色い枠のフリーメモは対応済み(pq-1 は第108版で OK になり外した)', () => {
    expect(byId.has('pq-1')).toBe(false)
    expect(VERIFICATION_CHECKLIST_PROCESSED_REPORT_IDS).toContain('20261103-142142896-15b7a2a8')
  })
})

describe('第108版(2026-11-03・v1.5.672 据え置き): 保護者用QRの名刺サイズ印刷', () => {
  const byId = new Map(VERIFICATION_CHECKLIST.items.map((item) => [item.id, item]))

  it('OK の pq-1・to-1・to-2 を外した', () => {
    for (const id of ['pq-1', 'to-1', 'to-2']) expect(byId.has(id), id).toBe(false)
  })

  it('pc-1 は第109版で OK(受付 20261104-225226706-9e21e4df)として外した。フリーメモ 2 件は対応済み', () => {
    expect(byId.has('pc-1')).toBe(false)
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('pc-1')
    expect(VERIFICATION_CHECKLIST_PROCESSED_REPORT_IDS).toContain('20261103-152520476-06446053')
    expect(VERIFICATION_CHECKLIST_PROCESSED_REPORT_IDS).toContain('20261103-152644666-20ccdda0')
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
  })
})

describe('第109版(2026-11-05・v1.5.689): 11/4 夜〜11/5 の送信(受付 20261104-225226706〜20261105-052350338)を受けた項目', () => {
  const byId = new Map(VERIFICATION_CHECKLIST.items.map((item) => [item.id, item]))

  it('OK の pc-1・tp-65・tp-67・jd-1・jd-2・tp-57・tp-58 を外した', () => {
    for (const id of ['pc-1', 'tp-65', 'tp-67', 'jd-1', 'jd-2', 'tp-57', 'tp-58']) expect(byId.has(id), id).toBe(false)
  })

  it('mn-1: 緑の机のメニューの文言とハイライト(フリーメモ 20261105-052334430-d93d690d)。第122版(2026-11-07)で OK として外した。残す項目のボタン名も新しい文言', () => {
    expect(byId.has('mn-1')).toBe(false)
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('mn-1')
    for (const entry of VERIFICATION_CHECKLIST.items) {
      for (const line of [...entry.steps, ...(entry.check ?? [])]) {
        expect(line, entry.id).not.toContain('「手入力データを採用」')
        expect(line, entry.id).not.toContain('「テンプレ授業を採用」')
        expect(line, entry.id).not.toContain('「テンプレの講師を採用」')
        expect(line, entry.id).not.toContain('「手入力の講師を採用」')
      }
    }
    expect(VERIFICATION_CHECKLIST_PROCESSED_REPORT_IDS).toContain('20261105-052334430-d93d690d')
    // 「テンプレ保存で自動並び替えが悪さしている」はチャットで回答(保存は並び替えない)→ 対応済み。
    expect(VERIFICATION_CHECKLIST_PROCESSED_REPORT_IDS).toContain('20261105-051121999-f9830cf4')
  })

  it('tp-70: 講師だけのテンプレ机では手で置いた生徒を席に残し、講師だけ緑(オーナー決定 2026-11-05)は第126版で OK として外した', () => {
    expect(byId.has('tp-70')).toBe(false)
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('tp-70')
  })
})

describe('第111版(2026-11-05・v1.5.691): 11/5 深夜の送信(受付 20261105-185258693〜20261105-190236797・版 v1.5.689)を受けた項目', () => {
  const byId = new Map(VERIFICATION_CHECKLIST.items.map((item) => [item.id, item]))

  it('OK の v2-2(講師の休み)・v2-4(丸ごと振替の付け替え)は外した', () => {
    for (const okId of ['v2-2', 'v2-4']) expect(byId.has(okId), okId).toBe(false)
    for (const okId of ['v2-2', 'v2-4']) expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS, okId).not.toContain(okId)
  })

  it('v2-1(並び替え・案 A)は第113版で OK(受付 20261105-234131521-0222eafb)として外した。案 A の配線はコードに残る', () => {
    expect(byId.has('v2-1')).toBe(false)
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('v2-1')
    const source = readFileSync(path.resolve(process.cwd(), 'src/components/schedule-board/ScheduleBoardScreen.tsx'), 'utf8')
    // 案 A の配線: 並び替えはテンプレ由来の机を固定せず(collectTemplateOriginDeskIds は廃止)、差分反映の直前に並びを戻す
    expect(source).not.toContain('collectTemplateOriginDeskIds(cell)')
    expect(source).toContain('restoreTemplateDeskOrderForDiff')
  })

  it('tp-64 要改善「講師がバッティングしていなければ講師のセルは緑表示しなくていい」→ 講師欄の緑は講師のぶつかりだけ(第116版で OK として外した)', () => {
    expect(byId.has('tp-64')).toBe(false)
  })

  it('フリーメモ 2 件(確認リストの準備を自動で作る・20261105-190026128 / 20261105-190336460)はオーナー判断待ちなので対応済みにしない', () => {
    expect(VERIFICATION_CHECKLIST_PROCESSED_REPORT_IDS).not.toContain('20261105-190026128-0be8a06a')
    expect(VERIFICATION_CHECKLIST_PROCESSED_REPORT_IDS.some((id) => id.startsWith('20261105-190026128') || id.startsWith('20261105-190336460'))).toBe(false)
  })
})

describe('「準備する」(自動準備・2026-11-06 案 C 第 1 段・spec-developer-report §E-2-4)', () => {
  // 第113版(2026-11-06): OK で外した項目(v2-1)の準備の処理は checklistPrep.ts に残してよい(再び載せるときにすぐ使える)。
  // 逆向き＝確認リストに autoPrep を付けたのに準備の処理が無い、は押しても断られるので許さない。
  // 確認リストから外したが準備の処理を残している項目(OK で外した順)。ここと autoPrep の項目を合わせると CHECKLIST_PREP_ITEM_IDS と一致する(打ち間違いを検出する)。
  // 第116版(2026-11-07): tp-64 も OK で外した(準備の処理は mn-1・tp-66 が同じ置き方で使う)。
  // 第122版(2026-11-07): tp-69・mn-1・tp-66・tp-71 も OK で外した(準備の処理は残す)。
  // 第126版(2026-11-08): tp-72・tp-75・tp-59・tp-70・v2-3・v2-6 も OK で外した(準備の処理は残す)。
  const PREP_RETAINED_AFTER_OK = ['v2-1', 'tp-64', 'tp-69', 'mn-1', 'tp-66', 'tp-71', 'tp-72', 'tp-75', 'tp-59', 'tp-70', 'v2-3', 'v2-6']
  it('autoPrep の項目は必ず checklistPrep.ts の CHECKLIST_PREP_ITEM_IDS にあり、外した項目の準備は PREP_RETAINED_AFTER_OK に明示する', () => {
    const autoPrepIds = VERIFICATION_CHECKLIST.items.filter((item) => item.autoPrep).map((item) => item.id)
    // 第126版(2026-11-08): OK で外して「準備する」付きの項目が今は無い(0 件でもよい)。
    for (const id of autoPrepIds) expect(CHECKLIST_PREP_ITEM_IDS as readonly string[], id).toContain(id)
    for (const id of PREP_RETAINED_AFTER_OK) expect(autoPrepIds, id).not.toContain(id)
    expect([...autoPrepIds, ...PREP_RETAINED_AFTER_OK].sort()).toEqual([...CHECKLIST_PREP_ITEM_IDS].sort())
  })

  it('autoPrep の項目は操作の最初の手順が「準備する」を押す文', () => {
    for (const item of VERIFICATION_CHECKLIST.items.filter((entry) => entry.autoPrep)) {
      expect(item.steps[0], item.id).toMatch(/^「準備する」を押/u)
    }
  })
})

describe('第112版(2026-11-06・v1.5.692): 確認リストの「準備する」(自動準備・案 C 第 1 段)', () => {
  const byId = new Map(VERIFICATION_CHECKLIST.items.map((item) => [item.id, item]))
  it('ap-1(「準備する」そのものの確認)は第113版で OK(受付 20261105-234703564-69ea3707)として外した', () => {
    expect(byId.has('ap-1')).toBe(false)
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('ap-1')
  })
})

describe('第113版(2026-11-06・v1.5.693): 11/6 朝の送信(版 v1.5.692)を受けた項目', () => {
  const byId = new Map(VERIFICATION_CHECKLIST.items.map((item) => [item.id, item]))

  it('ap-2(「準備する」ボタンは項目の左側・ap-1 のメモ)は第116版で OK として外した', () => {
    expect(byId.has('ap-2')).toBe(false)
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('ap-2')
  })

  it('tp-64・tp-66: 講師欄の下の行(手置き講師)が隠れていた表示の不具合を直したので再確認(第116版で tp-64 は OK として外した)', () => {
    expect(byId.has('tp-64')).toBe(false)
    // 第122版(2026-11-07): tp-66 も OK で外した。
    expect(byId.has('tp-66')).toBe(false)
  })

  it('ap-3(後片づけ)は第122版(2026-11-07)で OK として外した', () => {
    expect(byId.has('ap-3')).toBe(false)
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('ap-3')
  })

  it('ap-1 のメモ「やることも自動化」はオーナー判断待ち(進行中テーマ台帳に載せる)', () => {
    const ledger = readFileSync(path.resolve(process.cwd(), 'src/utils/developmentStatusLedger.ts'), 'utf8')
    // 第118版(2026-11-07): 見出し「やること」は「操作」に改めた。懸案の記録は台帳の notes に残る。
    expect(ledger).toContain('やることの自動化は懸案')
  })
})

describe('「準備する」の中身と確認の目安を揃える(regression-reviewer 要修正 1・2・2026-11-06)', () => {
  const byId = new Map(VERIFICATION_CHECKLIST.items.map((item) => [item.id, item]))

  it('tp-64 の準備(テンプレの席への登録と保存まで自動)は第116版で OK になった。同じ置き方を使う mn-1・tp-66 も第122版(2026-11-07)で OK として外した', () => {
    for (const id of ['tp-64', 'mn-1', 'tp-66']) expect(byId.has(id), id).toBe(false)
  })
})

describe('第116版(2026-11-07・v1.5.696): 11/7 未明の送信(版 v1.5.695)と「準備する」の第 3 段(§E-2-4-3)', () => {
  const byId = new Map(VERIFICATION_CHECKLIST.items.map((item) => [item.id, item]))

  it('OK の ap-2・tp-64・wc-1・wc-2 を外した', () => {
    for (const id of ['ap-2', 'tp-64', 'wc-1', 'wc-2']) {
      expect(byId.has(id), id).toBe(false)
      expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS, id).not.toContain(id)
    }
  })

  it('「準備する」を付けた tp-59・tp-70 は第126版(2026-11-08)で OK として外した。準備の処理は残る(PREP_RETAINED_AFTER_OK)', () => {
    for (const id of ['tp-59', 'tp-70']) {
      expect(byId.has(id), id).toBe(false)
      expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS, id).not.toContain(id)
      expect(CHECKLIST_PREP_ITEM_IDS as readonly string[], id).toContain(id)
    }
    expect(VERIFICATION_CHECKLIST.items.filter((item) => item.autoPrep && item.introducedIn === 'v1.5.696')).toEqual([])
  })

  it('ap-3(「後片づけ」)は第122版(2026-11-07)で OK として外した', () => {
    expect(byId.has('ap-3')).toBe(false)
  })
})

describe('第117版(2026-11-07・v1.5.697): 「準備する」の第 4 段(オーナー回答「残りの項目にも生徒や講師の配置の前提条件が必要な場合、準備するをつけて」)', () => {
  const byId = new Map(VERIFICATION_CHECKLIST.items.map((item) => [item.id, item]))
  const STAGE4 = ['tp-72', 'tp-75', 'v2-3', 'v2-6']

  it('tp-72・tp-75・v2-3・v2-6 は第126版(2026-11-08)で OK として外した。準備の処理は残る。v2-5(今あるデータを見る項目)には付けない', () => {
    const autoPrepIds = VERIFICATION_CHECKLIST.items.filter((item) => item.autoPrep).map((item) => item.id)
    for (const id of STAGE4) {
      expect(byId.has(id), id).toBe(false)
      expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS, id).not.toContain(id)
      expect(CHECKLIST_PREP_ITEM_IDS as readonly string[], id).toContain(id)
    }
    expect(autoPrepIds).not.toContain('v2-5')
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
  })
})

// 第118版(2026-11-07・オーナー指示「確認リストの文章が多すぎる。詳細や結果は文章にする必要はない。確認すべき項目を盤面でどうなっていればよいかを
// 簡潔に書いて。準備する→操作→結果を確認する くらいシンプルに」・「オーナーの決定」はオーナー選択で消す・見本画像は「まず文章だけ」)。
describe('第118版(2026-11-07): 文面は「準備 → 操作 → 結果」の短い言い切り', () => {
  // 画面の文字(ボタン名・メニュー名)は「」で引いてそのまま書くので、長さは「」の外だけで数える。
  const outsideQuotes = (line: string) => line.replace(/「[^「」]*(?:「[^「」]*」[^「」]*)*」/gu, '')
  // 第119版(2026-11-07): {{prep:キー}} は押す前の既定の言葉(講師 X・生徒 A など)に置き換えてから数える(画面に出る長さ)。
  const lengthOf = (line: string) => [...outsideQuotes(resolveChecklistPrepFactTokens(line))].length

  it('「オーナーの決定」の説明を持たない', () => {
    for (const item of VERIFICATION_CHECKLIST.items) expect('ownerDecision' in item, item.id).toBe(false)
  })

  it('題名・操作・確認の各行は「」の外で 40 字まで。結果は 3 つまで', () => {
    for (const item of VERIFICATION_CHECKLIST.items) {
      expect(item.check?.length ?? 0, `${item.id} の結果が多すぎる`).toBeLessThanOrEqual(3)
      for (const line of [item.title, ...item.steps, ...(item.check ?? [])]) {
        expect(lengthOf(line), `${item.id}: ${line}`).toBeLessThanOrEqual(40)
      }
    }
  })

  it('「準備する」の付いた項目の準備の手順は同じ一文(何を置くかは押したあとの結果の文に出る)', () => {
    for (const item of VERIFICATION_CHECKLIST.items.filter((entry) => entry.autoPrep)) expect(item.steps[0], item.id).toBe('「準備する」を押して「保存」')
  })

  it('結果は画面の形で書く(確認の画面の「詳細」の文を書き写さない)', () => {
    for (const item of VERIFICATION_CHECKLIST.items) {
      for (const line of item.check ?? []) expect(line, item.id).not.toContain('「詳細」')
    }
  })
})

// 第119版(2026-11-07・オーナー指示「など細かい事象説明は不要。今のシンプルにした文に、いつの誰を追記して。わかりにくいので。」):
// 「準備する」の結果の文は短くし、何を置いたか(いつ・どの机・誰)は項目の操作・確認の文に {{prep:キー}} で差し込む
// (パネルがその項目の最後の準備結果の facts で置き換える。facts が無ければ既定の言葉)。送信本文(項目 id とメモ)には影響しない。
describe('第119版(2026-11-07): 項目の文に準備の日付と名前を差し込む({{prep:キー}})', () => {
  const byId = new Map(VERIFICATION_CHECKLIST.items.map((item) => [item.id, item]))
  const autoPrepItems = VERIFICATION_CHECKLIST.items.filter((item) => item.autoPrep)
  const linesOf = (item: VerificationChecklistItem) => [item.title, ...item.steps, ...(item.check ?? [])]

  it('resolveChecklistPrepFactTokens: facts の値で置き換え、無い・空のキーは既定の言葉にする(生の {{prep: は残さない)', () => {
    const line = '{{prep:slot}} {{prep:deskA}} の下の行の講師名({{prep:X}})'
    expect(resolveChecklistPrepFactTokens(line, { slot: '2/2(火) 2限', deskA: '机 2', X: '講師A' })).toBe('2/2(火) 2限 机 2 の下の行の講師名(講師A)')
    expect(resolveChecklistPrepFactTokens(line)).toBe(`${CHECKLIST_PREP_FACT_DEFAULTS.slot} ${CHECKLIST_PREP_FACT_DEFAULTS.deskA} の下の行の講師名(${CHECKLIST_PREP_FACT_DEFAULTS.X})`)
    expect(resolveChecklistPrepFactTokens(line, { slot: '2/2(火) 2限', X: '  ' })).toBe(`2/2(火) 2限 ${CHECKLIST_PREP_FACT_DEFAULTS.deskA} の下の行の講師名(${CHECKLIST_PREP_FACT_DEFAULTS.X})`)
    expect(CHECKLIST_PREP_FACT_DEFAULTS.slot).toBe('準備したコマ')
    expect(CHECKLIST_PREP_FACT_DEFAULTS.X).toBe('講師 X')
    expect(CHECKLIST_PREP_FACT_DEFAULTS.A).toBe('生徒 A')
    expect(resolveChecklistPrepFactTokens('トークンなし')).toBe('トークンなし')
  })

  it('resolveVerificationChecklistText は {{student:ID}} と {{prep:キー}} を同じ場所で一緒に置き換える', () => {
    expect(resolveVerificationChecklistText('{{student:s001}} と {{prep:X}}', (id) => (id === 's001' ? '生徒の名前' : null), { X: '講師A' })).toBe('生徒の名前 と 講師A')
    expect(resolveVerificationChecklistText('{{prep:X}}')).toBe(CHECKLIST_PREP_FACT_DEFAULTS.X)
  })

  it('項目の文に使う {{prep:キー}} はすべて既定の言葉を持つ。置き換えた後に生の {{prep: は残らない', () => {
    for (const item of VERIFICATION_CHECKLIST.items) {
      for (const key of listChecklistPrepFactTokenKeys(item)) expect(Object.keys(CHECKLIST_PREP_FACT_DEFAULTS), `${item.id}: ${key}`).toContain(key)
      for (const line of linesOf(item)) {
        expect(resolveChecklistPrepFactTokens(line), item.id).not.toContain('{{prep:')
        expect(resolveVerificationChecklistText(line, () => '名前'), item.id).not.toContain('{{prep:')
      }
    }
  })

  it('{{prep:キー}} は「準備する」の付いた項目の操作・確認だけに書く(題名と「準備する」の手順の文には書かない)', () => {
    for (const item of VERIFICATION_CHECKLIST.items) {
      expect(item.title, item.id).not.toMatch(CHECKLIST_PREP_FACT_TOKEN)
      const prepIndex = findVerificationChecklistPrepStepIndex(item)
      if (prepIndex >= 0) expect(item.steps[prepIndex], item.id).not.toMatch(CHECKLIST_PREP_FACT_TOKEN)
      if (!item.autoPrep) expect(listChecklistPrepFactTokenKeys(item), item.id).toEqual([])
    }
  })

  it('「準備する」の付いた項目はどれも、いつ(日付)と誰(講師・生徒・体験の名前)を操作・確認の文に差し込む', () => {
    // 第126版(2026-11-08): 「準備する」付きの項目は今は無い(あれば下の検査が効く)。
    const when = ['slot', 'dayA']
    const who = ['X', 'Y', 'W', 'A', 'B', 'C', 'R', 'trial']
    for (const item of autoPrepItems) {
      const keys = listChecklistPrepFactTokenKeys(item)
      expect(keys.some((key) => when.includes(key)), `${item.id}: いつ`).toBe(true)
      expect(keys.some((key) => who.includes(key)), `${item.id}: 誰`).toBe(true)
    }
  })

  it('tp-70 の操作・確認(オーナー指示の例)は第126版で OK として外した。日付・机・講師・体験の差し込みの仕組みは resolveVerificationChecklistText で残る(tp-69 は第122版で外した)', () => {
    expect(byId.has('tp-69')).toBe(false)
    expect(byId.has('tp-70')).toBe(false)
    const facts = { slot: '2/2(火) 2限', deskA: '机 2', X: '講師A', Y: '講師B', trial: '体験 生徒B' }
    expect(resolveVerificationChecklistText('{{prep:slot}} {{prep:deskA}} の下の行の講師名({{prep:X}}) →「下段(手入力)の講師を採用する」', undefined, facts)).toBe('2/2(火) 2限 机 2 の下の行の講師名(講師A) →「下段(手入力)の講師を採用する」')
    expect(resolveVerificationChecklistText('{{prep:trial}}は席に 1 行のまま、講師欄だけ上={{prep:Y}}・下={{prep:X}}(緑)', undefined, facts)).toBe('体験 生徒Bは席に 1 行のまま、講師欄だけ上=講師B・下=講師A(緑)')
  })

  it('ap-4(この変更の確認)は第122版(2026-11-07)で OK として外した。版は v1.5.697 据え置き', () => {
    expect(byId.has('ap-4')).toBe(false)
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('ap-4')
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
  })

  it('送信本文は項目 id と結果・メモだけ(準備の facts は載らない)', () => {
    const draft = setVerificationChecklistEntry(createEmptyVerificationChecklistDraft(), 'pr-1', { status: 'ok' })
    const note = buildVerificationChecklistItemReportNote(draft, 'pr-1', { items: VERIFICATION_CHECKLIST.items }) ?? ''
    expect(note).toContain('pr-1')
    expect(note).not.toContain('{{prep:')
    expect(note).not.toContain(CHECKLIST_PREP_FACT_DEFAULTS.X)
  })
})

// 第120版(2026-11-07・オーナー指示「確認リストがわかりずらいので、準備する→操作 にこだわらず、操作の手順の一つとして、正しい手順で準備するを交えて。
// なので項目は 操作 → 確認 だけ」)。準備の欄を無くし、準備は操作の手順に正しい順で入れる。見出しは「操作」「確認」の 2 つ。
describe('第120版(2026-11-07): 項目は「操作 → 確認」の 2 段(準備は操作の手順の 1 つ)', () => {
  const byId = new Map(VERIFICATION_CHECKLIST.items.map((item) => [item.id, item]))

  it('準備の欄(prep)を持つ項目は無い', () => {
    for (const item of VERIFICATION_CHECKLIST.items) expect('prep' in item, item.id).toBe(false)
  })

  it('「準備する」の手順の位置: autoPrep の項目は最初の手順、ほかの項目は -1', () => {
    for (const item of VERIFICATION_CHECKLIST.items) {
      expect(findVerificationChecklistPrepStepIndex(item), item.id).toBe(item.autoPrep ? 0 : -1)
    }
    expect(findVerificationChecklistPrepStepIndex({ autoPrep: true, steps: ['A をする', '「準備する」を押して「保存」'] })).toBe(1)
    expect(findVerificationChecklistPrepStepIndex({ steps: ['「準備する」を押して「保存」'] })).toBe(-1)
    expect(findVerificationChecklistPrepStepIndex({ autoPrep: true, steps: ['テンプレを保存する'] })).toBe(-1)
  })

  it('準備だった手順は操作の最初に正しい順で入っている(後ろの手順は元のまま)', () => {
    // 第122版(2026-11-07): ap-3・ta-1・v2-5・sd-1・sd-2・pl-1・tp-71 は OK で外した。
    for (const id of ['ap-3', 'ta-1', 'v2-5', 'sd-1', 'sd-2', 'pl-1', 'tp-71']) expect(byId.has(id), id).toBe(false)
    // 第128版(2026-11-08): mg-2 も OK で外した。
    expect(byId.has('mg-2')).toBe(false)
    // 第119版(2026-11-07): 準備の後の手順には {{prep:キー}} で日付と名前が入る。
    // 第126版(2026-11-08): tp-72 は OK で外した。
    expect(byId.has('tp-72')).toBe(false)
  })

  it('この変更の確認項目 c-8 は第122版(2026-11-07)で OK として外した(版は据え置き)', () => {
    expect(byId.has('c-8')).toBe(false)
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('c-8')
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
  })
})

describe('第126〜128版(2026-11-08): テスト教室・開発用教室の 11/8 の送信を受けた項目と、4 機能の全教室展開の確認', () => {
  const byId = new Map(VERIFICATION_CHECKLIST.items.map((item) => [item.id, item]))
  // 第126版: テスト教室 11/8 の送信(受付 20261108-061901253〜20261108-075950295)で OK の 14 件。
  // 第128版: 開発用教室 11/8 の送信(受付 20261108-140209277〜20261108-141722435)で se-9・se-10・mg-2 も OK → 確認リストは全部 OK。
  const REMOVED = ['tp-72', 'tp-75', 'tp-59', 'tp-70', 'v2-3', 'v2-6', 'se-1', 'se-2', 'se-3', 'se-4', 'se-5', 'se-6', 'se-7', 'se-8', 'se-9', 'se-10', 'mg-2']

  it('版は v1.5.711(OK 済みを外したので上げる)。項目は 4 機能の全教室展開を本番の教室で見るだけの pr-1〜pr-3 と、第129版の pr-4(第130版で tr-1 を足した・版は据え置き)', () => {
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
    // 第131版(2026-11-10): tf-1 を足した(版は据え置き)。第132版(2026-11-10): tf-2 を足した(版は据え置き)。第133版(2026-11-10): tf-3 を足した(版は据え置き)。
    // 第134版(2026-11-11): tf-4 を足した(版は据え置き)。第135版(2026-11-11): rs-1 を足した(版は据え置き)。
    // 第136版(2026-11-11): hd-1 を足した(版は据え置き)。第137版(2026-11-11): te-1 を足した(版は据え置き)。
    // 第138版(2026-11-12): wd-1 を足した(版は据え置き)。第140版(2026-11-14): pc-2 を足した(版は据え置き)。第141版(2026-11-15): bs-2 を足した(版は据え置き)。
    expect(VERIFICATION_CHECKLIST.items.map((item) => item.id)).toEqual(['pr-1', 'pr-2', 'pr-3', 'pr-4', 'tr-1', 'tf-1', 'tf-2', 'tf-3', 'tf-4', 'rs-1', 'hd-1', 'te-1', 'wd-1', 'ti-1', 'pc-2', 'bs-2', 'sq-1', 'bs-3', 'ig-1', 'ig-2', 'ig-3', 'pc-3', 'us-1', 'ds-1', 'lx-2', 'lx-3', 'gp-1', 'gp-2', 'gp-3', 'gp-4', 'gp-5', 'gp-6', 'ef-1', 'ef-2', 'rt-1', 'rc-1', 'co-2', 'ad-1', 'co-3', 'ro-1', 'my-1', 'my-2', 'mk-1', 'mk-2', 'nc-1', 'nc-2', 'nc-3', 'nc-4', 'nc-5', 'mk-3', 'ur-1', 'ur-2', 'gd-1'])
  })

  it('第129版: pr-4(作成済みの講習がすべて非公開)は v1.5.712 で追加・開発用教室だけ・本番の教室では公開を押さない。pr-2 も「非公開」へ', () => {
    const item = byId.get('pr-4')!
    expect(item.introducedIn).toBe('v1.5.712')
    expect(item.area).toBe('特別講習データ')
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('pr-4')
    expect(item.steps[0]).toContain('本番の教室')
    expect(item.steps[0]).toContain('押さない')
    expect(item.check!.join('\n')).toContain('すべて「非公開」')
    expect(byId.get('pr-2')!.check!.join('\n')).toContain('すべて「非公開」')
    expect(byId.get('pr-2')!.check!.join('\n')).not.toContain('公開のまま')
  })

  it('OK の 17 件は外した(テスト教室からも消える・テスト教室に出す項目は無い)', () => {
    for (const id of REMOVED) {
      expect(byId.has(id), id).toBe(false)
      expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS, id).not.toContain(id)
    }
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).toEqual(['nc-1', 'nc-2', 'nc-3', 'nc-4', 'nc-5']) // 第162版(2026-12-17): 同席不可の 5 項目だけをテスト教室に出す(それまでは空)
  })

  it('pr-1〜pr-3 は v1.5.711 で追加・開発用教室だけ・本番の教室では押さずに見るだけ(QR 発行・講習作成・テンプレ保存をしない)', () => {
    for (const id of ['pr-1', 'pr-2', 'pr-3']) {
      const item = byId.get(id)!
      expect(item.introducedIn, id).toBe('v1.5.711')
      expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain(id)
      expect(item.steps[0], id).toContain('本番の教室')
      expect(item.steps.join('\n'), id).toMatch(/押さなくてよい|作らなくてよい/u)
      expect(item.autoPrep, id).toBeUndefined()
    }
    expect(byId.get('pr-1')!.area).toBe('基本データ')
    expect(byId.get('pr-1')!.check!.join('\n')).toContain('「QR」ボタンがある')
    expect(byId.get('pr-2')!.area).toBe('特別講習データ')
    expect(byId.get('pr-2')!.check!.join('\n')).toContain('「保護者への公開」')
    expect(byId.get('pr-2')!.check!.join('\n')).toContain('「講師専用」')
    expect(byId.get('pr-3')!.area).toBe('コマ表')
    expect(byId.get('pr-3')!.check!.join('\n')).toContain('「休み」')
  })

  // 戻しの記録 FEATURE_ROLLBACKS に載せた戻しはその範囲を期待する(記録の無い変更は落ちる)。戻したら pr-1〜pr-3 の項目は手順書どおり見直す。
  it('pr-1〜pr-3 は、昇格した 4 本の機能フラグが all-classrooms であることの画面側の確認(記録された戻しがあればその範囲・項目も見直す)', () => {
    for (const key of ['parentPortalQr', 'lectureSchedulePublishToggle', 'teacherOnlySpecialSession', 'templateDiffApply'] as const) {
      expect(featureRolloutRegistry[key].scope, key).toBe(resolveExpectedFeatureScope(key))
    }
  })
})

// 第130版(2026-11-09・v1.5.714 で入る・版は v1.5.711 据え置き＝確認中の版へ項目を足しただけ): 自動処理(盤面を開いたときと基本データ変更時の再反映・起動時の自己修復・QR 提出の反映)が机を変えたとき、
// 変わった机の要約を操作痕跡に残す(spec-developer-report §D-3)。報告画面には最近の操作が出ないので、確認は画面で見えること
// (保存できる・机が勝手に動かない)にし、記録の行は Claude がツールで読む。
describe('第130版(2026-11-09・版は v1.5.711 据え置き): 自動処理を操作痕跡に残す確認 tr-1', () => {
  const item = VERIFICATION_CHECKLIST.items.find((entry) => entry.id === 'tr-1')!

  it('v1.5.714 で追加(版は v1.5.711 据え置き)・開発用教室だけ・準備するは付けない', () => {
    expect(item).toBeDefined()
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
    expect(item.introducedIn).toBe('v1.5.714')
    expect(item.area).toBe('コマ表')
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('tr-1')
    expect(item.autoPrep).toBeUndefined()
  })

  // 修正ラウンド 1(レビュー Important-2): 基本データの画面で通常授業の時限は変えられない(テンプレの Excel 入出力だけ・盤面の通常授業はテンプレの行が優先)。
  // 今の画面でできる「表示名を 1 字変える」で再反映を起こし、元に戻して保存する。記録の行は盤面を開いたときの再反映として残り、Claude がツールで読む。
  it('操作は基本データで表示名を 1 字変える → 保存 → 元に戻して保存。確認は画面で見えること。記録は Claude がツールで読むと書く', () => {
    expect(item.steps[0]).toContain('基本データ')
    expect(item.steps[0]).toContain('表示名')
    expect(item.steps[0]).not.toContain('時限')
    expect(item.steps[1]).toContain('「保存」')
    expect(item.steps[2]).toContain('元に戻して「保存」')
    expect(`${item.title}\n${item.steps.join('\n')}`).toContain('Claude がツールで読む')
    const check = item.check!.join('\n')
    expect(check).toContain('「保存」できる')
    expect(check).toContain('机の名前だけ新しい名前になる')
    expect(check).toContain('勝手に動いていない')
  })
})

// 第131版(2026-11-10・v1.5.715 で入る・版は v1.5.711 据え置き＝確認中の版へ項目を足しただけ): 緑が丘の報告(先の反映日のテンプレが保存済みの教室で、
// 並べ替えた週へテンプレを保存すると手入力の生徒が講師の机から離れた・INV-02)の修正の確認。
describe('第131版(2026-11-10・版は v1.5.711 据え置き): 先の反映日のテンプレがあっても手入力が講師の机から動かない確認 tf-1', () => {
  const item = VERIFICATION_CHECKLIST.items.find((entry) => entry.id === 'tf-1')!

  it('v1.5.715 で追加(版は v1.5.711 据え置き)・開発用教室だけ・準備するは付けない', () => {
    expect(item).toBeDefined()
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
    expect(item.introducedIn).toBe('v1.5.715')
    expect(item.area).toBe('コマ表')
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('tf-1')
    expect(item.autoPrep).toBeUndefined()
  })

  it('操作は 先の反映日で保存 → 来週を並べ替えて保存 → 来週の反映日で保存。確認は講師の机にいる・2 行にならない・講師のいない机へ移らない', () => {
    expect(item.steps).toHaveLength(3)
    expect(item.steps[0]).toContain('2か月先')
    expect(item.steps[1]).toContain('「上に詰めて並べ替え」')
    expect(item.steps[2]).toContain('来週')
    expect(item.check).toEqual(['手で置いた生徒は同じ講師の机にいる', 'その机が2行(緑)にならない', '講師のいない机へ移っていない'])
  })
})

// 第132版(2026-11-10・v1.5.716 で入る・版は v1.5.711 据え置き＝確認中の版へ項目を足しただけ): オーナー決定「手入力は講師について行く」
// (緑が丘の報告・INV-02)の確認。テンプレで講師の机番号を変えて保存すると、手入力が講師の新しい机へ・講師がいなくなった机の手入力は下の空き机へ。
describe('第132版(2026-11-10・版は v1.5.711 据え置き): 手入力が講師について行く確認 tf-2', () => {
  const item = VERIFICATION_CHECKLIST.items.find((entry) => entry.id === 'tf-2')!

  it('v1.5.716 で追加(版は v1.5.711 据え置き)・開発用教室だけ・準備するは付けない・tf-1 は残す', () => {
    expect(item).toBeDefined()
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
    expect(item.introducedIn).toBe('v1.5.716')
    expect(item.area).toBe('コマ表')
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('tf-2')
    expect(item.autoPrep).toBeUndefined()
    expect(VERIFICATION_CHECKLIST.items.some((entry) => entry.id === 'tf-1')).toBe(true)
  })

  it('操作は 手で置いて保存 → テンプレで講師Aを移し講師Bを外す → 来週の反映日で保存。確認は講師の新しい机・下の空き机・2 行にならない', () => {
    expect(item.steps).toHaveLength(3)
    expect(item.steps[0]).toContain('手で置いて')
    expect(item.steps[1]).toContain('講師Aを空いた机へ移し')
    expect(item.steps[1]).toContain('講師Bを外す')
    expect(item.steps[2]).toContain('来週')
    expect(item.check).toEqual(['講師Aの机の生徒は講師Aの新しい机にいる', '講師Bの机の生徒はテンプレの机より下の空き机(講師なし)にいる', 'どの机も2行(緑)になっていない'])
  })
})

// 第133版(2026-11-10・v1.5.717 で入る・版は v1.5.711 据え置き＝確認中の版へ項目を足しただけ): オーナー決定「手で置いた講師とテンプレの同じ講師は合流」(§9-1 の改定・
// 緑が丘の報告「テンプレで入れた先生が消えちゃう」・INV-01／INV-02)の確認。
describe('第133版(2026-11-10・版は v1.5.711 据え置き): 手で置いた講師とテンプレの同じ講師が 1 机にまとまる確認 tf-3', () => {
  const item = VERIFICATION_CHECKLIST.items.find((entry) => entry.id === 'tf-3')!

  it('v1.5.717 で追加(版は v1.5.711 据え置き)・開発用教室だけ・準備するは付けない・tf-1／tf-2 は残す', () => {
    expect(item).toBeDefined()
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
    expect(item.introducedIn).toBe('v1.5.717')
    expect(item.area).toBe('コマ表')
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('tf-3')
    expect(item.autoPrep).toBeUndefined()
    for (const id of ['tf-1', 'tf-2']) expect(VERIFICATION_CHECKLIST.items.some((entry) => entry.id === id), id).toBe(true)
  })

  it('操作は 講師Xを手で置いて保存 → テンプレで講師Xを別の机に入れる → 来週の反映日で保存。確認は X が 1 机・生徒が講師なしにならない・2 行にならない', () => {
    expect(item.steps).toHaveLength(3)
    expect(item.steps[0]).toContain('講師Xを手で置き')
    // regression-reviewer M-3: 手入力の生徒（生徒 2 の席）とテンプレの生徒（生徒 1 の席）が同じ席でぶつからない置き方（確認の「2 行にならない」と合う）
    expect(item.steps[0]).toContain('生徒2の席')
    expect(item.steps[1]).toContain('別の机')
    expect(item.steps[1]).toContain('生徒1の席')
    expect(item.steps[2]).toContain('来週')
    expect(item.check).toEqual(['講師Xはそのコマで1つの机だけにいる', 'テンプレの生徒も手で置いた生徒も講師なしになっていない', '講師欄が2行(緑)になっていない'])
  })
})

// 第134版(2026-11-11・v1.5.719 で入る・版は v1.5.711 据え置き＝確認中の版へ項目を足しただけ): オーナー決定「A をなおして」(§9-23・Issue #84・INV-02／INV-01)。
// 別の講師 W の授業に手で X を入れた机で、テンプレが W を外して X を置くとき、X が生徒と一緒に残る(X だけが空き机へ移らない)ことの確認。
describe('第134版(2026-11-11・版は v1.5.711 据え置き): 講師を替えた机の講師がテンプレにいれば生徒と一緒に残る確認 tf-4', () => {
  const item = VERIFICATION_CHECKLIST.items.find((entry) => entry.id === 'tf-4')!

  it('v1.5.719 で追加(版は v1.5.711 据え置き)・開発用教室だけ・準備するは付けない(tf-1〜tf-3 と同じ)・tf-1〜tf-3 は残す', () => {
    expect(item).toBeDefined()
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
    expect(item.introducedIn).toBe('v1.5.719')
    expect(item.area).toBe('コマ表')
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('tf-4')
    expect(item.autoPrep).toBeUndefined()
    for (const id of ['tf-1', 'tf-2', 'tf-3']) expect(VERIFICATION_CHECKLIST.items.some((entry) => entry.id === id), id).toBe(true)
  })

  it('操作は 講師Wの机の講師を講師Xに替えて保存 → テンプレで X の机にその生徒(W は別の生徒か外す) → 来週の反映日で保存。確認は X が 1 机・生徒が X の机・X だけ空き机へ移らない', () => {
    expect(item.steps).toHaveLength(3)
    expect(item.steps[0]).toContain('講師Xに替えて')
    // 追加 2(2026-11-11 レビュー): X がそのコマのテンプレに居ないこともあるので「無ければ足す」を添えた
    expect(item.steps[1]).toContain('講師Xの机(無ければ足す)にその生徒を入れ')
    // 追加 1(2026-11-11・§9-15 の例外): W が残っていても(別の生徒にしても)合流する
    expect(item.steps[1]).toContain('講師Wは外すか別の生徒に')
    expect(item.steps[2]).toContain('来週')
    expect(item.check).toEqual(['講師Xはそのコマで1つの机だけにいる', 'その生徒は講師Xの机にいる(講師なしになっていない)', '講師Xだけが空いた机へ移っていない'])
  })
})

describe('第135版(2026-11-11・版は v1.5.711 据え置き): 休みにした講師を同じコマの別の机に置くと休みが解除される確認 rs-1（§9-25）', () => {
  const item = VERIFICATION_CHECKLIST.items.find((entry) => entry.id === 'rs-1')!

  it('v1.5.723 で追加(版は v1.5.711 据え置き)・開発用教室だけ・準備するは付けない・tf-1〜tf-4 は残す', () => {
    expect(item).toBeDefined()
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
    expect(item.introducedIn).toBe('v1.5.723')
    expect(item.area).toBe('コマ表')
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('rs-1')
    expect(item.autoPrep).toBeUndefined()
    for (const id of ['tf-1', 'tf-2', 'tf-3', 'tf-4']) expect(VERIFICATION_CHECKLIST.items.some((entry) => entry.id === id), id).toBe(true)
  })

  it('確認は画面の字で見る: 代わりの講師のメニューのボタンが「休み」に戻る（グレーはもともと出ない机）・元に戻すで「休みを解除する(講師X)」に戻る', () => {
    expect(item.steps).toHaveLength(3)
    expect(item.steps[0]).toContain('「休み」')
    expect(item.steps[1]).toContain('同じコマの空いた机')
    expect(item.steps[2]).toContain('「元に戻す」')
    expect(item.check).toEqual(['講師Yのメニューのボタンが「休み」(「休みを解除する(講師X)」ではない)', '講師Yと講師Yの机の生徒はそのまま残る', '「元に戻す」で講師Xが外れ、講師Yのメニューは「休みを解除する(講師X)」に戻る'])
  })
})

describe('第136版(2026-11-11・版は v1.5.711 据え置き): 振替の生徒が居る日を休日にして、読み込み直してから解除しても元どおりの確認 hd-1（Issue #86・INV-06）', () => {
  const item = VERIFICATION_CHECKLIST.items.find((entry) => entry.id === 'hd-1')!

  it('v1.5.728 で追加(版は v1.5.711 据え置き)・開発用教室だけ・準備するは付けない・rs-1 は残す', () => {
    expect(item).toBeDefined()
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
    expect(item.introducedIn).toBe('v1.5.728')
    expect(item.area).toBe('コマ表')
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('hd-1')
    expect(item.autoPrep).toBeUndefined()
    expect(VERIFICATION_CHECKLIST.items.some((entry) => entry.id === 'rs-1')).toBe(true)
  })

  it('操作は 未消化振替から置く → 休日にして保存・読み込み直し → 解除して保存・読み込み直し。確認は画面の数と席で見る(台帳は画面に出ない)', () => {
    expect(item.steps).toHaveLength(3)
    expect(item.steps[0]).toContain('未消化振替から')
    expect(item.steps[1]).toContain('読み込み直す')
    expect(item.steps[2]).toContain('解除')
    expect(item.check).toEqual(['休日にしたあと、その生徒の未消化振替が1つ増えている', '解除のあと、その生徒は元の席に振替のまま戻っている', '解除のあと、未消化振替の数が休日にする前と同じ'])
  })
})

describe('第140版(2026-11-14・v1.5.735 で入る・版は v1.5.711 据え置き): 保護者用QRの全員分印刷', () => {
  const item = VERIFICATION_CHECKLIST.items.find((entry) => entry.id === 'pc-2')

  it('pc-2 は開発用教室だけ・基本データ・v1.5.735 で追加・操作 3 つ → 確認(1 人 1 ページ・名刺が左上・人数分)', () => {
    expect(item).toBeDefined()
    expect(item!.area).toBe('基本データ')
    expect(item!.introducedIn).toBe('v1.5.735')
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('pc-2')
    expect(item!.steps.join('\n')).toContain('全員分印刷')
    // 確認はモーダル内の「印刷する」(window.confirm の「OK」ではない・2026-11-14 レビュー L1)。
    expect(item!.steps.join('\n')).toContain('「印刷する」')
    expect(item!.steps.join('\n')).not.toContain('「OK」')
    expect(item!.steps.length).toBeLessThanOrEqual(3)
    const check = item!.check!.join('\n')
    expect(check).toContain('1ページ')
    expect(check).toContain('左上')
    expect(check).toContain('人数')
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
  })
})

describe('第141版(2026-11-15・v1.5.736 で入る・版は v1.5.711 据え置き): 講師日程共有の 1 行 1 机(spec-schedule-pdf §N)', () => {
  const item = VERIFICATION_CHECKLIST.items.find((entry) => entry.id === 'bs-2')

  it('bs-2 は開発用教室だけ・コマ表・v1.5.736 で追加・操作 3 つ → 確認(並び・2 段で字が大きい・1 画面)', () => {
    expect(item).toBeDefined()
    expect(item!.area).toBe('コマ表')
    expect(item!.introducedIn).toBe('v1.5.736')
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('bs-2')
    expect(item!.steps.join('\n')).toContain('講師日程共有')
    expect(item!.steps.length).toBeLessThanOrEqual(3)
    const check = item!.check!.join('\n')
    expect(check).toContain('席番・講師名・生徒・生徒')
    expect(check).toContain('字が大きい')
    expect(check).toContain('スクロールなしで1画面')
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
  })
})

describe('第142版(2026-11-25・v1.5.737 で入る・版は v1.5.711 据え置き): 講師QRで生徒1が休み・生徒2だけの机', () => {
  const item = VERIFICATION_CHECKLIST.items.find((entry) => entry.id === 'sq-1')

  it('sq-1 は開発用教室だけ・コマ表・v1.5.737 で追加・操作 3 つ以内 → 確認(振替が出る・生徒1がいる机は従来どおり)', () => {
    expect(item).toBeDefined()
    expect(item!.area).toBe('コマ表')
    expect(item!.introducedIn).toBe('v1.5.737')
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('sq-1')
    expect(item!.steps.length).toBeLessThanOrEqual(3)
    const check = item!.check!.join('\n')
    expect(check).toContain('振替')
    expect(check).toContain('生徒1がいる机')
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
  })
})

describe('第143版(2026-11-28・v1.5.738 で入る・版は v1.5.711 据え置き): 講師日程共有で先月まで遡れる(Issue #91・spec-schedule-pdf §N-1)', () => {
  const item = VERIFICATION_CHECKLIST.items.find((entry) => entry.id === 'bs-3')

  it('bs-3 は開発用教室だけ・コマ表・v1.5.738 で追加・操作 3 つ以内 → 確認(最初は今日・先月まで遡れる・今週以降は従来どおり)', () => {
    expect(item).toBeDefined()
    expect(item!.area).toBe('コマ表')
    expect(item!.introducedIn).toBe('v1.5.738')
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('bs-3')
    expect(item!.steps.join('\n')).toContain('講師日程共有')
    expect(item!.steps.length).toBeLessThanOrEqual(3)
    expect(item!.check!.length).toBeLessThanOrEqual(3)
    const check = item!.check!.join('\n')
    expect(check).toContain('今日')
    expect(check).toContain('先月')
    expect(check).toContain('今週から先')
    expect(check).toContain('開き直すと今日に戻り')
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
  })
})

// 第144版(2026-11-30・v1.5.739 で入る・版は v1.5.711 据え置き):
// QR で開くページ(保護者QR・講師日程共有)を「ホーム画面に追加」へ誘導する帯(spec-parent-portal §0-9・spec-schedule-pdf §O)。
describe('第144版(2026-11-30・v1.5.739): QR で開くページをホーム画面に追加', () => {
  const byId = new Map(VERIFICATION_CHECKLIST.items.map((item) => [item.id, item]))

  it('版は v1.5.711 据え置き', () => {
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
  })

  it('ig-1(iPhone で保護者QR)・ig-2(Android で保護者QR)・ig-3(講師日程共有)は v1.5.739 で追加・開発用教室だけ・操作 3 つ以内・確認 3 つ以内', () => {
    for (const id of ['ig-1', 'ig-2', 'ig-3']) {
      const item = byId.get(id)
      expect(item, id).toBeDefined()
      expect(item!.introducedIn, id).toBe('v1.5.739')
      expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS, id).not.toContain(id)
      expect(item!.steps.length, id).toBeLessThanOrEqual(3)
      expect(item!.check!.length, id).toBeLessThanOrEqual(3)
      expect(item!.steps.join('\n'), id).toContain('ホーム画面')
      expect(item!.check!.join('\n'), id).toContain('全画面')
      expect([item!.title, ...item!.steps, ...item!.check!].join('\n'), id).not.toMatch(/PWA|インストール|manifest/iu)
    }
    expect(byId.get('ig-1')!.steps.join('\n')).toContain('iPhone')
    expect(byId.get('ig-2')!.steps.join('\n')).toContain('Android')
    expect(byId.get('ig-3')!.steps.join('\n')).toContain('講師日程共有')
  })
})

describe('第145版(2026-12-01・v1.5.740 で入る・版は v1.5.711 据え置き): 全員分印刷のレイアウト選択(spec-parent-portal §K-6)', () => {
  const item = VERIFICATION_CHECKLIST.items.find((entry) => entry.id === 'pc-3')

  it('pc-3 は開発用教室だけ・基本データ・v1.5.740 で追加・操作 3 つ以内 → 確認 3 つ以内(8 人と 10 人の並び・倍率の案内)', () => {
    expect(item).toBeDefined()
    expect(item!.area).toBe('基本データ')
    expect(item!.introducedIn).toBe('v1.5.740')
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('pc-3')
    expect(item!.steps.length).toBeLessThanOrEqual(3)
    expect(item!.check!.length).toBeLessThanOrEqual(3)
    const steps = item!.steps.join('\n')
    expect(steps).toContain('全員分印刷')
    expect(steps).toContain('8人')
    expect(steps).toContain('10人')
    const check = item!.check!.join('\n')
    expect(check).toContain('1人1枚')
    expect(check).toContain('倍率')
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
  })
})

describe('第147版(2026-12-04・v1.5.743 で入る): 分割保存の段階 C(変わった部品だけ送る)の確認 ds-1', () => {
  const item = VERIFICATION_CHECKLIST.items.find((entry) => entry.id === 'ds-1')

  it('1 項目だけ・開発用教室に出す(テスト教室はテンプレ作成の項目だけの決まり・2026-10-15)・版は v1.5.711 据え置き(確認中の版へ足しただけ)', () => {
    expect(item).toBeDefined()
    expect(item!.introducedIn).toBe('v1.5.743')
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('ds-1')
    expect(VERIFICATION_CHECKLIST.items.filter((entry) => entry.introducedIn === 'v1.5.743').map((entry) => entry.id)).toEqual(['ds-1'])
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
  })

  it('操作 = コマを動かして保存 → テンプレを 1 か所変えて保存 → もう一度コマを動かして保存を 2 回(計 4 回)→ 読み込み直す。確認 = どの保存も「最新データ」・読み込み直しても残る(数字は求めない)', () => {
    // 最終レビュー(2026-12-04): テンプレの保存は量と時間の判定の対象外。普段の保存(3 回目)の時間は 4 回目の記録に入るので、普段の保存を 2 回にする。
    expect(item!.steps).toHaveLength(3)
    const steps = item!.steps.join(' ')
    expect(steps).toMatch(/コマ.*保存.*テンプレ.*保存.*コマ.*保存/u)
    expect(item!.steps[2]).toMatch(/2 回/u)
    expect(item!.steps[2]).toMatch(/読み込み直/u)
    const check = (item!.check ?? []).join(' ')
    expect(check).toContain('どの保存も')
    expect(check).not.toContain('3 回とも')
    expect(check).toContain('「最新データ」')
    expect(check).toMatch(/読み込み直/u)
    // 送った量や時間は Claude が保存の記録を読んで確かめる(tools/save-attempts-report.mjs)。オーナーに数字の確認を求めない。
    expect(`${steps} ${check}`).not.toMatch(/KB|ミリ秒|秒以内|\d+ ?ms/u)
  })
})

describe('第149版(2026-12-04・v1.5.745 で入る): 講習の自動割振をほかの講習期間へも広げるチェックの全教室昇格の確認 lx-3', () => {
  const item = VERIFICATION_CHECKLIST.items.find((entry) => entry.id === 'lx-3')

  it('lx-1 は OK 済みで外れ・lx-3 は lx-2 の後ろ・版は v1.5.711 据え置き', () => {
    expect(VERIFICATION_CHECKLIST.items.some((entry) => entry.id === 'lx-1')).toBe(false)
    expect(item).toBeDefined()
    expect(item!.introducedIn).toBe('v1.5.745')
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('lx-3')
    // 第150版で gp-1〜gp-5 を後ろに足したので、末尾ではなく lx-2 の直後にあることを見る。
    const order = VERIFICATION_CHECKLIST.items.map((entry) => entry.id)
    expect(order.slice(order.indexOf('lx-2'), order.indexOf('lx-2') + 2)).toEqual(['lx-2', 'lx-3'])
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
  })

  it('操作 1 つ・確認 = 科目数 0 で提出済みの生徒だけにチェックが出る', () => {
    expect(item!.steps).toHaveLength(1)
    expect(item!.check).toHaveLength(1)
    expect(item!.check!.join(' ')).toContain('ほかの講習期間にも割り振る')
  })
})

describe('第150版(2026-12-04・v1.5.746 で入る): 学年ごとの講習期間の確認 gp-1〜gp-5', () => {
  const ids = ['gp-1', 'gp-2', 'gp-3', 'gp-4', 'gp-5', 'gp-6']
  const byId = new Map(VERIFICATION_CHECKLIST.items.map((entry) => [entry.id, entry]))

  it('6 項目を lx-3 の後ろに足した・開発用教室だけ・版は v1.5.711 据え置き(確認中の版へ足しただけ)', () => {
    // 第151版で ef-1・ef-2 を後ろに足したので、末尾ではなく lx-3 の直後にあることを見る。
    const order = VERIFICATION_CHECKLIST.items.map((entry) => entry.id)
    expect(order.slice(order.indexOf('lx-3'), order.indexOf('lx-3') + 7)).toEqual(['lx-3', ...ids])
    for (const id of ids) {
      expect(byId.get(id)?.introducedIn, id).toBe('v1.5.746')
      expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS, id).not.toContain(id)
    }
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
  })

  it('gp-1: 一覧に出る文字の形をそのまま書く・講師の提出用QRは延ばした日まで', () => {
    const check = (byId.get('gp-1')!.check ?? []).join(' ')
    expect(check).toContain('「2027-03-20 〜 2027-04-07（中3: 〜4/14）」')
    expect(check).toContain('講師の提出用QR')
    expect(byId.get('gp-1')!.steps.join(' ')).toContain('「学年ごとに期間を変える」')
  })

  it('gp-2・gp-4: 提出用QRを開く前に日程表で「最新表示」を押す', () => {
    for (const id of ['gp-2', 'gp-4']) expect(byId.get(id)!.steps.join(' '), id).toContain('「最新表示」')
    expect(byId.get('gp-2')!.check!.join(' ')).toMatch(/中3 は延ばした日まで.*中2 は標準の終了日まで/u)
  })

  it('gp-3: 自動割振は標準の期間だけ・手で置いたコマに赤い警告', () => {
    const check = byId.get('gp-3')!.check!.join(' ')
    expect(check).toContain('標準の期間の日にだけ')
    expect(check).toContain('「講習期間内割振」')
  })

  it('gp-4: 確認に提出済みの人数と名前が出る・出られない日の印は消えない', () => {
    const check = byId.get('gp-4')!.check!
    expect(check[0]).toBe('確認に提出済みの人数と名前が出る')
    expect(check.join(' ')).toContain('出られない日の印が消えていない')
  })

  it('gp-5: 期間の外の日は画面でも印刷でも薄い灰色・登録の画面の見出しはその生徒の期間', () => {
    const check = byId.get('gp-5')!.check!.join(' ')
    expect(check).toContain('画面でも印刷でも薄い灰色')
    expect(check).toContain('見出しの期間')
  })
})

describe('第151版(2026-12-07・v1.5.747 で入る): 空フォーマットの集団の行と塗りの確認 ef-1・ef-2(Issue #92)', () => {
  const byId = new Map(VERIFICATION_CHECKLIST.items.map((entry) => [entry.id, entry]))

  it('2 項目を末尾(gp-6 の後ろ)に足した・開発用教室だけ・版は v1.5.711 据え置き(確認中の版へ足しただけ)', () => {
    // 第161版で nc-1〜nc-5 を後ろに足したので、末尾からではなく mk-2 までの並びを見る(後ろに足すたびに位置の数字を直さない)。
    const allIds = VERIFICATION_CHECKLIST.items.map((entry) => entry.id)
    expect(allIds.slice(allIds.indexOf('gp-6'), allIds.indexOf('mk-2') + 1)).toEqual(['gp-6', 'ef-1', 'ef-2', 'rt-1', 'rc-1', 'co-2', 'ad-1', 'co-3', 'ro-1', 'my-1', 'my-2', 'mk-1', 'mk-2'])
    for (const id of ['ef-1', 'ef-2']) {
      expect(byId.get(id)?.introducedIn, id).toBe('v1.5.747')
      expect(byId.get(id)?.area, id).toBe('日程表')
      expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS, id).not.toContain(id)
    }
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
  })

  it('ef-1: 画面の言葉「集団授業の行を入れる」で、中3 以外は初めオフ・オフで印刷からも消える', () => {
    const item = byId.get('ef-1')!
    expect(item.steps.join(' ')).toContain('「空フォーマット印刷」')
    const check = item.check!.join(' ')
    expect(check).toContain('「集団授業の行を入れる」')
    expect(check).toContain('印刷')
  })

  it('ef-2: コマ・時限・日付を押して塗る・「塗りをすべて消す」・開き直すと残る', () => {
    const item = byId.get('ef-2')!
    expect(item.steps.join(' ')).toContain('「塗りをすべて消す」')
    expect(item.check!.join(' ')).toContain('灰色')
  })
})

describe('第152版(2026-12-10・v1.5.748 で入る): 保存がふだんどおりできる確認 rt-1(Issue #93)', () => {
  const item = VERIFICATION_CHECKLIST.items.find((entry) => entry.id === 'rt-1')

  it('rt-1 は rc-1 の直前・開発用教室だけ・版は v1.5.711 据え置き・操作 3 つ以内・確認 3 つ以内', () => {
    expect(item).toBeDefined()
    expect(VERIFICATION_CHECKLIST.items[VERIFICATION_CHECKLIST.items.findIndex((entry) => entry.id === 'rc-1') - 1].id).toBe('rt-1')
    expect(item?.introducedIn).toBe('v1.5.748')
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('rt-1')
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
    expect(item!.steps.length).toBeLessThanOrEqual(3)
    expect(item!.check!.length).toBeLessThanOrEqual(3)
  })
})

describe('第153版(2026-12-11・v1.5.749 で入る): 生徒一覧のボタンの人数の確認 rc-1(Issue #94)', () => {
  const item = VERIFICATION_CHECKLIST.items.find((entry) => entry.id === 'rc-1')

  it('rc-1 は co-2 の直前・開発用教室だけ・版は v1.5.711 据え置き・操作 3 つ以内・確認 3 つ以内', () => {
    expect(item).toBeDefined()
    expect(VERIFICATION_CHECKLIST.items[VERIFICATION_CHECKLIST.items.findIndex((entry) => entry.id === 'co-2') - 1].id).toBe('rc-1')
    expect(item?.introducedIn).toBe('v1.5.749')
    expect(item?.area).toBe('基本データ')
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('rc-1')
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
    expect(item!.steps.length).toBeLessThanOrEqual(3)
    expect(item!.check!.length).toBeLessThanOrEqual(3)
  })
})

describe('第155版(2026-12-14・v1.5.754 で入る): c002 の開発用教室の確認 co-2 と Blaze 無料枠の目安を外した確認 ad-1', () => {
  const byId = new Map(VERIFICATION_CHECKLIST.items.map((entry) => [entry.id, entry]))

  it('co-1 はオーナーが口頭で OK にしたので外した・co-2・ad-1 を末尾に足した・開発用教室だけ・版は v1.5.711 据え置き', () => {
    const ids = VERIFICATION_CHECKLIST.items.map((entry) => entry.id)
    expect(ids).not.toContain('co-1')
    expect(ids.slice(ids.indexOf('co-3') - 2, ids.indexOf('co-3'))).toEqual(['co-2', 'ad-1'])
    for (const id of ['co-2', 'ad-1']) {
      const item = byId.get(id)!
      expect(item.introducedIn, id).toBe('v1.5.754')
      expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS, id).not.toContain(id)
      expect(item.steps.length, id).toBeLessThanOrEqual(3)
      expect(item.check!.length, id).toBeLessThanOrEqual(3)
    }
    expect(byId.get('co-2')?.area).toBe('複数会社')
    expect(byId.get('ad-1')?.area).toBe('開発者画面')
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
  })

  it('co-2 は c002 のサイトで開発用教室を開き、確認リストが出ることを見る(結果は本番の開発用教室で付ける)', () => {
    const item = byId.get('co-2')!
    expect(item.steps[0]).toContain('https://komahyou-c002.web.app')
    expect(item.steps.join('')).toContain('「開発用教室」')
    expect(item.check!.join('')).toContain('確認リスト')
  })

  it('co-3(2026-12-14・v1.5.755)は ro-1 の直前・開発用教室だけ・c002 の 2 教室のデモデータを見る', () => {
    const ids = VERIFICATION_CHECKLIST.items.map((entry) => entry.id)
    expect(ids[ids.indexOf('ro-1') - 1]).toBe('co-3')
    const item = byId.get('co-3')!
    expect(item.introducedIn).toBe('v1.5.755')
    expect(item.area).toBe('複数会社')
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('co-3')
    expect(item.steps[0]).toContain('https://komahyou-c002.web.app')
    expect(item.steps.join('')).toContain('船橋芝山校')
    expect(item.steps.join('')).toContain('布佐校')
    expect(item.check!.join('')).toContain('生徒 30 人')
  })

  it('ad-1 は開発者画面に「Blaze 無料枠の目安」が出ないことを見る', () => {
    const item = byId.get('ad-1')!
    expect(item.check!.join('')).toContain('「Blaze 無料枠の目安」')
  })
})

describe('第156版(2026-12-17・v1.5.756 で入る): 提出用QRの「通常授業のみ」と希望コマ数の排他', () => {
  const item = VERIFICATION_CHECKLIST.items.find((entry) => entry.id === 'ro-1')

  it('ro-1 は my-1 の直前・開発用教室だけ・版は v1.5.711 据え置き・操作 3 つ以内・確認 3 つ以内', () => {
    expect(item).toBeDefined()
    expect(VERIFICATION_CHECKLIST.items[VERIFICATION_CHECKLIST.items.findIndex((entry) => entry.id === 'my-1') - 1].id).toBe('ro-1')
    expect(item?.introducedIn).toBe('v1.5.756')
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('ro-1')
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
    expect(item!.steps.length).toBeLessThanOrEqual(3)
    expect(item!.check!.length).toBeLessThanOrEqual(3)
    expect(item!.steps.join('')).toContain('「通常授業のみ」')
    expect(item!.check!.join('')).toContain('取り消されます')
  })
})

describe('第157版(2026-12-17・v1.5.757 で入る): 講師日程共有の「自分の予定」', () => {
  const item = VERIFICATION_CHECKLIST.items.find((entry) => entry.id === 'my-1')

  it('my-1 は my-2 の直前・開発用教室だけ・版は v1.5.711 据え置き・操作 3 つ以内・確認 3 つ以内', () => {
    expect(item).toBeDefined()
    expect(VERIFICATION_CHECKLIST.items[VERIFICATION_CHECKLIST.items.findIndex((entry) => entry.id === 'my-2') - 1].id).toBe('my-1')
    expect(item?.introducedIn).toBe('v1.5.757')
    expect(item?.area).toBe('コマ表')
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('my-1')
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
    expect(item!.steps.length).toBeLessThanOrEqual(3)
    expect(item!.check!.length).toBeLessThanOrEqual(3)
    expect(item!.steps.join('')).toContain('「自分の予定」')
    expect(item!.check!.join('')).toContain('次の月')
    expect(item!.check!.join('')).toContain('「(休」')
  })
})

describe('第158版(2026-12-17・v1.5.761 で入る): 退塾・削除した講師を講師日程共有に出さない', () => {
  const item = VERIFICATION_CHECKLIST.items.find((entry) => entry.id === 'my-2')

  it('my-2 は mk-1 の直前(第159版 mk-1・第160版 nc-1〜nc-5 を後ろに足した)・開発用教室だけ・版は v1.5.711 据え置き・操作 3 つ以内・確認 3 つ以内', () => {
    expect(item).toBeDefined()
    expect(VERIFICATION_CHECKLIST.items[VERIFICATION_CHECKLIST.items.findIndex((entry) => entry.id === 'mk-1') - 1].id).toBe('my-2')
    expect(item?.introducedIn).toBe('v1.5.761')
    expect(item?.area).toBe('コマ表')
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('my-2')
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
    expect(item!.steps.length).toBeLessThanOrEqual(3)
    expect(item!.check!.length).toBeLessThanOrEqual(3)
    expect(item!.steps.join('')).toContain('退塾日')
    expect(item!.steps.join('')).toContain('削除')
    expect(item!.check!.join('')).toContain('「自分の予定」')
  })
})

describe('第159版(2026-12-17・v1.5.762 で入る): 振替授業欄の同じ 1 件を 1 行に(INV-04)', () => {
  const item = VERIFICATION_CHECKLIST.items.find((entry) => entry.id === 'mk-1')

  it('mk-1 は nc-1 の直前(第161版で nc-1〜nc-5 を後ろに足した)・開発用教室だけ・版は v1.5.711 据え置き・操作 3 つ以内・確認 3 つ以内', () => {
    expect(item).toBeDefined()
    expect(VERIFICATION_CHECKLIST.items[VERIFICATION_CHECKLIST.items.findIndex((entry) => entry.id === 'mk-2') - 1].id).toBe('mk-1')
    expect(item?.introducedIn).toBe('v1.5.762')
    expect(item?.area).toBe('日程表')
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('mk-1')
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
    expect(item!.steps.length).toBeLessThanOrEqual(3)
    expect(item!.check!.length).toBeLessThanOrEqual(3)
    expect(item!.steps.join('')).toContain('同じ日の別の時限')
    expect(item!.check!.join('')).toContain('1 行だけ')
  })
})

describe('第160版(2026-12-17・v1.5.763 で入る): 保護者用QRのお休みを動かした先の時限に出す(Issue #96・INV-04)', () => {
  const item = VERIFICATION_CHECKLIST.items.find((entry) => entry.id === 'mk-2')

  it('mk-2 は nc-1 の直前(第161版で nc-1〜nc-5 を後ろに足した)・開発用教室だけ・版は v1.5.711 据え置き・操作 3 つ以内・確認 3 つ以内', () => {
    expect(item).toBeDefined()
    expect(VERIFICATION_CHECKLIST.items[VERIFICATION_CHECKLIST.items.findIndex((entry) => entry.id === 'nc-1') - 1].id).toBe('mk-2')
    expect(item?.introducedIn).toBe('v1.5.763')
    expect(item?.area).toBe('日程表')
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('mk-2')
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
    expect(item!.steps.length).toBeLessThanOrEqual(3)
    expect(item!.check!.length).toBeLessThanOrEqual(3)
    expect(item!.steps.join('')).toContain('同じ日の別の時限')
    expect(item!.steps.join('')).toContain('保護者用QR')
    expect(item!.check!.join('')).toContain('動かした先の時限')
  })
})

describe('第161版(2026-12-17・v1.5.764 で入る): 同席不可（spec-template-conflict-v2 §11）', () => {
  const byId = new Map(VERIFICATION_CHECKLIST.items.map((entry) => [entry.id, entry]))
  const ids = ['nc-1', 'nc-2', 'nc-3', 'nc-4', 'nc-5']

  it('5 項目を mk-2 の後ろに足した(第163版で mk-3 をさらに後ろに足した)・開発用教室とテスト教室の両方に出す(第162版・オーナー指示)・版は v1.5.711 据え置き(確認中の版へ足しただけ)・操作 3 つ以内・確認 3 つ以内', () => {
    const allIds = VERIFICATION_CHECKLIST.items.map((entry) => entry.id)
    expect(allIds.slice(allIds.indexOf('nc-1'), allIds.indexOf('nc-5') + 1)).toEqual(ids)
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
    for (const id of ids) {
      const item = byId.get(id)!
      expect(item.introducedIn, id).toBe('v1.5.764')
      expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS, id).toContain(id)
      expect(item.steps.length, id).toBeLessThanOrEqual(3)
      expect(item.check!.length, id).toBeLessThanOrEqual(3)
    }
  })

  it('画面の言葉（「同席不可」「この日だけ同席可にする」）で書き、内部の言葉（フラグ名・項目名）を出さない', () => {
    const text = ids.map((id) => { const item = byId.get(id)!; return [item.title, ...item.steps, ...item.check!].join('') }).join('')
    expect(byId.get('nc-1')!.steps.join('')).toContain('「同席不可」')
    expect(byId.get('nc-3')!.steps.join('')).toContain('「この日だけ同席可にする」')
    expect(byId.get('nc-4')!.check!.join('')).toContain('休みにすると隣は普通の空いた席')
    expect(byId.get('nc-4')!.check!.join('')).toContain('出席にしても隣の席は灰色の「同席不可」のまま')
    expect(byId.get('nc-5')!.check!.join('')).toContain('「同席不可」が消えて普通の空いた席')
    expect(byId.get('nc-5')!.steps.join('')).toContain('「この日だけ同席可にする」')
    for (const word of ['noCompanion', 'noCompanionSeat', 'noCompanionReleased']) expect(text).not.toContain(word)
  })
})

describe('第165版(2026-12-23・v1.5.771 で入る): 4/1 生まれの学年', () => {
  it('gd-1 は末尾・開発用教室だけ・版は据え置き・4/1 と 4/2 の両方を見る', () => {
    const item = VERIFICATION_CHECKLIST.items[VERIFICATION_CHECKLIST.items.length - 1]
    expect(item.id).toBe('gd-1')
    expect(item.introducedIn).toBe('v1.5.771')
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('gd-1')
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
    expect(item.check!.join('')).toContain('2012-04-01 は「中3」')
    expect(item.check!.join('')).toContain('2012-04-02 は「中2」')
  })
})

describe('第163版(2026-12-17・v1.5.768 で入る): 同じ日・同じ科目 2 コマの振替先を取り違えない(Issue #95・INV-04)', () => {
  const item = VERIFICATION_CHECKLIST.items.find((entry) => entry.id === 'mk-3')

  it('mk-3 は末尾(nc-5 の後ろ)・開発用教室だけ・版は v1.5.711 据え置き・操作 3 つ以内・確認 3 つ以内', () => {
    expect(item).toBeDefined()
    expect(VERIFICATION_CHECKLIST.items[VERIFICATION_CHECKLIST.items.length - 4].id).toBe('mk-3') // 後ろは第164版の ur-1(2026-12-21)と ur-2(2026-12-22)・第165版の gd-1(2026-12-23・版は据え置き)
    expect(item?.introducedIn).toBe('v1.5.768')
    expect(VERIFICATION_CHECKLIST.items[VERIFICATION_CHECKLIST.items.findIndex((entry) => entry.id === 'mk-3') - 1].id).toBe('nc-5')
    expect(item?.area).toBe('日程表')
    expect(VERIFICATION_CHECKLIST_SANDBOX_ITEM_IDS).not.toContain('mk-3')
    expect(VERIFICATION_CHECKLIST.version).toBe('v1.5.711')
    expect(item!.steps.length).toBeLessThanOrEqual(3)
    expect(item!.check!.length).toBeLessThanOrEqual(3)
    expect(item!.steps.join('')).toContain('同じ日に同じ科目を 2 コマ')
    expect(item!.check!.join('')).toContain('振替先がそれぞれ違う日')
  })
})
