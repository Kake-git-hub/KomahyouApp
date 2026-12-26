// Firestore ルールの isRegisteredMember(登録済みの会員か)が、登録済みの会社を 1 社も漏らしていないことを固定する。
// 会社を足したのにルールへ 1 行足し忘れると、その会社の室長が講習の提出と講師日程共有を使えなくなる。
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { listRegisteredCompanyKeys } from './profiles'

describe('Firestore ルールの isRegisteredMember', () => {
  it('登録簿(src/company/profiles)の会社を全部見ている', () => {
    const rules = readFileSync(resolve('firebase/firestore.rules'), 'utf8')
    const body = /function isRegisteredMember\(\) \{([\s\S]*?)\n {4}\}/.exec(rules)?.[1] ?? ''
    const keys = [...body.matchAll(/hasWorkspaceMembership\('([^']+)'\)/g)].map((match) => match[1]).sort()
    expect(keys).toEqual(listRegisteredCompanyKeys())
  })
})
