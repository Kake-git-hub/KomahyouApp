import {
  INSTALL_GUIDE_ADD_LABEL,
  INSTALL_GUIDE_CLOSE_LABEL,
  INSTALL_GUIDE_MESSAGES,
  INSTALL_GUIDE_STEPS_LEAD,
  type InstallGuideMode,
} from '../../utils/installGuide'

// 「ホーム画面に追加」の帯(docs/plan-2026-11-30-qr-page-install-guide.md)。印刷時は出さない。
// placement:
// - 'fixed'  … 画面の下に固定(保護者ページ)。ページ側は帯が出ているあいだ下に余白を足して、送信ボタンや末尾を隠さない。
// - 'inline' … 置いた場所に並べる(講師日程共有)。共有ページは画面いっぱいの格子なので、フッターの上の段に入れて重ねない。
// 色・余白は safe-area(ホームバー)に合わせる。モーダル(z-index 50)より下に置く。
export function InstallGuideBanner({
  mode,
  placement,
  onAdd,
  onDismiss,
}: {
  mode: InstallGuideMode
  placement: 'fixed' | 'inline'
  onAdd: () => void
  onDismiss: () => void
}) {
  if (mode === 'hidden') return null
  const isSteps = mode === 'ios-steps' || mode === 'android-steps'
  return (
    <div className={`install-guide-banner install-guide-banner-${placement}`} role="region" aria-label="ホーム画面に追加">
      <div className="install-guide-text">
        {isSteps ? <div className="install-guide-lead">{INSTALL_GUIDE_STEPS_LEAD}</div> : null}
        <div className={isSteps ? 'install-guide-steps' : 'install-guide-lead'}>{INSTALL_GUIDE_MESSAGES[mode]}</div>
      </div>
      <div className="install-guide-actions">
        {mode === 'prompt-button' ? (
          <button type="button" className="install-guide-add" onClick={onAdd}>{INSTALL_GUIDE_ADD_LABEL}</button>
        ) : null}
        <button type="button" className="install-guide-close" onClick={onDismiss}>{INSTALL_GUIDE_CLOSE_LABEL}</button>
      </div>
      <style>{installGuideStyles}</style>
    </div>
  )
}

const installGuideStyles = `
  .install-guide-banner { display: flex; align-items: center; gap: 10px; padding: 10px 12px; background: #16314f; color: #fff;
    font-family: 'BIZ UDPGothic', 'Yu Gothic', 'Meiryo', sans-serif; font-size: 14px; line-height: 1.45; box-sizing: border-box; }
  .install-guide-banner-fixed { position: fixed; left: 0; right: 0; bottom: 0; z-index: 40;
    padding-bottom: calc(10px + env(safe-area-inset-bottom, 0px)); box-shadow: 0 -2px 10px rgba(0, 0, 0, .2); }
  .install-guide-banner-inline { width: 100%; }
  .install-guide-text { flex: 1; min-width: 0; display: grid; gap: 2px; }
  .install-guide-lead { font-weight: 700; }
  .install-guide-steps { font-size: 13px; color: #dbe7f5; }
  .install-guide-actions { flex: none; display: flex; gap: 6px; }
  .install-guide-actions button { min-height: 40px; padding: 0 12px; border-radius: 8px; font-size: 14px; font-weight: 700; cursor: pointer; touch-action: manipulation; white-space: nowrap; }
  .install-guide-add { border: none; background: #fff; color: #16314f; }
  .install-guide-close { border: 1px solid #8fa6c2; background: transparent; color: #fff; }
  @media print { .install-guide-banner { display: none !important; } }
`
