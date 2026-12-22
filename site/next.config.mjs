export default {
  output: 'export',
  assetPrefix: './',
  outputFileTracingRoot: process.cwd(),
  reactStrictMode: true,
  devIndicators: false,
  generateBuildId: async () => 'field',
}
