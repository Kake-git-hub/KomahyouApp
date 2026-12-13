// デモ用の教室データ(src/utils/demoClassroomSeed.ts)は、盤面のテンプレ保存 handleSaveRegularLessonTemplateByDiff(React の useCallback の中・外から呼べない)の
// 「呼ぶ関数と順番」を写している。写し元が変わったのに写しが古いままだと、デモ教室のデータがアプリの保存と違う形になる。
// 写し元の字面を固定し、変わったらここが落ちる(落ちたら demoClassroomSeed.ts の buildDemoClassroomPayload を写し元に合わせて直す)。
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const BOARD_TSX = readFileSync(fileURLToPath(new URL('../components/schedule-board/ScheduleBoardScreen.tsx', import.meta.url)), 'utf8')
const SEED_TS = readFileSync(fileURLToPath(new URL('./demoClassroomSeed.ts', import.meta.url)), 'utf8')
const BASIC_DATA_TSX = readFileSync(fileURLToPath(new URL('../components/basic-data/BasicDataScreen.tsx', import.meta.url)), 'utf8')

function sliceBetween(source: string, startMarker: string, endMarker: string) {
  const start = source.indexOf(startMarker)
  expect(start).toBeGreaterThan(0)
  const end = source.indexOf(endMarker, start)
  expect(end).toBeGreaterThan(start)
  return source.slice(start, end)
}

/** オブジェクトリテラルの中身(1 行 1 項目)から項目名を順に取り出す。`...f(x)` は `...f`、コメント行は飛ばす。 */
function readObjectLiteralKeys(body: string) {
  return body.split(/\r?\n/).slice(1)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('//'))
    .map((line) => line.match(/^(\.\.\.[A-Za-z_$][\w$]*|[A-Za-z_$][\w$]*)/)?.[1] ?? `?${line}`)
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

  it('盤面の保存形(onBoardStateChange に渡す項目)と computeTemplateDiffApplyForBoard の引数の並びが写し元と同じ', () => {
    const saveBody = sliceBetween(BOARD_TSX, 'const handleSaveRegularLessonTemplateByDiff = useCallback(', 'const handleSaveRegularLessonTemplate = useCallback(')
    const boardKeys = readObjectLiteralKeys(sliceBetween(saveBody, 'onBoardStateChange?.({', '}, { userInitiated: true })'))
    const seedBoardKeys = readObjectLiteralKeys(sliceBetween(SEED_TS, 'const boardState: PersistedBoardState = {', '\n  }\n'))
    expect(boardKeys.length).toBeGreaterThan(15)
    expect(seedBoardKeys).toEqual(boardKeys)

    const planBody = sliceBetween(BOARD_TSX, 'const buildTemplateDiffSavePlan = useCallback(', 'const handleSaveRegularLessonTemplateByDiff')
    const diffArgs = readObjectLiteralKeys(sliceBetween(planBody, 'const diff = computeTemplateDiffApplyForBoard({', '\n    })'))
    const seedDiffArgs = readObjectLiteralKeys(sliceBetween(SEED_TS, 'const diff = computeTemplateDiffApplyForBoard({', '\n  })'))
    expect(diffArgs.length).toBeGreaterThan(10)
    expect(seedDiffArgs).toEqual(diffArgs)
  })

  it('講師の表示名は画面の「追加」と同じ deriveManagedDisplayName で作る', () => {
    const addTeacher = sliceBetween(BASIC_DATA_TSX, 'const addTeacher = () => {', 'const addStudent = () => {')
    expect(addTeacher).toContain('deriveManagedDisplayName(teacherDraft.name)')
    expect(SEED_TS).toContain('displayName: deriveManagedDisplayName(name),')
  })

  it('テンプレ作成の画面の保存は convertTemplateCellsToTemplate でテンプレを作り、第 2 版の教室は差分反映で保存する', () => {
    const body = sliceBetween(BOARD_TSX, 'const handleTemplateSaveRequest = () => {', 'const handleTemplateEffectiveStartDateChange')
    expect(body).toContain('const template = convertTemplateCellsToTemplate({')
    const confirm = sliceBetween(BOARD_TSX, 'const handleTemplateSaveConfirm = async () => {', 'const handleTemplateClear = () => {')
    expect(confirm).toContain('handleSaveRegularLessonTemplateByDiff(templateSaveConfirm.template')
    expect(SEED_TS).toContain('convertTemplateCellsToTemplate({ cells: editorCells')
  })
})
