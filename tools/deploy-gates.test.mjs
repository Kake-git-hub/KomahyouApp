import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// 配信の安全(docs/plan-2026-12-23-review-improvements.md 作業 3)。
// 1) 本番配信はテスト合格後だけ進む。 2) 配信の道具 firebase-tools は版を固定する
//    (版なしの npx はその時点の最新を取るため、16.0.0 で Java 25 が必須になりルールのテストが急に動かなくなった)。
const FIREBASE_TOOLS = 'firebase-tools@15.40.0'
const root = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')
const workflowNames = readdirSync(new URL('.github/workflows/', root)).filter((name) => name.endsWith('.yml'))

/** jobs: 直下の 1 ジョブ分の本文を取り出す(次のジョブか末尾まで)。 */
function jobBlock(yml, jobId) {
  const jobs = yml.slice(yml.indexOf('\njobs:\n'))
  const start = jobs.indexOf(`\n  ${jobId}:\n`)
  if (start < 0) return ''
  const rest = jobs.slice(start + 1)
  const next = rest.slice(1).search(/\n {2}[\w-]+:\n/)
  return next < 0 ? rest : rest.slice(0, next + 1)
}

describe('firebase-tools の版固定', () => {
  it.each(workflowNames)('%s の npx は固定した版だけを使う', (name) => {
    const calls = read(`.github/workflows/${name}`).match(/npx [^\n]*?firebase-tools\S*/g) ?? []
    for (const call of calls) expect(call).toMatch(new RegExp(`${FIREBASE_TOOLS.replaceAll('.', '\\.')}$`))
  })
  it('package.json と手元の配信スクリプトも同じ版', () => {
    const { scripts } = JSON.parse(read('package.json'))
    expect(scripts['test:rules']).toContain(`${FIREBASE_TOOLS} `)
    expect(scripts['emulators:firebase']).toContain(`${FIREBASE_TOOLS} `)
    expect(read('tools/deploy-firebase.mjs')).toContain(`'${FIREBASE_TOOLS}'`)
  })
})

describe('本番配信のテストゲート', () => {
  it.each([
    ['deploy-firebase-hosting.yml', 'deploy'],
    ['deploy-functions.yml', 'deploy-functions'],
    ['deploy-company-hosting.yml', 'deploy-company'],
  ])('%s は品質ゲートの合格後だけ配信する', (name, jobId) => {
    const yml = read(`.github/workflows/${name}`)
    expect(jobBlock(yml, 'quality-gate')).toContain('uses: ./.github/workflows/quality-gate.yml')
    const deploy = jobBlock(yml, jobId)
    expect(deploy).toMatch(/\n {4}needs: quality-gate\n/)
    // if: always() などでゲートの失敗を素通りさせない。
    expect(deploy).not.toMatch(/\n {4}if:/)
  })
  it('Firestore ルールは教室分離テストの合格後だけ配信する', () => {
    const yml = read('.github/workflows/deploy-firestore-rules.yml')
    expect(jobBlock(yml, 'test-rules')).toContain('run: npm run test:rules')
    expect(jobBlock(yml, 'deploy-firestore-rules')).toMatch(/\n {4}needs: test-rules\n/)
  })
  it('品質ゲートは lint・型・unit・build を全部含み、CI Tests も同じものを使う', () => {
    const gate = read('.github/workflows/quality-gate.yml')
    expect(gate).toMatch(/\n {2}workflow_call:/)
    for (const command of ['npm run lint', 'npx tsc --noEmit -p functions/tsconfig.json', 'npm run test:unit', 'npm run build']) {
      expect(gate).toContain(`run: ${command}\n`)
    }
    expect(gate).not.toContain('continue-on-error')
    expect(jobBlock(read('.github/workflows/ci-tests.yml'), 'unit')).toContain('uses: ./.github/workflows/quality-gate.yml')
  })
})
