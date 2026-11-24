"use client";

import { AdminShell } from "@/components/admin/admin-shell";
import { ChangePasswordCard } from "@/components/account/change-password-card";

export default function AdminChangePasswordPage() {
  return (
    <AdminShell
      title="Change Password"
      description="Update your Super Admin account password and revoke other active sessions."
    >
      <ChangePasswordCard />
    </AdminShell>
  );
}
