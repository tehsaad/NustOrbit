"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Copy, Pencil, Plus, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError, FormDialog, SubmitButton, TextAreaField, TextField, useFormAction } from "@/components/forms";
import { createClassHub, joinClassHub, saveClassPost, updateClassHub } from "@/server/actions/class-hub";
import type { ActionResult } from "@/lib/action-result";

type Action = (p: ActionResult, f: FormData) => Promise<ActionResult>;
const goTo = (router: ReturnType<typeof useRouter>) => (r: unknown) => {
  const id = (r as { data?: { id?: string } }).data?.id;
  if (id) router.push(`/class/${id}`);
};

export function JoinForm({ defaultCode }: { defaultCode?: string }) {
  const router = useRouter();
  const { state, pending, onSubmit } = useFormAction(joinClassHub as unknown as Action, goTo(router));
  return (
    <form onSubmit={onSubmit} className="grid gap-2">
      <Label htmlFor="f-code">Join code</Label>
      <div className="flex gap-2">
        <Input id="f-code" name="code" required defaultValue={defaultCode ?? ""} placeholder="ABCD-EF23" autoComplete="off" autoCapitalize="characters" spellCheck={false} className="font-mono uppercase tracking-widest" maxLength={300} aria-invalid={!state.ok && Boolean(state.fieldErrors?.code)} />
        <SubmitButton pending={pending}>Join</SubmitButton>
      </div>
      <FieldError state={state} name="code" />
      <p className="text-xs text-muted-foreground">Your CR shares this code or an invite link. Other members only ever see your name.</p>
    </form>
  );
}

export function CreateHubDialog() {
  const router = useRouter();
  return (
    <FormDialog
      trigger={
        <Button variant="outline" size="sm">
          <Plus /> Start a class hub
        </Button>
      }
      title="Start a class hub"
      description="For class representatives. You'll get a join code to share with your section. You can add co-CRs later."
      submitLabel="Create"
      action={async (p, fd) => {
        const r = await createClassHub(p, fd);
        if (r.ok) goTo(router)(r);
        return r as ActionResult;
      }}
    >
      {(s) => (
        <div className="grid gap-3">
          <TextField label="Class name" name="name" required maxLength={80} placeholder="BSCS-14 A" state={s} />
          <TextField label="Section or term (optional)" name="section" maxLength={60} placeholder="Fall 2026, SEECS" state={s} />
        </div>
      )}
    </FormDialog>
  );
}

export function CopyInvite({ code, display }: { code: string; display: string }) {
  const link = typeof window !== "undefined" ? `${window.location.origin}/class?code=${code}` : `/class?code=${code}`;
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${what} copied`);
    } catch {
      toast.error("Couldn't copy. Select it and copy by hand.");
    }
  };
  const share = async () => {
    const text = `Join our class on Orbit with code ${display}: ${link}`;
    if (navigator.share) await navigator.share({ text }).catch(() => undefined);
    else await copy(text, "Invite");
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <code className="rounded-lg bg-muted px-3 py-1.5 font-mono text-lg tracking-widest">{display}</code>
      <Button size="sm" variant="outline" onClick={() => copy(display, "Code")}>
        <Copy /> Copy code
      </Button>
      <Button size="sm" variant="outline" onClick={share}>
        <Share2 /> Share invite
      </Button>
    </div>
  );
}

type PostDefaults = { id: string; kind: string; title: string; body: string | null; courseCode: string | null; courseName: string | null; date: string; start: string; end: string; room: string | null };

const KINDS = [
  { value: "MAKEUP", label: "Makeup class" },
  { value: "CANCELLED", label: "Class cancelled" },
  { value: "QUIZ", label: "Quiz" },
  { value: "TEST", label: "Test / exam" },
  { value: "NOTICE", label: "Notice" },
];

export function PostDialog({ hubId, post }: { hubId: string; post?: PostDefaults }) {
  const [kind, setKind] = useState(post?.kind ?? "MAKEUP");
  const dated = kind !== "NOTICE";
  const needsEnd = kind === "MAKEUP" || kind === "CANCELLED";
  return (
    <FormDialog
      wide
      trigger={
        post ? (
          <Button size="icon-xs" variant="ghost" aria-label={`Edit ${post.title}`}>
            <Pencil />
          </Button>
        ) : (
          <Button size="sm">
            <Plus /> New post
          </Button>
        )
      }
      title={post ? "Edit post" : "Post to the class"}
      description="Members get a notification, and dated posts go straight onto their timetable or calendar, with the usual 2-day quiz and test alerts. Post only dates that were actually announced."
      submitLabel={post ? "Save" : "Post"}
      action={saveClassPost}
    >
      {(s) => (
        <div className="grid gap-3 sm:grid-cols-2">
          <input type="hidden" name="hubId" value={hubId} />
          {post ? <input type="hidden" name="id" value={post.id} /> : null}
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="f-kind">What is it?</Label>
            <select id="f-kind" name="kind" value={kind} onChange={(e) => setKind(e.target.value)} className="h-8 rounded-lg border border-input bg-transparent px-2.5 text-sm dark:bg-input/30">
              {KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </select>
          </div>
          <TextField label="Title" name="title" required maxLength={120} defaultValue={post?.title ?? ""} placeholder={kind === "QUIZ" ? "Quiz 3 (chapters 4–5)" : kind === "NOTICE" ? "Lab manuals are on the LMS" : kind === "CANCELLED" ? "Sir is on leave" : "Makeup for Monday's lecture"} state={s} className="sm:col-span-2" />
          <TextField label={needsEnd ? "Course code" : "Course code (optional)"} name="courseCode" maxLength={20} defaultValue={post?.courseCode ?? ""} placeholder="CS-212" state={s} hint="Matched to each member's own course." />
          <TextField label="Course name (optional)" name="courseName" maxLength={120} defaultValue={post?.courseName ?? ""} placeholder="Data Structures" state={s} />
          {dated ? (
            <>
              <TextField label="Date" name="date" type="date" required defaultValue={post?.date ?? ""} state={s} />
              <TextField label="Room (optional)" name="room" maxLength={60} defaultValue={post?.room ?? ""} placeholder="CR-12" state={s} />
              <TextField label="Starts" name="start" type="time" required defaultValue={post?.start ?? ""} state={s} />
              <TextField label={needsEnd ? "Ends" : "Ends (optional)"} name="end" type="time" required={needsEnd} defaultValue={post?.end ?? ""} state={s} />
            </>
          ) : null}
          <TextAreaField label={kind === "NOTICE" ? "Notice" : "Details (optional)"} name="body" rows={3} maxLength={1000} defaultValue={post?.body ?? ""} state={s} className="sm:col-span-2" />
        </div>
      )}
    </FormDialog>
  );
}

export function RenameHubDialog({ hubId, name, section }: { hubId: string; name: string; section: string | null }) {
  return (
    <FormDialog
      trigger={
        <Button size="sm" variant="outline">
          Rename
        </Button>
      }
      title="Rename class"
      action={updateClassHub}
    >
      {(s) => (
        <div className="grid gap-3">
          <input type="hidden" name="op" value="rename" />
          <input type="hidden" name="hubId" value={hubId} />
          <TextField label="Class name" name="name" required maxLength={80} defaultValue={name} state={s} />
          <TextField label="Section or term" name="section" maxLength={60} defaultValue={section ?? ""} state={s} />
        </div>
      )}
    </FormDialog>
  );
}
