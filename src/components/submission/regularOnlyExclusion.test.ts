// 提出用QR(生徒)の「通常授業のみ」と講習の希望コマ数の排他(案A・2026-12-17 オーナー承認)。
//
// 不具合: 希望コマ数を入れたまま「通常授業のみ」にチェックでき、両方入ったまま提出できた。アプリは「通常のみ」を優先して
// 講習コマを読まないので、申込が取りこぼされた(本番 緑が丘で 2 件)。チェックを入れるときに確認して希望コマ数を空にし、
// 送る内容も「通常のみ」なら希望コマ数を空にする。INV 対象外(入力画面の排他)。
//
// 判定・変換は純関数(regularOnlyExclusion.ts)、画面への配線は字面(source-scan)で固定する(描画テスト環境が無いため)。

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import {
  applyRegularOnlyChange,
  buildRegularOnlyConfirmMessage,
  buildSubmissionLectureWish,
  resolveRegularOnlyConfirmMessage,
  sumSubjectSlotCount,
} from './regularOnlyExclusion'

describe('希望コマ数の合計', () => {
  it('科目のコマ数を足す(0 や不正な値は数えない)', () => {
    expect(sumSubjectSlotCount({})).toBe(0)
    expect(sumSubjectSlotCount({ 算数: 5, 国語: 0 })).toBe(5)
    expect(sumSubjectSlotCount({ 英語: 2, 数学: 3 })).toBe(5)
    expect(sumSubjectSlotCount({ 英語: -1, 数学: Number.NaN, 理科: 1 })).toBe(1)
  })
})

describe('「通常授業のみ」にするときの確認', () => {
  it('文言は合計コマ数入り', () => {
    expect(buildRegularOnlyConfirmMessage(5)).toBe('「通常授業のみ」にすると、入力した講習の希望コマ数（計5コマ）は取り消されます。よろしいですか？')
  })

  it('チェックを入れるとき希望コマ数が 1 以上なら確認する', () => {
    expect(resolveRegularOnlyConfirmMessage(true, { 算数: 5 })).toBe(buildRegularOnlyConfirmMessage(5))
    expect(resolveRegularOnlyConfirmMessage(true, { 英語: 2, 数学: 3 })).toBe(buildRegularOnlyConfirmMessage(5))
  })

  it('希望コマ数が 0 なら確認しない・チェックを外すときも確認しない', () => {
    expect(resolveRegularOnlyConfirmMessage(true, {})).toBeNull()
    expect(resolveRegularOnlyConfirmMessage(true, { 算数: 0 })).toBeNull()
    expect(resolveRegularOnlyConfirmMessage(false, { 算数: 5 })).toBeNull()
  })
})

describe('「通常授業のみ」の切り替え後の状態', () => {
  it('チェックを入れたら希望コマ数と授業時間を空にする', () => {
    expect(applyRegularOnlyChange(true, { subjectSlots: { 算数: 5 }, subjectDurations: { 算数: 45 } })).toEqual({
      regularOnly: true,
      subjectSlots: {},
      subjectDurations: {},
    })
  })

  it('チェックを外したら入力できる状態に戻る(値は空のまま・勝手に戻さない)', () => {
    expect(applyRegularOnlyChange(false, { subjectSlots: {}, subjectDurations: {} })).toEqual({
      regularOnly: false,
      subjectSlots: {},
      subjectDurations: {},
    })
  })
})

describe('提出で送る講習の希望(保険)', () => {
  it('「通常のみ」なら希望コマ数と授業時間を空にして送る', () => {
    expect(buildSubmissionLectureWish({ regularOnly: true, subjectSlots: { 算数: 5 }, subjectDurations: { 算数: 45 } })).toEqual({
      subjectSlots: {},
      subjectDurations: {},
    })
  })

  it('「通常のみ」でなければそのまま送る', () => {
    expect(buildSubmissionLectureWish({ regularOnly: false, subjectSlots: { 算数: 5 }, subjectDurations: { 算数: 45 } })).toEqual({
      subjectSlots: { 算数: 5 },
      subjectDurations: { 算数: 45 },
    })
  })
})

describe('提出画面への配線(source-scan)', () => {
  const PAGE = readFileSync(fileURLToPath(new URL('./SubmissionPage.tsx', import.meta.url)), 'utf8')

  it('チェックの切り替えは確認→状態の変換の純関数を通す(直接 setRegularOnly(e.target.checked) しない)', () => {
    expect(PAGE).not.toContain('onChange={(e) => setRegularOnly(e.target.checked)}')
    expect(PAGE).toContain('resolveRegularOnlyConfirmMessage(')
    expect(PAGE).toContain('applyRegularOnlyChange(')
    expect(PAGE).toContain('onChange={(e) => handleRegularOnlyChange(e.target.checked)}')
  })

  it('チェック中は科目のコマ数(＋/−・数値)と授業時間の選択を無効にする', () => {
    const subjectList = PAGE.slice(PAGE.indexOf('{data.availableSubjects.map((subject) => {'), PAGE.indexOf('<span>通常授業のみ（講習なし）</span>'))
    expect(subjectList).toContain('disabled={regularOnly}')
    expect(subjectList).toContain('disabled={regularOnly || subjectCount <= 0}')
    expect(subjectList.match(/disabled=\{regularOnly/g)?.length ?? 0).toBeGreaterThanOrEqual(4)
  })

  it('提出の送信内容は buildSubmissionLectureWish を通す', () => {
    const submit = PAGE.slice(PAGE.indexOf('const handleSubmit = useCallback('), PAGE.indexOf('if (loading) {'))
    expect(submit).toContain('buildSubmissionLectureWish({ regularOnly, subjectSlots, subjectDurations })')
    expect(submit).toContain('...lectureWish,')
  })
})
