import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  buildBoardSharePublishSignature,
  combineDataSignature,
  DATA_SIGNATURE_SEPARATOR,
  digestSignatureText,
  stringifySignaturePart,
  type DataSignatureSlices,
} from './dataSignatureDigest'

// 回帰防止(2026-12-03・ブラウザの Out of Memory): 教室データ全体を JSON.stringify した署名文字列
// (1 本 15〜17MB)を useMemo / useState / ref に何世代も持ち、盤面を変えるたびに作り直して約 90MB のごみを出していた。
// 署名は「等しいかどうか」の比較にしか使わないので、部分ごとに短い要約(digest)へ縮める。

const emptySlices = (): DataSignatureSlices => ({
  regularLessons: [],
  students: [],
  teachers: [],
  specialSessions: [],
  autoAssignRules: [],
  pairConstraints: [],
  classroomSettings: {},
  managers: [],
  groupLessons: [],
})

function buildLargeStudents(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    id: `s${String(index).padStart(4, '0')}`,
    name: `生徒${index}`,
    grade: index % 12,
    lessons: Array.from({ length: 20 }, (__, lessonIndex) => ({ dateKey: `2026-12-${String((lessonIndex % 28) + 1).padStart(2, '0')}`, slot: lessonIndex % 8, subject: '数学', note: 'x'.repeat(20) })),
  }))
}

describe('digestSignatureText', () => {
  it('同じ文字列なら同じ値、別の呼び出しでも変わらない', () => {
    expect(digestSignatureText('abc')).toBe(digestSignatureText('abc'))
    expect(digestSignatureText('{"a":1}')).toBe(digestSignatureText(JSON.stringify({ a: 1 })))
  })

  it('1 文字違い・2 文字の入れ替え・長さ違い・空文字で違う値になる', () => {
    const base = digestSignatureText('{"id":"s001","subject":"数学"}')
    expect(digestSignatureText('{"id":"s002","subject":"数学"}')).not.toBe(base)
    expect(digestSignatureText('{"id":"s010","subject":"数学"}')).not.toBe(base)
    expect(digestSignatureText('{"id":"s001","subject":"数学"} ')).not.toBe(base)
    expect(digestSignatureText('ab')).not.toBe(digestSignatureText('ba'))
    expect(digestSignatureText('')).not.toBe(digestSignatureText('\u0000'))
    expect(digestSignatureText('')).not.toBe(digestSignatureText(' '))
  })

  it('日本語・サロゲートペアでも違いを見分ける', () => {
    expect(digestSignatureText('数学')).not.toBe(digestSignatureText('英語'))
    expect(digestSignatureText('𠮷野')).not.toBe(digestSignatureText('吉野'))
    expect(digestSignatureText('😀')).not.toBe(digestSignatureText('😁'))
  })

  it('長さが一定以下(数 MB の文字列でも 40 文字未満)', () => {
    const large = 'x'.repeat(3_000_000)
    expect(digestSignatureText('').length).toBeLessThan(40)
    expect(digestSignatureText(large).length).toBeLessThan(40)
    expect(digestSignatureText(large)).not.toBe(digestSignatureText(`${large.slice(0, -1)}y`))
  })
})

describe('データ署名(stringifySignaturePart / combineDataSignature)', () => {
  it('中身が同じで別オブジェクトなら等しい', () => {
    const a = combineDataSignature(stringifySignaturePart({ weeks: [[{ id: 'c1', desks: [] }]] }), { ...emptySlices(), students: [{ id: 's1', name: 'A' }] })
    const b = combineDataSignature(stringifySignaturePart({ weeks: [[{ id: 'c1', desks: [] }]] }), { ...emptySlices(), students: [{ id: 's1', name: 'A' }] })
    expect(a).toBe(b)
  })

  it('深い所の 1 フィールド違いで違う', () => {
    const board = (status: string) => stringifySignaturePart({ weeks: [[{ id: 'c1', desks: [{ lesson: { studentSlots: [{ id: 's1', status }] } }] }]] })
    expect(combineDataSignature(board('attended'), emptySlices())).not.toBe(combineDataSignature(board('absent'), emptySlices()))
    const students = (grade: number) => ({ ...emptySlices(), students: [{ id: 's1', profile: { school: { grade } } }] })
    expect(combineDataSignature('null', students(1))).not.toBe(combineDataSignature('null', students(2)))
  })

  it('スライスの順を入れ替えた別データで違う(区切りが効く)', () => {
    const a = combineDataSignature('null', { ...emptySlices(), regularLessons: [{ id: 'x' }], students: [] })
    const b = combineDataSignature('null', { ...emptySlices(), regularLessons: [], students: [{ id: 'x' }] })
    expect(a).not.toBe(b)
    expect(a.split(DATA_SIGNATURE_SEPARATOR)).toHaveLength(10)
  })

  it('数 MB 相当の大きなデータでも署名の長さが 1,000 文字未満', () => {
    const students = buildLargeStudents(2_000)
    expect(JSON.stringify(students).length).toBeGreaterThan(2_000_000)
    const boardPart = stringifySignaturePart({ weeks: students })
    const signature = combineDataSignature(boardPart, { ...emptySlices(), students, regularLessons: students })
    expect(signature.length).toBeLessThan(1_000)
    // 大きくても 1 か所の違いは見分ける。
    const changed = buildLargeStudents(2_000)
    changed[1_999].lessons[19].subject = '英語'
    expect(combineDataSignature(boardPart, { ...emptySlices(), students: changed, regularLessons: students })).not.toBe(signature)
  })

  it('undefined・関数は null と同じ扱い、stringify できない値どうしは等しく、それ以外のどれとも違う(今までと同じ等価関係)', () => {
    expect(stringifySignaturePart(undefined)).toBe(stringifySignaturePart(null))
    expect(stringifySignaturePart(() => 1)).toBe(stringifySignaturePart(null))
    const circularA: Record<string, unknown> = { a: 1 }
    circularA.self = circularA
    const circularB: Record<string, unknown> = { b: 2 }
    circularB.self = circularB
    const failedA = stringifySignaturePart(circularA)
    expect(stringifySignaturePart(circularB)).toBe(failedA)
    expect(stringifySignaturePart(BigInt(1))).toBe(failedA)
    for (const value of [null, '', 0, [], {}, '\u0000', 'null']) expect(stringifySignaturePart(value), JSON.stringify(value)).not.toBe(failedA)
    expect(stringifySignaturePart('null')).not.toBe(stringifySignaturePart(null))
  })
})

describe('配布用盤面の公開署名(buildBoardSharePublishSignature)', () => {
  const base = () => ({
    token: 'room__abc',
    classroomName: '教室A',
    compactedCells: [{ id: 'c1', desks: [{ teacher: 't1', students: ['s1'] }] }],
    groupClassEntries: { g1: { subject: '理科' } },
    externalStudentIds: ['s1'],
  })

  it('中身が同じで別オブジェクトなら等しい', () => {
    expect(buildBoardSharePublishSignature(base())).toBe(buildBoardSharePublishSignature(base()))
  })

  it('externalStudentIds だけ違えば違う(外部生の付け外しで再公開される)', () => {
    expect(buildBoardSharePublishSignature({ ...base(), externalStudentIds: [] })).not.toBe(buildBoardSharePublishSignature(base()))
    expect(buildBoardSharePublishSignature({ ...base(), externalStudentIds: ['s1', 's2'] })).not.toBe(buildBoardSharePublishSignature(base()))
  })

  it('token・教室名・セル・集団の割当のどれが違っても違う', () => {
    const signature = buildBoardSharePublishSignature(base())
    expect(buildBoardSharePublishSignature({ ...base(), token: 'room__abd' })).not.toBe(signature)
    expect(buildBoardSharePublishSignature({ ...base(), classroomName: '教室B' })).not.toBe(signature)
    expect(buildBoardSharePublishSignature({ ...base(), compactedCells: [{ id: 'c1', desks: [{ teacher: 't2', students: ['s1'] }] }] })).not.toBe(signature)
    expect(buildBoardSharePublishSignature({ ...base(), groupClassEntries: {} })).not.toBe(signature)
    // セルと集団の割当の入れ替えも見分ける。
    expect(buildBoardSharePublishSignature({ ...base(), compactedCells: [], groupClassEntries: {} })).not.toBe(
      buildBoardSharePublishSignature({ ...base(), compactedCells: {} as unknown as unknown[], groupClassEntries: [] as unknown as Record<string, unknown> }),
    )
  })

  it('数 MB のセルでも署名は 1,000 文字未満', () => {
    const cells = buildLargeStudents(2_000)
    expect(buildBoardSharePublishSignature({ ...base(), compactedCells: cells }).length).toBeLessThan(1_000)
  })
})

// 回帰防止(2026-12-03・レビュー指摘): モジュールだけ直っていても、App.tsx が教室データ全体の JSON 文字列を
// 署名として持つ形へ戻ると、メモリの使いすぎが再発する。App.tsx の配線を字面で固定する。
describe('App.tsx の配線(全文の署名を戻さない)', () => {
  const appSource = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8')

  it('署名の部品は dataSignatureDigest から読み、App.tsx に自前の stringifySignaturePart を持たない', () => {
    expect(appSource).toMatch(/import \{[^}]*\bstringifySignaturePart\b[^}]*\} from '\.\/utils\/dataSignatureDigest'/)
    expect(appSource).toMatch(/import \{[^}]*\bcombineDataSignature\b[^}]*\} from '\.\/utils\/dataSignatureDigest'/)
    expect(appSource).not.toMatch(/function stringifySignaturePart\b/)
    expect(appSource).not.toMatch(/function combineDataSignature\b/)
  })

  it('盤面の署名は stringifySignaturePart を通る(JSON.stringify の全文を直接持たない)', () => {
    expect(appSource).toContain('stringifySignaturePart(buildBoardDataForSignature(boardState))')
    expect(appSource).not.toMatch(/JSON\.stringify\(buildBoardDataForSignature\(/)
  })

  it('配布用盤面の公開署名は buildBoardSharePublishSignature を通る', () => {
    expect(appSource).toContain('buildBoardSharePublishSignature(')
    expect(appSource).not.toContain('JSON.stringify(compactedCells)')
  })
})
