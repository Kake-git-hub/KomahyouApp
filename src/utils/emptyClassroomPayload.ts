// 新しい教室の空の初期データ(2026-12-13 に App.tsx から挙動を変えずに切り出し)。
// node の道具 tools/provision-classrooms.mjs は TS を読めないので、同じ形の写し tools/empty-classroom-payload.json を読む。
// ここを変えたら JSON も書き直す(src/utils/emptyClassroomPayload.test.ts が一致を検査する門番)。
import { initialAutoAssignRules } from '../components/auto-assign-rules/autoAssignRuleModel'
import { initialSpecialSessions } from '../components/special-data/specialSessionModel'
import type { AppSnapshotPayload, ClassroomSettings } from '../types/appState'
import { initialPairConstraints } from '../types/pairConstraint'

function cloneInitialValue<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(value)
  }

  return JSON.parse(JSON.stringify(value)) as T
}

export function createInitialClassroomSettings(): ClassroomSettings {
  return {
    closedWeekdays: [0],
    holidayDates: [],
    forceOpenDates: [],
    deskCount: 14,
    scheduleNotes: {},
    boardShareToken: '',
    regularLessonTemplate: null,
    initialSetupCompletedAt: '',
    initialSetupMakeupStocks: [],
    initialSetupLectureStocks: [],
  }
}

export function buildEmptyClassroomPayload(): AppSnapshotPayload {
  return {
    screen: 'board',
    classroomSettings: createInitialClassroomSettings(),
    managers: [],
    teachers: [],
    students: [],
    regularLessons: [],
    groupLessons: [],
    specialSessions: cloneInitialValue(initialSpecialSessions),
    autoAssignRules: cloneInitialValue(initialAutoAssignRules),
    pairConstraints: cloneInitialValue(initialPairConstraints),
    boardState: null,
  }
}
