"use client";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import sunkeyLogo from "../sunkey-logo.png";

const items = [
  { href: "/boms", label: "BOMs" },
  { href: "/search", label: "Part search" },
  { href: "/report", label: "Consolidated report" },
  { href: "/costing", label: "Costing" },
  { href: "/settings", label: "Settings" },
];

export default function Sidebar() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  return (
    <>
      <header className="mobile-header">
        <Image className="mobile-logo" src={sunkeyLogo} alt="Sunkey Design Systems" priority />
        <button className="btn" onClick={() => setOpen(!open)} aria-expanded={open}>
          Menu
        </button>
      </header>
      <nav className={`app-sidebar ${open ? "is-open" : ""}`}>
        <div className="sidebar-brand">
          <Image className="sidebar-logo" src={sunkeyLogo} alt="Sunkey Design Systems" priority />
        </div>
        <ul className="sidebar-nav">
          {items.map((i) => {
            const active = path.startsWith(i.href);
            return (
              <li key={i.href}>
                <Link
                  href={i.href}
                  onClick={() => setOpen(false)}
                  className={`sidebar-nav-link ${active ? "active" : ""}`}
                >
                  <span className="nav-indicator" aria-hidden="true" />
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
