"use client";

import { OrganizerShell } from "@/components/organizer/organizer-shell";
import { CreateEventWorkspace } from "@/components/events/create-event-workspace";

export default function CreateEventPage() {
  return (
    <OrganizerShell
      title="Add Event"
      description="Configure your event overview, schedule, location, and tickets & pricing."
    >
      <CreateEventWorkspace mode="organizer" />
    </OrganizerShell>
  );
}
