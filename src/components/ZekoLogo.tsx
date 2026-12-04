"use client";

import React from "react";

interface ZekoLogoProps {
  size?: number;
  showWordmark?: boolean;
}

export function ZekoLogo({ size = 32, showWordmark = true }: ZekoLogoProps) {
  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0 shadow-sm"
        aria-hidden="true"
      >
        <defs>
          <linearGradient
            id="zekoLogoGrad"
            x1="10"
            y1="8"
            x2="54"
            y2="56"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#E86A42" />
            <stop offset="100%" stopColor="#C8401B" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="16" fill="#1C1917" />
        <path
          d="M19 19H45L26 45H45"
          stroke="url(#zekoLogoGrad)"
          strokeWidth="6.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="46" cy="19" r="3.5" fill="#F5B041" />
      </svg>

      {showWordmark && (
        <div className="flex items-baseline gap-1.5">
          <span className="text-[17px] font-bold tracking-tight text-[var(--text-primary)]">
            Zeko
          </span>
          <span className="rounded-md bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            Studio
          </span>
        </div>
      )}
    </div>
  );
}
