/** @type {import('next').NextConfig} */
const config = {
  reactStrictMode: true,
  // Standalone output is for the production Docker image only. Creating it on a
  // Windows host needs symlink privileges, so it is opt-in via env.
  ...(process.env.NEXT_STANDALONE === "1" ? { output: "standalone" } : {}),
};

export default config;
