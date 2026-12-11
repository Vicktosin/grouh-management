import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: false,
  // OAuth discovery for the MCP gateway (app/api/mcp, lib/mcp-gateway.ts):
  // remote agents look for these at the site root (RFC 9728 / RFC 8414).
  async rewrites() {
    return [
      { source: "/.well-known/oauth-protected-resource", destination: "/api/mcp/oauth/resource" },
      { source: "/.well-known/oauth-protected-resource/api/mcp", destination: "/api/mcp/oauth/resource" },
      { source: "/.well-known/oauth-authorization-server", destination: "/api/mcp/oauth/metadata" },
      { source: "/.well-known/oauth-authorization-server/api/mcp", destination: "/api/mcp/oauth/metadata" },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
