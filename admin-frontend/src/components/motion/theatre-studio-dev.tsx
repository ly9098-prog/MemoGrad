"use client";

import { useEffect } from "react";

function studioEnabled() {
  return process.env.NODE_ENV === "development" &&
    new URLSearchParams(window.location.search).get("theatre") === "1";
}

export async function loadTheatre() {
  const core = await import("@theatre/core");
  if (studioEnabled()) {
    const { default: studio } = await import("@theatre/studio");
    studio.initialize();
  }
  return core;
}

export function TheatreStudioDevtools() {
  useEffect(() => {
    if (!studioEnabled()) return;
    void loadTheatre().catch((error: unknown) => {
      console.error("Failed to initialize Theatre.js Studio", error);
    });
  }, []);

  return null;
}
