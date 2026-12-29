const python = process.env.MODELLOG_PYTHON || 'C:/Python314/python.exe'
const service = (name, script, args) => ({
  name, cwd: __dirname, script, interpreter: python, args,
  exec_mode: 'fork', instances: 1, watch: false, autorestart: true,
  restart_delay: 3000, max_restarts: 10, time: true,
  env: { PYTHONUTF8: '1', PYTHONUNBUFFERED: '1' }
})
module.exports = { apps: [
  service('modellog', 'server.py', ['--port','8751']),
  service('modellog-collector', 'collect.py', ['--daily'])
] }
