export const TOOLBOX_CSS = `
.atb-root {
  --atb-bg: var(--dsw-alias-bg-base, #f7f8fa);
  --atb-surface: var(--dsw-alias-bg-layer-1, #ffffff);
  --atb-surface-2: var(--dsw-alias-bg-module-platform, #f1f3f6);
  --atb-surface-hover: var(--dsw-alias-bg-multi-select, rgba(0, 0, 0, 0.04));
  --atb-border: var(--dsw-alias-border-l2, rgba(15, 23, 42, 0.11));
  --atb-border-strong: var(--dsw-alias-border-l4, rgba(15, 23, 42, 0.18));
  --atb-text: var(--dsw-alias-label-primary, #111827);
  --atb-text-2: var(--dsw-alias-label-secondary, #4b5563);
  --atb-text-3: var(--dsw-alias-label-tertiary, #6b7280);
  --atb-accent: var(--dsw-alias-state-business-primary, #3563e9);
  --atb-accent-soft: color-mix(in srgb, var(--atb-accent) 12%, transparent);
  --atb-success: var(--dsw-alias-state-success-primary, #16a34a);
  --atb-success-soft: color-mix(in srgb, var(--atb-success) 13%, transparent);
  --atb-warn: var(--dsw-alias-state-warn-primary, #d97706);
  --atb-warn-soft: color-mix(in srgb, var(--atb-warn) 14%, transparent);
  --atb-error: var(--dsw-alias-state-error-primary, #dc2626);
  --atb-error-soft: color-mix(in srgb, var(--atb-error) 12%, transparent);
  --atb-radius-sm: var(--dsw-radius-sm, 8px);
  --atb-radius-md: var(--dsw-radius-md, 12px);
  --atb-font: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', sans-serif);
  --atb-mono: var(--ds-font-family-code, 'SF Mono', 'JetBrains Mono', Consolas, monospace);

  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  background: var(--atb-bg);
  color: var(--atb-text);
  font-family: var(--atb-font);
  font-size: 14px;
  line-height: 1.5;
  font-variant-numeric: tabular-nums;
}

.atb-root *, .atb-root *::before, .atb-root *::after {
  box-sizing: border-box;
}

.atb-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
}

.atb-container {
  max-width: 1080px;
  margin: 0 auto;
  padding: 22px clamp(18px, 3vw, 36px) 52px;
}

/* Clean drill-down navigation bar (Back button + clickable breadcrumbs) */
.atb-nav-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 14px;
  margin-bottom: 18px;
  border-bottom: 1px solid var(--atb-border);
}

.atb-nav-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex-wrap: wrap;
}

.atb-back-btn {
  appearance: none;
  border: 1px solid var(--atb-border-strong);
  background: var(--atb-surface);
  color: var(--atb-text);
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  padding: 5px 11px;
  border-radius: var(--atb-radius-sm);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  transition: background-color 140ms ease-out, border-color 140ms ease-out;
}

.atb-back-btn:hover {
  background: var(--atb-surface-hover);
}

.atb-breadcrumb {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--atb-text-3);
  min-width: 0;
  flex-wrap: wrap;
}

.atb-crumb-link {
  appearance: none;
  border: none;
  background: transparent;
  padding: 0;
  font-family: inherit;
  font-size: 13px;
  color: var(--atb-text-2);
  cursor: pointer;
  transition: color 140ms ease-out;
}

.atb-crumb-link:hover {
  color: var(--atb-accent);
}

.atb-crumb-current {
  color: var(--atb-text);
  font-weight: 500;
}

.atb-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--atb-border);
  margin-bottom: 18px;
}

.atb-title-group {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.atb-title {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--atb-text);
}

.atb-subtitle {
  margin: 0;
  font-size: 13px;
  color: var(--atb-text-2);
}

.atb-header-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.atb-metric-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
  padding-bottom: 16px;
  margin-bottom: 18px;
  border-bottom: 1px solid var(--atb-border);
  font-size: 13px;
  color: var(--atb-text-2);
}

.atb-metric-strip strong {
  color: var(--atb-text);
  font-weight: 600;
}

.atb-link {
  color: var(--atb-accent);
  text-decoration: none;
  font-weight: 500;
}

.atb-link:hover {
  text-decoration: underline;
}

.atb-section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 14px;
}

.atb-section-title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--atb-text);
}

/* Full-width spacious Agent / Task list (Level 2) */
.atb-agent-row {
  padding: 15px 18px;
  border-bottom: 1px solid var(--atb-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  cursor: pointer;
  background: var(--atb-surface);
  transition: background-color 140ms ease-out;
}

.atb-agent-row:last-child {
  border-bottom: none;
}

.atb-agent-row:hover {
  background: var(--atb-surface-hover);
}

.atb-agent-row[data-status='awaiting_approval'] {
  box-shadow: inset 3px 0 0 var(--atb-warn);
  background: color-mix(in srgb, var(--atb-warn) 5%, var(--atb-surface));
}

.atb-agent-row[data-status='awaiting_approval']:hover {
  background: color-mix(in srgb, var(--atb-warn) 9%, var(--atb-surface));
}

.atb-agent-row-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  flex: 1;
}

.atb-agent-row-right {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-shrink: 0;
}

.atb-drill-cue {
  font-size: 13px;
  font-weight: 500;
  color: var(--atb-text-2);
  white-space: nowrap;
}

.atb-agent-row:hover .atb-drill-cue {
  color: var(--atb-accent);
}

.atb-agent-row[data-status='awaiting_approval'] .atb-drill-cue {
  color: var(--atb-warn);
  font-weight: 600;
}

/* Full-width Level 3 sections */
.atb-panel {
  border: 1px solid var(--atb-border);
  border-radius: var(--atb-radius-md);
  background: var(--atb-surface);
  padding: 16px 18px;
  margin-bottom: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.atb-stepper-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 10px;
}

.atb-step-box {
  padding: 10px 12px;
  border-radius: var(--atb-radius-sm);
  border: 1px solid var(--atb-border);
  background: var(--atb-bg);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.atb-step-box[data-state='done'] {
  border-color: color-mix(in srgb, var(--atb-success) 38%, transparent);
  background: var(--atb-success-soft);
}

.atb-step-box[data-state='running'] {
  border-color: var(--atb-accent);
  background: var(--atb-accent-soft);
}

.atb-step-box[data-state='failed'] {
  border-color: var(--atb-error);
  background: var(--atb-error-soft);
}

.atb-param-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 18px;
  font-size: 13px;
}

.atb-param-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.atb-underline-tabs {
  display: flex;
  align-items: center;
  gap: 20px;
  border-bottom: 1px solid var(--atb-border);
  margin-bottom: 16px;
}

.atb-underline-tab {
  appearance: none;
  border: none;
  border-bottom: 2px solid transparent;
  background: transparent;
  padding: 0 2px 10px;
  margin-bottom: -1px;
  font-family: inherit;
  font-size: 14px;
  font-weight: 500;
  color: var(--atb-text-2);
  cursor: pointer;
  transition: color 150ms ease-out, border-color 150ms ease-out;
}

.atb-underline-tab:hover {
  color: var(--atb-text);
}

.atb-underline-tab[data-active='true'] {
  color: var(--atb-accent);
  border-bottom-color: var(--atb-accent);
  font-weight: 600;
}

.atb-segmented {
  display: inline-flex;
  align-items: center;
  padding: 3px;
  border-radius: var(--atb-radius-sm);
  background: var(--atb-surface-2);
  border: 1px solid var(--atb-border);
  gap: 2px;
}

.atb-seg-btn {
  appearance: none;
  border: none;
  background: transparent;
  color: var(--atb-text-2);
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  padding: 6px 12px;
  border-radius: 6px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  transition: background-color 160ms cubic-bezier(0.22, 1, 0.36, 1), color 160ms cubic-bezier(0.22, 1, 0.36, 1);
}

.atb-seg-btn:hover {
  color: var(--atb-text);
}

.atb-seg-btn[data-active='true'] {
  background: var(--atb-surface);
  color: var(--atb-text);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
}

.atb-count-pill {
  font-size: 12px;
  font-weight: 600;
  padding: 0 6px;
  min-width: 18px;
  height: 18px;
  line-height: 18px;
  text-align: center;
  border-radius: 999px;
  background: var(--atb-accent-soft);
  color: var(--atb-accent);
}

.atb-count-pill[data-tone='warn'] {
  background: var(--atb-warn-soft);
  color: var(--atb-warn);
}

.atb-btn {
  appearance: none;
  border: 1px solid var(--atb-border-strong);
  background: var(--atb-surface);
  color: var(--atb-text);
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  padding: 7px 13px;
  border-radius: var(--atb-radius-sm);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  transition: background-color 150ms ease-out, border-color 150ms ease-out, opacity 150ms ease-out;
}

.atb-btn:hover:not(:disabled) {
  background: var(--atb-surface-hover);
}

.atb-btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

.atb-btn-primary {
  background: var(--atb-accent);
  border-color: var(--atb-accent);
  color: #ffffff;
}

.atb-btn-primary:hover:not(:disabled) {
  background: color-mix(in srgb, var(--atb-accent) 88%, black);
}

.atb-btn-danger {
  border-color: color-mix(in srgb, var(--atb-error) 45%, transparent);
  color: var(--atb-error);
}

.atb-btn-danger:hover:not(:disabled) {
  background: var(--atb-error-soft);
}

.atb-btn-sm {
  padding: 4px 10px;
  font-size: 13px;
}

.atb-btn-ghost {
  border-color: transparent;
  background: transparent;
  color: var(--atb-text-2);
}

.atb-btn-ghost:hover:not(:disabled) {
  background: var(--atb-surface-hover);
  color: var(--atb-text);
}

.atb-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border-radius: var(--atb-radius-md);
  background: var(--atb-surface);
  border: 1px solid var(--atb-border);
  margin-bottom: 16px;
}

.atb-toolbar-group {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.atb-input, .atb-select, .atb-textarea {
  font-family: inherit;
  font-size: 13px;
  color: var(--atb-text);
  background: var(--atb-surface);
  border: 1px solid var(--atb-border-strong);
  border-radius: var(--atb-radius-sm);
  padding: 7px 10px;
  outline: none;
  transition: border-color 150ms ease-out;
}

.atb-input:focus, .atb-select:focus, .atb-textarea:focus {
  border-color: var(--atb-accent);
}

.atb-textarea {
  width: 100%;
  min-height: 82px;
  resize: vertical;
  font-family: var(--atb-mono);
  font-size: 12.5px;
  line-height: 1.5;
}

.atb-approval-box {
  border-radius: var(--atb-radius-md);
  border: 1px solid color-mix(in srgb, var(--atb-warn) 48%, transparent);
  background: var(--atb-warn-soft);
  padding: 14px 16px;
  margin-bottom: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.atb-approval-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.atb-approval-title {
  font-weight: 600;
  font-size: 14px;
  color: var(--atb-text);
}

.atb-list {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--atb-border);
  border-radius: var(--atb-radius-md);
  background: var(--atb-surface);
  overflow: hidden;
}

.atb-row {
  padding: 14px 16px;
  border-bottom: 1px solid var(--atb-border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.atb-row:last-child {
  border-bottom: none;
}

.atb-row-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.atb-row-main {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex: 1;
}

.atb-status-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--atb-text-3);
}

.atb-status-dot[data-status='running'],
.atb-status-dot[data-status='queued'] {
  background: var(--atb-accent);
  box-shadow: 0 0 0 3px var(--atb-accent-soft);
}

.atb-status-dot[data-status='awaiting_approval'] {
  background: var(--atb-warn);
  box-shadow: 0 0 0 3px var(--atb-warn-soft);
}

.atb-status-dot[data-status='succeeded'] {
  background: var(--atb-success);
}

.atb-status-dot[data-status='failed'],
.atb-status-dot[data-status='rejected'] {
  background: var(--atb-error);
}

.atb-row-title {
  font-weight: 600;
  font-size: 14px;
  color: var(--atb-text);
}

.atb-row-title-btn {
  appearance: none;
  border: none;
  background: transparent;
  padding: 0;
  font-family: inherit;
  font-size: 14px;
  font-weight: 600;
  color: var(--atb-text);
  cursor: pointer;
  text-align: left;
  transition: color 140ms ease-out;
}

.atb-row-title-btn:hover {
  color: var(--atb-accent);
}

.atb-meta-line {
  font-size: 13px;
  color: var(--atb-text-2);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.atb-status-text {
  font-size: 13px;
  font-weight: 500;
}

.atb-status-text[data-status='running'] { color: var(--atb-accent); }
.atb-status-text[data-status='awaiting_approval'] { color: var(--atb-warn); }
.atb-status-text[data-status='succeeded'] { color: var(--atb-success); }
.atb-status-text[data-status='failed'],
.atb-status-text[data-status='rejected'] { color: var(--atb-error); }

.atb-progress-track {
  width: 100%;
  height: 5px;
  border-radius: 999px;
  background: var(--atb-surface-2);
  overflow: hidden;
}

.atb-progress-fill {
  height: 100%;
  background: var(--atb-accent);
  border-radius: 999px;
  transition: width 220ms cubic-bezier(0.22, 1, 0.36, 1);
}

.atb-progress-fill[data-status='succeeded'] { background: var(--atb-success); }
.atb-progress-fill[data-status='awaiting_approval'] { background: var(--atb-warn); }
.atb-progress-fill[data-status='failed'],
.atb-progress-fill[data-status='rejected'] { background: var(--atb-error); }

.atb-log-box {
  margin-top: 4px;
  padding: 12px 14px;
  border-radius: var(--atb-radius-sm);
  background: var(--atb-surface-2);
  border: 1px solid var(--atb-border);
  font-family: var(--atb-mono);
  font-size: 12.5px;
  line-height: 1.6;
  max-height: 360px;
  overflow: auto;
  color: var(--atb-text);
  white-space: pre-wrap;
  word-break: break-word;
}

.atb-log-line {
  white-space: pre-wrap;
  word-break: break-word;
}

.atb-log-line[data-level='warn'] { color: var(--atb-warn); }
.atb-log-line[data-level='error'] { color: var(--atb-error); }

.atb-kv-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.atb-kv-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--atb-border);
}

.atb-kv-row:last-child {
  border-bottom: none;
  padding-bottom: 0;
}

/* Catalog split */
.atb-catalog-grid {
  display: grid;
  grid-template-columns: 220px minmax(0, 1fr);
  gap: 18px;
  align-items: start;
}

@media (max-width: 760px) {
  .atb-catalog-grid {
    grid-template-columns: 1fr;
  }
}

.atb-cat-rail {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.atb-cat-item {
  appearance: none;
  border: none;
  background: transparent;
  width: 100%;
  text-align: left;
  padding: 8px 10px;
  border-radius: var(--atb-radius-sm);
  color: var(--atb-text-2);
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: space-between;
  transition: background-color 140ms ease-out, color 140ms ease-out;
}

.atb-cat-item:hover {
  background: var(--atb-surface-hover);
  color: var(--atb-text);
}

.atb-cat-item[data-active='true'] {
  background: var(--atb-accent-soft);
  color: var(--atb-accent);
  font-weight: 600;
}

.atb-rail-divider {
  height: 1px;
  background: var(--atb-border);
  margin: 8px 0;
}

.atb-switch {
  position: relative;
  display: inline-block;
  width: 34px;
  height: 19px;
  flex-shrink: 0;
}

.atb-switch input {
  opacity: 0;
  width: 0;
  height: 0;
}

.atb-switch-slider {
  position: absolute;
  inset: 0;
  border-radius: 999px;
  background: var(--atb-border-strong);
  cursor: pointer;
  transition: background-color 160ms ease-out;
}

.atb-switch-slider::before {
  content: '';
  position: absolute;
  height: 15px;
  width: 15px;
  left: 2px;
  top: 2px;
  border-radius: 50%;
  background: #ffffff;
  transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1);
}

.atb-switch input:checked + .atb-switch-slider {
  background: var(--atb-accent);
}

.atb-switch input:checked + .atb-switch-slider::before {
  transform: translateX(15px);
}

/* Modal */
.atb-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 9999;
  background: rgba(15, 23, 42, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}

.atb-modal {
  width: min(640px, 100%);
  max-height: 86vh;
  display: flex;
  flex-direction: column;
  background: var(--atb-surface);
  color: var(--atb-text);
  border: 1px solid var(--atb-border-strong);
  border-radius: var(--atb-radius-md);
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.24);
  overflow: hidden;
}

.atb-modal-head {
  padding: 15px 18px;
  border-bottom: 1px solid var(--atb-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.atb-modal-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}

.atb-modal-body {
  padding: 18px;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.atb-modal-foot {
  padding: 12px 18px;
  border-top: 1px solid var(--atb-border);
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.atb-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.atb-field-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.atb-label {
  font-size: 13px;
  font-weight: 500;
  color: var(--atb-text);
}

.atb-hint {
  font-size: 12.5px;
  color: var(--atb-text-3);
}

.atb-empty {
  padding: 36px 20px;
  text-align: center;
  color: var(--atb-text-2);
  font-size: 14px;
}

.atb-compact {
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  height: 100%;
  overflow: auto;
}

.atb-compact-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--atb-border);
}

.atb-code {
  font-family: var(--atb-mono);
  font-size: 12.5px;
  background: var(--atb-surface-2);
  padding: 1px 5px;
  border-radius: 4px;
}

@media (prefers-reduced-motion: reduce) {
  .atb-root * {
    transition-duration: 0.01ms !important;
  }
}
`
