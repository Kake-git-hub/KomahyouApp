import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// 週単位の分割保存 段階 C(変わった部品だけ送る・docs/spec-save-restore.md §9-4・§9-17 段階 C の実装メモ)の配線をソース走査で固定する
// (index.ts は firebase-admin を初期化するため関数単位では読み込めない。saveHistory.wiring.test.ts と同じ作法)。
// 判定そのものは純関数(snapshotPartsWriter.ts・snapshotPartsWriter.test.ts)。ここは「どこで・どの順で呼ぶか」を固定する。
// ★最重要: 従来の形(payload 全体)の保存は、書く文書・目次・判定の順を変えない(段階 B と同じ道を toSnapshotPartsToWrite で通る)。
const indexTs = readFileSync(fileURLToPath(new URL('./index.ts', import.meta.url)), 'utf8')

function slice(source: string, start: string, end: string) {
  const from = source.indexOf(start)
  const to = source.indexOf(end, from + start.length)
  expect(from, start).toBeGreaterThan(-1)
  expect(to, end).toBeGreaterThan(from)
  return source.slice(from, to)
}

const save = slice(indexTs, 'async function saveClassroomSnapshotFromCallable', 'export const saveClassroomSnapshot = onCall(')
const writer = slice(indexTs, 'async function saveClassroomSnapshotAsParts(', '// 講習履歴(生徒1人の出席・休み・振替・配置の一覧)を返す。')

describe('partsSave の受け付け(§9-4-1・§9-4-4 1〜3)', () => {
  it('partsSave があるときは payload の必須検査を通らない。無ければ従来どおり payload が必須', () => {
    expect(save).toContain('const isPartsSaveRequest = typeof partsSaveRaw !== \'undefined\' && partsSaveRaw !== null')
    expect(save).toContain("const legacySanitizedPayload = isPartsSaveRequest ? null : sanitizeForFirestore(readPayloadObject(rawData.payload, 'payload'))")
    expect(save).not.toContain("const payload = readPayloadObject(rawData.payload, 'payload')")
  })

  it('部品の解凍・検査は権限の確認のあと・記録の照合の前。gunzip には出力の上限つきの関数を渡す', () => {
    const member = save.indexOf('const memberRef = await requireClassroomAccessMember(')
    const decode = save.indexOf('const decoded = buildSnapshotPartsFromPartsSave(partsSaveRaw, { gunzipBase64: gunzipBase64Utf8 })')
    const attempt = save.indexOf('const existingAttemptSnapshot = await saveAttemptRef.get()')
    expect(member).toBeGreaterThan(-1)
    expect(decode).toBeGreaterThan(member)
    expect(attempt).toBeGreaterThan(decode)
  })

  it('ok:false と baseVersion の欠け(unchanged があるのに無い)は invalid-argument ＋ parts-invalid 通知(throw の前に await)', () => {
    const invalid = slice(save, 'const decoded = buildSnapshotPartsFromPartsSave(', "{ reason: 'parts-invalid', detail: invalidReason })")
    expect(invalid).toContain('const invalidReason = decoded.ok ? resolvePartsSaveBaseVersionError(decoded.value, incomingBaseVersion) : decoded.reason')
    expect(invalid).toContain("kind: 'parts-invalid'")
    expect(invalid.indexOf("kind: 'parts-invalid'")).toBeLessThan(invalid.indexOf("throw new HttpsError('invalid-argument', PARTS_INVALID_ERROR_MESSAGE,"))
    // 記録(saveAttempts)は書かない(受け付けで止める)。
    expect(invalid).not.toContain('saveAttemptRef.set(')
  })

  it('端末の診断(partsSave.diag)は数値だけを丸めて記録用に取り出す(保存の可否・ハッシュに入れない)', () => {
    expect(save).toContain('const incomingClientDiag = isPartsSaveRequest && isPlainObject(partsSaveRaw) ? normalizePartsSaveClientDiag(partsSaveRaw.diag) : null')
    const writerTs = readFileSync(fileURLToPath(new URL('./snapshotPartsWriter.ts', import.meta.url)), 'utf8')
    const builder = slice(writerTs, 'export function buildSnapshotPartsFromPartsSave', '\n}\n')
    expect(builder).not.toContain('diag')
  })
})

describe('PARTS_FORMAT_UNSUPPORTED(§9-17 段階 C・§9-4-7)', () => {
  it('書く形式が旧形式・前回の文書が目次でないときは、記録を書く前・古い画面の拒否の前に返す(通知しない)', () => {
    const unsupported = save.indexOf("if (incoming.kind === 'parts-save' && (writeFormat !== 'weekly-parts' || !isSnapshotPartsManifest(previousSnapshotData))) {")
    expect(unsupported).toBeGreaterThan(save.indexOf('const writeFormat = resolveSnapshotWriteFormat({'))
    expect(unsupported).toBeLessThan(save.indexOf("if (writeFormat === 'weekly-parts' && !isClientNewEnoughForSnapshotParts(incomingClient.appVersion)) {"))
    expect(unsupported).toBeLessThan(save.indexOf('saveAttemptRef.set('))
    const block = slice(save, "if (incoming.kind === 'parts-save' && (writeFormat !== 'weekly-parts'", '\n  }\n')
    expect(block).toContain("throw new HttpsError('failed-precondition', buildPartsFormatUnsupportedMessage(), { reason: 'parts-format-unsupported' })")
    expect(block).not.toContain('notifySaveFailureByMail(')
  })

  it('旧形式の書き手へは従来の形しか来ない(partsSave なら同じ拒否)', () => {
    const legacyWriter = save.slice(save.indexOf('// 以下は旧形式(1 文書)の書き手'))
    expect(legacyWriter).toContain("if (incoming.kind !== 'legacy') {\n    throw new HttpsError('failed-precondition', buildPartsFormatUnsupportedMessage(), { reason: 'parts-format-unsupported' })")
    expect(legacyWriter).toContain('const sanitizedPayload = incoming.sanitizedPayload')
  })
})

describe('同じ saveId の照合(§9-4-4 4・§9-17 段階 C・INV-03)', () => {
  it('旧形式の書き手の記録は従来どおり教室データ全体のハッシュで先に照合。partsSave と分割形式の書き手の記録は後回し', () => {
    expect(save).toContain("const deferAttemptCheck = incoming.kind === 'parts-save' || isPartsKeyedSaveAttempt(existingAttemptData)")
    expect(save).toContain('if (existingAttemptSnapshot.exists && !deferAttemptCheck) {')
    expect(save).toContain("throw new HttpsError('already-exists', '同じ saveId で異なる保存内容が送信されました。')")
  })

  it('分割形式の書き手は、部品のハッシュ計算のあと・空データの事前検査と started の記録の前に全体ハッシュで照合する', () => {
    const toWrite = writer.indexOf('const toWrite: SnapshotPartsToWrite = incoming.kind === \'legacy\'')
    const replay = writer.indexOf('const replayDecision = resolveSaveAttemptReplay({')
    const guard = writer.indexOf('await assertNoSnapshotDataLoss({')
    const started = writer.indexOf("status: 'started'")
    expect(toWrite).toBeGreaterThan(-1)
    expect(replay).toBeGreaterThan(toWrite)
    expect(guard).toBeGreaterThan(replay)
    expect(started).toBeGreaterThan(guard)
    expect(writer).toContain("acceptedHashes: incoming.kind === 'legacy' ? [toWrite.compositeHash, incoming.payloadHash] : [toWrite.compositeHash],")
    expect(writer).toContain("if (replayDecision === 'mismatch') throw new HttpsError('already-exists', '同じ saveId で異なる保存内容が送信されました。')")
    // 記録の鍵(payloadHash)は全体ハッシュ。hashScheme で見分ける。
    expect(writer).toContain('payloadHash: toWrite.compositeHash,')
  })

  it('検証済みリプレイの応答にも compositeHash・partHashes(目次から・saveId が同じときだけ)・sendMode を載せる', () => {
    const replay = slice(writer, "if (replayDecision === 'verified-replay') {", 'return respondVerifiedSaveAttemptReplay({')
    expect(replay).toContain('const replayManifest = resolveReplayManifestHashes(params.previousSnapshotData, saveId)')
    const respond = slice(writer, 'return respondVerifiedSaveAttemptReplay({', '\n    })\n')
    expect(respond).toContain('compositeHash: replayManifest?.compositeHash ?? toWrite.compositeHash,')
    expect(respond).toContain('...(replayManifest ? { partHashes: replayManifest.partHashes } : {}),')
    expect(respond).toContain('sendMode,')
  })
})

describe('分割形式の書き手は toWrite だけを見る(Task 2 レビュー申し送り 1・5)', () => {
  it('built を参照しない(従来の形は toSnapshotPartsToWrite で包むだけ)', () => {
    expect(writer).not.toMatch(/\bbuilt\b/u)
    expect(writer).toContain('? toSnapshotPartsToWrite(buildSnapshotParts(incoming.sanitizedPayload), countClassroomManagementData(incoming.sanitizedPayload))')
    expect(writer).toContain(': incoming.toWrite')
  })

  it('目次へ入れる dataByteLength は従来の形だけ渡す(partsSave は計画が目次の rawBytes から出す)', () => {
    const tx = slice(writer, 'txResult = await firestore.runTransaction(async (transaction) => {', '  } catch (error) {')
    expect(tx).toContain('toWrite,')
    expect(tx).toContain("...(incoming.kind === 'legacy' ? { dataByteLength } : {}),")
  })

  it('書き込み失敗の見積もり・再送の統計・容量超過の詳細文は toWrite から', () => {
    expect(writer).toContain('const estimatedMax = toWrite.parts.reduce((max, part) => Math.max(max, part.storedBytes), 0)')
    expect(writer).toContain('reusedPartCount: listSnapshotPartKeysForLayout(toWrite.layout).length')
    expect(writer).toContain("throw await buildTooLargeError(`${plan.detail}・${incoming.kind === 'legacy' ? `教室データ(非圧縮)=${dataByteLength}` : `送った部品(非圧縮)=${toWrite.sentRawBytes}`}`, plan.maxDocumentBytes)")
  })

  it('空データの事前検査: 従来の形は教室データ全体、partsSave は core を送ったときだけその件数(送らなければ飛ばす)。止めたら data-loss-guard 通知', () => {
    expect(writer).toContain("const dataLossGuardTarget = incoming.kind === 'legacy'\n    ? { nextPayload: incoming.sanitizedPayload }\n    : toWrite.sentCoreManagementCount !== null ? { nextManagementCount: toWrite.sentCoreManagementCount } : null")
    const guard = slice(writer, 'if (dataLossGuardTarget) {', 'const partsCollection')
    expect(guard).toContain('await assertNoSnapshotDataLoss({ snapshotRef, previousSnapshot: params.previousSnapshotData, ...dataLossGuardTarget })')
    expect(guard).toContain("kind: 'data-loss-guard'")
    const assertion = slice(indexTs, 'async function assertNoSnapshotDataLoss(', 'function isGoogleDriveBackupConfigured(')
    // 件数を渡されたらその件数で、無ければ教室データ全体から数える(どちらも無ければ 0 件＝止める側)。
    expect(assertion).toContain("const nextManagementCount = typeof params.nextManagementCount === 'number' ? params.nextManagementCount : countClassroomManagementData(params.nextPayload ?? {})")
  })
})

describe('base-mismatch(§9-4-7・INV-07 / INV-14)', () => {
  it('トランザクションの中の計画で判定され(何も書かない)、base-mismatch を記録して PARTS_BASE_MISMATCH を返す。開発者へは知らせない', () => {
    const tx = slice(writer, 'txResult = await firestore.runTransaction(async (transaction) => {', '  } catch (error) {')
    expect(tx).toContain("if (plan.outcome !== 'commit') return { plan, previousDoc: currentDoc }")
    const block = slice(writer, "if (plan.outcome === 'base-mismatch') {", '\n  }\n')
    expect(block).toContain("await recordSaveAttemptFailure('base-mismatch', `base-mismatch: ${plan.keys.join(', ')}`, { mismatchKeys: plan.keys })")
    expect(block).toContain("throw new HttpsError('failed-precondition', buildPartsBaseMismatchMessage(), { reason: 'parts-base-mismatch', keys: plan.keys })")
    expect(block).not.toContain('notifySaveFailureByMail(')
    expect(block).not.toContain("'internal'")
    expect(writer).not.toContain('unexpected-parts-base-mismatch')
  })
})

describe('応答と記録(§9-4-4 9・§9-10・オーナー指示 2026-12-04)', () => {
  it('応答の partHashes は読み戻した目次から(書く材料の partHashes を返さない)。compositeHash・sendMode も返す', () => {
    const response = writer.slice(writer.lastIndexOf('  return {'))
    expect(response).toContain('partHashes: buildSnapshotPartHashMapFromManifest(readback.manifest),')
    expect(response).toContain('compositeHash: readback.manifest.compositeHash,')
    expect(response).toContain('sendMode,')
    expect(response).not.toContain('toWrite.partHashes')
  })

  it('記録: sendMode・送った部品数とキー・受けた量・前回の試行・端末の診断(buildPartsSaveAttemptRecord)。失敗の記録と最後に serverMs', () => {
    expect(writer).toContain('const sendMode = resolveSnapshotPartsSendMode({ isLegacyPayload: incoming.kind === \'legacy\', toWrite })')
    expect(writer).toContain('const baseParts: Record<string, unknown> = buildPartsSaveAttemptRecord({ toWrite, sendMode, requestBytes, clientDiag: params.incomingClientDiag, previousAttempt: summarizePreviousSaveAttempt(params.existingAttempt) })')
    expect(writer).toContain('partsSave: { ...baseParts, ...extra, serverMs: resolveServerMs(params.receivedAtMs) },')
    // 応答の直前(容量通知のあと)に serverMs を足す。記録の失敗は保存の成否に影響させない。
    const tail = writer.slice(writer.indexOf('resolveSnapshotPartsCapacityNotices(plan)'))
    const final = tail.indexOf('await saveAttemptRef.set({ serverMs: resolveServerMs(params.receivedAtMs) }, { merge: true })')
    expect(final).toBeGreaterThan(-1)
    expect(final).toBeLessThan(tail.indexOf('  return {'))
    expect(save).toContain('const receivedAtMs = Date.now()')
  })

  it('従来の形の応答の payloadHash・dataByteLength は段階 B と同じ値(教室データ全体のハッシュとバイト)', () => {
    const response = writer.slice(writer.lastIndexOf('  return {'))
    expect(response).toContain('payloadHash: incoming.payloadHash,')
    expect(response).toContain('dataByteLength: responseDataByteLength,')
    expect(writer).toContain("const responseDataByteLength = incoming.kind === 'legacy' ? dataByteLength : (readback.manifest.dataByteLength ?? toWrite.sentRawBytes)")
    expect(writer).toContain("const dataByteLength = incoming.kind === 'legacy' ? Buffer.byteLength(JSON.stringify(incoming.sanitizedPayload), 'utf8') : toWrite.sentRawBytes")
  })
})
