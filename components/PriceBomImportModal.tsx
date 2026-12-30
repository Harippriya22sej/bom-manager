"use client";
import { useState } from "react";
import {
  buildPriceItems,
  PRICE_FIELD_LABELS,
  type ParsedPriceItem,
  type PriceDetection,
  type PriceField,
  type PriceMapping,
} from "@/lib/parsePriceBom";

export interface StagedPriceBom {
  key: string;
  file: File;
  fileName: string;
  name: string;
  exists: boolean;
  existingName: string | null;
  mode: "create" | "update" | "new_copy" | "skip";
  rows: string[][];
  sheetNames: string[];
  sheet: number;
  headerRow: number;
  mapping: PriceMapping;
  error?: string;
}

interface Props {
  staged: StagedPriceBom[];
  busy: boolean;
  onChange: (next: StagedPriceBom[]) => void;
  onConfirm: () => void;
  onClose: () => void;
}

const FIELDS: PriceField[] = ["mpn", "price"];

export function PriceBomImportModal({ staged, busy, onChange, onConfirm, onClose }: Props) {
  const [sheetBusy, setSheetBusy] = useState<string | null>(null);

  const updateItem = (key: string, patch: Partial<StagedPriceBom>) => {
    onChange(staged.map((s) => (s.key === key ? { ...s, ...patch } : s)));
  };

  async function changeSheet(st: StagedPriceBom, sheet: number) {
    setSheetBusy(st.key);
    try {
      const fd = new FormData();
      fd.append("file", st.file);
      fd.append("sheet", String(sheet));
      const res = await fetch("/api/price-boms/parse", { method: "POST", body: fd });
      const j = await res.json();
      if (!res.ok) {
        updateItem(st.key, { error: j.error || "Failed to read sheet" });
        return;
      }
      const det = j.detection as PriceDetection;
      updateItem(st.key, {
        rows: j.rows,
        sheet: j.sheet,
        headerRow: det.headerRow,
        mapping: det.mapping,
        error: undefined,
      });
    } finally {
      setSheetBusy(null);
    }
  }

  const activeItems = staged.filter((s) => !s.error && s.mode !== "skip");
  const allValid =
    activeItems.length > 0 &&
    activeItems.every((s) => {
      if (!s.name.trim()) return false;
      if (s.headerRow < 0 || s.mapping.mpn < 0 || s.mapping.price < 0) return false;
      const built = buildPriceItems(s.rows, s.headerRow, s.mapping);
      return built.items.length > 0;
    });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(18, 22, 30, 0.45)" }}
      role="dialog"
      aria-modal="true"
      aria-label="Import BOM with Prices"
    >
      <div className="card p-5 w-full max-w-3xl max-h-[85vh] flex flex-col gap-4 overflow-hidden">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold">Import BOM with Prices</h2>
            <p className="muted text-xs">
              Review column mappings and duplicate BOMs before importing.
            </p>
          </div>
          <button className="btn" onClick={onClose} disabled={busy}>Close</button>
        </div>

        <div className="overflow-y-auto flex flex-col gap-3 pr-1">
          {staged.map((s) => {
            const headers = s.headerRow >= 0 ? s.rows[s.headerRow] ?? [] : [];
            const built =
              !s.error && s.headerRow >= 0 && s.mapping.mpn >= 0 && s.mapping.price >= 0
                ? buildPriceItems(s.rows, s.headerRow, s.mapping)
                : null;
            const previewRows = s.headerRow >= 0 ? s.rows.slice(s.headerRow + 1, s.headerRow + 4) : [];

            return (
              <div key={s.key} className="card p-3 flex flex-col gap-2" style={{ background: "var(--row-alt)" }}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-medium truncate">{s.fileName}</div>
                  {s.error ? (
                    <span className="badge badge-bad">{s.error}</span>
                  ) : s.exists ? (
                    <span className="badge badge-warn">Already exists: &ldquo;{s.existingName || s.name}&rdquo;</span>
                  ) : built && built.items.length > 0 ? (
                    <span className="badge badge-good">{built.items.length} priced part(s)</span>
                  ) : (
                    <span className="badge badge-warn">Needs column mapping</span>
                  )}
                </div>

                {!s.error && (
                  <>
                    {s.exists && (
                      <div className="card p-2.5 flex flex-col gap-1.5" style={{ background: "var(--warn-bg)" }}>
                        <div className="text-xs font-medium" style={{ color: "var(--warn-ink)" }}>
                          A BOM pricing source named &ldquo;{s.existingName || s.name}&rdquo; has already been imported. What would you like to do?
                        </div>
                        <div className="flex flex-wrap gap-3 text-xs">
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="radio"
                              name={`dup-${s.key}`}
                              checked={s.mode === "update"}
                              onChange={() => updateItem(s.key, { mode: "update" })}
                            />
                            Update existing BOM pricing source
                          </label>
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="radio"
                              name={`dup-${s.key}`}
                              checked={s.mode === "new_copy"}
                              onChange={() => updateItem(s.key, { mode: "new_copy" })}
                            />
                            Import as a separate new pricing source
                          </label>
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="radio"
                              name={`dup-${s.key}`}
                              checked={s.mode === "skip"}
                              onChange={() => updateItem(s.key, { mode: "skip" })}
                            />
                            Cancel
                          </label>
                        </div>
                      </div>
                    )}

                    {s.mode !== "skip" && (
                      <div className="flex flex-wrap items-center gap-3 text-xs">
                        <label className="flex items-center gap-1.5">
                          <span className="muted">Column name:</span>
                          <input
                            className="input py-1 px-2 text-xs"
                            value={s.name}
                            onChange={(e) => updateItem(s.key, { name: e.target.value })}
                            placeholder="BOM column name"
                          />
                        </label>

                        {s.sheetNames.length > 1 && (
                          <label className="flex items-center gap-1.5">
                            <span className="muted">Sheet:</span>
                            <select
                              className="input py-1 px-2 text-xs"
                              value={s.sheet}
                              disabled={sheetBusy === s.key}
                              onChange={(e) => void changeSheet(s, Number(e.target.value))}
                            >
                              {s.sheetNames.map((n, idx) => (
                                <option key={n} value={idx}>{n}</option>
                              ))}
                            </select>
                          </label>
                        )}

                        <label className="flex items-center gap-1.5">
                          <span className="muted">Header row:</span>
                          <select
                            className="input py-1 px-2 text-xs"
                            value={s.headerRow}
                            onChange={(e) => updateItem(s.key, { headerRow: Number(e.target.value) })}
                          >
                            <option value={-1}>Select row…</option>
                            {s.rows.slice(0, 30).map((r, idx) => (
                              <option key={idx} value={idx}>
                                Row {idx + 1}: {r.filter(Boolean).slice(0, 4).join(" | ").slice(0, 50)}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                    )}

                    {s.mode !== "skip" && s.headerRow >= 0 && (
                      <div className="flex flex-wrap items-center gap-4 text-xs">
                        {FIELDS.map((f) => (
                          <label key={f} className="flex items-center gap-1.5">
                            <span className="font-medium">{PRICE_FIELD_LABELS[f]}:</span>
                            <select
                              className="input py-1 px-2 text-xs"
                              value={s.mapping[f]}
                              onChange={(e) =>
                                updateItem(s.key, {
                                  mapping: { ...s.mapping, [f]: Number(e.target.value) },
                                })
                              }
                            >
                              <option value={-1}>-- Select column --</option>
                              {headers.map((h, idx) => (
                                <option key={idx} value={idx}>
                                  {h || `Column ${idx + 1}`}
                                </option>
                              ))}
                            </select>
                          </label>
                        ))}
                      </div>
                    )}

                    {s.mode !== "skip" && built && (
                      <div className="muted text-xs flex flex-wrap gap-3">
                        <span>Valid priced parts: <strong>{built.items.length}</strong></span>
                        {built.missingPrice > 0 && <span>Missing price: {built.missingPrice}</span>}
                        {built.invalidPrice > 0 && <span>Invalid price: {built.invalidPrice}</span>}
                        {built.duplicates > 0 && <span>Duplicate part numbers: {built.duplicates}</span>}
                      </div>
                    )}

                    {s.mode !== "skip" && previewRows.length > 0 && (s.mapping.mpn < 0 || s.mapping.price < 0) && (
                      <div className="overflow-x-auto border rounded" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
                        <table className="dt text-xs">
                          <thead>
                            <tr>
                              {headers.slice(0, 8).map((h, i) => (
                                <th key={i}>{h || `Col ${i + 1}`}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {previewRows.map((r, ri) => (
                              <tr key={ri}>
                                {headers.slice(0, 8).map((_, ci) => (
                                  <td key={ci}>{r[ci] ?? ""}</td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t" style={{ borderColor: "var(--line)" }}>
          <button className="btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn btn-primary" disabled={busy || !allValid} onClick={onConfirm}>
            {busy ? "Importing…" : `Import ${activeItems.length} BOM(s)`}
          </button>
        </div>
      </div>
    </div>
  );
}

export function buildPayloadFromStaged(staged: StagedPriceBom[]): {
  name: string;
  sourceFile: string;
  mode: "create" | "update" | "new_copy";
  items: ParsedPriceItem[];
}[] {
  return staged
    .filter((s) => !s.error && s.mode !== "skip")
    .map((s) => ({
      name: s.name.trim(),
      sourceFile: s.fileName,
      mode: s.mode === "create" && s.exists ? "new_copy" : (s.mode as "create" | "update" | "new_copy"),
      items: buildPriceItems(s.rows, s.headerRow, s.mapping).items,
    }));
}
