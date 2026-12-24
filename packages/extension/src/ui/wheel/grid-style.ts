// 定尺网格唯一样式源
export const ACCT_GRID_CSS = `/* ⚠️ 自动生成，勿手改；源 grid-style.ts */

.acct-grid { width: 100%; --ag-accent: var(--acc, #1e6fff); }

/* ---- 入场（调用方给根元素加 .in）---- */
.ag-wrap {
  display: flex; flex-direction: column; gap: var(--sp-2, 8px);
  opacity: 0; transform: translateY(10px) scale(0.985);
  transition: opacity 0.22s ease, transform 0.28s cubic-bezier(0.22, 1.2, 0.36, 1);
}
.acct-grid.in .ag-wrap { opacity: 1; transform: none; }

/* ---- 标题栏 ---- */
.ag-head { display: flex; align-items: center; gap: var(--sp-2, 8px); padding: 0 var(--sp-0, 2px); }
.ag-nav {
  flex: none; width: 30px; height: 30px; border-radius: var(--sb-radius-sm, 8px);
  border: 1px solid #e4eaf6; background: #fff; color: #4a5a7d;
  font-size: var(--fs-18, 18px); line-height: 1; cursor: pointer;
  transition: border-color 0.15s ease, color 0.15s ease, background 0.15s ease;
}
.ag-nav:hover { border-color: var(--ag-accent); color: var(--ag-accent); background: #f5f9ff; }
.ag-title { flex: 1; min-width: 0; display: flex; align-items: baseline; gap: var(--sp-2, 8px); }
.ag-box {
  font-size: var(--fs-15, 15px); font-weight: 700; color: #1b2a4a; letter-spacing: 0.02em;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.ag-meta { flex: none; font-size: var(--fs-12, 12px); color: #66759b; font-variant-numeric: tabular-nums; }

/* ---- 当前项目条（一次只显示一个项目）---- */
.ag-project { display: flex; align-items: center; gap: var(--sp-2, 8px); padding: 0 var(--sp-0, 2px); min-height: 30px; }
.ag-projnav {
  flex: none; width: 26px; height: 26px; padding: 0; border-radius: var(--sb-radius-sm, 8px);
  border: 1px solid #e4eaf6; background: #fff; color: #4a5a7d;
  font-size: var(--fs-15, 15px); line-height: 1; cursor: pointer;
  transition: border-color 0.15s ease, color 0.15s ease, background 0.15s ease;
}
.ag-projnav:hover:not(:disabled) { border-color: var(--ag-accent); color: var(--ag-accent); background: #f5f9ff; }
.ag-projnav:focus-visible { outline: 2px solid var(--ag-accent); outline-offset: 1px; }
.ag-projnav:disabled { opacity: 0.35; cursor: default; }
.ag-project-pill {
  display: inline-flex; align-items: center; gap: var(--sp-2, 8px); min-width: 0;
  padding: var(--sp-1, 4px) var(--sp-3, 12px); border-radius: var(--sb-radius-pill, 999px);
  background: var(--ag-accent); color: #fff; box-shadow: 0 3px 10px rgba(23, 42, 84, 0.12);
}
.ag-project-cap { flex: none; font-size: var(--fs-11, 11px); opacity: 0.78; }
.ag-project-name {
  min-width: 0; font-size: var(--fs-13, 13px); font-weight: 700; letter-spacing: 0.01em;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.ag-project-pos { flex: none; font-size: var(--fs-11, 11px); opacity: 0.86; font-variant-numeric: tabular-nums; }
.ag-project-hint {
  margin-left: auto; flex: none; display: inline-flex; align-items: center; gap: var(--sp-1, 4px);
  font-size: var(--fs-11, 11px); color: #66759b; letter-spacing: 0.02em; white-space: nowrap;
}
.ag-project-hint kbd {
  display: inline-block; min-width: 15px; padding: var(--sp-hair, 1px) var(--sp-2, 8px);
  border-radius: var(--sb-radius-sm, 8px); border: 1px solid #d4ddf0; border-bottom-width: 2px;
  background: #fff; color: #5b6b8f; font-family: inherit; font-size: var(--fs-11, 11px); text-align: center;
}

.ag-grid {
  display: grid;
  grid-template-columns: repeat(var(--ag-cols, 5), minmax(0, 1fr));
  grid-auto-rows: 74px;
  gap: var(--sp-2, 8px);
  max-height: 66vh;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: var(--sp-0, 2px);
}

.ag-cell {
  position: relative; display: flex; flex-direction: column; justify-content: center;
  align-items: flex-start; gap: var(--sp-1, 4px); padding: var(--sp-2, 8px) var(--sp-2, 8px) var(--sp-2, 8px) var(--sp-3, 12px);
  border: 1px solid #e8eef8; border-radius: var(--sb-radius, 12px); background: #fff;
  text-align: left; cursor: pointer; font: inherit; overflow: hidden;
  transition: border-color 0.15s ease, transform 0.15s ease, box-shadow 0.15s ease;
}
.ag-cell::before {
  content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 4px;
  background: var(--acct, #1e6fff);
}
.ag-cell:hover { border-color: var(--acct, #1e6fff); transform: translateY(-1px); box-shadow: 0 4px 14px rgba(23, 42, 84, 0.1); }
.ag-cell:focus-visible { outline: 2px solid var(--ag-accent); outline-offset: 1px; }

.ag-cell-current { border-color: var(--ag-accent); background: #f5f9ff; }
.ag-cell-current::after {
  content: ''; position: absolute; right: 8px; top: 8px;
  width: 6px; height: 6px; border-radius: 50%; background: var(--ag-accent);
}
/* 不可点（如账号未授权）：降对比、去掉 hover 位移 */
.ag-cell-disabled { opacity: 0.6; cursor: not-allowed; }
.ag-cell-disabled:hover { border-color: #e8eef8; transform: none; box-shadow: none; }

.ag-slot { border: 1px dashed #e6ecf6; border-radius: var(--sb-radius, 12px); background: #fbfdff; }

.ag-name {
  max-width: 100%; font-size: var(--fs-13, 13px); font-weight: 650; color: #1b2a4a; letter-spacing: 0.01em;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}

.ag-status { font-size: var(--fs-11, 11px); letter-spacing: 0.02em; white-space: nowrap; }
.ag-status.on { color: #16a34a; }
.ag-status.on::before { content: '●'; margin-right: var(--sp-1, 4px); font-size: var(--fs-11, 11px); vertical-align: 1px; }
.ag-status.wait { color: #b26a00; }
.ag-status.idle { color: #94a3b8; }
.ag-status.off { color: #dc2626; }

/* ---- 空态 ---- */
.ag-empty { display: flex; flex-direction: column; align-items: center; gap: var(--sp-2, 8px); padding: var(--sp-9, 48px) var(--sp-4, 16px) var(--sp-8, 40px); }
.ag-empty-t { font-size: var(--fs-13, 13px); font-weight: 600; color: #4a5a7d; }
.ag-empty-s { font-size: var(--fs-12, 12px); color: #8494b4; }
.ag-empty-btn {
  padding: var(--sp-2, 8px) var(--sp-5, 20px); border: 0; border-radius: var(--sb-radius, 12px); background: var(--ag-accent);
  color: #fff; font: inherit; font-size: var(--fs-13, 13px); font-weight: 600; cursor: pointer;
}
.ag-empty-btn:hover { filter: brightness(0.94); }

/* ---- 页脚：页码点 + 提示 ---- */
.ag-foot { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-2, 8px); min-height: 16px; padding: 0 var(--sp-0, 2px); }
.ag-dots { display: flex; align-items: center; gap: var(--sp-1, 4px); }
.ag-dot {
  width: 7px; height: 7px; padding: 0; border: 0; border-radius: 50%;
  background: #cfd9ea; cursor: pointer;
  transition: background 0.15s ease, transform 0.15s ease;
}
.ag-dot.on { background: var(--ag-accent); transform: scale(1.35); }
.ag-tip { margin-left: auto; font-size: var(--fs-11, 11px); color: #8494b4; letter-spacing: 0.02em; }
`;

// 页内浮层外壳样式
export const OVERLAY_CHROME_CSS = `
    :host { all: initial; }
    * {
      margin:0; padding:0; box-sizing:border-box;
      font-family: system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;
    }
    :host {
      position:fixed; inset:0; z-index:2147483646;
      display:flex; flex-direction:column; align-items:center; justify-content:center; gap:var(--sp-4, 16px);
      background:rgba(241,245,252,.66);
      backdrop-filter:blur(10px) saturate(1.15);
      opacity:0; transition:opacity .18s ease;
    }
    :host(.show){opacity:1}

    .wheel-root{
      width:min(92vw,700px);
      transform:scale(.9) translateY(10px);
      transition:transform .28s cubic-bezier(.22,1.3,.36,1), opacity .18s ease;
    }
    :host(.show) .wheel-root{transform:none}
    .wheel-root:not(.in){opacity:.35;transform:scale(.985)}

    .hint{
      display:flex; align-items:center; gap:var(--sp-2, 8px);
      font-size: var(--fs-12, 12px); color:#5b6b8f; letter-spacing:.05em;
      background:rgba(255,255,255,.82); border:1px solid rgba(228,234,246,.9);
      padding:var(--sp-2, 8px) var(--sp-3, 12px); border-radius:var(--sb-radius-pill, 999px);
      box-shadow:0 2px 10px rgba(23,42,84,.06);
      opacity:0; transform:translateY(6px);
      transition:opacity .3s ease .25s, transform .3s ease .25s;
    }
    :host(.show) .hint{opacity:1;transform:none}
    .hint i{width:3px;height:3px;border-radius:50%;background:#c3cede}
    .hint b{font-weight:700;color:#1b2a4a}
    .hint kbd{display:inline-block;min-width:15px;padding:var(--sp-hair, 1px) var(--sp-2, 8px);border-radius: var(--sb-radius-sm, 8px);
      border:1px solid #d4ddf0;border-bottom-width:2px;background:#fff;color:#5b6b8f;
      font-family:inherit;font-size: var(--fs-11, 11px);text-align:center}

    .toast{
      position:fixed; left:50%; bottom:26px; transform:translate(-50%,10px);
      max-width:70vw; padding:var(--sp-2, 8px) var(--sp-4, 16px); border-radius: var(--sb-radius, 12px); font-size: var(--fs-13, 13px); font-weight:600;
      background:#1b2a4a; color:#fff; box-shadow:0 8px 26px rgba(23,42,84,.28);
      opacity:0; pointer-events:none; transition:opacity .2s ease, transform .2s ease;
    }
    .toast.show{opacity:1;transform:translate(-50%,0)}
    .toast.ok{background:#137a3b}
    .toast.err{background:#b91c1c}
`;
