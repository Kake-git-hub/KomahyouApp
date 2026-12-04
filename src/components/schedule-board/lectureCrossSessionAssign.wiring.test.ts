// 講習の自動割振を「ほかの講習期間」へも広げる(2026-12-04)の盤面への配線ガード(source-scan)。
// 描画テスト環境が無いので字面で固定する(作法は ScheduleBoardScreen.featureFlags.wiring.test.ts と同じ)。
// 判定の中身は lectureCrossSessionAssign.test.ts(純関数)が持つ。ここは「盤面がその 1 本を通しているか」だけを見る(INV-09)。

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { featureRolloutRegistry, isFeatureEnabledForClassroom } from '../../utils/featureRollout'
import { DEVELOPMENT_STATUS_LEDGER } from '../../utils/developmentStatusLedger'

const BOARD_TSX = readFileSync(fileURLToPath(new URL('./ScheduleBoardScreen.tsx', import.meta.url)), 'utf8')

describe('ほかの講習期間への割振: 盤面の配線', () => {
  it('自動割振の候補の期間は isDateAssignableForLectureItem(extraRanges つき)で絞る', () => {
    expect(BOARD_TSX).toContain('isDateAssignableForLectureItem(cell.dateKey, item, params.extraRanges ?? [])')
    expect(BOARD_TSX).not.toContain('if (!isDateWithinRange(cell.dateKey, item.startDate, item.endDate)) return false')
  })

  it('handleAutoAssignLectureStockEntry はチェック(extendToOtherSessions)のときだけほかの講習の期間を渡し、週もそこまで用意する', () => {
    expect(BOARD_TSX).toContain('options: { includeMakeup?: boolean; extendToOtherSessions?: boolean } = {}')
    expect(BOARD_TSX).toMatch(/options\.extendToOtherSessions\s*\?\s*resolveCrossSessionAssignableSessions\(/u)
    expect(BOARD_TSX).toContain('extraRanges: crossSessionRanges,')
    expect(BOARD_TSX).toContain('...crossSessionRanges.map((range) => range.startDate)')
  })

  it('警告「講習期間内割振」は生徒ごとのほかの講習の期間を見る(isLectureOutsideAllowedPeriods)', () => {
    expect(BOARD_TSX).toContain('isLectureOutsideAllowedPeriods(cell.dateKey, session, resolveCrossSessionRangesCached(managedStudent?.id ?? student.managedStudentId, student.specialSessionId))')
    expect(BOARD_TSX).not.toContain('if (isLectureOutsideSessionPeriod(cell.dateKey, session)) {')
  })

  it('モーダルのチェックはフラグ lectureCrossSessionAutoAssign と対象の講習があるときだけ出し、開くたび OFF に戻す', () => {
    expect(BOARD_TSX).toContain("isFeatureEnabledForClassroom('lectureCrossSessionAutoAssign', { id: classroomStorageKey })")
    expect(BOARD_TSX).toContain('data-testid="stock-action-modal-extend-sessions"')
    expect(BOARD_TSX).toContain('lectureCrossSessionAutoAssignEnabled && extendTargetSessions.length > 0')
    expect(BOARD_TSX).toContain('ほかの講習期間にも割り振る（')
    // 開くたび OFF: チェックは「入れたときのモーダル」と今のモーダルが同じオブジェクトのときだけ ON(開き直すと新しいオブジェクト)。
    expect(BOARD_TSX).toContain('const extendLectureToOtherSessions = stockActionModal !== null && extendLectureSessionsModal === stockActionModal')
    expect(BOARD_TSX).toContain('onChange={(event) => setExtendLectureSessionsModal(event.target.checked ? stockActionModal : null)}')
    expect(BOARD_TSX).toContain('handleAutoAssignLectureStockEntry(lectureEntry, { includeMakeup, extendToOtherSessions })')
  })
})

describe('featureRollout: lectureCrossSessionAutoAssign(ほかの講習期間への割振のチェック)', () => {
  it('開発用教室・テスト教室だけで有効(development-only)。本番の教室・別会社では無効', () => {
    expect(featureRolloutRegistry.lectureCrossSessionAutoAssign.scope).toBe('development-only')
    expect(isFeatureEnabledForClassroom('lectureCrossSessionAutoAssign', { id: 'v8OZ7zH8vONNHjjYVcR1' }, 'main')).toBe(true)
    expect(isFeatureEnabledForClassroom('lectureCrossSessionAutoAssign', { id: 'test_classroom_20260507_dai' }, 'main')).toBe(true)
    for (const id of ['5w5OMueETerSKrSf14HC', 'KzFnOQoTFLsCxwUp1tvh']) {
      expect(isFeatureEnabledForClassroom('lectureCrossSessionAutoAssign', { id }, 'main'), id).toBe(false)
    }
    expect(isFeatureEnabledForClassroom('lectureCrossSessionAutoAssign', { id: 'v8OZ7zH8vONNHjjYVcR1' }, 'other-company')).toBe(false)
  })

  it('進行中テーマ台帳の「開発・テスト教室だけの機能」の行に紐づく', () => {
    const entry = DEVELOPMENT_STATUS_LEDGER.find((row) => row.id === 'lecture-cross-session-auto-assign')
    expect(entry?.stage).toBe('development-only')
    expect(entry?.featureKeys).toEqual(['lectureCrossSessionAutoAssign'])
  })
})
