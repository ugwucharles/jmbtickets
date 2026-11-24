"use client";

import Link from "next/link";
import { AdminShell } from "@/components/admin/admin-shell";
import { CreateEventWorkspace } from "@/components/events/create-event-workspace";

export default function AdminCreateEventPage() {
  return (
    <AdminShell
      title="Add Event"
      description="Create a new platform event with schedule, venue or online stream settings, and initial ticket tiers."
      actions={
        <Link href="/admin/events" className="btn-v2 btn-v2--outline btn-v2--sm">
          ← All Events
        </Link>
      }
    >
      <CreateEventWorkspace mode="admin" />
    </AdminShell>
  );
}
