const nextConfig = {
  assetPrefix: "/exp5-static",
  transpilePackages: ["@workspace/ui"],
  // TEMPORARY: Disable StrictMode in dev to verify fix
  // Re-enable after confirming the candle accumulation works
  reactStrictMode: false,
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'raw.githubusercontent.com',
      },
    ],    
  },  
}

export default nextConfig
