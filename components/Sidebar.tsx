"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

const items = [
  { href: "/boms", label: "BOMs" },
  { href: "/search", label: "Part search" },
  { href: "/report", label: "Full report" },
  { href: "/costing", label: "Costing" },
  { href: "/settings", label: "Settings" },
];

export default function Sidebar() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  return (
    <>
      <header
        className="md:hidden flex items-center justify-between px-4 py-3 card"
        style={{ borderRadius: 0, borderWidth: "0 0 1px 0" }}
      >
        <strong>BOM Manager</strong>
        <button className="btn" onClick={() => setOpen(!open)} aria-expanded={open}>
          Menu
        </button>
      </header>
      <nav
        className={`${open ? "block" : "hidden"} md:block md:w-52 md:min-h-screen shrink-0 card p-3`}
        style={{ borderRadius: 0, borderWidth: "0 1px 0 0" }}
      >
        <div className="hidden md:block font-semibold text-base px-2 py-3">BOM Manager</div>
        <ul className="flex flex-col gap-1">
          {items.map((i) => {
            const active = path.startsWith(i.href);
            return (
              <li key={i.href}>
                <Link
                  href={i.href}
                  onClick={() => setOpen(false)}
                  className="block px-3 py-2 rounded-md"
                  style={{
                    background: active ? "var(--accent)" : "transparent",
                    color: active ? "var(--accent-ink)" : "var(--ink)",
                    fontWeight: active ? 600 : 500,
                  }}
                >
                  {i.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
