"use client";

import React, { useEffect, useState } from "react";
import { Workbench } from "@/components/Workbench";

export function ClientAppShell() {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) setMounted(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!mounted) {
    return (
      <div
        suppressHydrationWarning
        className="flex h-screen w-full items-center justify-center bg-[var(--bg-app)]"
      />
    );
  }

  return <Workbench />;
}
