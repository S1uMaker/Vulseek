/**
 * Run `build` or `dev` with `SKIP_ENV_VALIDATION` to skip env validation. This is especially useful
 * for Docker builds.
 */

/** @type {import("next").NextConfig} */
const nextConfig = {
	reactStrictMode: true,
	// Hide the Next.js dev-tools badge (bottom-left "N") in dev builds.
	devIndicators: false,
	typescript: {
		ignoreBuildErrors: true,
	},
	transpilePackages: ["@vulseek/server", "claude-replay"],
	/**
	 * If you are using `appDir` then you must comment the below `i18n` config out.
	 *
	 * @see https://github.com/vercel/next.js/issues/41980
	 */
	i18n: {
		locales: ["en"],
		defaultLocale: "en",
	},
	allowedDevOrigins: ["211.65.193.214", "211.65.197.92", "100.89.7.38"],
};

export default nextConfig;
