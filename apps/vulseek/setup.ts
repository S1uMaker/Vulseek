import { exit } from "node:process";
import { setupDirectories } from "@vulseek/server/setup/config-paths";
import { initializePostgres } from "@vulseek/server/setup/postgres-setup";
import { initializeRedis } from "@vulseek/server/setup/redis-setup";
import {
	initializeNetwork,
	initializeSwarm,
} from "@vulseek/server/setup/setup";

(async () => {
	try {
		setupDirectories();
		await initializeSwarm();
		await initializeNetwork();
		await initializeRedis();
		await initializePostgres();
		console.log("Vulseek setup completed");
		exit(0);
	} catch (e) {
		console.error("Error in vulseek setup", e);
	}
})();
