module.exports = {
  apps: [{
    name: 'redbook-auth',
    script: 'dist/index.js',
    cwd: '/root/auth-server',
    instances: 1,
    autorestart: true,
    watch: false,
    max_memory_restart: '256M',
    env: {
      NODE_ENV: 'production',
    },
  }],
};
