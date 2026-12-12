/**
 * Malody V 彩色 M 标志（SVG 版本）。
 *
 * 参考素材：`Malody_Restart/PNG/ICON/Logo输出/不带投影不带背景.png`
 * 的几何与配色：两侧蓝紫立柱 + 中央青金渐变 V 带 + 内缘高光。
 * 用多边形与线性渐变复刻，无位图、无背景、无投影，尺寸与主题无关。
 * 渐变 id 统一带 brandM 前缀，避免与页面其它内联 SVG 冲突。
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="170 230 684 626"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="brandMOuter" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2c55a3" />
          <stop offset="0.5" stopColor="#b6c7ee" />
          <stop offset="1" stopColor="#ece0f5" />
        </linearGradient>
        <linearGradient id="brandMBlueL" x1="0" y1="0" x2="1" y2="0.35">
          <stop offset="0" stopColor="#0b357f" />
          <stop offset="0.55" stopColor="#0757c8" />
          <stop offset="1" stopColor="#00a9f2" />
        </linearGradient>
        <linearGradient id="brandMBlueR" x1="1" y1="0" x2="0" y2="0.35">
          <stop offset="0" stopColor="#08316f" />
          <stop offset="0.55" stopColor="#075bc7" />
          <stop offset="1" stopColor="#04a2ec" />
        </linearGradient>
        <linearGradient id="brandMVLeft" x1="0.1" y1="0" x2="0.7" y2="1">
          <stop offset="0" stopColor="#2fd0c9" />
          <stop offset="0.32" stopColor="#ffdf9b" />
          <stop offset="0.62" stopColor="#fff2cd" />
          <stop offset="1" stopColor="#0ec4ea" />
        </linearGradient>
        <linearGradient id="brandMVRight" x1="1" y1="0" x2="0.3" y2="1">
          <stop offset="0" stopColor="#ffdfa0" />
          <stop offset="0.35" stopColor="#fff4d4" />
          <stop offset="0.7" stopColor="#28cfda" />
          <stop offset="1" stopColor="#05aeee" />
        </linearGradient>
        <linearGradient id="brandMVTip" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff0c9" />
          <stop offset="0.4" stopColor="#3cd6e6" />
          <stop offset="1" stopColor="#00b4f0" />
        </linearGradient>
      </defs>
      {/* 两侧外条：顶部蓝紫、底部渐淡 */}
      <path d="M182 243 H230 V750 L182 750 Z" fill="url(#brandMOuter)" />
      <path d="M795 243 H842 V750 L795 750 Z" fill="url(#brandMOuter)" />
      {/* 两侧深蓝内柱 */}
      <path d="M230 243 L330 495 V843 L230 750 Z" fill="url(#brandMBlueL)" />
      <path d="M795 243 L695 495 V843 L795 750 Z" fill="url(#brandMBlueR)" />
      {/* 中央 V：左斜带、右斜带、底部尖 */}
      <path d="M230 243 L512 780 L512 607 L325 243 Z" fill="url(#brandMVLeft)" />
      <path d="M795 243 L700 243 L512 607 L512 780 Z" fill="url(#brandMVRight)" />
      <path d="M512 607 L512 780 L470 700 Z" fill="url(#brandMVTip)" opacity="0.55" />
      {/* 内缘高光 */}
      <path d="M325 243 L512 607 L700 243" fill="none" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="4" />
      <path d="M512 607 L512 780" fill="none" stroke="#ffffff" strokeOpacity="0.25" strokeWidth="3" />
    </svg>
  )
}

export default BrandMark
