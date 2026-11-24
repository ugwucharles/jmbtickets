"use client";

import Link from "next/link";
import { OrganizerShell } from "@/components/organizer/organizer-shell";
import { CreateEventWorkspace } from "@/components/events/create-event-workspace";

export default function CreateEventPage() {
  return (
    <OrganizerShell
      title="Add Event"
      description="Configure your event overview, schedule, location, and initial ticket tiers."
      actions={
        <Link href="/organizer/events" className="btn-v2 btn-v2--outline btn-v2--sm">
          ← All Events
        </Link>
      }
    >
      <CreateEventWorkspace mode="organizer" />
    </OrganizerShell>
  );
}
