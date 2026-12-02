// Shared launcher environment for the desktop tests.
// A parent Electron application (VS Code, DeepSeek Harness, ...) exports
// ELECTRON_RUN_AS_NODE=1 to its children, which makes the Electron binary run as
// plain Node and fail to load the app. Never pass it on to a test instance.
export function launchEnv(data){const env={...process.env,PAPERDESK_DATA_DIR:data};delete env.ELECTRON_RUN_AS_NODE;return env;}
