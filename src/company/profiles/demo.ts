// 架空の会社【仮社名】(workspaces/demo)の会社プロファイル。2 社目の受け入れを検証環境(komahyouapp-staging)だけで
// 通す予行用(計画 docs/plan-2026-12-12-second-company-staging-rehearsal.md)。本番には Hosting サイトも会社の文書も作らない。
// 中身は main.ts の写しで、会社キー・会社名・ブランド名だけ違う(ほかは既定 = 出力は main と同じ)。
// ファイル名 = 会社キー(profiles/<会社キー>.ts)。登録は profiles/index.ts に 1 行。
import {
  DEFAULT_APP_NAME,
  DEFAULT_ROLE_LABELS,
  EMPTY_COMPANY_REPORT_HOOKS,
  EMPTY_COMPANY_SCREEN_EXTENSIONS,
  type CompanyProfileDefinition,
} from '../profileTypes'

export const demoCompanyProfile: CompanyProfileDefinition = Object.freeze({
  companyKey: 'demo',
  displayName: '仮社名',
  brandName: '',
  appName: DEFAULT_APP_NAME,
  logoDefault: null,
  roleLabels: DEFAULT_ROLE_LABELS,
  companyVersion: '',
  reportHooks: EMPTY_COMPANY_REPORT_HOOKS,
  screenExtensions: EMPTY_COMPANY_SCREEN_EXTENSIONS,
})
