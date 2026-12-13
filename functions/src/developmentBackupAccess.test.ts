import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'
import {
  canDownloadClassroomServerBackup,
  resolveDevelopmentBackupAccessDecision,
  selectDevelopmentBackupSourceClassrooms,
} from './developmentBackupAccess'

// 「他教室のバックアップを検証用教室へ読み込む(Feature B)」の権限の判定(純関数・2026-12-14 に index.ts から切り出し)。
// 2026-12-14 オーナー決定で開発用教室は会社ごとに 1 つになった(c002 にも専用の開発用教室)。
// ★会社をまたぐ道は作らない: 判定はいつも「呼び出しで指定した会社(workspaceKey)」の中だけで、
//   member も教室一覧もその会社の文書を読む(index.ts の配線は下の字面テストで固定)。
const MAIN_DEV = 'v8OZ7zH8vONNHjjYVcR1'
const MAIN_TEST = 'test_classroom_20260507_dai'
const C002_DEV = 'UzeM5oUdGKRB4IuGrcTS'
const DEMO_DEV = '8sn3WBVIGyfhsZLS6uZW'

describe('resolveDevelopmentBackupAccessDecision(読み込み元の一覧を出してよいか)', () => {
  it('member が無ければ拒否(その会社の会員でない)', () => {
    expect(resolveDevelopmentBackupAccessDecision('c002', null)).toEqual({ allowed: false, reason: 'not-member' })
  })

  it('開発者は許可', () => {
    expect(resolveDevelopmentBackupAccessDecision('c002', { role: 'developer' })).toEqual({ allowed: true, isDeveloper: true })
  })

  it('その会社の開発用教室の室長は許可(main・c002・demo とも同じ扱い)', () => {
    expect(resolveDevelopmentBackupAccessDecision('main', { role: 'manager', assignedClassroomId: MAIN_DEV }))
      .toEqual({ allowed: true, isDeveloper: false, developmentClassroomId: MAIN_DEV })
    expect(resolveDevelopmentBackupAccessDecision('main', { role: 'manager', assignedClassroomId: MAIN_TEST }))
      .toEqual({ allowed: true, isDeveloper: false, developmentClassroomId: MAIN_TEST })
    expect(resolveDevelopmentBackupAccessDecision('c002', { role: 'manager', assignedClassroomId: C002_DEV }))
      .toEqual({ allowed: true, isDeveloper: false, developmentClassroomId: C002_DEV })
    expect(resolveDevelopmentBackupAccessDecision('demo', { role: 'manager', assignedClassroomId: ` ${DEMO_DEV} ` }))
      .toEqual({ allowed: true, isDeveloper: false, developmentClassroomId: DEMO_DEV })
  })

  it('会社の取り違えは拒否: 他社の開発用教室の室長を別の会社のキーで判定すると通らない', () => {
    expect(resolveDevelopmentBackupAccessDecision('main', { role: 'manager', assignedClassroomId: C002_DEV })).toEqual({ allowed: false, reason: 'not-development-classroom' })
    expect(resolveDevelopmentBackupAccessDecision('c002', { role: 'manager', assignedClassroomId: MAIN_DEV })).toEqual({ allowed: false, reason: 'not-development-classroom' })
    expect(resolveDevelopmentBackupAccessDecision('c002', { role: 'manager', assignedClassroomId: MAIN_TEST })).toEqual({ allowed: false, reason: 'not-development-classroom' })
    expect(resolveDevelopmentBackupAccessDecision('c002', { role: 'manager', assignedClassroomId: DEMO_DEV })).toEqual({ allowed: false, reason: 'not-development-classroom' })
  })

  it('本番教室の室長・担当なしは拒否', () => {
    expect(resolveDevelopmentBackupAccessDecision('main', { role: 'manager', assignedClassroomId: '5w5OMueETerSKrSf14HC' })).toEqual({ allowed: false, reason: 'not-development-classroom' })
    expect(resolveDevelopmentBackupAccessDecision('c002', { role: 'manager' })).toEqual({ allowed: false, reason: 'not-development-classroom' })
    expect(resolveDevelopmentBackupAccessDecision('c002', { role: 'manager', assignedClassroomId: 42 })).toEqual({ allowed: false, reason: 'not-development-classroom' })
  })
})

describe('selectDevelopmentBackupSourceClassrooms(読み込み元に選べる教室)', () => {
  it('その会社の検証用教室を除き、名前順に並べる', () => {
    const c002Classrooms = [
      { id: 'b-room', name: '布佐校' },
      { id: C002_DEV, name: '開発用教室' },
      { id: 'a-room', name: '船橋芝山校' },
    ]
    expect(selectDevelopmentBackupSourceClassrooms('c002', c002Classrooms).map((entry) => entry.id))
      .toEqual(['a-room', 'b-room'].sort((left, right) => {
        const name = (id: string) => c002Classrooms.find((entry) => entry.id === id)!.name
        return name(left).localeCompare(name(right), 'ja')
      }))
    expect(selectDevelopmentBackupSourceClassrooms('c002', c002Classrooms).map((entry) => entry.id)).not.toContain(C002_DEV)
  })

  it('除くのは「その会社の」検証用教室だけ(他社の開発用教室 ID は除かない＝会社ごとに判定)', () => {
    const rooms = [{ id: MAIN_DEV, name: 'x' }, { id: C002_DEV, name: 'y' }, { id: MAIN_TEST, name: 'z' }]
    expect(selectDevelopmentBackupSourceClassrooms('main', rooms).map((entry) => entry.id)).toEqual([C002_DEV])
    expect(selectDevelopmentBackupSourceClassrooms('c002', rooms).map((entry) => entry.id)).toEqual([MAIN_DEV, MAIN_TEST])
  })
})

describe('canDownloadClassroomServerBackup(教室 1 つのバックアップを取ってよいか)', () => {
  it('開発者・自分の担当教室・その会社の検証用教室の室長は許可', () => {
    expect(canDownloadClassroomServerBackup({ workspaceKey: 'c002', member: { role: 'developer' }, classroomId: 'any' })).toBe(true)
    expect(canDownloadClassroomServerBackup({ workspaceKey: 'c002', member: { role: 'manager', assignedClassroomId: 'a-room' }, classroomId: 'a-room' })).toBe(true)
    expect(canDownloadClassroomServerBackup({ workspaceKey: 'c002', member: { role: 'manager', assignedClassroomId: C002_DEV }, classroomId: 'a-room' })).toBe(true)
    expect(canDownloadClassroomServerBackup({ workspaceKey: 'main', member: { role: 'manager', assignedClassroomId: MAIN_DEV }, classroomId: '5w5OMueETerSKrSf14HC' })).toBe(true)
  })

  it('会社の取り違えは拒否: c002 の開発用教室の室長でも main のキーでは他教室を取れない(逆も同じ)', () => {
    expect(canDownloadClassroomServerBackup({ workspaceKey: 'main', member: { role: 'manager', assignedClassroomId: C002_DEV }, classroomId: '5w5OMueETerSKrSf14HC' })).toBe(false)
    expect(canDownloadClassroomServerBackup({ workspaceKey: 'c002', member: { role: 'manager', assignedClassroomId: MAIN_DEV }, classroomId: 'a-room' })).toBe(false)
  })

  it('本番教室の室長は自分の教室だけ・member が無ければ拒否', () => {
    expect(canDownloadClassroomServerBackup({ workspaceKey: 'main', member: { role: 'manager', assignedClassroomId: 'KzFnOQoTFLsCxwUp1tvh' }, classroomId: '5w5OMueETerSKrSf14HC' })).toBe(false)
    expect(canDownloadClassroomServerBackup({ workspaceKey: 'main', member: null, classroomId: '5w5OMueETerSKrSf14HC' })).toBe(false)
  })
})

// 配線(字面): 判定に渡す member と教室一覧は、呼び出しで指定した会社の文書から読む。会社をまたぐ道を作らない。
describe('index.ts の配線: Feature B は呼び出しの workspaceKey の会社の中だけで動く', () => {
  const source = readFileSync(fileURLToPath(new URL('./index.ts', import.meta.url)), 'utf8')
  const sliceFunction = (startMarker: string, endMarker: string) => {
    const start = source.indexOf(startMarker)
    expect(start, startMarker).toBeGreaterThanOrEqual(0)
    const end = source.indexOf(endMarker, start + startMarker.length)
    expect(end, endMarker).toBeGreaterThan(start)
    return source.slice(start, end)
  }

  it('resolveDevelopmentBackupAccess は workspaces/{workspaceKey}/members を読み、純関数へ同じ workspaceKey を渡す', () => {
    const body = sliceFunction('async function resolveDevelopmentBackupAccess(', '\n}\n')
    expect(body).toContain("firestore.collection('workspaces').doc(workspaceKey).collection('members').doc(authUid)")
    expect(body).toContain('resolveDevelopmentBackupAccessDecision(workspaceKey,')
  })

  it('listDevelopmentClassroomBackupSources は同じ workspaceKey の権限確認・要約・教室一覧だけを使う', () => {
    const body = sliceFunction('export const listDevelopmentClassroomBackupSources', '\n})\n')
    expect(body).toContain('await resolveDevelopmentBackupAccess(request.auth?.uid, workspaceKey)')
    expect(body).toContain("const workspaceRef = firestore.collection('workspaces').doc(workspaceKey)")
    expect(body).toContain('selectDevelopmentBackupSourceClassrooms(workspaceKey,')
    expect(body).not.toMatch(/doc\((?!workspaceKey\))[^)]*\)\.collection\('classrooms'\)/)
  })

  it('downloadClassroomFromServerAutoBackup は同じ workspaceKey の member で判定する', () => {
    const body = sliceFunction('export const downloadClassroomFromServerAutoBackup', '\n})\n')
    expect(body).toContain("firestore.collection('workspaces').doc(workspaceKey).collection('members').doc(request.auth.uid)")
    expect(body).toContain('canDownloadClassroomServerBackup({ workspaceKey, member')
  })
})
