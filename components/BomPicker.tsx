"use client";
import type { BomRow } from "@/lib/client";

export default function BomPicker({
  boms,
  selected,
  onChange,
}: {
  boms: BomRow[];
  selected: number[];
  onChange: (ids: number[]) => void;
}) {
  const set = new Set(selected);
  const toggle = (id: number) => {
    const n = new Set(set);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    onChange([...n]);
  };
  return (
    <div>
      <div className="flex items-center gap-2 mb-2">
        <span className="font-medium">BOMs</span>
        <span className="muted">
          {selected.length} of {boms.length} selected
        </span>
        <button className="btn" onClick={() => onChange(boms.map((b) => b.id))}>
          Select all
        </button>
        <button className="btn" onClick={() => onChange([])}>
          Clear
        </button>
      </div>
      <div className="grid gap-x-4 gap-y-1" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))" }}>
        {boms.map((b) => (
          <label key={b.id} className="flex items-center gap-2 cursor-pointer py-0.5">
            <input type="checkbox" checked={set.has(b.id)} onChange={() => toggle(b.id)} />
            <span className="truncate" title={b.name}>
              {b.name}
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}
