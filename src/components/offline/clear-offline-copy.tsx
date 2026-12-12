"use client";

import { useEffect } from "react";
import { clearOfflineCopy } from "@/lib/offline-copy";

/** On the sign-in page nobody is signed in, so no one's saved data should stay on the device. */
export function ClearOfflineCopy() {
  useEffect(() => clearOfflineCopy(), []);
  return null;
}
