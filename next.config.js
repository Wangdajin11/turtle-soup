/** @type {import('next').NextConfig} */
const nextConfig = {
  // 类型检查必须保留：之前关闭后，坏数据（如 answer_key = "[object Object]"）无人拦截。
  // 若确实遇到第三方类型缺失，请用 types/*.d.ts 补齐声明，而不是关掉检查。
  experimental: {
    serverActions: { bodySizeLimit: '2mb' },
  },
  webpack: config => {
    config.resolve.alias = {
      ...config.resolve.alias,
      '@': __dirname,
    };
    return config;
  },
};

module.exports = nextConfig;
