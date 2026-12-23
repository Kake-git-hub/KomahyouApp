import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { DeskCell, SlotCell, StudentEntry, StudentStatusEntry } from './types'
import type { StudentRow, TeacherRow } from '../basic-data/basicDataModel'
import type { SpecialSessionRow } from '../special-data/specialSessionModel'
import type { ClassroomSettings } from '../../types/appState'
import type { RegularLessonRow } from '../basic-data/regularLessonModel'
import {
  applyStudentEdit,
  applyTeacherAutoAssignRequest,
  computeTeacherMove,
  buildStudentStatusEntry,
  buildManagedOccurrenceKey,
  buildManagedScheduleCellsForRange,
  computeTemplateDiffApplyForBoard,
  remergeBoardWeeksWithManagedData,
  overlayBoardWeeksOnScheduleCells,
  packSortCellDesks,
  repackTeacherOnlyDesks,
  reconcileSubmittedTeacherPlacements,
  applyUserDeletedTeacherTombstone,
  computeStudentMove,
  resolveRemovedLessonOccurrenceKeyFor,
  applyHistoryEntry,
  cloneWeeks,
  remergeBoardWeekWithManagedData,
  removeStudentFromDeskLesson,
  stripWithdrawnStudentsFromBoardWeek,
  computeStudentWithdrawSweep,
  computePendingDeskResolution,
  computePendingLowerStudentMove,
  applyClassroomAvailability,
  carryBoardStatusRecordsOntoClosedDayCell,
  type HistoryEntry,
  type TemplatePendingResolutionLedgers,
} from './ScheduleBoardScreen'
import { hasUnsavedUserEditBeforeBoardPublish, resolveBoardStateChangeCleanMarking, resolveRestoreFlagLifecycle } from '../../App'
import { resolveSelectedLecturePlacementItem } from './lectureStockPlacement'
import { CLOSED_DAY_STUDENT_PLACEMENT_MESSAGE, CLOSED_DAY_STUDENT_SWAP_MESSAGE, resolveClosedDayStudentPlacementBlock, resolveStudentMoveClosedDayBlock } from './closedDayPlacementGuard'
import { collectStudentWithdrawSweepTargets } from './studentWithdrawSweep'
import { buildTeacherAliasResolver, buildTemplateDiffStudentNoteLines, collectEditedFromRegularOccurrenceKeys, resolveSameDayMoveCopyKeysToRemove } from './templateDiffApply'
import { restoreTemplateDeskOrder } from './templateDeskOrderRestore'
import { buildTemplatePendingDeskKey, collectTemplatePendingCellIds, collectTemplatePendingDeskIdsInCell, type TemplatePendingDeskMap } from './templatePendingDesks'
import { seatSortCells } from './deskSort'
import { trimBoardWeeksForMemory } from './boardWeekTrim'
import { resolveStudentOrigin, stampPlacementOrigins } from './placementOrigin'
import * as FX from './templateTransferFollow.fixture'
import * as pairFx from './wholeDayTransferPair.fixture'
import { cleanupChecklistPrepBoard, planChecklistPrepCleanup } from './checklistPrepTemplate'
import { buildRegularLessonsFromTemplate, buildTemplateBoardCells, convertTemplateCellsToTemplate, setTemplateEditorDeskTeacher, type RegularLessonTemplate } from '../regular-template/regularLessonTemplate'
import { resolveManualTeacherAssignmentSource, setManualTeacherAssignment } from './deskTeacherAssignment'
import { computeToggleDeskTeacherRest } from './teacherRest'

// ============================================================================
// INV-02 操作マトリクステスト（保証: 盤面への手動編集は自動処理で巻き戻らない）
//
// 保証文（docs/spec-invariants.md / 台帳 INV-02・強制）:
//   盤面への手動編集（配置/削除/移動/入替/科目選択/出欠入力）は、自動処理
//   （テンプレ再マージ/自動割当/詰め直し/リロード）で巻き戻らない。
//
// 仕様確定（オーナー確定 2026-07-11: テンプレ由来講師はテンプレ追従・ユーザー配置は全経路manual扱いで不可侵）:
//   - ユーザーが講師/生徒を触る全経路（講師セル選択/削除/生徒移動ピン/講師D&D/
//     QR講習自動割当）は manualTeacher=true で記録され、日常の自動処理では不可侵
//     （＝裁定「ユーザーの配置が正」の実装形）。
//   - テンプレ由来（非manual＝テンプレが自動で置いた足場）の講師はテンプレに追従する。
//     テンプレ/基本データ編集で盤面の足場講師が変わる・消えるのは正（既知乖離ではなく確定仕様）。
//   - テンプレの反映日を決めて適用したときのみ、反映日以降はテンプレが正となり全て上書きする
//     （適用ハンドラ内の挙動で、このマトリクスの対象外）。
//
// マトリクス:
//   手動編集 = { 配置(生徒) / 削除(講師) / 移動(生徒) / 入替(生徒swap) / 科目選択 / 出欠入力 }
//   自動処理 = { テンプレ再マージ(overlay=mergeManagedWeek)
//                / 講習自動割当(reconcileSubmittedTeacherPlacements=reconcile+autoAssign)
//                / 詰め直し(repackTeacherOnlyDesks / packSortCellDesks)
//                / リロード相当(serialize/snapshot 往復)
//                / 確認リストの後片づけ(cleanupChecklistPrepBoard・開発用/テスト教室だけ・§E-2-4-2) }
//
// 各セル = 小さな fixture + 手動編集1回 + 自動処理1回 + 「編集が残る」assert。
//
// 既存の担保（重複を作らない・薄い確認/参照に留める）:
//   - 削除(講師)×全列: ScheduleBoardScreen.test.ts の tombstone 群（v1.5.435 / 2255・5016）
//   - 配置×再マージ: overlayBoardWeeks.test.ts（テンプレ silent で盤面授業保持）
//   - 出欠×詰め直し: ScheduleBoardScreen.test.ts:1031（skipStatusSlotPack）
//   本ファイルは上記を薄く再確認しつつ、これまで空だったセル
//   （入替×再マージ/詰め直し/リロード・科目選択×再マージ/リロード・
//     移動×自動割当/リロード・配置×リロード 等）を厚く埋める。
// ============================================================================

const classroomSettings: ClassroomSettings = {
  closedWeekdays: [0],
  holidayDates: [],
  forceOpenDates: [],
  deskCount: 14,
}

// --- fixture ヘルパー（新ファイル内に自前・既存テストのパターンを踏襲） --------------

function createStudent(overrides: Partial<StudentEntry> = {}): StudentEntry {
  return {
    id: 'sA_2026-06-01_数',
    name: '生徒A',
    managedStudentId: 'sA',
    grade: '中3',
    subject: '数',
    lessonType: 'regular',
    teacherType: 'normal',
    ...overrides,
  }
}

function createDesk(overrides: Partial<DeskCell> = {}): DeskCell {
  return {
    id: 'desk-1',
    teacher: '',
    ...overrides,
  }
}

function createCell(overrides: Partial<SlotCell> = {}): SlotCell {
  return {
    id: '2026-06-01_1',
    dateKey: '2026-06-01',
    dayLabel: '月',
    dateLabel: '6/1',
    slotLabel: '1限',
    slotNumber: 1,
    timeLabel: '',
    isOpenDay: true,
    desks: [],
    ...overrides,
  }
}

function createAttendedStatus(overrides: Partial<StudentStatusEntry> = {}): StudentStatusEntry {
  return {
    id: 'status-1',
    studentId: 'sA',
    sourceManagedLesson: true,
    name: '生徒A',
    managedStudentId: 'sA',
    grade: '中3',
    subject: '数',
    lessonType: 'regular',
    teacherType: 'normal',
    teacherName: '講師A',
    dateKey: '2026-06-01',
    slotNumber: 1,
    recordedAt: '2026-06-01T10:00:00.000Z',
    status: 'attended',
    sourceLessonId: 'managed_x_2026-06-01',
    ...overrides,
  }
}

// テンプレがこのコマについて「沈黙している」（生徒行を持たない）状態の管理セル。
// overlay(mergeManagedWeek) は同一 id の管理セルとだけマージするので id を合わせる。
function silentManagedCell(boardCell: SlotCell): SlotCell {
  return createCell({
    id: boardCell.id,
    dateKey: boardCell.dateKey,
    dateLabel: boardCell.dateLabel,
    slotNumber: boardCell.slotNumber,
    slotLabel: boardCell.slotLabel,
    isOpenDay: true,
    desks: boardCell.desks.map((_, index) => createDesk({ id: `m_${boardCell.id}_${index}`, teacher: '' })),
  })
}

// リロード相当（手動保存 → Firestore serialize → 再ロードの往復）。
// JSON 往復で失われる状態（非直列化フィールド等）が無いことも同時に固定する。
function reloadRoundTrip<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function findStudentInCells(cells: SlotCell[], managedStudentId: string): { cell: SlotCell; student: StudentEntry } | null {
  for (const cell of cells) {
    for (const desk of cell.desks) {
      for (const student of desk.lesson?.studentSlots ?? []) {
        if (student && student.managedStudentId === managedStudentId) return { cell, student }
      }
    }
  }
  return null
}

function makeTeacher(id: string, name: string): TeacherRow {
  return { id, name, entryDate: '', withdrawDate: '' } as TeacherRow
}

function makeSession(overrides: Partial<SpecialSessionRow> = {}): SpecialSessionRow {
  return {
    id: 'sess1',
    label: '夏期講習',
    startDate: '2026-06-01',
    endDate: '2026-06-02',
    teacherInputs: {
      tX: { unavailableSlots: [], countSubmitted: true, updatedAt: '' },
    },
    studentInputs: {},
    createdAt: '',
    updatedAt: '',
    ...overrides,
  } as SpecialSessionRow
}

const moveDefaults = {
  suppressedRegularLessonOccurrences: [] as string[],
  managedStudentByAnyName: new Map<string, never>(),
  resolveBoardStudentDisplayName: (name: string) => name,
}

describe('INV-02 手動編集の永続化マトリクス（自動処理で巻き戻らない）', () => {
  // ------------------------------------------------------------------------
  // 行: 配置(生徒) — 未消化ストック等をユーザーが手動で机へ置く
  // ------------------------------------------------------------------------
  describe('手動編集=配置(生徒)', () => {
    // 盤面に手動配置した講習生徒（非managed・manualAdded）を持つセル。
    function boardWithPlacement(): SlotCell {
      return createCell({
        id: '2026-06-01_1',
        desks: [
          createDesk({
            id: 'b-0',
            teacher: '',
            lesson: {
              id: 'lecture_sA_placed',
              studentSlots: [
                createStudent({ id: 'lec_sA', managedStudentId: 'sA', lessonType: 'special', manualAdded: true, subject: '数', specialSessionId: 'sess1' }),
                null,
              ],
            },
          }),
          createDesk({ id: 'b-1' }),
          createDesk({ id: 'b-2' }),
        ],
      })
    }

    it('×テンプレ再マージ: 手動配置した生徒はテンプレ silent の再マージで消えない（overlayBoardWeeks の担保を薄く再確認）', () => {
      const board = boardWithPlacement()
      const [merged] = overlayBoardWeeksOnScheduleCells([silentManagedCell(board)], [[board]])
      expect(findStudentInCells([merged], 'sA')?.student.subject).toBe('数')
    })

    it('×詰め直し(packSort): 手動配置した生徒は詰め直しで残る', () => {
      const packed = packSortCellDesks(boardWithPlacement())
      expect(findStudentInCells([{ ...boardWithPlacement(), desks: packed }], 'sA')).not.toBeNull()
    })

    it('×講習自動割当(reconcile): 提出済み講師を空き机へ配置しても手動配置の生徒は動かない', () => {
      const result = reconcileSubmittedTeacherPlacements({
        weeks: [[boardWithPlacement()]],
        specialSessions: [makeSession({ startDate: '2026-06-01', endDate: '2026-06-01' })],
        teachers: [makeTeacher('tX', '講師X')],
        students: [],
        regularLessons: [],
        classroomSettings,
      })
      expect(findStudentInCells(result.nextWeeks.flat(), 'sA')).not.toBeNull()
    })

    it('×リロード相当(serialize往復): 手動配置した生徒はスナップショット往復後も残る', () => {
      const restored = reloadRoundTrip([[boardWithPlacement()]])
      expect(findStudentInCells(restored.flat(), 'sA')?.student.manualAdded).toBe(true)
    })
  })

  // ------------------------------------------------------------------------
  // 行: 削除(講師) — 室長が講師を意図的に消した削除tombstone
  //   （teacher='' / manualTeacher=true / source='deleted'）。
  //   全列とも ScheduleBoardScreen.test.ts で厚く担保済みのため、ここでは薄く再確認する。
  // ------------------------------------------------------------------------
  describe('手動編集=削除(講師) [tombstone]（既存 v1.5.435 群を薄く再確認）', () => {
    function tombstoneDesk(): DeskCell {
      return createDesk({ id: 'b-0', teacher: '', manualTeacher: true, teacherAssignmentSource: 'deleted', teacherAssignmentTeacherId: '甲野講師' })
    }

    it('×テンプレ再マージ: 削除した講師はテンプレに残っていても再付与されない', () => {
      const board = createCell({ desks: [tombstoneDesk(), createDesk({ id: 'b-1' })] })
      // テンプレは同コマに「甲野講師」を持つ（=削除前の姿）。
      const managed = createCell({
        id: board.id,
        desks: [createDesk({ id: 'm-0', teacher: '甲野講師', teacherAssignmentTeacherId: 't025' }), createDesk({ id: 'm-1' })],
      })
      const [merged] = overlayBoardWeeksOnScheduleCells([managed], [[board]])
      expect(merged.desks.some((desk) => desk.teacher === '甲野講師')).toBe(false)
    })

    it('×テンプレ再マージ（例外 2 の改定・2026-10-14）: 削除記録の机にテンプレが**別の講師**を置き、削除した講師がテンプレのどこにも居なければ、記録を外してその講師を置く', () => {
      const board = createCell({ desks: [tombstoneDesk(), createDesk({ id: 'b-1' })] })
      // テンプレは机0 に「己野講師」（削除した甲野とは別人・甲野はこのコマのテンプレに居ない）
      const managed = createCell({
        id: board.id,
        desks: [createDesk({ id: 'm-0', teacher: '己野講師', teacherAssignmentTeacherId: 't027' }), createDesk({ id: 'm-1' })],
      })
      const [merged] = overlayBoardWeeksOnScheduleCells([managed], [[board]])
      expect(merged.desks[0]).toMatchObject({ teacher: '己野講師', manualTeacher: false, teacherAssignmentSource: undefined })
      expect(merged.desks.some((desk) => desk.teacherAssignmentSource === 'deleted')).toBe(false)
      expect(merged.desks.filter((desk) => desk.teacher === '己野講師')).toHaveLength(1)
      // 不動点: もう 2 回再マージしてもセルは変わらない
      const [twice] = overlayBoardWeeksOnScheduleCells([managed], [[merged]])
      const [thrice] = overlayBoardWeeksOnScheduleCells([managed], [[twice]])
      expect(JSON.stringify(thrice)).toBe(JSON.stringify(merged))
      // 講習 ID つき（QR 登録机の削除）は別の講師でも塞ぐ（自己修復の二重化防止・2026-09-14）
      const qrDeleted = createCell({ desks: [{ ...tombstoneDesk(), teacherAssignmentSessionId: 'sess1' }, createDesk({ id: 'b-1' })] })
      const [mergedQr] = overlayBoardWeeksOnScheduleCells([managed], [[qrDeleted]])
      expect(mergedQr.desks[0]).toMatchObject({ teacher: '', teacherAssignmentSource: 'deleted', teacherAssignmentSessionId: 'sess1' })
      expect(mergedQr.desks[0].teacher).toBe('')
    })

    // regression-reviewer H-1（2026-10-14）: 削除記録はそのコマで「消した講師を再付与しない」唯一の記憶。消した講師 B がテンプレの**別の机**に居る間に
    // 記録を別の講師 A で上書きすると、次の再マージで B が戻る（2026-07-10 の本番不具合の再発）。→ B がテンプレに居る間は記録を残し、A は空き机へ置く。
    it('×テンプレ再マージ（H-1）: 消した講師 B がテンプレの別の机に居るなら削除記録を残し、別の講師 A は空き机へ置く。再マージを 3 回重ねても B は戻らない', () => {
      // テンプレ: m0 空・m1 A・m2 B。盤面（初回 overlay）では詰めて [A, B, 空] になる → 机1 の B を削除
      const managed = createCell({
        desks: [createDesk({ id: 'm-0' }), createDesk({ id: 'm-1', teacher: 'A講師', teacherAssignmentTeacherId: 'tA' }), createDesk({ id: 'm-2', teacher: 'B講師', teacherAssignmentTeacherId: 'tB' })],
      })
      const empty = createCell({ id: managed.id, desks: [createDesk({ id: 'b-0' }), createDesk({ id: 'b-1' }), createDesk({ id: 'b-2' })] })
      const [first] = overlayBoardWeeksOnScheduleCells([managed], [[empty]])
      expect(first.desks.map((desk) => desk.teacher)).toEqual(['A講師', 'B講師', ''])
      const deletedB = { ...first, desks: first.desks.map((desk, index) => (index === 1 ? { ...desk, teacher: '', manualTeacher: true, teacherAssignmentSource: 'deleted' as const, teacherAssignmentTeacherId: 'B講師' } : desk)) }
      let cell = deletedB
      for (let i = 0; i < 3; i += 1) {
        const [merged] = overlayBoardWeeksOnScheduleCells([managed], [[cell]])
        cell = merged
        expect(cell.desks.map((desk) => desk.teacher), `${i + 1} 回目`).not.toContain('B講師')
        expect(cell.desks.filter((desk) => desk.teacher === 'A講師'), `${i + 1} 回目`).toHaveLength(1)
        // 記憶（削除記録）が残っている
        expect(cell.desks.some((desk) => desk.teacherAssignmentSource === 'deleted' && desk.teacherAssignmentTeacherId === 'B講師'), `${i + 1} 回目`).toBe(true)
      }
    })

    it('×テンプレ再マージ（H-1 兄弟）: 記録の机の index とテンプレの B の index がずれていても同じ（記録を A で上書きしない）', () => {
      // テンプレ: m0 A・m1 B。盤面: 机0 に B を削除した記録（A は机1 に居る）
      const managed = createCell({
        desks: [createDesk({ id: 'm-0', teacher: 'A講師', teacherAssignmentTeacherId: 'tA' }), createDesk({ id: 'm-1', teacher: 'B講師', teacherAssignmentTeacherId: 'tB' })],
      })
      let cell = createCell({ id: managed.id, desks: [
        createDesk({ id: 'b-0', teacher: '', manualTeacher: true, teacherAssignmentSource: 'deleted', teacherAssignmentTeacherId: 'B講師' }),
        createDesk({ id: 'b-1', teacher: 'A講師' }),
      ] })
      for (let i = 0; i < 3; i += 1) {
        const [merged] = overlayBoardWeeksOnScheduleCells([managed], [[cell]])
        cell = merged
        expect(cell.desks.map((desk) => desk.teacher), `${i + 1} 回目`).toEqual(['', 'A講師'])
        expect(cell.desks[0].teacherAssignmentSource, `${i + 1} 回目`).toBe('deleted')
      }
    })

    it('×テンプレ再マージ（M-1）: 手前に空き机があっても、記録を外した後の配置は「先頭の空き机」で 1 回目と 2 回目が一致する（メモは元の机に残る）', () => {
      // 盤面: b0 空・b1 = B を削除した記録＋メモ。テンプレ: m0 空・m1 A（B はテンプレに居ない → 記録を外してよい）
      const managed = createCell({ desks: [createDesk({ id: 'm-0' }), createDesk({ id: 'm-1', teacher: 'A講師', teacherAssignmentTeacherId: 'tA' })] })
      const board = createCell({ id: managed.id, desks: [
        createDesk({ id: 'b-0' }),
        createDesk({ id: 'b-1', teacher: '', manualTeacher: true, teacherAssignmentSource: 'deleted', teacherAssignmentTeacherId: 'B講師', memoSlots: ['連絡', null] }),
      ] })
      const [once] = overlayBoardWeeksOnScheduleCells([managed], [[board]])
      const [twice] = overlayBoardWeeksOnScheduleCells([managed], [[once]])
      expect(once.desks.map((desk) => desk.teacher)).toEqual(['A講師', ''])
      expect(once.desks[1].memoSlots?.[0]).toBe('連絡')
      expect(once.desks.some((desk) => desk.teacherAssignmentSource === 'deleted')).toBe(false)
      expect(JSON.stringify(twice)).toBe(JSON.stringify(once))
    })

    it('×詰め直し(repack): 削除tombstoneは詰め直しで消えない', () => {
      const out = repackTeacherOnlyDesks([tombstoneDesk(), createDesk({ id: 'b-1', teacher: '己野講師' })])
      expect(out.some((desk) => desk.teacherAssignmentSource === 'deleted' && desk.teacherAssignmentTeacherId === '甲野講師')).toBe(true)
    })

    // 回帰防止(2026-09-14・案A): 提出済み講師の「その講習での最後の登録机」を削除すると、reconcile が
    // tombstone を数えず「未配置」と誤判定し、盤面の再マウント(画面切替・リロード)毎に同コマの別の空き机へ
    // 置き直していた(開発用教室 9/22 1・2限の講師A: 消すたびに tombstone が増え別机に再出)。
    // 判定は tombstone の講習ID一致に限定(講習IDはユーザーが登録机を削除したときだけ残る)。
    describe('×講習自動割当(reconcile): 提出済み講師の最後の登録机を削除しても再マウントで別机に再出しない', () => {
      const registeredTeacher = { id: 't039', name: '甲野　太郎', displayName: '甲野', entryDate: '', withdrawDate: '' } as TeacherRow
      // 実データ(9/22)と同形: 1限・2限とも甲野の講習登録机があり、他の机は空き。
      function registeredWeeks(): SlotCell[][] {
        const makeSlot = (slotNumber: number) => createCell({
          id: `2026-06-01_${slotNumber}`,
          slotNumber,
          slotLabel: `${slotNumber}限`,
          desks: [
            createDesk({ id: `b${slotNumber}-0`, teacher: '甲野', manualTeacher: true, teacherAssignmentSource: 'schedule-registration', teacherAssignmentSessionId: 'sess1', teacherAssignmentTeacherId: 't039' }),
            createDesk({ id: `b${slotNumber}-1` }),
            createDesk({ id: `b${slotNumber}-2` }),
          ],
        })
        return [[makeSlot(1), makeSlot(2)]]
      }
      // 講師メニューの「削除」(handleDeleteTeacher)と同じ処理で全登録机を消す。
      function deleteAllRegisteredDesks(weeks: SlotCell[][]) {
        for (const cell of weeks.flat()) applyUserDeletedTeacherTombstone(cell.desks[0])
        return weeks
      }
      // 旧データ/通常授業の机の削除/丸ごと振替と同形: 講習IDの無い tombstone。
      function legacyTombstoneWeeks(tombstoneTeacherId = '甲野'): SlotCell[][] {
        const weeks = registeredWeeks()
        for (const cell of weeks.flat()) {
          cell.desks[0] = createDesk({ id: cell.desks[0].id, teacher: '', manualTeacher: true, teacherAssignmentSource: 'deleted', teacherAssignmentTeacherId: tombstoneTeacherId })
        }
        return weeks
      }
      const registeredTeacherOnBoard = (weeks: SlotCell[][]) => weeks.flat().flatMap((cell) => cell.desks).some((desk) => desk.teacher === '甲野')
      const run = (weeks: SlotCell[][], sessionId = 'sess1') => reconcileSubmittedTeacherPlacements({
        weeks,
        specialSessions: [makeSession({ id: sessionId, startDate: '2026-06-01', endDate: '2026-06-01', teacherInputs: { t039: { unavailableSlots: [], countSubmitted: true, updatedAt: '' } } })],
        teachers: [registeredTeacher], students: [], regularLessons: [], classroomSettings,
      })

      it('ユーザー削除の tombstone は講習登録の講習IDを保持する(通常の机の削除では持たない)', () => {
        const [registered] = registeredWeeks()[0][0].desks
        applyUserDeletedTeacherTombstone(registered)
        expect(registered).toMatchObject({ teacher: '', manualTeacher: true, teacherAssignmentSource: 'deleted', teacherAssignmentSessionId: 'sess1', teacherAssignmentTeacherId: '甲野' })

        const regularDesk = createDesk({ teacher: '甲野', manualTeacher: false, teacherAssignmentTeacherId: 't039' })
        applyUserDeletedTeacherTombstone(regularDesk)
        expect(regularDesk.teacherAssignmentSessionId).toBeUndefined()
        expect(regularDesk.teacherAssignmentSource).toBe('deleted')
      })

      it('全登録机を削除した講師は再マウント(reconcile)で置き直さない', () => {
        // 修正前: placedCount=1 / 1限・2限の空き机に「甲野」が再出して落ちる。
        const result = run(deleteAllRegisteredDesks(registeredWeeks()))
        expect(result.hasChanges).toBe(false)
        expect(result.placedCount).toBe(0)
        expect(registeredTeacherOnBoard(result.nextWeeks)).toBe(false)
      })

      it('再マウントを繰り返しても(保存往復＋reconcile 2回)再出しない', () => {
        const once = run(deleteAllRegisteredDesks(registeredWeeks()))
        const twice = run(reloadRoundTrip(once.nextWeeks))
        expect(registeredTeacherOnBoard(twice.nextWeeks)).toBe(false)
      })

      it('tombstone の講習IDはテンプレ再マージ(overlay)を通っても保持される', () => {
        const weeks = deleteAllRegisteredDesks(registeredWeeks())
        const merged = overlayBoardWeeksOnScheduleCells(weeks[0].map(silentManagedCell), weeks)
        expect(merged[0].desks[0]).toMatchObject({ teacherAssignmentSource: 'deleted', teacherAssignmentSessionId: 'sess1' })
        expect(registeredTeacherOnBoard(run([merged]).nextWeeks)).toBe(false)
      })

      it('兄弟: 講習IDの無い tombstone(通常授業の机の削除・丸ごと振替・旧データ)は数えず、揮発した提出配置は従来どおり自己修復する', () => {
        const result = run(legacyTombstoneWeeks())
        expect(result.placedCount).toBe(1)
        expect(registeredTeacherOnBoard(result.nextWeeks)).toBe(true)
      })

      it('兄弟: 別講習の講習IDを持つ tombstone は数えない', () => {
        const result = run(deleteAllRegisteredDesks(registeredWeeks()), 'sess2')
        expect(result.placedCount).toBe(1)
      })
    })

    it('×リロード相当(serialize往復): 削除tombstoneはスナップショット往復後も残る', () => {
      const restored = reloadRoundTrip([[createCell({ desks: [tombstoneDesk()] })]])
      const desk = restored[0][0].desks[0]
      expect(desk.manualTeacher).toBe(true)
      expect(desk.teacherAssignmentSource).toBe('deleted')
    })
  })

  // ------------------------------------------------------------------------
  // 行: 移動(生徒) — computeStudentMove（別コマへ移す）
  // ------------------------------------------------------------------------
  describe('手動編集=移動(生徒)', () => {
    // 6/1・1限 の生徒Aを 6/2・1限 の空き机へ移動した直後の weeks を返す。
    function movedWeeks(): SlotCell[][] {
      const source = createCell({
        id: '2026-06-01_1',
        dateKey: '2026-06-01',
        desks: [
          createDesk({ id: 'src-0', teacher: '講師A', lesson: { id: 'board_src', studentSlots: [createStudent({ id: 'sA_2026-06-01_数', managedStudentId: 'sA' }), null] } }),
          createDesk({ id: 'src-1' }),
        ],
      })
      const target = createCell({
        id: '2026-06-02_1',
        dateKey: '2026-06-02',
        dateLabel: '6/2',
        desks: [createDesk({ id: 'tgt-0' }), createDesk({ id: 'tgt-1' })],
      })
      const weeks = [[source, target]]
      const result = computeStudentMove({
        weeks,
        weekIndex: 0,
        cells: weeks[0],
        movingStudentId: 'sA_2026-06-01_数',
        cellId: '2026-06-02_1',
        deskIndex: 0,
        studentIndex: 0,
        ...moveDefaults,
      })
      if (result.status !== 'moved') throw new Error(`expected moved, got ${result.status}`)
      return result.nextWeeks
    }

    it('移動が成立し生徒Aは移動先(6/2)にいて移動元(6/1)には戻らない（前提固定）', () => {
      const weeks = movedWeeks()
      expect(findStudentInCells(weeks.flat(), 'sA')?.cell.dateKey).toBe('2026-06-02')
    })

    it('×テンプレ再マージ: 移動先に置いた生徒はテンプレ silent の再マージで移動元へ戻らない', () => {
      const weeks = movedWeeks()
      const managed = weeks[0].map(silentManagedCell)
      const merged = overlayBoardWeeksOnScheduleCells(managed, weeks)
      expect(findStudentInCells(merged, 'sA')?.cell.dateKey).toBe('2026-06-02')
    })

    it('×詰め直し(packSort): 移動先セルを詰め直しても移動生徒は残る', () => {
      const weeks = movedWeeks()
      const targetCell = weeks[0].find((cell) => cell.dateKey === '2026-06-02')!
      const packed = { ...targetCell, desks: packSortCellDesks(targetCell) }
      expect(findStudentInCells([packed], 'sA')).not.toBeNull()
    })

    it('×講習自動割当(reconcile): 講師を自動配置しても移動生徒は移動先に残る', () => {
      const result = reconcileSubmittedTeacherPlacements({
        weeks: movedWeeks(),
        specialSessions: [makeSession()],
        teachers: [makeTeacher('tX', '講師X')],
        students: [],
        regularLessons: [],
        classroomSettings,
      })
      expect(findStudentInCells(result.nextWeeks.flat(), 'sA')?.cell.dateKey).toBe('2026-06-02')
    })

    it('×リロード相当(serialize往復): 移動結果はスナップショット往復後も維持される', () => {
      const restored = reloadRoundTrip(movedWeeks())
      expect(findStudentInCells(restored.flat(), 'sA')?.cell.dateKey).toBe('2026-06-02')
    })
  })

  // ------------------------------------------------------------------------
  // 行: 入替(生徒swap) — computeStudentMove（配置済みの席へ落として2人を入れ替え）
  //   これまで空セルだった箇所を厚く埋める。
  // ------------------------------------------------------------------------
  describe('手動編集=入替(生徒swap)', () => {
    // 6/1・1限の生徒A と 6/2・1限の生徒B を入れ替えた直後の weeks を返す。
    function swappedWeeks(): SlotCell[][] {
      const source = createCell({
        id: '2026-06-01_1',
        dateKey: '2026-06-01',
        desks: [
          createDesk({ id: 'src-0', teacher: '講師A', lesson: { id: 'board_src', studentSlots: [createStudent({ id: 'sA_2026-06-01_数', managedStudentId: 'sA', name: '生徒A' }), null] } }),
          createDesk({ id: 'src-1' }),
        ],
      })
      const target = createCell({
        id: '2026-06-02_1',
        dateKey: '2026-06-02',
        dateLabel: '6/2',
        desks: [
          createDesk({ id: 'tgt-0', teacher: '講師B', lesson: { id: 'board_tgt', studentSlots: [createStudent({ id: 'sB_2026-06-02_英', managedStudentId: 'sB', name: '生徒B', subject: '英' }), null] } }),
          createDesk({ id: 'tgt-1' }),
        ],
      })
      const weeks = [[source, target]]
      const result = computeStudentMove({
        weeks,
        weekIndex: 0,
        cells: weeks[0],
        movingStudentId: 'sA_2026-06-01_数',
        cellId: '2026-06-02_1',
        deskIndex: 0,
        studentIndex: 0,
        ...moveDefaults,
      })
      if (result.status !== 'moved') throw new Error(`expected moved(swap), got ${result.status}`)
      return result.nextWeeks
    }

    it('入替が成立し A↔B が入れ替わる（前提固定）', () => {
      const weeks = swappedWeeks()
      expect(findStudentInCells(weeks.flat(), 'sA')?.cell.dateKey).toBe('2026-06-02')
      expect(findStudentInCells(weeks.flat(), 'sB')?.cell.dateKey).toBe('2026-06-01')
    })

    it('×テンプレ再マージ往復: 入れ替えた2人はテンプレ silent の再マージで元位置へ戻らない', () => {
      const weeks = swappedWeeks()
      const managed = weeks[0].map(silentManagedCell)
      const merged = overlayBoardWeeksOnScheduleCells(managed, weeks)
      expect(findStudentInCells(merged, 'sA')?.cell.dateKey).toBe('2026-06-02')
      expect(findStudentInCells(merged, 'sB')?.cell.dateKey).toBe('2026-06-01')
    })

    it('×詰め直し(packSort): 入替後の各セルを詰め直しても2人は入替後の位置に残る', () => {
      const weeks = swappedWeeks()
      const packedCells = weeks[0].map((cell) => ({ ...cell, desks: packSortCellDesks(cell) }))
      expect(findStudentInCells(packedCells, 'sA')?.cell.dateKey).toBe('2026-06-02')
      expect(findStudentInCells(packedCells, 'sB')?.cell.dateKey).toBe('2026-06-01')
    })

    it('×講習自動割当(reconcile): 講師を自動配置しても入替結果は保たれる', () => {
      const result = reconcileSubmittedTeacherPlacements({
        weeks: swappedWeeks(),
        specialSessions: [makeSession()],
        teachers: [makeTeacher('tX', '講師X')],
        students: [],
        regularLessons: [],
        classroomSettings,
      })
      expect(findStudentInCells(result.nextWeeks.flat(), 'sA')?.cell.dateKey).toBe('2026-06-02')
      expect(findStudentInCells(result.nextWeeks.flat(), 'sB')?.cell.dateKey).toBe('2026-06-01')
    })

    it('×リロード相当(serialize往復): 入替結果はスナップショット往復後も維持される', () => {
      const restored = reloadRoundTrip(swappedWeeks())
      expect(findStudentInCells(restored.flat(), 'sA')?.cell.dateKey).toBe('2026-06-02')
      expect(findStudentInCells(restored.flat(), 'sB')?.cell.dateKey).toBe('2026-06-01')
    })
  })

  // ------------------------------------------------------------------------
  // 行: 科目選択 — 複数科目を持つ生徒で「ユーザーが選んだ科目」を配置する。
  //   resolveSelectedLecturePlacementItem（v1.5.364 回帰）で選んだ科目が
  //   自動処理後も維持されるか（これまで空セルだった箇所を厚く埋める）。
  // ------------------------------------------------------------------------
  describe('手動編集=科目選択', () => {
    const pendingItems = [
      { subject: '英', sessionId: 'sess1' },
      { subject: '数', sessionId: 'sess1' },
    ]

    it('resolveSelectedLecturePlacementItem は選択した科目(数)を返す（先頭[英]にフォールバックしない）', () => {
      const picked = resolveSelectedLecturePlacementItem(pendingItems, { subject: '数', sessionId: 'sess1' })
      expect(picked?.subject).toBe('数')
    })

    // 選択科目(数)で配置した講習生徒を持つ盤面セル。
    function boardWithSubjectChoice(): SlotCell {
      const picked = resolveSelectedLecturePlacementItem(pendingItems, { subject: '数', sessionId: 'sess1' })!
      return createCell({
        id: '2026-06-01_1',
        desks: [
          createDesk({
            id: 'b-0',
            lesson: {
              id: 'lecture_sA_数',
              studentSlots: [
                createStudent({ id: 'lec_sA_数', managedStudentId: 'sA', lessonType: 'special', manualAdded: true, subject: picked.subject as StudentEntry['subject'], specialSessionId: 'sess1' }),
                null,
              ],
            },
          }),
          createDesk({ id: 'b-1' }),
        ],
      })
    }

    it('×テンプレ再マージ: 選択した科目(数)は再マージ後も先頭科目に置き換わらない', () => {
      const board = boardWithSubjectChoice()
      const [merged] = overlayBoardWeeksOnScheduleCells([silentManagedCell(board)], [[board]])
      expect(findStudentInCells([merged], 'sA')?.student.subject).toBe('数')
    })

    it('×リロード相当(serialize往復): 選択した科目(数)はスナップショット往復後も維持される', () => {
      const restored = reloadRoundTrip([[boardWithSubjectChoice()]])
      expect(findStudentInCells(restored.flat(), 'sA')?.student.subject).toBe('数')
    })
  })

  // ------------------------------------------------------------------------
  // 行: 出欠入力 — statusSlots に出席実績を記録する。
  //   ×詰め直し は既存 1031 で担保済みのため薄く再確認し、×再マージ/×リロードを埋める。
  // ------------------------------------------------------------------------
  describe('手動編集=出欠入力(attended)', () => {
    // 生徒Aを出席にした机（studentSlots は空・実績は statusSlots に退避）。
    function boardWithAttendance(): SlotCell {
      return createCell({
        id: '2026-06-01_1',
        desks: [
          createDesk({ id: 'b-0', teacher: '講師A', statusSlots: [createAttendedStatus(), null] }),
          createDesk({ id: 'b-1' }),
        ],
      })
    }

    it('×詰め直し(packSort skipStatusSlotPack): 出席実績のスロットは詰め直しで潰れない（既存 1031 を薄く再確認）', () => {
      const desk = createDesk({
        id: 'b-0',
        teacher: '講師A',
        statusSlots: [createAttendedStatus(), null],
        lesson: { id: 'right-only', studentSlots: [null, createStudent({ id: 'sReal', managedStudentId: 'sReal', name: '右側生徒', subject: '英' })] },
      })
      const cell = createCell({ id: '2026-06-01_1', desks: [desk] })
      const packed = packSortCellDesks(cell, { skipStatusSlotPack: true })
      expect(packed[0]?.statusSlots?.[0]?.status).toBe('attended')
      expect(packed[0]?.lesson?.studentSlots[1]?.name).toBe('右側生徒')
    })

    // 兄弟監査(2026-08-07・INV-01 の実障害から): 詰め直しは「lesson の無い机＝講師だけの机」と
    // みなして講師名を左へ寄せるが、出欠記録のある机を巻き込むと statusSlots はその場に残り、
    // 実績だけが別講師（または講師なし）のものになる。盤面そのものが壊れるため据え置く。
    it('×詰め直し(repack): 出席実績のある机の講師は他の机へ寄せられない', () => {
      const out = repackTeacherOnlyDesks([
        createDesk({ id: 'b-0' }),
        createDesk({ id: 'b-1', teacher: '講師A', statusSlots: [createAttendedStatus(), null] }),
      ])
      expect(out[1].teacher).toBe('講師A')
      expect(out[1].statusSlots?.[0]?.status).toBe('attended')
      expect(out[0].teacher).toBe('')
    })

    it('×テンプレ再マージ: 記録した出席実績は再マージで消えない（講師名も保持される）', () => {
      const board = boardWithAttendance()
      const [merged] = overlayBoardWeeksOnScheduleCells([silentManagedCell(board)], [[board]])
      const attendedDesk = merged.desks.find((desk) => desk.statusSlots?.[0]?.status === 'attended')
      expect(attendedDesk).toBeDefined()
      expect(attendedDesk?.teacher).toBe('講師A')
    })

    it('×講習自動割当(reconcile): 講師を自動配置しても出席実績は消えない', () => {
      const result = reconcileSubmittedTeacherPlacements({
        weeks: [[boardWithAttendance()]],
        specialSessions: [makeSession({ startDate: '2026-06-01', endDate: '2026-06-01' })],
        teachers: [makeTeacher('tX', '講師X')],
        students: [],
        regularLessons: [],
        classroomSettings,
      })
      const attendedDesk = result.nextWeeks.flat().flatMap((cell) => cell.desks).find((desk) => desk.statusSlots?.[0]?.status === 'attended')
      expect(attendedDesk).toBeDefined()
    })

    it('×リロード相当(serialize往復): 出席実績はスナップショット往復後も維持される', () => {
      const restored = reloadRoundTrip([[boardWithAttendance()]])
      expect(restored[0][0].desks[0].statusSlots?.[0]?.status).toBe('attended')
    })
  })

  // ------------------------------------------------------------------------
  // 行: 手動編集=講師配置の帰属境界（オーナー確定 2026-07-11:
  //   テンプレ由来はテンプレ追従・ユーザー配置は不可侵）
  //
  //   調査で前提が訂正された: ユーザーが講師を置く全経路（講師セル選択/削除/生徒移動ピン/
  //   講師D&D/QR講習自動割当）は manualTeacher=true で記録され、日常の自動処理では不可侵
  //   （既に実装済み）。よって「非manual講師」＝テンプレが自動で置いた足場講師に限られる。
  //   足場講師はテンプレに追従するのが確定仕様（mergeManagedWeek 2620・2729 でクリア →
  //   テンプレから再付与 2763-2803 する現挙動が仕様）。既存ロック
  //   ScheduleBoardScreen.test.ts:2074（「manualTeacher の机は講師が消えない／非manual
  //   かつ記録ステータス無しでは消える」）と整合する。
  // ------------------------------------------------------------------------
  describe('手動編集=講師配置の帰属境界（オーナー確定 2026-07-11: テンプレ由来はテンプレ追従・ユーザー配置は不可侵）', () => {
    // テンプレが自動で置いた足場講師（非manual・source undefined・lessonなし・記録ステータス無し）の机。
    function boardWithScaffoldTeacher(): SlotCell {
      return createCell({
        id: '2026-06-01_1',
        desks: [
          createDesk({ id: 'b-0', teacher: '講師X', manualTeacher: false, teacherAssignmentTeacherId: 'tX' }),
          createDesk({ id: 'b-1' }),
        ],
      })
    }

    it('×テンプレ再マージ[仕様ロック]: テンプレ由来(非manual)の足場講師は、テンプレから外れると再マージでクリアされる（テンプレ追従が仕様）', () => {
      const board = boardWithScaffoldTeacher()
      // テンプレは同コマについて沈黙し、講師Xも持たない（＝テンプレから外れた足場講師）。
      const [merged] = overlayBoardWeeksOnScheduleCells([silentManagedCell(board)], [[board]])
      expect(merged.desks.some((desk) => desk.teacher === '講師X')).toBe(false)
    })

    it('×テンプレ再マージ[仕様ロック]: テンプレに講師が居続ける場合は再マージ後も同じ講師が置き直され見た目が維持される（追従の正方向）', () => {
      const board = boardWithScaffoldTeacher()
      // テンプレは同コマに講師X（足場講師）を持ち続ける（teacher-only の管理デスク）。
      const managed = createCell({
        id: board.id,
        desks: [
          createDesk({ id: 'm-0', teacher: '講師X', teacherAssignmentTeacherId: 'tX' }),
          createDesk({ id: 'm-1' }),
        ],
      })
      const [merged] = overlayBoardWeeksOnScheduleCells([managed], [[board]])
      expect(merged.desks.some((desk) => desk.teacher === '講師X')).toBe(true)
    })

    it('×テンプレ再マージ[不可侵]: ユーザー配置(manual)の講師はテンプレ沈黙でも保持される（既存2074系の再確認）', () => {
      const board = createCell({
        id: '2026-06-01_1',
        desks: [
          createDesk({ id: 'b-0', teacher: '講師M', manualTeacher: true, teacherAssignmentSource: 'manual', teacherAssignmentTeacherId: 'tM' }),
          createDesk({ id: 'b-1' }),
        ],
      })
      const [merged] = overlayBoardWeeksOnScheduleCells([silentManagedCell(board)], [[board]])
      const desk = merged.desks.find((d) => d.teacher === '講師M')
      expect(desk).toBeDefined()
      expect(desk?.manualTeacher).toBe(true)
    })

    it('×テンプレ再マージ[不可侵]: QR講習自動割当由来(manual・source=schedule-registration)の講師も保持される', () => {
      const board = createCell({
        id: '2026-06-01_1',
        desks: [
          createDesk({ id: 'b-0', teacher: '講師Q', manualTeacher: true, teacherAssignmentSource: 'schedule-registration', teacherAssignmentSessionId: 'sess1', teacherAssignmentTeacherId: 'tQ' }),
          createDesk({ id: 'b-1' }),
        ],
      })
      const [merged] = overlayBoardWeeksOnScheduleCells([silentManagedCell(board)], [[board]])
      const desk = merged.desks.find((d) => d.teacher === '講師Q')
      expect(desk).toBeDefined()
      expect(desk?.teacherAssignmentSource).toBe('schedule-registration')
    })

    // オーナー確定 2026-08-02（丸ごと振替 Issue #40 の追随・INV-02）:
    // 「丸ごと振替」で QR 提出講師(schedule-registration)の机を**講習期間外の日へ意図的に移した**とき、
    // 起動時の自己修復(reconcileSubmittedTeacherPlacements)が期間内へ置き直すと移動が巻き戻る
    // （移動先にも残るため同じ講師が2か所に見える）。配置済み判定は盤面**全体**で行う。
    // ★この判定を「講習期間内だけ」に戻すと再発する（消してはならないガード）。
    it('×講習自動割当(reconcile)[不可侵]: 丸ごと振替で講習期間外へ移した提出講師は期間内へ置き直されない', () => {
      const insideCell = createCell({ id: '2026-06-01_1', dateKey: '2026-06-01', desks: [createDesk({ id: 'b-0' }), createDesk({ id: 'b-1' })] })
      // 講習期間(6/1-6/2)外の 6/3 へ移送済みの登録机
      const movedCell = createCell({
        id: '2026-06-03_1',
        dateKey: '2026-06-03',
        desks: [
          createDesk({ id: 'c-0', teacher: '講師X', manualTeacher: true, teacherAssignmentSource: 'schedule-registration', teacherAssignmentSessionId: 'sess1', teacherAssignmentTeacherId: 'tX' }),
        ],
      })

      const result = reconcileSubmittedTeacherPlacements({
        weeks: [[insideCell, movedCell]],
        specialSessions: [makeSession()],
        teachers: [makeTeacher('tX', '講師X')],
        students: [],
        regularLessons: [],
        classroomSettings,
      })

      expect(result.hasChanges).toBe(false)
      const inside = result.nextWeeks.flat().find((cell) => cell.dateKey === '2026-06-01')
      expect(inside?.desks.every((desk) => !desk.teacher.trim())).toBe(true)
      const moved = result.nextWeeks.flat().find((cell) => cell.dateKey === '2026-06-03')
      expect(moved?.desks[0]?.teacher).toBe('講師X')
    })
  })
  // ==========================================================================
  // 行: 戻す/やり直し(undo/redo) ・ ②一段スナップショット復元
  // 列: 「保存済み扱い（clean 署名の上書き）」→ リロードで巻き戻る
  //
  // U-0（2026-09-12・計画書 docs/plan-2026-09-11-five-requests.md §2-4）:
  //   handleUndo/handleRedo は版数 bump も onBoardStateChange も行わず、後追いの publish effect が
  //   userInitiated:false で発火していた。App 側 handleBoardStateChange はそれを「ロード」と見なして
  //   markStateLoadedClean() するため、戻した直後の盤面が clean 署名になり保存ボタンが効かず、
  //   リロードで undo 前の状態が復活していた。手動編集の永続化が publish 経路の既定値（受動扱い）で
  //   壊れる構造なので INV-02 に分類する。
  //
  // 兄弟監査:
  //   - redo（やり直し）… 同型なので同じ列で固定する（下の it）。
  //   - ②一段スナップショット復元（黄バナー「戻す」・App.tsx restoreUndoSnapshot）… 同型。
  //     復元は盤面を再マウントするので「再マウント由来の受動 publish で clean 化しない」側で固定する。
  //   - ③テンプレモード undo（templateUndoStack / pushTemplateUndo）… テンプレ編集は「テンプレ保存」で
  //     別経路（onReplaceRegularLessons）に流れ、盤面の clean 署名経路を通らない。**対象外**。
  // ==========================================================================
  describe('戻す/やり直し/一段スナップショット復元 × 保存済み扱い（U-0・publish の userInitiated 経路）', () => {
    const boardSource = readFileSync(fileURLToPath(new URL('./ScheduleBoardScreen.tsx', import.meta.url)), 'utf8')
    const appSource = readFileSync(fileURLToPath(new URL('../../App.tsx', import.meta.url)), 'utf8')

    function sliceFunctionBody(source: string, startMarker: string, endMarker: string): string {
      const start = source.indexOf(startMarker)
      expect(start).toBeGreaterThan(-1)
      const end = source.indexOf(endMarker, start)
      expect(end).toBeGreaterThan(start)
      return source.slice(start, end)
    }

    // 手動編集（生徒を配置した状態）を持つ履歴エントリ。
    function createHistoryEntryFixture(overrides: Partial<HistoryEntry> = {}): HistoryEntry {
      const cell = createCell({
        id: '2026-06-01_1',
        dateKey: '2026-06-01',
        desks: [createDesk({ id: 'b-0', teacher: '講師A', lesson: { id: 'lesson-1', studentSlots: [createStudent(), null] } })],
      })
      return {
        weeks: [[cell]],
        weekIndex: 0,
        selectedCellId: cell.id,
        selectedDeskIndex: 0,
        holidayDates: [],
        forceOpenDates: [],
        suppressedRegularLessonOccurrences: [],
        scheduleCountAdjustments: [],
        manualMakeupAdjustments: {},
        suppressedMakeupOrigins: {},
        fallbackMakeupStudents: {},
        manualLectureStockCounts: {},
        manualLectureStockOrigins: {},
        fallbackLectureStockStudents: {},
        ...overrides,
      }
    }

    const historyContext = {
      classroomSettings,
      groupClassEntries: {},
      isLectureStockOpen: false,
      isMakeupStockOpen: false,
      studentScheduleRange: null,
      teacherScheduleRange: null,
    }

    it('undo: applyHistoryEntry が「戻した盤面そのもの」を publish payload にする（保存対象になる）', () => {
      const entry = createHistoryEntryFixture()
      const applied = applyHistoryEntry(entry, historyContext)
      const desk = applied.publishPayload.weeks[0][0].desks[0]
      expect(desk.teacher).toBe('講師A')
      expect(desk.lesson?.studentSlots[0]?.managedStudentId).toBe('sA')
      expect(applied.publishPayload.weekIndex).toBe(0)
      expect(applied.publishPayload.selectedCellId).toBe('2026-06-01_1')
      // 参照を共有しない（publish 後の編集が履歴エントリを汚染しない）
      expect(applied.publishPayload.weeks[0]).not.toBe(entry.weeks[0])
    })

    it('undo: 休日/強制開校が変わる履歴なら教室設定も戻し、その設定で開校判定を掛けた週を publish する', () => {
      const entry = createHistoryEntryFixture({ holidayDates: ['2026-06-01'] })
      const applied = applyHistoryEntry(entry, historyContext)
      expect(applied.classroomSettingsChanged).toBe(true)
      expect(applied.nextClassroomSettings.holidayDates).toEqual(['2026-06-01'])
      expect(applied.publishPayload.weeks[0][0].isOpenDay).toBe(false)
      // 変化が無いときは教室設定を触らない（余計な書き込みを増やさない）
      expect(applyHistoryEntry(createHistoryEntryFixture(), historyContext).classroomSettingsChanged).toBe(false)
    })

    it('undo: handleUndo が版数 bump ＋ userInitiated:true で publish する（commitWeeks と同じ形）', () => {
      const handleUndo = sliceFunctionBody(boardSource, 'const handleUndo = () => {', 'const handleRedo = () => {')
      expect(handleUndo).toContain('applyHistoryEntry(previous, {')
      expect(handleUndo).toContain('committedBoardChangeVersionRef.current += 1')
      expect(handleUndo).toContain('onBoardStateChange?.(applied.publishPayload, { userInitiated: true })')
    })

    it('redo[兄弟]: handleRedo も版数 bump ＋ userInitiated:true で publish する', () => {
      const handleRedo = sliceFunctionBody(boardSource, 'const handleRedo = () => {', 'const handleBoardSort =')
      expect(handleRedo).toContain('applyHistoryEntry(next, {')
      expect(handleRedo).toContain('committedBoardChangeVersionRef.current += 1')
      expect(handleRedo).toContain('onBoardStateChange?.(applied.publishPayload, { userInitiated: true })')
    })

    it('②一段スナップショット復元[兄弟]: 復元直後の受動 publish では clean 署名を更新しない（＝未保存のまま）', () => {
      expect(resolveBoardStateChangeCleanMarking({ userInitiated: false, pendingUnsavedRestore: true, hasUnsavedUserEditBeforePublish: false })).toEqual({
        markClean: false,
        persist: false,
        consumePendingUnsavedRestore: true,
      })
      // 通常のロード/教室切替（復元直後でない）は従来どおり clean 化する
      expect(resolveBoardStateChangeCleanMarking({ userInitiated: false, pendingUnsavedRestore: false, hasUnsavedUserEditBeforePublish: false }).markClean).toBe(true)
      // userInitiated は従来どおり保存対象（clean 化しない）
      expect(resolveBoardStateChangeCleanMarking({ userInitiated: true, pendingUnsavedRestore: false, hasUnsavedUserEditBeforePublish: false })).toEqual({
        markClean: false,
        persist: true,
        consumePendingUnsavedRestore: true,
      })
    })

    it('②一段スナップショット復元[兄弟]: restoreUndoSnapshot は clean 化せず未保存フラグを立てる', () => {
      const restore = sliceFunctionBody(appSource, 'const restoreUndoSnapshot = useCallback(', 'const dismissUndoSnapshot =')
      // markStateLoadedClean(sig) の形で書き戻されてもすり抜けないよう、呼び出し自体を禁じる。
      expect(restore).not.toMatch(/markStateLoadedClean\s*\(/)
      expect(restore).toContain("event: 'undo-snapshot-restore'")
      expect(restore).toMatch(/pendingUnsavedUndoSnapshotRestoreRef\.current = resolveRestoreFlagLifecycle\(/)
    })

    // 2026-09-20(確認リスト その他): 休日設定の直後、再マージ effect が出す 2 回目の受動 publish が未保存の編集を clean 化し、
    // 保存ボタンが「最新データ」になって自動保存も手動保存も走らなかった(リロードで休日設定が消える)。
    it('ユーザー編集の直後の受動 publish[兄弟: 休日設定/丸ごと振替/全コマ削除の再マージ]: 未保存の編集があれば clean 化しない', () => {
      expect(resolveBoardStateChangeCleanMarking({ userInitiated: false, pendingUnsavedRestore: false, hasUnsavedUserEditBeforePublish: true })).toEqual({
        markClean: false,
        persist: false,
        consumePendingUnsavedRestore: true,
      })
      // 直前に未保存の編集が無い受動 publish(ロード/教室切替/マウント)は従来どおり clean 化する(U-0c を壊さない)。
      expect(resolveBoardStateChangeCleanMarking({ userInitiated: false, pendingUnsavedRestore: false, hasUnsavedUserEditBeforePublish: false }).markClean).toBe(true)
    })

    it('「未保存のユーザー編集があるか」は、直前の署名が clean と違い、かつ編集後に clean 署名が進んでいないときだけ true', () => {
      // 休日設定の直後: 編集時の clean 署名のまま・署名は clean と違う → 未保存あり。
      expect(hasUnsavedUserEditBeforeBoardPublish({ signatureBeforePublish: 'edited', cleanSignature: 'saved-1', cleanSignatureAtLastUserEdit: 'saved-1' })).toBe(true)
      // 保存が成功して clean 署名が進んだあとの受動 publish → 未保存なし。
      expect(hasUnsavedUserEditBeforeBoardPublish({ signatureBeforePublish: 'edited', cleanSignature: 'edited', cleanSignatureAtLastUserEdit: 'saved-1' })).toBe(false)
      // 教室切替/読み直しで clean 署名が差し替わったあと、読込時の正規化差で署名がずれていても、ユーザー編集由来ではない → 未保存扱いにしない
      // (開いただけの教室が未保存になって自動保存が走るのを防ぐ・U-0c / クロス教室汚染ガード)。
      expect(hasUnsavedUserEditBeforeBoardPublish({ signatureBeforePublish: 'normalized-diff', cleanSignature: 'other-classroom', cleanSignatureAtLastUserEdit: 'saved-1' })).toBe(false)
      // この起動で一度もユーザー編集していない → 未保存なし。
      expect(hasUnsavedUserEditBeforeBoardPublish({ signatureBeforePublish: 'x', cleanSignature: 'y', cleanSignatureAtLastUserEdit: null })).toBe(false)
      // 編集して元に戻した(署名が clean と同じ)→ 未保存なし。
      expect(hasUnsavedUserEditBeforeBoardPublish({ signatureBeforePublish: 'saved-1', cleanSignature: 'saved-1', cleanSignatureAtLastUserEdit: 'saved-1' })).toBe(false)
    })

    it('handleBoardStateChange は setBoardState の前に未保存判定を測り、ユーザー編集時の clean 署名を控える', () => {
      const handler = sliceFunctionBody(appSource, 'const handleBoardStateChange = useCallback(', 'writePendingWorkspaceSnapshotForRemoteSync()')
      const measureIndex = handler.indexOf('hasUnsavedUserEditBeforeBoardPublish({')
      const setIndex = handler.indexOf('setBoardState(nextBoardState)')
      expect(measureIndex).toBeGreaterThan(0)
      expect(setIndex).toBeGreaterThan(measureIndex)
      expect(handler).toContain('if (meta.userInitiated) cleanSignatureAtLastUserBoardEditRef.current = cleanSignatureRef.current')
      expect(handler).toContain('hasUnsavedUserEditBeforePublish,')
      // 明示 clean 化(読込/教室切替/ユーザー切替)では目印を落とす(中身が同じ教室をまたいでも未保存扱いにしない)。
      const markClean = sliceFunctionBody(appSource, 'const markStateLoadedClean = useCallback(', 'setCleanSignature(nextCleanSignature)')
      expect(markClean).toContain('if (expectedCleanSignature) cleanSignatureAtLastUserBoardEditRef.current = null')
    })

    it('クロス教室汚染ガードは温存する（userInitiated:false では一切書き込まない）', () => {
      expect(resolveBoardStateChangeCleanMarking({ userInitiated: false, pendingUnsavedRestore: true, hasUnsavedUserEditBeforePublish: false }).persist).toBe(false)
      expect(resolveBoardStateChangeCleanMarking({ userInitiated: false, pendingUnsavedRestore: false, hasUnsavedUserEditBeforePublish: false }).persist).toBe(false)
    })

    // ======================================================================
    // U-0c: ②復元フラグの寿命（盤面が未マウントのまま復元→教室切替した場合の残留）
    //
    // restoreUndoSnapshot は盤面以外（基本データの初期取込・開発者画面のバックアップ復元）からも
    // 起動できる。その場合は受動 publish が来ないためフラグが消費されず、次に開いた教室の盤面の
    // 正当な userInitiated:false publish が clean 化をスキップし、開いただけの教室が未保存扱いに
    // なって自動保存が走る（他教室データへの書き戻しリスク）。明示 clean 化経路で必ず落とす。
    // ======================================================================
    type LifecycleStep =
      | { type: 'undo-snapshot-restore' | 'snapshot-load' | 'classroom-switch' | 'user-switch' }
      | { type: 'board-publish'; userInitiated: boolean }

    function simulateRestoreFlag(steps: LifecycleStep[]): { pending: boolean; publishResults: Array<'clean' | 'dirty'> } {
      let pending = false
      const publishResults: Array<'clean' | 'dirty'> = []
      for (const step of steps) {
        if (step.type === 'board-publish') {
          const marking = resolveBoardStateChangeCleanMarking({ userInitiated: step.userInitiated, pendingUnsavedRestore: pending, hasUnsavedUserEditBeforePublish: false })
          publishResults.push(marking.markClean ? 'clean' : 'dirty')
          pending = resolveRestoreFlagLifecycle({ event: 'board-publish', pending, userInitiated: step.userInitiated }).pendingAfter
          continue
        }
        pending = resolveRestoreFlagLifecycle({ event: step.type, pending }).pendingAfter
      }
      return { pending, publishResults }
    }

    it('②復元[兄弟]: 教室切替・読込・ユーザー切替では復元フラグが消える（残留させない）', () => {
      expect(simulateRestoreFlag([{ type: 'undo-snapshot-restore' }, { type: 'classroom-switch' }]).pending).toBe(false)
      expect(simulateRestoreFlag([{ type: 'undo-snapshot-restore' }, { type: 'snapshot-load' }]).pending).toBe(false)
      expect(simulateRestoreFlag([{ type: 'undo-snapshot-restore' }, { type: 'user-switch' }]).pending).toBe(false)
    })

    it('②復元[兄弟]: 盤面未マウントで復元→後から盤面を開いた最初の受動 publish は clean 化しない（未保存のまま）', () => {
      const result = simulateRestoreFlag([
        { type: 'undo-snapshot-restore' },
        { type: 'board-publish', userInitiated: false },
        { type: 'board-publish', userInitiated: false },
      ])
      expect(result.publishResults).toEqual(['dirty', 'clean'])
      expect(result.pending).toBe(false)
    })

    it('②復元[兄弟]: 復元→教室切替のあと、切替先の盤面マウント publish は clean 化する（開いただけの教室を未保存にしない）', () => {
      const result = simulateRestoreFlag([
        { type: 'undo-snapshot-restore' },
        { type: 'classroom-switch' },
        { type: 'board-publish', userInitiated: false },
      ])
      expect(result.publishResults).toEqual(['clean'])
      expect(result.pending).toBe(false)
    })

    it('②復元[兄弟]: markStateLoadedClean が明示経路でフラグを落とす配線になっている（App 本体ロック）', () => {
      const markClean = sliceFunctionBody(appSource, 'const markStateLoadedClean = useCallback(', 'const applySnapshot = useCallback(')
      expect(markClean).toMatch(/pendingUnsavedUndoSnapshotRestoreRef\.current = resolveRestoreFlagLifecycle\(/)
      expect(markClean).toContain('event: lifecycleEvent')
      // 教室切替・ユーザー切替・読込はライフサイクルイベントを明示して呼ぶ
      expect(appSource).toContain("markStateLoadedClean(buildClassroomDataSignature(nextClassroom.data), 'classroom-switch')")
      expect(appSource).toContain("markStateLoadedClean(buildClassroomDataSignature(targetClassroom?.data), 'user-switch')")
      expect(appSource).toContain("markStateLoadedClean(buildClassroomDataSignature(sanitizedSnapshot), 'snapshot-load')")
    })

    it('handleBoardStateChange は resolveBoardStateChangeCleanMarking の裁定に従う（直書き分岐へ戻さない・App 本体ロック）', () => {
      const handler = sliceFunctionBody(appSource, 'const handleBoardStateChange = useCallback(', 'writePendingWorkspaceSnapshotForRemoteSync()')
      expect(handler).toContain('resolveBoardStateChangeCleanMarking({')
      expect(handler).toContain('pendingUnsavedRestore: pendingUnsavedUndoSnapshotRestoreRef.current')
      expect(handler).toContain('if (cleanMarking.markClean) markStateLoadedClean()')
      // 旧実装（userInitiated だけで clean 化を決める直書き分岐）へ戻っていないこと
      expect(handler).not.toMatch(/if \(!meta\.userInitiated\) \{[\s\S]*markStateLoadedClean\(\)/)
    })

    it('丸ごと振替[INV-03 兄弟]: 選択中に undo/redo すると振替元の選択モードが解除される', () => {
      const handleUndo = sliceFunctionBody(boardSource, 'const handleUndo = () => {', 'const handleRedo = () => {')
      const handleRedo = sliceFunctionBody(boardSource, 'const handleRedo = () => {', 'const handleBoardSort =')
      for (const body of [handleUndo, handleRedo]) {
        expect(body).toContain('setWholeDayTransferSourceDate(null)')
        expect(body).toContain('setTeacherMenu(null)')
      }
      // commitWeeks と同じ安全側の解除（INV-03: 古い振替元での誤実行防止）であること
      const commitWeeks = sliceFunctionBody(boardSource, 'const commitWeeks = (', 'committedBoardChangeVersionRef.current += 1')
      expect(commitWeeks).toContain('setWholeDayTransferSourceDate(null)')
    })
  })
})

// ============================================================================
// 行: 退塾生徒の剥がし(stripWithdrawnStudentsFromBoardWeek / remergeBoardWeekWithManagedData)
//   × 手動編集(出欠記録・manualTeacher・席入替/同日移動・振替元 tombstone・テンプレ固定日前の週)
//   オーナー決定 2026-09-15(確認リスト v1.5.527 b-2): 生徒の退塾日は「その日から非在籍」。
//   テンプレ由来の通常授業だけを max(退塾日, 今日[JST]) 以降で外す。手動編集の結果は巻き戻さない・消さない。
//   各行は「剥がすべき退塾生徒のテンプレ授業が外れる」assert を必ず含む(剥がしを外すと落ちる)。
// ============================================================================
describe('INV-02 × 退塾生徒の剥がし(手動編集は消さない・テンプレ由来だけ外す)', () => {
  const TODAY = '2026-06-01'
  const withdrawn = [{ id: 'sW', withdrawDate: TODAY }, { id: 'sB', withdrawDate: '' }]
  const managedLesson = (id: string, slots: [StudentEntry | null, StudentEntry | null]) => ({ id, note: '管理データ反映', studentSlots: slots })
  const regularOf = (managedStudentId: string, dateKey = TODAY, extra: Partial<StudentEntry> = {}) =>
    createStudent({ id: `${managedStudentId}_${dateKey}_数`, managedStudentId, name: managedStudentId, ...extra })
  const regularIn = (cells: SlotCell[], managedStudentId: string) => {
    const found: Array<{ cellId: string; deskId: string; student: StudentEntry }> = []
    for (const cell of cells) {
      for (const desk of cell.desks) {
        for (const student of desk.lesson?.studentSlots ?? []) {
          if (student && student.managedStudentId === managedStudentId) found.push({ cellId: cell.id, deskId: desk.id, student })
        }
      }
    }
    return found
  }

  it('出欠記録のある机で片側に退塾生徒の通常授業: 通常授業だけ外れ、出欠記録と講師は残る(再マージ後も)', () => {
    const board = [createCell({
      id: `${TODAY}_1`,
      desks: [createDesk({
        id: 'd0',
        teacher: '講師A',
        lesson: managedLesson(`managed_rW_${TODAY}`, [regularOf('sW'), null]),
        statusSlots: [null, createAttendedStatus({ id: 'status-sB', studentId: 'sB', managedStudentId: 'sB', name: 'sB' })],
      })],
    })]
    const stripped = stripWithdrawnStudentsFromBoardWeek(board, withdrawn, TODAY)
    expect(regularIn(stripped, 'sW')).toEqual([])
    expect(stripped[0].desks[0].statusSlots?.[1]?.managedStudentId).toBe('sB')
    expect(stripped[0].desks[0].teacher).toBe('講師A')
    const [merged] = overlayBoardWeeksOnScheduleCells([silentManagedCell(stripped[0])], [stripped])
    expect(regularIn([merged], 'sW')).toEqual([])
    expect(merged.desks[0].statusSlots?.[1]?.managedStudentId).toBe('sB')
    expect(merged.desks[0].teacher).toBe('講師A')
  })

  it('manualTeacher の机が退塾で空になっても講師は残る(非 manual の机は講師も外れる=INV-01 今日以降のみ)', () => {
    const board = [createCell({
      id: `${TODAY}_1`,
      desks: [
        createDesk({ id: 'd0', teacher: '講師M', manualTeacher: true, teacherAssignmentSource: 'manual', lesson: managedLesson(`managed_rW_${TODAY}`, [regularOf('sW'), null]) }),
        createDesk({ id: 'd1', teacher: '講師T', teacherAssignmentTeacherId: 'tT', lesson: managedLesson(`managed_rW2_${TODAY}`, [regularOf('sW', TODAY, { id: 'sW_2', subject: '英' }), null]) }),
      ],
    })]
    const stripped = stripWithdrawnStudentsFromBoardWeek(board, withdrawn, TODAY)
    expect(regularIn(stripped, 'sW')).toEqual([])
    expect(stripped[0].desks[0]).toMatchObject({ teacher: '講師M', manualTeacher: true, teacherAssignmentSource: 'manual' })
    expect(stripped[0].desks[1].teacher).toBe('')
    const [merged] = overlayBoardWeeksOnScheduleCells([silentManagedCell(stripped[0])], [stripped])
    expect(merged.desks[0]).toMatchObject({ teacher: '講師M', manualTeacher: true })
  })

  it('同じコマ内の席入替・同日移動の後: 手で動かした退塾生徒は消さず、動かしていないテンプレ授業だけ外す', () => {
    const cell1 = createCell({
      id: `${TODAY}_1`,
      desks: [
        createDesk({ id: 'd0', teacher: '講師A', lesson: managedLesson(`managed_rW_${TODAY}`, [regularOf('sW'), null]) }),
        createDesk({ id: 'd1', teacher: '講師B', lesson: managedLesson(`managed_rB_${TODAY}`, [regularOf('sB'), null]) }),
        createDesk({ id: 'd2' }),
      ],
    })
    // 2 限: 退塾生徒の別科目のテンプレ授業(動かしていない＝剥がす対象)。
    const cell2 = createCell({
      id: `${TODAY}_2`, slotNumber: 2, slotLabel: '2限',
      desks: [createDesk({ id: 'e0', teacher: '講師C', lesson: managedLesson(`managed_rW3_${TODAY}`, [regularOf('sW', TODAY, { id: 'sW_eng', subject: '英' }), null]) }), createDesk({ id: 'e1' })],
    })
    for (const [label, deskIndex] of [['席入替', 1], ['同コマ空き机へ移動', 2]] as const) {
      const moved = computeStudentMove({
        weeks: [[cell1, cell2]], weekIndex: 0, cells: [cell1, cell2],
        movingStudentId: `sW_${TODAY}_数`, cellId: `${TODAY}_1`, deskIndex, studentIndex: 0, ...moveDefaults,
      })
      if (moved.status !== 'moved') throw new Error(`${label}: expected moved, got ${moved.status}`)
      const stripped = stripWithdrawnStudentsFromBoardWeek(moved.nextWeeks[0], withdrawn, TODAY)
      const remaining = regularIn(stripped, 'sW')
      // 手で動かした数学(sameDayMoveSourceDate 付き)は残り、動かしていない 2 限の英語テンプレ授業は外れる。
      expect(remaining.map((entry) => entry.student.subject), label).toEqual(['数'])
      expect(remaining[0].student.sameDayMoveSourceDate, label).toBe(TODAY)
      // 在籍生徒 B は入替/移動の結果どおり残る。
      expect(regularIn(stripped, 'sB'), label).toHaveLength(1)
    }
    // 同日の別コマ(3 限の空き机)へ移動した後も同じ。
    const cell3 = createCell({ id: `${TODAY}_3`, slotNumber: 3, slotLabel: '3限', desks: [createDesk({ id: 'f0' }), createDesk({ id: 'f1' })] })
    const movedOtherSlot = computeStudentMove({
      weeks: [[cell1, cell2, cell3]], weekIndex: 0, cells: [cell1, cell2, cell3],
      movingStudentId: `sW_${TODAY}_数`, cellId: `${TODAY}_3`, deskIndex: 0, studentIndex: 0, ...moveDefaults,
    })
    if (movedOtherSlot.status !== 'moved') throw new Error(`expected moved, got ${movedOtherSlot.status}`)
    const strippedOther = stripWithdrawnStudentsFromBoardWeek(movedOtherSlot.nextWeeks[0], withdrawn, TODAY)
    expect(regularIn(strippedOther, 'sW').map((entry) => `${entry.cellId}:${entry.student.subject}`)).toEqual([`${TODAY}_3:数`])
  })

  it('別の日から移動してきた生徒(prepareStudentForMove で makeup 扱い)は、退塾日以降の日付にあっても外さない', () => {
    // 退塾日=TODAY(6/1)。5/30 のテンプレ授業を手で 6/3 の在籍生徒 B の机へ移動する(＝振替扱い)。
    const sourceDate = '2026-05-30'
    const targetDate = '2026-06-03'
    const sourceCell = createCell({
      id: `${sourceDate}_1`, dateKey: sourceDate, dayLabel: '土', dateLabel: '5/30',
      desks: [createDesk({ id: 's0', teacher: '講師A', lesson: managedLesson(`managed_rW_${sourceDate}`, [regularOf('sW', sourceDate), null]) })],
    })
    // 6/2: 動かしていない退塾生徒のテンプレ授業(剥がす対象＝剥がしが効いていることの確認)。
    const untouchedCell = createCell({
      id: '2026-06-02_1', dateKey: '2026-06-02', dayLabel: '火', dateLabel: '6/2',
      desks: [createDesk({ id: 'u0', teacher: '講師C', lesson: managedLesson('managed_rW_2026-06-02', [regularOf('sW', '2026-06-02', { id: 'sW_2026-06-02_英', subject: '英' }), null]) })],
    })
    const targetCell = createCell({
      id: `${targetDate}_1`, dateKey: targetDate, dayLabel: '水', dateLabel: '6/3',
      desks: [createDesk({ id: 't0', teacher: '講師B', lesson: managedLesson(`managed_rB_${targetDate}`, [regularOf('sB', targetDate), null]) })],
    })
    const cells = [sourceCell, untouchedCell, targetCell]
    const moved = computeStudentMove({
      weeks: [cells], weekIndex: 0, cells,
      movingStudentId: `sW_${sourceDate}_数`, cellId: `${targetDate}_1`, deskIndex: 0, studentIndex: 1, ...moveDefaults,
    })
    if (moved.status !== 'moved') throw new Error(`expected moved, got ${moved.status}`)
    const before = regularIn(moved.nextWeeks[0], 'sW').find((entry) => entry.cellId === `${targetDate}_1`)
    // 前提: 移動先では makeup(振替元=5/30)として置かれている。
    expect(before?.student).toMatchObject({ lessonType: 'makeup', makeupSourceDate: sourceDate })

    const stripped = stripWithdrawnStudentsFromBoardWeek(moved.nextWeeks[0], withdrawn, TODAY)
    const remaining = regularIn(stripped, 'sW')
    // 移動してきた 6/3 の振替は残り、動かしていない 6/2 のテンプレ授業は外れる。
    expect(remaining.map((entry) => `${entry.cellId}:${entry.student.lessonType}`)).toEqual([`${targetDate}_1:makeup`])
    expect(regularIn(stripped, 'sB').map((entry) => entry.cellId)).toEqual([`${targetDate}_1`])
  })

  it('振替元 tombstone(suppressedRegularLessonOccurrences)がある日: 休の記録と抑止キーは残し、テンプレ授業は外し、再マージで湧かない', () => {
    const suppressedKey = `sW__数__${TODAY}__1`
    const board = [
      createCell({
        id: `${TODAY}_1`,
        desks: [createDesk({ id: 'd0', teacher: '講師A', statusSlots: [createAttendedStatus({ id: 'status-sW', studentId: 'sW', managedStudentId: 'sW', name: 'sW', status: 'absent' }), null] })],
      }),
      createCell({
        id: `${TODAY}_2`, slotNumber: 2, slotLabel: '2限',
        desks: [createDesk({ id: 'e0', teacher: '講師C', lesson: managedLesson(`managed_rW3_${TODAY}`, [regularOf('sW', TODAY, { id: 'sW_eng', subject: '英' }), null]) })],
      }),
    ]
    const stripped = stripWithdrawnStudentsFromBoardWeek(board, withdrawn, TODAY)
    expect(regularIn(stripped, 'sW')).toEqual([])
    expect(stripped[0].desks[0].statusSlots?.[0]).toMatchObject({ managedStudentId: 'sW', status: 'absent' })
    expect(stripped[0].desks[0].teacher).toBe('講師A')
    const merged = overlayBoardWeeksOnScheduleCells(stripped.map(silentManagedCell), [stripped], [suppressedKey])
    expect(regularIn(merged, 'sW')).toEqual([])
    expect(merged[0].desks[0].statusSlots?.[0]).toMatchObject({ managedStudentId: 'sW', status: 'absent' })
  })

  it('テンプレ固定日より前の週: 今日以降だけ外れ、昨日以前は残る(テンプレ再マージはしない=INV-10)', () => {
    const frozen: ClassroomSettings = { ...classroomSettings, templateFreezeBeforeDate: '2026-10-01' }
    // 月(6/1)〜土(6/6)。今日=6/3(水)、退塾日=6/2(火)。
    const days = ['2026-06-01', '2026-06-02', '2026-06-03', '2026-06-04', '2026-06-05', '2026-06-06']
    const week = days.map((dateKey) => createCell({
      id: `${dateKey}_1`, dateKey,
      desks: [createDesk({ id: `${dateKey}-d0`, teacher: '講師A', lesson: managedLesson(`managed_rW_${dateKey}`, [regularOf('sW', dateKey), null]) })],
    }))
    const result = remergeBoardWeekWithManagedData(week, {
      classroomSettings: frozen,
      teachers: [],
      students: [{ id: 'sW', name: 'sW', displayName: 'sW', email: '', entryDate: '2024-04-01', withdrawDate: '2026-06-02', birthDate: '2012-05-01' }],
      regularLessons: [],
      suppressedRegularLessonOccurrences: [],
      todayKey: '2026-06-03',
    })
    expect(regularIn(result, 'sW').map((entry) => entry.student.id.split('_')[1])).toEqual(['2026-06-01', '2026-06-02'])
    // 昨日以前のセルは同じ参照(触っていない)。
    expect(result[0]).toBe(week[0])
    expect(result[1]).toBe(week[1])
  })
})

// ============================================================================
// 行: 退塾スイープ(computeStudentWithdrawSweep) × 手動編集
//   オーナー確定 2026-09-20(確認リスト b-2 要改善): 「退塾」ボタンは名簿の退塾日を記録するだけでなく、
//   **その生徒の今日以降の盤面の痕跡**(手置きの講習・振替・増コマ・体験・手動追加・移動の席と出欠記録)も消す。
//   2026-09-20 夜 改定: 退塾ボタンだけでなく**日付入力で退塾日を入れた場合・未来の退塾日がその日を過ぎた場合**も
//   同じ消去が黙って走る。命令(キュー)ではなく盤面側の検出(collectStudentWithdrawSweepTargets)で起こす。
//   ここで固定するのは「消してよいものだけ消す」側 ＝ 他の生徒の手動編集・講師・メモ・**昨日以前**は不変で、
//   再マージを何回通しても結果が変わらないこと(INV-02/INV-03)。在庫側は INV-06 マトリクスが固定する。
// ============================================================================
describe('INV-02 × 退塾スイープ(今日以降だけ消す・他の手動編集と昨日以前は不変)', () => {
  const TODAY = '2026-06-03'
  const YESTERDAY = '2026-06-02'
  const roster: StudentRow[] = [
    { id: 'sW', name: 'sW', displayName: 'sW', email: '', entryDate: '2024-04-01', withdrawDate: TODAY, birthDate: '2012-05-01' },
    { id: 'sB', name: 'sB', displayName: 'sB', email: '', entryDate: '2024-04-01', withdrawDate: '未定', birthDate: '2012-06-01' },
  ]
  const lessonOf = (id: string, slots: [StudentEntry | null, StudentEntry | null]) => ({ id, note: '', studentSlots: slots })
  const entryOf = (managedStudentId: string, overrides: Partial<StudentEntry> = {}) => createStudent({
    id: `${managedStudentId}_seat`, managedStudentId, name: managedStudentId, ...overrides,
  })
  const statusOf = (managedStudentId: string, overrides: Partial<StudentStatusEntry> = {}) => createAttendedStatus({
    id: `status_${managedStudentId}`, studentId: managedStudentId, managedStudentId, name: managedStudentId, ...overrides,
  })
  const tracesOf = (cells: SlotCell[], managedStudentId: string) => {
    const found: string[] = []
    for (const cell of cells) {
      for (const desk of cell.desks) {
        for (const student of desk.lesson?.studentSlots ?? []) {
          if (student?.managedStudentId === managedStudentId) found.push(`${cell.dateKey}:seat:${student.lessonType}`)
        }
        for (const entry of desk.statusSlots ?? []) {
          if (entry?.managedStudentId === managedStudentId) found.push(`${cell.dateKey}:status:${entry.status}`)
        }
      }
    }
    return found
  }
  const sweepFor = (weeks: SlotCell[][]) => computeStudentWithdrawSweep({
    weeks,
    students: roster,
    studentId: 'sW',
    fromDateKey: TODAY,
    suppressedMakeupOrigins: {},
    resolveStockId: (student) => student.managedStudentId ?? student.id,
  })

  it('手置きの講習・振替と出欠記録は今日以降だけ消え、他の生徒の手動編集・manualTeacher・メモ・昨日以前は残る', () => {
    const yesterdayCell = createCell({
      id: `${YESTERDAY}_1`, dateKey: YESTERDAY, dateLabel: '6/2',
      desks: [createDesk({
        id: 'y0', teacher: '講師A',
        lesson: lessonOf('lesson_y', [entryOf('sW', { id: 'sW_y', lessonType: 'special', specialSessionId: 'sess-1' }), null]),
        statusSlots: [null, statusOf('sW', { id: 'status_y', dateKey: YESTERDAY, status: 'absent' })],
      })],
    })
    const todayCell = createCell({
      id: `${TODAY}_1`, dateKey: TODAY, dateLabel: '6/3',
      desks: [
        createDesk({
          id: 't0', teacher: '講師M', manualTeacher: true, teacherAssignmentSource: 'manual', memoSlots: ['連絡事項', null],
          lesson: lessonOf('lesson_t0', [entryOf('sW', { id: 'sW_t0', lessonType: 'makeup', makeupSourceDate: '2026-05-20' }), entryOf('sB', { id: 'sB_t0' })]),
          statusSlots: [null, statusOf('sB', { id: 'status_sB', dateKey: TODAY })],
        }),
        createDesk({ id: 't1', teacher: '講師C', statusSlots: [statusOf('sW', { id: 'status_sW_today', dateKey: TODAY, status: 'moved' }), null] }),
      ],
    })
    const weeks = [[yesterdayCell, todayCell]]
    const result = sweepFor(weeks)

    expect(result.changed).toBe(true)
    // 今日以降の痕跡だけが消え、昨日のセルは**同じ参照**で残る。
    expect(tracesOf(result.nextWeeks[0], 'sW')).toEqual([`${YESTERDAY}:seat:special`, `${YESTERDAY}:status:absent`])
    expect(result.nextWeeks[0][0]).toBe(yesterdayCell)
    // 他の生徒の席・出欠記録・手動講師・メモは不変(INV-02/INV-01)。
    const sweptToday = result.nextWeeks[0][1]
    expect(tracesOf([sweptToday], 'sB')).toEqual([`${TODAY}:seat:regular`, `${TODAY}:status:attended`])
    expect(sweptToday.desks[0]).toMatchObject({ teacher: '講師M', manualTeacher: true, teacherAssignmentSource: 'manual' })
    expect(sweptToday.desks[0].memoSlots).toEqual(['連絡事項', null])
    expect(sweptToday.desks[1].teacher).toBe('講師C')
  })

  it('スイープ後にテンプレ再マージを 2 回通しても痕跡は湧かず、昨日以前の記録も消えない(INV-03)', () => {
    const yesterdayCell = createCell({
      id: `${YESTERDAY}_1`, dateKey: YESTERDAY, dateLabel: '6/2',
      desks: [createDesk({ id: 'y0', teacher: '講師A', statusSlots: [statusOf('sW', { id: 'status_y', dateKey: YESTERDAY, status: 'absent' }), null] })],
    })
    const todayCell = createCell({
      id: `${TODAY}_1`, dateKey: TODAY, dateLabel: '6/3',
      desks: [createDesk({
        id: 't0', teacher: '講師A',
        lesson: lessonOf('lesson_t0', [entryOf('sW', { id: 'sW_t0', lessonType: 'extra' }), null]),
        statusSlots: [null, statusOf('sW', { id: 'status_sW_today', dateKey: TODAY })],
      })],
    })
    const swept = sweepFor([[yesterdayCell, todayCell]]).nextWeeks[0]
    let merged = swept
    for (let pass = 0; pass < 2; pass += 1) {
      merged = overlayBoardWeeksOnScheduleCells(merged.map(silentManagedCell), [merged])
      expect(tracesOf(merged, 'sW')).toEqual([`${YESTERDAY}:status:absent`])
    }
    // 退塾生徒の剥がし(再マージの先頭で走る派生処理)を続けて通しても同じ。
    expect(tracesOf(stripWithdrawnStudentsFromBoardWeek(merged, roster, TODAY), 'sW')).toEqual([`${YESTERDAY}:status:absent`])
  })

  // 行(2026-09-20 夜・オーナー確定): 検出方式。**日付入力での退塾日**も退塾ボタンと同じ扱いで、盤面を開いた時点で
  // 黙って掃除する。逆に「掃除するものが無いのに盤面を書き換える」のは INV-02 違反(開いただけで未保存になり、
  // 室長の未保存編集が自動保存に巻き込まれる/「最新データ」の表示が嘘になる)ので、対象 0 を厳格に固定する。
  it('★日付入力で退塾日を入れた生徒も検出して掃除する(退塾ボタンと同じ扱い・命令は要らない)', () => {
    const todayCell = createCell({
      id: `${TODAY}_1`, dateKey: TODAY, dateLabel: '6/3',
      desks: [createDesk({
        id: 't0', teacher: '講師A',
        lesson: lessonOf('lesson_t0', [entryOf('sW', { id: 'sW_t0', lessonType: 'special', specialSessionId: 'sess-1' }), entryOf('sB', { id: 'sB_t0' })]),
      })],
    })
    // 退塾日は roster 上に入っているだけ(＝日付入力で入れた状態)。ボタン経由の命令は一切無い。
    const targets = collectStudentWithdrawSweepTargets({ weeks: [[todayCell]], students: roster, todayKey: TODAY })
    expect(targets).toEqual([{ studentId: 'sW', displayName: 'sW', fromDateKey: TODAY }])
    const swept = sweepFor([[todayCell]])
    expect(tracesOf(swept.nextWeeks[0], 'sW')).toEqual([])
    expect(tracesOf(swept.nextWeeks[0], 'sB')).toEqual([`${TODAY}:seat:regular`])
  })

  it('★INV-02: 掃除するものが無ければ何も返さない(盤面を開いただけで未保存にしない)', () => {
    // 昨日以前にしか痕跡が無い / 在籍中の生徒だけ / 未来の退塾日 のいずれも対象 0。
    const yesterdayOnly = createCell({
      id: `${YESTERDAY}_1`, dateKey: YESTERDAY, dateLabel: '6/2',
      desks: [createDesk({ id: 'y0', teacher: '講師A', lesson: lessonOf('lesson_y', [entryOf('sW', { id: 'sW_y' }), null]) })],
    })
    const stayingOnly = createCell({
      id: `${TODAY}_1`, dateKey: TODAY, dateLabel: '6/3',
      desks: [createDesk({ id: 't0', teacher: '講師A', lesson: lessonOf('lesson_t0', [entryOf('sB', { id: 'sB_t0' }), null]) })],
    })
    expect(collectStudentWithdrawSweepTargets({ weeks: [[yesterdayOnly, stayingOnly]], students: roster, todayKey: TODAY })).toEqual([])
    // 未来の退塾日はまだ在籍＝その日が来るまで触らない(痕跡は残したまま)。
    const futureRoster = roster.map((row) => (row.id === 'sW' ? { ...row, withdrawDate: '2026-07-01' } : row))
    const futureCell = createCell({
      id: '2026-07-02_2', dateKey: '2026-07-02', dateLabel: '7/2', slotNumber: 2,
      desks: [createDesk({ id: 't1', teacher: '講師A', lesson: lessonOf('lesson_t1', [entryOf('sW', { id: 'sW_t1' }), null]) })],
    })
    expect(collectStudentWithdrawSweepTargets({ weeks: [[futureCell]], students: futureRoster, todayKey: TODAY })).toEqual([])
    expect(collectStudentWithdrawSweepTargets({ weeks: [[futureCell]], students: futureRoster, todayKey: '2026-07-01' }))
      .toEqual([{ studentId: 'sW', displayName: 'sW', fromDateKey: '2026-07-01' }])
  })
})

// ============================================================================
// INV-02 × テンプレ差分反映の保留（2 行）の解決操作（Issue #72・第 1 段 (B)・spec-template-behavior Q26-6・条件 20）
//
// 採用ボタン（テンプレを採用／既存を採用）・下段の削除・下段の移動は、どれも純関数の結果を commitWeeks へ 1 回だけ渡す
// （版数 bump・userInitiated の publish・履歴 1 段＝ templatePendingBoard.wiring.test.ts で字面固定）。
// ここでは「戻す 1 回で操作前の盤面・保留マップ・台帳（希望回数を含む）へ完全に戻り、やり直しで再適用される」ことを、
// 操作前・操作後の状態から作った履歴エントリを applyHistoryEntry に通して固定する（commitWeeks が積むのと同じ形）。
// 純関数は入力（盤面・保留マップ・台帳）を書き換えない＝履歴に積んだ操作前の状態が操作で汚れない。
// ============================================================================
describe('INV-02 × 保留（2 行）の解決操作: 戻す 1 回で操作前へ、やり直しで再適用（条件 20・Q26-6）', () => {
  const DATE = '2026-06-01'
  const CELL = `${DATE}_1`
  const pendingKey = buildTemplatePendingDeskKey(CELL, 'q0')
  const baseLedgers: TemplatePendingResolutionLedgers = {
    manualLectureStockCounts: {},
    manualLectureStockOrigins: {},
    manualMakeupAdjustments: {},
    fallbackLectureStockStudents: {},
    fallbackMakeupStudents: {},
    suppressedMakeupOrigins: {},
    suppressedRegularLessonOccurrences: [],
    scheduleCountAdjustments: [],
  }
  const context = {
    managedStudentByAnyName: new Map<string, StudentRow>(),
    resolveDisplayName: (name: string) => name,
    resolveStockId: (student: StudentEntry) => student.managedStudentId ?? student.name,
    ledgerOriginDatesByKey: {} as Record<string, string[]>,
  }
  const historyContext = { classroomSettings, groupClassEntries: {}, isLectureStockOpen: false, isMakeupStockOpen: false, studentScheduleRange: null, teacherScheduleRange: null }

  // 机 q0 = 上段 C（テンプレ）＋下段 A（在庫由来の振替）・メモ。机 q1 は空。
  function fixture() {
    const weeks: SlotCell[][] = [[createCell({
      id: CELL,
      dateKey: DATE,
      desks: [
        createDesk({ id: 'q0', teacher: '講師B', lesson: { id: 'managed_r0', studentSlots: [createStudent({ id: 'c-upper', name: '生徒C', managedStudentId: 'sC' }), null] } }),
        createDesk({ id: 'q1', teacher: '講師A' }),
      ],
    })]]
    const pending: TemplatePendingDeskMap = {
      [pendingKey]: {
        lower: {
          lesson: { id: 'lower', studentSlots: [createStudent({ id: 'a-lower', name: '生徒A', managedStudentId: 'sA', lessonType: 'makeup', makeupSourceDate: '2026-05-25' }), null] },
          memoSlots: [null, '連絡'],
        },
        effectiveStartDate: DATE,
        createdAt: '2026-05-30T00:00:00.000Z',
      },
    }
    return { weeks, pending }
  }

  function entryOf(weeks: SlotCell[][], pending: TemplatePendingDeskMap, ledgers: TemplatePendingResolutionLedgers): HistoryEntry {
    return {
      weeks,
      weekIndex: 0,
      selectedCellId: CELL,
      selectedDeskIndex: 0,
      holidayDates: [],
      forceOpenDates: [],
      suppressedRegularLessonOccurrences: ledgers.suppressedRegularLessonOccurrences,
      scheduleCountAdjustments: ledgers.scheduleCountAdjustments,
      manualMakeupAdjustments: ledgers.manualMakeupAdjustments,
      suppressedMakeupOrigins: ledgers.suppressedMakeupOrigins,
      fallbackMakeupStudents: ledgers.fallbackMakeupStudents,
      manualLectureStockCounts: ledgers.manualLectureStockCounts,
      manualLectureStockOrigins: ledgers.manualLectureStockOrigins,
      fallbackLectureStockStudents: ledgers.fallbackLectureStockStudents,
      templatePendingDesks: pending,
    }
  }

  type Operation = { label: string; run: (weeks: SlotCell[][], pending: TemplatePendingDeskMap) => { nextWeeks: SlotCell[][]; nextTemplatePendingDesks: TemplatePendingDeskMap; ledgers: TemplatePendingResolutionLedgers } }
  const resolveOrThrow = (mode: 'adopt-template' | 'adopt-existing' | 'delete-lower-student', weeks: SlotCell[][], pending: TemplatePendingDeskMap) => {
    const r = computePendingDeskResolution({ mode, weeks, cellId: CELL, deskId: 'q0', lowerIndex: 0, templatePendingDesks: pending, ledgers: baseLedgers, ...context })
    if (r.status !== 'applied') throw new Error(r.message)
    return r
  }
  const operations: Operation[] = [
    { label: 'テンプレを採用', run: (weeks, pending) => resolveOrThrow('adopt-template', weeks, pending) },
    { label: '既存を採用（希望回数 −1 を含む）', run: (weeks, pending) => resolveOrThrow('adopt-existing', weeks, pending) },
    { label: '下段の削除', run: (weeks, pending) => resolveOrThrow('delete-lower-student', weeks, pending) },
    {
      label: '下段の移動',
      run: (weeks, pending) => {
        const r = computePendingLowerStudentMove({
          weeks, weekIndex: 0, cells: weeks[0], templatePendingDesks: pending,
          source: { cellId: CELL, deskId: 'q0', lowerIndex: 0 }, cellId: CELL, deskIndex: 1, studentIndex: 0,
          suppressedRegularLessonOccurrences: [], managedStudentByAnyName: new Map(), resolveBoardStudentDisplayName: (n: string) => n,
        })
        if (r.status !== 'moved') throw new Error(r.message)
        return { nextWeeks: r.nextWeeks, nextTemplatePendingDesks: r.nextTemplatePendingDesks, ledgers: baseLedgers }
      },
    },
  ]

  for (const operation of operations) {
    it(`${operation.label}: 入力を書き換えず、戻すで操作前（保留マップ・台帳ごと）へ、やり直しで操作後へ publish される`, () => {
      const { weeks, pending } = fixture()
      const before = JSON.stringify({ weeks, pending, baseLedgers })
      const result = operation.run(weeks, pending)
      expect(JSON.stringify({ weeks, pending, baseLedgers })).toBe(before)
      // この操作で保留は解けている（机は 1 行）
      expect(result.nextTemplatePendingDesks[pendingKey]).toBeUndefined()

      const undo = applyHistoryEntry(entryOf(weeks, pending, baseLedgers), historyContext).publishPayload
      expect(undo.templatePendingDesks).toEqual(pending)
      expect(undo.weeks[0][0].desks[0].lesson?.studentSlots[0]?.managedStudentId).toBe('sC')
      expect(undo.scheduleCountAdjustments).toEqual([])
      expect(undo.suppressedRegularLessonOccurrences).toEqual([])

      const redo = applyHistoryEntry(entryOf(result.nextWeeks, result.nextTemplatePendingDesks, result.ledgers), historyContext).publishPayload
      expect('templatePendingDesks' in redo).toBe(false)
      // publish の週は教室の机数まで空机で埋まる（applyClassroomAvailability）ので、フィクスチャの机（q0・q1）だけ比べる。
      const seatsOf = (cellWeeks: SlotCell[][]) => cellWeeks[0][0].desks
        .filter((desk) => desk.id === 'q0' || desk.id === 'q1')
        .map((desk) => [desk.id, (desk.lesson?.studentSlots ?? []).map((student) => student?.managedStudentId ?? null), desk.memoSlots ?? null])
      expect(seatsOf(redo.weeks)).toEqual(seatsOf(result.nextWeeks))
      expect(redo.scheduleCountAdjustments).toEqual(result.ledgers.scheduleCountAdjustments)
    })
  }

  it('既存を採用の希望回数 −1 と抑止キーは、戻すで消え、やり直しで戻る（台帳ごと 1 段）', () => {
    const { weeks, pending } = fixture()
    const result = resolveOrThrow('adopt-existing', weeks, pending)
    expect(result.ledgers.scheduleCountAdjustments).toEqual([{ studentKey: 'sC', subject: '数', countKind: 'regular', dateKey: DATE, delta: -1 }])
    expect(result.ledgers.suppressedRegularLessonOccurrences).toHaveLength(1)
    const undo = applyHistoryEntry(entryOf(weeks, pending, baseLedgers), historyContext).publishPayload
    expect(undo.scheduleCountAdjustments).toEqual([])
    expect(undo.suppressedRegularLessonOccurrences).toEqual([])
    const redo = applyHistoryEntry(entryOf(result.nextWeeks, result.nextTemplatePendingDesks, result.ledgers), historyContext).publishPayload
    expect(redo.scheduleCountAdjustments).toEqual(result.ledgers.scheduleCountAdjustments)
    expect(redo.suppressedRegularLessonOccurrences).toEqual(result.ledgers.suppressedRegularLessonOccurrences)
    expect(redo.weeks[0][0].desks[0].lesson?.studentSlots[0]?.managedStudentId).toBe('sA')
  })
})

// ============================================================================
// INV-02 × 列「テンプレ差分反映」（Issue #72・機能フラグ templateDiffApply・regression-reviewer R-3）
//
// 保証（docs/spec-invariants.md INV-02「テンプレ差分反映での例外文言（改定）」）:
//   (1) 机の講師はテンプレ机の講師に揃う（テンプレ机に講師がいなければユーザーが置いた講師は残り、足場講師は外れる）。
//       QR 自動割振り講師は置き換えず、盤面で削除した講師（削除記録）は保存でも再マージでも戻らない。
//   (2) 生徒側に手入力の印の無い机だけ生徒がテンプレで置き換わる。講師の配置（手置き・QR）は印に数えない。講師系の印は削除記録だけ。
//   (3) 印のある机の生徒・出欠記録・メモは保存で消えない（机に残るか下段に残る。会計を持つ出欠記録は机に残す）。
// 行: 印を 1 種類ずつ × { テンプレ机に生徒なし（残す）/ テンプレ机に別の生徒（保留または即時合流）}・講師系の印・削除記録の机・休日のコマ・QR 講師。
// 各行で「保存 → 再マージ 2 回」を通し、保存の結果が再マージで書き換わらない（自動処理で巻き戻らない）ことも見る。
// 出典: templateDiffApply.test.ts の Q22（印）・条件 2〜8・21・22 を、保証の単位でここへ写した（経路テストは元ファイルにも残す）。
// ============================================================================
describe('INV-02 × テンプレ差分反映: 印のある机の中身は保存でも再マージでも消えない（列「テンプレ差分反映」）', () => {
  const WEEK_START = '2026-10-05'
  const WEEK_END = '2026-10-11'
  const DATE = '2026-10-07'
  const CELL = `${DATE}_5`
  const studentRows: StudentRow[] = [['sA', '青木'], ['sB', '馬場'], ['sC', '千葉'], ['sM', '三浦']].map(([id, name]) => ({
    id, name, displayName: name, email: `${id}@example.com`, entryDate: '2025-04-01', withdrawDate: '未定', birthDate: '2012-05-01',
  }))
  const teacherRows: TeacherRow[] = [['t1', '田中'], ['t2', '鈴木'], ['t3', '佐藤'], ['t4', '高橋']].map(([id, name]) => ({
    id, name, email: `${id}@example.com`, entryDate: '2025-04-01', withdrawDate: '未定', subjectCapabilities: [{ subject: '数', maxGrade: '高3' }],
  }))
  const row = (id: string, teacherId: string, student1Id = ''): RegularLessonRow => ({
    id, schoolYear: 2026, teacherId, student1Id, subject1: student1Id ? '数' : '', startDate: '', endDate: '', student2Id: '', subject2: '',
    student2StartDate: '', student2EndDate: '', nextStudent1Id: '', nextSubject1: '', nextStudent2Id: '', nextSubject2: '', dayOfWeek: 3, slotNumber: 5,
  })
  const diffSettings = (extra: Partial<ClassroomSettings> = {}) => ({ closedWeekdays: [], holidayDates: [], forceOpenDates: [], deskCount: 3, ...extra }) as ClassroomSettings
  // 旧テンプレ: 机0=田中(A)・机1=鈴木(B)・机2=佐藤(講師だけ)
  const OLD_ROWS = [row('r0', 't1', 'sA'), row('r1', 't2', 'sB'), row('r2', 't3')]
  // 新テンプレ（机0 にテンプレの生徒 C＝中身が違う）／（机0 は講師だけ＝テンプレ机に生徒なし）
  //   （同じコマに同じ講師を 2 机置かない＝再マージの講師重複の整理と混ざらない形にする）
  const ROWS_WITH_C = [row('r0', 't2', 'sC'), row('r1', 't1', 'sB'), row('r2', 't3')]
  const ROWS_TEACHER_ONLY = [row('r0', 't3'), row('r1', 't2', 'sB'), row('r2', 't1')]
  const entry = (studentId: string, overrides: Partial<StudentEntry> = {}): StudentEntry => {
    const source = studentRows.find((item) => item.id === studentId)!
    return createStudent({ id: `${studentId}_board_${overrides.lessonType ?? 'regular'}`, name: source.name, managedStudentId: studentId, grade: '中2', ...overrides })
  }
  const record = (studentId: string, statusKind: StudentStatusEntry['status']): StudentStatusEntry => {
    const source = studentRows.find((item) => item.id === studentId)!
    return createAttendedStatus({ id: `status_${studentId}_${statusKind}`, studentId, name: source.name, managedStudentId: studentId, dateKey: DATE, slotNumber: 5, status: statusKind })
  }

  function board(update: (desk: DeskCell) => DeskCell, classroom = diffSettings(), deskIndex = 0) {
    const week = buildManagedScheduleCellsForRange({
      range: { startDate: WEEK_START, endDate: WEEK_END, periodValue: '', personId: '' },
      fallbackStartDate: WEEK_START,
      fallbackEndDate: WEEK_END,
      classroomSettings: classroom,
      teachers: teacherRows,
      students: studentRows,
      regularLessons: OLD_ROWS,
      boardWeeks: [],
    })
    return week.map((cell) => (cell.id !== CELL ? cell : { ...cell, desks: cell.desks.map((desk, index) => (index === deskIndex ? update(desk) : desk)) }))
  }

  // 保存本体（computeTemplateDiffApplyForBoard）→ 保存直後の再マージ 2 回（教室設定・通常授業の変更 effect と同じ合成関数）。
  // 休日のコマは、再マージが机の講師の手置き印を「未設定」で持つ（差分反映は false）ので、中身（講師・生徒・記録・メモ）で比べる。
  const contentOf = (cell: SlotCell) => cell.desks.map((desk) => ({
    id: desk.id, teacher: desk.teacher, manualTeacher: Boolean(desk.manualTeacher), source: desk.teacherAssignmentSource ?? null,
    students: (desk.lesson?.studentSlots ?? []).map((student) => (student ? `${student.managedStudentId}:${student.lessonType}` : null)),
    records: (desk.statusSlots ?? []).map((item) => (item ? `${item.managedStudentId}:${item.status}` : null)),
    memos: desk.memoSlots ?? null,
  }))
  function saveAndRemerge(week: SlotCell[], rows: RegularLessonRow[], options: { suppressed?: string[]; classroom?: ClassroomSettings; compare?: 'strict' | 'content'; previousRows?: RegularLessonRow[]; previousHistory?: RegularLessonTemplate[] } = {}) {
    const classroom = options.classroom ?? diffSettings({ templateFreezeBeforeDate: DATE })
    const saved = computeTemplateDiffApplyForBoard({ scheduleCountAdjustments: [],
      weeks: [week], classroomSettings: classroom, teachers: teacherRows, students: studentRows, regularLessons: rows,
      effectiveStartDate: DATE, suppressedRegularLessonOccurrences: options.suppressed ?? [], templatePendingDesks: {}, createdAt: '2026-09-29T10:00:00.000Z', manualMakeupAdjustments: {},
      ...(options.previousRows ? { previousRegularLessons: options.previousRows } : {}),
      // 保存前の教室設定のテンプレ履歴（盤面の保存は保存**前**の履歴を渡す・buildTemplateDiffSavePlan）。
      ...(options.previousHistory ? { previousRegularLessonTemplateHistory: options.previousHistory } : {}),
    })
    // 保存（handleSaveRegularLessonTemplateByDiff）と同じ抑止: 保存前の抑止から Q36 で外した分を除き、Q21-11 / Q35 で足した分を加える。
    const removed = new Set(saved.removedSuppressedRegularLessonOccurrences)
    const suppressed = [...(options.suppressed ?? []).filter((key) => !removed.has(key)), ...saved.addedSuppressedRegularLessonOccurrences]
    // 機能フラグ templateDiffApply の教室の再マージ（第 2 版の規則〔§2-2〜§2-4〕を保存結果の保留マップ込みで当てる）。
    const remerge = (weeks: SlotCell[][]) => remergeBoardWeeksWithManagedData(weeks, {
      classroomSettings: classroom, teachers: teacherRows, students: studentRows, regularLessons: rows, suppressedRegularLessonOccurrences: suppressed, todayKey: '2026-09-29',
      templateOriginRules: { pendingDesks: saved.nextPendingDesks },
    })
    const once = remerge(saved.nextWeeks)
    const twice = remerge(once)
    const cellOf = (weeks: SlotCell[][]) => weeks.flat().find((cell) => cell.id === CELL)!
    // 再マージで巻き戻らない＝保存の結果が不動点
    if (options.compare === 'content') {
      expect(contentOf(cellOf(once))).toEqual(contentOf(cellOf(saved.nextWeeks)))
      expect(contentOf(cellOf(twice))).toEqual(contentOf(cellOf(saved.nextWeeks)))
    } else {
      expect(cellOf(once)).toEqual(cellOf(saved.nextWeeks))
      expect(cellOf(twice)).toEqual(cellOf(saved.nextWeeks))
    }
    const desk0 = cellOf(saved.nextWeeks).desks[0]
    return { saved, desk0, lower: saved.nextPendingDesks[buildTemplatePendingDeskKey(CELL, desk0.id)]?.lower }
  }
  const liveIds = (lesson: DeskCell['lesson'] | undefined) => (lesson?.studentSlots ?? []).filter(Boolean).map((student) => student!.managedStudentId)
  const statusKinds = (slots: DeskCell['statusSlots'] | undefined) => (slots ?? []).filter(Boolean).map((item) => item!.status)
  const memos = (slots: DeskCell['memoSlots'] | undefined) => (slots ?? []).filter((memo) => typeof memo === 'string' && memo.trim() !== '')

  // 生徒単位の印（1 種類ずつ・生徒 M を机 0 に置く。旧テンプレの A は外した形）
  const studentMarks: Array<[string, Partial<StudentEntry>]> = [
    ['種別 振替（makeup）', { lessonType: 'makeup', makeupSourceDate: '2026-09-30' }],
    ['種別 講習（special）', { lessonType: 'special', specialSessionId: 'ss1', specialStockSource: 'session' }],
    ['種別 体験（trial）', { lessonType: 'trial' }],
    ['種別 増コマ（extra）', { lessonType: 'extra' }],
    ['手動追加（manualAdded）', { manualAdded: true }],
    // 同日移動（sameDayMoveSourceDate）は 2026-10-03（オーナー指示・Q36）で「テンプレに合わせる写し」になったので、この表から外して
    // 下の describe（INV-02 × 同日移動の写し）で新しい保証を固定する。別日移動（元の日付でない makeupSourceDate）は印のまま。
    ['別日移動（makeupSourceDate）', { makeupSourceDate: '2026-09-30' }],
  ]

  describe.each(studentMarks)('生徒の印 %s', (_label, overrides) => {
    const markedDesk = (desk: DeskCell): DeskCell => ({ ...desk, lesson: { id: `${desk.id}_hand`, studentSlots: [entry('sM', overrides), null] } })

    it('テンプレ机に生徒なし → 1 行で残る（講師はテンプレの講師）', () => {
      const { saved, desk0, lower } = saveAndRemerge(board(markedDesk), ROWS_TEACHER_ONLY)
      expect(liveIds(desk0.lesson)).toEqual(['sM'])
      expect(desk0.teacher).toBe('佐藤')
      expect(lower).toBeUndefined()
      expect(saved.summary.kept).toBeGreaterThanOrEqual(1)
    })

    it('テンプレ机に別の生徒 → 保留の下段に残る（上段はテンプレの生徒）', () => {
      const { desk0, lower } = saveAndRemerge(board(markedDesk), ROWS_WITH_C)
      expect(liveIds(desk0.lesson)).toEqual(['sC'])
      expect(liveIds(lower?.lesson)).toEqual(['sM'])
    })
  })

  // 席ごと（オーナー指示 2026-09-30・確認リスト v1.5.572 その他欄「生徒 1 と生徒 2 の重複は別々で処理して」）:
  // 旧テンプレの A（印なし）が生徒 1、印のある M が生徒 2 の机。テンプレの生徒 2 の席が空なら M は 1 行のまま残り（保留にしない）、
  // 生徒 1 は印が無いのでテンプレで置き換わる／同じ A なら採用。再マージ 2 回でも変わらない（saveAndRemerge が不動点を見る）。
  // 例外: テンプレの授業に同居させると再マージで落ちる印（別日移動の通常授業＝元の日付でない makeupSourceDate）は下段へ入れる。
  // 第 2 版（spec-template-conflict-v2 §1-1 #7）: 別日移動の先も出自＝手入力。再マージ（フラグ ON）は手入力の通常授業をテンプレの授業に同居させても落とさないので、例外は無くなった。
  const DROPPED_BY_REMERGE_IN_MANAGED_LESSON = new Set<string>()
  const ROWS_SAME_A_NEW_TEACHER = [row('r0', 't2', 'sA'), row('r1', 't1', 'sB'), row('r2', 't3')]
  describe.each(studentMarks)('席ごと: 生徒の印 %s を生徒 2 の席に（生徒 1 は旧テンプレの A）', (label, overrides) => {
    const markedSeat2 = (desk: DeskCell): DeskCell => ({ ...desk, lesson: { ...desk.lesson!, studentSlots: [desk.lesson!.studentSlots[0], entry('sM', overrides)] } })
    it.each([
      ['テンプレの生徒 1 が別の生徒 C（生徒 2 は空）', ROWS_WITH_C, 'sC'],
      ['テンプレの生徒 1 が同じ A（講師だけ交代・生徒 2 は空）', ROWS_SAME_A_NEW_TEACHER, 'sA'],
    ] as const)('%s → 生徒 2 の M は 1 行のまま残る（保留にしない）', (_case, rows, seat1) => {
      const { saved, desk0, lower } = saveAndRemerge(board(markedSeat2), rows)
      expect(desk0.teacher).toBe('鈴木')
      if (DROPPED_BY_REMERGE_IN_MANAGED_LESSON.has(label)) {
        expect(liveIds(desk0.lesson)).toEqual([seat1])
        expect(liveIds(lower?.lesson)).toEqual(['sM'])
        return
      }
      expect(desk0.lesson?.studentSlots.map((student) => student?.managedStudentId ?? null)).toEqual([seat1, 'sM'])
      expect(lower).toBeUndefined()
      expect(saved.summary.pending).toBe(0)
      expect(saved.summary.seatMerged).toBe(1)
    })

    it('テンプレが生徒 1・生徒 2 の両方を埋める → 生徒 2 の席だけ保留（下段は M だけ・生徒 1 の A は下段に入れない）', () => {
      const bothSeats = [{ ...row('r0', 't2', 'sA'), student2Id: 'sC', subject2: '数' }, row('r1', 't1', 'sB'), row('r2', 't3')]
      const { desk0, lower } = saveAndRemerge(board(markedSeat2), bothSeats)
      expect(liveIds(desk0.lesson)).toEqual(['sA', 'sC'])
      expect(lower?.lesson?.studentSlots.map((student) => student?.managedStudentId ?? null)).toEqual([null, 'sM'])
    })
  })

  // 同席不可（spec-template-conflict-v2 §11・D4/D3）: テンプレで印を付けた生徒の隣に居る手入力は、保存でも再マージでも消えない・動かない。
  // 盤面の「この日だけ同席可」（手入力）は保存の反映で残る（saveAndRemerge が再マージ 2 回の不動点も見る）。
  describe('同席不可（§11）: 印のある生徒の机の手入力と「この日だけ同席可」', () => {
    const markedRows = (rows: RegularLessonRow[]) => rows.map((item, index) => (index === 0 ? { ...item, noCompanion: true as const } : item))
    it.each(studentMarks)('印のある生徒の隣の席に %s → 1 行のまま残る（閉じた席でも消さない・動かさない）', (_label, overrides) => {
      const neighbor = (desk: DeskCell): DeskCell => ({ ...desk, lesson: { ...desk.lesson!, studentSlots: [desk.lesson!.studentSlots[0], entry('sM', overrides)] } })
      const { desk0, lower } = saveAndRemerge(board(neighbor), markedRows(ROWS_WITH_C))
      expect(desk0.lesson?.studentSlots.map((student) => student?.managedStudentId ?? null)).toEqual(['sC', 'sM'])
      expect(desk0.lesson?.studentSlots[0]?.noCompanion).toBe(true)
      expect(lower).toBeUndefined()
    })

    it('「この日だけ同席可」にした生徒は、印を残したテンプレの保存で同席可のまま（印を外す保存で一緒に消える）', () => {
      const released = (desk: DeskCell): DeskCell => ({ ...desk, lesson: { ...desk.lesson!, studentSlots: [{ ...desk.lesson!.studentSlots[0]!, noCompanion: true, noCompanionReleased: true }, null] } })
      const kept = saveAndRemerge(board(released), markedRows(ROWS_SAME_A_NEW_TEACHER)).desk0.lesson?.studentSlots[0]
      expect(kept).toMatchObject({ managedStudentId: 'sA', noCompanion: true, noCompanionReleased: true })
      const cleared = saveAndRemerge(board(released), ROWS_SAME_A_NEW_TEACHER).desk0.lesson?.studentSlots[0]
      expect(cleared?.managedStudentId).toBe('sA')
      expect(cleared).not.toHaveProperty('noCompanionReleased')
    })
  })

  // INV-02 × 同日移動の写し（Q36・オーナー指示 2026-10-03「テンプレですでに入っていた生徒を一つ早い時限に移動して、反映したら移動元のコマにも
  // 移動先のコマにも両方表示された」「まだ通常同士なのに保留扱いになっています」）:
  // 旧テンプレの通常授業を同じ日の中で動かした写し（手動追加でない regular で sameDayMoveSourceDate／makeupSourceDate がその日）は手入力データではなく
  // 「その日のテンプレの授業そのもの」。テンプレがその日にその生徒×科目を持ち、写しの抑止で置かれていない間だけ写しが残る（手で動かした先が勝つ）。
  // 新テンプレが同じ日の別のコマに置く／テンプレに無い／写しの席を新テンプレの別の生徒が埋める → 写しを外し、写しの抑止キーも外してテンプレの位置へ。
  describe('同日移動の写し（Q36）: テンプレの決め手に従う。残るのは「テンプレが持ち・抑止で置かれず・席がぶつからない」ときだけ', () => {
    const KEY_M_SLOT5 = buildManagedOccurrenceKey(entry('sM'), DATE, 5)
    const copyOfM = () => entry('sM', { sameDayMoveSourceDate: DATE, sameDayMoveSourceLabel: '2026/10/7(水) 5限' })
    // 旧テンプレ: 机 0=田中(A)・机 1=鈴木(B)・机 2=佐藤(M)。M は机 2 から机 0 の生徒 2 の席へ机替え（写し・抑止キー M × 5 限）。
    const OLD_ROWS_WITH_M = [row('r0', 't1', 'sA'), row('r1', 't2', 'sB'), row('r2', 't3', 'sM')]
    const boardWithCopy = (classroom = diffSettings()) => {
      const week = buildManagedScheduleCellsForRange({
        range: { startDate: WEEK_START, endDate: WEEK_END, periodValue: '', personId: '' },
        fallbackStartDate: WEEK_START,
        fallbackEndDate: WEEK_END,
        classroomSettings: classroom,
        teachers: teacherRows,
        students: studentRows,
        regularLessons: OLD_ROWS_WITH_M,
        boardWeeks: [],
      })
      return week.map((cell) => (cell.id !== CELL ? cell : {
        ...cell,
        desks: cell.desks.map((desk, index) => {
          if (index === 0) return { ...desk, lesson: { ...desk.lesson!, studentSlots: [desk.lesson!.studentSlots[0], copyOfM()] as [StudentEntry | null, StudentEntry | null] } }
          if (index === 2) return { ...desk, lesson: undefined }
          return desk
        }),
      }))
    }
    const liveIdsAt = (weeks: SlotCell[][], deskIndex: number) => liveIds(weeks.flat().find((cell) => cell.id === CELL)!.desks[deskIndex].lesson)
    const liveOnDay = (weeks: SlotCell[][], id: string) => weeks.flat().filter((cell) => cell.dateKey === DATE).flatMap((cell) => cell.desks.flatMap((desk) => liveIds(desk.lesson))).filter((item) => item === id).length

    // 第 2 版（spec-template-conflict-v2 §1-1 #2・§8 INV-02 の読み替え）: 同じ日の中で動かしたテンプレの授業は出自＝テンプレ。席がぶつからなくても新テンプレの位置へ戻り、
    // 動かした先は空く（旧「テンプレが持ち・抑止で置かれず・席がぶつからないなら残る」は廃止＝写しという概念をなくす・§6 Q36）。
    it('戻る: テンプレが M をその日に持つ（机 2）なら、席がぶつからなくても写しを外して M は机 2 へ戻り、移動の抑止キーも外れる。M はその日に 1 か所', () => {
      const { saved, desk0, lower } = saveAndRemerge(boardWithCopy(), OLD_ROWS_WITH_M, { suppressed: [KEY_M_SLOT5] })
      expect(liveIds(desk0.lesson)).toEqual(['sA'])
      expect(liveIdsAt(saved.nextWeeks, 2)).toEqual(['sM'])
      expect(lower).toBeUndefined()
      expect(saved.summary.sameDayMoveCopiesReverted).toBe(1)
      expect(saved.removedSuppressedRegularLessonOccurrences).toEqual([KEY_M_SLOT5])
      expect(liveOnDay(saved.nextWeeks, 'sM')).toBe(1)
    })

    it('collided（通常同士なのに保留 → 保留にしない）: 新テンプレが机 0 の生徒 2 に C を入れる → 写しを外し抑止キーも外して M はテンプレの机 2 へ。保留なし・再マージ 2 回でも不動点', () => {
      const rows = [{ ...row('r0', 't1', 'sA'), student2Id: 'sC', subject2: '数' }, row('r1', 't2', 'sB'), row('r2', 't3', 'sM')]
      const { saved, desk0, lower } = saveAndRemerge(boardWithCopy(), rows, { suppressed: [KEY_M_SLOT5] })
      expect(liveIds(desk0.lesson)).toEqual(['sA', 'sC'])
      expect(liveIdsAt(saved.nextWeeks, 2)).toEqual(['sM'])
      expect(lower).toBeUndefined()
      expect(saved.summary.pending).toBe(0)
      expect(saved.summary.sameDayMoveCopiesReverted).toBe(1)
      expect(saved.removedSuppressedRegularLessonOccurrences).toEqual([KEY_M_SLOT5])
    })

    it('superseded（移動元にも移動先にも出る二重配置の原因）: 新テンプレが M を同じ日の 4 限へ移す → 5 限の写しを外し、M は 4 限だけ', () => {
      const rows = [row('r0', 't1', 'sA'), row('r1', 't2', 'sB'), { ...row('r2', 't3', 'sM'), slotNumber: 4 }]
      const { saved } = saveAndRemerge(boardWithCopy(), rows, { suppressed: [KEY_M_SLOT5] })
      expect(liveOnDay(saved.nextWeeks, 'sM')).toBe(1)
      expect(liveIdsAt(saved.nextWeeks, 0)).toEqual(['sA'])
      expect(saved.summary.sameDayMoveCopiesReverted).toBe(1)
      expect(saved.removedSuppressedRegularLessonOccurrences).toEqual([KEY_M_SLOT5])
    })

    it('stale（テンプレから外した授業の残骸）: 新テンプレにその曜日の M が無い → 写しも外れる（Q21-8 の同胞）', () => {
      const rows = [row('r0', 't1', 'sA'), row('r1', 't2', 'sB'), row('r2', 't3')]
      const { saved, desk0 } = saveAndRemerge(boardWithCopy(), rows, { suppressed: [KEY_M_SLOT5] })
      expect(liveIds(desk0.lesson)).toEqual(['sA'])
      expect(liveOnDay(saved.nextWeeks, 'sM')).toBe(0)
      expect(saved.summary.sameDayMoveCopiesReverted).toBe(1)
    })

    // 第 2 版（§2-2・決定 3: 旧 Q38 の自動採用は廃止）: 手動追加の通常授業は手入力＝同じコマのテンプレの同じ生徒に勝つ。テンプレの M は机 2 に置かない（予定数 −1）。
    it('手動追加の通常授業（手入力）は §2-2 で勝つ: 机 0 の M は残り、テンプレの M は机 2 に置かない（抑止キーは積まない・理由の行）', () => {
      // 〜v1.5.591: 手置きが勝ち（机 0 に残り・テンプレの M は Q21-11 で置かず・抑止キー 1）。v1.5.592（Q38・オーナー指示 2026-10-13）: 同じコマに同じ生徒×科目が
      // 配置済みなら机は問わずテンプレを自動採用（手動追加を外す・抑止キーは積まない）。科目が違う／振替・講習は従来どおり（templateDiffApply.test.ts Q38）。
      const week = boardWithCopy().map((cell) => (cell.id !== CELL ? cell : {
        ...cell,
        desks: cell.desks.map((desk, index) => (index === 0 ? { ...desk, lesson: { ...desk.lesson!, studentSlots: [desk.lesson!.studentSlots[0], entry('sM', { manualAdded: true })] as [StudentEntry | null, StudentEntry | null] } } : desk)),
      }))
      const { saved, desk0 } = saveAndRemerge(week, OLD_ROWS_WITH_M)
      expect(liveIds(desk0.lesson)).toEqual(['sA', 'sM'])
      expect(liveIdsAt(saved.nextWeeks, 2)).toEqual([])
      expect(saved.summary.sameDayMoveCopiesReverted).toBe(0)
      expect(saved.summary.skippedDuplicateStudents).toBe(1)
      expect(saved.summary.manualRegularAdoptedByCellTemplate).toBe(0)
      expect(saved.studentNotes.filter((note) => note.kind === 'manual-first').map((note) => note.studentName)).toEqual(['三浦'])
      expect(saved.addedSuppressedRegularLessonOccurrences).toEqual([])
    })

    // 2026-11-05（オーナー決定・決定記録 63）: A-12 を撤回して 10/3 版へ戻したが、残す例外 H-1（その日にその生徒×科目の出欠・休み・振無休の記録がある）は守る。
    // 記録が残る形は手入力の操作の結果なので、写しとしない（外さない・抑止キーも外さない）。確認の画面の「詳細」に名前つきで理由の行を出す。
    // 第 2 版（§6 Q36 の H-1 は廃止・§2-4）: 写しはテンプレの位置へ戻る。休みの記録は動かさず、記録のあるコマ（5 限）にはテンプレの M を置かない（記録が勝つ）。
    // 在庫から元の日付に置いた振替（makeupSourceDate がその日）は出自＝手入力なので写しとして外れない（旧 H-1 の守りたかった形は出自の印で守られる）。
    it('その日に M の休みの記録があっても、テンプレで M を 4 限へ移せば写しはテンプレの 4 限へ戻る。記録は 5 限の机に残る（理由の行 copy-kept-record は出ない）', () => {
      const week = boardWithCopy().map((cell) => (cell.id !== CELL ? cell : {
        ...cell,
        desks: cell.desks.map((desk, index) => (index === 2 ? { ...desk, statusSlots: [record('sM', 'absent'), null] as DeskCell['statusSlots'] } : desk)),
      }))
      const rows = [row('r0', 't1', 'sA'), row('r1', 't2', 'sB'), { ...row('r2', 't3', 'sM'), slotNumber: 4 }]
      const { saved, desk0 } = saveAndRemerge(week, rows, { suppressed: [KEY_M_SLOT5] })
      expect(liveIds(desk0.lesson)).toEqual(['sA'])
      expect(liveOnDay(saved.nextWeeks, 'sM')).toBe(1)
      expect(saved.summary.sameDayMoveCopiesReverted).toBe(1)
      expect(saved.summary.sameDayMoveCopiesKept).toBe(0)
      expect(saved.removedSuppressedRegularLessonOccurrences).toEqual([KEY_M_SLOT5])
      expect(saved.studentNotes.filter((note) => note.kind === 'copy-kept-record')).toHaveLength(0)
      expect(statusKinds(saved.nextWeeks.flat().find((cell) => cell.id === CELL)!.desks[2].statusSlots)).toEqual(['absent'])
    })
  })

  describe.each(['absent', 'absent-no-makeup', 'attended'] as const)('机の印 会計を持つ出欠記録 %s', (statusKind) => {
    const markedDesk = (desk: DeskCell): DeskCell => ({ ...desk, lesson: undefined, statusSlots: [record('sA', statusKind), null] })
    it.each([['テンプレ机に生徒なし', ROWS_TEACHER_ONLY], ['テンプレ机に別の生徒', ROWS_WITH_C]] as const)('%s → 記録は机に残る（下段へ入れない）', (_label, rows) => {
      const { desk0, lower } = saveAndRemerge(board(markedDesk), rows, { suppressed: [buildManagedOccurrenceKey(entry('sA'), DATE, 5)] })
      expect(statusKinds(desk0.statusSlots)).toEqual([statusKind])
      expect(lower?.statusSlots ?? null).toBeNull()
    })
  })

  describe.each(['moved', 'holiday'] as const)('机の印 表示専用の出欠記録 %s', (statusKind) => {
    const markedDesk = (desk: DeskCell): DeskCell => ({ ...desk, lesson: undefined, statusSlots: [record('sA', statusKind), null] })
    it('テンプレ机に生徒なし → 記録は机に残る', () => {
      const { desk0 } = saveAndRemerge(board(markedDesk), ROWS_TEACHER_ONLY, { suppressed: [buildManagedOccurrenceKey(entry('sA'), DATE, 5)] })
      expect(statusKinds(desk0.statusSlots)).toEqual([statusKind])
    })
    // 第 2 版（§4-2 規則 3・§9-10）: 記録は動かさない・捨てない。別の生徒の記録だけの席にはテンプレの生徒を置き、記録はそのまま残る（1 行）。
    it('テンプレ机に別の生徒・生きている生徒なし → テンプレの C を置き、記録はそのまま机に残る（1 行・捨てない）', () => {
      const { saved, desk0, lower } = saveAndRemerge(board(markedDesk), ROWS_WITH_C, { suppressed: [buildManagedOccurrenceKey(entry('sA'), DATE, 5)] })
      expect(liveIds(desk0.lesson)).toEqual(['sC'])
      expect(statusKinds(desk0.statusSlots)).toEqual([statusKind])
      expect(lower).toBeUndefined()
      expect(saved.summary.collapsedOnCreate).toBe(0)
    })
  })

  describe('机の印 メモ', () => {
    const markedDesk = (desk: DeskCell): DeskCell => ({ ...desk, lesson: undefined, memoSlots: ['連絡', null] })
    it('テンプレ机に生徒なし → メモは机に残る（1 行）', () => {
      const { desk0, lower } = saveAndRemerge(board(markedDesk), ROWS_TEACHER_ONLY, { suppressed: [buildManagedOccurrenceKey(entry('sA'), DATE, 5)] })
      expect(memos(desk0.memoSlots)).toEqual(['連絡'])
      expect(lower).toBeUndefined()
    })
    // 第 2 版（§2-1）: メモは席を占める手入力。メモの席（生徒 1）にテンプレが C を置くとその席は 2 行（上＝C／下＝メモ）。メモは消えない。
    it('テンプレ机に別の生徒（メモの席に C） → その席は 2 行（上＝C／下＝メモ）。メモは消えない', () => {
      const { desk0, lower } = saveAndRemerge(board(markedDesk), ROWS_WITH_C, { suppressed: [buildManagedOccurrenceKey(entry('sA'), DATE, 5)] })
      expect(liveIds(desk0.lesson)).toEqual(['sC'])
      expect(memos(desk0.memoSlots)).toEqual([])
      expect(lower?.memoSlots).toEqual(['連絡', null])
    })
  })

  describe('机の印 その日の通常授業の削除記録（抑止キー）', () => {
    const suppressed = [buildManagedOccurrenceKey(entry('sA'), DATE, 5)]
    it('テンプレ机（抑止前）の生徒が削除済み → 印ありとして扱い、削除した A は湧かない。新テンプレの別の生徒は空いた机に即時合流で載る', () => {
      const { saved, desk0, lower } = saveAndRemerge(board((desk) => ({ ...desk, lesson: undefined })), [row('r0', 't1', 'sA'), row('r1', 't2', 'sB'), row('r2', 't3')], { suppressed })
      expect(liveIds(desk0.lesson)).toEqual([])
      expect(lower).toBeUndefined()
      expect(saved.summary.replaced).toBe(0)
    })
  })

  describe('講師系の印は削除記録だけ（講師の配置は印に数えない）。ただし手置き講師×テンプレの別の講師は講師ごと保留（オーナー決定 2026-11-01・Q41）', () => {
    it.each([
      ['手置き（manual）', { manualTeacher: true, teacherAssignmentSource: 'manual' as const }],
      ['入替（manual-replaced）', { manualTeacher: true, teacherAssignmentSource: 'manual-replaced' as const }],
    ])('講師 %s だけの机 → 生徒はテンプレで置き換わり（印なし）。佐藤はテンプレの机 2 にも居るので §9-15: 机 0 は佐藤のまま（鈴木を置かない・講師欄 1 行）・机 2 に佐藤は置かない', (_label, teacherFields) => {
      const { saved, desk0, lower } = saveAndRemerge(board((desk) => ({ ...desk, teacher: '佐藤', ...teacherFields })), ROWS_WITH_C)
      expect(liveIds(desk0.lesson)).toEqual(['sC'])
      expect([desk0.teacher, desk0.manualTeacher, desk0.teacherAssignmentSource]).toEqual(['佐藤', true, teacherFields.teacherAssignmentSource])
      expect(lower).toBeUndefined()
      const cell = saved.nextWeeks.flat().find((item) => item.id === CELL)!
      expect(cell.desks.filter((desk) => desk.teacher === '佐藤')).toHaveLength(1)
      expect(saved.studentNotes.filter((note) => note.kind === 'teacher-kept').map((note) => [note.studentName, note.detail])).toEqual([['鈴木', '佐藤']])
      expect(saved.studentNotes.filter((note) => note.kind === 'teacher-elsewhere').map((note) => note.studentName)).toEqual(['佐藤'])
    })
    // 手置き講師がテンプレの別の机に居ないなら（§2-3 表の 2 行目）講師欄だけ 2 行（上＝テンプレ／下＝手置き）。
    it('講師 手置き（manual） だけの机・その講師がテンプレのどこにも居ない → 講師欄だけ 2 行（上＝鈴木／下＝高橋）', () => {
      const { desk0, lower } = saveAndRemerge(board((desk) => ({ ...desk, teacher: '高橋', manualTeacher: true, teacherAssignmentSource: 'manual' })), ROWS_WITH_C)
      expect(liveIds(desk0.lesson)).toEqual(['sC'])
      expect([desk0.teacher, desk0.manualTeacher]).toEqual(['鈴木', false])
      expect(lower?.teacher?.teacher).toBe('高橋')
    })

    // 第 2 版（§9-13・旧 Q21-9 例外 1 は廃止）: QR の講師は手置き講師と同じ手入力 → テンプレの別の講師と講師欄だけ 2 行（下段に QR の講師が残る＝消えない）。
    it('QR 自動割振り講師だけの机 → 生徒はテンプレで置き換わり（テンプレ由来）、講師欄は 2 行（上＝テンプレの鈴木／下＝QR の高橋・由来と講習期間 ID つき）', () => {
      const { saved, desk0, lower } = saveAndRemerge(board((desk) => ({ ...desk, teacher: '高橋', manualTeacher: true, teacherAssignmentSource: 'schedule-registration', teacherAssignmentSessionId: 'ss1', teacherAssignmentTeacherId: 't4' })), ROWS_WITH_C)
      expect(liveIds(desk0.lesson)).toEqual(['sC'])
      expect(desk0).toMatchObject({ teacher: '鈴木', manualTeacher: false })
      expect(lower?.teacher).toMatchObject({ teacher: '高橋', teacherAssignmentSource: 'schedule-registration', teacherAssignmentSessionId: 'ss1' })
      expect(saved.summary.qrTeacherKept).toBe(0)
    })

    // 例外 2 の改定（オーナー決定 2026-10-14）: 削除記録が塞ぐのは削除した講師と同じ講師だけ。
    it('講師の削除記録の机 → 印あり。テンプレ机に**同じ講師**がいても講師欄は削除のまま（例外 2）・再マージでも戻らない', () => {
      // 机0 で t3（ROWS_TEACHER_ONLY の机0）／t2（ROWS_WITH_C の机0）を削除した記録
      const tombstoneOf = (deleted: string) => (desk: DeskCell): DeskCell => ({ ...desk, teacher: '', manualTeacher: true, teacherAssignmentSource: 'deleted', teacherAssignmentTeacherId: deleted, lesson: undefined })
      const teacherOnly = saveAndRemerge(board(tombstoneOf('t3')), ROWS_TEACHER_ONLY, { suppressed: [buildManagedOccurrenceKey(entry('sA'), DATE, 5)] })
      expect(teacherOnly.desk0).toMatchObject({ teacher: '', teacherAssignmentSource: 'deleted' })
      const withStudent = saveAndRemerge(board(tombstoneOf('t2')), ROWS_WITH_C, { suppressed: [buildManagedOccurrenceKey(entry('sA'), DATE, 5)] })
      expect(withStudent.desk0).toMatchObject({ teacher: '', teacherAssignmentSource: 'deleted' })
      expect(liveIds(withStudent.desk0.lesson)).toEqual(['sC'])
      expect(withStudent.saved.summary.deletedTeacherDeskFilled).toBe(1)
    })

    it("講師の削除記録の机にテンプレが**別の講師**を置き、削除した講師がそのコマのテンプレに居ない → その講師が置かれ（削除記録は外れる・非 manual）、再マージでも変わらない（例外 2 の改定・2026-10-14）", () => {
      // 机0 で t1 を削除した記録。新テンプレに t1 は居ない（机0 は t3／t2）
      const tombstone = (desk: DeskCell): DeskCell => ({ ...desk, teacher: '', manualTeacher: true, teacherAssignmentSource: 'deleted', teacherAssignmentTeacherId: 't1', lesson: undefined })
      const teacherOnly = saveAndRemerge(board(tombstone), [row('r0', 't3'), row('r1', 't2', 'sB')], { suppressed: [buildManagedOccurrenceKey(entry('sA'), DATE, 5)] })
      expect(teacherOnly.desk0).toMatchObject({ teacher: '佐藤', manualTeacher: false, teacherAssignmentSource: undefined })
      expect(teacherOnly.saved.summary.deletedTeacherDeskReassigned).toBe(1)
      const withStudent = saveAndRemerge(board(tombstone), [row('r0', 't2', 'sC'), row('r1', 't3', 'sB')], { suppressed: [buildManagedOccurrenceKey(entry('sA'), DATE, 5)] })
      expect(withStudent.desk0).toMatchObject({ teacher: '鈴木', manualTeacher: false, teacherAssignmentSource: undefined })
      expect(liveIds(withStudent.desk0.lesson)).toEqual(['sC'])
      expect(withStudent.saved.summary.deletedTeacherDeskFilled).toBe(0)
      expect(withStudent.saved.summary.deletedTeacherDeskReassigned).toBe(1)
    })

    it("講師の削除記録の机にテンプレが別の講師を置くが、削除した講師がテンプレの**別の机**に居る → 記録は残り（H-1）、削除した講師はどの机にも戻らず、別の講師は空き机に置かれる", () => {
      // 机0 で t1 を削除した記録。ROWS_TEACHER_ONLY は机2 に t1、ROWS_WITH_C は机1 に t1（sB）
      const tombstone = (desk: DeskCell): DeskCell => ({ ...desk, teacher: '', manualTeacher: true, teacherAssignmentSource: 'deleted', teacherAssignmentTeacherId: 't1', lesson: undefined })
      const teacherOnly = saveAndRemerge(board(tombstone), ROWS_TEACHER_ONLY, { suppressed: [buildManagedOccurrenceKey(entry('sA'), DATE, 5)] })
      expect(teacherOnly.desk0).toMatchObject({ teacher: '', teacherAssignmentSource: 'deleted', teacherAssignmentTeacherId: 't1' })
      expect(teacherOnly.saved.summary.deletedTeacherDeskReassigned).toBe(0)
      const teacherOnlyDesks = teacherOnly.saved.nextWeeks.flat().find((cell) => cell.id === CELL)!.desks
      expect(teacherOnlyDesks.some((desk) => desk.teacher === '田中')).toBe(false)
      expect(teacherOnlyDesks.filter((desk) => desk.teacher === '佐藤')).toHaveLength(1)
      const withStudent = saveAndRemerge(board(tombstone), ROWS_WITH_C, { suppressed: [buildManagedOccurrenceKey(entry('sA'), DATE, 5)] })
      expect(withStudent.desk0).toMatchObject({ teacher: '', teacherAssignmentSource: 'deleted' })
      expect(liveIds(withStudent.desk0.lesson)).toEqual(['sC'])
      expect(withStudent.saved.summary.deletedTeacherDeskFilled).toBe(1)
    })

    it('削除記録だけの空き机で、テンプレ机も空 → 削除記録を外す（従来どおり・Q21-3 の 5 行目）', () => {
      // 机 2（旧テンプレでは講師だけの机）を削除記録にし、新テンプレは 2 行だけ（机 2 は空）。
      const tombstone = (desk: DeskCell): DeskCell => ({ ...desk, teacher: '', manualTeacher: true, teacherAssignmentSource: 'deleted', lesson: undefined })
      const { saved } = saveAndRemerge(board(tombstone, diffSettings(), 2), [row('r0', 't1', 'sA'), row('r1', 't2', 'sB')])
      const desk2 = saved.nextWeeks.flat().find((cell) => cell.id === CELL)!.desks[2]
      expect(desk2.teacherAssignmentSource).toBeUndefined()
      expect(desk2.teacher).toBe('')
      expect(saved.summary.tombstoneCleared).toBe(1)
    })
  })

  // 第 2 版（§9-13）: QR の講師は手入力。テンプレの別の講師（鈴木）と講師欄だけ 2 行、講習の M は C と同じ席なので席も 2 行。QR の講師は下段に残り、別の机へ動かない。
  describe('QR 講師の机が保留（2 行）になると講師欄も 2 行（上＝テンプレ／下＝QR の講師）', () => {
    it('再マージ 2 回でも QR 講師が別の机へ動かず、上段のどの机にも 2 人目として出ない', () => {
      const { desk0, lower, saved } = saveAndRemerge(board((desk) => ({
        ...desk, teacher: '高橋', manualTeacher: true, teacherAssignmentSource: 'schedule-registration', teacherAssignmentSessionId: 'ss1', teacherAssignmentTeacherId: 't4',
        lesson: { id: `${desk.id}_special`, studentSlots: [entry('sM', { lessonType: 'special', specialSessionId: 'ss1', specialStockSource: 'session' }), null] },
      })), ROWS_WITH_C)
      expect(desk0.teacher).toBe('鈴木')
      expect(liveIds(lower?.lesson)).toEqual(['sM'])
      expect(lower?.teacher).toMatchObject({ teacher: '高橋', teacherAssignmentSource: 'schedule-registration' })
      expect(saved.nextWeeks.flat().find((cell) => cell.id === CELL)!.desks.filter((desk) => desk.teacher === '高橋')).toHaveLength(0)
    })
  })

  // 旧・既知の穴（2026-09-29 R-3 のマトリクス作成で判明）: 机に残した QR 講師／手置き講師／削除記録の講師名と同じ講師が、
  // 新テンプレの**別の机に講師だけ**で居ると、差分反映はその足場講師を置くが、再マージ（mergeManagedWeek の「同じコマに既に居る講師・
  // 削除した講師は足さない」）が外すため、保存の結果が再マージの不動点にならなかった（中身は失われない・保存直後の effect で足場講師が外れるだけ）。
  // 2026-09-30（regression-reviewer L-7 兄弟 2）: 差分反映の入口が保存結果へ再マージの重ね合わせを 1 回当てるようにしたので、保存の時点で
  // 足場講師は外れた形になる（保存直後の effect の結果と同じ＝利用者に見える結果は従来と同じ）。saveAndRemerge が再マージ 2 回の不動点を検査する。
  // 2026-11-10 オーナー決定・§9-1 改定（regression-reviewer M-1）: saveAndRemerge に保存前の行を渡さない＝並べ直しを通らない差分反映単体の保険。本番の保存では
  // QR の田中の机（授業の手がかり無し）はテンプレの田中の机へ合流する（下の「本番経路の対」）。assert は変えていない。
  it('【差分反映単体の保険（並べ直しを通らない・合流できないとき＝手置きが勝つ）】QR 講師と同名のテンプレ足場講師（講師だけの机）が同じコマの別の机にあっても、保存結果が再マージの不動点になる（足場講師は置かず QR 講師は 1 人のまま）', () => {
    const qrDesk = (desk: DeskCell): DeskCell => ({
      ...desk, teacher: '田中', manualTeacher: true, teacherAssignmentSource: 'schedule-registration', teacherAssignmentSessionId: 'ss1', teacherAssignmentTeacherId: 't1',
      lesson: { id: `${desk.id}_special`, studentSlots: [entry('sM', { lessonType: 'special', specialSessionId: 'ss1', specialStockSource: 'session' }), null] },
    })
    // 新テンプレ: 机 0＝佐藤（講師だけ）・机 1＝鈴木（B）・机 2＝田中（講師だけ）→ 机 0 の QR 講師 田中と同名の足場講師が机 2 に来る。
    // 第 2 版（§2-3・§9-13・§9-15）: QR の田中はテンプレの机 2 にも居る → 机 0 は田中のまま（テンプレの佐藤は置かない・講師欄 1 行）、机 2 に田中は置かない。講習の M は席に 1 行。
    const { saved, desk0, lower } = saveAndRemerge(board(qrDesk), ROWS_TEACHER_ONLY)
    expect(desk0).toMatchObject({ teacher: '田中', teacherAssignmentSource: 'schedule-registration', teacherAssignmentSessionId: 'ss1' })
    expect(lower).toBeUndefined()
    expect(liveIds(desk0.lesson)).toEqual(['sM'])
    expect(saved.nextWeeks.flat().find((cell) => cell.id === CELL)!.desks.filter((desk) => desk.teacher === '田中')).toHaveLength(1)
  })

  // Q21-9 例外 1 の絞り込み（オーナー指示 2026-10-15・確認リスト v1.5.596 その他「一コマに同じ講師が 2 人いる。日程表からの講師追加はテンプレが入っていたら
  // 消えて良い」）: 上の形と違い、テンプレが同じ講師を別の机に**生徒つき**で置くなら QR 机の講師を外す（差分反映・再マージとも findQrTeacherDesksSupersededByTemplate）。
  // QR 机の中身（講習生徒）は残り、手置きの講師（manual）は対象外（INV-02）。
  // 第 2 版（§2-3・§9-1・§9-13。旧 2026-10-15「QR 机の講師をテンプレに寄せて外す」・決定記録 66 は廃止）: 手置き・QR の講師 X が先にあれば、テンプレが別の机に X を置いても
  // その机には X を置かない（生徒は置く・講師欄は空）。同じ講師は上段に 1 机まで（INV-01）。保存結果は再マージ（フラグ ON）の不動点。
  // 2026-11-10 オーナー決定・§9-1 改定（regression-reviewer M-1）: 同じく差分反映単体の保険（本番経路では合流＝下の「本番経路の対」）。
  it('【差分反映単体の保険（並べ直しを通らない・合流できないとき＝手置きが勝つ）】QR 講師と同じ講師をテンプレが同じコマの別の机に生徒つきで置く → その机には置かない（A は置く・講師欄は空）。手置きの同じ講師も同じ。保存結果は再マージの不動点', () => {
    const qrDesk = (desk: DeskCell): DeskCell => ({
      ...desk, teacher: '田中', manualTeacher: true, teacherAssignmentSource: 'schedule-registration', teacherAssignmentSessionId: 'ss1', teacherAssignmentTeacherId: 't1',
      lesson: { id: `${desk.id}_special`, studentSlots: [entry('sM', { lessonType: 'special', specialSessionId: 'ss1', specialStockSource: 'session' }), null] },
    })
    // 新テンプレ: 机 0＝佐藤（講師だけ）・机 1＝鈴木（B）・机 2＝田中（A）
    const rows = [row('r0', 't3'), row('r1', 't2', 'sB'), row('r2', 't1', 'sA')]
    // §9-15: QR の田中はテンプレの机 2 にも居る → 机 0 は田中のまま（佐藤は置かない）・机 2 に田中は置かない（A は置く）。田中はこのコマに 1 机（2-12）。
    const { saved, desk0, lower } = saveAndRemerge(board(qrDesk), rows)
    expect(desk0).toMatchObject({ teacher: '田中', teacherAssignmentSource: 'schedule-registration' })
    expect(lower).toBeUndefined()
    expect(liveIds(desk0.lesson)).toEqual(['sM'])
    const cell = saved.nextWeeks.flat().find((item) => item.id === CELL)!
    expect(cell.desks.filter((desk) => desk.teacher === '田中')).toHaveLength(1)
    expect(cell.desks[2].teacher).toBe('')
    expect(liveIds(cell.desks[2].lesson)).toEqual(['sA'])
    expect(saved.summary.qrTeacherRemoved).toBe(0)

    // 手置き（manual）の田中＋講習 M の机 2。新テンプレは 机 0＝田中（A）・机 1＝鈴木（B）・机 2＝講師なし → 机 0 に田中を置かず、机 2 は田中＋M の 1 行（保留なし）。
    const manualDesk = (desk: DeskCell): DeskCell => ({ ...qrDesk(desk), teacherAssignmentSource: 'manual', teacherAssignmentSessionId: undefined })
    const manualRows = [row('r0', 't1', 'sA'), row('r1', 't2', 'sB')]
    const manual = saveAndRemerge(board(manualDesk, undefined, 2), manualRows)
    const manualCell = manual.saved.nextWeeks.flat().find((item) => item.id === CELL)!
    expect(manualCell.desks[0].teacher).toBe('')
    expect(liveIds(manualCell.desks[0].lesson)).toEqual(['sA'])
    expect([manualCell.desks[2].teacher, manualCell.desks[2].manualTeacher]).toEqual(['田中', true])
    expect(liveIds(manualCell.desks[2].lesson)).toEqual(['sM'])
    expect(manualCell.desks.filter((desk) => desk.teacher === '田中')).toHaveLength(1)
    expect(manual.saved.nextPendingDesks).toEqual({})
    expect(manual.saved.studentNotes.filter((note) => note.kind === 'teacher-elsewhere').map((note) => [note.studentName, note.detail])).toEqual([['田中', '3']])
  })

  // 上の 2 行の本番経路の対（保存前の行あり＝並べ直しを通る・2026-11-10 オーナー決定・§9-1 改定・spec §2-3「同じ講師として合流する」）:
  // QR・手置きの田中の机（授業の手がかり無し）は、テンプレの田中の机へ手入力ごと合流する（講師欄は田中の 1 行・テンプレの A は置く・講習の M は空いた席か下の行）。
  // 田中はこのコマに 1 机・生徒の居る机に講師欄が空の机が残らない・理由の行（teacher-elsewhere）は出ない。再マージ 2 回の不動点は saveAndRemerge が見る。
  it.each([
    ['QR（schedule-registration）', { teacherAssignmentSource: 'schedule-registration' as const, teacherAssignmentSessionId: 'ss1' }],
    ['手置き（manual）', { teacherAssignmentSource: 'manual' as const, teacherAssignmentSessionId: undefined }],
  ])('本番経路の対: %s の田中＋講習 M の机 0 × テンプレが机 2 に田中＋A → 田中の机は机 2 へ合流（田中は 1 机・講師なしの机が残らない）', (_label, fields) => {
    const handDesk = (desk: DeskCell): DeskCell => ({
      ...desk, teacher: '田中', manualTeacher: true, teacherAssignmentTeacherId: 't1', ...fields,
      lesson: { id: `${desk.id}_special`, studentSlots: [entry('sM', { lessonType: 'special', specialSessionId: 'ss1', specialStockSource: 'session' }), null] },
    })
    // 新テンプレ: 机 0＝佐藤（講師だけ）・机 1＝鈴木（B）・机 2＝田中（A）
    const rows = [row('r0', 't3'), row('r1', 't2', 'sB'), row('r2', 't1', 'sA')]
    const { saved } = saveAndRemerge(board(handDesk), rows, { previousRows: OLD_ROWS })
    const cell = saved.nextWeeks.flat().find((item) => item.id === CELL)!
    expect(cell.desks.map((desk) => desk.teacher)).toEqual(['佐藤', '鈴木', '田中'])
    expect(cell.desks[2]).toMatchObject({ manualTeacher: true, teacherAssignmentSource: fields.teacherAssignmentSource })
    const lower2 = saved.nextPendingDesks[buildTemplatePendingDeskKey(CELL, cell.desks[2].id)]?.lower
    expect([...liveIds(cell.desks[2].lesson), ...liveIds(lower2?.lesson)].sort()).toEqual(['sA', 'sM'])
    expect(lower2?.teacher).toBeUndefined()
    expect(cell.desks.filter((desk) => desk.teacher === '田中')).toHaveLength(1)
    expect(cell.desks.filter((desk) => !desk.teacher && liveIds(desk.lesson).length > 0)).toEqual([])
    expect(saved.studentNotes.filter((note) => note.kind === 'teacher-elsewhere')).toEqual([])
  })

  // §9-22 案 A（オーナー決定 2026-11-06・確認リスト v2-1）: コマ表の並び替えはテンプレ由来の机も動かす（その週だけ）。テンプレを変えずに保存しても
  // 手入力は消えず・2 行にもならず・講師も入れ替わらない（保存の直前にテンプレの並びへ戻してから突き合わせる・restoreTemplateDeskOrder）。
  // 修正前（並び替えたまま机番号で突き合わせ）: 佐藤の机の手入力が田中の机の下段（2 行）へ、講習の生徒の講師が田中に入れ替わっていた。
  describe('並び替え（上に詰めて／同席番）→ テンプレを変えずに保存', () => {
    const SORTS = [
      ['上に詰めて', (cell: SlotCell) => packSortCellDesks(cell, { skipStatusSlotPack: true })],
      ['同席番', (cell: SlotCell) => seatSortCells([cell], { skipStatusSlotPack: true })[0].desks],
    ] as const
    it.each(SORTS)('%s: 佐藤の机の手入力（振替・講習）は佐藤の机に揃ったまま 1 行、テンプレの生徒は各 1 か所でテンプレの机番号（再マージ 2 回でも同じ）', (_label, sortDesks) => {
      const week = board((desk) => ({ ...desk, lesson: { id: 'hand', studentSlots: [entry('sM', { lessonType: 'makeup', makeupSourceDate: '2026-09-30' }), entry('sC', { lessonType: 'special', specialSessionId: 'ss1', specialStockSource: 'session' })] } }), diffSettings(), 2)
      const sorted = week.map((cell) => (cell.id !== CELL ? cell : { ...cell, desks: sortDesks(cell) }))
      expect(sorted.find((cell) => cell.id === CELL)!.desks[0].teacher).toBe('佐藤')
      const { saved } = saveAndRemerge(sorted, OLD_ROWS, { previousRows: OLD_ROWS })
      const cell = saved.nextWeeks.flat().find((item) => item.id === CELL)!
      expect(saved.nextPendingDesks).toEqual({})
      expect(cell.desks.map((desk) => desk.teacher)).toEqual(['田中', '鈴木', '佐藤'])
      expect(cell.desks.map((desk) => liveIds(desk.lesson))).toEqual([['sA'], ['sB'], ['sM', 'sC']])
      expect(saved.manualFirstSkipped).toEqual([])
    })

    // 2026-11-10（緑が丘の報告・INV-02）: 保存済みのテンプレが**反映日より後に効く未来版**（行の開始日が保存日より後）で、盤面はその前の履歴の版から
    // 作られている形。並び替えの戻しの基準を保存前の行（未来版）だけで作ると、その日には生徒の居ない講師だけの机しか無い基準になり、講師の机が
    // 「動いた」扱いになって残りの机が「手入力だけの机」として押し出され、手入力の生徒が講師の机から離れていた（机番号の突き合わせで 2 行にも）。
    // 基準は「その日付に効いていた保存前のテンプレ」（保存前の履歴から合成した行をその日付で絞ったもの）で作る。
    // 古い版（4/6〜9/1）の講師だけの行（高橋）も基準へ漏らさない（講師だけの行は開始日・終了日を見ずに置かれるので、日付で絞らないと机がずれる）。
    const templateOf = (effectiveStartDate: string, desks: Array<[string, string]>): RegularLessonTemplate => ({
      version: 1, effectiveStartDate, savedAt: '2026-09-01T00:00:00.000Z',
      cells: [{ dayOfWeek: 3, slotNumber: 5, desks: desks.map(([teacherId, studentId], index) => ({ deskIndex: index + 1, teacherId, students: [studentId ? { studentId, subject: '数' as const } : null, null] })) }],
    })
    const OLDER_VERSION = templateOf('2026-04-06', [['t4', ''], ['t1', 'sA'], ['t2', 'sB']])
    // 盤面の元になった版（9/2〜）: 机0=田中(A)・机1=鈴木(B)・机2=佐藤(講師だけ)
    const CURRENT_VERSION = templateOf('2026-09-02', [['t1', 'sA'], ['t2', 'sB'], ['t3', '']])
    // 保存済みの未来版（2027/2/1〜）: B を外して鈴木と佐藤は講師だけ
    const FUTURE_VERSION = templateOf('2027-02-01', [['t1', 'sA'], ['t2', ''], ['t3', '']])
    const rowsOf = (template: RegularLessonTemplate) => buildRegularLessonsFromTemplate({ template, teachers: teacherRows, students: studentRows })
    it.each(SORTS)('%s: 保存済みのテンプレが未来の反映日の版（盤面は前の版から作った）でも、手入力は佐藤の机に揃ったまま 1 行・テンプレの生徒は元の講師の机（再マージ 2 回でも同じ）', (_label, sortDesks) => {
      const futureRows = rowsOf(FUTURE_VERSION)
      expect(futureRows.every((item) => item.startDate === '2027-02-01')).toBe(true)
      const week = buildManagedScheduleCellsForRange({
        range: { startDate: WEEK_START, endDate: WEEK_END, periodValue: '', personId: '' }, fallbackStartDate: WEEK_START, fallbackEndDate: WEEK_END,
        classroomSettings: diffSettings(), teachers: teacherRows, students: studentRows, regularLessons: rowsOf(CURRENT_VERSION), boardWeeks: [],
      }).map((cell) => (cell.id !== CELL ? cell : { ...cell, desks: cell.desks.map((desk, index) => (index !== 2 ? desk : { ...desk, lesson: { id: 'hand', studentSlots: [entry('sM', { lessonType: 'makeup', makeupSourceDate: '2026-09-30' }), entry('sC', { lessonType: 'special', specialSessionId: 'ss1', specialStockSource: 'session' })] as [StudentEntry | null, StudentEntry | null] } })) }))
      const sorted = week.map((cell) => (cell.id !== CELL ? cell : { ...cell, desks: sortDesks(cell) }))
      expect(sorted.find((cell) => cell.id === CELL)!.desks.map((desk) => desk.teacher)).toEqual(['佐藤', '田中', '鈴木'])
      // 今の版と同じ内容を反映日 10/7 で保存（保存後の履歴＝反映日より前の版＋新しい版・未来版は捨てる）
      const savedTemplate: RegularLessonTemplate = { ...CURRENT_VERSION, effectiveStartDate: DATE, savedAt: '2026-09-29T10:00:00.000Z' }
      const rows = rowsOf(savedTemplate)
      const classroom = diffSettings({ templateFreezeBeforeDate: DATE, regularLessonTemplate: savedTemplate, regularLessonTemplateHistory: [OLDER_VERSION, CURRENT_VERSION, savedTemplate] })
      const { saved } = saveAndRemerge(sorted, rows, { classroom, previousRows: futureRows, previousHistory: [OLDER_VERSION, CURRENT_VERSION, FUTURE_VERSION] })
      const cell = saved.nextWeeks.flat().find((item) => item.id === CELL)!
      expect(saved.nextPendingDesks).toEqual({})
      expect(cell.desks.map((desk) => desk.teacher)).toEqual(['田中', '鈴木', '佐藤'])
      expect(cell.desks.map((desk) => liveIds(desk.lesson))).toEqual([['sA'], ['sB'], ['sM', 'sC']])
      expect(saved.manualFirstSkipped).toEqual([])
    })

    // regression-reviewer T-2（2026-11-10）: ふだんの形（保存済みの最新版の反映日が保存する日以前）では、保存前の履歴を渡しても渡さなくても結果が同じ
    // （本番の保存は毎回履歴を渡す経路を通る。日付で絞る経路が従来の結果を変えないことを固定する）。
    it.each(SORTS)('%s: 最新版が反映日以前なら、保存前の履歴の有無で保存の結果が変わらない', (_label, sortDesks) => {
      const currentRows = rowsOf(CURRENT_VERSION)
      const week = buildManagedScheduleCellsForRange({
        range: { startDate: WEEK_START, endDate: WEEK_END, periodValue: '', personId: '' }, fallbackStartDate: WEEK_START, fallbackEndDate: WEEK_END,
        classroomSettings: diffSettings(), teachers: teacherRows, students: studentRows, regularLessons: currentRows, boardWeeks: [],
      }).map((cell) => (cell.id !== CELL ? cell : { ...cell, desks: cell.desks.map((desk, index) => (index !== 2 ? desk : { ...desk, lesson: { id: 'hand', studentSlots: [entry('sM', { lessonType: 'makeup', makeupSourceDate: '2026-09-30' }), entry('sC', { lessonType: 'special', specialSessionId: 'ss1', specialStockSource: 'session' })] as [StudentEntry | null, StudentEntry | null] } })) }))
      const sorted = week.map((cell) => (cell.id !== CELL ? cell : { ...cell, desks: sortDesks(cell) }))
      const savedTemplate: RegularLessonTemplate = { ...CURRENT_VERSION, effectiveStartDate: DATE, savedAt: '2026-09-29T10:00:00.000Z' }
      const classroom = diffSettings({ templateFreezeBeforeDate: DATE, regularLessonTemplate: savedTemplate, regularLessonTemplateHistory: [OLDER_VERSION, savedTemplate] })
      const withHistory = saveAndRemerge(sorted, rowsOf(savedTemplate), { classroom, previousRows: currentRows, previousHistory: [OLDER_VERSION, CURRENT_VERSION] })
      const withoutHistory = saveAndRemerge(sorted, rowsOf(savedTemplate), { classroom, previousRows: currentRows })
      expect(withHistory.saved.nextWeeks).toEqual(withoutHistory.saved.nextWeeks)
      expect(withHistory.saved.nextPendingDesks).toEqual(withoutHistory.saved.nextPendingDesks)
      const cell = withHistory.saved.nextWeeks.flat().find((item) => item.id === CELL)!
      expect(cell.desks.map((desk) => desk.teacher)).toEqual(['田中', '鈴木', '佐藤'])
      expect(cell.desks.map((desk) => liveIds(desk.lesson))).toEqual([['sA'], ['sB'], ['sM', 'sC']])
    })
  })

  // 2026-11-10（オーナー決定「手入力は講師について行く」・緑が丘の報告・INV-02・spec-template-conflict-v2 §2-1）: 新しいテンプレで講師の机番号が変わると、
  // 机番号で突き合わせる差分反映は手入力の生徒・メモ・出欠記録を元の机番号（＝別の講師の机）に取り残し、2 行（緑）や別の講師の担当にしていた
  // （本番: 11/2 版 → 2 月版の保存で手入力の生徒 100 人中 24 人）。保存の直前に、盤面の机を**新しいテンプレの講師の位置**へ移してから突き合わせる。
  // 講師が新しいテンプレのそのコマにいない机の手入力は、テンプレが使わない一番若い机番号へ（講師なし・手置きの講師は一緒に移る）。
  describe('テンプレで講師の机番号を変えて保存 → 手入力は講師について行く（2026-11-10）', () => {
    const settings4 = (extra: Partial<ClassroomSettings> = {}) => diffSettings({ deskCount: 4, ...extra })
    // 3 つ目の要素（省略可）は生徒 2 の席（2026-11-11 追加 2: 生徒が X と W に分かれる形のため。省略時は今までどおり生徒 2 は空席）。
    const templateOf4 = (effectiveStartDate: string, desks: Array<[string, string] | [string, string, string]>): RegularLessonTemplate => ({
      version: 1, effectiveStartDate, savedAt: '2026-09-01T00:00:00.000Z',
      cells: [{ dayOfWeek: 3, slotNumber: 5, desks: desks.map(([teacherId, studentId, secondId], index) => ({ deskIndex: index + 1, teacherId, students: [studentId ? { studentId, subject: '数' as const } : null, secondId ? { studentId: secondId, subject: '数' as const } : null] })) }],
    })
    const rowsOf = (template: RegularLessonTemplate) => buildRegularLessonsFromTemplate({ template, teachers: teacherRows, students: studentRows })
    // 盤面の元になった版（9/2〜）: 机1=田中(A)・机2=鈴木(B)・机3=佐藤(講師だけ)・机4=空
    const CURRENT = templateOf4('2026-09-02', [['t1', 'sA'], ['t2', 'sB'], ['t3', ''], ['', '']])
    const boardOf = (rows: RegularLessonRow[], classroom = settings4()) => buildManagedScheduleCellsForRange({
      range: { startDate: WEEK_START, endDate: WEEK_END, periodValue: '', personId: '' }, fallbackStartDate: WEEK_START, fallbackEndDate: WEEK_END,
      classroomSettings: classroom, teachers: teacherRows, students: studentRows, regularLessons: rows, boardWeeks: [],
    })
    const withDesk = (week: SlotCell[], deskIndex: number, update: (desk: DeskCell) => DeskCell) => week.map((cell) => (cell.id !== CELL ? cell : { ...cell, desks: cell.desks.map((desk, index) => (index === deskIndex ? update(desk) : desk)) }))
    const handStudent = (desk: DeskCell): DeskCell => ({ ...desk, lesson: { id: 'hand', studentSlots: [entry('sM', { lessonType: 'makeup', makeupSourceDate: '2026-09-30' }), null] } })
    const handMemo = (desk: DeskCell): DeskCell => ({ ...desk, memoSlots: ['連絡', null] })
    const handRecord = (desk: DeskCell): DeskCell => ({ ...desk, statusSlots: [record('sC', 'absent'), null] })
    const manualContents = [
      ['手入力の生徒', handStudent, (desk: DeskCell) => liveIds(desk.lesson)[0] === 'sM'],
      ['メモ', handMemo, (desk: DeskCell) => memos(desk.memoSlots)[0] === '連絡'],
      ['出欠記録', handRecord, (desk: DeskCell) => statusKinds(desk.statusSlots)[0] === 'absent'],
    ] as const
    // 保存（反映日 10/7・今の版を保存前の行として渡す＝盤面の保存と同じ）
    const saveWith = (week: SlotCell[], nextDesks: Array<[string, string]>, options: { deskCount?: number } = {}) => {
      const savedTemplate = templateOf4(DATE, nextDesks)
      const classroom = settings4({ templateFreezeBeforeDate: DATE, deskCount: options.deskCount ?? 4, regularLessonTemplate: savedTemplate, regularLessonTemplateHistory: [CURRENT, savedTemplate] })
      const result = saveAndRemerge(week, rowsOf(savedTemplate), { classroom, previousRows: rowsOf(CURRENT), previousHistory: [CURRENT] })
      const cell = result.saved.nextWeeks.flat().find((item) => item.id === CELL)!
      const lowerOf = (index: number) => result.saved.nextPendingDesks[buildTemplatePendingDeskKey(CELL, cell.desks[index].id)]?.lower
      return { ...result, cell, lowerOf, savedTemplate, classroom }
    }

    it.each(manualContents)('(a) 講師の机番号の入れ替え: 佐藤の机の%sは佐藤の新しい机（机1・講師だけ）へ 1 行のまま。田中・鈴木の机はテンプレどおり（再マージ 2 回でも同じ）', (_label, mark, has) => {
      const week = withDesk(boardOf(rowsOf(CURRENT)), 2, mark)
      // 新テンプレ: 机1=佐藤(講師だけ)・机2=鈴木(B)・机3=田中(A)・机4=空
      const { saved, cell } = saveWith(week, [['t3', ''], ['t2', 'sB'], ['t1', 'sA'], ['', '']])
      expect(saved.nextPendingDesks).toEqual({})
      expect(cell.desks.map((desk) => desk.teacher)).toEqual(['佐藤', '鈴木', '田中', ''])
      expect(cell.desks.map((desk) => has(desk))).toEqual([true, false, false, false])
      expect(cell.desks.map((desk) => liveIds(desk.lesson).filter((id) => id !== 'sM'))).toEqual([[], ['sB'], ['sA'], []])
      // 講師が新テンプレにいる机へ移っただけ（下の机へ移した、の行は出ない）
      expect(saved.studentNotes.filter((note) => note.kind === 'teacher-left-moved')).toEqual([])
    })

    it('(a) 並べ替えた週（上に詰めて）でも、佐藤の机の手入力は佐藤の新しい机へ（並べ替えはテンプレの並びへ戻る・§9-22 案 A）', () => {
      // 佐藤の机（手入力）を上に詰めて机 1 へ（田中・鈴木は 1 つずつ下へ）。新テンプレ: 机1=佐藤(講師だけ)・机2=鈴木(B)・机3=田中(A)
      // （保存前のテンプレの並びへ戻すと佐藤の机は机 3＝新テンプレの田中の机へ戻り、手入力の M が田中の机の下段〔2 行〕になっていた）
      const week = withDesk(boardOf(rowsOf(CURRENT)), 2, handStudent)
      const sorted = week.map((cell) => (cell.id !== CELL ? cell : { ...cell, desks: packSortCellDesks(cell, { skipStatusSlotPack: true }) }))
      expect(sorted.find((cell) => cell.id === CELL)!.desks.map((desk) => desk.teacher)).toEqual(['佐藤', '田中', '鈴木', ''])
      const { saved, cell } = saveWith(sorted, [['t3', ''], ['t2', 'sB'], ['t1', 'sA'], ['', '']])
      expect(saved.nextPendingDesks).toEqual({})
      expect(cell.desks.map((desk) => desk.teacher)).toEqual(['佐藤', '鈴木', '田中', ''])
      expect(cell.desks.map((desk) => liveIds(desk.lesson))).toEqual([['sM'], ['sB'], ['sA'], []])
    })

    it('(a) テンプレの生徒つきの講師の机でも、手入力の生徒は講師の新しい机へ（テンプレの生徒は新しいテンプレの位置）', () => {
      // 鈴木の机（B）の生徒 2 の席に手入力の M
      const week = withDesk(boardOf(rowsOf(CURRENT)), 1, (desk) => ({ ...desk, lesson: { ...desk.lesson!, studentSlots: [desk.lesson!.studentSlots[0], entry('sM', { lessonType: 'makeup', makeupSourceDate: '2026-09-30' })] } }))
      // 新テンプレ: 机1=田中(A)・机2=佐藤(講師だけ)・机3=鈴木(B)
      const { saved, cell } = saveWith(week, [['t1', 'sA'], ['t3', ''], ['t2', 'sB'], ['', '']])
      expect(saved.nextPendingDesks).toEqual({})
      expect(cell.desks.map((desk) => desk.teacher)).toEqual(['田中', '佐藤', '鈴木', ''])
      expect(cell.desks.map((desk) => liveIds(desk.lesson))).toEqual([['sA'], [], ['sB', 'sM'], []])
    })

    it('(b) 講師が新テンプレのそのコマにいない机の手入力の生徒は、テンプレが使わない一番若い机（机4）へ・講師なし（足場講師は付かない）。確認画面に名前つきで出す', () => {
      const week = withDesk(boardOf(rowsOf(CURRENT)), 2, handStudent)
      // 新テンプレ: 佐藤を外して机3=高橋(講師だけ)
      const { saved, cell } = saveWith(week, [['t1', 'sA'], ['t2', 'sB'], ['t4', ''], ['', '']])
      expect(saved.nextPendingDesks).toEqual({})
      expect(cell.desks.map((desk) => desk.teacher)).toEqual(['田中', '鈴木', '高橋', ''])
      expect(cell.desks.map((desk) => liveIds(desk.lesson))).toEqual([['sA'], ['sB'], [], ['sM']])
      expect(cell.desks.some((desk) => desk.teacher === '佐藤')).toBe(false)
      const notes = saved.studentNotes.filter((note) => note.kind === 'teacher-left-moved')
      expect(notes.map((note) => [note.studentName, note.dateKey, note.slotNumber, note.detail, note.formerTeacherName])).toEqual([['三浦', DATE, 5, '4', '佐藤']])
      expect(buildTemplateDiffStudentNoteLines(notes)).toEqual([
        'テンプレの生徒・講師の扱いの理由:',
        '・10/7 5限 三浦（数）: 講師が替わったので（テンプレのこのコマに講師 佐藤 がいません）、手で置いたこの生徒をテンプレが使わない机 4 へ移します（講師なし。講師を付けてください）。',
      ])
      // 確認画面の詳細（試し実行の studentNotes をそのまま渡す）にも出る
      expect(buildTemplateDiffStudentNoteLines(saved.studentNotes).some((line) => line.includes('三浦（数）') && line.includes('机 4 へ移します'))).toBe(true)
    })

    it('(b) メモ・出欠記録も同じく下の空き机へ（講師なし）', () => {
      for (const mark of [handMemo, handRecord]) {
        const week = withDesk(boardOf(rowsOf(CURRENT)), 2, mark)
        const { cell } = saveWith(week, [['t1', 'sA'], ['t2', 'sB'], ['t4', ''], ['', '']])
        expect(cell.desks.map((desk) => desk.teacher)).toEqual(['田中', '鈴木', '高橋', ''])
        expect(cell.desks.map((desk) => memos(desk.memoSlots).length + statusKinds(desk.statusSlots).length)).toEqual([0, 0, 0, 1])
      }
    })

    // (c) 一時的に講師を手で替えた机（鈴木 → 高橋・テンプレの授業 B と手入力の M）。机の講師は、机のテンプレの授業が保存前のテンプレで乗っていた机の講師（鈴木）。
    const replacedBySuzukiDesk = (declined: boolean) => (desk: DeskCell): DeskCell => ({
      ...desk, teacher: '高橋', manualTeacher: true, teacherAssignmentSource: 'manual-replaced', teacherAssignmentTeacherId: 't4',
      ...(declined ? { templateTeacherDeclined: { teacher: '鈴木', teacherId: 't2', adopted: { teacher: '高橋', teacherId: 't4' } } } : {}),
      lesson: { ...desk.lesson!, studentSlots: [desk.lesson!.studentSlots[0], entry('sM', { lessonType: 'makeup', makeupSourceDate: '2026-09-30' })] },
    })
    it('(c) 一時的に講師を手で替えた机 → 元のテンプレの講師（鈴木）の新しい机へ移り、講師欄は 2 行（上＝鈴木／下＝高橋）。手入力の M はその机', () => {
      const week = withDesk(boardOf(rowsOf(CURRENT)), 1, replacedBySuzukiDesk(false))
      // 新テンプレ: 机1=田中(A)・机2=佐藤(講師だけ)・机3=鈴木(B)
      const { cell, lowerOf } = saveWith(week, [['t1', 'sA'], ['t3', ''], ['t2', 'sB'], ['', '']])
      expect(cell.desks.map((desk) => desk.teacher)).toEqual(['田中', '佐藤', '鈴木', ''])
      expect(lowerOf(2)?.teacher?.teacher).toBe('高橋')
      expect([...liveIds(cell.desks[2].lesson), ...liveIds(lowerOf(2)?.lesson)]).toContain('sM')
      expect(liveIds(cell.desks[1].lesson)).toEqual([])
      expect(lowerOf(1)).toBeUndefined()
      expect(cell.desks.filter((desk) => desk.teacher === '高橋')).toHaveLength(0)
    })
    it('(c) 下段（手入力）の講師を採用済み（templateTeacherDeclined）の机 → 鈴木の新しい机へ移り、講師欄は高橋の 1 行のまま', () => {
      const week = withDesk(boardOf(rowsOf(CURRENT)), 1, replacedBySuzukiDesk(true))
      const { saved, cell } = saveWith(week, [['t1', 'sA'], ['t3', ''], ['t2', 'sB'], ['', '']])
      expect(saved.nextPendingDesks).toEqual({})
      expect(cell.desks.map((desk) => desk.teacher)).toEqual(['田中', '佐藤', '高橋', ''])
      expect(liveIds(cell.desks[2].lesson)).toEqual(['sB', 'sM'])
    })

    it('(d) 手置き講師の机で元のテンプレの講師（鈴木）が新テンプレからいなくなった → 手置き講師ごとテンプレが使わない一番若い机（机3）へ', () => {
      const week = withDesk(boardOf(rowsOf(CURRENT)), 1, replacedBySuzukiDesk(false))
      // 新テンプレ: 机1=田中(A)・机2=佐藤(講師だけ)・机3/机4=空（鈴木と B を外した）
      const { saved, cell } = saveWith(week, [['t1', 'sA'], ['t3', ''], ['', ''], ['', '']])
      expect(saved.nextPendingDesks).toEqual({})
      expect(cell.desks.map((desk) => desk.teacher)).toEqual(['田中', '佐藤', '高橋', ''])
      expect([cell.desks[2].manualTeacher, cell.desks[2].teacherAssignmentSource]).toEqual([true, 'manual-replaced'])
      expect(cell.desks.map((desk) => liveIds(desk.lesson))).toEqual([['sA'], [], ['sM'], []])
      const notes = saved.studentNotes.filter((note) => note.kind === 'teacher-left-moved')
      expect(notes.map((note) => [note.studentName, note.detail, note.formerTeacherName, note.movedTeacherName])).toEqual([['三浦', '3', '鈴木', '高橋']])
      expect(buildTemplateDiffStudentNoteLines(notes)).toEqual([
        'テンプレの生徒・講師の扱いの理由:',
        '・10/7 5限 三浦（数）: 講師が替わったので（テンプレのこのコマに講師 鈴木 がいません）、手で置いたこの生徒をテンプレが使わない机 3 へ、手で置いた講師 高橋 と一緒に移します。',
      ])
    })

    // M-2（regression-reviewer 2026-11-10）: どちらにも空きが無く残った机へ入るとき（別の講師の机になりうる）は、確認画面に「空いた机が無いので机 N（講師 X の机）に入ります」を必ず出す。
    it('(e) テンプレが使わない机が無い → 今の番号に残る（テンプレの講師の机・テンプレ机は講師だけなので 1 行）。確認画面に「空いた机が無いので机 3（講師 高橋 の机）に入ります」', () => {
      const current3 = templateOf4('2026-09-02', [['t1', 'sA'], ['t2', 'sB'], ['t3', '']])
      const week = withDesk(boardOf(rowsOf(current3), settings4({ deskCount: 3 })), 2, handStudent)
      const savedTemplate = templateOf4(DATE, [['t1', 'sA'], ['t2', 'sB'], ['t4', '']])
      const classroom = settings4({ templateFreezeBeforeDate: DATE, deskCount: 3, regularLessonTemplate: savedTemplate, regularLessonTemplateHistory: [current3, savedTemplate] })
      const { saved } = saveAndRemerge(week, rowsOf(savedTemplate), { classroom, previousRows: rowsOf(current3), previousHistory: [current3] })
      const cell = saved.nextWeeks.flat().find((item) => item.id === CELL)!
      expect(cell.desks.map((desk) => desk.teacher)).toEqual(['田中', '鈴木', '高橋'])
      expect(cell.desks.map((desk) => liveIds(desk.lesson))).toEqual([['sA'], ['sB'], ['sM']])
      expect(saved.studentNotes.filter((note) => note.kind === 'teacher-left-moved')).toEqual([])
      expect(buildTemplateDiffStudentNoteLines(saved.studentNotes.filter((note) => note.kind === 'teacher-left-no-desk'))).toEqual([
        'テンプレの生徒・講師の扱いの理由:',
        '・10/7 5限 三浦（数）: 講師が替わりましたが（テンプレのこのコマに講師 佐藤 がいません）、空いた机が無いので机 3（講師 高橋 の机）に入ります。',
      ])
    })

    it('(e) PROBE-P2: 空き机が無く、今の番号も講師の机に取られる → 残った机（講師 高橋 の机）へ入り、確認画面に必ず出す', () => {
      const current3 = templateOf4('2026-09-02', [['t1', 'sA'], ['t2', 'sB'], ['t3', '']])
      const week = withDesk(boardOf(rowsOf(current3), settings4({ deskCount: 3 })), 2, handStudent)
      // 新テンプレ: 机1=高橋(講師だけ)・机2=田中(A)・机3=鈴木(B)（佐藤を外した・机は全部テンプレが使う）
      const savedTemplate = templateOf4(DATE, [['t4', ''], ['t1', 'sA'], ['t2', 'sB']])
      const classroom = settings4({ templateFreezeBeforeDate: DATE, deskCount: 3, regularLessonTemplate: savedTemplate, regularLessonTemplateHistory: [current3, savedTemplate] })
      const { saved } = saveAndRemerge(week, rowsOf(savedTemplate), { classroom, previousRows: rowsOf(current3), previousHistory: [current3] })
      const cell = saved.nextWeeks.flat().find((item) => item.id === CELL)!
      expect(cell.desks.map((desk) => desk.teacher)).toEqual(['高橋', '田中', '鈴木'])
      expect(cell.desks.map((desk) => liveIds(desk.lesson))).toEqual([['sM'], ['sA'], ['sB']])
      const notes = saved.studentNotes.filter((note) => note.kind === 'teacher-left-no-desk')
      expect(notes.map((note) => [note.studentName, note.detail, note.formerTeacherName, note.deskTeacherName])).toEqual([['三浦', '1', '佐藤', '高橋']])
      expect(buildTemplateDiffStudentNoteLines(notes)[1]).toContain('空いた机が無いので机 1（講師 高橋 の机）に入ります')
    })

    // PROBE-P5（regression-reviewer 2026-11-10）: 机1=田中・机2=鈴木・机3=佐藤。新テンプレは田中を机4 へ移し、鈴木を外す。鈴木の机の手入力は
    // 「テンプレが使う最後の机より下」の空き机へ（上の空き机へは入れない）。盤面の管理セルは机を詰めるので、上に空きの出る形は単体テストで固定する。
    it('(b) PROBE-P5: 講師がいなくなった机の手入力は、テンプレが使う最後の机より下の空き机へ', () => {
      const s5 = settings4({ deskCount: 5 })
      const current5 = templateOf4('2026-09-02', [['t1', 'sA'], ['t2', 'sB'], ['t3', 'sC'], ['', ''], ['', '']])
      const week = withDesk(boardOf(rowsOf(current5), s5), 1, (desk) => ({ ...desk, lesson: { ...desk.lesson!, studentSlots: [desk.lesson!.studentSlots[0], entry('sM', { lessonType: 'makeup', makeupSourceDate: '2026-09-30' })] } }))
      const savedTemplate = templateOf4(DATE, [['', ''], ['', ''], ['t3', 'sC'], ['t1', 'sA'], ['', '']])
      const classroom = settings4({ deskCount: 5, templateFreezeBeforeDate: DATE, regularLessonTemplate: savedTemplate, regularLessonTemplateHistory: [current5, savedTemplate] })
      const { saved } = saveAndRemerge(week, rowsOf(savedTemplate), { classroom, previousRows: rowsOf(current5), previousHistory: [current5] })
      const cell = saved.nextWeeks.flat().find((item) => item.id === CELL)!
      const lastTemplateDesk = Math.max(...cell.desks.map((desk, index) => (desk.teacher || liveIds(desk.lesson).some((id) => id !== 'sM') ? index : -1)))
      const handIndex = cell.desks.findIndex((desk) => liveIds(desk.lesson).includes('sM'))
      expect(handIndex).toBeGreaterThan(lastTemplateDesk)
      expect(cell.desks[handIndex].teacher).toBe('')
      expect(cell.desks.some((desk) => desk.teacher === '鈴木')).toBe(false)
    })

    // M-3（regression-reviewer 2026-11-10・PROBE-P1）: 講師名を固定しただけの机（手置き講師で、机のテンプレの授業の手がかりが無い）は、その講師が新テンプレの
    // 同じコマにいればその講師の机へついて行く。取り残すと、テンプレの佐藤の机は「同じ講師が先にある」で講師が置かれず、講師欄が空の机が残っていた。
    it('(a) PROBE-P1: 講師名を固定しただけの机（佐藤＋手入力の M）は新テンプレの佐藤の机へ。講師欄が空の机が残らない', () => {
      const week = withDesk(boardOf(rowsOf(CURRENT)), 2, (desk) => ({ ...handStudent(desk), manualTeacher: true }))
      const { saved, cell } = saveWith(week, [['t3', ''], ['t2', 'sB'], ['t1', 'sA'], ['', '']])
      expect(saved.nextPendingDesks).toEqual({})
      expect(cell.desks.map((desk) => desk.teacher)).toEqual(['佐藤', '鈴木', '田中', ''])
      expect(cell.desks.map((desk) => liveIds(desk.lesson))).toEqual([['sM'], ['sB'], ['sA'], []])
      expect(cell.desks[0].manualTeacher).toBe(true)
      expect(cell.desks.filter((desk) => desk.teacher === '佐藤')).toHaveLength(1)
    })

    it('(f) テンプレを変えずに保存 → 並べ替えていないコマは参照ごとそのまま・手入力は講師の机（v1.5.715 と同じ）', () => {
      const week = withDesk(boardOf(rowsOf(CURRENT)), 2, handStudent)
      const { saved, cell } = saveWith(week, [['t1', 'sA'], ['t2', 'sB'], ['t3', ''], ['', '']])
      expect(saved.nextPendingDesks).toEqual({})
      expect(cell.desks.map((desk) => desk.teacher)).toEqual(['田中', '鈴木', '佐藤', ''])
      expect(cell.desks.map((desk) => liveIds(desk.lesson))).toEqual([['sA'], ['sB'], ['sM'], []])
    })

    it('(g) 新テンプレの並びに既にあるコマ（講師の位置が新テンプレどおり）は参照ごと不変（INV-10）', () => {
      const nextRows = rowsOf(templateOf4(DATE, [['t3', ''], ['t2', 'sB'], ['t1', 'sA'], ['', '']]))
      const anchorCell = boardOf(rowsOf(CURRENT)).find((cell) => cell.id === CELL)!
      const nextCell = boardOf(nextRows).find((cell) => cell.id === CELL)!
      // 盤面は新テンプレの並び（佐藤の机に手入力・手入力だけの机は机 4）
      const boardCell = withDesk(withDesk(boardOf(nextRows), 0, handStudent), 3, handMemo).find((cell) => cell.id === CELL)!
      expect(restoreTemplateDeskOrder(boardCell, anchorCell.desks, { usedDesks: nextCell.desks })).toBe(boardCell)
    })

    it('(h) 保留（2 行）の机は動かない（講師の机番号が変わっても位置・机 ID・中身はそのまま）', () => {
      const nextCell = boardOf(rowsOf(templateOf4(DATE, [['t3', ''], ['t2', 'sB'], ['t1', 'sA'], ['', '']]))).find((cell) => cell.id === CELL)!
      const anchorCell = boardOf(rowsOf(CURRENT)).find((cell) => cell.id === CELL)!
      const boardCell = withDesk(boardOf(rowsOf(CURRENT)), 2, handStudent).find((cell) => cell.id === CELL)!
      const locked = restoreTemplateDeskOrder(boardCell, anchorCell.desks, { usedDesks: nextCell.desks, lockedDeskIds: new Set([boardCell.desks[2].id]) })
      expect(locked.desks[2]).toBe(boardCell.desks[2])
      // 保留が無ければ佐藤の机（手入力つき）は机 1 へ移る（ガードが効いている証拠）
      const free = restoreTemplateDeskOrder(boardCell, anchorCell.desks, { usedDesks: nextCell.desks })
      expect(free.desks[0].lesson).toBe(boardCell.desks[2].lesson)
    })

    it('(i) 保存の結果をもう一度同じテンプレで保存しても変わらない（再マージ 2 回の不動点は saveAndRemerge が見る）', () => {
      const week = withDesk(boardOf(rowsOf(CURRENT)), 2, handStudent)
      const nextDesks: Array<[string, string]> = [['t4', ''], ['t2', 'sB'], ['t1', 'sA'], ['', '']]
      const first = saveWith(week, nextDesks)
      expect(first.cell.desks.map((desk) => liveIds(desk.lesson))).toEqual([[], ['sB'], ['sA'], ['sM']])
      // 2 回目の保存: 保存前のテンプレ＝1 回目に保存した版
      const again = computeTemplateDiffApplyForBoard({ scheduleCountAdjustments: [],
        weeks: first.saved.nextWeeks, classroomSettings: first.classroom, teachers: teacherRows, students: studentRows, regularLessons: rowsOf(first.savedTemplate),
        effectiveStartDate: DATE, suppressedRegularLessonOccurrences: [], templatePendingDesks: first.saved.nextPendingDesks, createdAt: '2026-09-29T11:00:00.000Z', manualMakeupAdjustments: {},
        previousRegularLessons: rowsOf(first.savedTemplate), previousRegularLessonTemplateHistory: [CURRENT, first.savedTemplate],
      })
      const cellAgain = again.nextWeeks.flat().find((item) => item.id === CELL)!
      expect(contentOf(cellAgain)).toEqual(contentOf(first.cell))
      expect(again.studentNotes.filter((note) => note.kind === 'teacher-left-moved')).toEqual([])
    })

    it('(j) 講師の机番号の入れ替えに、未来の反映日の版（v1.5.715 の形）が重なっても、手入力はその日に効いていた版の講師について行く', () => {
      // 保存済みの未来版（2027/2/1〜）: さらに別の並び（佐藤が机4）。基準に未来版を使うと佐藤の机が見つからず手入力が取り残される。
      const FUTURE = templateOf4('2027-02-01', [['t2', 'sB'], ['t1', 'sA'], ['', ''], ['t3', '']])
      const week = withDesk(boardOf(rowsOf(CURRENT)), 2, handStudent)
      const savedTemplate = templateOf4(DATE, [['t3', ''], ['t2', 'sB'], ['t1', 'sA'], ['', '']])
      const classroom = settings4({ templateFreezeBeforeDate: DATE, regularLessonTemplate: savedTemplate, regularLessonTemplateHistory: [CURRENT, savedTemplate] })
      const { saved } = saveAndRemerge(week, rowsOf(savedTemplate), { classroom, previousRows: rowsOf(FUTURE), previousHistory: [CURRENT, FUTURE] })
      const cell = saved.nextWeeks.flat().find((item) => item.id === CELL)!
      expect(saved.nextPendingDesks).toEqual({})
      expect(cell.desks.map((desk) => desk.teacher)).toEqual(['佐藤', '鈴木', '田中', ''])
      expect(cell.desks.map((desk) => liveIds(desk.lesson))).toEqual([['sM'], ['sB'], ['sA'], []])
    })

    // 2026-11-10（オーナー決定・§9-1 の改定・緑が丘の報告「テンプレで入れた先生が消えちゃう」・spec §2-3）: 手で置いた講師 X の机 A があり、テンプレが同じコマの別の机 B に X を置くとき、
    // 同じ講師として A を手入力ごと B へ合流させる（講師欄は X の 1 行・B のテンプレの生徒は置く）。旧「手入力が勝つ＝B に X を置かない」は、B のテンプレの生徒が講師なし（赤字）になるため取り消し。
    // 対象は机のテンプレの授業の手がかりが無い手置き講師の机（手置き・QR・名前を固定しただけ）。別の講師 W の授業に X を入れた机は W について行く（§9-15 のまま）。
    describe('手で置いた講師 X × テンプレの別の机の X → 同じ講師として合流（§9-1 の改定）', () => {
      // 新テンプレ: 机1=田中(A)・机2=鈴木(B)・机3=高橋(C)・机4=空（佐藤を外し、高橋＋C を机3 に置く）
      const NEXT_TAKAHASHI: Array<[string, string]> = [['t1', 'sA'], ['t2', 'sB'], ['t4', 'sC'], ['', '']]
      const handPlacedTakahashi = (lesson: DeskCell['lesson'], extra: Partial<DeskCell> = {}) => (desk: DeskCell): DeskCell => ({
        ...desk, teacher: '高橋', manualTeacher: true, teacherAssignmentSource: 'manual', teacherAssignmentTeacherId: 't4', lesson, ...extra,
      })
      const noTeacherlessDeskWithStudents = (cell: SlotCell) => expect(cell.desks.filter((desk) => !desk.teacher && liveIds(desk.lesson).length > 0)).toEqual([])

      it('形 1（11/19 4限の型）: 手置きの高橋の机（テンプレ由来の C・管理授業でない授業）→ テンプレの高橋の机（机3）へ合流。講師欄は高橋の 1 行・C は 1 か所・講師なしの机が残らない', () => {
        const week = withDesk(boardOf(rowsOf(CURRENT)), 3, handPlacedTakahashi({ id: 'moved_sC_2026-10-07', studentSlots: [entry('sC', { origin: 'template' }), null] }))
        const { saved, cell, lowerOf } = saveWith(week, NEXT_TAKAHASHI)
        expect(saved.nextPendingDesks).toEqual({})
        expect(cell.desks.map((desk) => desk.teacher)).toEqual(['田中', '鈴木', '高橋', ''])
        expect(cell.desks.map((desk) => liveIds(desk.lesson))).toEqual([['sA'], ['sB'], ['sC'], []])
        expect(cell.desks[2].manualTeacher).toBe(true)
        expect(lowerOf(2)).toBeUndefined()
        expect(cell.desks[2].templateTeacherDeclined).toBeUndefined()
        noTeacherlessDeskWithStudents(cell)
        expect(saved.studentNotes.filter((note) => note.kind === 'teacher-elsewhere')).toEqual([])
      })

      it('形 2（11/19 3限の型）: 手置きの高橋の机に手入力の振替 M → テンプレの高橋の机（机3）へ合流。M は高橋の机・講師欄は 1 行・講師なしの机が残らない', () => {
        const week = withDesk(boardOf(rowsOf(CURRENT)), 3, handPlacedTakahashi({ id: 'hand', studentSlots: [null, entry('sM', { lessonType: 'makeup', makeupSourceDate: '2026-09-30' })] }))
        const { saved, cell, lowerOf } = saveWith(week, NEXT_TAKAHASHI)
        expect(saved.nextPendingDesks).toEqual({})
        expect(cell.desks.map((desk) => desk.teacher)).toEqual(['田中', '鈴木', '高橋', ''])
        expect(cell.desks.map((desk) => liveIds(desk.lesson))).toEqual([['sA'], ['sB'], ['sC', 'sM'], []])
        expect(lowerOf(2)).toBeUndefined()
        noTeacherlessDeskWithStudents(cell)
        expect(saved.studentNotes.filter((note) => note.kind === 'teacher-elsewhere')).toEqual([])
      })

      it('形 2（席がぶつかる）: 手入力の M がテンプレの C と同じ席 → 席だけ 2 行（講師欄は高橋の 1 行のまま）', () => {
        const week = withDesk(boardOf(rowsOf(CURRENT)), 3, handPlacedTakahashi({ id: 'hand', studentSlots: [entry('sM', { lessonType: 'makeup', makeupSourceDate: '2026-09-30' }), null] }))
        const { cell, lowerOf } = saveWith(week, [['t1', 'sA'], ['t2', 'sB'], ['t4', 'sC'], ['', '']])
        expect(cell.desks.map((desk) => desk.teacher)).toEqual(['田中', '鈴木', '高橋', ''])
        expect([...liveIds(cell.desks[2].lesson), ...liveIds(lowerOf(2)?.lesson)].sort()).toEqual(['sC', 'sM'])
        expect(lowerOf(2)?.teacher).toBeUndefined()
        expect(cell.desks.filter((desk) => desk.teacher === '高橋')).toHaveLength(1)
        noTeacherlessDeskWithStudents(cell)
      })

      it('形 3（11/16 5限の型）: 今の番号に同じ講師のテンプレの机がある手置きの佐藤の机は動かない（ほかの机が動いても・講師の削除記録の机があっても）。佐藤は 1 行・C は佐藤の机', () => {
        // 盤面: 机3=手置きの佐藤（テンプレ由来の C・管理授業でない授業）・机4=講師の削除記録（高橋＝新テンプレにいない）
        const week = withDesk(withDesk(boardOf(rowsOf(CURRENT)), 2, (desk) => ({ ...desk, manualTeacher: true, teacherAssignmentSource: 'manual', teacherAssignmentTeacherId: 't3', lesson: { id: 'moved_sC_2026-10-07', studentSlots: [entry('sC', { origin: 'template' }), null] } })), 3,
          (desk) => ({ ...desk, teacher: '', manualTeacher: true, teacherAssignmentSource: 'deleted', teacherAssignmentTeacherId: 't4' }))
        // 新テンプレ: 机1=鈴木(B)・机2=田中(A)（入れ替え）・机3=佐藤(C)・机4=空
        const { saved, cell } = saveWith(week, [['t2', 'sB'], ['t1', 'sA'], ['t3', 'sC'], ['', '']])
        expect(saved.nextPendingDesks).toEqual({})
        expect(cell.desks.map((desk) => desk.teacher)).toEqual(['鈴木', '田中', '佐藤', ''])
        expect(cell.desks.map((desk) => liveIds(desk.lesson))).toEqual([['sB'], ['sA'], ['sC'], []])
        expect(cell.desks[2].manualTeacher).toBe(true)
        noTeacherlessDeskWithStudents(cell)
      })

      it('形 3 の並べ直し単体: 今の番号に同じ講師のテンプレの机がある手置き講師の机は、その番号のまま（押し出されない）', () => {
        const nextCell = boardOf(rowsOf(templateOf4(DATE, [['t2', 'sB'], ['t1', 'sA'], ['t3', 'sC'], ['', '']]))).find((item) => item.id === CELL)!
        const anchorCell = boardOf(rowsOf(CURRENT)).find((item) => item.id === CELL)!
        const boardCell = withDesk(boardOf(rowsOf(CURRENT)), 2, (desk) => ({ ...desk, manualTeacher: true, teacherAssignmentSource: 'manual', lesson: { id: 'moved_sC_2026-10-07', studentSlots: [entry('sC', { origin: 'template' }), null] } })).find((item) => item.id === CELL)!
        const restored = restoreTemplateDeskOrder(boardCell, anchorCell.desks, { usedDesks: nextCell.desks })
        expect(restored.desks[2].lesson).toBe(boardCell.desks[2].lesson)
        expect(restored.desks.map((desk) => desk.teacher)).toEqual(['鈴木', '田中', '佐藤', ''])
      })

      it('QR で自動で入った講師（schedule-registration）も合流する: 高橋＋講習の M → テンプレの高橋の机（机3）。講師欄は 1 行・講師なしの机が残らない', () => {
        const week = withDesk(boardOf(rowsOf(CURRENT)), 3, handPlacedTakahashi(
          { id: 'special_hand', studentSlots: [null, entry('sM', { lessonType: 'special', specialSessionId: 'ss1', specialStockSource: 'session' })] },
          { teacherAssignmentSource: 'schedule-registration', teacherAssignmentSessionId: 'ss1' },
        ))
        const { saved, cell, lowerOf } = saveWith(week, NEXT_TAKAHASHI)
        expect(saved.nextPendingDesks).toEqual({})
        expect(cell.desks.map((desk) => desk.teacher)).toEqual(['田中', '鈴木', '高橋', ''])
        expect(cell.desks.map((desk) => liveIds(desk.lesson))).toEqual([['sA'], ['sB'], ['sC', 'sM'], []])
        expect(lowerOf(2)).toBeUndefined()
        noTeacherlessDeskWithStudents(cell)
      })

      it('ガード（§9-15 のまま）: 別の講師（鈴木）のテンプレの授業に高橋を入れた机は鈴木について行き、高橋のまま 1 行（テンプレの別の机の高橋は置かない）', () => {
        const week = withDesk(boardOf(rowsOf(CURRENT)), 1, (desk) => ({
          ...desk, teacher: '高橋', manualTeacher: true, teacherAssignmentSource: 'manual-replaced', teacherAssignmentTeacherId: 't4',
          lesson: { ...desk.lesson!, studentSlots: [desk.lesson!.studentSlots[0], entry('sM', { lessonType: 'makeup', makeupSourceDate: '2026-09-30' })] },
        }))
        // 新テンプレ: 机1=田中(A)・机2=高橋(講師だけ)・机3=鈴木(B)
        const { saved, cell } = saveWith(week, [['t1', 'sA'], ['t4', ''], ['t2', 'sB'], ['', '']])
        expect(saved.nextPendingDesks).toEqual({})
        expect(cell.desks.map((desk) => desk.teacher)).toEqual(['田中', '', '高橋', ''])
        expect(cell.desks.map((desk) => liveIds(desk.lesson))).toEqual([['sA'], [], ['sB', 'sM'], []])
        expect(cell.desks.filter((desk) => desk.teacher === '高橋')).toHaveLength(1)
      })

      // 2026-11-11 オーナー決定（§9-23・Issue #84・画面の自動巡回の所見 A・日大前の 29 机の型）: 別の講師 W（鈴木）の授業に手で X（高橋）を入れた机で、W が新しいテンプレの
      // そのコマにいなくて X がいる → X の新しいテンプレの机へ合流する。改定前は W がいない机として高橋だけ下の空き机へ移り、テンプレの B が講師なし（赤字）で残っていた。
      describe('Issue #84: 鈴木の授業に手で入れた高橋 × 新テンプレは鈴木を外し高橋に B → 高橋の机へ合流（§9-23）', () => {
        const replacedOnSuzuki = (extra: (desk: DeskCell) => Partial<DeskCell> = () => ({})) => (desk: DeskCell): DeskCell => ({
          ...desk, teacher: '高橋', manualTeacher: true, teacherAssignmentSource: 'manual-replaced', teacherAssignmentTeacherId: 't4', ...extra(desk),
        })
        const withHandM = (desk: DeskCell): Partial<DeskCell> => ({ lesson: { ...desk.lesson!, studentSlots: [desk.lesson!.studentSlots[0], entry('sM', { lessonType: 'makeup', makeupSourceDate: '2026-09-30' })] } })

        it.each([
          ['同じ机番号（机2）・手入力なし', [['t1', 'sA'], ['t4', 'sB'], ['t3', ''], ['', '']] as Array<[string, string]>, () => ({}), ['田中', '高橋', '佐藤', ''], [['sA'], ['sB'], [], []]],
          ['同じ机番号（机2）・手入力の M', [['t1', 'sA'], ['t4', 'sB'], ['t3', ''], ['', '']] as Array<[string, string]>, withHandM, ['田中', '高橋', '佐藤', ''], [['sA'], ['sB', 'sM'], [], []]],
          ['別の机（机3）・手入力の M', [['t1', 'sA'], ['t3', ''], ['t4', 'sB'], ['', '']] as Array<[string, string]>, withHandM, ['田中', '佐藤', '高橋', ''], [['sA'], [], ['sB', 'sM'], []]],
        ] as const)('%s → 高橋は 1 机（青字のまま）・B は高橋の机・講師なしの机が残らない・確認画面に新しい知らせは出ない・同じテンプレで再保存しても同じ（INV-03）', (_label, nextDesks, extra, teachers, ids) => {
          const week = withDesk(boardOf(rowsOf(CURRENT)), 1, replacedOnSuzuki(extra))
          const first = saveWith(week, [...nextDesks])
          const { saved, cell } = first
          expect(saved.nextPendingDesks).toEqual({})
          expect(cell.desks.map((desk) => desk.teacher)).toEqual(teachers)
          expect(cell.desks.map((desk) => liveIds(desk.lesson))).toEqual(ids)
          const takahashi = cell.desks.find((desk) => desk.teacher === '高橋')!
          expect(takahashi.manualTeacher).toBe(true)
          expect(cell.desks.filter((desk) => desk.teacher === '高橋')).toHaveLength(1)
          noTeacherlessDeskWithStudents(cell)
          expect(saved.studentNotes.filter((note) => note.kind === 'teacher-left-moved' || note.kind === 'teacher-elsewhere' || note.kind === 'teacher-kept')).toEqual([])
          // 同じテンプレでもう一度保存（保存前のテンプレ＝1 回目に保存した版）→ 盤面は変わらない
          const again = computeTemplateDiffApplyForBoard({ scheduleCountAdjustments: [],
            weeks: saved.nextWeeks, classroomSettings: first.classroom, teachers: teacherRows, students: studentRows, regularLessons: rowsOf(first.savedTemplate),
            effectiveStartDate: DATE, suppressedRegularLessonOccurrences: [], templatePendingDesks: saved.nextPendingDesks, createdAt: '2026-09-29T11:00:00.000Z', manualMakeupAdjustments: {},
            previousRegularLessons: rowsOf(first.savedTemplate), previousRegularLessonTemplateHistory: [CURRENT, first.savedTemplate],
          })
          expect(contentOf(again.nextWeeks.flat().find((item) => item.id === CELL)!)).toEqual(contentOf(cell))
          expect(again.studentNotes.filter((note) => note.kind === 'teacher-left-moved')).toEqual([])
        })

        it('鈴木も高橋も新テンプレにいない → 今までどおり手置きの高橋ごと下の空き机へ（確認画面に「移した」の行が出る）', () => {
          const week = withDesk(boardOf(rowsOf(CURRENT)), 1, replacedOnSuzuki(withHandM))
          const { saved, cell } = saveWith(week, [['t1', 'sA'], ['t3', ''], ['', ''], ['', '']])
          expect(cell.desks.map((desk) => desk.teacher)).toEqual(['田中', '佐藤', '高橋', ''])
          expect(liveIds(cell.desks[2].lesson)).toEqual(['sM'])
          expect(saved.studentNotes.filter((note) => note.kind === 'teacher-left-moved')).toHaveLength(1)
        })

        // 追加 1（2026-11-11 主セッションの裁定・§9-15 の例外・日大前 11/19・11/26 木 3限の型）: 新テンプレが高橋の机に机 A のテンプレの生徒 B を持たせている
        // → 鈴木が居ても高橋の机へ合流する。鈴木は鈴木の机（新しい生徒 C）に置かれる。改定前は机 A が鈴木の番号へ行き、高橋が C を受け持ち、B は講師なしになっていた。
        it('(0) 鈴木が居て、新テンプレの高橋の机（机4）に B → 高橋の机へ合流。鈴木は机2 に C と置かれる・講師なしの机なし・同じテンプレで再保存しても同じ（INV-03）', () => {
          const week = withDesk(boardOf(rowsOf(CURRENT)), 1, replacedOnSuzuki(withHandM))
          const first = saveWith(week, [['t1', 'sA'], ['t2', 'sC'], ['t3', ''], ['t4', 'sB']])
          const { saved, cell } = first
          expect(saved.nextPendingDesks).toEqual({})
          expect(cell.desks.map((desk) => desk.teacher)).toEqual(['田中', '鈴木', '佐藤', '高橋'])
          expect(cell.desks.map((desk) => liveIds(desk.lesson))).toEqual([['sA'], ['sC'], [], ['sB', 'sM']])
          expect(cell.desks[3].manualTeacher).toBe(true)
          expect(cell.desks.filter((desk) => desk.teacher === '高橋')).toHaveLength(1)
          noTeacherlessDeskWithStudents(cell)
          expect(saved.studentNotes.filter((note) => note.kind === 'teacher-left-moved' || note.kind === 'teacher-elsewhere' || note.kind === 'teacher-kept')).toEqual([])
          const again = computeTemplateDiffApplyForBoard({ scheduleCountAdjustments: [],
            weeks: saved.nextWeeks, classroomSettings: first.classroom, teachers: teacherRows, students: studentRows, regularLessons: rowsOf(first.savedTemplate),
            effectiveStartDate: DATE, suppressedRegularLessonOccurrences: [], templatePendingDesks: saved.nextPendingDesks, createdAt: '2026-09-29T11:00:00.000Z', manualMakeupAdjustments: {},
            previousRegularLessons: rowsOf(first.savedTemplate), previousRegularLessonTemplateHistory: [CURRENT, first.savedTemplate],
          })
          expect(contentOf(again.nextWeeks.flat().find((item) => item.id === CELL)!)).toEqual(contentOf(cell))
        })

        it('(0 の裏・§9-15 のまま) 鈴木が居て、新テンプレの高橋の机は別の生徒 C → 鈴木について行く（高橋は鈴木の机で B・M と 1 行）', () => {
          const week = withDesk(boardOf(rowsOf(CURRENT)), 1, replacedOnSuzuki(withHandM))
          const { saved, cell } = saveWith(week, [['t1', 'sA'], ['t4', 'sC'], ['t2', 'sB'], ['', '']])
          expect(saved.nextPendingDesks).toEqual({})
          expect(cell.desks.map((desk) => desk.teacher)).toEqual(['田中', '', '高橋', ''])
          expect(cell.desks.map((desk) => liveIds(desk.lesson))).toEqual([['sA'], ['sC'], ['sB', 'sM'], []])
          // 追加 2（2026-11-11 レビュー）: §9-15 どおり C の机は講師なしで残るので、その理由を確認の画面に出す（赤字の机が黙って残らない）
          expect(saved.studentNotes.filter((note) => note.kind === 'teacher-elsewhere' || note.kind === 'teacher-kept').length).toBeGreaterThan(0)
          // 追加 3（2026-11-11 レビュー）: 今のコードが出す理由の行に絞る。C の机（机2＝新テンプレの高橋の机）に高橋を置かない理由「高橋は机3 にいる」（teacher-elsewhere）と、
          // 鈴木の机（机3）に鈴木を置かず手置きの高橋を残す理由（teacher-kept）のちょうど 2 件。
          expect(saved.studentNotes.filter((note) => note.kind === 'teacher-elsewhere' || note.kind === 'teacher-kept').map((note) => [note.kind, note.studentName, note.detail]))
            .toEqual([['teacher-elsewhere', '高橋', '3'], ['teacher-kept', '鈴木', '高橋']])
        })

        // 追加 2（2026-11-11 レビュー）: 机 A のテンプレの生徒 2 人（B・C）が、新テンプレで高橋（B）と鈴木（C）に分かれる → 高橋の机へ合流し、C は鈴木の机に置かれる（本番の経路）。
        it('(0) 机 A の B・C が新テンプレで高橋（B・机4）と鈴木（C・机2）に分かれる → 高橋＋B・鈴木＋C・講師なしの机なし・保留 0・知らせ 0・同じテンプレで再保存しても同じ（INV-03）', () => {
          const CURRENT2 = templateOf4('2026-09-02', [['t1', 'sA'], ['t2', 'sB', 'sC'], ['t3', ''], ['', '']])
          const week = withDesk(boardOf(rowsOf(CURRENT2)), 1, replacedOnSuzuki())
          expect(liveIds(week.find((item) => item.id === CELL)!.desks[1].lesson)).toEqual(['sB', 'sC'])
          const savedTemplate = templateOf4(DATE, [['t1', 'sA'], ['t2', 'sC'], ['t3', ''], ['t4', 'sB']])
          const classroom = settings4({ templateFreezeBeforeDate: DATE, regularLessonTemplate: savedTemplate, regularLessonTemplateHistory: [CURRENT2, savedTemplate] })
          const { saved } = saveAndRemerge(week, rowsOf(savedTemplate), { classroom, previousRows: rowsOf(CURRENT2), previousHistory: [CURRENT2] })
          const cell = saved.nextWeeks.flat().find((item) => item.id === CELL)!
          expect(saved.nextPendingDesks).toEqual({})
          expect(cell.desks.map((desk) => desk.teacher)).toEqual(['田中', '鈴木', '佐藤', '高橋'])
          expect(cell.desks.map((desk) => liveIds(desk.lesson))).toEqual([['sA'], ['sC'], [], ['sB']])
          expect(cell.desks[3].manualTeacher).toBe(true)
          expect(cell.desks.filter((desk) => desk.teacher === '高橋')).toHaveLength(1)
          noTeacherlessDeskWithStudents(cell)
          expect(saved.studentNotes.filter((note) => note.kind === 'teacher-left-moved' || note.kind === 'teacher-elsewhere' || note.kind === 'teacher-kept')).toEqual([])
          const again = computeTemplateDiffApplyForBoard({ scheduleCountAdjustments: [],
            weeks: saved.nextWeeks, classroomSettings: classroom, teachers: teacherRows, students: studentRows, regularLessons: rowsOf(savedTemplate),
            effectiveStartDate: DATE, suppressedRegularLessonOccurrences: [], templatePendingDesks: saved.nextPendingDesks, createdAt: '2026-09-29T11:00:00.000Z', manualMakeupAdjustments: {},
            previousRegularLessons: rowsOf(savedTemplate), previousRegularLessonTemplateHistory: [CURRENT2, savedTemplate],
          })
          expect(contentOf(again.nextWeeks.flat().find((item) => item.id === CELL)!)).toEqual(contentOf(cell))
          expect(again.studentNotes.filter((note) => note.kind === 'teacher-left-moved' || note.kind === 'teacher-elsewhere' || note.kind === 'teacher-kept')).toEqual([])
        })

        it('鈴木が新テンプレにいれば、高橋が居ても鈴木について行く（§9-15 のまま・高橋は 1 行で鈴木の授業の机）', () => {
          const week = withDesk(boardOf(rowsOf(CURRENT)), 1, replacedOnSuzuki(withHandM))
          const { saved, cell } = saveWith(week, [['t1', 'sA'], ['t4', ''], ['t2', 'sB'], ['', '']])
          expect(saved.nextPendingDesks).toEqual({})
          expect(cell.desks.map((desk) => desk.teacher)).toEqual(['田中', '', '高橋', ''])
          expect(cell.desks.map((desk) => liveIds(desk.lesson))).toEqual([['sA'], [], ['sB', 'sM'], []])
        })

        it('隣の形（採用の記録）: 鈴木を取り下げて手入力の高橋を採用した机 × 新テンプレは鈴木を外し机3 に高橋＋B → 高橋の机へ合流。採用の記録は使い切りで残らない（§4-1）', () => {
          const week = withDesk(boardOf(rowsOf(CURRENT)), 1, (desk) => ({
            ...desk, teacher: '高橋', manualTeacher: true, teacherAssignmentSource: 'manual', teacherAssignmentTeacherId: 't4',
            templateTeacherDeclined: { teacher: '鈴木', teacherId: 't2', adopted: { teacher: '高橋', teacherId: 't4' } },
            lesson: { id: 'hand', studentSlots: [entry('sM', { lessonType: 'makeup', makeupSourceDate: '2026-09-30' }), null] },
          }))
          const { saved, cell, lowerOf } = saveWith(week, [['t1', 'sA'], ['t3', ''], ['t4', 'sB'], ['', '']])
          expect(cell.desks.map((desk) => desk.teacher)).toEqual(['田中', '佐藤', '高橋', ''])
          expect([...liveIds(cell.desks[2].lesson), ...liveIds(lowerOf(2)?.lesson)].sort()).toEqual(['sB', 'sM'])
          expect(cell.desks.filter((desk) => desk.teacher === '高橋')).toHaveLength(1)
          expect(cell.desks[2].templateTeacherDeclined).toBeUndefined()
          noTeacherlessDeskWithStudents(cell)
          expect(saved.studentNotes.filter((note) => note.kind === 'teacher-left-moved')).toEqual([])
        })

        it('高橋がそのコマで休み（§9-18＝いないもの）→ 合流しない。今までどおり高橋ごと下の空き机へ（確認画面に「移した」の行）・休みの机に高橋は置かない', () => {
          // 机3（佐藤）を高橋の休みの机にする（講師欄は空・休みの記録）
          const week = withDesk(withDesk(boardOf(rowsOf(CURRENT)), 1, replacedOnSuzuki(withHandM)), 2, (desk) => ({ ...desk, teacher: '', teacherRest: { teacher: '高橋', teacherId: 't4' } }))
          const { saved, cell } = saveWith(week, [['t1', 'sA'], ['t4', 'sB'], ['t3', ''], ['', '']])
          expect(saved.studentNotes.filter((note) => note.kind === 'teacher-left-moved')).toHaveLength(1)
          expect(cell.desks.filter((desk) => desk.teacher === '高橋')).toHaveLength(1)
          expect(cell.desks.find((desk) => desk.teacher === '高橋')!.manualTeacher).toBe(true)
          expect(cell.desks.some((desk) => desk.teacherRest?.teacher === '高橋' && !desk.teacher)).toBe(true)
        })

        // 追加 3・4（2026-11-11）: 高橋の休みの記録が残る机に、別の講師（佐藤）を手で置いたコマ。休みの判定は講師欄が空の休みの机だけ（v1.5.719 の今の挙動）なので、
        // この机の高橋の休みは数えず、手置きの高橋は高橋の机へ合流する（手で入れた高橋とテンプレの B が一緒に残る）。主セッションの裁定で休みの判定の入れ替え（a02699c7）は取り下げ。
        // 入れ替えると 1 回目の保存で離れ 2 回目で戻る（INV-03）ため。2026-11-11 オーナー決定（§9-25・案 1）で、この形は手の操作では作れなくなった（高橋を手で置いた時点で
        // コマの高橋の記録が消える＝下の「§9-25 休みの兄弟」の行）。この 2 行は v1.5.723 より前に作られて残っている記録の形（自動では掃除しない）として、今の合流を固定したまま残す。
        const restedStaffedSato = (desk: DeskCell): DeskCell => ({ ...desk, teacher: '佐藤', manualTeacher: true, teacherAssignmentSource: 'manual', teacherAssignmentTeacherId: 't3', teacherRest: { teacher: '高橋', teacherId: 't4' } })
        const resaveSame = (first: ReturnType<typeof saveWith>) => computeTemplateDiffApplyForBoard({ scheduleCountAdjustments: [],
          weeks: first.saved.nextWeeks, classroomSettings: first.classroom, teachers: teacherRows, students: studentRows, regularLessons: rowsOf(first.savedTemplate),
          effectiveStartDate: DATE, suppressedRegularLessonOccurrences: [], templatePendingDesks: first.saved.nextPendingDesks, createdAt: '2026-09-29T11:00:00.000Z', manualMakeupAdjustments: {},
          previousRegularLessons: rowsOf(first.savedTemplate), previousRegularLessonTemplateHistory: [CURRENT, first.savedTemplate],
        })
        const teacherNotes = (notes: Array<{ kind: string }>) => notes.filter((note) => note.kind === 'teacher-left-moved' || note.kind === 'teacher-elsewhere' || note.kind === 'teacher-kept' || note.kind === 'teacher-pending')

        it('v1.5.723 より前の記録が残っている形（掃除しない・§9-23 末尾） 休みの兄弟 (a): 高橋の休みの記録が残る机に佐藤を手で置いたコマ × 新テンプレは鈴木なし・高橋＋B → 高橋の机（机2）へ合流（B・M と 1 行）・保留 0・知らせ 0・再保存で同じ（INV-03）', () => {
          const week = withDesk(withDesk(boardOf(rowsOf(CURRENT)), 1, replacedOnSuzuki(withHandM)), 2, restedStaffedSato)
          const first = saveWith(week, [['t1', 'sA'], ['t4', 'sB'], ['t3', ''], ['', '']])
          const { saved, cell } = first
          expect(saved.nextPendingDesks).toEqual({})
          expect(cell.desks.map((desk) => desk.teacher)).toEqual(['田中', '高橋', '佐藤', ''])
          expect(cell.desks.map((desk) => liveIds(desk.lesson))).toEqual([['sA'], ['sB', 'sM'], [], []])
          expect(cell.desks[1].teacherAssignmentSource).toBe('manual-replaced')
          expect(cell.desks[2].teacherRest).toEqual({ teacher: '高橋', teacherId: 't4' })
          noTeacherlessDeskWithStudents(cell)
          expect(teacherNotes(saved.studentNotes)).toEqual([])
          const again = resaveSame(first)
          expect(contentOf(again.nextWeeks.flat().find((item) => item.id === CELL)!)).toEqual(contentOf(cell))
          expect(again.nextPendingDesks).toEqual({})
          expect(teacherNotes(again.studentNotes)).toEqual([])
        })

        it('v1.5.723 より前の記録が残っている形（掃除しない・§9-23 末尾） 休みの兄弟 (b): 同じ机の形 × 新テンプレは鈴木＋C・高橋＋B（順番 0 に当たる形）→ 高橋の机（机4）へ合流（B・M）・鈴木＋C は机2・保留 0・知らせ 0・再保存で同じ（INV-03）', () => {
          const week = withDesk(withDesk(boardOf(rowsOf(CURRENT)), 1, replacedOnSuzuki(withHandM)), 2, restedStaffedSato)
          const first = saveWith(week, [['t1', 'sA'], ['t2', 'sC'], ['t3', ''], ['t4', 'sB']])
          const { saved, cell } = first
          expect(saved.nextPendingDesks).toEqual({})
          expect(cell.desks.map((desk) => desk.teacher)).toEqual(['田中', '鈴木', '佐藤', '高橋'])
          expect(cell.desks.map((desk) => liveIds(desk.lesson))).toEqual([['sA'], ['sC'], [], ['sB', 'sM']])
          expect(cell.desks[3].teacherAssignmentSource).toBe('manual-replaced')
          expect(cell.desks[2].teacherRest).toEqual({ teacher: '高橋', teacherId: 't4' })
          noTeacherlessDeskWithStudents(cell)
          expect(teacherNotes(saved.studentNotes)).toEqual([])
          const again = resaveSame(first)
          expect(contentOf(again.nextWeeks.flat().find((item) => item.id === CELL)!)).toEqual(contentOf(cell))
          expect(again.nextPendingDesks).toEqual({})
          expect(teacherNotes(again.studentNotes)).toEqual([])
        })

        // §9-25（2026-11-11 オーナー決定・案 1）: 上の (a)(b) の形（高橋の休みの記録が残るコマに高橋が手で置かれている）は、手の操作では作れない。
        // 講師メニューの保存（setManualTeacherAssignment）と D&D（computeTeacherMove）を実経路の関数で通して机を作り、記録が消えていることを見てから、同じ新テンプレを保存する。
        const aliases = buildTeacherAliasResolver(teacherRows)
        const menuPlace = (week: SlotCell[], deskIndex: number, name: string, id: string) => {
          const next = cloneWeeks([week])
          const cell = next[0].find((item) => item.id === CELL)!
          setManualTeacherAssignment(cell, cell.desks[deskIndex], name, id, resolveManualTeacherAssignmentSource(cell.desks[deskIndex]), aliases)
          return next[0]
        }
        const restAt = (week: SlotCell[], deskIndex: number) => {
          const result = computeToggleDeskTeacherRest({ weeks: [week], weekIndex: 0, cellId: CELL, deskIndex, resolveTeacherId: (name) => teacherRows.find((teacher) => teacher.name === name)?.id })
          if (result.status !== 'rested') throw new Error(result.message)
          return result.nextWeeks[0]
        }
        const restsIn = (week: SlotCell[]) => week.find((item) => item.id === CELL)!.desks.map((desk) => desk.teacherRest ?? null)
        /** 手の操作だけで作る: 机3 に高橋を手で置く → 高橋を休み → 机3 に佐藤を手で置く（記録は残る）→ 机2（鈴木の授業）に手入力の M → 高橋を講師メニューで机2 へ。 */
        const builtByMenu = () => {
          const rested = menuPlace(restAt(menuPlace(boardOf(rowsOf(CURRENT)), 2, '高橋', 't4'), 2), 2, '佐藤', 't3')
          expect(restsIn(rested)).toEqual([null, null, { teacher: '高橋', teacherId: 't4' }, null])
          const withM = withDesk(rested, 1, (desk) => ({ ...desk, ...withHandM(desk) }))
          return menuPlace(withM, 1, '高橋', 't4')
        }

        it.each([
          ['(a) 新テンプレは鈴木なし・高橋＋B', [['t1', 'sA'], ['t4', 'sB'], ['t3', ''], ['', '']] as Array<[string, string]>, ['田中', '高橋', '佐藤', ''], [['sA'], ['sB', 'sM'], [], []]],
          ['(b) 新テンプレは鈴木＋C・高橋＋B（順番 0）', [['t1', 'sA'], ['t2', 'sC'], ['t3', ''], ['t4', 'sB']] as Array<[string, string]>, ['田中', '鈴木', '佐藤', '高橋'], [['sA'], ['sC'], [], ['sB', 'sM']]],
        ] as const)('§9-25 休みの兄弟 %s: 講師メニューで高橋を置いた時点でコマの高橋の記録は消える → 保存で高橋と B・M が一緒に残る・講師なしの机なし・保留 0・知らせ 0・再保存で同じ（INV-03）', (_label, nextDesks, teachers, ids) => {
          const week = builtByMenu()
          expect(restsIn(week)).toEqual([null, null, null, null])
          const first = saveWith(week, [...nextDesks])
          const { saved, cell } = first
          expect(saved.nextPendingDesks).toEqual({})
          expect(cell.desks.map((desk) => desk.teacher)).toEqual(teachers)
          expect(cell.desks.map((desk) => liveIds(desk.lesson))).toEqual(ids)
          expect(cell.desks.filter((desk) => desk.teacher === '高橋')).toHaveLength(1)
          expect(cell.desks.find((desk) => desk.teacher === '高橋')!.manualTeacher).toBe(true)
          expect(cell.desks.map((desk) => desk.teacherRest ?? null)).toEqual([null, null, null, null])
          noTeacherlessDeskWithStudents(cell)
          expect(teacherNotes(saved.studentNotes)).toEqual([])
          const again = resaveSame(first)
          expect(contentOf(again.nextWeeks.flat().find((item) => item.id === CELL)!)).toEqual(contentOf(cell))
          expect(again.nextPendingDesks).toEqual({})
          expect(teacherNotes(again.studentNotes)).toEqual([])
        })

        it('§9-25 休みの兄弟 D&D: 古い記録が残った形から高橋を講師の D&D（講師だけ入替・鈴木の机へ）で動かすと、そのコマの高橋の記録が消える（佐藤の机のほかの項目は不変）→ 同じ新テンプレの保存で高橋と B が一緒に残る（INV-03）', () => {
          // v1.5.723 より前の形（机3＝佐藤＋高橋の休みの記録・机4＝手置きの高橋）。高橋を机4 → 机2（鈴木の授業）へ講師だけ入替（鈴木は机4 へ）。
          const stale = withDesk(withDesk(boardOf(rowsOf(CURRENT)), 2, restedStaffedSato), 3, handPlacedTakahashi(undefined))
          const moved = computeTeacherMove({ weeks: [stale], weekIndex: 0, cellId: CELL, sourceDeskIndex: 3, targetDeskIndex: 1, teachers: teacherRows, swapMode: 'teacher' })
          if (moved.status !== 'moved') throw new Error(moved.message)
          const week = moved.nextWeeks[0]
          expect(restsIn(week)).toEqual([null, null, null, null])
          const { teacherRest: _drop, ...satoDesk } = stale.find((item) => item.id === CELL)!.desks[2]
          expect(week.find((item) => item.id === CELL)!.desks[2]).toEqual(satoDesk)
          expect(restsIn(stale)).toEqual([null, null, { teacher: '高橋', teacherId: 't4' }, null])
          // その後の保存（上の (a)(b) と同じ新テンプレ）: 高橋と B が一緒に残る・高橋は 1 机・講師なしの机なし・保留 0・知らせ 0・再保存で同じ（INV-03）。
          // D&D の入れ替えで机4 へ移った鈴木は手で動かした講師のまま残る（(a) は新テンプレに鈴木がいない・(b) は鈴木の机2 へ戻る）。
          const cases: Array<[Array<[string, string]>, string[], string[][]]> = [
            [[['t1', 'sA'], ['t4', 'sB'], ['t3', ''], ['', '']], ['田中', '高橋', '佐藤', '鈴木'], [['sA'], ['sB'], [], []]],
            [[['t1', 'sA'], ['t2', 'sC'], ['t3', ''], ['t4', 'sB']], ['田中', '鈴木', '佐藤', '高橋'], [['sA'], ['sC'], [], ['sB']]],
          ]
          for (const [next, teachers, ids] of cases) {
            const first = saveWith(week, next)
            expect(first.saved.nextPendingDesks).toEqual({})
            expect(first.cell.desks.map((desk) => desk.teacher)).toEqual(teachers)
            expect(first.cell.desks.map((desk) => liveIds(desk.lesson))).toEqual(ids)
            expect(first.cell.desks.filter((desk) => desk.teacher === '高橋')).toHaveLength(1)
            expect(first.cell.desks.map((desk) => desk.teacherRest ?? null)).toEqual([null, null, null, null])
            noTeacherlessDeskWithStudents(first.cell)
            expect(teacherNotes(first.saved.studentNotes)).toEqual([])
            const again = resaveSame(first)
            expect(contentOf(again.nextWeeks.flat().find((item) => item.id === CELL)!)).toEqual(contentOf(first.cell))
            expect(teacherNotes(again.studentNotes)).toEqual([])
          }
        })

        // §2-4「次のテンプレ反映」（§9-25）: 鈴木（テンプレ机2・B）を休み → 机2 に高橋を手で置く → 鈴木を空の机4 に手で置く（記録は消える）→ テンプレを変えずに保存。
        it('§9-25 次のテンプレ反映: 代わりの高橋は机2 に 1 行で残り B も机2・手で置いた鈴木は机4 のまま・保留 0・講師なしの机なし・確認画面は「手で置いた同じ講師が先にある」の行・再保存と再マージで同じ（INV-01・INV-03）', () => {
          const week = menuPlace(menuPlace(restAt(boardOf(rowsOf(CURRENT)), 1), 1, '高橋', 't4'), 3, '鈴木', 't2')
          expect(restsIn(week)).toEqual([null, null, null, null])
          const first = saveWith(week, [['t1', 'sA'], ['t2', 'sB'], ['t3', ''], ['', '']])
          const { saved, cell } = first
          expect(saved.nextPendingDesks).toEqual({})
          expect(cell.desks.map((desk) => desk.teacher)).toEqual(['田中', '高橋', '佐藤', '鈴木'])
          expect(cell.desks.map((desk) => liveIds(desk.lesson))).toEqual([['sA'], ['sB'], [], []])
          expect(cell.desks.map((desk) => Boolean(desk.manualTeacher))).toEqual([false, true, false, true])
          expect(cell.desks.filter((desk) => desk.teacher === '鈴木')).toHaveLength(1)
          expect(cell.desks.map((desk) => desk.teacherRest ?? null)).toEqual([null, null, null, null])
          noTeacherlessDeskWithStudents(cell)
          // 確認画面の行は §2-4 のとおり「講師 鈴木: 同じコマの机 4 に手で置いた同じ講師が先にあるため、テンプレのこの机には置きません」の 1 件（この作業では文も出し方も変えない・主セッション裁定 3）
          expect(saved.studentNotes.filter((note) => teacherNotes([note]).length > 0).map((note) => [note.kind, note.studentName, note.detail])).toEqual([['teacher-elsewhere', '鈴木', '4']])
          const again = resaveSame(first)
          expect(contentOf(again.nextWeeks.flat().find((item) => item.id === CELL)!)).toEqual(contentOf(cell))
          expect(again.nextPendingDesks).toEqual({})
          expect(again.studentNotes.filter((note) => teacherNotes([note]).length > 0).map((note) => [note.kind, note.studentName, note.detail])).toEqual([['teacher-elsewhere', '鈴木', '4']])
        })
      })
    })

    it('試し実行（createdAt 空）と保存本体で、移した机と確認画面の行が同じ（Q32-1）', () => {
      const week = withDesk(boardOf(rowsOf(CURRENT)), 2, handStudent)
      const savedTemplate = templateOf4(DATE, [['t1', 'sA'], ['t2', 'sB'], ['t4', ''], ['', '']])
      const classroom = settings4({ templateFreezeBeforeDate: DATE, regularLessonTemplate: savedTemplate, regularLessonTemplateHistory: [CURRENT, savedTemplate] })
      const run = (createdAt: string) => computeTemplateDiffApplyForBoard({ scheduleCountAdjustments: [],
        weeks: [week], classroomSettings: classroom, teachers: teacherRows, students: studentRows, regularLessons: rowsOf(savedTemplate),
        effectiveStartDate: DATE, suppressedRegularLessonOccurrences: [], templatePendingDesks: {}, createdAt, manualMakeupAdjustments: {},
        previousRegularLessons: rowsOf(CURRENT), previousRegularLessonTemplateHistory: [CURRENT],
      })
      const dry = run('')
      const body = run('2026-09-29T10:00:00.000Z')
      expect(dry.studentNotes).toEqual(body.studentNotes)
      expect(contentOf(dry.nextWeeks.flat().find((item) => item.id === CELL)!)).toEqual(contentOf(body.nextWeeks.flat().find((item) => item.id === CELL)!))
      expect(body.studentNotes.filter((note) => note.kind === 'teacher-left-moved')).toHaveLength(1)
    })
  })

  describe('休日のコマ（テンプレ机を空とみなす・Q21-6）', () => {
    it('印ありの机の会計記録は残り、印なしの机は空席になる（再マージでも変わらない）', () => {
      const holiday = diffSettings({ templateFreezeBeforeDate: DATE, holidayDates: [DATE] })
      const week = board((desk) => desk).map((cell) => (cell.id !== CELL ? cell : { ...cell, desks: cell.desks.map((desk, index) => (index === 1 ? { ...desk, lesson: undefined, statusSlots: [record('sB', 'absent'), null] as DeskCell['statusSlots'] } : desk)) }))
      const { saved } = saveAndRemerge(week, OLD_ROWS, { classroom: holiday, compare: 'content' })
      const cell = saved.nextWeeks.flat().find((item) => item.id === CELL)!
      expect(cell.isOpenDay).toBe(false)
      expect(liveIds(cell.desks[0].lesson)).toEqual([])
      expect(statusKinds(cell.desks[1].statusSlots)).toEqual(['absent'])
    })
  })
})

// ============================================================================
// INV-02 × 列「保留中の自動処理」（Issue #72・spec-template-behavior Q31・regression-reviewer R-3）
//
// 保証（INV-02 改定文言の末尾）: 保留の下段は明示の解決操作でしか消えず、再マージ・詰め直し・講習の講師自動割当・QR 提出講師の自己修復・
// 週トリム・リロードで消えも変わりもしない。保留マップのキーは机 ID なので、「保留の机の講師・位置・ID を動かさない」ことが下段を守ることになる。
// 行: 詰め直し（repackTeacherOnlyDesks）・講習の講師自動割当（applyTeacherAutoAssignRequest）・QR 自己修復（reconcileSubmittedTeacherPlacements）・
//     詰め替え（packSortCellDesks）・同席番並べ替え（seatSortCells）・週トリム（trimBoardWeeksForMemory）。
// 各行の最後で「保留マップを渡さない（固定しない）と保留の机が動く」ことも確かめる（ガードが効いている証拠）。
// 出典: templatePendingPeripherals.test.ts の該当ケースを保証の単位でここへ写した（経路テストは元ファイルにも残す）。
// ============================================================================
describe('INV-02 × 保留中の自動処理: 保留の机（講師・位置・ID）を触らない（列「保留中の自動処理」）', () => {
  const DATE = '2026-10-07'
  const CELL = `${DATE}_5`
  const lowerStudent = createStudent({ id: 'm-lower', name: '生徒M', managedStudentId: 'sM', lessonType: 'makeup', makeupSourceDate: '2026-09-30' })
  // 机1 = 保留の机（上段の生徒なし・講師なし）・机2 = 手置き講師だけ・机3 = 空。
  function stuckPendingCell(): { cell: SlotCell; map: TemplatePendingDeskMap } {
    const cell = createCell({
      id: CELL, dateKey: DATE, slotNumber: 5,
      desks: [
        createDesk({ id: `${CELL}_desk_1`, teacher: '', memoSlots: ['上段のメモ', '上段のメモ2'] }),
        createDesk({ id: `${CELL}_desk_2`, teacher: '鈴木', manualTeacher: true, teacherAssignmentSource: 'manual' }),
        createDesk({ id: `${CELL}_desk_3`, teacher: '' }),
      ],
    })
    const map: TemplatePendingDeskMap = {
      [buildTemplatePendingDeskKey(CELL, `${CELL}_desk_1`)]: { lower: { lesson: { id: 'lower', studentSlots: [lowerStudent, null] }, memoSlots: ['下段のメモ', null] }, effectiveStartDate: DATE, createdAt: '2026-09-29T10:00:00.000Z' },
    }
    return { cell, map }
  }
  const occupiedThirdDesk = (cell: SlotCell): SlotCell => ({ ...cell, desks: [cell.desks[0], cell.desks[1], { ...cell.desks[2], teacher: '田中', lesson: { id: 'x', studentSlots: [createStudent({ id: 'a', managedStudentId: 'sA' }), null] } }] })
  const sato: TeacherRow = { id: 't3', name: '佐藤', email: 't3@example.com', entryDate: '2025-04-01', withdrawDate: '未定', subjectCapabilities: [{ subject: '数', maxGrade: '高3' }] }
  const session = (): SpecialSessionRow => ({
    id: 'ss1', label: '秋期講習', startDate: DATE, endDate: DATE,
    teacherInputs: { t3: { unavailableSlots: [], countSubmitted: true, updatedAt: '' } }, studentInputs: {}, createdAt: '', updatedAt: '',
  }) as unknown as SpecialSessionRow
  const settingsFor = { ...classroomSettings, deskCount: 3, closedWeekdays: [] } as ClassroomSettings

  it('詰め直し: 保留の机は講師の入れ先にならず、机に居る講師も抜かれない（固定しないと保留の机の講師が先頭へ詰められる）', () => {
    const { cell, map } = stuckPendingCell()
    const withTeacher = [cell.desks[1], { ...cell.desks[0], teacher: '佐藤', manualTeacher: true, teacherAssignmentSource: 'manual' as const }, cell.desks[2]]
    const withoutDeskTwoTeacher = [{ ...withTeacher[0], teacher: '', manualTeacher: false, teacherAssignmentSource: undefined }, withTeacher[1], withTeacher[2]]
    const locked = repackTeacherOnlyDesks(withoutDeskTwoTeacher, collectTemplatePendingDeskIdsInCell(map, CELL))
    expect(locked[1]).toBe(withoutDeskTwoTeacher[1])
    expect(locked.map((desk) => desk.teacher)).toEqual(['', '佐藤', ''])
    expect(repackTeacherOnlyDesks(withoutDeskTwoTeacher).map((desk) => desk.teacher)).toEqual(['佐藤', '', ''])
    // 保留の机（上段が空）に講師を詰め込まない
    const repacked = repackTeacherOnlyDesks(cell.desks, collectTemplatePendingDeskIdsInCell(map, CELL))
    expect(repacked[0]).toBe(cell.desks[0])
  })

  it('講習の講師自動割当: 空き机が保留の机だけなら置かない（渡さないと保留の机に置いてしまう）', () => {
    const { cell, map } = stuckPendingCell()
    const params = { weeks: [[occupiedThirdDesk(cell)]], items: [{ sessionId: 'ss1', teacherId: 't3', mode: 'assign' as const }], specialSessions: [session()], teachers: [sato], students: [], regularLessons: [], classroomSettings: settingsFor }
    const locked = applyTeacherAutoAssignRequest({ ...params, templatePendingDesks: map })
    expect(locked.nextWeeks[0][0].desks[0].teacher).toBe('')
    expect(locked.hasChanges).toBe(false)
    expect(applyTeacherAutoAssignRequest(params).nextWeeks[0][0].desks[0].teacher).toBe('佐藤')
  })

  it('QR 提出講師の自己修復: 上段の空いた保留の机は置き先にしない（渡さないと置いてしまう）', () => {
    const { cell, map } = stuckPendingCell()
    const params = { weeks: [[occupiedThirdDesk(cell)]], specialSessions: [session()], teachers: [sato], students: [], regularLessons: [], classroomSettings: settingsFor }
    const locked = reconcileSubmittedTeacherPlacements({ ...params, templatePendingDesks: map })
    expect(locked.placedCount).toBe(0)
    expect(locked.nextWeeks[0][0].desks[0].teacher).toBe('')
    expect(reconcileSubmittedTeacherPlacements(params).nextWeeks[0][0].desks[0].teacher).toBe('佐藤')
  })

  it('詰め替え: 保留の机はその位置・その ID・中身のまま（固定しないと先頭へ動き ID が付け替わる）', () => {
    const pendingDesk = createDesk({ id: `${CELL}_desk_3`, teacher: '鈴木', lesson: { id: 'p', studentSlots: [null, createStudent({ id: 'c', managedStudentId: 'sC' })] } })
    const cell = createCell({ id: CELL, dateKey: DATE, slotNumber: 5, desks: [createDesk({ id: `${CELL}_desk_1` }), createDesk({ id: `${CELL}_desk_2`, teacher: '田中' }), pendingDesk] })
    const packed = packSortCellDesks(cell, { skipStatusSlotPack: true, lockedDeskIds: new Set([pendingDesk.id]) })
    expect(packed[2]).toBe(pendingDesk)
    expect(packed.map((desk) => desk.id)).toEqual([`${CELL}_desk_1`, `${CELL}_desk_2`, `${CELL}_desk_3`])
    const unlocked = packSortCellDesks(cell, { skipStatusSlotPack: true })
    expect(unlocked[0].teacher).toBe('鈴木')
  })

  it('同席番並べ替え: 保留の机は今の席・今の ID のまま（固定しないと動く）', () => {
    const lessonOf = (id: string) => ({ id: `l_${id}`, studentSlots: [createStudent({ id, managedStudentId: id }), null] as [StudentEntry | null, StudentEntry | null] })
    const cell1 = createCell({ id: `${DATE}_4`, dateKey: DATE, slotNumber: 4, desks: [createDesk({ id: `${DATE}_4_desk_1`, teacher: '馬場先生', lesson: lessonOf('sB') }), createDesk({ id: `${DATE}_4_desk_2`, teacher: '青木先生', lesson: lessonOf('sA') })] })
    const cell2 = createCell({ id: `${DATE}_5`, dateKey: DATE, slotNumber: 5, desks: [createDesk({ id: `${DATE}_5_desk_1`, teacher: '青木先生', lesson: lessonOf('sC') }), createDesk({ id: `${DATE}_5_desk_2`, teacher: '馬場先生', lesson: lessonOf('sD') })] })
    const pendingId = `${DATE}_4_desk_2`
    const locked = seatSortCells([cell1, cell2], { skipStatusSlotPack: true, resolveLockedDeskIds: (cellId) => (cellId === cell1.id ? new Set([pendingId]) : undefined) })
    expect(locked[0].desks[1]).toBe(cell1.desks[1])
    expect(locked[0].desks.map((desk) => desk.id)).toEqual([`${DATE}_4_desk_1`, pendingId])
    expect(seatSortCells([cell1, cell2], { skipStatusSlotPack: true })[0].desks[0].teacher).toBe('青木先生')
  })

  it('週トリム: 手動編集の無い遠い週でも、保留のコマを含む週は破棄しない（守らないと破棄される）', () => {
    const plainCell = (id: string, dateKey: string) => createCell({ id, dateKey, desks: [createDesk({ id: `${id}_desk_1` })] })
    const near = [plainCell('2026-09-30_5', '2026-09-30')]
    const farPending = [plainCell('2027-06-02_5', '2027-06-02')]
    const farPlain = [plainCell('2027-06-09_5', '2027-06-09')]
    const pending: TemplatePendingDeskMap = { [buildTemplatePendingDeskKey('2027-06-02_5', '2027-06-02_5_desk_1')]: { lower: { memoSlots: ['x', null] }, effectiveStartDate: '2027-06-02', createdAt: 'x' } }
    const referenceDate = new Date('2026-09-29T00:00:00')
    expect(trimBoardWeeksForMemory([near, farPending, farPlain], { referenceDate, protectedCellIds: collectTemplatePendingCellIds(pending) })).toEqual([near, farPending])
    expect(trimBoardWeeksForMemory([near, farPending, farPlain], { referenceDate })).toEqual([near])
  })
})

// ============================================================================
// INV-02 × 列「並べ替え → 再マージ」（Issue #76・緑が丘校 2026-10-15・INV-01 兄弟）
//
// 保証（INV-02）: 盤面への手動編集（並べ替え＝机の位置の確定・生徒の削除）は、自動処理（テンプレ再マージ）で巻き戻らない。
// 症状: 生徒を削除して講師だけになった机（テンプレ由来の非 manual 足場講師）を並べ替えで下へ動かすと、次の再マージ
//   （教室の開き直し・次の生徒削除・基本データ/教室設定の変更 effect）が、テンプレの講師だけの机を「同じ机番号の盤面の机に
//   授業があれば消費済み」とみなして戻さず、講師がどの机にも残らなかった（削除は必要条件でなく、テンプレに元々ある講師だけの机が
//   埋まった机より上にあるコマの並べ替えでも同じ）。
// 修正: mergeManagedWeek は、テンプレ（抑止後）のそのコマに同じ講師の講師だけの机がある間、机番号に関係なく足場講師を今の机に残す
//   （残す数はテンプレの講師だけの机の数まで）。テンプレ追従（テンプレからその講師が消えたら足場講師も消える）・削除記録・
//   丸ごと振替の日の strip は従来どおり。
// 行: { 並べ替えなし（対照）/ 上に詰めて / 同席番 } × { 生徒を削除した机 / テンプレに元々ある講師だけの机 }、
//     ＋ 守り（テンプレ追従は不変・同じ講師を 2 机にしない・削除記録の講師は戻らない・再マージ 2 回の不動点）。
// 修正前: 並べ替えあり 4 行が落ちる（対照 2 行と守りは通る）。
// ============================================================================
describe('INV-02 × 並べ替え → 再マージ: 足場講師は並べ替え後の机に残る（Issue #76）', () => {
  const WEEK_START = '2026-10-05'
  const WEEK_END = '2026-10-11'
  const DATE = '2026-10-07'
  const CELL = `${DATE}_5`
  const TODAY = '2026-10-05'
  const studentRows: StudentRow[] = [['sA', '青木'], ['sB', '馬場'], ['sC', '千葉']].map(([id, name]) => ({
    id, name, displayName: name, email: `${id}@example.com`, entryDate: '2025-04-01', withdrawDate: '未定', birthDate: '2012-05-01',
  }))
  const teacherRows: TeacherRow[] = [['t1', '田中'], ['t2', '鈴木'], ['t3', '佐藤']].map(([id, name]) => ({
    id, name, email: `${id}@example.com`, entryDate: '2025-04-01', withdrawDate: '未定', subjectCapabilities: [{ subject: '数', maxGrade: '高3' }],
  }))
  const row = (id: string, teacherId: string, student1Id = ''): RegularLessonRow => ({
    id, schoolYear: 2026, teacherId, student1Id, subject1: student1Id ? '数' : '', startDate: '', endDate: '', student2Id: '', subject2: '',
    student2StartDate: '', student2EndDate: '', nextStudent1Id: '', nextSubject1: '', nextStudent2Id: '', nextSubject2: '', dayOfWeek: 3, slotNumber: 5,
  })
  const settings = { closedWeekdays: [], holidayDates: [], forceOpenDates: [], deskCount: 4 } as ClassroomSettings
  // テンプレ(水 5限): 机0=田中(A)・机1=鈴木(B)・机2=佐藤(C)・机3=空
  const ROWS = [row('r0', 't1', 'sA'), row('r1', 't2', 'sB'), row('r2', 't3', 'sC')]
  // テンプレに元々「講師だけの机」が埋まった机より上にある形: 机1=鈴木(生徒なし)
  const ROWS_TEACHER_ONLY = [row('r0', 't1', 'sA'), row('r1', 't2'), row('r2', 't3', 'sC')]

  const boardWeek = (rows: RegularLessonRow[]) => buildManagedScheduleCellsForRange({
    range: { startDate: WEEK_START, endDate: WEEK_END, periodValue: '', personId: '' },
    fallbackStartDate: WEEK_START, fallbackEndDate: WEEK_END,
    classroomSettings: settings, teachers: teacherRows, students: studentRows, regularLessons: rows, boardWeeks: [],
  })
  const remerge = (weeks: SlotCell[][], rows: RegularLessonRow[], suppressed: string[] = []) => remergeBoardWeeksWithManagedData(weeks, {
    classroomSettings: settings, teachers: teacherRows, students: studentRows, regularLessons: rows, suppressedRegularLessonOccurrences: suppressed, todayKey: TODAY,
  })
  const cellOf = (weeks: SlotCell[][]) => weeks.flat().find((cell) => cell.id === CELL)!
  const teachersOf = (cell: SlotCell) => cell.desks.map((desk) => desk.teacher)
  const sortCell = (week: SlotCell[], sortDesks: (cell: SlotCell) => DeskCell[]) => week.map((cell) => (cell.id !== CELL ? cell : { ...cell, desks: sortDesks(cell) }))
  const SORTS = [
    ['並べ替えなし（対照）', (cell: SlotCell) => cell.desks],
    ['上に詰めて並べ替え（pack）', (cell: SlotCell) => packSortCellDesks(cell, { skipStatusSlotPack: true })],
    ['同席番で並べ替え（seat）', (cell: SlotCell) => seatSortCells([cell], { skipStatusSlotPack: true })[0].desks],
  ] as const

  describe.each(SORTS)('%s', (_label, sortDesks) => {
    it('生徒を削除して講師だけになった机（テンプレ由来）は、並べ替え後の机に講師が残り、再マージ 2 回でも変わらない', () => {
      const week = boardWeek(ROWS)
      const cell = cellOf([week])
      const student = cell.desks[1].lesson!.studentSlots[0]!
      expect(student.name).toBe('馬場')
      removeStudentFromDeskLesson(cell.desks[1], 0) // handleDeleteStudent 相当
      const suppressed = [buildManagedOccurrenceKey(student, cell.dateKey, cell.slotNumber)]
      const afterDelete = remerge([week], ROWS, suppressed) // 削除直後の effect
      expect(teachersOf(cellOf(afterDelete))).toEqual(['田中', '鈴木', '佐藤', ''])
      const sorted = sortCell(afterDelete[0], sortDesks) // handleBoardSort 相当
      const sortedTeachers = teachersOf(cellOf([sorted]))
      expect(sortedTeachers.filter((teacher) => teacher === '鈴木')).toHaveLength(1)
      const once = remerge([sorted], ROWS, suppressed) // 次の削除・再読込
      expect(teachersOf(cellOf(once))).toEqual(sortedTeachers)
      expect(cellOf(once).desks.find((desk) => desk.teacher === '鈴木')?.lesson).toBeUndefined()
      expect(cellOf(remerge(once, ROWS, suppressed))).toEqual(cellOf(once))
    })

    it('テンプレに元々ある講師だけの机も、並べ替え後の机に講師が残り、再マージ 2 回でも変わらない', () => {
      const week = boardWeek(ROWS_TEACHER_ONLY)
      expect(teachersOf(cellOf([week]))).toEqual(['田中', '鈴木', '佐藤', ''])
      const sorted = sortCell(week, sortDesks)
      const sortedTeachers = teachersOf(cellOf([sorted]))
      expect(sortedTeachers.filter((teacher) => teacher === '鈴木')).toHaveLength(1)
      const once = remerge([sorted], ROWS_TEACHER_ONLY)
      expect(teachersOf(cellOf(once))).toEqual(sortedTeachers)
      expect(cellOf(remerge(once, ROWS_TEACHER_ONLY))).toEqual(cellOf(once))
    })
  })

  it('守り: テンプレ追従は不変＝テンプレからその講師が消えたら、並べ替え後の足場講師の机も空になる', () => {
    const sorted = sortCell(boardWeek(ROWS_TEACHER_ONLY), SORTS[1][1])
    expect(teachersOf(cellOf([sorted]))).toContain('鈴木')
    const rowsWithoutSuzuki = [row('r0', 't1', 'sA'), row('r2', 't3', 'sC')]
    const after = remerge([sorted], rowsWithoutSuzuki)
    expect(teachersOf(cellOf(after))).not.toContain('鈴木')
  })

  it('守り: テンプレの講師だけの机が 1 机なら、盤面に同じ講師の講師だけの机が 2 つあっても 1 つに揃う（同じ講師を増やさない）', () => {
    const week = boardWeek(ROWS_TEACHER_ONLY)
    const cell = cellOf([week])
    cell.desks[3] = { ...cell.desks[3], teacher: '鈴木' } // 非 manual の講師だけの机をもう 1 つ（旧データ相当）
    const after = remerge([week], ROWS_TEACHER_ONLY)
    expect(teachersOf(cellOf(after)).filter((teacher) => teacher === '鈴木')).toHaveLength(1)
    expect(teachersOf(cellOf(after))[1]).toBe('鈴木')
  })

  it('守り: 盤面で削除した講師（削除記録）は、同じ講師の講師だけの机が別の机に残っていても戻らない', () => {
    const week = boardWeek(ROWS_TEACHER_ONLY)
    const cell = cellOf([week])
    // 机1 の鈴木を削除（tombstone）し、机3 に非 manual の鈴木が残っている形（削除前に並べ替えで動いた写し相当）
    cell.desks[1] = { ...cell.desks[1], teacher: '', manualTeacher: true, teacherAssignmentSource: 'deleted', teacherAssignmentTeacherId: 't2' }
    cell.desks[3] = { ...cell.desks[3], teacher: '鈴木', teacherAssignmentTeacherId: 't2' }
    const after = remerge([week], ROWS_TEACHER_ONLY)
    expect(teachersOf(cellOf(after))).not.toContain('鈴木')
    expect(cellOf(after).desks[1].teacherAssignmentSource).toBe('deleted')
  })
})

// ============================================================================
// INV-02 × 並べ替え → 再マージ: 机の中で生徒2から生徒1へ寄せた生徒は、再マージで生徒2へ戻らない（2026-10-22）
//
// 保証（INV-02）: 盤面への手動編集（並べ替え＝机の中の席の確定）は、自動処理（テンプレ再マージ／リロード）で巻き戻らない。
// 症状: テンプレの机（生徒1=A・生徒2=B）で A を盤面で削除すると（削除記録＝抑止で A だけ消える）机は「生徒1=空・生徒2=B」になる。
//   盤面の「上に詰めて並べ替え」「同席番で並べ替え」は机の中で B を生徒1へ寄せるが、次の再マージ（教室の開き直し・次の削除・
//   基本データ/教室設定の変更 effect）で mergeManagedDeskLesson が「通常生徒はテンプレが配置を決める」としてテンプレ（抑止後）の
//   席＝生徒2へ戻していた（オーナー報告 2026-10-22「生徒2のセルにしか生徒がおらず生徒1が空いているときは生徒2から生徒1へ詰めてほしい」）。
// 修正: mergeManagedDeskLesson は、テンプレの生徒1が空・テンプレの生徒2が盤面の生徒1と同じ本人・盤面の生徒2にその本人が居ない
//   （＝寄せた後）ときだけ盤面の席（生徒1）を保つ。テンプレが生徒1に別の生徒を置いたら従来どおりテンプレが正。
// 行: { 上に詰めて / 同席番 } × { 再マージ 1 回・2 回（不動点＝INV-03 兄弟） }、＋ 寄せた後に生徒2へ手で置いた振替は残る、
//     ＋ 守り（テンプレが生徒1に別の生徒を置いたらテンプレが正・並べ替えなしの盤面は従来どおり生徒2のまま・
//     テンプレ側で生徒1へ寄せた後は盤面も追従する・削除記録は並べ替え後も効く＝A は湧かない）。
// 修正前: 並べ替えあり 2 行と振替の行が落ちる（守りは通る）。
// ============================================================================
describe('INV-02 × 並べ替え → 再マージ: 生徒2から生徒1へ寄せた生徒は生徒2へ戻らない', () => {
  const WEEK_START = '2026-10-05'
  const WEEK_END = '2026-10-11'
  const DATE = '2026-10-07'
  const CELL = `${DATE}_5`
  const TODAY = '2026-10-05'
  const studentRows: StudentRow[] = [['sA', '青木'], ['sB', '馬場'], ['sC', '千葉']].map(([id, name]) => ({
    id, name, displayName: name, email: `${id}@example.com`, entryDate: '2025-04-01', withdrawDate: '未定', birthDate: '2012-05-01',
  }))
  const teacherRows: TeacherRow[] = [['t1', '田中']].map(([id, name]) => ({
    id, name, email: `${id}@example.com`, entryDate: '2025-04-01', withdrawDate: '未定', subjectCapabilities: [{ subject: '数', maxGrade: '高3' }],
  }))
  const row = (student1Id: string, student2Id: string): RegularLessonRow => ({
    id: 'r0', schoolYear: 2026, teacherId: 't1', student1Id, subject1: student1Id ? '数' : '', startDate: '', endDate: '', student2Id, subject2: student2Id ? '数' : '',
    student2StartDate: '', student2EndDate: '', nextStudent1Id: '', nextSubject1: '', nextStudent2Id: '', nextSubject2: '', dayOfWeek: 3, slotNumber: 5,
  })
  const settings = { closedWeekdays: [], holidayDates: [], forceOpenDates: [], deskCount: 2 } as ClassroomSettings
  // テンプレ(水 5限): 机0=田中(生徒1=青木・生徒2=馬場)
  const ROWS = [row('sA', 'sB')]

  const boardWeek = (rows: RegularLessonRow[]) => buildManagedScheduleCellsForRange({
    range: { startDate: WEEK_START, endDate: WEEK_END, periodValue: '', personId: '' },
    fallbackStartDate: WEEK_START, fallbackEndDate: WEEK_END,
    classroomSettings: settings, teachers: teacherRows, students: studentRows, regularLessons: rows, boardWeeks: [],
  })
  const remerge = (weeks: SlotCell[][], rows: RegularLessonRow[], suppressed: string[]) => remergeBoardWeeksWithManagedData(weeks, {
    classroomSettings: settings, teachers: teacherRows, students: studentRows, regularLessons: rows, suppressedRegularLessonOccurrences: suppressed, todayKey: TODAY,
  })
  const cellOf = (weeks: SlotCell[][]) => weeks.flat().find((cell) => cell.id === CELL)!
  const namesOf = (cell: SlotCell) => cell.desks[0].lesson?.studentSlots.map((student) => student?.name ?? null) ?? null
  const sortCell = (week: SlotCell[], sortDesks: (cell: SlotCell) => DeskCell[]) => week.map((cell) => (cell.id !== CELL ? cell : { ...cell, desks: sortDesks(cell) }))
  const SORTS = [
    ['上に詰めて並べ替え（pack）', (cell: SlotCell) => packSortCellDesks(cell, { skipStatusSlotPack: true })],
    ['同席番で並べ替え（seat）', (cell: SlotCell) => seatSortCells([cell], { skipStatusSlotPack: true })[0].desks],
  ] as const
  // 生徒1(青木)を盤面で削除した直後の形(handleDeleteStudent → 再マージ effect 相当): 生徒1=空・生徒2=馬場
  const deletedFirstStudent = () => {
    const week = boardWeek(ROWS)
    const cell = cellOf([week])
    const aoki = cell.desks[0].lesson!.studentSlots[0]!
    expect(aoki.name).toBe('青木')
    removeStudentFromDeskLesson(cell.desks[0], 0)
    const suppressed = [buildManagedOccurrenceKey(aoki, cell.dateKey, cell.slotNumber)]
    const afterDelete = remerge([week], ROWS, suppressed)
    expect(namesOf(cellOf(afterDelete))).toEqual([null, '馬場'])
    return { afterDelete, suppressed }
  }

  describe.each(SORTS)('%s', (_label, sortDesks) => {
    it('生徒1を削除して生徒2だけになった机は生徒1へ寄り、再マージ 1 回・2 回でも生徒1のまま（管理生徒 ID・講師・削除記録も不変）', () => {
      const { afterDelete, suppressed } = deletedFirstStudent()
      const sorted = sortCell(afterDelete[0], sortDesks) // handleBoardSort 相当
      expect(namesOf(cellOf([sorted]))).toEqual(['馬場', null])
      const once = remerge([sorted], ROWS, suppressed) // 開き直し・次の削除・基本データ変更 effect
      expect(namesOf(cellOf(once))).toEqual(['馬場', null])
      expect(cellOf(once).desks[0].lesson?.studentSlots[0]?.managedStudentId).toBe('sB')
      expect(cellOf(once).desks[0].lesson?.studentSlots[0]?.lessonType).toBe('regular')
      expect(cellOf(once).desks[0].teacher).toBe('田中')
      expect(cellOf(remerge(once, ROWS, suppressed))).toEqual(cellOf(once))
    })
  })

  it('寄せた後に生徒2へ手で置いた振替は、再マージで残り、生徒1の通常生徒と入れ替わらない', () => {
    const { afterDelete, suppressed } = deletedFirstStudent()
    const sorted = sortCell(afterDelete[0], SORTS[0][1])
    const cell = cellOf([sorted])
    cell.desks[0].lesson!.studentSlots[1] = {
      id: 'sC_makeup', name: '千葉', managedStudentId: 'sC', grade: '中3', subject: '数', lessonType: 'makeup', teacherType: 'normal',
      makeupSourceDate: '2026-10-01', makeupSourceLabel: '10/1(木) 5限',
    }
    const once = remerge([sorted], ROWS, suppressed)
    expect(namesOf(cellOf(once))).toEqual(['馬場', '千葉'])
    expect(cellOf(once).desks[0].lesson?.studentSlots[1]?.lessonType).toBe('makeup')
  })

  it('守り: 削除記録は並べ替えの後も効く＝寄せた机に削除した生徒1が湧かない（再マージ 2 回）', () => {
    const { afterDelete, suppressed } = deletedFirstStudent()
    const sorted = sortCell(afterDelete[0], SORTS[1][1])
    const twice = remerge(remerge([sorted], ROWS, suppressed), ROWS, suppressed)
    expect(cellOf(twice).desks.flatMap((desk) => desk.lesson?.studentSlots.map((student) => student?.name) ?? [])).not.toContain('青木')
  })

  it('守り: テンプレが生徒1に別の生徒を置いたら、テンプレが正（寄せた生徒は生徒2へ戻る）', () => {
    const { afterDelete, suppressed } = deletedFirstStudent()
    const sorted = sortCell(afterDelete[0], SORTS[0][1])
    expect(namesOf(cellOf([sorted]))).toEqual(['馬場', null])
    const after = remerge([sorted], [row('sC', 'sB')], suppressed)
    expect(namesOf(cellOf(after))).toEqual(['千葉', '馬場'])
  })

  it('守り: 並べ替えていない盤面は従来どおりテンプレ（抑止後）の席＝生徒2のまま', () => {
    const { afterDelete, suppressed } = deletedFirstStudent()
    expect(namesOf(cellOf(remerge(afterDelete, ROWS, suppressed)))).toEqual([null, '馬場'])
  })

  it('守り: テンプレ側で生徒1へ寄せた（生徒1=馬場だけのテンプレ）後は、盤面が生徒2のままでもテンプレに追従して生徒1になる', () => {
    const { afterDelete, suppressed } = deletedFirstStudent()
    expect(namesOf(cellOf(remerge(afterDelete, [row('sB', '')], suppressed)))).toEqual(['馬場', null])
  })
})

// ============================================================================
// INV-02 × 「編集」で振替にしたテンプレの通常授業（2026-10-27 オーナー確定・v1.5.650 の調査で判明・修正前からの穴）
//
// テンプレの通常授業を「編集」で振替にすると区分が通常でなくなり、以後の削除・格納・休み・移動が通常授業の抑止キー
// （resolveSuppressedRegularLessonOccurrenceKey は通常だけを見る）を積まない。盤面は読み込みのたびにテンプレと突き合わせ直される
// （remergeBoardWeeksWithManagedData）ので、振替のコマが席を空けると**元の通常授業が戻って二重になっていた**。
// 編集で振替にした時点で元の授業の抑止キーを積む（applyStudentEdit）。振替 → 通常 へ編集し直したら、編集で積んだ分だけ外す。
// 兄弟: 削除／休み／別の週へ移動／科目の入れ替え／同日移動済み（6/8 の形・抑止は移動が積み済み）／編集し直し。
// ============================================================================
describe('INV-02 × 編集で振替にしたテンプレの通常授業: 席を空けても読み込みで元の授業が戻らない', () => {
  const DATE = '2026-10-07' // 水曜
  const CELL_ID = `${DATE}_5`
  const WEEK_START = '2026-10-05'
  const WEEK_END = '2026-10-18'
  const studentRow: StudentRow = { id: 'sA', name: '青木', displayName: '青木', email: 'a@example.com', entryDate: '2025-04-01', withdrawDate: '未定', birthDate: '2012-05-01' }
  const teacherRows: TeacherRow[] = [['t1', '田中'], ['t2', '鈴木']].map(([id, name]) => ({
    id, name, email: `${id}@example.com`, entryDate: '2025-04-01', withdrawDate: '未定',
    subjectCapabilities: [{ subject: '英', maxGrade: '高3' }, { subject: '数', maxGrade: '高3' }],
  }))
  const row: RegularLessonRow = {
    id: 'r0', schoolYear: 2026, teacherId: 't1', student1Id: 'sA', subject1: '英', startDate: '', endDate: '',
    student2Id: '', subject2: '', student2StartDate: '', student2EndDate: '', nextStudent1Id: '', nextSubject1: '',
    nextStudent2Id: '', nextSubject2: '', dayOfWeek: 3, slotNumber: 5,
  }
  const settings: ClassroomSettings = { closedWeekdays: [], holidayDates: [], forceOpenDates: [], deskCount: 2 }
  const editTo = (subject: '英' | '数', lessonType: 'makeup' | 'regular' = 'makeup') => ({ subject, lessonType, teacherType: 'normal' as const, noteSuffix: '' })
  const resolveStockId = (entry: StudentEntry) => entry.managedStudentId ?? entry.id

  function buildBoard(): SlotCell[][] {
    const cells = buildManagedScheduleCellsForRange({
      range: { startDate: WEEK_START, endDate: WEEK_END, periodValue: '', personId: '' },
      fallbackStartDate: WEEK_START, fallbackEndDate: WEEK_END, classroomSettings: settings,
      teachers: teacherRows, students: [studentRow], regularLessons: [row], boardWeeks: [],
    })
    return [cells.filter((cell) => cell.dateKey <= '2026-10-11'), cells.filter((cell) => cell.dateKey > '2026-10-11')]
  }
  function seatOf(weeks: SlotCell[][], cellId = CELL_ID) {
    const cell = weeks.flat().find((entry) => entry.id === cellId)!
    for (let deskIndex = 0; deskIndex < cell.desks.length; deskIndex += 1) {
      const studentIndex = (cell.desks[deskIndex].lesson?.studentSlots ?? []).findIndex((entry) => entry?.managedStudentId === 'sA')
      if (studentIndex >= 0) return { cell, desk: cell.desks[deskIndex], deskIndex, studentIndex }
    }
    throw new Error('seat not found')
  }
  // 生徒 sA の盤面上の授業（配置＋出欠記録）を「コマ:区分:科目」で並べる
  function census(weeks: SlotCell[][]) {
    const out: string[] = []
    for (const cell of weeks.flat()) for (const desk of cell.desks) {
      for (const entry of desk.lesson?.studentSlots ?? []) if (entry?.managedStudentId === 'sA') out.push(`${cell.id}:${entry.lessonType}:${entry.subject}`)
      for (const entry of desk.statusSlots ?? []) if (entry?.managedStudentId === 'sA') out.push(`${cell.id}:[${entry.status}]${entry.lessonType}:${entry.subject}`)
    }
    return out.sort()
  }
  const reload = (weeks: SlotCell[][], suppressed: string[]) => remergeBoardWeeksWithManagedData(weeks, {
    classroomSettings: settings, teachers: teacherRows, students: [studentRow], regularLessons: [row], suppressedRegularLessonOccurrences: suppressed, todayKey: '2026-10-01',
  })
  function editInPlace(weeks: SlotCell[][], subject: '英' | '数', suppressed: string[] = []) {
    const { cell, desk, studentIndex } = seatOf(weeks)
    const edited = applyStudentEdit({
      student: desk.lesson!.studentSlots[studentIndex]!, draft: editTo(subject), cellDateKey: cell.dateKey, cellSlotNumber: cell.slotNumber,
      suppressedRegularLessonOccurrences: suppressed, suppressedMakeupOrigins: {}, resolveStockId,
    })
    desk.lesson!.studentSlots[studentIndex] = edited.student
    return edited
  }

  it('編集で振替にした時点で元の授業の抑止キーを積み、元の科目・日付・時限を控える', () => {
    const weeks = buildBoard()
    const edited = editInPlace(weeks, '英')
    expect(edited.suppressedRegularLessonOccurrences).toEqual(['sA__英__2026-10-07__5'])
    expect(edited.student.editedFromRegular).toEqual({ subject: '英', dateKey: DATE, slotNumber: 5, addedOccurrenceKey: 'sA__英__2026-10-07__5' })
    expect(edited.suppressedMakeupOrigins).toEqual({}) // 科目を変えていなければ振替の抑止は積まない
    // 振替のまま読み込み直しても授業は 1 件（元の通常授業と二重にならない）
    expect(census(reload(weeks, edited.suppressedRegularLessonOccurrences)).filter((entry) => entry.startsWith(CELL_ID))).toEqual([`${CELL_ID}:makeup:英`])
  })

  it('回帰防止: 削除 → 読み込み直しで元の通常授業が戻らない（通常授業を削除したときと同じ）', () => {
    const weeks = buildBoard()
    const edited = editInPlace(weeks, '英')
    const { desk, studentIndex } = seatOf(weeks)
    removeStudentFromDeskLesson(desk, studentIndex)
    expect(census(reload(weeks, edited.suppressedRegularLessonOccurrences))).toEqual(['2026-10-14_5:regular:英'])
  })

  it('回帰防止: 休み → 読み込み直しで同じコマに休みの記録と通常授業が並ばない', () => {
    const weeks = buildBoard()
    const edited = editInPlace(weeks, '英')
    const { cell, desk, studentIndex } = seatOf(weeks)
    const status = buildStudentStatusEntry(desk.lesson!.studentSlots[studentIndex]!, cell, desk, 'absent')
    removeStudentFromDeskLesson(desk, studentIndex)
    desk.statusSlots = studentIndex === 0 ? [status, null] : [null, status]
    expect(census(reload(weeks, edited.suppressedRegularLessonOccurrences))).toEqual([`${CELL_ID}:[absent]makeup:英`, '2026-10-14_5:regular:英'])
  })

  it('回帰防止: 科目を入れ替えて振替にしたコマを削除しても、元の科目の通常授業が戻らない', () => {
    const weeks = buildBoard()
    const edited = editInPlace(weeks, '数')
    const { desk, studentIndex } = seatOf(weeks)
    removeStudentFromDeskLesson(desk, studentIndex)
    expect(census(reload(weeks, edited.suppressedRegularLessonOccurrences))).toEqual(['2026-10-14_5:regular:英'])
  })

  it('回帰防止: 別の週へ移動しても元の通常授業が戻らない（盤面からの抑止は同じ週しか見ない）', () => {
    const weeks = buildBoard()
    const edited = editInPlace(weeks, '英')
    const { desk, studentIndex } = seatOf(weeks)
    const moving = desk.lesson!.studentSlots[studentIndex]!
    removeStudentFromDeskLesson(desk, studentIndex)
    const target = weeks[1].find((cell) => cell.id === '2026-10-14_4')!
    target.desks[1].lesson = { id: 'manual-lesson', studentSlots: [{ ...moving, id: 'moved-entry' }, null] }
    expect(census(reload(weeks, edited.suppressedRegularLessonOccurrences))).toEqual(['2026-10-14_4:makeup:英', '2026-10-14_5:regular:英'])
  })

  it('振替 → 通常 へ編集し直すと、編集で積んだ抑止キーだけを外し、読み込み直しても通常授業は 1 件', () => {
    const weeks = buildBoard()
    const edited = editInPlace(weeks, '英')
    const { cell, desk, studentIndex } = seatOf(weeks)
    const reverted = applyStudentEdit({
      student: desk.lesson!.studentSlots[studentIndex]!, draft: editTo('英', 'regular'), cellDateKey: cell.dateKey, cellSlotNumber: cell.slotNumber,
      suppressedRegularLessonOccurrences: [...edited.suppressedRegularLessonOccurrences, 'sX__数__2026-10-07__5'], suppressedMakeupOrigins: {}, resolveStockId,
    })
    expect(reverted.suppressedRegularLessonOccurrences).toEqual(['sX__数__2026-10-07__5'])
    expect(reverted.student.editedToMakeup).toBeUndefined()
    expect(reverted.student.editedFromRegular).toBeUndefined()
    desk.lesson!.studentSlots[studentIndex] = reverted.student
    expect(census(reload(weeks, reverted.suppressedRegularLessonOccurrences)).filter((entry) => entry.startsWith(CELL_ID))).toEqual([`${CELL_ID}:regular:英`])
  })

  it('同日移動済みの通常授業（6/8 の形）は移動が積んだ抑止キーを使い、編集し直しでもそれを外さない', () => {
    const moved: StudentEntry = { id: 'sA_2026-10-07_英', name: '青木', managedStudentId: 'sA', grade: '中3', subject: '英', lessonType: 'regular', teacherType: 'normal', sameDayMoveSourceDate: DATE, sameDayMoveSourceLabel: '2026/10/7(水) 5限' }
    const moveKey = 'sA__英__2026-10-07__5'
    const edited = applyStudentEdit({ student: moved, draft: editTo('数'), cellDateKey: DATE, cellSlotNumber: 4, suppressedRegularLessonOccurrences: [moveKey], suppressedMakeupOrigins: {}, resolveStockId })
    expect(edited.suppressedRegularLessonOccurrences).toEqual([moveKey])
    expect(edited.student.editedFromRegular).toMatchObject({ subject: '英', dateKey: DATE, slotNumber: 5 })
    expect(edited.student.editedFromRegular?.addedOccurrenceKey).toBeUndefined()
    const reverted = applyStudentEdit({ student: edited.student, draft: editTo('英', 'regular'), cellDateKey: DATE, cellSlotNumber: 4, suppressedRegularLessonOccurrences: edited.suppressedRegularLessonOccurrences, suppressedMakeupOrigins: edited.suppressedMakeupOrigins, resolveStockId })
    expect(reverted.suppressedRegularLessonOccurrences).toEqual([moveKey])
    expect(reverted.suppressedMakeupOrigins).toEqual({})
  })

  function editAt(weeks: SlotCell[][], draft: Parameters<typeof applyStudentEdit>[0]['draft'], ledgers: { suppressed: string[]; suppressedMakeup: Record<string, Array<{ dateKey: string; slotNumber?: number }>> }) {
    const { cell, desk, studentIndex } = seatOf(weeks)
    const edited = applyStudentEdit({
      student: desk.lesson!.studentSlots[studentIndex]!, draft, cellDateKey: cell.dateKey, cellSlotNumber: cell.slotNumber,
      suppressedRegularLessonOccurrences: ledgers.suppressed, suppressedMakeupOrigins: ledgers.suppressedMakeup, resolveStockId,
    })
    desk.lesson!.studentSlots[studentIndex] = edited.student
    return edited
  }
  const editToExtra = (subject: '英' | '数') => ({ subject, lessonType: 'extra' as const, teacherType: 'normal' as const, noteSuffix: '' })

  it('回帰防止: 振替 → 増コマ へ付け替えても抑止を外さない（増コマを削除して読み込んでも元の通常授業が戻らない）', () => {
    const weeks = buildBoard()
    const edited = editInPlace(weeks, '英')
    const extra = editAt(weeks, editToExtra('英'), { suppressed: edited.suppressedRegularLessonOccurrences, suppressedMakeup: {} })
    expect(extra.suppressedRegularLessonOccurrences).toEqual(['sA__英__2026-10-07__5'])
    const { desk, studentIndex } = seatOf(weeks)
    removeStudentFromDeskLesson(desk, studentIndex)
    expect(census(reload(weeks, extra.suppressedRegularLessonOccurrences))).toEqual(['2026-10-14_5:regular:英'])
  })

  it('回帰防止（兄弟）: 通常 → 増コマ の直接編集でも抑止を積む（削除して読み込んでも元の通常授業が戻らない）', () => {
    const weeks = buildBoard()
    const extra = editAt(weeks, editToExtra('英'), { suppressed: [], suppressedMakeup: {} })
    expect(extra.suppressedRegularLessonOccurrences).toEqual(['sA__英__2026-10-07__5'])
    expect(extra.student.editedToMakeup).toBeUndefined() // 未消化の消化の印は振替だけ
    const { desk, studentIndex } = seatOf(weeks)
    removeStudentFromDeskLesson(desk, studentIndex)
    expect(census(reload(weeks, extra.suppressedRegularLessonOccurrences))).toEqual(['2026-10-14_5:regular:英'])
  })

  it('回帰防止: 科目を変えたまま 振替 → 通常 に戻しても生徒が消えない（抑止を外して席の合流でテンプレと 1 件に）・元の科目の振替の抑止は残す', () => {
    const weeks = buildBoard()
    const edited = editInPlace(weeks, '数')
    const reverted = editAt(weeks, editTo('数', 'regular'), { suppressed: edited.suppressedRegularLessonOccurrences, suppressedMakeup: edited.suppressedMakeupOrigins })
    expect(reverted.suppressedRegularLessonOccurrences).toEqual([])
    expect(reverted.suppressedMakeupOrigins).toEqual({ sA__英: [{ dateKey: DATE, slotNumber: 5 }] })
    expect(census(reload(weeks, reverted.suppressedRegularLessonOccurrences)).filter((entry) => entry.startsWith(CELL_ID))).toEqual([`${CELL_ID}:regular:数`])
  })

  it('回帰防止: 別の日へ動かしてから 通常 に戻しても抑止を外さない（元の日に元の通常授業が戻って二重にならない）', () => {
    const weeks = buildBoard()
    const edited = editInPlace(weeks, '英')
    const { desk, studentIndex } = seatOf(weeks)
    const moving = desk.lesson!.studentSlots[studentIndex]!
    removeStudentFromDeskLesson(desk, studentIndex)
    // 別の日へ動かすと振替元が付く（prepareStudentForMove と同じ形）
    const movedEntry: StudentEntry = { ...moving, id: 'moved-entry', makeupSourceDate: DATE, makeupSourceLabel: '2026/10/7(水) 5限' }
    const target = weeks[0].find((cell) => cell.id === '2026-10-08_5')!
    target.desks[1].lesson = { id: 'manual-lesson', studentSlots: [movedEntry, null] }
    const reverted = applyStudentEdit({
      student: movedEntry, draft: editTo('英', 'regular'), cellDateKey: '2026-10-08', cellSlotNumber: 5,
      suppressedRegularLessonOccurrences: edited.suppressedRegularLessonOccurrences, suppressedMakeupOrigins: {}, resolveStockId,
    })
    expect(reverted.suppressedRegularLessonOccurrences).toEqual(['sA__英__2026-10-07__5'])
    target.desks[1].lesson!.studentSlots[0] = reverted.student
    expect(census(reload(weeks, reverted.suppressedRegularLessonOccurrences)).filter((entry) => entry.startsWith('2026-10-07') || entry.startsWith('2026-10-08'))).toEqual(['2026-10-08_5:regular:英'])
  })

  it('回帰防止: テンプレ保存で同日移動の写しを外すとき、編集で積んだ抑止キーは巻き込まない（Q36・regression-reviewer 中-3）', () => {
    const weeks = buildBoard()
    const edited = editInPlace(weeks, '数')
    const protectedKeys = collectEditedFromRegularOccurrenceKeys(weeks, {})
    expect([...protectedKeys]).toEqual(['sA__英__2026-10-07__5'])
    const copy: StudentEntry = { id: 'copy', name: '青木', managedStudentId: 'sA', grade: '中3', subject: '英', lessonType: 'regular', teacherType: 'normal' }
    const suppressed = [...edited.suppressedRegularLessonOccurrences, 'sA__英__2026-10-07__4']
    expect(resolveSameDayMoveCopyKeysToRemove({ student: copy, dateKey: DATE }, suppressed, protectedKeys)).toEqual(['sA__英__2026-10-07__4'])
    // 保護を渡さない従来の呼び方では両方外れていた
    expect(resolveSameDayMoveCopyKeysToRemove({ student: copy, dateKey: DATE }, suppressed)).toEqual(['sA__英__2026-10-07__5', 'sA__英__2026-10-07__4'])
  })

  it('回帰防止（経路）: 同じ日に英が 2 コマ・5 限を編集で数の振替・4 限は同日移動の写し → 4 限を 3 限へ変えてテンプレ保存しても、5 限に英が湧かず振替は上段に残る', () => {
    const rows: RegularLessonRow[] = [row, { ...row, id: 'r1', teacherId: 't2', slotNumber: 4 }]
    const cells = buildManagedScheduleCellsForRange({
      range: { startDate: WEEK_START, endDate: '2026-10-11', periodValue: '', personId: '' },
      fallbackStartDate: WEEK_START, fallbackEndDate: '2026-10-11', classroomSettings: settings,
      teachers: teacherRows, students: [studentRow], regularLessons: rows, boardWeeks: [],
    })
    const weeks: SlotCell[][] = [cells]
    const edited = editInPlace(weeks, '数')
    const cell4 = weeks[0].find((cell) => cell.id === `${DATE}_4`)!
    const copySource = cell4.desks.find((desk) => desk.lesson)!.lesson!.studentSlots.find(Boolean)!
    const moved = computeStudentMove({
      weeks, weekIndex: 0, cells: weeks[0], movingStudentId: copySource.id, cellId: `${DATE}_4`, deskIndex: 1, studentIndex: 0,
      suppressedRegularLessonOccurrences: edited.suppressedRegularLessonOccurrences, managedStudentByAnyName: new Map([[studentRow.name, studentRow]]),
      resolveBoardStudentDisplayName: (name: string) => name,
    } as Parameters<typeof computeStudentMove>[0]) as unknown as { nextWeeks: SlotCell[][]; nextSuppressedRegularLessonOccurrences: string[] }
    const nextRows: RegularLessonRow[] = [row, { ...row, id: 'r1', teacherId: 't2', slotNumber: 3 }]
    const frozen = { ...settings, templateFreezeBeforeDate: WEEK_START }
    const saved = computeTemplateDiffApplyForBoard({
      scheduleCountAdjustments: [], weeks: moved.nextWeeks, classroomSettings: frozen, teachers: teacherRows, students: [studentRow], regularLessons: nextRows,
      effectiveStartDate: WEEK_START, suppressedRegularLessonOccurrences: moved.nextSuppressedRegularLessonOccurrences, templatePendingDesks: {},
      createdAt: '2026-10-01T00:00:00.000Z', manualMakeupAdjustments: {}, previousRegularLessons: rows,
    } as unknown as Parameters<typeof computeTemplateDiffApplyForBoard>[0]) as unknown as { nextWeeks: SlotCell[][]; removedSuppressedRegularLessonOccurrences: string[]; addedSuppressedRegularLessonOccurrences: string[]; nextPendingDesks: TemplatePendingDeskMap }
    expect(saved.removedSuppressedRegularLessonOccurrences).not.toContain('sA__英__2026-10-07__5')
    const removed = new Set(saved.removedSuppressedRegularLessonOccurrences)
    const nextSuppressed = [...moved.nextSuppressedRegularLessonOccurrences.filter((key) => !removed.has(key)), ...saved.addedSuppressedRegularLessonOccurrences]
    const after = remergeBoardWeeksWithManagedData(saved.nextWeeks, {
      classroomSettings: frozen, teachers: teacherRows, students: [studentRow], regularLessons: nextRows, suppressedRegularLessonOccurrences: nextSuppressed, todayKey: '2026-10-01',
    })
    expect(census(after).filter((entry) => entry.startsWith(CELL_ID))).toEqual([`${CELL_ID}:makeup:数`])
    expect(Object.keys(saved.nextPendingDesks ?? {})).toEqual([])
  })

  it('出欠記録へ移しても控え（editedFromRegular）が落ちない', () => {
    const weeks = buildBoard()
    editInPlace(weeks, '数')
    const { cell, desk, studentIndex } = seatOf(weeks)
    const status = buildStudentStatusEntry(desk.lesson!.studentSlots[studentIndex]!, cell, desk, 'attended')
    expect(status.editedFromRegular).toMatchObject({ subject: '英', dateKey: DATE, slotNumber: 5 })
  })
})

// ============================================================================
// INV-02 × 休日のコマへの配置（オーナー指示 2026-10-27・確認リスト tp-63 のメモ「そもそも休日に生徒はおけない。おけなくて良い。」）
//
// 休日（休校＝開校ルール適用後の isOpenDay=false。休日設定・定休日のどちらも）の再マージは盤面の授業を持ち込まない（8559c28・
// carryBoardStatusRecordsOntoClosedDayCell）。そのため休日へ置いた生徒は再マージで黙って消える＝手動編集が巻き戻る。
// 「持ち込まない」は意図的なガードなので崩さず、室長の操作の入口（移動・入替・未消化振替/講習の配置・生徒追加・体験追加）で止める。
// 行: 前提（休日の再マージは授業を持ち込まない）／移動・D&D／入替（移動先が休日・移動元が休日）／休日から出すだけの移動は通す／
//     配置系 1 コマ検査／判定は開校ルール適用後のセル／配線（5 経路が commit より前にガードを通る）。
// 兄弟: 日程表（別タブ）の移動は scheduleViewMove が「移動先は休校日のため移動できません。」で既に止める・講師は computeTeacherMove が
// 「休校コマには講師を配置できません。」で既に止める・自動割振は isOpenDay=false のセルを候補にしない（いずれも本ファイルの対象外）。
// ============================================================================
describe('INV-02 × 休日のコマへの配置: 再マージで残れない配置は入口で止める（tp-63）', () => {
  const HOLIDAY = '2026-06-02'
  const openCell = (overrides: Partial<SlotCell> = {}) => createCell({ id: '2026-06-01_1', ...overrides })
  const closedCell = (overrides: Partial<SlotCell> = {}) => createCell({ id: `${HOLIDAY}_1`, dateKey: HOLIDAY, dateLabel: '6/2', dayLabel: '火', isOpenDay: false, ...overrides })
  const studentA = createStudent({ id: 'move-A', managedStudentId: 'sA' })
  const studentB = createStudent({ id: 'move-B', name: '生徒B', managedStudentId: 'sB' })
  const withStudent = (student: StudentEntry) => createDesk({ id: 'd0', lesson: { id: 'l0', studentSlots: [student, null] } })

  it('前提: 休日の再マージは盤面の授業を持ち込まない（置けても消える＝入口で止める根拠）', () => {
    const board = closedCell({ desks: [withStudent(studentA)] })
    const managed = closedCell({ desks: [createDesk({ id: 'd0' })] })
    const merged = carryBoardStatusRecordsOntoClosedDayCell(managed, board)
    expect(findStudentInCells([merged], 'sA')).toBeNull()
  })

  it('移動・D&D: 移動先が休日なら止める（空席）', () => {
    const cells = [openCell({ desks: [withStudent(studentA)] }), closedCell({ desks: [createDesk({ id: 'd0' })] })]
    expect(resolveStudentMoveClosedDayBlock({ cells, movingStudentId: 'move-A', cellId: `${HOLIDAY}_1`, deskIndex: 0, studentIndex: 0 })).toBe(CLOSED_DAY_STUDENT_PLACEMENT_MESSAGE)
  })

  it('入替: 移動先が休日なら止める（相手が居ても）', () => {
    const cells = [openCell({ desks: [withStudent(studentA)] }), closedCell({ desks: [withStudent(studentB)] })]
    expect(resolveStudentMoveClosedDayBlock({ cells, movingStudentId: 'move-A', cellId: `${HOLIDAY}_1`, deskIndex: 0, studentIndex: 0 })).toBe(CLOSED_DAY_STUDENT_PLACEMENT_MESSAGE)
  })

  it('入替: 移動元が休日なら止める（相手が休日のコマへ入るため）', () => {
    const cells = [closedCell({ desks: [withStudent(studentA)] }), openCell({ desks: [withStudent(studentB)] })]
    expect(resolveStudentMoveClosedDayBlock({ cells, movingStudentId: 'move-A', cellId: '2026-06-01_1', deskIndex: 0, studentIndex: 0 })).toBe(CLOSED_DAY_STUDENT_SWAP_MESSAGE)
  })

  it('守り: 休日のコマから営業日の空席へ出すだけの移動は通す（過去に置けてしまった生徒を片づける道）', () => {
    const cells = [closedCell({ desks: [withStudent(studentA)] }), openCell({ desks: [createDesk({ id: 'd0' })] })]
    expect(resolveStudentMoveClosedDayBlock({ cells, movingStudentId: 'move-A', cellId: '2026-06-01_1', deskIndex: 0, studentIndex: 0 })).toBeNull()
  })

  it('守り: 営業日どうしの移動・入替は従来どおり通す', () => {
    const cells = [openCell({ desks: [withStudent(studentA)] }), openCell({ id: '2026-06-01_2', slotNumber: 2, desks: [withStudent(studentB)] })]
    expect(resolveStudentMoveClosedDayBlock({ cells, movingStudentId: 'move-A', cellId: '2026-06-01_2', deskIndex: 0, studentIndex: 0 })).toBeNull()
    expect(resolveStudentMoveClosedDayBlock({ cells, movingStudentId: 'move-A', cellId: '2026-06-01_2', deskIndex: 0, studentIndex: 1 })).toBeNull()
  })

  it('配置系（未消化振替・未消化講習・生徒追加・体験追加）: 休日のコマは止め、営業日は通す', () => {
    expect(resolveClosedDayStudentPlacementBlock(closedCell())).toBe(CLOSED_DAY_STUDENT_PLACEMENT_MESSAGE)
    expect(resolveClosedDayStudentPlacementBlock(openCell())).toBeNull()
    expect(resolveClosedDayStudentPlacementBlock(undefined)).toBeNull()
  })

  it('判定は開校ルール適用後のセルで行う（生 weeks が isOpenDay=true のままでも、休日設定・定休日なら止める／休日に開けた日は通す）', () => {
    const rawWeeks = [[openCell({ id: `${HOLIDAY}_1`, dateKey: HOLIDAY, desks: [createDesk({ id: 'd0' })] }), openCell({ id: '2026-06-07_1', dateKey: '2026-06-07', desks: [createDesk({ id: 'd0' })] })]]
    const holidaySettings: ClassroomSettings = { ...classroomSettings, deskCount: 1, holidayDates: [HOLIDAY] }
    const applied = applyClassroomAvailability(rawWeeks, holidaySettings).flat()
    expect(resolveClosedDayStudentPlacementBlock(applied.find((cell) => cell.dateKey === HOLIDAY))).toBe(CLOSED_DAY_STUDENT_PLACEMENT_MESSAGE)
    // 2026-06-07 は日曜（closedWeekdays: [0]）＝定休日も同じ扱い。
    expect(resolveClosedDayStudentPlacementBlock(applied.find((cell) => cell.dateKey === '2026-06-07'))).toBe(CLOSED_DAY_STUDENT_PLACEMENT_MESSAGE)
    const forced = applyClassroomAvailability(rawWeeks, { ...holidaySettings, forceOpenDates: [HOLIDAY] }).flat()
    expect(resolveClosedDayStudentPlacementBlock(forced.find((cell) => cell.dateKey === HOLIDAY))).toBeNull()
  })

  describe('配線（ScheduleBoardScreen の 5 経路が commit より前にガードを通る）', () => {
    const boardSource = readFileSync(fileURLToPath(new URL('./ScheduleBoardScreen.tsx', import.meta.url)), 'utf8')
    const bodyOf = (start: string) => {
      const startIndex = boardSource.indexOf(start)
      expect(startIndex, start).toBeGreaterThanOrEqual(0)
      const endIndex = boardSource.indexOf('\n  const ', startIndex + start.length)
      return boardSource.slice(startIndex, endIndex > startIndex ? endIndex : undefined)
    }
    const expectGuardBefore = (body: string, guardCall: string, laterCall: string) => {
      const guardIndex = body.indexOf(guardCall)
      expect(guardIndex, guardCall).toBeGreaterThanOrEqual(0)
      expect(body.indexOf(laterCall), laterCall).toBeGreaterThan(guardIndex)
    }

    it('生徒の移動（メニューの移動・長押しD&D）: executeMoveStudent が開校ルール適用後の全週で検査してから computeStudentMove', () => {
      const body = bodyOf('const executeMoveStudent = (')
      expectGuardBefore(body, 'resolveStudentMoveClosedDayBlock({ cells: normalizedWeeks.flat()', 'computeStudentMove(')
    })

    it.each([
      ['未消化振替の配置', 'const handlePlaceMakeupFromStock = ('],
      ['未消化講習の配置', 'const handlePlaceLectureFromStock = ('],
    ])('%s: 開校ルール適用後の cells で検査してから commit', (_label, start) => {
      const body = bodyOf(start)
      expectGuardBefore(body, 'resolveClosedDayStudentPlacementBlock(cells.find((cell) => cell.id === cellId))', 'commitWeeks(')
    })

    it.each([
      ['生徒追加', 'const handleSaveAddedStudent = ('],
      ['体験追加', 'const handleSaveTrialStudent = ('],
    ])('%s: emptyMenuContext のセルで検査してから commit', (_label, start) => {
      const body = bodyOf(start)
      expectGuardBefore(body, 'resolveClosedDayStudentPlacementBlock(emptyMenuContext.cell)', 'commitWeeks(')
    })
  })
})

// ============================================================================
// INV-02 × 列「編集」（第 2 版・フラグ ON・regression-reviewer 重大-2）: 読み込み時に印 template が付いた授業を「編集」で振替・増コマに変えても、
// テンプレ保存で捨てられない（その席に 1 件のまま・青字）。applyStudentEditDraft が区分の変更でも印 manual を付け、resolveStudentOrigin が
// 既存の手入力の印（editedToMakeup・editedFromRegular・区分）を印 template より優先する（二重の守り）。
// ============================================================================
describe('INV-02 × 編集（フラグ ON）: 印 template の授業を編集で振替・増コマにしても、テンプレ保存・再マージ・再保存の後もその席に 1 件・青字', () => {
  for (const [label, lessonType, stampOrigin] of [['振替', 'makeup', true], ['増コマ', 'extra', true], ['振替（印の付け忘れ＝二重の守り）', 'makeup', false]] as const) {
    it(label, () => {
      const stamped = stampPlacementOrigins([FX.buildWeek(FX.OLD_ROWS)]).weeks
      const cell = FX.cellOf(stamped, FX.WED_CELL)
      const target = cell.desks[0].lesson!.studentSlots[0]!
      expect(target.origin).toBe('template')
      const edited = applyStudentEdit({
        student: target, draft: { subject: target.subject, lessonType, teacherType: target.teacherType, noteSuffix: '' }, cellDateKey: FX.WED, cellSlotNumber: FX.SLOT,
        suppressedRegularLessonOccurrences: [], suppressedMakeupOrigins: {}, resolveStockId: FX.resolveStudentKey, stampOrigin,
      })
      expect(resolveStudentOrigin(edited.student)).toBe('manual')
      const weeks = stamped.map((week) => week.map((item) => (item.id !== FX.WED_CELL ? item : { ...item, desks: item.desks.map((desk, index) => (index !== 0 ? desk : { ...desk, lesson: { ...desk.lesson!, studentSlots: [edited.student, desk.lesson!.studentSlots[1]] as [StudentEntry | null, StudentEntry | null] } })) })))
      const suppressed = edited.suppressedRegularLessonOccurrences
      const saved = FX.save(FX.remerge(weeks, FX.OLD_ROWS, suppressed), FX.OLD_ROWS, suppressed)
      const after = FX.suppressedAfter(suppressed, saved)
      const remerged = FX.remerge(saved.nextWeeks, FX.OLD_ROWS, after, FX.settings(), saved.nextPendingDesks)
      const again = FX.save(remerged, FX.OLD_ROWS, after, { templatePendingDesks: saved.nextPendingDesks })
      for (const result of [saved.nextWeeks, remerged, again.nextWeeks]) {
        const seat = FX.cellOf(result, FX.WED_CELL).desks[0].lesson?.studentSlots[0]
        expect(seat).toMatchObject({ managedStudentId: 'sA', lessonType })
        expect(resolveStudentOrigin(seat!)).toBe('manual')
        expect(result.flat().filter((item) => item.dateKey === FX.WED).flatMap((item) => item.desks.flatMap((desk) => desk.lesson?.studentSlots ?? [])).filter((item) => item?.managedStudentId === 'sA')).toHaveLength(1)
      }
    })
  }
})

// 第 2 版 段 4（spec-template-conflict-v2 §3・§2-1）: 丸ごと振替の付け替えでも手入力は消さない・動かさない。
describe('INV-02 マトリクス: 丸ごと振替の付け替え（第 2 版・段 4）', () => {
  const board = () => pairFx.remerge(pairFx.buildBoard(), pairFx.ROWS, [])
  it('D\' の手入力（体験・メモ）は付け替えでも、その後のテンプレ保存・再マージでも同じ席に残る（重なる席は 2 行）', () => {
    const withManual = structuredClone(board())
    const target = pairFx.cellAt(withManual, pairFx.D2)
    target.desks[0].lesson!.studentSlots[0] = { id: 'trial-1', name: '体験生', grade: '中1', subject: '数', lessonType: 'trial', teacherType: 'normal', manualAdded: true, origin: 'manual' }
    target.desks[1].memoSlots = [null, '自習']
    const paired = pairFx.pairedOrThrow(pairFx.pairOf(withManual))
    const key = buildTemplatePendingDeskKey(target.id, target.desks[0].id)
    const check = (weeks: SlotCell[][], pending: TemplatePendingDeskMap) => {
      expect(pending[key]?.lower.lesson?.studentSlots[0]?.id).toBe('trial-1')
      expect(pairFx.cellAt(weeks, pairFx.D2).desks[1].memoSlots).toEqual([null, '自習'])
    }
    check(paired.nextWeeks, paired.nextTemplatePendingDesks)
    const rows = [pairFx.row('r0', 't1', 'sA', 'sC'), pairFx.ROWS[1], pairFx.ROWS[2]]
    const saved = pairFx.save(paired.nextWeeks, rows, paired.nextSuppressedRegularLessonOccurrences, { templatePendingDesks: paired.nextTemplatePendingDesks })
    check(saved.nextWeeks, saved.nextPendingDesks)
    check(pairFx.remerge(saved.nextWeeks, rows, paired.nextSuppressedRegularLessonOccurrences, pairFx.settings(), saved.nextPendingDesks), saved.nextPendingDesks)
  })

  // §9-20（オーナー決定 2026-11-05・監査 要確認-1）で「解除しても D' に残る」から「解除で D の元の席へ戻る」へ改めた。
  it('D の手入力は D\' の同じ席へ手入力のまま移り、解除で D の元の席へ戻る（§9-20）', () => {
    const withManual = structuredClone(board())
    pairFx.cellAt(withManual, pairFx.D).desks[1].lesson!.studentSlots[1] = { id: 'trial-1', name: '体験生', grade: '中1', subject: '数', lessonType: 'trial', teacherType: 'normal', manualAdded: true, origin: 'manual' }
    const paired = pairFx.pairedOrThrow(pairFx.pairOf(withManual))
    expect(pairFx.cellAt(paired.nextWeeks, pairFx.D2).desks[1].lesson?.studentSlots[1]).toMatchObject({ id: 'trial-1', origin: 'manual' })
    const released = pairFx.releaseOf(paired.nextWeeks, paired.nextSuppressedRegularLessonOccurrences)
    if (released.status !== 'transferred') throw new Error(released.message)
    expect(pairFx.cellAt(released.nextWeeks, pairFx.D).desks[1].lesson?.studentSlots[1]).toMatchObject({ id: 'trial-1', origin: 'manual' })
    expect(pairFx.cellAt(released.nextWeeks, pairFx.D).desks[1].lesson?.studentSlots[1]?.wholeDayPairMovedFrom).toBeUndefined()
    expect(pairFx.cellAt(released.nextWeeks, pairFx.D2).desks[1].lesson?.studentSlots[1] ?? null).toBeNull()
    expect(pairFx.seatIds(released.nextWeeks, pairFx.D)).toEqual([['sA', null], ['sB', '体験生']])
  })
})

// 段 4 監査（2026-11-05）要修正-B・§9-20: 付け替えの授業を消した・動かした記録は D の日付で積み、解除で D' 自身のテンプレを消さない。D から移した手入力は解除で D へ戻る。
describe('INV-02 マトリクス: 丸ごと振替の付け替えの解除（段 4 監査）', () => {
  const board = () => pairFx.remerge(pairFx.buildBoard(), pairFx.ROWS, [])
  const managedByName = new Map(pairFx.students.map((row) => [row.name, row]))
  for (const operation of ['delete', 'move'] as const) {
    it(`段4: 付け替えを${operation === 'delete' ? '消して' : '動かして'}から解除しても D' 自身のテンプレは戻る`, () => {
      const paired = pairFx.pairedOrThrow(pairFx.pairOf(board()))
      const pairStudent = pairFx.cellAt(paired.nextWeeks, pairFx.D2).desks[0].lesson!.studentSlots[0]!
      let weeks = structuredClone(paired.nextWeeks)
      let keys = paired.nextSuppressedRegularLessonOccurrences
      if (operation === 'delete') {
        const key = resolveRemovedLessonOccurrenceKeyFor(pairStudent, pairFx.D2, pairFx.SLOT, true)!
        expect(key).toBe(`sA__数__${pairFx.D}__${pairFx.SLOT}`)
        pairFx.cellAt(weeks, pairFx.D2).desks[0].lesson = undefined
        keys = [...keys, key]
      } else {
        const moved = computeStudentMove({
          weeks, weekIndex: 1, cells: weeks[1], movingStudentId: pairStudent.id, cellId: pairFx.cellAt(weeks, '2026-10-15').id, deskIndex: 0, studentIndex: 0,
          suppressedRegularLessonOccurrences: keys, managedStudentByAnyName: managedByName, resolveBoardStudentDisplayName: (name: string) => name, templateOriginRules: true,
        })
        if (moved.status !== 'moved') throw new Error(moved.message)
        weeks = moved.nextWeeks
        keys = moved.nextSuppressedRegularLessonOccurrences
      }
      expect(keys).not.toContain(`sA__数__${pairFx.D2}__${pairFx.SLOT}`)
      const remerged = pairFx.remerge(weeks, pairFx.ROWS, keys)
      expect(pairFx.seatIds(remerged, pairFx.D2)).toEqual([[], ['sB', null]])
      const released = pairFx.releaseOf(remerged, keys)
      if (released.status !== 'transferred') throw new Error(released.message)
      // D' 自身のテンプレの青木（通常）が戻る。D の青木は消した・動かした記録どおり置かない（D の日付の記録）。
      expect(pairFx.seatIds(released.nextWeeks, pairFx.D2)).toEqual([['sA', null], ['sB', null]])
      expect(pairFx.cellAt(released.nextWeeks, pairFx.D2).desks[0].lesson?.studentSlots[0]).toMatchObject({ lessonType: 'regular' })
      expect(pairFx.seatIds(released.nextWeeks, pairFx.D)).toEqual([[], ['sB', null]])
    })
  }

  it('§9-20: 作成で D から D\' へ移した手入力（振替）は解除で D の元の席へ戻り、手入力の印・振替元はそのまま', () => {
    const withMakeup = structuredClone(board())
    const makeup: StudentEntry = { id: 'mk-c', name: '千葉', managedStudentId: 'sC', grade: '中2', subject: '数', lessonType: 'makeup', teacherType: 'normal', makeupSourceDate: '2026-09-30', makeupSourceLabel: '2026/9/30(水) 5限', origin: 'manual' }
    pairFx.cellAt(withMakeup, pairFx.D).desks[0].lesson!.studentSlots[1] = makeup
    const paired = pairFx.pairedOrThrow(pairFx.pairOf(withMakeup))
    expect(pairFx.cellAt(paired.nextWeeks, pairFx.D2).desks[0].lesson?.studentSlots[1]).toMatchObject({ id: 'mk-c', wholeDayPairMovedFrom: { dateKey: pairFx.D } })
    const released = pairFx.releaseOf(paired.nextWeeks, paired.nextSuppressedRegularLessonOccurrences)
    if (released.status !== 'transferred') throw new Error(released.message)
    expect(pairFx.cellAt(released.nextWeeks, pairFx.D).desks[0].lesson?.studentSlots[1]).toEqual(makeup)
    expect(pairFx.cellAt(released.nextWeeks, pairFx.D2).desks[0].lesson?.studentSlots[1] ?? null).toBeNull()
  })
})

describe('INV-02 × 確認リストの後片づけ（cleanupChecklistPrepBoard・列「後片づけ」・§E-2-4-2）: 消すのは「確認用」と準備の印だけ', () => {
  const CELL = '2026-11-12_1'
  const entry = (id: string, name: string, overrides: Partial<StudentEntry> = {}): StudentEntry => ({ id, name, grade: '中2', subject: '数', lessonType: 'regular', teacherType: 'normal', ...overrides })
  const slotCell = (desks: DeskCell[]): SlotCell => ({ id: CELL, dateKey: '2026-11-12', dayLabel: '木', dateLabel: '11/12', slotLabel: '1限', slotNumber: 1, timeLabel: '', isOpenDay: true, desks })

  it('手動追加の通常・振替・講習・名前の違う体験・メモ・印の無い手置き講師・確認用の生徒（テンプレ由来）・保留の下の行の手入力は残る', () => {
    const manualRegular = entry('m1', '生徒M', { managedStudentId: 'sM', manualAdded: true })
    const manualMakeup = entry('m2', '生徒N', { managedStudentId: 'sN', lessonType: 'makeup', makeupSourceDate: '2026-11-05', manualAdded: true })
    const special = entry('m3', '生徒P', { managedStudentId: 'sP', lessonType: 'special', manualAdded: true })
    const otherTrial = entry('m4', '体験X', { lessonType: 'trial', manualAdded: true })
    const prepStudentFromTemplate = entry('m5', '確認用 生徒A', { managedStudentId: 's950' })
    const prepTrial = entry('p1', '確認用 体験1', { lessonType: 'trial', manualAdded: true })
    const keptDesks: DeskCell[] = [
      { id: 'd1', teacher: '講師E', manualTeacher: true, teacherAssignmentSource: 'manual', teacherAssignmentTeacherId: 't5', lesson: { id: 'hand1', studentSlots: [manualRegular, manualMakeup] } },
      { id: 'd2', teacher: '講師F', manualTeacher: true, teacherAssignmentSource: 'manual-replaced', lesson: { id: 'hand2', studentSlots: [special, otherTrial] } },
      { id: 'd3', teacher: '講師A', lesson: { id: 'managed_template_2026_4_1_3_2026-11-12', note: '管理データ反映', studentSlots: [prepStudentFromTemplate, null] }, memoSlots: [null, '連絡'] },
    ]
    const prepDesks: DeskCell[] = [
      { id: 'd4', teacher: '講師D', manualTeacher: true, teacherAssignmentSource: 'manual', teacherAssignmentTeacherId: 't4', checklistPrepTeacher: true, lesson: { id: 'hand4', studentSlots: [null, prepTrial] } },
      { id: 'd5', teacher: '', memoSlots: ['確認用メモ1', null] },
    ]
    const weeks = [[slotCell([...keptDesks, ...prepDesks])]]
    const lowerKey = buildTemplatePendingDeskKey(CELL, 'd3')
    const pendingDesks: TemplatePendingDeskMap = {
      [lowerKey]: {
        lower: { lesson: { id: 'pl', studentSlots: [manualMakeup, entry('p2', '確認用 体験2', { lessonType: 'trial', manualAdded: true })] }, teacher: { teacher: '講師G', manualTeacher: true, teacherAssignmentSource: 'manual' } },
        effectiveStartDate: '2026-11-11',
        createdAt: '2026-11-10T00:00:00.000Z',
      },
    }
    const snapshot = structuredClone({ weeks, pendingDesks })
    const result = cleanupChecklistPrepBoard(weeks, pendingDesks)

    expect(result.removed).toEqual({ trials: 2, memos: 1, teachers: 1 })
    const desks = result.weeks[0][0].desks
    // 確認用以外の手入力の机は中身も参照も変わらない。
    keptDesks.forEach((desk, index) => expect(desks[index]).toBe(desk))
    expect(desks[0].lesson?.studentSlots).toEqual([manualRegular, manualMakeup])
    expect(desks[1]).toMatchObject({ teacher: '講師F', manualTeacher: true, teacherAssignmentSource: 'manual-replaced' })
    expect(desks[1].lesson?.studentSlots).toEqual([special, otherTrial])
    expect(desks[2].lesson?.studentSlots[0]).toEqual(prepStudentFromTemplate)
    // 準備のものだけ消える。
    expect(desks[3]).toMatchObject({ teacher: '', manualTeacher: false })
    expect(desks[3].lesson).toBeUndefined()
    expect(desks[4].memoSlots).toBeUndefined()
    // 保留の下の行: 手入力の振替と印の無い手置き講師は残り、確認用の体験だけ消える。
    expect(result.pendingDesks?.[lowerKey]?.lower).toEqual({ lesson: { id: 'pl', studentSlots: [manualMakeup, null] }, teacher: { teacher: '講師G', manualTeacher: true, teacherAssignmentSource: 'manual' } })
    // 入力は書き換えない。
    expect({ weeks, pendingDesks }).toEqual(snapshot)
  })
})

describe('INV-02 × 確認リストの後片づけ（列「後片づけ」）: 準備の講師を室長が動かす・入れ替える・消したあとは、室長の講師を消さない（修正ラウンド 1 M-5）', () => {
  const CELL = '2026-11-12_1'
  const student = (id: string): StudentEntry => ({ id, name: `生徒${id}`, managedStudentId: id, grade: '中2', subject: '数', lessonType: 'regular', teacherType: 'normal' })
  const slotCell = (desks: DeskCell[]): SlotCell => ({ id: CELL, dateKey: '2026-11-12', dayLabel: '木', dateLabel: '11/12', slotLabel: '1限', slotNumber: 1, timeLabel: '', isOpenDay: true, desks })
  const prepDesk = (): DeskCell => ({ id: 'd0', teacher: '講師D', manualTeacher: true, teacherAssignmentSource: 'manual', teacherAssignmentTeacherId: 't4', checklistPrepTeacher: true, lesson: { id: 'la', studentSlots: [student('s001'), null] } })
  const teacherOf = (weeks: SlotCell[][], deskId: string) => weeks[0][0].desks.find((desk) => desk.id === deskId)?.teacher

  it('動かす: 準備の講師を空き机へ動かし、元の机に室長が別の講師を手で置く → 後片づけはどちらの講師も消さない', () => {
    const weeks = [[slotCell([prepDesk(), { id: 'd1', teacher: '', lesson: { id: 'lb', studentSlots: [student('s002'), null] } }])]]
    const moved = computeTeacherMove({ weeks, weekIndex: 0, cellId: CELL, sourceDeskIndex: 0, targetDeskIndex: 1 })
    if (moved.status !== 'moved') throw new Error(moved.message)
    setManualTeacherAssignment(moved.nextWeeks[0][0], moved.nextWeeks[0][0].desks[0], '講師E', 't5')
    const result = cleanupChecklistPrepBoard(moved.nextWeeks, null)
    expect(result.removed.teachers).toBe(0)
    expect(teacherOf(result.weeks, 'd0')).toBe('講師E')
    expect(teacherOf(result.weeks, 'd1')).toBe('講師D')
  })

  it('入れ替える: 準備の講師と室長の講師を入れ替える → 後片づけはどちらの講師も消さない（講師だけ入替・席ごと入替）', () => {
    for (const swapMode of ['teacher', 'seat'] as const) {
      const weeks = [[slotCell([prepDesk(), { id: 'd1', teacher: '講師B', manualTeacher: true, teacherAssignmentSource: 'manual', teacherAssignmentTeacherId: 't2', lesson: { id: 'lb', studentSlots: [student('s002'), null] } }])]]
      const swapped = computeTeacherMove({ weeks, weekIndex: 0, cellId: CELL, sourceDeskIndex: 0, targetDeskIndex: 1, swapMode })
      if (swapped.status !== 'moved') throw new Error(swapped.message)
      const result = cleanupChecklistPrepBoard(swapped.nextWeeks, null)
      expect(result.removed.teachers, swapMode).toBe(0)
      expect(result.weeks[0][0].desks.map((desk) => desk.teacher).sort(), swapMode).toEqual(['講師B', '講師D'])
    }
  })

  it('消す: 準備の講師を講師メニューで削除し、室長が別の講師を手で置く → 後片づけは室長の講師を消さない', () => {
    const weeks = [[slotCell([prepDesk()])]]
    const desk = weeks[0][0].desks[0]
    applyUserDeletedTeacherTombstone(desk)
    setManualTeacherAssignment(weeks[0][0], desk, '講師E', 't5')
    const result = cleanupChecklistPrepBoard(weeks, null)
    expect(result.removed.teachers).toBe(0)
    expect(teacherOf(result.weeks, 'd0')).toBe('講師E')
    expect(result.weeks).toBe(weeks)
  })
})

describe('INV-02 × 確認リストの後片づけ（列「後片づけ」・テンプレの机）: 準備で講師を登録したテンプレの机を室長が手直ししたあとは、室長の登録を外さない（regression-reviewer M-1・§E-2-4-3）', () => {
  const teacherRows: TeacherRow[] = [{ id: 't5', name: '講師E', email: '', entryDate: '2025-04-01', withdrawDate: '未定', subjectCapabilities: [{ subject: '数', maxGrade: '高3' }] }]
  const studentRows: StudentRow[] = [
    { id: 's001', name: '生徒A', displayName: '生徒A', email: '', entryDate: '2025-04-01', withdrawDate: '未定', birthDate: '2012-05-01' },
    { id: 'p1', name: '確認用 生徒A', displayName: '確認用 生徒A', email: '', entryDate: '2025-04-01', withdrawDate: '', birthDate: '2016-04-02' },
  ]
  const template = (students: RegularLessonTemplate['cells'][number]['desks'][number]['students']): RegularLessonTemplate => ({
    version: 1, effectiveStartDate: '2026-11-11', savedAt: '2026-11-10T00:00:00.000Z',
    cells: [{ dayOfWeek: 4, slotNumber: 1, desks: [{ deskIndex: 1, teacherId: 't5', checklistPrepTeacherId: 't5', students }] }],
  })
  const cleanup = (saved: RegularLessonTemplate) => planChecklistPrepCleanup({ weeks: [], pendingDesks: null, savedTemplate: saved, students: studentRows, toSaveTemplate: (entry) => entry })

  it('配置（生徒）: 準備の机に室長が確認用でない生徒を足した → 後片づけは講師を外さない（確認用の生徒の登録だけ外す）', () => {
    const plan = cleanup(template([{ studentId: 's001', subject: '数' }, { studentId: 'p1', subject: '算' }]))
    if (plan.nothing) throw new Error('nothing')
    expect(plan.templateTeachersRemoved).toBe(0)
    expect(plan.template!.cells[0].desks[0]).toEqual({ deskIndex: 1, teacherId: 't5', students: [{ studentId: 's001', subject: '数' }, null] })
    // 確認用の生徒も居なければ何もしない（室長の講師と生徒はそのまま）。
    expect(cleanup(template([{ studentId: 's001', subject: '数' }, null])).nothing).toBe(true)
  })

  it('削除（講師）→ 選び直し: テンプレ作成で準備の講師を消して同じ講師を選び直した → 印は戻らず、後片づけは講師を外さない', () => {
    const cells = buildTemplateBoardCells({ template: template([null, null]), teachers: teacherRows, students: studentRows, deskCount: 1 })
    const desk = cells.find((cell) => cell.id === 'template_4_1')!.desks[0]
    setTemplateEditorDeskTeacher(desk, '')
    setTemplateEditorDeskTeacher(desk, '講師E')
    const resaved = convertTemplateCellsToTemplate({ cells, teachers: teacherRows, students: studentRows, effectiveStartDate: '2026-11-11', deskCount: 1 })
    const resavedDesk = resaved.cells.find((cell) => cell.dayOfWeek === 4 && cell.slotNumber === 1)!.desks[0]
    expect(resavedDesk).toEqual({ deskIndex: 1, teacherId: 't5', students: [null, null] })
    expect(cleanup(resaved).nothing).toBe(true)
  })
})

// ============================================================================
// 行: 移動(生徒)・入替(生徒swap) × 同じ日・同じ科目の 2 コマ（2026-11-07 オーナー報告「すぐ直して」）
//   テンプレの授業の id は `生徒ID_日付_科目` で時限を含まない（createManagedStudentEntry）。同じ日に同じ科目を 2 コマ持つ生徒は
//   2 つの授業が同じ id になり、移動が id で移動元を探していたため、2 限を選んでも 1 限が動いていた（＝手で触っていない 1 限の授業が
//   操作で動く・消える）。移動元は選んだ席で決める（findStudentMoveSource・computeStudentMove の sourceSeat）。
//   列: 操作の直後 / テンプレ再マージ（リロード相当）/ serialize 往復。経路テストは sameIdLessonMove.test.ts。
//   削除（・休み・振無休・出席）はメニューを開いた席の位置（cellId＋机＋席）で授業を引き、id で探さないのでこの行の対象外。
// ============================================================================
describe('INV-02 × 同じ日・同じ科目の 2 コマ: 選んだ授業だけが動き、触っていない授業は動かない', () => {
  const WEEK_START = '2026-10-05'
  const WEEK_END = '2026-10-11'
  const DATE = '2026-10-07'
  const OTHER = '2026-10-08'
  const SAME_ID = `sA_${DATE}_数`
  const settings = { closedWeekdays: [], holidayDates: [], forceOpenDates: [], deskCount: 3 } as unknown as ClassroomSettings
  const studentRows = [['sA', '生徒A'], ['sB', '生徒B']].map(([id, name]) => ({
    id, name, displayName: name, email: `${id}@example.com`, entryDate: '2025-04-01', withdrawDate: '未定', birthDate: '2012-05-01',
  })) as StudentRow[]
  const teacherRows = [['t1', '講師A'], ['t2', '講師B'], ['t3', '講師C']].map(([id, name]) => ({
    id, name, email: `${id}@example.com`, entryDate: '2025-04-01', withdrawDate: '未定', subjectCapabilities: [{ subject: '数', maxGrade: '高3' }],
  })) as TeacherRow[]
  const row = (id: string, teacherId: string, studentId: string, subject: string, dayOfWeek: number, slotNumber: number): RegularLessonRow => ({
    id, schoolYear: 2026, teacherId, student1Id: studentId, subject1: subject, startDate: '', endDate: '', student2Id: '', subject2: '',
    student2StartDate: '', student2EndDate: '', nextStudent1Id: '', nextSubject1: '', nextStudent2Id: '', nextSubject2: '', dayOfWeek, slotNumber,
  })
  const ROWS = [row('r1', 't1', 'sA', '数', 3, 1), row('r2', 't2', 'sA', '数', 3, 2), row('r3', 't3', 'sB', '英', 4, 3)]
  const board = (): SlotCell[][] => [buildManagedScheduleCellsForRange({
    range: { startDate: WEEK_START, endDate: WEEK_END, periodValue: '', personId: '' },
    fallbackStartDate: WEEK_START, fallbackEndDate: WEEK_END,
    classroomSettings: settings, teachers: teacherRows, students: studentRows, regularLessons: ROWS, boardWeeks: [],
  })]
  const seatOf = (weeks: SlotCell[][], cellId: string, managedStudentId = 'sA') => {
    const cell = weeks.flat().find((item) => item.id === cellId)
    for (const [deskIndex, desk] of (cell?.desks ?? []).entries()) {
      const studentIndex = desk.lesson?.studentSlots.findIndex((student) => student?.managedStudentId === managedStudentId) ?? -1
      if (studentIndex >= 0) return { cellId, deskIndex, studentIndex, student: desk.lesson!.studentSlots[studentIndex]! }
    }
    return null
  }
  const remerge = (weeks: SlotCell[][], suppressed: string[]) => remergeBoardWeeksWithManagedData(weeks, {
    classroomSettings: settings, teachers: teacherRows, students: studentRows, regularLessons: ROWS, suppressedRegularLessonOccurrences: suppressed, todayKey: '2026-10-01',
  })
  // 列ごとに「操作の結果」を同じ見方で確かめる（操作の直後・再マージ・serialize 往復）。
  const columns = (weeks: SlotCell[][], suppressed: string[]): Array<[string, SlotCell[][]]> => [
    ['操作の直後', weeks],
    ['×テンプレ再マージ', remerge(weeks, suppressed)],
    ['×リロード相当(serialize往復)', remerge(reloadRoundTrip(weeks), suppressed)],
  ]

  it('前提: 1 限と 2 限の授業は同じ id', () => {
    const weeks = board()
    expect(seatOf(weeks, `${DATE}_1`)?.student.id).toBe(SAME_ID)
    expect(seatOf(weeks, `${DATE}_2`)?.student.id).toBe(SAME_ID)
  })

  it('移動(生徒): 2 限を選んで別の日へ → 2 限だけが動き、1 限は全列で残る', () => {
    const weeks = board()
    const second = seatOf(weeks, `${DATE}_2`)!
    const result = computeStudentMove({
      weeks, weekIndex: 0, cells: weeks[0], movingStudentId: SAME_ID, cellId: `${OTHER}_1`, deskIndex: 0, studentIndex: 0,
      sourceSeat: { cellId: second.cellId, deskIndex: second.deskIndex, studentIndex: second.studentIndex }, ...moveDefaults,
    })
    if (result.status !== 'moved') throw new Error(`expected moved, got ${result.status}`)
    for (const [label, view] of columns(result.nextWeeks, result.nextSuppressedRegularLessonOccurrences)) {
      expect(seatOf(view, `${DATE}_1`)?.student.lessonType, label).toBe('regular')
      expect(seatOf(view, `${DATE}_2`), label).toBeNull()
      expect(seatOf(view, `${OTHER}_1`)?.student.lessonType, label).toBe('makeup')
    }
  })

  it('入替(生徒swap): 2 限を選んで生徒B の席へ → 生徒B は 2 限へ、1 限は全列で残る', () => {
    const weeks = board()
    const second = seatOf(weeks, `${DATE}_2`)!
    const partner = seatOf(weeks, `${OTHER}_3`, 'sB')!
    const result = computeStudentMove({
      weeks, weekIndex: 0, cells: weeks[0], movingStudentId: SAME_ID, cellId: partner.cellId, deskIndex: partner.deskIndex, studentIndex: partner.studentIndex,
      sourceSeat: { cellId: second.cellId, deskIndex: second.deskIndex, studentIndex: second.studentIndex }, ...moveDefaults,
    })
    if (result.status !== 'moved') throw new Error(`expected moved, got ${result.status}`)
    for (const [label, view] of columns(result.nextWeeks, result.nextSuppressedRegularLessonOccurrences)) {
      expect(seatOf(view, `${DATE}_1`)?.student.lessonType, label).toBe('regular')
      expect(seatOf(view, `${DATE}_2`, 'sB')?.student.lessonType, label).toBe('makeup')
      expect(seatOf(view, `${OTHER}_3`)?.student.lessonType, label).toBe('makeup')
    }
  })
})
