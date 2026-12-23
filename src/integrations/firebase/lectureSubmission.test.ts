import { beforeEach, describe, expect, it, vi } from 'vitest'
import { buildAvailableDates } from '../../components/submission/SubmissionPage'
import { buildSubmissionDistributionPatch, createRecentlyResetGuard, ensureSubmissionTokens, guardAndResetLectureSubmissionDoc, markLectureSubmissionDocAsSubmitted, markLectureSubmissionsNotified, resetLectureSubmissionDoc, subscribeLectureSubmissions, updateSubmissionGroupClassEligibility, updateSubmissionOccupiedSlots, updateSubmissionReopenedSlots, type SubmissionChangeEntry } from './lectureSubmission'

const existingData = vi.fn()
const setDoc = vi.fn()
const updateDoc = vi.fn()
let onSnapshotCallback: ((snapshot: unknown) => void) | null = null

vi.mock('./client', () => ({
  getFirebaseFirestoreInstance: () => ({}),
}))

vi.mock('./config', () => ({
  getFirebaseBackendConfig: () => ({ workspaceKey: 'main', enabled: true }),
}))

vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, _collectionName: string, token: string) => ({ token }),
  collection: () => ({}),
  query: (...args: unknown[]) => args,
  where: (...args: unknown[]) => args,
  getDoc: vi.fn(async () => ({
    exists: () => true,
    data: existingData,
  })),
  setDoc: (...args: unknown[]) => setDoc(...args),
  updateDoc: (...args: unknown[]) => updateDoc(...args),
  deleteDoc: vi.fn(),
  onSnapshot: (_query: unknown, callback: (snapshot: unknown) => void) => {
    onSnapshotCallback = callback
    return () => {}
  },
}))

describe('updateSubmissionOccupiedSlots', () => {
  beforeEach(() => {
    existingData.mockReset()
    setDoc.mockReset()
    updateDoc.mockReset()
    onSnapshotCallback = null
  })

  it('refreshes occupied slots even after a submission is locked as submitted', async () => {
    existingData.mockReturnValue({
      status: 'submitted',
      unavailableSlots: ['2026-08-24_3'],
      occupiedSlots: { '2026-08-24_3': '通常' },
      slotNumbers: [1, 2, 3],
      slotCount: 3,
    })

    await updateSubmissionOccupiedSlots([{
      token: 'teacher-token',
      occupiedSlots: { '2026-08-31_4': '通常' },
      slotNumbers: [1, 2, 3, 4],
    }])

    // 部分更新(INV-07・2026-11-03): 配布情報だけを書き、提出内容(status / unavailableSlots)は書かない。
    expect(setDoc).not.toHaveBeenCalled()
    expect(updateDoc).toHaveBeenCalledWith(
      { token: 'teacher-token' },
      {
        occupiedSlots: { '2026-08-31_4': '通常' },
        slotNumbers: [1, 2, 3, 4],
        slotCount: 4,
      },
    )
  })

  // INV-07 回帰防止(2026-11-03): 読み→書きの間に保護者が提出しても、提出内容を古い data で巻き戻さない。
  // 丸ごと書き戻し(setDoc({ ...data, ... }))に戻すと、読んだ時点の status: 'pending' と空の提出内容を書いてしまう。
  it('読んだ doc の提出内容(status・不可コマ・希望科目数など)を書き込みに含めない', async () => {
    existingData.mockReturnValue({
      status: 'pending',
      unavailableSlots: [],
      subjectSlots: {},
      subjectDurations: {},
      groupClassParticipation: {},
      optionChecks: {},
      regularOnly: false,
      submittedAt: null,
      notifiedAt: null,
      occupiedSlots: {},
    })

    await updateSubmissionOccupiedSlots([{
      token: 'student-token',
      occupiedSlots: { '2026-12-24_1': '通英' },
      holidayDates: ['2026-12-31'],
      reopenedSlots: [],
      schedulePublished: false,
    }])

    const written = updateDoc.mock.calls[0]?.[1] as Record<string, unknown>
    for (const key of ['status', 'unavailableSlots', 'subjectSlots', 'subjectDurations', 'groupClassParticipation', 'optionChecks', 'regularOnly', 'submittedAt', 'notifiedAt']) {
      expect(written, key).not.toHaveProperty(key)
    }
    expect(written).toEqual({ occupiedSlots: { '2026-12-24_1': '通英' }, holidayDates: ['2026-12-31'], reopenedSlots: [], schedulePublished: false })
  })

  // INV-08 回帰防止(2026-11-03): 操作中の教室と違う教室の doc には書かない(登録・登録解除と同じガード)。
  it('expectedClassroomId と違う教室の doc には書かない(同じ教室・教室 ID の無い旧 doc には書く)', async () => {
    existingData.mockReturnValue({ status: 'pending', classroomId: 'prod-classroom', occupiedSlots: {} })
    await updateSubmissionOccupiedSlots([{ token: 'foreign-token', occupiedSlots: { '2026-12-24_1': '講数' } }], 'dev-classroom')
    expect(updateDoc).not.toHaveBeenCalled()

    existingData.mockReturnValue({ status: 'pending', classroomId: 'dev-classroom', occupiedSlots: {} })
    await updateSubmissionOccupiedSlots([{ token: 'own-token', occupiedSlots: {} }], 'dev-classroom')
    existingData.mockReturnValue({ status: 'pending', occupiedSlots: {} })
    await updateSubmissionOccupiedSlots([{ token: 'legacy-token', occupiedSlots: {} }], 'dev-classroom')
    expect(updateDoc.mock.calls.map((call) => (call[0] as { token: string }).token)).toEqual(['own-token', 'legacy-token'])
  })

  // B3 回帰防止: 後から休日を設定/解除した場合に、既発行トークンへ holidayDates を伝播する。
  it('propagates holidayDates to existing tokens when provided', async () => {
    existingData.mockReturnValue({
      status: 'submitted',
      occupiedSlots: {},
      holidayDates: ['2026-08-10'],
    })

    await updateSubmissionOccupiedSlots([{
      token: 'student-token',
      occupiedSlots: {},
      holidayDates: ['2026-08-10', '2026-08-15'],
    }])

    expect(updateDoc).toHaveBeenCalledWith(
      { token: 'student-token' },
      expect.objectContaining({ holidayDates: ['2026-08-10', '2026-08-15'] }),
    )
  })

  // 後方互換: holidayDates を渡さない呼び出しでは既存値を書き換えない(キーを作らない＝部分更新で既存値が残る)。
  it('does not overwrite holidayDates when omitted', async () => {
    existingData.mockReturnValue({
      status: 'submitted',
      occupiedSlots: {},
      holidayDates: ['2026-08-10'],
    })

    await updateSubmissionOccupiedSlots([{
      token: 'student-token',
      occupiedSlots: { '2026-08-31_1': '通常' },
    }])

    const written = updateDoc.mock.calls[0]?.[1] as Record<string, unknown>
    expect(written).not.toHaveProperty('holidayDates')
  })

  // 回帰防止: 後から追加した科目(理社など)が、既発行トークンの提出画面に出ない不具合の是正。
  // availableSubjects は発行時に凍結されるため、既存トークンにも同期して伝播する必要がある。
  it('propagates availableSubjects to existing tokens when provided', async () => {
    existingData.mockReturnValue({
      status: 'pending',
      occupiedSlots: {},
      availableSubjects: ['算', '算国', '英', '国', '理', '社'], // 理社 追加前の古い凍結値
    })

    await updateSubmissionOccupiedSlots([{
      token: 'student-token',
      occupiedSlots: {},
      availableSubjects: ['算', '算国', '英', '国', '理', '社', '理社'],
    }])

    expect(updateDoc).toHaveBeenCalledWith(
      { token: 'student-token' },
      expect.objectContaining({ availableSubjects: ['算', '算国', '英', '国', '理', '社', '理社'] }),
    )
  })

  // 後方互換: availableSubjects を渡さない呼び出し(講師トークン等)では既存値を書き換えない。
  it('does not overwrite availableSubjects when omitted', async () => {
    existingData.mockReturnValue({
      status: 'submitted',
      occupiedSlots: {},
      availableSubjects: ['数', '英', '国', '理', '社'],
    })

    await updateSubmissionOccupiedSlots([{
      token: 'teacher-token',
      occupiedSlots: { '2026-08-31_1': '通常' },
    }])

    const written = updateDoc.mock.calls[0]?.[1] as Record<string, unknown>
    expect(written).not.toHaveProperty('availableSubjects')
  })
})

// 「後から出席可能に変更」(reopenedSlots・2026-07-18) の QR ドキュメント反映。
describe('updateSubmissionReopenedSlots / reopenedSlots の配布情報扱い', () => {
  beforeEach(() => {
    existingData.mockReset()
    setDoc.mockReset()
    updateDoc.mockReset()
  })

  it('提出済みドキュメントにも reopenedSlots を反映する(変換は通常提出後に起きる)', async () => {
    existingData.mockReturnValue({
      status: 'submitted',
      unavailableSlots: ['2026-07-25_3', '2026-07-26_2'],
      occupiedSlots: {},
    })

    await updateSubmissionReopenedSlots('student-token', ['2026-07-25_3'])

    // 部分更新(INV-07・2026-11-03): reopenedSlots だけを書く(提出内容は書かない＝不変)。
    expect(setDoc).not.toHaveBeenCalled()
    expect(updateDoc).toHaveBeenCalledWith({ token: 'student-token' }, { reopenedSlots: ['2026-07-25_3'] })
  })

  it('別教室の doc には書かない(INV-08・2026-11-03)', async () => {
    existingData.mockReturnValue({ status: 'submitted', classroomId: 'prod-classroom', unavailableSlots: ['2026-07-25_3'] })
    await updateSubmissionReopenedSlots('foreign-token', ['2026-07-25_3'], 'dev-classroom')
    expect(updateDoc).not.toHaveBeenCalled()
    await updateSubmissionReopenedSlots('foreign-token', ['2026-07-25_3'], 'prod-classroom')
    expect(updateDoc).toHaveBeenCalledTimes(1)
  })

  it('同値なら書き込まない(冪等)', async () => {
    existingData.mockReturnValue({
      status: 'submitted',
      unavailableSlots: ['2026-07-25_3'],
      reopenedSlots: ['2026-07-25_3'],
    })

    await updateSubmissionReopenedSlots('student-token', ['2026-07-25_3'])

    expect(setDoc).not.toHaveBeenCalled()
    expect(updateDoc).not.toHaveBeenCalled()
  })

  // 確定仕様(2026-07-18): 登録解除しても黄色(reopenedSlots)はキープする。
  // resetLectureSubmissionDoc のクリア対象に reopenedSlots を加えると本テストが落ちる(巻き戻し検知)。
  it('登録解除(reset)は reopenedSlots を配布情報として維持する', async () => {
    existingData.mockReturnValue({
      status: 'submitted',
      unavailableSlots: ['2026-07-25_3'],
      reopenedSlots: ['2026-07-25_3'],
      subjectSlots: { 数: 4 },
      occupiedSlots: { '2026-07-21_1': '数' },
      submittedAt: '2026-07-18T00:00:00.000Z',
    })

    await resetLectureSubmissionDoc('student-token')

    // 部分更新(2026-11-03・INV-07): 提出内容だけを空へ戻す。配布情報はキーを作らない＝既存値が残る。
    expect(setDoc).not.toHaveBeenCalled()
    const writtenDoc = updateDoc.mock.calls[0]?.[1] as Record<string, unknown>
    expect(writtenDoc.status).toBe('pending')
    expect(writtenDoc.unavailableSlots).toEqual([]) // 提出内容はクリア
    expect(writtenDoc.subjectSlots).toEqual({})
    expect(writtenDoc).not.toHaveProperty('reopenedSlots') // 黄色はキープ(書かない)
    expect(writtenDoc).not.toHaveProperty('occupiedSlots') // 配布情報は維持(書かない)
  })

  // 確認リスト qs-2(オーナー指示 2026-11-03):「提出用QRも解除後は解除前の登録した内容は残った状態で、未送信状態にして
  // (日程表と同じ内容にしたい)」。生徒の登録解除は日程表の今の内容を書いて pending に戻す(空にしない)。
  it('生徒の登録解除は日程表の内容を残したまま pending に戻す(黄色・配布情報は書かない)', async () => {
    existingData.mockReturnValue({
      status: 'submitted',
      classroomId: 'dev-classroom',
      unavailableSlots: ['2026-07-25_3'],
      reopenedSlots: ['2026-07-26_1'],
      subjectSlots: { 数: 4 },
      occupiedSlots: { '2026-07-21_1': '数' },
    })
    const guard = createRecentlyResetGuard(2500, { set: () => 0, clear: () => {} })

    await guardAndResetLectureSubmissionDoc(guard, 'student-token', 'dev-classroom', {
      unavailableSlots: ['2026-07-25_3', '2026-07-27_2'],
      subjectSlots: { 数: 3, 英: 2 },
      subjectDurations: { 数: 60 },
      groupClassParticipation: { 集団理科: true },
      optionChecks: { opt1: true },
      regularOnly: false,
    })

    expect(setDoc).not.toHaveBeenCalled()
    const written = updateDoc.mock.calls[0]?.[1] as Record<string, unknown>
    expect(written.status).toBe('pending')
    expect(written.submittedAt).toBeNull()
    expect(written.unavailableSlots).toEqual(['2026-07-25_3', '2026-07-27_2'])
    expect(written.subjectSlots).toEqual({ 数: 3, 英: 2 })
    expect(written.subjectDurations).toEqual({ 数: 60 })
    expect(written.groupClassParticipation).toEqual({ 集団理科: true })
    expect(written.optionChecks).toEqual({ opt1: true })
    expect(written).not.toHaveProperty('reopenedSlots')
    expect(written).not.toHaveProperty('occupiedSlots')
  })

  it('App の生徒・講師の登録解除は日程表の内容を guardAndReset へ渡す(講師もオーナー確定 2026-11-03)', async () => {
    const { readFileSync } = await import('node:fs')
    const { fileURLToPath } = await import('node:url')
    const app = readFileSync(fileURLToPath(new URL('../../App.tsx', import.meta.url)), 'utf8')
    expect(app).toContain('guardAndResetLectureSubmissionDoc(recentlyResetSubmissionGuardRef.current, studentToken, actingClassroomId, {')
    expect(app).toContain('guardAndResetLectureSubmissionDoc(recentlyResetSubmissionGuardRef.current, teacherToken, actingClassroomId, {')
    expect(app).toContain('unavailableSlots: teacherTargetInput?.unavailableSlots ?? [],')
    // 空へ戻す呼び方(内容を渡さない guardAndReset)はもう無い。
    expect(app).not.toMatch(/guardAndResetLectureSubmissionDoc\([^)]*actingClassroomId\)\.catch/u)
  })

  it('updateSubmissionOccupiedSlots の後追い反映は reopenedSlots を指定時のみ更新する', async () => {
    existingData.mockReturnValue({
      status: 'submitted',
      occupiedSlots: {},
      reopenedSlots: ['2026-07-25_3'],
    })

    await updateSubmissionOccupiedSlots([{
      token: 'student-token',
      occupiedSlots: {},
      reopenedSlots: ['2026-07-25_3', '2026-07-26_2'],
    }])

    expect(updateDoc).toHaveBeenCalledWith(
      { token: 'student-token' },
      expect.objectContaining({ reopenedSlots: ['2026-07-25_3', '2026-07-26_2'] }),
    )

    updateDoc.mockReset()
    await updateSubmissionOccupiedSlots([{
      token: 'student-token',
      occupiedSlots: {},
    }])
    const written = updateDoc.mock.calls[0]?.[1] as Record<string, unknown>
    expect(written).not.toHaveProperty('reopenedSlots') // 未指定はキーを作らない(部分更新で既存値が残る)
  })
})

// spec-group-lesson §C 回帰防止: 室長が生徒日程表の「登録」で決めた集団参加/オプションを
// 提出ドキュメントへ書き戻す。書き戻さないと doc が空のままになり、購読の反映(doc→ローカル)が
// 室長の手動設定を空で上書きして消す(生徒日程表で集団に入れても最新表示/再読込で消える回帰)。
describe('markLectureSubmissionDocAsSubmitted (室長登録の集団参加を doc へ書き戻す)', () => {
  beforeEach(() => {
    existingData.mockReset()
    setDoc.mockReset()
    updateDoc.mockReset()
  })

  it('集団参加/オプションを提出ドキュメントに書き戻してロックする', async () => {
    existingData.mockReturnValue({
      status: 'pending',
      groupClassParticipation: {},
      optionChecks: {},
      availableGroupClassSubjects: ['集団理科', '集団社会'],
    })

    await markLectureSubmissionDocAsSubmitted('student-token', {
      groupClassParticipation: { 集団理科: true },
      optionChecks: { '0': true },
    })

    expect(setDoc).not.toHaveBeenCalled()
    const writtenDoc = updateDoc.mock.calls[0]?.[1] as Record<string, unknown>
    expect(writtenDoc.status).toBe('submitted')
    expect(writtenDoc.submittedAt).toEqual(expect.any(String))
    expect(writtenDoc.groupClassParticipation).toEqual({ 集団理科: true })
    expect(writtenDoc.optionChecks).toEqual({ '0': true })
  })

  it('フィールド未指定なら既存値を保全する(講師経路など後方互換)', async () => {
    existingData.mockReturnValue({
      status: 'pending',
      groupClassParticipation: { 集団社会: true },
      optionChecks: { '1': true },
    })

    await markLectureSubmissionDocAsSubmitted('teacher-token')

    // 部分更新: 未指定のフィールドはキーを作らない＝既存値が残る。
    const writtenDoc = updateDoc.mock.calls[0]?.[1] as Record<string, unknown>
    expect(writtenDoc.status).toBe('submitted')
    expect(writtenDoc).not.toHaveProperty('groupClassParticipation')
    expect(writtenDoc).not.toHaveProperty('optionChecks')
  })

  // INV-07 回帰防止(2026-11-03): 読み(pending)→書きの間に保護者が提出しても、その内容を古い data で消さない。
  // 丸ごと書き戻し(setDoc({ ...data, ... }))に戻すと、読んだ時点の空の不可コマ・希望科目数を書いてしまう。
  it('読んだ doc の提出内容(不可コマ・希望科目数など)を書き込みに含めない', async () => {
    existingData.mockReturnValue({ status: 'pending', unavailableSlots: [], subjectSlots: {}, subjectDurations: {}, regularOnly: false, occupiedSlots: {} })
    await markLectureSubmissionDocAsSubmitted('student-token', { groupClassParticipation: {} })
    const writtenDoc = updateDoc.mock.calls[0]?.[1] as Record<string, unknown>
    expect(Object.keys(writtenDoc).sort()).toEqual(['groupClassParticipation', 'status', 'submittedAt'])
  })

  it('既に提出済みなら何も書き込まない(再提出ロック)', async () => {
    existingData.mockReturnValue({ status: 'submitted', groupClassParticipation: {} })

    await markLectureSubmissionDocAsSubmitted('student-token', { groupClassParticipation: { 集団理科: true } })

    expect(setDoc).not.toHaveBeenCalled()
    expect(updateDoc).not.toHaveBeenCalled()
  })
})

// 本番データ保護(2026-07-19): 開発用教室でも本番と同じく「常にロック/リセット」する方針に変更したため、
// 書き込み関数側で doc.classroomId を権威に「別教室の doc には書かない」低レベルガードを追加した。
// このガードが消えると、開発用教室で他教室(本番)由来トークンをロック/リセットし本番docを汚染する回帰になる。
describe('本番データ保護: 別教室 doc への書き込みを弾く (expectedClassroomId ガード)', () => {
  beforeEach(() => {
    existingData.mockReset()
    setDoc.mockReset()
    updateDoc.mockReset()
  })

  it('mark: doc.classroomId が期待教室と一致すればロックする', async () => {
    existingData.mockReturnValue({ status: 'pending', classroomId: 'dev-classroom', groupClassParticipation: {}, optionChecks: {} })
    await markLectureSubmissionDocAsSubmitted('tok', undefined, 'dev-classroom')
    const written = updateDoc.mock.calls[0]?.[1] as Record<string, unknown>
    expect(written.status).toBe('submitted')
  })

  it('mark: doc.classroomId が別教室なら書き込まない(本番docを提出済みにしない)', async () => {
    existingData.mockReturnValue({ status: 'pending', classroomId: 'prod-classroom', groupClassParticipation: {}, optionChecks: {} })
    await markLectureSubmissionDocAsSubmitted('tok', undefined, 'dev-classroom')
    expect(updateDoc).not.toHaveBeenCalled()
  })

  it('mark: expectedClassroomId 未指定なら従来どおり書き込む(後方互換)', async () => {
    existingData.mockReturnValue({ status: 'pending', classroomId: 'prod-classroom', groupClassParticipation: {}, optionChecks: {} })
    await markLectureSubmissionDocAsSubmitted('tok')
    expect(updateDoc).toHaveBeenCalled()
  })

  it('reset: doc.classroomId が別教室なら書き込まない', async () => {
    existingData.mockReturnValue({ status: 'submitted', classroomId: 'prod-classroom', unavailableSlots: ['2026-07-25_3'] })
    await resetLectureSubmissionDoc('tok', 'dev-classroom')
    expect(updateDoc).not.toHaveBeenCalled()
  })

  it('reset: doc.classroomId が一致すれば pending に戻す', async () => {
    existingData.mockReturnValue({ status: 'submitted', classroomId: 'dev-classroom', unavailableSlots: ['2026-07-25_3'] })
    await resetLectureSubmissionDoc('tok', 'dev-classroom')
    const written = updateDoc.mock.calls[0]?.[1] as Record<string, unknown>
    expect(written.status).toBe('pending')
  })

  it('guardAndReset: expectedClassroomId を reset まで貫通し、別教室なら書き込まない', async () => {
    existingData.mockReturnValue({ status: 'submitted', classroomId: 'prod-classroom', unavailableSlots: ['2026-07-25_3'] })
    const guard = createRecentlyResetGuard(2500, { set: () => 0, clear: () => {} })
    await guardAndResetLectureSubmissionDoc(guard, 'tok', 'dev-classroom')
    expect(updateDoc).not.toHaveBeenCalled()
  })

  // 設計判断の固定(regression-reviewer 指摘): doc.classroomId が空/未設定の旧トークンは
  // expectedClassroomId 指定でも「弾かない=書き込む」(後方互換)。稼働 doc は writeSubmissionDocs で
  // 必ず classroomId を持つため実データでは踏まれないが、将来ここを「弾く」に変えたら気づける形で固定する。
  it('mark: doc.classroomId が空/未設定なら expectedClassroomId 指定でも書き込む(旧トークン後方互換)', async () => {
    existingData.mockReturnValue({ status: 'pending', groupClassParticipation: {}, optionChecks: {} }) // classroomId 無し
    await markLectureSubmissionDocAsSubmitted('tok', undefined, 'dev-classroom')
    expect(updateDoc).toHaveBeenCalled()
    existingData.mockReturnValue({ status: 'pending', classroomId: '', groupClassParticipation: {}, optionChecks: {} }) // 空文字
    updateDoc.mockReset()
    await markLectureSubmissionDocAsSubmitted('tok', undefined, 'dev-classroom')
    expect(updateDoc).toHaveBeenCalled()
  })

  // 別教室 doc でも guard.add 自体は行われる(reset だけ弾く)。害はないが挙動を明示。
  it('guardAndReset: 別教室でも guard へ add はする(reset のみ弾く)', async () => {
    existingData.mockReturnValue({ status: 'submitted', classroomId: 'prod-classroom', unavailableSlots: [] })
    const added: string[] = []
    const guard = { add: (t: string) => { added.push(t) }, has: () => false, clear: () => {} }
    await guardAndResetLectureSubmissionDoc(guard, 'tok', 'dev-classroom')
    expect(added).toEqual(['tok'])
    expect(updateDoc).not.toHaveBeenCalled()
  })
})

// B3 回帰防止: 購読直後の初回スナップショットは isInitial=true で配信し、
// 起動/教室切替の直後に過去の提出を「新着」通知しないようにする。
describe('subscribeLectureSubmissions initial-snapshot flag', () => {
  beforeEach(() => {
    onSnapshotCallback = null
  })

  function fakeSnapshot(tokens: string[]) {
    return {
      docChanges: () => tokens.map((token) => ({
        type: 'added' as const,
        doc: {
          id: token,
          data: () => ({
            sessionId: 's1',
            personType: 'student' as const,
            personId: 'p1',
            unavailableSlots: [],
            subjectSlots: {},
            subjectDurations: {},
            regularOnly: false,
          }),
        },
      })),
    }
  }

  it('marks the first snapshot as initial and subsequent ones as not initial', () => {
    const calls: Array<{ entries: SubmissionChangeEntry[]; isInitial: boolean }> = []
    subscribeLectureSubmissions('classroom-1', (entries, isInitial) => {
      calls.push({ entries, isInitial })
    })
    expect(onSnapshotCallback).toBeTypeOf('function')

    onSnapshotCallback?.(fakeSnapshot(['token-a']))
    onSnapshotCallback?.(fakeSnapshot(['token-b']))

    expect(calls).toHaveLength(2)
    expect(calls[0].isInitial).toBe(true)
    expect(calls[0].entries.map((entry) => entry.token)).toEqual(['token-a'])
    expect(calls[1].isInitial).toBe(false)
    expect(calls[1].entries.map((entry) => entry.token)).toEqual(['token-b'])
  })

  it('passes notifiedAt through to the change entry (null when absent)', () => {
    const calls: Array<{ entries: SubmissionChangeEntry[] }> = []
    subscribeLectureSubmissions('classroom-1', (entries) => {
      calls.push({ entries })
    })

    onSnapshotCallback?.({
      docChanges: () => [
        {
          type: 'added' as const,
          doc: { id: 'notified', data: () => ({ sessionId: 's1', personType: 'student', personId: 'p1', submittedAt: '2026-07-20T00:00:00.000Z', notifiedAt: '2026-07-20T00:00:00.000Z' }) },
        },
        {
          type: 'added' as const,
          doc: { id: 'fresh', data: () => ({ sessionId: 's1', personType: 'student', personId: 'p2', submittedAt: '2026-07-21T00:00:00.000Z' }) },
        },
      ],
    })

    expect(calls[0].entries.map((e) => [e.token, e.notifiedAt])).toEqual([
      ['notified', '2026-07-20T00:00:00.000Z'],
      ['fresh', null],
    ])
  })
})

describe('markLectureSubmissionsNotified', () => {
  beforeEach(() => {
    existingData.mockReset()
    setDoc.mockReset()
    updateDoc.mockReset()
  })

  it('records notifiedAt = submittedAt via a partial updateDoc (does not overwrite submission content)', async () => {
    existingData.mockReturnValue({ classroomId: 'classroom-1', status: 'submitted', submittedAt: '2026-07-20T00:00:00.000Z' })

    await markLectureSubmissionsNotified([{ token: 'student-token', submittedAt: '2026-07-20T00:00:00.000Z' }], 'classroom-1')

    // INV-07: 全上書き(setDoc)ではなく notifiedAt だけの部分更新(並行再提出のクロバー窓を閉じる)。
    expect(setDoc).not.toHaveBeenCalled()
    expect(updateDoc).toHaveBeenCalledWith(
      { token: 'student-token' },
      { notifiedAt: '2026-07-20T00:00:00.000Z' },
    )
  })

  it('is idempotent: skips the write when already notified for the same submittedAt', async () => {
    existingData.mockReturnValue({ classroomId: 'classroom-1', status: 'submitted', submittedAt: '2026-07-20T00:00:00.000Z', notifiedAt: '2026-07-20T00:00:00.000Z' })

    await markLectureSubmissionsNotified([{ token: 'student-token', submittedAt: '2026-07-20T00:00:00.000Z' }], 'classroom-1')

    expect(updateDoc).not.toHaveBeenCalled()
  })

  it('does not write to a submission doc belonging to another classroom (本番データ保護)', async () => {
    existingData.mockReturnValue({ classroomId: 'other-classroom', status: 'submitted', submittedAt: '2026-07-20T00:00:00.000Z' })

    await markLectureSubmissionsNotified([{ token: 'foreign-token', submittedAt: '2026-07-20T00:00:00.000Z' }], 'classroom-1')

    expect(updateDoc).not.toHaveBeenCalled()
  })
})

// 集団参加の選択肢の後埋め(spec-group-lesson §C)。2026-11-03 に部分更新(INV-07)と別教室ガード(INV-08)へ。
describe('updateSubmissionGroupClassEligibility', () => {
  beforeEach(() => {
    existingData.mockReset()
    setDoc.mockReset()
    updateDoc.mockReset()
  })

  it('未提出の doc に選べる集団科目だけを部分更新で書く(提出内容は書かない)', async () => {
    existingData.mockReturnValue({ status: 'pending', availableGroupClassSubjects: [], unavailableSlots: [] })
    await updateSubmissionGroupClassEligibility('student-token', ['集団理科'])
    expect(setDoc).not.toHaveBeenCalled()
    expect(updateDoc).toHaveBeenCalledWith({ token: 'student-token' }, { availableGroupClassSubjects: ['集団理科'] })
  })

  it('提出済み・同値・別教室の doc には書かない', async () => {
    existingData.mockReturnValue({ status: 'submitted', availableGroupClassSubjects: [] })
    await updateSubmissionGroupClassEligibility('t1', ['集団理科'])
    existingData.mockReturnValue({ status: 'pending', availableGroupClassSubjects: ['集団理科'] })
    await updateSubmissionGroupClassEligibility('t2', ['集団理科'])
    existingData.mockReturnValue({ status: 'pending', classroomId: 'prod-classroom', availableGroupClassSubjects: [] })
    await updateSubmissionGroupClassEligibility('t3', ['集団理科'], 'dev-classroom')
    expect(updateDoc).not.toHaveBeenCalled()
  })
})

// 学年ごとの講習期間(2026-12-04・spec-special-session-submission §A-2-4 / §A-2-5・INV-07 / INV-09)
describe('提出用QRの期間(生徒ごとの期間・期間の書き直し)', () => {
  const session = {
    id: 'session_spring',
    label: '2027 春期講習',
    startDate: '2027-03-20',
    endDate: '2027-04-14',
    studentBasePeriod: { startDate: '2027-03-20', endDate: '2027-04-07' },
    gradePeriods: [{ grades: ['中3'], startDate: '2027-03-20', endDate: '2027-04-14' }],
    teacherInputs: {},
    studentInputs: {},
    createdAt: '2026-12-04T00:00:00.000Z',
    updatedAt: '2026-12-04T00:00:00.000Z',
  }
  const settings = { closedWeekdays: [0], holidayDates: [], forceOpenDates: [] }

  it('period を渡した生徒の新規文書はその期間、渡さない生徒・講師は講習の期間', async () => {
    const { newTokens } = await ensureSubmissionTokens(
      session,
      [
        { id: 's_period', name: '生徒A', availableSubjects: ['英'], period: { startDate: '2027-03-20', endDate: '2027-04-07' } },
        { id: 's_plain', name: '生徒B', availableSubjects: ['英'] },
      ],
      [{ id: 't1', name: '講師A' }],
      settings,
      [1, 2, 3],
    )
    const byPerson = new Map(newTokens.map((entry) => [entry.doc.personId, entry.doc]))
    expect(byPerson.get('s_period')).toMatchObject({ sessionStartDate: '2027-03-20', sessionEndDate: '2027-04-07' })
    expect(byPerson.get('s_plain')).toMatchObject({ sessionStartDate: '2027-03-20', sessionEndDate: '2027-04-14' })
    expect(byPerson.get('t1')).toMatchObject({ sessionStartDate: '2027-03-20', sessionEndDate: '2027-04-14' })
  })

  it('後追い反映に期間を渡すと sessionStartDate / sessionEndDate が入り、提出内容のキーは入らない(INV-07)', () => {
    const patch = buildSubmissionDistributionPatch({ token: 'tk', occupiedSlots: {}, sessionStartDate: '2027-03-20', sessionEndDate: '2027-04-21' })
    expect(patch).toMatchObject({ sessionStartDate: '2027-03-20', sessionEndDate: '2027-04-21' })
    for (const key of ['status', 'unavailableSlots', 'subjectSlots', 'subjectDurations', 'groupClassParticipation', 'optionChecks', 'regularOnly', 'submittedAt', 'notifiedAt']) {
      expect(patch, key).not.toHaveProperty(key)
    }
  })

  it('期間を渡さない後追い反映は期間のキーを作らない(今と同じ)', () => {
    const patch = buildSubmissionDistributionPatch({ token: 'tk', occupiedSlots: {} })
    expect(patch).not.toHaveProperty('sessionStartDate')
    expect(patch).not.toHaveProperty('sessionEndDate')
  })

  it('提出済みの文書にも期間だけは書き直す(提出内容は書かない・INV-07)', async () => {
    existingData.mockReset()
    updateDoc.mockReset()
    existingData.mockReturnValue({ classroomId: 'room-1', status: 'submitted', unavailableSlots: ['2027-03-21_1'], subjectSlots: { 英: 2 }, sessionStartDate: '2027-03-20', sessionEndDate: '2027-04-14' })
    await updateSubmissionOccupiedSlots([{ token: 'tk', occupiedSlots: {}, sessionStartDate: '2027-03-20', sessionEndDate: '2027-04-21' }], 'room-1')
    expect(updateDoc).toHaveBeenCalledTimes(1)
    const written = updateDoc.mock.calls[0][1] as Record<string, unknown>
    expect(written).toMatchObject({ sessionStartDate: '2027-03-20', sessionEndDate: '2027-04-21' })
    expect(written).not.toHaveProperty('status')
    expect(written).not.toHaveProperty('unavailableSlots')
    expect(written).not.toHaveProperty('subjectSlots')
  })
})

// 緑が丘校の報告(2026-12-23): 定休日の日曜を営業日にしても、発行済みの提出用QRが「休校日」のままだった。
// 後追い反映が holidayDates しか書かず、closedWeekdays / forceOpenDates が発行時のまま残っていた。
describe('後追い反映の休日設定(定休日・強制開校日)', () => {
  const SUBMISSION_CONTENT_KEYS = ['status', 'unavailableSlots', 'subjectSlots', 'subjectDurations', 'groupClassParticipation', 'optionChecks', 'regularOnly', 'submittedAt', 'notifiedAt']

  beforeEach(() => {
    existingData.mockReset()
    updateDoc.mockReset()
  })

  it('定休日と強制開校日を渡すと両方が書かれる', () => {
    const patch = buildSubmissionDistributionPatch({ token: 'tk', occupiedSlots: {}, closedWeekdays: [0], forceOpenDates: ['2026-12-27'] })
    expect(patch).toMatchObject({ closedWeekdays: [0], forceOpenDates: ['2026-12-27'] })
  })

  it('空の強制開校日・定休日も書く(営業日の取り消しを伝える)', () => {
    const patch = buildSubmissionDistributionPatch({ token: 'tk', occupiedSlots: {}, closedWeekdays: [], forceOpenDates: [] })
    expect(patch.closedWeekdays).toEqual([])
    expect(patch.forceOpenDates).toEqual([])
  })

  it('渡さなければキーを作らない(既存値を残す)', () => {
    const patch = buildSubmissionDistributionPatch({ token: 'tk', occupiedSlots: {} })
    expect(patch).not.toHaveProperty('closedWeekdays')
    expect(patch).not.toHaveProperty('forceOpenDates')
  })

  it('提出済みの文書にも書くが、提出内容は書かない(INV-07)', async () => {
    existingData.mockReturnValue({ classroomId: 'room-1', status: 'submitted', unavailableSlots: ['2026-12-26_1'], closedWeekdays: [0], forceOpenDates: [] })
    await updateSubmissionOccupiedSlots([{ token: 'tk', occupiedSlots: {}, closedWeekdays: [0], forceOpenDates: ['2026-12-27'] }], 'room-1')
    expect(updateDoc).toHaveBeenCalledTimes(1)
    const written = updateDoc.mock.calls[0][1] as Record<string, unknown>
    expect(written).toMatchObject({ closedWeekdays: [0], forceOpenDates: ['2026-12-27'] })
    for (const key of SUBMISSION_CONTENT_KEYS) expect(written, key).not.toHaveProperty(key)
  })

  it('反映後の文書で提出ページは 2026-12-27(日) を休校日にしない', () => {
    const issued = { closedWeekdays: [0], holidayDates: [] as string[], forceOpenDates: [] as string[] }
    const reflected = { ...issued, ...buildSubmissionDistributionPatch({ token: 'tk', occupiedSlots: {}, holidayDates: [], closedWeekdays: [0], forceOpenDates: ['2026-12-27'] }) } as typeof issued
    const sunday = (doc: typeof issued) => buildAvailableDates('2026-12-26', '2026-12-28', doc.closedWeekdays, doc.forceOpenDates, doc.holidayDates, [1]).find((row) => row.dateKey === '2026-12-27')
    expect(sunday(issued)?.isClosed).toBe(true)
    expect(sunday(reflected)?.isClosed).toBe(false)
  })
})
