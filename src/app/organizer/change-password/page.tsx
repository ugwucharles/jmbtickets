"use client";

import { OrganizerShell } from "@/components/organizer/organizer-shell";
import { ChangePasswordCard } from "@/components/account/change-password-card";

export default function OrganizerChangePasswordPage() {
  return (
    <OrganizerShell
      title="Change Password"
      description="Keep your organizer account secure by updating your password."
    >
      <ChangePasswordCard />
    </OrganizerShell>
  );
}
