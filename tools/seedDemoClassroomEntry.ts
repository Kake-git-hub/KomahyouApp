// tools/seed-demo-classroom.mjs が esbuild で束ねて使うエントリ(tools/inv-audit.mjs の invAuditEntry.ts と同じ作法)。
// アプリの関数をそのまま呼ぶ(デモデータの組み立て・生徒授業台帳・Firestore 用の sanitize・教室データの読み手)。ネットワークには触れない
// (読み手の部品の取得は呼び出し側が渡す)。
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { sanitizeForFirestore } from '../src/integrations/firebase/firestoreSanitize'
import { isSnapshotPartsManifest, readClassroomSnapshotFromParts, SNAPSHOT_PART_ENCODING } from '../src/utils/classroomSnapshotParts'
import { buildDemoClassroomPayload, summarizeDemoClassroomPayload } from '../src/utils/demoClassroomSeed'
import { buildStudentLessonLedger } from '../src/utils/studentLessonLedger'

export { buildDemoClassroomPayload, buildStudentLessonLedger, isSnapshotPartsManifest, sanitizeForFirestore, summarizeDemoClassroomPayload }

/** 旧形式(1 文書)の盤面は週が { cells } で入っている(Firestore は配列の配列を持てない)。アプリの deserializeBoardState と同じ戻し方。 */
function deserializeBoardState(boardState: unknown) {
  if (!boardState || typeof boardState !== 'object') return null
  const state = boardState as { weeks?: unknown }
  const rawWeeks = Array.isArray(state.weeks) ? state.weeks : []
  return {
    ...(boardState as Record<string, unknown>),
    weeks: rawWeeks.map((week) => (Array.isArray(week) ? week : Array.isArray((week as { cells?: unknown })?.cells) ? (week as { cells: unknown[] }).cells : [])),
  }
}

function deserializeSnapshotPayload(payload: unknown): Record<string, unknown> | null {
  if (!payload || typeof payload !== 'object') return null
  const record = payload as Record<string, unknown>
  return { ...record, boardState: deserializeBoardState(record.boardState) }
}

function decodePartDoc(partDoc: unknown) {
  const doc = partDoc as { encoding?: unknown; compressedData?: unknown } | null
  if (!doc || doc.encoding !== SNAPSHOT_PART_ENCODING || typeof doc.compressedData !== 'string' || !doc.compressedData) {
    throw new Error('部品文書の形が違います。')
  }
  return JSON.parse(gunzipSync(Buffer.from(doc.compressedData, 'base64')).toString('utf8')) as unknown
}

/**
 * 教室データの文書(classroomSnapshots/{id} を JS の値にしたもの)から教室データ全体を読む。アプリの読み手
 * (src/integrations/firebase/workspaceStore.ts readFirebaseSnapshotPayload)と同じ順で形を見分ける:
 *   週単位の分割保存(目次＋部品)→ 共有の読み手 readClassroomSnapshotFromParts(欠け・不一致は例外 = INV-14)/ 旧形式の data / 旧形式の圧縮。
 * 旧形式の分割(chunked / split)は扱わない(例外)。文書が無ければ null。
 */
export async function readClassroomSnapshotDoc(
  doc: Record<string, unknown> | null,
  io: { fetchPartDocs: (docIds: string[]) => Promise<Array<Record<string, unknown> | null>>; refetchManifest?: () => Promise<Record<string, unknown> | null> },
): Promise<Record<string, unknown> | null> {
  if (!doc) return null
  if (isSnapshotPartsManifest(doc)) {
    return readClassroomSnapshotFromParts(doc, {
      fetchParts: (docIds) => io.fetchPartDocs(docIds),
      decodePart: decodePartDoc,
      hash: (input) => createHash('sha256').update(input, 'utf8').digest('hex'),
      refetchManifest: io.refetchManifest,
    })
  }
  if (doc.data && typeof doc.data === 'object') return deserializeSnapshotPayload(doc.data)
  if (doc.dataEncoding === SNAPSHOT_PART_ENCODING && typeof doc.compressedData === 'string' && doc.compressedData) {
    return deserializeSnapshotPayload(JSON.parse(gunzipSync(Buffer.from(doc.compressedData, 'base64')).toString('utf8')))
  }
  throw new Error(`この形式の教室データは読めません(dataEncoding=${String(doc.dataEncoding ?? '(無し)')})。何も書いていません。`)
}
