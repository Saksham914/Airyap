module.exports = {
  apps: [
    {
      name: "airyap",
      script: "server.js",
      instances: 1, // Single instance for in-memory room & queue management
      autorestart: true,
      watch: false,
      max_memory_restart: "500M",
      env: {
        NODE_ENV: "production",
        PORT: 3000
      }
    }
  ]
};
