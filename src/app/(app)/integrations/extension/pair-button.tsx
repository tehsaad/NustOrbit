"use client";

import { useState, useTransition } from "react";
import { Copy, Plug } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { pairExtension } from "@/server/actions/extension";

function browserName(): string {
  const ua = navigator.userAgent;
  if (/Edg\//.test(ua)) return "Edge";
  if (/Firefox\//.test(ua)) return "Firefox";
  if (/OPR\//.test(ua)) return "Opera";
  if (/Brave/.test(ua)) return "Brave";
  if (/Chrome\//.test(ua)) return "Chrome";
  return "Browser";
}

/**
 * Creates a pairing token and puts it on the page in #orbit-extension-token.
 * The extension's content script for this page reads it from there and stores it,
 * so there is nothing to copy. The token is also shown for pasting by hand.
 */
export function PairButton() {
  const [token, setToken] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [picked, setPicked] = useState(false);

  const pair = () =>
    start(async () => {
      const fd = new FormData();
      fd.set("browser", browserName());
      const r = await pairExtension({ ok: true }, fd);
      if (!r.ok || !r.data) {
        toast.error(r.ok ? "Couldn't pair the extension." : r.error);
        return;
      }
      setToken(r.data);
      // The extension answers with this event once it has stored the token.
      const onPaired = () => {
        setPicked(true);
        toast.success("The extension is paired. Open the LMS and it syncs by itself.");
      };
      window.addEventListener("orbit-extension-paired", onPaired, { once: true });
    });

  return (
    <div className="space-y-3">
      <Button onClick={pair} disabled={pending}>
        <Plug /> {token ? "Pair again" : "Pair the extension"}
      </Button>
      {token ? (
        <div className="space-y-2 rounded-lg border p-3 text-sm">
          <div id="orbit-extension-token" data-token={token} hidden />
          {picked ? (
            <p className="font-medium text-success">Paired. You can close this tab.</p>
          ) : (
            <p className="text-muted-foreground">If the extension is installed it picks this up by itself. Otherwise open the extension, choose “Paste a code”, and paste:</p>
          )}
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded bg-muted px-2 py-1 text-xs">{token}</code>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                void navigator.clipboard.writeText(token);
                toast.success("Copied");
              }}
            >
              <Copy /> Copy
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">This code is shown once. Anyone with it could send LMS data into your Orbit account (it can&apos;t read anything), so don&apos;t share it.</p>
        </div>
      ) : null}
    </div>
  );
}
