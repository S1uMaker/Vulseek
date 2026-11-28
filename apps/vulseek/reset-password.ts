/**
 * Resets the admin password by driving better-auth's own forget-password →
 * reset-password flow inside the server runtime, so the hash is written by
 * the same code that verifies it at sign-in. (The previous implementation
 * wrote a bcrypt hash while better-auth verifies scrypt, which made every
 * subsequent login fail with 401.)
 *
 * Usage: pnpm exec tsx -r dotenv/config reset-password.ts   (from apps/vulseek)
 */
import { eq } from "drizzle-orm";
import { auth, findAdmin } from "@vulseek/server";
import { db } from "@vulseek/server/db";
import { verification } from "@vulseek/server/db/schema";
import { generateRandomPassword } from "@vulseek/server";

const RESET_PREFIX = "reset-password:";

async function main() {
	const admin = await findAdmin();

	const forgetResponse = await auth.handler(
		new Request("http://localhost/api/auth/forget-password", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				email: admin.user.email,
				redirectTo: "http://localhost/reset-password",
			}),
		}),
	);
	if (forgetResponse.status !== 200) {
		console.log("forget-password failed:", forgetResponse.status);
		process.exit(1);
	}

	const [row] = await db
		.select()
		.from(verification)
		.where(
			// identifier = "reset-password:<token>"; value = the user id
			eq(verification.value, admin.userId),
		)
		.limit(1);
	const token = row?.identifier.startsWith(RESET_PREFIX)
		? row.identifier.slice(RESET_PREFIX.length)
		: undefined;
	if (!token) {
		console.log("Reset token not found in verification table");
		process.exit(1);
	}

	const randomPassword = await generateRandomPassword();
	const resetResponse = await auth.handler(
		new Request("http://localhost/api/auth/reset-password", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				newPassword: randomPassword.randomPassword,
				token,
			}),
		}),
	);
	if (resetResponse.status !== 200) {
		console.log("reset-password failed:", resetResponse.status);
		process.exit(1);
	}

	console.log("Password reset successful for", admin.user.email);
	console.log("New password:", randomPassword.randomPassword);
	process.exit(0);
}

main();
