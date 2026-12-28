# 默认主题文字色对照

2026-12-26，直接读取当前 `src/style.css` 的 `:root` 和亮色覆盖；按 sRGB 相对亮度计算。这里只核对指定的不透明默认文字/背景组合，不是完整 WCAG 审计。用户自定义 Space 色、透明度、disabled 混合、图片、CLI ANSI 和其他局部覆盖均不在此表。

依据 [W3C 对比度说明](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)，4.5:1 是此表用于普通字号文字的设计检查门槛；交互边界与图形还需单独检查，不能把正文通过当作整页通过。

| 主题 | 组合 | 实际值 | 对比度 | 普通文字门槛 |
| --- | --- | --- | --- | --- |
| dark | `--fg` / `--canvas` | #efedf6 / #17171d | 15.39:1 | ≥4.5 |
| dark | `--muted` / `--canvas` | #b0adbf / #17171d | 8.14:1 | ≥4.5 |
| dark | `--muted` / `--surface` | #b0adbf / #262630 | 6.83:1 | ≥4.5 |
| dark | `--accent-ink` / `--accent` | #211438 / #c7b6ff | 9.46:1 | ≥4.5 |
| dark | `--danger-ink` / `--danger-solid` | #fff6f6 / #9d3e4f | 6.11:1 | ≥4.5 |
| dark | `--fg` / `--sidebar` | #efedf6 / #1f1f27 | 14.11:1 | ≥4.5 |
| dark | `--muted` / `--sidebar` | #b0adbf / #1f1f27 | 7.46:1 | ≥4.5 |
| dark | `--fg` / `--dialog` | #efedf6 / #1c1c24 | 14.60:1 | ≥4.5 |
| dark | `--muted` / `--dialog` | #b0adbf / #1c1c24 | 7.72:1 | ≥4.5 |
| dark | `--accent` / `--selected-bg` | #c7b6ff / #322847 | 7.56:1 | ≥4.5 |
| light | `--fg` / `--canvas` | #272735 / #fbfbfd | 14.23:1 | ≥4.5 |
| light | `--muted` / `--canvas` | #5d5c70 / #fbfbfd | 6.29:1 | ≥4.5 |
| light | `--muted` / `--surface` | #5d5c70 / #f0eff6 | 5.69:1 | ≥4.5 |
| light | `--accent-ink` / `--accent` | #ffffff / #5941aa | 7.60:1 | ≥4.5 |
| light | `--danger-ink` / `--danger-solid` | #ffffff / #962f43 | 7.54:1 | ≥4.5 |
| light | `--fg` / `--sidebar` | #272735 / #f2f2f7 | 13.18:1 | ≥4.5 |
| light | `--muted` / `--sidebar` | #5d5c70 / #f2f2f7 | 5.83:1 | ≥4.5 |
| light | `--fg` / `--dialog` | #272735 / #f7f7fb | 13.76:1 | ≥4.5 |
| light | `--muted` / `--dialog` | #5d5c70 / #f7f7fb | 6.08:1 | ≥4.5 |
| light | `--accent` / `--selected-bg` | #5941aa / #ebe5fa | 6.20:1 | ≥4.5 |

不要因为 token 定义中存在 HEX 就视为违规。问题应定位到缺少语义的组件硬编码、错误组合或不合适的透明度，并使用现有规则检查工具确认。
