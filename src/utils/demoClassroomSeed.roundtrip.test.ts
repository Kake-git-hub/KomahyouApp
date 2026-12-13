// デモ用の教室データを、サーバーの分割保存の書き手(functions/src/snapshotPartsWriter.ts の buildSnapshotParts → planSnapshotPartsCommit)で
// 目次＋部品にし、道具の読み戻し(tools/seedDemoClassroomEntry.ts readClassroomSnapshotDoc = アプリと同じ共有の読み手)で読み戻すと、
// 要約(生徒 30・講師 15・テンプレの机・盤面の授業)が作ったときと同じになる(道具の保存後の検査が実際の保存の形を読めることの確認)。
import { afterEach, describe, expect, it, vi } from 'vitest'

import { buildSnapshotParts, planSnapshotPartsCommit, toSnapshotPartsToWrite } from '../../functions/src/snapshotPartsWriter'
import { readClassroomSnapshotDoc } from '../../tools/seedDemoClassroomEntry'
import { sanitizeForFirestore } from '../integrations/firebase/firestoreSanitize'
import { buildDemoClassroomPayload, summarizeDemoClassroomPayload } from './demoClassroomSeed'
import { buildEmptyClassroomPayload } from './emptyClassroomPayload'

const NOW = new Date('2026-12-14T03:00:00.000Z')

afterEach(() => {
  vi.useRealTimers()
})

describe('サーバーの分割保存の形を道具の読み戻しで読む', () => {
  it('目次＋部品から組み立てた教室データの要約が、作ったデータの要約と同じ', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    const { payload, summary } = buildDemoClassroomPayload({ now: NOW, classroomId: 'roomA', workspaceKey: 'demo', basePayload: buildEmptyClassroomPayload() })
    const sent = sanitizeForFirestore(payload) as unknown as Record<string, unknown>
    const built = buildSnapshotParts(sent)
    const plan = planSnapshotPartsCommit({
      currentDoc: null,
      classroomId: 'roomA',
      snapshotPath: 'workspaces/demo/classroomSnapshots/roomA',
      saveId: 'save-1',
      savedAt: NOW.toISOString(),
      updatedBy: 'uid',
      incomingBaseVersion: undefined,
      toWrite: toSnapshotPartsToWrite(built, 45),
      createdAt: NOW.toISOString(),
    })
    expect(plan.outcome).toBe('commit')
    if (plan.outcome !== 'commit') return
    const partsById = new Map(plan.partWrites.map((write) => [write.docId, write.doc as unknown as Record<string, unknown>]))
    // Firestore REST で読んだ形(JSON)を通す
    const manifest = JSON.parse(JSON.stringify(plan.manifest)) as Record<string, unknown>
    const readback = await readClassroomSnapshotDoc(manifest, {
      fetchPartDocs: async (docIds) => docIds.map((docId) => {
        const doc = partsById.get(docId)
        return doc ? JSON.parse(JSON.stringify(doc)) as Record<string, unknown> : null
      }),
    })
    expect(readback).not.toBeNull()
    expect(summarizeDemoClassroomPayload(readback as never)).toEqual(summary)
  })

  it('作ったばかりの教室(旧形式の data)も読める・部品が欠ければ例外(空の教室にしない)', async () => {
    const empty = await readClassroomSnapshotDoc({ schemaVersion: 1, data: buildEmptyClassroomPayload() as unknown as Record<string, unknown> }, { fetchPartDocs: async () => [] })
    expect((empty as { students: unknown[] }).students).toEqual([])
    await expect(readClassroomSnapshotDoc({ storageFormat: 'weekly-parts', schemaVersion: 1, storageFormatVersion: 1 }, { fetchPartDocs: async () => [] })).rejects.toThrow()
  })
})
