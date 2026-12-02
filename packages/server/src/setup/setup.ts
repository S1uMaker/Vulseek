import { docker } from "../constants";

export const initializeSwarm = async () => {
	const swarmInitialized = await dockerSwarmInitialized();
	if (swarmInitialized) {
		console.log("Swarm is already initilized");
	} else {
		await docker.swarmInit({
			AdvertiseAddr: "127.0.0.1",
			ListenAddr: "0.0.0.0",
		});
		console.log("Swarm was initilized");
	}
};

export const dockerSwarmInitialized = async () => {
	try {
		await docker.swarmInspect();

		return true;
	} catch {
		return false;
	}
};

export const initializeNetwork = async () => {
	const networkInitialized = await dockerNetworkInitialized();
	if (networkInitialized) {
		console.log("Network is already initilized");
		return;
	}
	const swarmInitialized = await dockerSwarmInitialized();
	const driver = swarmInitialized ? "overlay" : "bridge";
	try {
		await docker.createNetwork({
			Attachable: true,
			Name: "vulseek-network",
			Driver: driver,
		});
		console.log(`Network was initilized (${driver})`);
	} catch (error) {
		console.warn(
			"[setup] Failed to create vulseek-network; continuing startup:",
			error instanceof Error ? error.message : String(error),
		);
	}
};

export const dockerNetworkInitialized = async () => {
	try {
		await docker.getNetwork("vulseek-network").inspect();
		return true;
	} catch {
		return false;
	}
};
