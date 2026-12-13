// 新しい教室の空の初期データ(buildEmptyClassroomPayload)と、node の道具が読む写し
// tools/empty-classroom-payload.json(tools/provision-classrooms.mjs が教室データの data に入れる)の門番(2026-12-13)。
// 片方だけ変えるとここで落ちる。初期データを変えたら JSON も同じ形に書き直すこと。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { sanitizeForFirestore } from '../integrations/firebase/firestoreSanitize'
import { buildEmptyClassroomPayload, createInitialClassroomSettings } from './emptyClassroomPayload'

const jsonPath = fileURLToPath(new URL('../../tools/empty-classroom-payload.json', import.meta.url))

describe('buildEmptyClassroomPayload と tools/empty-classroom-payload.json', () => {
  it('JSON は buildEmptyClassroomPayload() を sanitizeForFirestore に通した結果と一致する', () => {
    const fromJson = JSON.parse(readFileSync(jsonPath, 'utf8'))
    expect(fromJson).toEqual(sanitizeForFirestore(buildEmptyClassroomPayload()))
  })

  it('実行ごとに変わる値(日付・乱数)を含まない = 2 回作っても同じ', () => {
    expect(buildEmptyClassroomPayload()).toEqual(buildEmptyClassroomPayload())
  })

  it('呼ぶたびに別の物を返す(共有の初期値を書き換えない)', () => {
    const first = buildEmptyClassroomPayload()
    first.autoAssignRules.push({ ...first.autoAssignRules[0] })
    first.classroomSettings.closedWeekdays.push(6)
    const second = buildEmptyClassroomPayload()
    expect(second.autoAssignRules.length).toBe(first.autoAssignRules.length - 1)
    expect(second.classroomSettings.closedWeekdays).toEqual([0])
    expect(createInitialClassroomSettings().closedWeekdays).toEqual([0])
  })

  it('空の教室 = 名簿・通常授業・集団授業・室長が空・盤面なし', () => {
    const payload = buildEmptyClassroomPayload()
    expect(payload.screen).toBe('board')
    expect(payload.managers).toEqual([])
    expect(payload.teachers).toEqual([])
    expect(payload.students).toEqual([])
    expect(payload.regularLessons).toEqual([])
    expect(payload.groupLessons).toEqual([])
    expect(payload.boardState).toBeNull()
    expect(payload.classroomSettings.deskCount).toBe(14)
  })
})
