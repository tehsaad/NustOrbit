import type { Metadata } from "next";
import { Receipt } from "lucide-react";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import { getPrefs } from "@/server/prefs";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Fees" };

const day = (d: Date | null, tz: string) => (d ? fmtDate(d, tz, { day: "numeric", month: "short", year: "numeric" }) : "—");

export default async function FeesPage() {
  const user = await requireUser();
  const tz = (await getPrefs(user.id)).timezone;
  const now = new Date();
  const invoices = await db.invoice.findMany({ where: { userId: user.id }, orderBy: [{ dueDate: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }] });
  const unpaid = invoices.filter((i) => i.state === "UNPAID");
  return (
    <div className="space-y-6">
      <PageHeader
        title="Fees"
        description={
          <>
            Fee and mess invoices (challans) from Qalam with their status as Qalam shows it. Download or pay a challan on{" "}
            <a href="https://qalam.nust.edu.pk/student/invoices" target="_blank" rel="noreferrer noopener" className="text-primary underline">
              Qalam
            </a>
            ; Orbit never handles payments.
          </>
        }
      />
      {invoices.length === 0 ? (
        <EmptyState icon={Receipt} title="No invoices" description="Qalam shows no fee or mess invoices for you right now." />
      ) : (
        <>
          {unpaid.length ? (
            <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm" role="status">
              {unpaid.length} unpaid invoice{unpaid.length === 1 ? "" : "s"}
              {unpaid.some((i) => i.amount != null) ? `, Rs ${unpaid.reduce((s, i) => s + (i.amount ?? 0), 0).toLocaleString("en-PK")} in total` : ""}.
            </p>
          ) : null}
          <div className="overflow-x-auto rounded-2xl border bg-card">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="p-3">Challan</th>
                  <th className="p-3">Type</th>
                  <th className="p-3">Term</th>
                  <th className="p-3 text-right">Amount</th>
                  <th className="p-3">Due</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Paid</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {invoices.map((i) => {
                  const late = i.state === "UNPAID" && i.dueDate != null && i.dueDate < now;
                  return (
                    <tr key={i.id}>
                      <td className="p-3 font-mono text-xs">{i.challanId}</td>
                      <td className="p-3">
                        {i.category === "MESS" ? "Mess" : (i.type ?? "Fee")}
                        {i.scholarshipPct ? <span className="text-muted-foreground"> · {i.scholarshipPct}% scholarship</span> : null}
                      </td>
                      <td className="p-3">{[i.term, i.semester].filter(Boolean).join(" · ") || "—"}</td>
                      <td className="p-3 text-right tabular-nums">{i.amount != null ? `Rs ${i.amount.toLocaleString("en-PK")}` : "—"}</td>
                      <td className={cn("p-3", late && "font-medium text-destructive")}>{day(i.dueDate, tz)}</td>
                      <td className={cn("p-3", i.state === "UNPAID" ? "text-warning" : i.state === "PAID" ? "text-success" : "text-muted-foreground")}>{i.statusText ?? i.state.toLowerCase()}</td>
                      <td className="p-3">{day(i.paidDate, tz)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
