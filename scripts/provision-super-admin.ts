import readline from "readline/promises";
import { stdin as input, stdout as output } from "process";
import { provisionSuperAdmin } from "../src/lib/auth/super-admin-provisioning";

async function promptInteractive(question: string, hidden = false): Promise<string> {
  const rl = readline.createInterface({ input, output });

  try {
    if (!hidden) {
      const answer = await rl.question(question);
      return answer.trim();
    }

    // Masked input for secret keys and passwords
    process.stdout.write(question);
    return new Promise((resolve) => {
      let text = "";
      const onData = (char: Buffer) => {
        const s = char.toString("utf-8");
        if (s === "\n" || s === "\r" || s === "\u0004") {
          input.removeListener("data", onData);
          process.stdout.write("\n");
          resolve(text.trim());
        } else if (s === "\u0008" || s === "\x7f") {
          if (text.length > 0) {
            text = text.slice(0, -1);
            process.stdout.write("\b \b");
          }
        } else {
          text += s;
          process.stdout.write("*");
        }
      };
      input.on("data", onData);
    });
  } finally {
    rl.close();
  }
}

async function main() {
  console.log("\n=======================================================");
  console.log("  JMBTicket Secure Super Admin Provisioning Utility    ");
  console.log("=======================================================\n");

  let email = process.env.INITIAL_SUPER_ADMIN_EMAIL?.trim();
  let password = process.env.INITIAL_SUPER_ADMIN_PASSWORD;
  let firstName = process.env.INITIAL_SUPER_ADMIN_FIRSTNAME?.trim() || "System";
  let lastName = process.env.INITIAL_SUPER_ADMIN_LASTNAME?.trim() || "Administrator";
  let setupKey = process.env.SUPER_ADMIN_SETUP_KEY?.trim();

  // If running in an interactive terminal, allow prompting for any missing variables
  if (process.stdin.isTTY) {
    if (!email) {
      email = await promptInteractive("Super Admin Email: ");
    }
    if (!setupKey) {
      setupKey = await promptInteractive("SUPER_ADMIN_SETUP_KEY: ", true);
    }
    if (!password) {
      password = await promptInteractive("Super Admin Password (leave blank if elevating existing): ", true);
    }
  }

  // Validate presence of required inputs (strictly no process.argv fallback)
  if (!email || !setupKey) {
    console.error("❌ ERROR: Missing required configuration.");
    console.error("\nPass credentials securely via environment variables or an interactive TTY:");
    console.error("  INITIAL_SUPER_ADMIN_EMAIL");
    console.error("  INITIAL_SUPER_ADMIN_PASSWORD");
    console.error("  SUPER_ADMIN_SETUP_KEY");
    console.error("  (Optional) ALLOW_MULTIPLE_SUPER_ADMINS=true\n");
    console.error("NOTE: Command-line arguments (process.argv) are disabled to prevent secret leakage in process trees and bash history.\n");
    process.exit(1);
  }

  console.log(`\nProvisioning Super Admin for: ${email}...`);

  try {
    const result = await provisionSuperAdmin({
      email,
      firstName,
      lastName,
      password: password || undefined,
      setupKey,
    });

    console.log(`\n✓ Super Admin account successfully ${result.action}: ${result.user.email} (Role: ${result.user.role})`);
    console.log("All operations completed securely.\n");
  } catch (error) {
    console.error("\n❌ Failed to provision Super Admin:", error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

main();
