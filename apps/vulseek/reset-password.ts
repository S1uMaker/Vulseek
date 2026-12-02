/**
 * Resets the admin password by driving better-auth's own forget-password →
 * reset-password flow inside the server runtime, so the hash is written by
 * the same code that verifies it at sign-in. (The previous implementation
 * wrote a bcrypt hash while better-auth verifies scrypt, which made every
 * subsequent login fail with 401.)
 *
 * Usage: pnpm exec tsx -r dotenv/config reset-password.ts   (from apps/vulseek)
 */
import { auth, findAdmin, generateRandomPassword } from "@vulseek/server";
import { db } from "@vulseek/server/db";
import { verification } from "@vulseek/server/db/schema";
import { and, desc, eq, like } from "drizzle-orm";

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
		console.log(
			"forget-password failed:",
			forgetResponse.status,
			await forgetResponse.text(),
		);
		process.exit(1);
	}

	const [row] = await db
		.select()
		.from(verification)
		.where(
			and(
				// identifier = "reset-password:<token>"; value = the user id
				eq(verification.value, admin.userId),
				like(verification.identifier, `${RESET_PREFIX}%`),
			),
		)
		.orderBy(desc(verification.createdAt))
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
		console.log(
			"reset-password failed:",
			resetResponse.status,
			await resetResponse.text(),
		);
		process.exit(1);
	}

	console.log("Password reset successful for", admin.user.email);
	console.log("New password:", randomPassword.randomPassword);
	process.exit(0);
}

main();
