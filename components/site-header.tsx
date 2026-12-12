"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AccountControl } from "./account-control";
import styles from "./account.module.css";
import { Icon } from "./icons";
import { PixelPiece } from "./pieces";

const destinations = [
  { href: "/", label: "Play chess", icon: "friend" },
  { href: "/profile", label: "My profile", icon: "user" },
  { href: "/leaderboard", label: "Leaderboard", icon: "trophy" },
  { href: "/coach", label: "AI coach", icon: "bot" },
  { href: "/learn", label: "Learn chess", icon: "book" },
  { href: "/practice", label: "Tactics practice", icon: "target" },
  { href: "/learn#piece-guide", label: "Quick reference", icon: "guide" },
] as const;

export function SiteHeader() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const nav = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (!nav.current?.contains(event.target as Node)) setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const inRoom = path.startsWith("/room/");

  return <header className="site-header"><div className={`header-inner ${styles.headerInner}`}>
    <Link href="/" className="brand" aria-label="Pixel Gambit home" onClick={() => setOpen(false)}>
      <span className="brand-mark"><PixelPiece type="n" color="w" /></span>
      <span>PIXEL<span className="brand-accent">GAMBIT</span></span>
    </Link>
    <div className={`header-actions ${styles.headerActions}`}>
      {inRoom && <Link href="/" className={`header-link ${styles.roomShortcut}`}><Icon name="back" /> Play desk</Link>}
      <AccountControl />
      <nav ref={nav} aria-label="Features" className="feature-nav" onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}>
        <button className="feature-toggle" ref={button} type="button" aria-expanded={open} aria-controls="feature-links" onClick={() => setOpen(!open)}><Icon name="menu" /> Menu</button>
        <div id="feature-links" className="feature-links" hidden={!open}>
          {destinations.map(({ href, label, icon }) => <Link href={href} key={href} aria-current={path === href ? "page" : undefined} onClick={() => setOpen(false)}>
            <Icon name={icon} /> {label}
          </Link>)}
        </div>
      </nav>
    </div>
  </div></header>;
}
