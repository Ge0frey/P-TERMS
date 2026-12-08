import path from "node:path";
import type { NextConfig } from "next";

// Local development reads the product root's .env (one file for the app and
// the scripts). On Vercel the same names come from the project's settings.
try {
  process.loadEnvFile(path.resolve(process.cwd(), "..", ".env"));
} catch {
  // No local .env: rely on the environment.
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Next 16 writes an AGENTS.md on every `next dev` unless these are off.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
