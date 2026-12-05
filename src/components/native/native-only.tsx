"use client";

import { useSyncExternalStore } from "react";
import { isNativeApp } from "@/lib/native";

const noop = () => () => {};

/** Renders its children only inside the Orbit Android app. */
export function NativeOnly({ children }: { children: React.ReactNode }) {
  return useSyncExternalStore(noop, isNativeApp, () => false) ? <>{children}</> : null;
}
