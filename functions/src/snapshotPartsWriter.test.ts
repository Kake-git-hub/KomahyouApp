// 週単位の分割保存 段階 B: サーバーの書き手の純ロジック(docs/spec-save-restore.md §9-4・§9-6・AC-9〜AC-17)。
import { randomBytes } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import {
  assembleClassroomSnapshotFromParts,
  buildSnapshotCompositeHashInputFromManifest,
  buildSnapshotPartHashInput,
  listSnapshotPartContents,
  listSnapshotPartReferences,
  SNAPSHOT_PART_ENCODING,
  stableStringifySnapshotValue,
  type SnapshotPartDoc,
  type SnapshotPartsManifest,
  validateSnapshotPartsSaveShape,
} from './generated/classroomSnapshotParts'
import { FIRESTORE_DOCUMENT_MAX_BYTES } from './snapshotCapacity'
import { assembleSnapshotPartsManifest, decodeSnapshotPartDoc, hashSnapshotPartInput } from './snapshotPartsReader'
import {
  buildQrMergedCorePart,
  buildQrMergeWriterId,
  buildPartsSaveAttemptRecord,
  buildSaveWriterId,
  buildSnapshotPartFromContent,
  buildSnapshotParts,
  buildSnapshotPartsFromPartsSave,
  compressSnapshotPartJson,
  gunzipBase64Utf8,
  isPartsKeyedSaveAttempt,
  mergeLectureSubmissionIntoPayload,
  normalizePartsSaveClientDiag,
  planSnapshotPartsCommit,
  resolvePartsSaveBaseVersionError,
  resolveReferencedSnapshotPartDocIds,
  resolveReplayManifestHashes,
  resolveSaveAttemptReplay,
  resolveSnapshotPartsCapacityNotices,
  resolveSnapshotPartsSendMode,
  sha256Hex,
  shouldRollbackManifestAfterReadbackFailure,
  SNAPSHOT_MANIFEST_SELECT_FIELDS,
  SNAPSHOT_PART_SPLIT_NOTICE_BYTES,
  SNAPSHOT_PARTS_SAVE_MAX_DECODED_BYTES,
  SNAPSHOT_PARTS_SAVE_MAX_SENT_BYTES,
  SNAPSHOT_PARTS_SENT_KEYS_RECORD_LIMIT,
  summarizePreviousSaveAttempt,
  SNAPSHOT_PARTS_TX_MAX_WRITES,
  SNAPSHOT_PARTS_TX_NOTICE_WRITES,
  toSnapshotPartsToWrite,
  verifySnapshotPartsReadback,
  type BuiltSnapshotParts,
  type SnapshotPartsCommitPlan,
  type SnapshotPartsToWrite,
} from './snapshotPartsWriter'
import { countClassroomManagementData } from './classroomManagementCount'
import { buildSnapshotPartDocId, validateSnapshotPartsManifest } from './generated/classroomSnapshotParts'

const SNAPSHOT_PATH = 'workspaces/main/classroomSnapshots/c1'

function buildPayload(options: { studentName?: string; weekCount?: number; extraWeekCell?: Record<string, unknown> } = {}) {
  const week = (dateKey: string) => [1, 2].map((slot) => ({ id: `${dateKey}#${slot}`, dateKey, slotNumber: slot, desks: [{ students: [{ studentId: 's1', status: 'attended' }], teacherId: 't1' }], ...(options.extraWeekCell ?? {}) }))
  const weeks = Array.from({ length: options.weekCount ?? 3 }, (_, index) => week(`2026-05-${String(11 + index * 7).padStart(2, '0')}`))
  return {
    screen: 'board',
    classroomSettings: { deskCount: 14 },
    managers: [], teachers: [{ id: 't1', name: '講師A' }], students: [{ id: 's1', name: options.studentName ?? '生徒A' }],
    regularLessons: [], groupLessons: [], specialSessions: [{ id: 'ss1', studentInputs: { s1: { regularBreakSlots: ['x'] } }, teacherInputs: {} }], autoAssignRules: [], pairConstraints: [],
    boardState: { weeks, weekIndex: 1, selectedCellId: '', suppressedRegularLessonOccurrences: ['x'] },
  }
}

type CommitInputOverrides = Partial<Omit<Parameters<typeof planSnapshotPartsCommit>[0], 'toWrite'>> & {
  payload?: Record<string, unknown>
  built?: BuiltSnapshotParts
  managementCount?: number
  toWrite?: SnapshotPartsToWrite
}

/** 従来の形(built・managementCount)は toSnapshotPartsToWrite で包むだけ(段階 C 前のテストの期待値は変えない)。 */
function commitInput(overrides: CommitInputOverrides = {}) {
  const { payload: payloadOverride, built: builtOverride, managementCount, toWrite, ...rest } = overrides
  const payload = payloadOverride ?? buildPayload()
  const built = builtOverride ?? buildSnapshotParts(payload)
  return {
    currentDoc: null,
    classroomId: 'c1',
    snapshotPath: SNAPSHOT_PATH,
    saveId: 'save-0001',
    savedAt: '2026-10-28T00:00:00.000Z',
    updatedBy: 'uid-manager',
    incomingBaseVersion: undefined,
    toWrite: toWrite ?? toSnapshotPartsToWrite(built, managementCount ?? 2),
    dataByteLength: 1000,
    createdAt: '2026-10-28T00:00:01.000Z',
    ...rest,
  }
}

/** 計画の書き込みを「Firestore に書いた」体で持つ(部品文書の置き場)。 */
function applyPlan(store: Map<string, Record<string, unknown>>, plan: SnapshotPartsCommitPlan) {
  if (plan.outcome !== 'commit') throw new Error(`commit ではない: ${plan.outcome}`)
  for (const write of plan.partWrites) store.set(write.docId, write.doc as unknown as Record<string, unknown>)
  return plan.manifest
}

/** 読み直した目次 manifestDoc を、計画(plan)が書いたはずの目次・部品と照合する。期待値は plan.manifest から(読み直した側を信用しない)。 */
function readbackOf(store: Map<string, Record<string, unknown>>, manifestDoc: SnapshotPartsManifest, plan: Extract<SnapshotPartsCommitPlan, { outcome: 'commit' }>) {
  const writtenParts = plan.partWrites.map((write) => ({ partKey: write.partKey, docId: write.docId, hash: write.doc.hash }))
  return verifySnapshotPartsReadback({
    manifestDoc,
    expected: { saveId: plan.manifest.saveId ?? '', version: plan.manifest.version ?? 0, compositeHash: plan.manifest.compositeHash },
    writtenParts,
    partDocs: writtenParts.map((part) => store.get(part.docId) ?? null),
  })
}

describe('buildSnapshotParts(部品・ハッシュ・圧縮・全体ハッシュ)', () => {
  it('core / board / 週ごとの部品を作り、読み手(decode + hash)で元に戻る。全体ハッシュは目次から再計算した値と一致する(AC-16)', async () => {
    const payload = buildPayload()
    const built = buildSnapshotParts(payload)
    expect(built.parts.map((part) => part.partKey)).toEqual(['core', 'board', 'week:2026-05-11', 'week:2026-05-18', 'week:2026-05-25'])
    for (const part of built.parts) {
      const doc = { encoding: SNAPSHOT_PART_ENCODING, compressedData: part.compressedData }
      const content = decodeSnapshotPartDoc(doc)
      expect(hashSnapshotPartInput(buildSnapshotPartHashInput(content))).toBe(part.hash)
      expect(part.rawBytes).toBe(Buffer.byteLength(part.json, 'utf8'))
      expect(part.storedBytes).toBe(part.compressedData.length)
    }
    const plan = planSnapshotPartsCommit(commitInput({ built }))
    expect(plan.outcome).toBe('commit')
    const manifest = (plan as Extract<SnapshotPartsCommitPlan, { outcome: 'commit' }>).manifest
    expect(sha256Hex(buildSnapshotCompositeHashInputFromManifest(manifest))).toBe(built.compositeHash)
  })

  it('boardState が null の教室は core だけ(board も週も無し)', () => {
    const built = buildSnapshotParts({ ...buildPayload(), boardState: null })
    expect(built.parts.map((part) => part.partKey)).toEqual(['core'])
    const plan = planSnapshotPartsCommit(commitInput({ built }))
    expect(plan.outcome).toBe('commit')
    const manifest = (plan as Extract<SnapshotPartsCommitPlan, { outcome: 'commit' }>).manifest
    expect(manifest.hasBoardState).toBe(false)
    expect(manifest.parts.board).toBeUndefined()
    expect(manifest.weeks).toEqual([])
  })
})

describe('planSnapshotPartsCommit(トランザクションの中の判定)', () => {
  it('旧形式(または文書なし)からの最初の保存は全部品を書き、版数は +1(AC-17 の移行)', () => {
    const plan = planSnapshotPartsCommit(commitInput({ currentDoc: { schemaVersion: 1, version: 7, dataEncoding: 'gzip-base64', compressedData: 'x' }, incomingBaseVersion: 7 }))
    expect(plan.outcome).toBe('commit')
    if (plan.outcome !== 'commit') return
    expect(plan.nextVersion).toBe(8)
    expect(plan.writtenPartKeys).toHaveLength(5)
    expect(plan.reusedPartKeys).toEqual([])
    expect(plan.writeCount).toBe(6)
    expect(plan.manifest).toMatchObject({ storageFormat: 'weekly-parts', storageFormatVersion: 1, version: 8, saveId: 'save-0001', lastWriter: 'save', managementCount: 2, hasBoardState: true })
    expect(plan.manifest).not.toHaveProperty('compressedData')
    expect(plan.manifest).not.toHaveProperty('data')
    expect(plan.partWrites[0].docId).toBe(`core~-~v8~${buildSaveWriterId('save-0001')}`)
    expect(plan.partWrites[0].doc).toMatchObject({ classroomId: 'c1', kind: 'core', key: '-', encoding: 'gzip-base64', createdBy: 'save-0001', createdForVersion: 8 })
    expect(plan.manifest.weeks.map((week) => week.key)).toEqual(['2026-05-11', '2026-05-18', '2026-05-25'])
  })

  it('1 週だけ変えた保存は、その週(と board)だけ新しい ID で書き、他は目次の文書を再利用する(AC-6 のサーバー側)', () => {
    const store = new Map<string, Record<string, unknown>>()
    const first = planSnapshotPartsCommit(commitInput({ incomingBaseVersion: 0 }))
    const manifest = applyPlan(store, first)
    const edited = buildPayload()
    ;(edited.boardState.weeks[1][0] as Record<string, unknown>).memo = '変更'
    const second = planSnapshotPartsCommit(commitInput({ currentDoc: manifest, saveId: 'save-0002', incomingBaseVersion: 1, built: buildSnapshotParts(edited) }))
    expect(second.outcome).toBe('commit')
    if (second.outcome !== 'commit') return
    expect(second.writtenPartKeys).toEqual(['week:2026-05-18'])
    expect(second.reusedPartKeys).toEqual(['core', 'board', 'week:2026-05-11', 'week:2026-05-25'])
    expect(second.writeCount).toBe(2)
    expect(second.manifest.parts.core.docId).toBe(manifest.parts.core.docId)
    expect(second.manifest.weeks[1].docId).toBe(`week~2026-05-18~v2~${buildSaveWriterId('save-0002')}`)
    expect(second.manifest.weeks[0].docId).toBe(manifest.weeks[0].docId)
    expect(second.manifest.compositeHash).not.toBe(manifest.compositeHash)
    // 再利用した部品と新しい部品で組み立てると編集後の教室データになる。
    applyPlan(store, second)
    const assembled = assembleClassroomSnapshotFromParts(second.manifest, (ref) => {
      const doc = store.get(ref.docId)
      if (!doc) return null
      const content = decodeSnapshotPartDoc(doc)
      return { content, hash: hashSnapshotPartInput(buildSnapshotPartHashInput(content)) }
    })
    expect(stableStringifySnapshotValue(assembled)).toBe(stableStringifySnapshotValue(edited))
  })

  it('目次の saveId が同じ再送は何も書かずに確定済みとして返す(AC-12 後半・INV-03)', () => {
    const first = planSnapshotPartsCommit(commitInput({ incomingBaseVersion: 0 }))
    const manifest = applyPlan(new Map(), first)
    const replay = planSnapshotPartsCommit(commitInput({ currentDoc: manifest, saveId: 'save-0001', incomingBaseVersion: 0 }))
    expect(replay).toEqual({ outcome: 'already-committed', manifest })
  })

  it('「記録はあるが目次は前のまま」の再送は版数照合を受ける(AC-12 前半): 版数が食い違えば STALE・合えば通常どおり書く', () => {
    const first = planSnapshotPartsCommit(commitInput({ incomingBaseVersion: 0 }))
    const manifest = applyPlan(new Map(), first)
    const stale = planSnapshotPartsCommit(commitInput({ currentDoc: manifest, saveId: 'save-0002', incomingBaseVersion: 0 }))
    expect(stale).toEqual({ outcome: 'stale', previousVersion: 1, incomingBaseVersion: 0 })
    const ok = planSnapshotPartsCommit(commitInput({ currentDoc: manifest, saveId: 'save-0002', incomingBaseVersion: 1 }))
    expect(ok.outcome).toBe('commit')
    // 旧クライアント(baseVersion なし)は従来どおり照合しない。
    const legacyClient = planSnapshotPartsCommit(commitInput({ currentDoc: manifest, saveId: 'save-0003', incomingBaseVersion: undefined }))
    expect(legacyClient.outcome).toBe('commit')
  })

  it('別の端末が先に保存した教室へ古い版数で保存すると STALE で、部品は 1 件も増えない(AC-11)', () => {
    const plan = planSnapshotPartsCommit(commitInput({ currentDoc: { storageFormat: 'weekly-parts', version: 12, saveId: 'other' }, incomingBaseVersion: 11 }))
    expect(plan).toEqual({ outcome: 'stale', previousVersion: 12, incomingBaseVersion: 11 })
  })

  it('管理データ 0 件の保存は、目次の managementCount が 1 以上なら拒否(AC-14)。前回も 0 件なら通す', () => {
    const first = planSnapshotPartsCommit(commitInput({ incomingBaseVersion: 0 }))
    const manifest = applyPlan(new Map(), first)
    const empty = planSnapshotPartsCommit(commitInput({ currentDoc: manifest, saveId: 'save-0002', incomingBaseVersion: 1, managementCount: 0 }))
    expect(empty).toEqual({ outcome: 'empty-management-data', previousManagementCount: 2 })
    const emptyAfterEmpty = planSnapshotPartsCommit(commitInput({ currentDoc: { ...manifest, managementCount: 0 }, saveId: 'save-0002', incomingBaseVersion: 1, managementCount: 0 }))
    expect(emptyAfterEmpty.outcome).toBe('commit')
  })

  it('判定の順序: 確定済みの再送 → STALE → 空データ(再送なら STALE も空データも見ない)', () => {
    const first = planSnapshotPartsCommit(commitInput({ incomingBaseVersion: 0 }))
    const manifest = applyPlan(new Map(), first)
    const replay = planSnapshotPartsCommit(commitInput({ currentDoc: manifest, saveId: 'save-0001', incomingBaseVersion: 99, managementCount: 0 }))
    expect(replay.outcome).toBe('already-committed')
    const staleBeforeEmpty = planSnapshotPartsCommit(commitInput({ currentDoc: manifest, saveId: 'save-0002', incomingBaseVersion: 99, managementCount: 0 }))
    expect(staleBeforeEmpty.outcome).toBe('stale')
  })

  it('書き込み件数が 400 件を超える保存は、何も書かずに too-large(AC-10)', () => {
    const plan = planSnapshotPartsCommit(commitInput({ built: buildSnapshotParts(buildPayload({ weekCount: SNAPSHOT_PARTS_TX_MAX_WRITES })) }))
    expect(plan.outcome).toBe('too-large')
    if (plan.outcome !== 'too-large') return
    expect(plan.writeCount).toBe(SNAPSHOT_PARTS_TX_MAX_WRITES + 3)
    expect(plan.detail).toContain('件数')
  })

  it('1 文書の上限(1MiB)を超える部品があれば、部品キーつきで too-large(AC-4)', () => {
    // 圧縮が効かないよう乱数(base64)で埋める(gzip 後も 1MiB を超える週)。
    const noise = randomBytes(900_000).toString('base64')
    const built = buildSnapshotParts(buildPayload({ extraWeekCell: { noise } }))
    const plan = planSnapshotPartsCommit(commitInput({ built }))
    expect(plan.outcome).toBe('too-large')
    if (plan.outcome !== 'too-large') return
    expect(plan.maxDocumentPartKey).toMatch(/^week:/)
    expect(plan.maxDocumentBytes).toBeGreaterThan(FIRESTORE_DOCUMENT_MAX_BYTES)
    expect(plan.detail).toContain(plan.maxDocumentPartKey)
  })

  it('壊れた目次(検査に落ちる)の教室への保存は再利用せず全部品を書き直す(読める状態へ戻す)', () => {
    const broken = { storageFormat: 'weekly-parts', storageFormatVersion: 1, version: 3, saveId: 'old', managementCount: 2, hasBoardState: true, ui: {}, parts: {}, weeks: [], compositeHash: 'x' }
    const plan = planSnapshotPartsCommit(commitInput({ currentDoc: broken, incomingBaseVersion: 3 }))
    expect(plan.outcome).toBe('commit')
    if (plan.outcome !== 'commit') return
    expect(plan.writtenPartKeys).toHaveLength(5)
    expect(plan.nextVersion).toBe(4)
  })
})

describe('部品の文書 ID は書き手ごとに一意(regression-reviewer 中-1・「部品は不変」の前提)', () => {
  it('保存: 実際の形の saveId(時刻_教室_uuid)は先頭 12 文字が同じでも、書き手 ID(saveId の SHA-256 先頭 12 文字)が違うので docId が違う', () => {
    const saveA = '2026-10-28T01:23:45.000Z_c1_0f8e7d6c-1111-4aaa-9bbb-000000000001'
    const saveB = '2026-10-28T09:59:59.000Z_c1_0f8e7d6c-2222-4aaa-9bbb-000000000002'
    expect(saveA.slice(0, 12)).toBe(saveB.slice(0, 12))
    const docA = buildSnapshotPartDocId({ kind: 'core', key: '-', version: 5, writerId: buildSaveWriterId(saveA) })
    const docB = buildSnapshotPartDocId({ kind: 'core', key: '-', version: 5, writerId: buildSaveWriterId(saveB) })
    expect(docA).not.toBe(docB)
    expect(buildSaveWriterId(saveA)).toHaveLength(12)
    expect(docA.endsWith(`~${buildSaveWriterId(saveA)}`)).toBe(true)
    // 同じ saveId なら同じ ID(同じ内容の再送は同じ文書へ)。
    expect(buildSaveWriterId(saveA)).toBe(buildSaveWriterId(saveA))
  })

  it('QR: 同じ秒(同じミリ秒)の提出 2 件でも乱数が 12 文字に収まるので docId が違う', () => {
    const nowMs = 1_761_614_400_123
    const a = buildQrMergeWriterId(nowMs, 'abc')
    const b = buildQrMergeWriterId(nowMs, 'xyz')
    expect(a).toHaveLength(12)
    expect(a).not.toBe(b)
    const docA = buildSnapshotPartDocId({ kind: 'core', key: '-', version: 7, writerId: a })
    const docB = buildSnapshotPartDocId({ kind: 'core', key: '-', version: 7, writerId: b })
    expect(docA).not.toBe(docB)
    expect(docA.endsWith(`~${a}`)).toBe(true)
    // 乱数が短い・記号入りでも 12 文字に整える。
    expect(buildQrMergeWriterId(nowMs, '-')).toHaveLength(12)
  })
})

describe('verifySnapshotPartsReadback(読み戻し検証・AC-15)', () => {
  it('目次と書いた部品が一致すれば ok。目次の saveId / version / compositeHash の食い違い・部品の欠け・中身の改変は失敗', () => {
    const store = new Map<string, Record<string, unknown>>()
    const plan = planSnapshotPartsCommit(commitInput({ incomingBaseVersion: 0 }))
    if (plan.outcome !== 'commit') throw new Error('commit ではない')
    const manifest = applyPlan(store, plan)
    expect(readbackOf(store, manifest, plan)).toEqual({ ok: true, manifest, crossedByQrMerge: false })

    expect(readbackOf(store, { ...manifest, saveId: 'other' }, plan)).toMatchObject({ ok: false, detail: expect.stringContaining('saveId') })
    expect(readbackOf(store, { ...manifest, version: 9 }, plan)).toMatchObject({ ok: false, detail: expect.stringContaining('version') })
    expect(readbackOf(store, { ...manifest, compositeHash: 'zzz' }, plan)).toMatchObject({ ok: false, detail: expect.stringContaining('compositeHash') })
    // 目次の部品一覧を書き換えると全体ハッシュと合わない。
    const tampered = { ...manifest, weeks: manifest.weeks.map((week, index) => (index === 0 ? { ...week, hash: 'deadbeef' } : week)) }
    expect(readbackOf(store, tampered, plan)).toMatchObject({ ok: false, detail: expect.stringContaining('全体ハッシュ') })

    const missing = new Map(store)
    missing.delete(plan.partWrites[2].docId)
    expect(readbackOf(missing, manifest, plan)).toMatchObject({ ok: false, detail: expect.stringContaining('部品文書が無い') })

    const corrupted = new Map(store)
    // core(生徒名を含む)を別の生徒名の core で差し替える(board は生徒名を含まないので変わらない)。
    const target = plan.partWrites[0]
    corrupted.set(target.docId, { ...store.get(target.docId)!, compressedData: buildSnapshotParts(buildPayload({ studentName: '別' })).parts[0].compressedData })
    const corruptedResult = readbackOf(corrupted, manifest, plan)
    expect(corruptedResult.ok).toBe(false)
    expect((corruptedResult as { detail: string }).detail).toContain('ハッシュ不一致')
  })

  it('読み戻しの直前に QR マージが割り込んだ(saveId・version 据え置き・core と compositeHash が変わった)ときは、core 以外の書いた部品が参照されていれば成功(regression-reviewer 中-2)', () => {
    const store = new Map<string, Record<string, unknown>>()
    const plan = planSnapshotPartsCommit(commitInput({ incomingBaseVersion: 0 }))
    if (plan.outcome !== 'commit') throw new Error('commit ではない')
    const manifest = applyPlan(store, plan)
    const core = decodeSnapshotPartDoc(store.get(manifest.parts.core.docId)) as Record<string, unknown>
    const merged = mergeLectureSubmissionIntoPayload(core, { sessionId: 'ss1', personType: 'student', personId: 's1', token: 't', now: '2026-10-28T01:00:00.000Z', unavailableSlots: [], subjectSlots: {}, subjectDurations: {}, groupClassParticipation: {}, optionChecks: {}, regularOnly: false })!
    const qr = buildQrMergedCorePart({ manifest, classroomId: 'c1', mergedCore: merged, managementCount: 2, now: '2026-10-28T01:00:00.000Z', writerId: buildQrMergeWriterId(1, 'abc') })!
    store.set(qr.docId, qr.doc as unknown as Record<string, unknown>)
    const result = readbackOf(store, qr.manifest, plan)
    expect(result).toMatchObject({ ok: true, crossedByQrMerge: true })
    // QR 以外の書き手(lastWriter='save')で compositeHash が違えば従来どおり失敗。
    expect(readbackOf(store, { ...qr.manifest, lastWriter: 'save' }, plan)).toMatchObject({ ok: false, detail: expect.stringContaining('compositeHash') })
    // QR マージ後でも、core 以外の部品が差し替わっていれば失敗。
    const tampered = { ...qr.manifest, weeks: qr.manifest.weeks.map((week, index) => (index === 0 ? { ...week, docId: 'week~2026-05-11~v1~other000000' } : week)) }
    tampered.compositeHash = sha256Hex(buildSnapshotCompositeHashInputFromManifest(tampered))
    expect(readbackOf(store, tampered, plan)).toMatchObject({ ok: false, detail: expect.stringContaining('別の文書') })
  })

  it('巻き戻しの判定: 今の目次がこの保存のもの(saveId と compositeHash が一致)のときだけ戻す。QR マージが割り込んだ・別の保存が進んだ・旧形式なら戻さない', () => {
    const plan = planSnapshotPartsCommit(commitInput({ incomingBaseVersion: 0 }))
    if (plan.outcome !== 'commit') throw new Error('commit ではない')
    const manifest = plan.manifest
    expect(shouldRollbackManifestAfterReadbackFailure({ latestDoc: manifest, saveId: 'save-0001', compositeHash: manifest.compositeHash })).toBe(true)
    expect(shouldRollbackManifestAfterReadbackFailure({ latestDoc: { ...manifest, compositeHash: 'changed-by-qr', lastWriter: 'qr-submission' }, saveId: 'save-0001', compositeHash: manifest.compositeHash })).toBe(false)
    expect(shouldRollbackManifestAfterReadbackFailure({ latestDoc: { ...manifest, saveId: 'save-0002' }, saveId: 'save-0001', compositeHash: manifest.compositeHash })).toBe(false)
    expect(shouldRollbackManifestAfterReadbackFailure({ latestDoc: { schemaVersion: 1, version: 1 }, saveId: 'save-0001', compositeHash: manifest.compositeHash })).toBe(false)
    expect(shouldRollbackManifestAfterReadbackFailure({ latestDoc: null, saveId: 'save-0001', compositeHash: manifest.compositeHash })).toBe(false)
  })

  it('書いていない部品(再利用)は読み直さない(writtenParts が空なら目次だけで判定)', () => {
    const plan = planSnapshotPartsCommit(commitInput({ incomingBaseVersion: 0 }))
    if (plan.outcome !== 'commit') throw new Error('commit ではない')
    const result = verifySnapshotPartsReadback({
      manifestDoc: plan.manifest,
      expected: { saveId: 'save-0001', version: 1, compositeHash: plan.manifest.compositeHash },
      writtenParts: [],
      partDocs: [],
    })
    expect(result.ok).toBe(true)
  })

  it('読み戻した部品一式はサーバーの読み手(assembleSnapshotPartsManifest)で元の教室データに戻る', async () => {
    const store = new Map<string, Record<string, unknown>>()
    const payload = buildPayload()
    const plan = planSnapshotPartsCommit(commitInput({ payload, incomingBaseVersion: 0 }))
    const manifest = applyPlan(store, plan)
    const assembled = await assembleSnapshotPartsManifest(manifest, {
      fetchPartDocs: async (docIds) => docIds.map((docId) => store.get(docId) ?? null),
      refetchManifest: async () => manifest,
    })
    expect(stableStringifySnapshotValue(assembled)).toBe(stableStringifySnapshotValue(payload))
  })
})

describe('QR 提出のマージ(§9-6・K-9・INV-07)', () => {
  const submission = {
    sessionId: 'ss1', personType: 'student', personId: 's1', token: 'tok-1234567890abcdef', now: '2026-10-28T01:00:00.000Z',
    unavailableSlots: ['2026-11-01#1'], subjectSlots: { 数学: 2 }, subjectDurations: {}, groupClassParticipation: {}, optionChecks: {}, regularOnly: false,
  }

  it('mergeLectureSubmissionIntoPayload は従来のマージと同じ中身を新しいオブジェクトで返す(元は変えない)。対象の講習が無ければ null', () => {
    const payload = buildPayload()
    const merged = mergeLectureSubmissionIntoPayload(payload, submission)
    expect(merged).not.toBeNull()
    const input = ((merged!.specialSessions as Array<Record<string, unknown>>)[0].studentInputs as Record<string, Record<string, unknown>>).s1
    // 切り出し前の lectureSubmissionApi が書いていたキーと値そのもの(余計なキー・欠けたキーを検出するため toEqual)。
    expect(input).toEqual({
      regularBreakSlots: ['x'],
      unavailableSlots: ['2026-11-01#1'], reopenedSlots: [], subjectSlots: { 数学: 2 }, subjectDurations: {}, groupClassParticipation: {}, optionChecks: {}, regularOnly: false,
      countSubmitted: true, submissionToken: 'tok-1234567890abcdef', submittedAt: submission.now, submissionMethod: 'qr', updatedAt: submission.now,
    })
    // 元のオブジェクトは変えない(トランザクションの再実行で二重反映しない)。
    expect(((payload.specialSessions[0] as Record<string, unknown>).studentInputs as Record<string, Record<string, unknown>>).s1).toEqual({ regularBreakSlots: ['x'] })
    expect(mergeLectureSubmissionIntoPayload(payload, { ...submission, sessionId: 'none' })).toBeNull()
    expect(mergeLectureSubmissionIntoPayload({ ...payload, specialSessions: undefined }, submission)).toBeNull()
    // 講師は科目などを持たない。
    const teacher = mergeLectureSubmissionIntoPayload(payload, { ...submission, personType: 'teacher', personId: 't1' })
    const teacherInput = ((teacher!.specialSessions as Array<Record<string, unknown>>)[0].teacherInputs as Record<string, Record<string, unknown>>).t1
    expect(teacherInput).not.toHaveProperty('subjectSlots')
    expect(teacherInput).toMatchObject({ countSubmitted: true, submissionMethod: 'qr' })
  })

  it('buildQrMergedCorePart は core だけ新しい部品にし、目次の版数・savedAt・saveId は据え置き・lastWriter=qr-submission・compositeHash 更新', () => {
    const store = new Map<string, Record<string, unknown>>()
    const plan = planSnapshotPartsCommit(commitInput({ incomingBaseVersion: 0 }))
    const manifest = applyPlan(store, plan)
    const core = decodeSnapshotPartDoc(store.get(manifest.parts.core.docId)) as Record<string, unknown>
    const mergedCore = mergeLectureSubmissionIntoPayload(core, submission)!
    const writerId = buildQrMergeWriterId(1_700_000_000_000, 'ab12')
    expect(writerId).toBe(`q${(1_700_000_000_000).toString(36)}ab1`)
    const next = buildQrMergedCorePart({ manifest, classroomId: 'c1', mergedCore, managementCount: 2, now: submission.now, writerId })
    expect(next).not.toBeNull()
    expect(next!.docId).toBe(`core~-~v1~${writerId}`)
    expect(next!.doc).toMatchObject({ kind: 'core', key: '-', encoding: 'gzip-base64', createdBy: writerId, createdForVersion: 1, classroomId: 'c1' })
    expect(next!.manifest.version).toBe(manifest.version)
    expect(next!.manifest.savedAt).toBe(manifest.savedAt)
    expect(next!.manifest.saveId).toBe(manifest.saveId)
    expect(next!.manifest.updatedAt).toBe(submission.now)
    expect(next!.manifest.lastWriter).toBe('qr-submission')
    expect(next!.manifest.parts.board).toEqual(manifest.parts.board)
    expect(next!.manifest.weeks).toEqual(manifest.weeks)
    expect(next!.manifest.parts.core.docId).toBe(next!.docId)
    expect(next!.manifest.compositeHash).not.toBe(manifest.compositeHash)
    expect(sha256Hex(buildSnapshotCompositeHashInputFromManifest(next!.manifest))).toBe(next!.manifest.compositeHash)
    // 新しい core を読むと提出が入っている。
    const reread = decodeSnapshotPartDoc(next!.doc as unknown as SnapshotPartDoc) as Record<string, unknown>
    expect(((reread.specialSessions as Array<Record<string, unknown>>)[0].studentInputs as Record<string, Record<string, unknown>>).s1.countSubmitted).toBe(true)
    expect(hashSnapshotPartInput(buildSnapshotPartHashInput(reread))).toBe(next!.manifest.parts.core.hash)
    // 目次が参照する部品は core だけ変わる。
    const before = listSnapshotPartReferences(manifest).map((ref) => ref.docId)
    const after = listSnapshotPartReferences(next!.manifest).map((ref) => ref.docId)
    expect(after.slice(1)).toEqual(before.slice(1))
  })

  it('core の中身が変わらなければ null(何も書かない)', () => {
    const store = new Map<string, Record<string, unknown>>()
    const plan = planSnapshotPartsCommit(commitInput({ incomingBaseVersion: 0 }))
    const manifest = applyPlan(store, plan)
    const core = decodeSnapshotPartDoc(store.get(manifest.parts.core.docId)) as Record<string, unknown>
    expect(buildQrMergedCorePart({ manifest, classroomId: 'c1', mergedCore: core, managementCount: 2, now: submission.now, writerId: 'qr1' })).toBeNull()
  })
})

describe('掃除の参照集合(§9-9・AC-25)', () => {
  it('旧形式の文書は空集合(参照なし)・文書なしも空集合・壊れた目次は null(触らない)・目次は参照中の docId 全部', () => {
    expect(resolveReferencedSnapshotPartDocIds({ schemaVersion: 1, dataEncoding: 'gzip-base64', compressedData: 'x', version: 3 })).toEqual(new Set())
    expect(resolveReferencedSnapshotPartDocIds(null)).toEqual(new Set())
    expect(resolveReferencedSnapshotPartDocIds({ storageFormat: 'weekly-parts', storageFormatVersion: 1, parts: {}, weeks: [], hasBoardState: true, ui: {}, compositeHash: 'x' })).toBeNull()
    const plan = planSnapshotPartsCommit(commitInput({ incomingBaseVersion: 0 }))
    if (plan.outcome !== 'commit') throw new Error('commit ではない')
    expect(resolveReferencedSnapshotPartDocIds(plan.manifest)).toEqual(new Set(listSnapshotPartReferences(plan.manifest).map((ref) => ref.docId)))
  })

  it('select の項目だけに絞った目次でも検査を通り、同じ参照集合になる(項目が漏れると掃除が永久に全教室をスキップする)', () => {
    const plan = planSnapshotPartsCommit(commitInput({ incomingBaseVersion: 0 }))
    if (plan.outcome !== 'commit') throw new Error('commit ではない')
    const selected: Record<string, unknown> = {}
    for (const field of SNAPSHOT_MANIFEST_SELECT_FIELDS) selected[field] = (plan.manifest as unknown as Record<string, unknown>)[field]
    expect(validateSnapshotPartsManifest(selected).ok).toBe(true)
    expect(resolveReferencedSnapshotPartDocIds(selected)).toEqual(resolveReferencedSnapshotPartDocIds(plan.manifest))
  })
})

describe('容量の通知(§9-3-7)', () => {
  it('普段の保存では通知なし。core/board が 512KiB 以上・書き込み件数が 200 件以上で第 2 段の合図', () => {
    const plan = planSnapshotPartsCommit(commitInput({ incomingBaseVersion: 0 }))
    if (plan.outcome !== 'commit') throw new Error('commit ではない')
    expect(resolveSnapshotPartsCapacityNotices(plan)).toMatchObject({ capacityWarning: false, splitCapacityNotice: false })
    expect(resolveSnapshotPartsCapacityNotices({ ...plan, corePartBytes: SNAPSHOT_PART_SPLIT_NOTICE_BYTES })).toMatchObject({ splitCapacityNotice: true, detail: expect.stringContaining('core') })
    expect(resolveSnapshotPartsCapacityNotices({ ...plan, boardPartBytes: SNAPSHOT_PART_SPLIT_NOTICE_BYTES + 1 })).toMatchObject({ splitCapacityNotice: true, detail: expect.stringContaining('board') })
    expect(resolveSnapshotPartsCapacityNotices({ ...plan, writeCount: SNAPSHOT_PARTS_TX_NOTICE_WRITES })).toMatchObject({ splitCapacityNotice: true, detail: expect.stringContaining('件数') })
    expect(resolveSnapshotPartsCapacityNotices({ ...plan, maxDocumentBytes: Math.ceil(FIRESTORE_DOCUMENT_MAX_BYTES * 0.85), maxDocumentPartKey: 'core' })).toMatchObject({ capacityWarning: true })
  })
})

// ---------------------------------------------------------------------------
// 段階 C: partsSave(変わった部品だけ送る)の組み立てと、照合つきの書き込み判定(§9-4-1・§9-4-4・AC-6/11/13/14/16・INV-03/07/14)
// ---------------------------------------------------------------------------

const gunzipDeps = { gunzipBase64: (data: string) => gunzipSync(Buffer.from(data, 'base64')).toString('utf8') }

/**
 * 教室データから partsSave の本体を作る(端末がすること)。unchangedHashes に入れたキーは送らず、その値を申告する。
 * それ以外は sent に入れる(encoding は json か gzip-base64)。
 */
function partsSaveOf(payload: Record<string, unknown>, options: { unchangedHashes?: Record<string, string>; encoding?: 'json' | 'gzip-base64' } = {}) {
  const built = buildSnapshotParts(payload)
  const unchanged = options.unchangedHashes ?? {}
  const sent: Record<string, { encoding: string; data: string }> = {}
  for (const part of built.parts) {
    if (Object.prototype.hasOwnProperty.call(unchanged, part.partKey)) continue
    sent[part.partKey] = options.encoding === 'gzip-base64'
      ? { encoding: 'gzip-base64', data: compressSnapshotPartJson(part.json) }
      : { encoding: 'json', data: part.json }
  }
  return {
    format: 'weekly-parts-v1',
    ui: built.split.ui,
    hasBoardState: built.split.hasBoardState,
    weekKeys: built.split.weeks.map((week) => week.key),
    sent,
    unchanged: { ...unchanged },
  }
}

function decodeOk(raw: unknown): SnapshotPartsToWrite {
  const decoded = buildSnapshotPartsFromPartsSave(raw, gunzipDeps)
  if (!decoded.ok) throw new Error(`ok ではない: ${decoded.reason}`)
  return decoded.value
}

function decodeReason(raw: unknown): string {
  const decoded = buildSnapshotPartsFromPartsSave(raw, gunzipDeps)
  if (decoded.ok) throw new Error('ok になってしまった')
  return decoded.reason
}

/** 最初の保存(全量)を確定させ、目次と部品置き場を返す。 */
function commitFirst(payload: Record<string, unknown> = buildPayload()) {
  const store = new Map<string, Record<string, unknown>>()
  const plan = planSnapshotPartsCommit(commitInput({ payload, incomingBaseVersion: 0 }))
  const manifest = applyPlan(store, plan)
  return { store, manifest }
}

function manifestHashes(manifest: SnapshotPartsManifest): Record<string, string> {
  const map: Record<string, string> = {}
  for (const ref of listSnapshotPartReferences(manifest)) map[ref.partKey] = ref.hash
  return map
}

function pick(record: Record<string, string>, keys: string[]): Record<string, string> {
  const result: Record<string, string> = {}
  for (const key of keys) result[key] = record[key]
  return result
}

describe('toSnapshotPartsToWrite(従来の形を書く材料へ)', () => {
  it('全部品を送った形(unchanged は空)。並び・ハッシュ・全体ハッシュは buildSnapshotParts のまま', () => {
    const built = buildSnapshotParts(buildPayload())
    const toWrite = toSnapshotPartsToWrite(built, 7)
    expect(toWrite.layout).toEqual({ ui: built.split.ui, hasBoardState: true, weekKeys: ['2026-05-11', '2026-05-18', '2026-05-25'] })
    expect(toWrite.parts).toBe(built.parts)
    expect(toWrite.unchanged).toEqual({})
    expect(toWrite.partHashes).toEqual(built.partHashes)
    expect(toWrite.compositeHash).toBe(built.compositeHash)
    expect(toWrite.sentCoreManagementCount).toBe(7)
    expect(toWrite.sentRawBytes).toBe(built.parts.reduce((total, part) => total + part.rawBytes, 0))
  })
})

describe('buildSnapshotPartsFromPartsSave(partsSave の検査・解凍・ハッシュ計算)', () => {
  it('json と gzip-base64 の両方で、全量を送った結果の partHashes・compositeHash が従来の形(buildSnapshotParts)と一致する(AC-16)', () => {
    const payload = buildPayload()
    const built = buildSnapshotParts(payload)
    for (const encoding of ['json', 'gzip-base64'] as const) {
      const toWrite = decodeOk(partsSaveOf(payload, { encoding }))
      expect(toWrite.partHashes).toEqual(built.partHashes)
      expect(toWrite.compositeHash).toBe(built.compositeHash)
      expect(toWrite.parts.map((part) => part.partKey)).toEqual(built.parts.map((part) => part.partKey))
      expect(toWrite.parts.map((part) => part.compressedData)).toEqual(built.parts.map((part) => part.compressedData))
      expect(toWrite.unchanged).toEqual({})
      expect(toWrite.sentCoreManagementCount).toBe(countClassroomManagementData(built.split.core))
      expect(toWrite.sentRawBytes).toBe(built.parts.reduce((total, part) => total + part.rawBytes, 0))
      expect(toWrite.layout).toEqual(toSnapshotPartsToWrite(built, 2).layout)
    }
  })

  it('送られた部品のハッシュは中身からの計算値(申告の hash を混ぜても変わらない)。送らない部品は申告値。core を送らなければ件数は null', () => {
    const payload = buildPayload()
    const built = buildSnapshotParts(payload)
    const fake = 'f'.repeat(64)
    const body = partsSaveOf(payload, { unchangedHashes: { core: fake } })
    ;(body.sent['week:2026-05-11'] as Record<string, unknown>).hash = fake
    const toWrite = decodeOk(body)
    expect(toWrite.partHashes['week:2026-05-11']).toBe(built.partHashes['week:2026-05-11'])
    expect(toWrite.parts.find((part) => part.partKey === 'week:2026-05-11')!.hash).toBe(built.partHashes['week:2026-05-11'])
    expect(toWrite.partHashes.core).toBe(fake)
    expect(toWrite.unchanged).toEqual({ core: fake })
    expect(toWrite.parts.map((part) => part.partKey)).toEqual(['board', 'week:2026-05-11', 'week:2026-05-18', 'week:2026-05-25'])
    expect(toWrite.sentCoreManagementCount).toBeNull()
    expect(toWrite.compositeHash).toBe(sha256Hex(stableStringifySnapshotValue({
      f: 'weekly-parts-v1', ui: built.split.ui, hasBoardState: true, core: fake, board: built.partHashes.board,
      weeks: built.split.weeks.map((week) => [week.key, built.partHashes[`week:${week.key}`]]),
    })))
  })

  it('信用できない入力の形: 本体・sent がオブジェクトでない／sent の値が {encoding, data} でない → ok:false', () => {
    const body = partsSaveOf(buildPayload())
    expect(decodeReason(null)).toBe('format')
    expect(decodeReason('x')).toBe('format')
    expect(decodeReason([])).toBe('format')
    expect(decodeReason({ ...body, sent: undefined })).toBe('sent-invalid')
    expect(decodeReason({ ...body, sent: [] })).toBe('sent-invalid')
    expect(decodeReason({ ...body, sent: 'core' })).toBe('sent-invalid')
    expect(decodeReason({ ...body, sent: { ...body.sent, core: null } })).toBe('sent-invalid:core')
    expect(decodeReason({ ...body, sent: { ...body.sent, core: { encoding: 'brotli', data: '{}' } } })).toBe('sent-invalid:core')
    expect(decodeReason({ ...body, sent: { ...body.sent, core: { encoding: 'json', data: 1 } } })).toBe('sent-invalid:core')
    expect(decodeReason({ ...body, sent: { ...body.sent, core: 'json' } })).toBe('sent-invalid:core')
  })

  it('形の不正(Task 1 の各理由)は解凍の前に落とす', () => {
    const payload = buildPayload()
    const body = partsSaveOf(payload)
    const hashes = buildSnapshotParts(payload).partHashes
    expect(decodeReason({ ...body, format: 'weekly-parts-v2' })).toBe('format')
    expect(decodeReason({ ...body, unchanged: undefined })).toBe('format')
    expect(decodeReason({ ...body, weekKeys: [...body.weekKeys, '2026-05-11'] })).toBe('week-keys-duplicate')
    expect(decodeReason({ ...body, weekKeys: ['2026/05/11', '2026-05-18', '2026-05-25'] })).toBe('part-key-invalid')
    expect(decodeReason({ ...body, unchanged: { core: hashes.core } })).toBe('key-twice:core')
    const { ['week:2026-05-25']: _dropped, ...withoutLastWeek } = body.sent
    expect(decodeReason({ ...body, sent: withoutLastWeek })).toBe('key-missing:week:2026-05-25')
    expect(decodeReason({ ...body, sent: { ...body.sent, 'week:2026-06-01': { encoding: 'json', data: '[]' } } })).toBe('key-extra:week:2026-06-01')
    const withoutCore = partsSaveOf(payload, { unchangedHashes: { core: 'XYZ' } })
    expect(decodeReason(withoutCore)).toBe('hash-invalid:core')
  })

  it('ui は plain object(配列・null・文字列は ui-invalid・目次の検査と同じ基準)', () => {
    const body = partsSaveOf(buildPayload())
    expect(decodeReason({ ...body, ui: [] })).toBe('ui-invalid')
    expect(decodeReason({ ...body, ui: null })).toBe('ui-invalid')
    expect(decodeReason({ ...body, ui: 'board' })).toBe('ui-invalid')
    expect(decodeReason({ ...body, ui: undefined })).toBe('ui-invalid')
    expect(decodeOk({ ...body, ui: {} }).layout.ui).toEqual({})
  })

  it('JSON でない data・解凍できない gzip → ok:false', () => {
    const body = partsSaveOf(buildPayload())
    expect(decodeReason({ ...body, sent: { ...body.sent, core: { encoding: 'json', data: '{not json' } } })).toBe('json-invalid:core')
    expect(decodeReason({ ...body, sent: { ...body.sent, core: { encoding: 'gzip-base64', data: 'bm90IGd6aXA=' } } })).toBe('decode-failed:core')
    const gzNotJson = compressSnapshotPartJson('{not json')
    expect(decodeReason({ ...body, sent: { ...body.sent, board: { encoding: 'gzip-base64', data: gzNotJson } } })).toBe('json-invalid:board')
  })

  it('core・board がオブジェクトでない／週が配列でない／週キーの照合に落ちる → ok:false', () => {
    const body = partsSaveOf(buildPayload())
    expect(decodeReason({ ...body, sent: { ...body.sent, core: { encoding: 'json', data: '[]' } } })).toBe('content-invalid:core')
    expect(decodeReason({ ...body, sent: { ...body.sent, core: { encoding: 'json', data: 'null' } } })).toBe('content-invalid:core')
    expect(decodeReason({ ...body, sent: { ...body.sent, board: { encoding: 'json', data: '"x"' } } })).toBe('content-invalid:board')
    expect(decodeReason({ ...body, sent: { ...body.sent, 'week:2026-05-11': { encoding: 'json', data: '{"cells":[]}' } } })).toBe('content-invalid:week:2026-05-11')
    // 別の週の中身を申告キーに入れる(週キーの日付部分が合わない)。
    expect(decodeReason({ ...body, sent: { ...body.sent, 'week:2026-05-11': body.sent['week:2026-05-18'] } })).toBe('week-key-mismatch:week:2026-05-11')
    // core に盤面・画面の項目が混ざる／board に週・ui の項目が混ざる(組み立て直すと別の教室データになる)。
    expect(decodeReason({ ...body, sent: { ...body.sent, core: { encoding: 'json', data: '{"students":[],"boardState":null}' } } })).toBe('content-invalid:core')
    expect(decodeReason({ ...body, sent: { ...body.sent, core: { encoding: 'json', data: '{"screen":"board"}' } } })).toBe('content-invalid:core')
    expect(decodeReason({ ...body, sent: { ...body.sent, board: { encoding: 'json', data: '{"weeks":[]}' } } })).toBe('content-invalid:board')
    expect(decodeReason({ ...body, sent: { ...body.sent, board: { encoding: 'json', data: '{"weekIndex":0}' } } })).toBe('content-invalid:board')
  })

  it('盤面なしの教室(core だけ)も受ける', () => {
    const payload = { ...buildPayload(), boardState: null }
    const built = buildSnapshotParts(payload)
    const toWrite = decodeOk(partsSaveOf(payload))
    expect(toWrite.layout).toEqual({ ui: built.split.ui, hasBoardState: false, weekKeys: [] })
    expect(toWrite.compositeHash).toBe(built.compositeHash)
  })
})

describe('planSnapshotPartsCommit(差分・照合つき)', () => {
  it('unchanged の申告が目次と全部同じ → commit。書くのは sent のうち目次とハッシュが違う部品だけ、unchanged は目次の文書をそのまま参照(AC-6)', () => {
    const { store, manifest } = commitFirst()
    const edited = buildPayload()
    ;(edited.boardState.weeks[1][0] as Record<string, unknown>).memo = '変更'
    const hashes = manifestHashes(manifest)
    // board は中身が同じでも送る(再利用される)。週 2 だけ変わった。
    const toWrite = decodeOk(partsSaveOf(edited, { unchangedHashes: pick(hashes, ['core', 'week:2026-05-11', 'week:2026-05-25']) }))
    const plan = planSnapshotPartsCommit(commitInput({ currentDoc: manifest, saveId: 'save-0002', incomingBaseVersion: 1, toWrite, dataByteLength: undefined }))
    expect(plan.outcome).toBe('commit')
    if (plan.outcome !== 'commit') return
    expect(plan.writtenPartKeys).toEqual(['week:2026-05-18'])
    expect(plan.reusedPartKeys).toEqual(['core', 'board', 'week:2026-05-11', 'week:2026-05-25'])
    expect(plan.writeCount).toBe(2)
    expect(plan.manifest.parts.core).toEqual(manifest.parts.core)
    expect(plan.manifest.parts.board).toEqual(manifest.parts.board)
    expect(plan.manifest.weeks[0]).toEqual(manifest.weeks[0])
    expect(plan.manifest.weeks[2]).toEqual(manifest.weeks[2])
    expect(plan.manifest.weeks[1].docId).toBe(`week~2026-05-18~v2~${buildSaveWriterId('save-0002')}`)
    // 全体ハッシュは全量で計算した値と同じ。core を送っていないので件数は目次から引き継ぐ。
    expect(plan.manifest.compositeHash).toBe(buildSnapshotParts(edited).compositeHash)
    expect(sha256Hex(buildSnapshotCompositeHashInputFromManifest(plan.manifest))).toBe(plan.manifest.compositeHash)
    expect(plan.managementCount).toBe(2)
    expect(plan.manifest.managementCount).toBe(2)
    // dataByteLength は 目次の rawBytes(送っていない部品)＋送った部品の rawBytes。
    const editedBuilt = buildSnapshotParts(edited)
    const expectedBytes = editedBuilt.parts.reduce((total, part) => total + part.rawBytes, 0)
    expect(plan.dataByteLength).toBe(expectedBytes)
    expect(plan.manifest.dataByteLength).toBe(expectedBytes)
    // 組み立てると編集後の教室データ。
    applyPlan(store, plan)
    const assembled = assembleClassroomSnapshotFromParts(plan.manifest, (ref) => {
      const doc = store.get(ref.docId)
      if (!doc) return null
      const content = decodeSnapshotPartDoc(doc)
      return { content, hash: hashSnapshotPartInput(buildSnapshotPartHashInput(content)) }
    })
    expect(stableStringifySnapshotValue(assembled)).toBe(stableStringifySnapshotValue(edited))
  })

  it('従来の形の commit も managementCount・dataByteLength(目次に入れた値)を結果に載せる。dataByteLength を渡せばその値', () => {
    const plan = planSnapshotPartsCommit(commitInput({ incomingBaseVersion: 0 }))
    if (plan.outcome !== 'commit') throw new Error('commit ではない')
    expect(plan.managementCount).toBe(2)
    expect(plan.dataByteLength).toBe(1000)
    expect(plan.manifest.dataByteLength).toBe(1000)
  })

  it('申告が 1 つ違う(QR マージで core が変わった)→ base-mismatch でそのキーだけ返り、書き込み 0 件(AC-13・INV-07)', () => {
    const { store, manifest } = commitFirst()
    const core = decodeSnapshotPartDoc(store.get(manifest.parts.core.docId)) as Record<string, unknown>
    const merged = mergeLectureSubmissionIntoPayload(core, { sessionId: 'ss1', personType: 'student', personId: 's1', token: 't', now: '2026-10-28T01:00:00.000Z', unavailableSlots: [], subjectSlots: {}, subjectDurations: {}, groupClassParticipation: {}, optionChecks: {}, regularOnly: false })!
    const qr = buildQrMergedCorePart({ manifest, classroomId: 'c1', mergedCore: merged, managementCount: 2, now: '2026-10-28T01:00:00.000Z', writerId: buildQrMergeWriterId(1, 'abc') })!
    // 端末は QR マージ前の目次のハッシュを知っている。
    const hashes = manifestHashes(manifest)
    const toWrite = decodeOk(partsSaveOf(buildPayload(), { unchangedHashes: pick(hashes, ['core', 'board', 'week:2026-05-11']) }))
    const plan = planSnapshotPartsCommit(commitInput({ currentDoc: qr.manifest, saveId: 'save-0002', incomingBaseVersion: 1, toWrite }))
    expect(plan).toEqual({ outcome: 'base-mismatch', keys: ['core'] })
    // core を足して送り直せば commit(手元の core が正)。
    const resend = decodeOk(partsSaveOf(buildPayload(), { unchangedHashes: pick(hashes, ['board', 'week:2026-05-11']) }))
    const ok = planSnapshotPartsCommit(commitInput({ currentDoc: qr.manifest, saveId: 'save-0002', incomingBaseVersion: 1, toWrite: resend }))
    expect(ok.outcome).toBe('commit')
    if (ok.outcome !== 'commit') return
    expect(ok.writtenPartKeys).toEqual(['core'])
  })

  it('判定の順: 確定済みの再送 → A1(STALE)→ base-mismatch(AC-11・AC-12)', () => {
    const { manifest } = commitFirst()
    const wrong = decodeOk(partsSaveOf(buildPayload(), { unchangedHashes: { core: 'a'.repeat(64) } }))
    expect(planSnapshotPartsCommit(commitInput({ currentDoc: manifest, saveId: 'save-0002', incomingBaseVersion: 0, toWrite: wrong })))
      .toEqual({ outcome: 'stale', previousVersion: 1, incomingBaseVersion: 0 })
    expect(planSnapshotPartsCommit(commitInput({ currentDoc: manifest, saveId: 'save-0001', incomingBaseVersion: 0, toWrite: wrong })))
      .toEqual({ outcome: 'already-committed', manifest })
    expect(planSnapshotPartsCommit(commitInput({ currentDoc: manifest, saveId: 'save-0002', incomingBaseVersion: 1, toWrite: wrong })))
      .toEqual({ outcome: 'base-mismatch', keys: ['core'] })
  })

  it('目次が旧形式・文書なし・壊れている で unchanged が 1 つでもある → base-mismatch で unchanged の全キー(並びの順・Review Focus 3)', () => {
    const { manifest } = commitFirst()
    const hashes = manifestHashes(manifest)
    const toWrite = decodeOk(partsSaveOf(buildPayload(), { unchangedHashes: pick(hashes, ['week:2026-05-25', 'core', 'week:2026-05-11']) }))
    const broken = { storageFormat: 'weekly-parts', storageFormatVersion: 1, version: 1, saveId: 'old', managementCount: 2, hasBoardState: true, ui: {}, parts: {}, weeks: [], compositeHash: 'x' }
    const legacy = { schemaVersion: 1, version: 1, dataEncoding: 'gzip-base64', compressedData: 'x' }
    for (const currentDoc of [null, legacy, broken]) {
      // 版数照合は通す(旧クライアントと同じく baseVersion なし)。照合の対象は unchanged だけ。
      expect(planSnapshotPartsCommit(commitInput({ currentDoc, saveId: 'save-0002', incomingBaseVersion: undefined, toWrite })))
        .toEqual({ outcome: 'base-mismatch', keys: ['core', 'week:2026-05-11', 'week:2026-05-25'] })
    }
    // 全量(unchanged が空)なら従来どおり全部品を書く(読める状態へ戻す)。
    const full = decodeOk(partsSaveOf(buildPayload()))
    const plan = planSnapshotPartsCommit(commitInput({ currentDoc: broken, saveId: 'save-0002', incomingBaseVersion: 1, toWrite: full }))
    expect(plan.outcome).toBe('commit')
    if (plan.outcome !== 'commit') return
    expect(plan.writtenPartKeys).toHaveLength(5)
  })

  it('core が unchanged → 目次の managementCount を引き継ぎ、空データ拒否に当たらない。0 件の core を送る → 拒否(AC-14・Review Focus 4)', () => {
    const { manifest } = commitFirst()
    const hashes = manifestHashes(manifest)
    const withCount = { ...manifest, managementCount: 5 }
    const keepCore = decodeOk(partsSaveOf(buildPayload(), { unchangedHashes: pick(hashes, ['core']) }))
    const kept = planSnapshotPartsCommit(commitInput({ currentDoc: withCount, saveId: 'save-0002', incomingBaseVersion: 1, toWrite: keepCore }))
    expect(kept.outcome).toBe('commit')
    if (kept.outcome !== 'commit') return
    expect(kept.managementCount).toBe(5)
    expect(kept.manifest.managementCount).toBe(5)

    const emptyPayload = { ...buildPayload(), teachers: [], students: [] }
    const emptyCore = decodeOk(partsSaveOf(emptyPayload, { unchangedHashes: pick(hashes, ['board', 'week:2026-05-11', 'week:2026-05-18', 'week:2026-05-25']) }))
    expect(emptyCore.sentCoreManagementCount).toBe(0)
    expect(planSnapshotPartsCommit(commitInput({ currentDoc: manifest, saveId: 'save-0002', incomingBaseVersion: 1, toWrite: emptyCore })))
      .toEqual({ outcome: 'empty-management-data', previousManagementCount: 2 })
    // 前回も 0 件なら通す(従来どおり)。
    expect(planSnapshotPartsCommit(commitInput({ currentDoc: { ...manifest, managementCount: 0 }, saveId: 'save-0002', incomingBaseVersion: 1, toWrite: emptyCore })).outcome).toBe('commit')
  })

  it('core が unchanged なのに目次の managementCount が数でない → core を送り直させる(base-mismatch・件数を推測で埋めない)', () => {
    const { manifest } = commitFirst()
    const hashes = manifestHashes(manifest)
    const { managementCount: _dropped, ...withoutCount } = manifest
    const keepCore = decodeOk(partsSaveOf(buildPayload(), { unchangedHashes: pick(hashes, ['core']) }))
    expect(planSnapshotPartsCommit(commitInput({ currentDoc: withoutCount, saveId: 'save-0002', incomingBaseVersion: 1, toWrite: keepCore })))
      .toEqual({ outcome: 'base-mismatch', keys: ['core'] })
  })

  it('目次に無い週キーを unchanged で申告 → base-mismatch。目次にある週を並びから外す(週の削除)→ commit で目次から消える', () => {
    const { manifest } = commitFirst()
    const hashes = manifestHashes(manifest)
    const fourWeeks = buildPayload({ weekCount: 4 })
    const fourBuilt = buildSnapshotParts(fourWeeks)
    const extraWeekPartKey = `week:${fourBuilt.split.weeks[3].key}`
    expect(manifest.weeks.map((week) => `week:${week.key}`)).not.toContain(extraWeekPartKey)
    const unknownWeek = decodeOk(partsSaveOf(fourWeeks, { unchangedHashes: { ...pick(hashes, ['core', 'board']), [extraWeekPartKey]: fourBuilt.partHashes[extraWeekPartKey] } }))
    expect(planSnapshotPartsCommit(commitInput({ currentDoc: manifest, saveId: 'save-0002', incomingBaseVersion: 1, toWrite: unknownWeek })))
      .toEqual({ outcome: 'base-mismatch', keys: [extraWeekPartKey] })

    const twoWeeks = buildPayload({ weekCount: 2 })
    const removed = decodeOk(partsSaveOf(twoWeeks, { unchangedHashes: pick(hashes, ['core', 'board', 'week:2026-05-11', 'week:2026-05-18']) }))
    expect(removed.parts).toEqual([])
    const plan = planSnapshotPartsCommit(commitInput({ currentDoc: manifest, saveId: 'save-0002', incomingBaseVersion: 1, toWrite: removed }))
    expect(plan.outcome).toBe('commit')
    if (plan.outcome !== 'commit') return
    expect(plan.writtenPartKeys).toEqual([])
    expect(plan.writeCount).toBe(1)
    expect(plan.manifest.weeks.map((week) => week.key)).toEqual(['2026-05-11', '2026-05-18'])
    expect(plan.manifest.compositeHash).toBe(buildSnapshotParts(twoWeeks).compositeHash)
  })
})

// ---------------------------------------------------------------------------
// 段階 C Task 3: 配線が使う純関数(受け付けの上限・送り方の記録・同じ saveId の照合・リプレイの応答)
// ---------------------------------------------------------------------------

describe('buildSnapshotPartFromContent(部品 1 つを作る処理は 1 か所・Task 2 レビュー申し送り 8)', () => {
  it('従来の形(buildSnapshotParts)の各部品と同じ値になる(json・hash・圧縮・rawBytes・storedBytes)', () => {
    for (const payload of [buildPayload(), { ...buildPayload(), boardState: null }]) {
      const built = buildSnapshotParts(payload)
      const contents = listSnapshotPartContents(built.split)
      expect(contents.map((entry) => entry.partKey)).toEqual(built.parts.map((part) => part.partKey))
      contents.forEach((entry, index) => {
        expect(buildSnapshotPartFromContent(entry)).toEqual(built.parts[index])
      })
    }
  })
})

describe('従来の形を分けたものは partsSave の形の検査を必ず通る(Task 1 レビュー申し送り)', () => {
  const dateLessWeek = [{ id: 'x#1', slotNumber: 1, desks: [] }]
  const fixtures: Array<[string, Record<string, unknown>]> = [
    ['普段の教室', buildPayload()],
    ['週が 0', buildPayload({ weekCount: 0 })],
    ['盤面なし', { ...buildPayload(), boardState: null }],
    ['同じ開始日の週 2 つ(~2)', (() => {
      const payload = buildPayload()
      return { ...payload, boardState: { ...payload.boardState, weeks: [...payload.boardState.weeks, payload.boardState.weeks[0]] } }
    })()],
    ['日付の無い週 2 つ(nodate・nodate~2)', (() => {
      const payload = buildPayload()
      return { ...payload, boardState: { ...payload.boardState, weeks: [...payload.boardState.weeks, dateLessWeek, []] } }
    })()],
    ['旧 { cells } 形の週', (() => {
      const payload = buildPayload()
      return { ...payload, boardState: { ...payload.boardState, weeks: payload.boardState.weeks.map((cells) => ({ cells })) } }
    })()],
  ]
  it.each(fixtures)('%s: 全部品を sent にしても、どの部品を unchanged にしても null', (_label, payload) => {
    const built = buildSnapshotParts(payload)
    const layout = toSnapshotPartsToWrite(built, 1).layout
    const allKeys = built.parts.map((part) => part.partKey)
    expect(validateSnapshotPartsSaveShape({ format: 'weekly-parts-v1', hasBoardState: layout.hasBoardState, weekKeys: layout.weekKeys, sentKeys: allKeys, unchanged: {} })).toBeNull()
    for (const key of allKeys) {
      expect(validateSnapshotPartsSaveShape({
        format: 'weekly-parts-v1', hasBoardState: layout.hasBoardState, weekKeys: layout.weekKeys,
        sentKeys: allKeys.filter((candidate) => candidate !== key), unchanged: { [key]: built.partHashes[key] },
      })).toBeNull()
    }
    // 端末の作る本体そのものも組み立てに通る。
    expect(decodeOk(partsSaveOf(payload)).compositeHash).toBe(built.compositeHash)
  })
})

describe('partsSave の受け付けの上限(Task 2 レビュー申し送り 4)', () => {
  it('上限の値: sent の data の総量は 32MiB(呼び出しの受け付け上限と同じ)・解凍後の合計は 64MiB', () => {
    expect(SNAPSHOT_PARTS_SAVE_MAX_SENT_BYTES).toBe(32 * 1024 * 1024)
    expect(SNAPSHOT_PARTS_SAVE_MAX_DECODED_BYTES).toBe(64 * 1024 * 1024)
  })

  it('sent の data の総量が上限を超えたら解凍の前に sent-too-large。超えなければ sentDataBytes に受けた量', () => {
    const body = partsSaveOf(buildPayload())
    const total = Object.values(body.sent).reduce((sum, entry) => sum + Buffer.byteLength(entry.data, 'utf8'), 0)
    let called = 0
    const deps = { gunzipBase64: () => { called += 1; return '' } }
    const over = buildSnapshotPartsFromPartsSave(body, { ...deps, maxSentBytes: total - 1 })
    expect(over).toEqual({ ok: false, reason: 'sent-too-large' })
    expect(called).toBe(0)
    const ok = buildSnapshotPartsFromPartsSave(body, { ...gunzipDeps, maxSentBytes: total })
    expect(ok.ok).toBe(true)
    if (!ok.ok) return
    expect(ok.sentDataBytes).toBe(total)
  })

  it('gunzip には残りの解凍上限を maxOutputLength として渡す。上限を超える解凍は decoded-too-large(json の部品も合計に数える)', () => {
    const payload = buildPayload()
    const gz = partsSaveOf(payload, { encoding: 'gzip-base64' })
    const seen: number[] = []
    const decoded = buildSnapshotPartsFromPartsSave(gz, {
      gunzipBase64: (data: string, maxOutputLength: number) => { seen.push(maxOutputLength); return gunzipBase64Utf8(data, maxOutputLength) },
    })
    expect(decoded.ok).toBe(true)
    expect(seen[0]).toBe(SNAPSHOT_PARTS_SAVE_MAX_DECODED_BYTES)
    // 2 つ目以降は使った分だけ減る。
    const built = buildSnapshotParts(payload)
    expect(seen[1]).toBe(SNAPSHOT_PARTS_SAVE_MAX_DECODED_BYTES - built.parts[0].rawBytes)

    const coreBytes = built.parts[0].rawBytes
    expect(buildSnapshotPartsFromPartsSave(gz, { gunzipBase64: gunzipBase64Utf8, maxDecodedBytes: coreBytes - 1 })).toEqual({ ok: false, reason: 'decoded-too-large:core' })
    const json = partsSaveOf(payload)
    expect(buildSnapshotPartsFromPartsSave(json, { ...gunzipDeps, maxDecodedBytes: coreBytes + 1 })).toEqual({ ok: false, reason: 'decoded-too-large:board' })
  })

  it('gunzipBase64Utf8: 上限以内なら文字列、超えたら ERR_BUFFER_TOO_LARGE の例外(ガベージの解凍も例外)', () => {
    const data = compressSnapshotPartJson(JSON.stringify({ a: 'x'.repeat(1000) }))
    expect(JSON.parse(gunzipBase64Utf8(data, 10_000))).toEqual({ a: 'x'.repeat(1000) })
    expect(() => gunzipBase64Utf8(data, 100)).toThrow()
    try {
      gunzipBase64Utf8(data, 100)
    } catch (error) {
      expect((error as { code?: string }).code).toBe('ERR_BUFFER_TOO_LARGE')
    }
    expect(() => gunzipBase64Utf8('bm90IGd6aXA=', 10_000)).toThrow()
  })
})

describe('送り方と記録(§9-10・オーナー指示 2026-12-04「確認が面倒にならないよう」)', () => {
  it('sendMode: 従来の形 = legacy／partsSave で unchanged が空 = full／ほか = delta', () => {
    const payload = buildPayload()
    const built = buildSnapshotParts(payload)
    expect(resolveSnapshotPartsSendMode({ isLegacyPayload: true, toWrite: toSnapshotPartsToWrite(built, 2) })).toBe('legacy')
    expect(resolveSnapshotPartsSendMode({ isLegacyPayload: false, toWrite: decodeOk(partsSaveOf(payload)) })).toBe('full')
    expect(resolveSnapshotPartsSendMode({ isLegacyPayload: false, toWrite: decodeOk(partsSaveOf(payload, { unchangedHashes: { core: built.partHashes.core } })) })).toBe('delta')
  })

  it('clientDiag: 数値だけを 0〜600000 の整数に丸め、ほかの項目は捨てる。無い・形が違う・数値が 1 つも無いときは null', () => {
    expect(normalizePartsSaveClientDiag({ attempt: 2, buildMs: 123.6, previousSaveTotalMs: 4567, name: '生徒A', extra: { x: 1 } }))
      .toEqual({ attempt: 2, buildMs: 124, previousSaveTotalMs: 4567 })
    expect(normalizePartsSaveClientDiag({ attempt: -3, buildMs: 9_999_999, previousSaveTotalMs: Number.NaN }))
      .toEqual({ attempt: 0, buildMs: 600000 })
    expect(normalizePartsSaveClientDiag({ attempt: '2', buildMs: null })).toBeNull()
    expect(normalizePartsSaveClientDiag(undefined)).toBeNull()
    expect(normalizePartsSaveClientDiag(null)).toBeNull()
    expect(normalizePartsSaveClientDiag([1, 2])).toBeNull()
    expect(normalizePartsSaveClientDiag('x')).toBeNull()
    expect(normalizePartsSaveClientDiag({ attempt: Number.POSITIVE_INFINITY })).toBeNull()
  })

  it('記録の項目: 分割形式の印・全体ハッシュ・送り方・送った部品数とキー(最大 20 個)・受けた量。clientDiag と前回の試行は有るときだけ', () => {
    const base = buildPayload({ weekCount: 0 })
    const weeks = Array.from({ length: 30 }, (_, index) => {
      const dateKey = new Date(Date.UTC(2026, 4, 11 + index * 7)).toISOString().slice(0, 10)
      return [{ id: `${dateKey}#1`, dateKey, slotNumber: 1, desks: [] }]
    })
    const payload = { ...base, boardState: { ...base.boardState, weeks } }
    const toWrite = decodeOk(partsSaveOf(payload))
    const record = buildPartsSaveAttemptRecord({ toWrite, sendMode: 'full', requestBytes: 12345, clientDiag: null, previousAttempt: null })
    expect(record).toEqual({
      storageFormat: 'weekly-parts',
      hashScheme: 'parts-v1',
      compositeHash: toWrite.compositeHash,
      sendMode: 'full',
      sentPartCount: 32,
      sentPartKeys: toWrite.parts.slice(0, 20).map((part) => part.partKey),
      requestBytes: 12345,
    })
    expect(SNAPSHOT_PARTS_SENT_KEYS_RECORD_LIMIT).toBe(20)
    const withDiag = buildPartsSaveAttemptRecord({
      toWrite, sendMode: 'delta', requestBytes: 1, clientDiag: { attempt: 1 }, previousAttempt: { status: 'base-mismatch', mismatchKeys: ['core'] },
    })
    expect(withDiag.clientDiag).toEqual({ attempt: 1 })
    expect(withDiag.previousAttempt).toEqual({ status: 'base-mismatch', mismatchKeys: ['core'] })
  })

  it('前回の試行の要約: 未検証の記録の status と mismatchKeys だけ(無い・検証済み・形が違うときは null)', () => {
    expect(summarizePreviousSaveAttempt(null)).toBeNull()
    expect(summarizePreviousSaveAttempt({ status: 'verified', verified: true })).toBeNull()
    expect(summarizePreviousSaveAttempt({ status: 'base-mismatch', verified: false, mismatchKeys: ['core', 3, 'week:2026-05-11'] }))
      .toEqual({ status: 'base-mismatch', mismatchKeys: ['core', 'week:2026-05-11'] })
    expect(summarizePreviousSaveAttempt({ status: 'started', verified: false })).toEqual({ status: 'started' })
    expect(summarizePreviousSaveAttempt({ verified: false })).toEqual({ status: 'unknown' })
  })

  it('unchanged がある partsSave は baseVersion 必須(無ければ base-version-missing)。全量・従来の形は不要', () => {
    const payload = buildPayload()
    const built = buildSnapshotParts(payload)
    const delta = decodeOk(partsSaveOf(payload, { unchangedHashes: { core: built.partHashes.core } }))
    expect(resolvePartsSaveBaseVersionError(delta, undefined)).toBe('base-version-missing')
    expect(resolvePartsSaveBaseVersionError(delta, 0)).toBeNull()
    expect(resolvePartsSaveBaseVersionError(decodeOk(partsSaveOf(payload)), undefined)).toBeNull()
  })
})

describe('同じ saveId の照合(分割形式で書く保存は全体ハッシュ・§9-17 段階 C・INV-03)', () => {
  it('記録が無ければ none。照合の鍵が合わなければ mismatch、合って検証済みなら verified-replay、未検証なら retry', () => {
    expect(resolveSaveAttemptReplay({ existing: null, acceptedHashes: ['h1'] })).toBe('none')
    expect(resolveSaveAttemptReplay({ existing: { payloadHash: 'h2', verified: true }, acceptedHashes: ['h1'] })).toBe('mismatch')
    expect(resolveSaveAttemptReplay({ existing: { payloadHash: 'h1', verified: true }, acceptedHashes: ['h1'] })).toBe('verified-replay')
    expect(resolveSaveAttemptReplay({ existing: { payloadHash: 'h1', verified: false, status: 'base-mismatch' }, acceptedHashes: ['h1'] })).toBe('retry')
    // 従来の形は、この版より前の分割形式の記録(教室データ全体のハッシュ)とも合わせる。
    expect(resolveSaveAttemptReplay({ existing: { payloadHash: 'full', verified: true }, acceptedHashes: ['composite', 'full'] })).toBe('verified-replay')
    // 鍵が空文字・無いのは合わない扱い。
    expect(resolveSaveAttemptReplay({ existing: { verified: true }, acceptedHashes: ['h1'] })).toBe('mismatch')
    expect(resolveSaveAttemptReplay({ existing: { payloadHash: '', verified: true }, acceptedHashes: ['', 'h1'] })).toBe('mismatch')
  })

  it('分割形式の書き手の記録(hashScheme parts-v1)だけを「後で全体ハッシュで照合する」記録とみなす', () => {
    expect(isPartsKeyedSaveAttempt({ hashScheme: 'parts-v1' })).toBe(true)
    expect(isPartsKeyedSaveAttempt({ hashScheme: 'other' })).toBe(false)
    expect(isPartsKeyedSaveAttempt({ payloadHash: 'x' })).toBe(false)
    expect(isPartsKeyedSaveAttempt(null)).toBe(false)
  })

  it('検証済みリプレイの応答の partHashes は目次から(目次の saveId がこの saveId のときだけ・違えば null で端末は台帳を消す)', () => {
    const { manifest } = commitFirst()
    expect(resolveReplayManifestHashes(manifest, 'save-0001')).toEqual({ compositeHash: manifest.compositeHash, partHashes: manifestHashes(manifest) })
    expect(resolveReplayManifestHashes(manifest, 'save-9999')).toBeNull()
    expect(resolveReplayManifestHashes({ schemaVersion: 1, data: {} }, 'save-0001')).toBeNull()
    expect(resolveReplayManifestHashes(null, 'save-0001')).toBeNull()
    expect(resolveReplayManifestHashes({ ...manifest, parts: {} }, 'save-0001')).toBeNull()
  })
})
