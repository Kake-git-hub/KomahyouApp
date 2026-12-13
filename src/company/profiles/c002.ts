// 2 社目【仮会社】(workspaces/c002)の会社プロファイル。会社名はまだ決まっていないので仮(オーナー決定 2026-12-13)。
// 会社キー c002 はサイトの住所(komahyou-c002.web.app)と保存場所の名前になり、後から変えない。会社名(displayName)は
// 決まったらここと会社の文書(workspaces/c002 の companyName)を直す。
// 中身は main.ts の写しで、会社キー・会社名・ブランド名だけ違う(ほかは既定 = 出力は main と同じ)。
// ファイル名 = 会社キー(profiles/<会社キー>.ts)。登録は profiles/index.ts に 1 行。
import {
  DEFAULT_APP_NAME,
  DEFAULT_ROLE_LABELS,
  EMPTY_COMPANY_REPORT_HOOKS,
  EMPTY_COMPANY_SCREEN_EXTENSIONS,
  type CompanyProfileDefinition,
} from '../profileTypes'

export const c002CompanyProfile: CompanyProfileDefinition = Object.freeze({
  companyKey: 'c002',
  displayName: '仮会社',
  brandName: '',
  appName: DEFAULT_APP_NAME,
  logoDefault: null,
  roleLabels: DEFAULT_ROLE_LABELS,
  companyVersion: '',
  reportHooks: EMPTY_COMPANY_REPORT_HOOKS,
  screenExtensions: EMPTY_COMPANY_SCREEN_EXTENSIONS,
})
