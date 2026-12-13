// デモ用の教室データ(src/utils/demoClassroomSeed.ts)は、盤面のテンプレ保存 handleSaveRegularLessonTemplateByDiff(React の useCallback の中・外から呼べない)の
// 「呼ぶ関数と順番」を写している。写し元が変わったのに写しが古いままだと、デモ教室のデータがアプリの保存と違う形になる。
// 写し元の字面を固定し、変わったらここが落ちる(落ちたら demoClassroomSeed.ts の buildDemoClassroomPayload を写し元に合わせて直す)。
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const BOARD_TSX = readFileSync(fileURLToPath(new URL('../components/schedule-board/ScheduleBoardScreen.tsx', import.meta.url)), 'utf8')
const SEED_TS = readFileSync(fileURLToPath(new URL('./demoClassroomSeed.ts', import.meta.url)), 'utf8')

function sliceBetween(source: string, startMarker: string, endMarker: string) {
  const start = source.indexOf(startMarker)
  expect(start).toBeGreaterThan(0)
  const end = source.indexOf(endMarker, start)
  expect(end).toBeGreaterThan(start)
  return source.slice(start, end)
}

describe('デモ用の教室データはテンプレ保存の写し元と同じ関数・順番', () => {
  it('保存の計画(buildTemplateDiffSavePlan): 行の作成 → 履歴と反映日 → 差分反映', () => {
    const body = sliceBetween(BOARD_TSX, 'const buildTemplateDiffSavePlan = useCallback(', 'const handleSaveRegularLessonTemplateByDiff')
    expect(body).toContain('const normalizedTemplateRegularLessons = buildRegularLessonsFromTemplate({')
    expect(body).toContain('...prevHistory.filter((h) => h.effectiveStartDate < template.effectiveStartDate),')
    expect(body).toContain('].slice(-REGULAR_LESSON_TEMPLATE_HISTORY_LIMIT)')
    expect(body).toContain('? (classroomSettings.preTemplateRegularLessons ?? regularLessons)')
    expect(body).toContain('templateFreezeBeforeDate: template.effectiveStartDate,')
    expect(body).toContain('const diff = computeTemplateDiffApplyForBoard({')
    expect(body).toContain('previousRegularLessonTemplateHistory: classroomSettings.regularLessonTemplateHistory,')
    expect(body).toContain('previousPreTemplateRegularLessons: classroomSettings.preTemplateRegularLessons,')
    // 写しの側も同じ関数を同じ引数の名前で呼ぶ
    expect(SEED_TS).toContain('const normalizedTemplateRegularLessons = buildRegularLessonsFromTemplate({ template, teachers, students })')
    expect(SEED_TS).toContain('.slice(-REGULAR_LESSON_TEMPLATE_HISTORY_LIMIT)')
    expect(SEED_TS).toContain('templateFreezeBeforeDate: template.effectiveStartDate,')
    expect(SEED_TS).toContain('const diff = computeTemplateDiffApplyForBoard({')
  })

  it('保存本体(handleSaveRegularLessonTemplateByDiff): 後処理の種類と、盤面の保存形(availability → publish の写し)', () => {
    const body = sliceBetween(BOARD_TSX, 'const handleSaveRegularLessonTemplateByDiff = useCallback(', 'const handleSaveRegularLessonTemplate = useCallback(')
    // 写しは「新しい教室では 0 件」として例外で守る後処理。種類が増えたら写しの守りにも足す。
    for (const name of ['addedSuppressedRegularLessonOccurrences', 'removedSuppressedRegularLessonOccurrences', 'wholeDayTransferCountAdjustments', 'manualMakeupOriginRemovals', 'manualMakeupOriginAdditions', 'nextPendingDesks']) {
      expect(body).toContain(`plan.diff.${name}`)
      expect(SEED_TS).toContain(name)
    }
    expect(body.match(/plan\.diff\.[A-Za-z]+/g)?.filter((name, index, all) => all.indexOf(name) === index).sort()).toEqual([
      'plan.diff.addedSuppressedRegularLessonOccurrences',
      'plan.diff.manualMakeupOriginAdditions',
      'plan.diff.manualMakeupOriginRemovals',
      'plan.diff.nextPendingDesks',
      'plan.diff.nextWeeks',
      'plan.diff.removedSuppressedRegularLessonOccurrences',
      'plan.diff.studentNotes',
      'plan.diff.summary',
      'plan.diff.wholeDayTransferCountAdjustments',
    ])
    expect(body).toContain('weeks: cloneWeeksForPublish(applyClassroomAvailability(nextWeeks, plan.nextClassroomSettings)),')
    expect(SEED_TS).toContain('weeks: cloneWeeksForPublish(applyClassroomAvailability(diff.nextWeeks, nextClassroomSettings)),')
  })

  it('テンプレ作成の画面の保存は convertTemplateCellsToTemplate でテンプレを作り、第 2 版の教室は差分反映で保存する', () => {
    const body = sliceBetween(BOARD_TSX, 'const handleTemplateSaveRequest = () => {', 'const handleTemplateEffectiveStartDateChange')
    expect(body).toContain('const template = convertTemplateCellsToTemplate({')
    const confirm = sliceBetween(BOARD_TSX, 'const handleTemplateSaveConfirm = async () => {', 'const handleTemplateClear = () => {')
    expect(confirm).toContain('handleSaveRegularLessonTemplateByDiff(templateSaveConfirm.template')
    expect(SEED_TS).toContain('convertTemplateCellsToTemplate({ cells: editorCells')
  })
})
