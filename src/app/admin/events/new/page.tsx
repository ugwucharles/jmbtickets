"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AdminShell } from "@/components/admin/admin-shell";
import { CreateEventWorkspace } from "@/components/events/create-event-workspace";

function AdminCreateEventContent() {
  const searchParams = useSearchParams();
  const initialOrganizerId = searchParams.get("organizerId")?.trim() || undefined;

  return (
    <AdminShell
      title="Add Event"
      description="Create and publish an event on behalf of any registered organizer, with live Paystack subaccount verification."
      actions={
        <Link href="/admin/events" className="btn-v2 btn-v2--outline btn-v2--sm">
          ← All Events
        </Link>
      }
    >
      <CreateEventWorkspace
        mode="admin"
        initialOrganizerId={initialOrganizerId}
      />
    </AdminShell>
  );
}

export default function AdminCreateEventPage() {
  return (
    <Suspense
      fallback={
        <AdminShell title="Add Event" description="Loading event creation form...">
          <div className="h-40 card-v2 bg-paper animate-pulse" />
        </AdminShell>
      }
    >
      <AdminCreateEventContent />
    </Suspense>
  );
}
