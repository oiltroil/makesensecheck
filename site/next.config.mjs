export default {
  output: 'export',
  trailingSlash: true,
  assetPrefix: './',
  outputFileTracingRoot: process.cwd(),
  reactStrictMode: true,
  devIndicators: false,
  generateBuildId: async () => 'field',
}
