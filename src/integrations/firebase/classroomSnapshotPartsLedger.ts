// 週単位の分割保存 段階 C(docs/spec-save-restore.md §9-4-2): 教室ごとの「サーバーの目次の部品ハッシュ」の台帳。
//
// 役割:
//  - 読込時(loadFirebaseWorkspaceSnapshot)に、目次(storageFormat='weekly-parts')を組み立てられた教室だけ、その目次の
//    部品ハッシュを版数と組で記録する。旧形式の教室は記録しない(INV-14: 読み手 readFirebaseSnapshotPayload の結果に合わせる)。
//  - 保存成功の応答(saveClassroomSnapshotViaFunction)に partHashes があれば応答の version と組で記録、無ければその教室の台帳を消す。
//    保存が失敗(例外)したときは触らない。
//  - 教室をまたぐ・データを差し替える操作(ログアウト・教室を開く・復元・JSON 読込・初期設定のリセット)で消す(INV-08)。
//  - 差分送信(Task 5)は getClassroomSnapshotPartsLedger で、版数の台帳(classroomSnapshotVersions)と同じ版数のときだけ使う。
//    版数が違えば null(＝全量)。★版数の台帳だけ残って部品の台帳が消えるのは安全(全量になるだけ)。逆は作らない。
//
// classroomSnapshotVersions.ts と同じく単純なモジュールスコープの Map。localStorage などへは保存しない(タブを開き直せば読込で作り直す)。
import {
  buildSnapshotPartHashMapFromManifest,
  isSnapshotPartsManifest,
  validateSnapshotPartsManifest,
} from '../../utils/classroomSnapshotParts'

export type ClassroomSnapshotPartsLedgerEntry = { version: number; partHashes: Record<string, string> }

const ledger = new Map<string, ClassroomSnapshotPartsLedgerEntry>()

function copyPartHashes(partHashes: unknown): Record<string, string> | null {
  if (!partHashes || typeof partHashes !== 'object' || Array.isArray(partHashes)) return null
  const copied: Record<string, string> = {}
  for (const [key, hash] of Object.entries(partHashes as Record<string, unknown>)) {
    if (typeof hash !== 'string' || !hash) return null
    copied[key] = hash
  }
  return copied
}

export function setClassroomSnapshotPartsLedger(classroomId: string, entry: ClassroomSnapshotPartsLedgerEntry): void {
  if (!classroomId) return
  const partHashes = copyPartHashes(entry?.partHashes)
  // 形の合わない記録は持たない。古い台帳を残すと別の版の値で比べてしまうので、その教室の台帳は消す。
  if (typeof entry?.version !== 'number' || !Number.isFinite(entry.version) || !partHashes) {
    ledger.delete(classroomId)
    return
  }
  ledger.set(classroomId, { version: entry.version, partHashes })
}

/** 版数が expectedVersion と同じときだけ返す。違えば null(＝全量)。 */
export function getClassroomSnapshotPartsLedger(classroomId: string, expectedVersion: number | undefined): Record<string, string> | null {
  if (!classroomId) return null
  if (typeof expectedVersion !== 'number' || !Number.isFinite(expectedVersion)) return null
  const entry = ledger.get(classroomId)
  if (!entry || entry.version !== expectedVersion) return null
  return { ...entry.partHashes }
}

/** 引数なしは全消去。 */
export function clearClassroomSnapshotPartsLedger(classroomId?: string): void {
  if (typeof classroomId === 'undefined') {
    ledger.clear()
    return
  }
  if (!classroomId) return
  ledger.delete(classroomId)
}

/**
 * 読込で組み立てに成功した教室の台帳を作る。目次(weekly-parts)で検査に通るときだけ記録し、それ以外(旧形式・文書なし・
 * 検査に通らない目次)はその教室の台帳を消す。version は版数の台帳に入れたのと同じ値(読んだ目次の version・無ければ 0)を渡す。
 */
export function recordClassroomSnapshotPartsLedgerFromLoad(
  classroomId: string,
  snapshotDoc: unknown,
  version: number,
): void {
  if (!classroomId) return
  if (!isSnapshotPartsManifest(snapshotDoc)) {
    clearClassroomSnapshotPartsLedger(classroomId)
    return
  }
  const validation = validateSnapshotPartsManifest(snapshotDoc)
  if (!validation.ok) {
    clearClassroomSnapshotPartsLedger(classroomId)
    return
  }
  setClassroomSnapshotPartsLedger(classroomId, { version, partHashes: buildSnapshotPartHashMapFromManifest(validation.manifest) })
}

/**
 * 保存成功の応答から台帳を更新する。partHashes と version がそろえば組で記録、どちらか無ければ(旧形式で書いた教室・
 * 目次の saveId が違うリプレイ・古い Functions)その教室の台帳を消す。保存失敗(例外)ではここを呼ばない。
 */
export function recordClassroomSnapshotPartsLedgerFromSaveResponse(
  classroomId: string,
  response: { version?: unknown; partHashes?: unknown },
): void {
  if (!classroomId) return
  const partHashes = copyPartHashes(response?.partHashes)
  if (typeof response?.version !== 'number' || !Number.isFinite(response.version) || !partHashes) {
    clearClassroomSnapshotPartsLedger(classroomId)
    return
  }
  setClassroomSnapshotPartsLedger(classroomId, { version: response.version, partHashes })
}
